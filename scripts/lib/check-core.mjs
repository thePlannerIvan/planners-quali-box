/**
 * Hard verification gate & verified_analysis handoff module (`quali.mjs check`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { cliFail, parseStrictArgs, strFlag } from './cli-args.mjs';
import {
  parseJsonlSnapshot,
  resolveAnalysisDatasetPath,
  validateDatasetSnapshot,
} from './dataset-snapshot.mjs';
import { invokeFactCheck, resolveFactCheckCli } from './fact-check-client.mjs';
import { sha256 } from './json-hash.mjs';
import {
  CURRENT_SOURCE_INDEX_VERSION,
  computeProvenanceCeiling,
  normalizeProvenance as normalizeProvenanceRecord,
} from './provenance.mjs';
import { resolveUpstreamMetricRefs } from './quanti-metrics.mjs';
import { validateRepairedLineageInSourceIndex } from './repaired-lineage.mjs';
import { compileReportArtifacts } from './render-core.mjs';
import { findRawHtmlInObject, validateReportHtml } from './report-assembly.mjs';
import { validateWithContract } from './schema.mjs';
import {
  SAFE_SOURCE_ID_RE,
  addNumericTokensFromString,
  isSkippedCoverage,
  stripThousands,
} from './shared-utils.mjs';
import {
  hasPlaceholders,
  readJson,
  stripCalendarDates,
  validateEvidenceAgainstCorpus,
  validateEvidenceAndClaims,
  validateMetrics,
} from '../validation-core.mjs';

export const CHECK_HELP = `用法：
  node quali.mjs check <run-dir> [选项]
  node quali.mjs check --help

唯一确定性定性完成门禁：
  1. 调用 planners-fact-check 校验 source-index.json，硬拦截 provenance="unverified_summary" 来源支撑 approved 主张；
     同时强制校验带 repaired_from 修复溯源的来源（未改动原件 provenance="source" + 非 excluded/unread + 修复脚本/repair-log.md/工作文件哈希一致）；
  2. 校验 evidence-index.json 逐字回溯至 normalized-corpus.jsonl（含脱敏声明强制检查与短句防断章提示）；
     若运行目录存在不可变分析底表 analysis-dataset.jsonl（向下兼容存量 coded-corpus.jsonl），同步校验 record_id 与不可变原始列零篡改；
  3. 强制校验独立说话者/独立语境支持、显式反证或反证检索记录、禁止 evidence_role="unassigned"；
  4. 校验 metrics-ledger.json（支持 ratio 与 scalar）全量算式/分区复算、report-spec 绑定指标正向核验、上游定量 upstream_metric_refs 哈希/血统隔离核验及 MD+HTML 全量反向未登记数字扫描；
  5. 校验所有 approved 主张与引用代号真实出现在 report.md 与 report.html、拦截 report-spec.json 原始 HTML；
  6. 通过后写出 verified-analysis.json（优先挂链 analysis-dataset.jsonl，向后兼容 coded-corpus.jsonl）并经 planners-fact-check 登记为 verified_analysis 交接层。

选项：
  --strict-files           校验来源台账时缺失源文件视为硬错误
  --register-handoff       校验通过后显式执行 verified_analysis 登记（存在双格式报告与台账时默认开启）
  --no-register-handoff    仅执行校验，不写入 verified-analysis.json 或更新 source-index.json
  --handoff-id <source_id> 自定义 verified_analysis 登记的 source_id
`;

const STALE_SELF_HANDOFF_CODES = new Set([
  'origin_hash_mismatch',
  'origin_bytes_mismatch',
  'origin_file_absent',
  'artifact_hash_mismatch',
  'artifact_missing',
  'artifact_empty',
  'audit_layer_hash_mismatch',
  'audit_layer_missing',
]);

function isSelfHandoffEntry(s, siPath, runDir) {
  if (s?.audit_layer?.mode !== 'verified_analysis') return false;
  if (s.audit_layer.upstream_source_index) return false;
  if (!s.audit_layer.path) return true;
  const siDir = path.dirname(siPath);
  return path.resolve(siDir, s.audit_layer.path) === path.resolve(runDir, 'verified-analysis.json');
}

function findSelfHandoffPrefixes(siDoc, siPath, runDir) {
  const prefixes = new Set();
  (siDoc?.sources ?? []).forEach((s, idx) => {
    if (isSelfHandoffEntry(s, siPath, runDir)) {
      prefixes.add(`sources[${idx}](${s.source_id})`);
    }
  });
  return prefixes;
}

function isStaleSelfHandoffError(err, selfPrefixes) {
  if (!STALE_SELF_HANDOFF_CODES.has(err?.code)) return false;
  const msg = String(err?.message ?? '');
  for (const prefix of selfPrefixes) {
    if (msg.startsWith(prefix)) return true;
  }
  return false;
}

function firstExisting(candidates) {
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

function toPosixRelative(fromDir, toAbs) {
  const rel = path.relative(fromDir, toAbs).split(path.sep).join('/');
  return rel || '.';
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function decodeHtmlEntities(text) {
  return String(text ?? '')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'");
}

function extractHtmlVisibleText(html, { stripAppendix = false, stripMetricsLedger = false } = {}) {
  let src = String(html ?? '');
  src = src
    .replace(/<head\b[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  if (stripAppendix) {
    src = src.replace(/<section\b[^>]*\bid=["']sources["'][^>]*>[\s\S]*?<\/section>/gi, ' ');
    src = src.replace(/<footer\b[\s\S]*?<\/footer>/gi, ' ');
  }
  if (stripMetricsLedger) {
    src = src.replace(/<section\b[^>]*\bid=["']metrics["'][^>]*>[\s\S]*?<\/section>/gi, ' ');
    src = src.replace(/<details\b[^>]*\b(?:id=["']metrics["']|data-section=["']metrics(?:-ledger)?["'])[^>]*>[\s\S]*?<\/details>/gi, ' ');
  }
  const text = decodeHtmlEntities(src.replace(/<[^>]+>/g, ' '));
  return text.replace(/\s+/g, ' ').trim();
}

function extractMdNarrativeForMetricCheck(md) {
  let src = String(md ?? '');
  const appendixIdx = src.search(/^##\s+附录/m);
  if (appendixIdx >= 0) src = src.slice(0, appendixIdx);
  src = src.replace(/(?:^|\r?\n)##\s+(?:关键|完整)?指标(?:汇总表|汇总|账本|台账)[^\n]*\r?\n[\s\S]*?(?=\r?\n##\s+|$)/g, '\n');
  return src;
}

function extractMdBodyForNumberScan(md) {
  let src = String(md ?? '');
  const appendixIdx = src.search(/^##\s+附录/m);
  if (appendixIdx >= 0) src = src.slice(0, appendixIdx);
  return src
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`]*`/g, ' ');
}

function normalizeWhitespace(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Whole-number boundary match: `2.6%` never matches inside `12.6%`; `547` never matches `2547`.
 * Integer percentage tokens (`34%`) also match their exact one-decimal equivalent (`34.0%`, and vice versa)
 * while still rejecting `134.0%` or `34.5%`.
 */
export function containsMetricToken(text, token) {
  if (!/^\d/.test(token)) return text.includes(token);
  const haystack = stripThousands(text);
  const normToken = stripThousands(token).replace('％', '%');
  const intPctMatch = normToken.match(/^(\d+)(?:\.0)?%$/);
  if (intPctMatch) {
    const intPart = escapeRegExp(intPctMatch[1]);
    return new RegExp(`(?<![\\d.])${intPart}(?:\\.0)?[%％](?![\\d.])`).test(haystack);
  }
  const needle = escapeRegExp(normToken);
  return new RegExp(`(?<![\\d.])${needle}(?![\\d.])`).test(haystack);
}

function containsHandleToken(text, handle) {
  const escaped = escapeRegExp(handle);
  return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`).test(text);
}

function collectVisualEvidenceIds(node, out = new Set()) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) collectVisualEvidenceIds(item, out);
    return out;
  }
  if (Array.isArray(node.evidence_ids)) {
    for (const eid of node.evidence_ids) {
      if (typeof eid === 'string' && eid.trim()) out.add(eid.trim());
    }
  }
  for (const val of Object.values(node)) collectVisualEvidenceIds(val, out);
  return out;
}

/**
 * Collect every metric_id explicitly bound in report-spec.json:
 * - top-level `metric_refs`
 * - method visual diagram bindings (`frequency_metric_ids`, `themes[].metric_id`, etc.)
 * - executive / summary metric slots (`metric_id`, `*_metric_id`, `metric_ids`, `*_metric_ids`, `*_metric_refs`)
 */
export function collectBoundMetricIds(reportSpec) {
  const out = new Set();
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    for (const [key, val] of Object.entries(node)) {
      if (key === 'upstream_metric_refs') continue;
      if (key === 'metric_id' || key.endsWith('_metric_id')) {
        if (typeof val === 'string' && val.trim()) out.add(val.trim());
      } else if (
        key === 'metric_ids'
        || key === 'metric_refs'
        || key.endsWith('_metric_ids')
        || key.endsWith('_metric_refs')
      ) {
        if (Array.isArray(val)) {
          for (const id of val) {
            if (typeof id === 'string' && id.trim()) out.add(id.trim());
          }
        }
      } else if (val && typeof val === 'object') {
        visit(val);
      }
    }
  };
  visit(reportSpec);
  return out;
}

function buildRegisteredNumberPool({
  metrics,
  evidenceEntries,
  claims = [],
  reportSpec,
  sourceIndexDoc,
  upstreamMetricTokens = null,
}) {
  const registered = new Set();
  const addFromStr = (str) => addNumericTokensFromString(str, registered);

  const siContractVersion = sourceIndexDoc?.contract_version ?? CURRENT_SOURCE_INDEX_VERSION;
  const srcById = new Map();
  for (const src of sourceIndexDoc?.sources ?? []) {
    if (src?.source_id) srcById.set(src.source_id, src);
  }
  const specSourceById = new Map();
  for (const ds of reportSpec?.data_sources ?? []) {
    if (ds?.source_id) specSourceById.set(ds.source_id, ds);
  }
  const isExcludedSource = (sourceId) => {
    const src = srcById.get(sourceId);
    if (src) {
      if (isSkippedCoverage(src.coverage?.status)) return true;
      if (normalizeProvenanceRecord(src.provenance, {
        isVerifiedAnalysis: src.audit_layer?.mode === 'verified_analysis',
        contractVersion: siContractVersion,
      }).value === 'unverified_summary') return true;
      return false;
    }
    const ds = specSourceById.get(sourceId);
    if (ds) {
      if (isSkippedCoverage(ds.coverage)) return true;
      if (normalizeProvenanceRecord(ds.provenance, {
        contractVersion: CURRENT_SOURCE_INDEX_VERSION,
      }).value === 'unverified_summary') return true;
    }
    return false;
  };

  // Track evidence IDs backed ONLY by rejected claims (must NOT whitelist numbers).
  const activeEvidenceIds = collectVisualEvidenceIds(reportSpec?.method_visual);
  collectVisualEvidenceIds(reportSpec?.cep_map, activeEvidenceIds);
  const rejectedEvidenceIds = new Set();
  for (const c of claims ?? []) {
    const ids = [...(c?.support_ids ?? []), ...(c?.counter_ids ?? [])];
    if (c?.status === 'rejected') {
      for (const id of ids) rejectedEvidenceIds.add(id);
    } else {
      for (const id of ids) activeEvidenceIds.add(id);
    }
  }

  for (const metric of metrics ?? []) {
    if (metric.numerator !== undefined) registered.add(String(metric.numerator));
    if (metric.denominator !== undefined) registered.add(String(metric.denominator));
    if (metric.numerator !== undefined && metric.denominator !== undefined && metric.denominator > 0) {
      registered.add(`${metric.numerator}/${metric.denominator}`);
      const pct = Math.round((metric.numerator / metric.denominator) * 1000) / 10;
      registered.add(`${pct}%`);
      registered.add(`${pct.toFixed(1)}%`);
      registered.add(String(pct));
    }
    if (metric.percentage !== undefined) {
      registered.add(`${metric.percentage}%`);
      registered.add(String(metric.percentage));
    }
    if (metric.value !== undefined) {
      registered.add(String(metric.value));
    }
    for (const field of [metric.label, metric.filter, metric.denominator_note, ...(metric.report_tokens ?? [])]) {
      addFromStr(field);
    }
  }

  for (const ev of evidenceEntries ?? []) {
    if (ev?.source_id && isExcludedSource(ev.source_id)) continue;
    if (ev?.evidence_id && rejectedEvidenceIds.has(ev.evidence_id) && !activeEvidenceIds.has(ev.evidence_id)) continue;
    addFromStr(ev.text);
    addFromStr(ev.actor_identity);
    addFromStr(ev.context);
  }
  for (const ds of reportSpec?.data_sources ?? []) {
    if (isSkippedCoverage(ds?.coverage)) continue;
    if (normalizeProvenanceRecord(ds?.provenance, { contractVersion: CURRENT_SOURCE_INDEX_VERSION }).value === 'unverified_summary') continue;
    if (ds?.source_id && isExcludedSource(ds.source_id)) continue;
    if (ds?.record_count !== undefined) registered.add(String(ds.record_count));
  }
  if (reportSpec?.meta) {
    addFromStr(reportSpec.meta.sample_size);
    addFromStr(reportSpec.meta.date_range);
    addFromStr(reportSpec.meta.analysis_date);
  }
  if (reportSpec?.method === 'needscope' && Array.isArray(reportSpec?.method_visual?.markers)) {
    for (const marker of reportSpec.method_visual.markers) {
      if (marker?.angle_deg !== undefined) registered.add(String(marker.angle_deg));
      if (marker?.radius !== undefined) registered.add(String(marker.radius));
      if (marker?.uncertainty_radius !== undefined) registered.add(String(marker.uncertainty_radius));
    }
  }
  for (const src of sourceIndexDoc?.sources ?? []) {
    if (isSkippedCoverage(src?.coverage?.status)) continue;
    if (normalizeProvenanceRecord(src?.provenance, {
      isVerifiedAnalysis: src?.audit_layer?.mode === 'verified_analysis',
      contractVersion: siContractVersion,
    }).value === 'unverified_summary') continue;
    if (src?.meta?.counts && typeof src.meta.counts === 'object') {
      for (const val of Object.values(src.meta.counts)) {
        if (typeof val === 'number') registered.add(String(val));
      }
    }
  }
  if (upstreamMetricTokens) {
    for (const tok of upstreamMetricTokens) {
      if (typeof tok === 'string' && tok.trim()) registered.add(tok.trim());
    }
  }

  return registered;
}

const QUANTIFIER_AFTER_RE = /^\s*(?:条(?![件款])|人|份|次|篇|名|户|位|家|倍|分(?![析类群布层段离额工享割散化别歧钟辨配解])|元|万|亿|个样本)/;
const ORDINAL_BEFORE_RE = /第\s*$/;

export function scanUnregisteredNumbers(text, registered) {
  const scrubbed = stripCalendarDates(String(text ?? '').replace(/[0-9a-f]{12,}/gi, ' '))
    .replace(/\d+(?:\.\d+)?°/g, ' ')
    .replace(/\b[A-Za-z_]+\d+[A-Za-z0-9_-]*\b/g, ' ');

  const found = new Map();
  // Match fractions (A/B), percentages (X% / X％), decimals, quantified 1-2 digit numbers, and 3+ digit numbers
  const re = /(?<![A-Za-z_\d.,])\d[\d,]*(?:\.\d+)?(?:\s*\/\s*\d[\d,]*(?:\.\d+)?|[%％])?(?![\d.])/g;
  for (const m of scrubbed.matchAll(re)) {
    const raw = m[0].replace('％', '%').replace(/\s+/g, '');
    const norm = stripThousands(raw);
    if (registered.has(norm)) continue;

    const isPct = norm.endsWith('%');
    const isFrac = norm.includes('/');
    const isDecimal = norm.includes('.');
    if (!isPct && !isFrac) {
      if (/^(?:19|20)\d{2}$/.test(norm)) continue;
      const digitsOnly = norm.replace(/[^\d]/g, '');
      if (!isDecimal && digitsOnly.length <= 2) {
        const beforeText = scrubbed.slice(Math.max(0, m.index - 6), m.index);
        const afterText = scrubbed.slice(m.index + m[0].length);
        if (ORDINAL_BEFORE_RE.test(beforeText)) continue;
        if (!QUANTIFIER_AFTER_RE.test(afterText)) continue;
      }
    }
    found.set(norm, (found.get(norm) ?? 0) + 1);
  }
  return found;
}

export { computeProvenanceCeiling };

function makeDefaultHandoffId(spec) {
  const methodSlug = spec?.method ? String(spec.method).replace(/[^A-Za-z0-9._-]+/g, '-') : 'run';
  return `quali-verified-${methodSlug}`;
}

async function registerVerifiedAnalysisHandoff({
  runDir,
  sourceIndexPath,
  sourceIndexDoc,
  evidencePath,
  claimsPath,
  metricsPath,
  reportMdPath,
  spec,
  stats,
  strictFiles,
  customHandoffId,
}) {
  const handoffId = customHandoffId || makeDefaultHandoffId(spec);
  if (!SAFE_SOURCE_ID_RE.test(handoffId) || handoffId.includes('..')) {
    return {
      ok: false,
      error: `非法 --handoff-id "${handoffId}"（仅允许 ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ 且不含 ..）`,
    };
  }

  const upstreamSources = (sourceIndexDoc.sources ?? []).filter(
    (s) => s.source_id !== handoffId && !isSelfHandoffEntry(s, sourceIndexPath, runDir),
  );
  const readableUpstream = upstreamSources.filter(
    (s) => s.coverage?.status !== 'unread' && s.coverage?.status !== 'excluded',
  );
  const derivedFromSources = readableUpstream.map((s) => s.source_id);
  const siContractVersion = sourceIndexDoc?.contract_version ?? CURRENT_SOURCE_INDEX_VERSION;
  const readableProvs = readableUpstream.map((s) => s.provenance);
  const provenanceCeiling = computeProvenanceCeiling(readableProvs, { contractVersion: siContractVersion });

  if (derivedFromSources.length === 0 || !provenanceCeiling) {
    return {
      ok: false,
      error: 'source-index.json 中不存在带合法 provenance 的可读上游原始来源，无法登记 verified_analysis',
    };
  }

  // Collect stale prior self-handoff IDs to replace atomically inside fact-check ledger register
  const staleSelfIds = [
    ...new Set(
      (sourceIndexDoc.sources ?? [])
        .filter((s) => s.source_id !== handoffId && isSelfHandoffEntry(s, sourceIndexPath, runDir))
        .map((s) => s.source_id),
    ),
  ];

  const manifestPath = path.join(runDir, 'verified-analysis.json');
  const datasetInfo = resolveAnalysisDatasetPath(runDir);

  const rawArtifactPairs = [
    { role: 'evidence_index', abs: evidencePath },
    { role: 'claim_ledger', abs: claimsPath },
    ...(metricsPath ? [{ role: 'metrics_ledger', abs: metricsPath }] : []),
    { role: 'report_markdown', abs: reportMdPath },
    ...(datasetInfo ? [{ role: datasetInfo.artifactRole, abs: datasetInfo.path }] : []),
  ];

  const manifestArtifacts = rawArtifactPairs.map(({ role, abs }) => ({
    role,
    path: toPosixRelative(runDir, abs),
  }));

  const roleText = `已验证定性分析报告（${spec?.meta?.method_name || 'planners-quali-box'}）`;
  const methodTag = spec?.method ? `planners-quali-box/v4:${spec.method}` : 'planners-quali-box/v4';

  const manifest = {
    contract_version: 'verified-analysis/1.0.0',
    source_id: handoffId,
    report_path: toPosixRelative(runDir, reportMdPath),
    kind: 'document',
    role: roleText,
    method: methodTag,
    source_index: toPosixRelative(runDir, sourceIndexPath),
    derived_from_sources: derivedFromSources,
    artifacts: manifestArtifacts,
    counts: {
      evidence_entries: stats.evidence_entries,
      approved_claims: stats.approved_claims,
      total_claims: stats.total_claims,
      metrics: stats.metrics,
    },
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const indexDir = path.dirname(sourceIndexPath);
  const sourceRoot = path.resolve(indexDir, sourceIndexDoc.source_root || '.');
  const indexArtifacts = rawArtifactPairs.map(({ role, abs }) => ({
    role,
    path: toPosixRelative(indexDir, abs),
  }));

  const regEntry = {
    source_id: handoffId,
    origin: { path: toPosixRelative(sourceRoot, reportMdPath) },
    provenance: provenanceCeiling,
    coverage: {
      status: 'full',
      read_scope: null,
      reason: null,
      impact_if_incomplete: null,
    },
    audit_layer: {
      mode: 'verified_analysis',
      path: toPosixRelative(indexDir, manifestPath),
      method: methodTag,
      artifacts: indexArtifacts,
      derived_from_sources: derivedFromSources,
    },
    meta: {
      kind: 'document',
      role: roleText,
      counts: manifest.counts,
    },
    ...(staleSelfIds.length > 0 ? { replaces: staleSelfIds } : {}),
  };

  const factCheckCli = resolveFactCheckCli();
  const regArgs = [
    'ledger', 'register', sourceIndexPath,
    '--json-stdin',
    '--stamp',
    ...(strictFiles ? ['--strict-files'] : []),
  ];

  const regRes = await invokeFactCheck(regArgs, {
    cliPath: factCheckCli,
    stdin: JSON.stringify(regEntry),
  });
  if (regRes.status !== 0) {
    return {
      ok: false,
      error: `fact-check ledger register verified_analysis 失败：${(regRes.stderr || regRes.stdout || '').trim()}`,
    };
  }

  const regJson = regRes.json;

  return {
    ok: true,
    registered: true,
    source_id: handoffId,
    provenance: provenanceCeiling,
    manifest_path: manifestPath,
    derived_from_sources: derivedFromSources,
    artifacts: manifestArtifacts.map((a) => a.path),
    index_sha256: regJson?.index_sha256 ?? null,
  };
}

export async function runCheckCommand(argv) {
  const parsed = parseStrictArgs(argv, {
    booleans: ['--strict-files', '--register-handoff', '--no-register-handoff'],
    values: ['--handoff-id'],
  });
  if (parsed.help) return { code: 0, stdout: CHECK_HELP.trimEnd() };

  const runDirArg = parsed.positionals[0];
  if (!runDirArg) {
    cliFail('用法：node quali.mjs check <run-dir> [--strict-files] [--no-register-handoff] [--handoff-id <id>]');
  }

  const runDir = path.resolve(runDirArg);
  const strictFiles = Boolean(parsed.flags['--strict-files']);
  const noRegister = Boolean(parsed.flags['--no-register-handoff']);
  const customHandoffId = strFlag(parsed.flags, '--handoff-id');

  const evidencePath = firstExisting([
    path.join(runDir, 'evidence-index.json'),
    path.join(runDir, 'work', '04_audit', 'evidence-index.json'),
  ]);
  const claimsPath = firstExisting([
    path.join(runDir, 'claim-ledger.json'),
    path.join(runDir, 'work', '04_audit', 'claim-ledger.json'),
  ]);
  const metricsPath = firstExisting([
    path.join(runDir, 'metrics-ledger.json'),
    path.join(runDir, 'work', '04_audit', 'metrics-ledger.json'),
  ]);
  const corpusPath = firstExisting([
    path.join(runDir, 'normalized-corpus.jsonl'),
    path.join(runDir, 'work', '01_design', 'normalized-corpus.jsonl'),
  ]);
  const sourceIndexPath = firstExisting([
    path.join(runDir, 'source-index.json'),
    path.join(runDir, 'work', '01_design', 'source-index.json'),
  ]);
  const reportSpecPath = firstExisting([
    path.join(runDir, 'report-spec.json'),
  ]);
  const reportMdPath = path.join(runDir, 'report.md');
  const reportHtmlPath = path.join(runDir, 'report.html');

  const errors = [];
  const warnings = [];
  const addErr = (code, message) => errors.push({ code, message });
  const addWarn = (code, message) => warnings.push({ code, message });

  if (!evidencePath) addErr('missing_file', '缺少 evidence-index.json');
  if (!claimsPath) addErr('missing_file', '缺少 claim-ledger.json');
  if (!corpusPath) addErr('missing_file', '缺少 normalized-corpus.jsonl');
  if (!sourceIndexPath) addErr('missing_file', '缺少 source-index.json');
  if (!reportSpecPath) addErr('missing_report_spec', '缺少 report-spec.json（无法执行单源 MD+HTML 确定性重编与 SHA-256 强比对）');

  // Gate 1: Validate source-index.json via planners-fact-check/scripts/fact-check.mjs ledger validate
  let sourceIndexDoc = null;
  const sourceById = new Map();
  if (sourceIndexPath) {
    try {
      sourceIndexDoc = readJson(sourceIndexPath);
      for (const s of sourceIndexDoc.sources ?? []) {
        if (s?.source_id) sourceById.set(s.source_id, s);
      }
    } catch (err) {
      addErr('source_index_parse_error', `source-index.json 解析失败：${err.message}`);
    }

    try {
      const factCheckCli = resolveFactCheckCli();
      const valArgs = ['ledger', 'validate', sourceIndexPath, ...(strictFiles ? ['--strict-files'] : [])];
      const valRes = await invokeFactCheck(valArgs, { cliPath: factCheckCli });
      const valJson = valRes.json;
      if (!valJson) {
        addErr('source_index_validator_error', `fact-check ledger validate 未返回 JSON：${(valRes.stderr || valRes.stdout || '').slice(0, 200)}`);
      } else if (!valJson.valid) {
        const selfPrefixes = (!noRegister && sourceIndexDoc)
          ? findSelfHandoffPrefixes(sourceIndexDoc, sourceIndexPath, runDir)
          : new Set();
        let skippedStaleSelf = 0;
        for (const e of valJson.errors ?? []) {
          if (selfPrefixes.size > 0 && isStaleSelfHandoffError(e, selfPrefixes)) {
            skippedStaleSelf += 1;
            continue;
          }
          addErr(`source_index_${e.code}`, `source-index: [${e.code}] ${e.message}`);
        }
        if (skippedStaleSelf > 0) {
          addWarn('stale_self_handoff_pending_refresh', '检测到本轮报告重编译后旧自登记 verified_analysis 哈希已过期；待全量门禁通过后将自动刷新并重新盖章');
        }
      }
      for (const w of valJson?.warnings ?? []) {
        addWarn(`source_index_${w.code}`, `source-index: [${w.code}] ${w.message}`);
      }
    } catch (err) {
      addErr('source_index_validator_error', `无法调用 planners-fact-check 校验来源台账：${err.message}`);
    }

    if (sourceIndexDoc) {
      const repRes = validateRepairedLineageInSourceIndex(sourceIndexDoc, sourceIndexPath);
      for (const e of repRes.errors) addErr(e.code, e.message);
    }
  }

  // Gate 7a: Validate report-spec.json contract & reject raw HTML if present
  let reportSpec = null;
  if (reportSpecPath) {
    try {
      reportSpec = readJson(reportSpecPath);
      for (const sErr of validateWithContract(reportSpec, 'report-spec.schema.json', 'report-spec')) {
        const code = /unassigned|forbidden schema/.test(sErr) && /evidence_role/.test(sErr)
          ? 'unassigned_evidence_role'
          : 'report_spec_schema';
        addErr(code, sErr);
      }
      for (const [dsIdx, ds] of (reportSpec?.data_sources ?? []).entries()) {
        const rawRole = typeof ds?.evidence_role === 'string' ? ds.evidence_role.trim() : '';
        if (!rawRole || rawRole.toLowerCase() === 'unassigned') {
          addErr(
            'unassigned_evidence_role',
            `report-spec.data_sources[${dsIdx}](${ds?.source_id ?? '?'}) evidence_role 必须为非空有效角色且不得为 "unassigned"`,
          );
        }
      }
      for (const hit of findRawHtmlInObject(reportSpec, 'report-spec')) {
        addErr('raw_html_in_report_spec', `report-spec.json ${hit.path} 含有禁止的原始 HTML 标签 ${JSON.stringify(hit.tag)}`);
      }
    } catch (err) {
      addErr('report_spec_parse_error', `report-spec.json 解析失败：${err.message}`);
    }
  }

  // Gate 2, 3, 4, 5: Evidence + Corpus + Claims validation
  let evidenceDoc = null;
  let claimsDoc = null;
  let evidenceEntriesList = [];
  let claimsList = [];
  let evidenceById = new Map();

  if (evidencePath) {
    try {
      evidenceDoc = readJson(evidencePath);
      for (const sErr of validateWithContract(evidenceDoc, 'evidence-index.schema.json', 'evidence-index')) {
        const code = /unassigned|forbidden schema/.test(sErr) && /evidence_role/.test(sErr)
          ? 'unassigned_evidence_role'
          : 'evidence_schema';
        addErr(code, sErr);
      }
    } catch (err) {
      addErr('evidence_parse_error', `evidence-index.json 解析失败：${err.message}`);
    }
  }

  if (claimsPath) {
    try {
      claimsDoc = readJson(claimsPath);
      for (const sErr of validateWithContract(claimsDoc, 'claim-ledger.schema.json', 'claim-ledger')) {
        addErr('claims_schema', sErr);
      }
    } catch (err) {
      addErr('claims_parse_error', `claim-ledger.json 解析失败：${err.message}`);
    }
  }

  let corpusById = null;
  if (evidenceDoc && corpusPath) {
    try {
      const corpus = fs.readFileSync(corpusPath, 'utf8')
        .split(/\r?\n/)
        .filter((line) => line.trim() !== '')
        .map((line, index) => {
          try { return JSON.parse(line); }
          catch (err) { throw new Error(`normalized-corpus.jsonl 第 ${index + 1} 行解析失败：${err.message}`); }
        });
      const traceRes = validateEvidenceAgainstCorpus(evidenceDoc, corpus);
      corpusById = traceRes.corpusById;
      errors.push(...traceRes.errors);
      warnings.push(...traceRes.warnings);
    } catch (err) {
      addErr('corpus_parse_error', err.message);
    }
  }

  // Gate 2b: Validate optional analysis-dataset.jsonl (priority) or legacy coded-corpus.jsonl snapshot
  let datasetSnapshot = null;
  const datasetInfo = resolveAnalysisDatasetPath(runDir);
  if (datasetInfo) {
    const parsedDs = parseJsonlSnapshot(datasetInfo.path);
    for (const e of parsedDs.errors) addErr(e.code, e.message);
    if (parsedDs.errors.length === 0) {
      const dsVal = validateDatasetSnapshot(parsedDs.records, corpusById, {
        label: path.basename(datasetInfo.path),
      });
      for (const e of dsVal.errors) addErr(e.code, e.message);
      datasetSnapshot = {
        kind: datasetInfo.kind,
        path: datasetInfo.path,
        sha256: parsedDs.sha256,
        row_count: dsVal.rowCount,
        semantic_columns: dsVal.semanticColumns,
      };
    }
  }

  if (evidenceDoc && claimsDoc) {
    const ecRes = validateEvidenceAndClaims(evidenceDoc, claimsDoc, {
      corpusById,
      sourceById: sourceIndexDoc ? sourceById : null,
    });
    evidenceEntriesList = ecRes.entries;
    claimsList = ecRes.claims;
    evidenceById = ecRes.evidenceById;
    errors.push(...ecRes.errors);
    warnings.push(...ecRes.warnings);
  }

  // Gate 6a: Metrics ledger (ratio + scalar + arithmetic + partitions)
  const boundMetricIds = collectBoundMetricIds(reportSpec);
  let metricsDoc = null;
  let metrics = [];
  if (metricsPath) {
    try {
      metricsDoc = readJson(metricsPath);
      for (const sErr of validateWithContract(metricsDoc, 'metrics-ledger.schema.json', 'metrics-ledger')) {
        addErr('metrics_schema', sErr);
      }
      const mRes = validateMetrics(metricsDoc);
      metrics = mRes.metrics;
      errors.push(...mRes.errors);
      warnings.push(...mRes.warnings);
      const metricsById = new Map();
      for (const m of metrics) {
        if (m?.metric_id) metricsById.set(m.metric_id, m);
      }
      for (const boundId of boundMetricIds) {
        if (!metricsById.has(boundId)) {
          addErr('unknown_metric_ref', `report-spec.json 绑定的指标 ${boundId} 在 metrics-ledger.json 中不存在`);
        }
      }
    } catch (err) {
      addErr('metrics_parse_error', `metrics-ledger.json 解析失败：${err.message}`);
    }
  } else if (boundMetricIds.size > 0) {
    addErr('missing_metrics_ledger', 'report-spec.json 绑定了核心指标但缺少 metrics-ledger.json');
  }

  // Gate 6a-2: Upstream quantitative metric citation check (`upstream_metric_refs`)
  const upstreamMetricsRes = reportSpec
    ? resolveUpstreamMetricRefs(sourceIndexPath ?? runDir, reportSpec)
    : { citedCount: 0, resolved: [], registeredTokens: new Set(), errors: [] };
  for (const e of upstreamMetricsRes.errors) {
    addErr(e.code, e.message);
  }

  // Gate 6b + 7b: Report files existence, placeholders, offline HTML contract, metrics bidirectional scan, claim/handle closure
  const mdExists = fs.existsSync(reportMdPath);
  const htmlExists = fs.existsSync(reportHtmlPath);
  if (!mdExists) addErr('missing_report_md', '缺少 report.md');
  if (!htmlExists) addErr('missing_report_html', '缺少 report.html');

  const mdBuf = mdExists ? fs.readFileSync(reportMdPath) : null;
  const htmlBuf = htmlExists ? fs.readFileSync(reportHtmlPath) : null;
  const markdown = mdBuf ? mdBuf.toString('utf8') : '';
  const html = htmlBuf ? htmlBuf.toString('utf8') : '';
  const diskMdSha256 = mdBuf ? sha256(mdBuf) : null;
  const diskHtmlSha256 = htmlBuf ? sha256(htmlBuf) : null;
  const htmlVisibleAll = htmlExists ? extractHtmlVisibleText(html, { stripAppendix: false }) : '';
  const htmlVisibleBody = htmlExists ? extractHtmlVisibleText(html, { stripAppendix: true }) : '';
  const htmlVisibleNarrative = htmlExists ? extractHtmlVisibleText(html, { stripAppendix: true, stripMetricsLedger: true }) : '';
  const mdBody = mdExists ? extractMdBodyForNumberScan(markdown) : '';
  const mdNarrative = mdExists ? extractMdNarrativeForMetricCheck(markdown) : '';

  // Pre-compile expected single-source artifacts in memory so placeholder checks distinguish
  // legitimate verbatim user quotes containing `{{...}}` from real/hand-injected unresolved slots.
  const expectedCompiled = (reportSpec && evidenceDoc && claimsDoc)
    ? compileReportArtifacts({
        spec: reportSpec,
        evidenceDoc,
        claimsDoc,
        metricsDoc: metricsDoc ?? { schema_version: '2.0', metrics: [] },
        sourceIndexDoc,
        sourceIndexPath,
        upstreamMetrics: upstreamMetricsRes,
        validateMetricsSchema: false,
      })
    : null;

  const countPlaceholders = (text, re) => {
    const counts = new Map();
    for (const m of String(text ?? '').matchAll(re)) {
      counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
    }
    return counts;
  };
  const hasUnexpectedPlaceholders = (actualText, expectedText) => {
    if (typeof expectedText !== 'string') return hasPlaceholders(actualText);
    const re = /\{\{[^}]+\}\}|PLACEHOLDER|<!--\s*METHOD_MODULE\s*-->/g;
    const actual = countPlaceholders(actualText, re);
    const allowed = countPlaceholders(expectedText, re);
    for (const [tok, cnt] of actual) {
      if (cnt > (allowed.get(tok) ?? 0)) return true;
    }
    return false;
  };

  if (mdExists && hasUnexpectedPlaceholders(markdown, expectedCompiled?.ok ? expectedCompiled.mdOutput : null)) {
    addErr('unresolved_placeholders', 'report.md 含有未解析占位符');
  }
  if (htmlExists && hasUnexpectedPlaceholders(html, expectedCompiled?.ok ? expectedCompiled.htmlOutput : null)) {
    addErr('unresolved_placeholders', 'report.html 含有未解析占位符');
  }

  if (htmlExists) {
    const allowedHtmlPlaceholders = expectedCompiled?.ok
      ? countPlaceholders(expectedCompiled.htmlOutput, /\{\{[A-Z0-9_]+\}\}/g)
      : null;
    const htmlCheck = validateReportHtml(html, {
      path: reportHtmlPath,
      requires: ['id="answer"', 'id="data"', 'nav-toggle'],
      allowedPlaceholderCounts: allowedHtmlPlaceholders,
    });
    for (const w of htmlCheck.warnings) addWarn(w.code, `report.html: [${w.code}] ${w.message}`);
    for (const e of htmlCheck.errors) addErr(e.code, `report.html: [${e.code}] ${e.message}`);
  }

  // Forward whole-number metric token check scoped ONLY to metrics explicitly bound in report-spec.json
  // (metric_refs, method visual diagrams, or summary metric slots); check against narrative + diagram body
  // (excluding the auto-rendered full metrics ledger table) so bound metrics cannot silently vanish from
  // prose/diagrams, while unbound auxiliary backup aggregates never force prose bloat.
  if (metrics.length && boundMetricIds.size > 0 && mdExists && htmlExists) {
    for (const metric of metrics) {
      if (!boundMetricIds.has(metric.metric_id)) continue;
      for (const token of metric.report_tokens ?? []) {
        if (!containsMetricToken(mdNarrative, token)) {
          addErr('missing_metric_token', `report.md 缺少指标字面 ${metric.metric_id}: ${token}`);
        }
        if (!containsMetricToken(htmlVisibleNarrative, token)) {
          addErr('missing_metric_token', `report.html 缺少指标字面 ${metric.metric_id}: ${token}`);
        }
      }
    }
  }

  // Bidirectional unregistered-number reverse scan on BOTH report.md and report.html visible body text
  if (mdExists && htmlExists) {
    const registeredPool = buildRegisteredNumberPool({
      metrics,
      evidenceEntries: evidenceEntriesList,
      claims: claimsList,
      reportSpec,
      sourceIndexDoc,
      upstreamMetricTokens: upstreamMetricsRes.registeredTokens,
    });
    for (const [label, bodyText] of [['report.md', mdBody], ['report.html', htmlVisibleBody]]) {
      const unregistered = scanUnregisteredNumbers(bodyText, registeredPool);
      if (unregistered.size > 0) {
        const list = [...unregistered.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .slice(0, 15)
          .map(([n, c]) => (c > 1 ? `${n}×${c}` : n))
          .join('、');
        addErr(
          'unregistered_report_number',
          `${label} 正文出现 ${unregistered.size} 个未在 metrics-ledger.json 登记的数字：${list}`,
        );
      }
    }
  }

  // Report-to-ledger closure: every approved claim & every cited evidence handle must appear in BOTH report.md and report.html
  if (mdExists && htmlExists && claimsList.length > 0) {
    const normMd = normalizeWhitespace(markdown);
    const normHtml = normalizeWhitespace(htmlVisibleAll);
    const citedHandles = new Set();

    for (const claim of claimsList) {
      if (claim.status !== 'approved') continue;
      const claimText = normalizeWhitespace(claim.claim);
      if (claimText && !normMd.includes(claimText)) {
        addErr('missing_approved_claim_in_report', `approved 主张 ${claim.claim_id} 未出现在 report.md 正文中`);
      }
      if (claimText && !normHtml.includes(claimText)) {
        addErr('missing_approved_claim_in_report', `approved 主张 ${claim.claim_id} 未出现在 report.html 可见文本中`);
      }
      for (const eid of [...(claim.support_ids ?? []), ...(claim.counter_ids ?? [])]) {
        const ev = evidenceById.get(eid);
        if (ev?.handle) citedHandles.add(ev.handle);
      }
    }

    if (reportSpec?.cep_map && Array.isArray(reportSpec.cep_map.entries)) {
      for (const [idx, entry] of reportSpec.cep_map.entries.entries()) {
        for (const eid of entry?.evidence_ids ?? []) {
          const ev = evidenceById.get(eid);
          if (!ev) {
            addErr('unknown_cep_evidence_id', `report-spec.cep_map.entries[${idx}] 引用未知 evidence_id：${eid}`);
          } else if (ev.handle) {
            citedHandles.add(ev.handle);
          }
        }
      }
    }

    for (const handle of citedHandles) {
      if (!containsHandleToken(markdown, handle)) {
        addErr('missing_evidence_handle_in_report', `引用证据代号 ${handle} 未出现在 report.md 中`);
      }
      if (!containsHandleToken(htmlVisibleAll, handle)) {
        addErr('missing_evidence_handle_in_report', `引用证据代号 ${handle} 未出现在 report.html 中`);
      }
    }
  }

  // Gate 7c: Deterministic MD/HTML byte & SHA-256 compilation parity against report-spec.json + ledgers
  let parity = null;
  if (expectedCompiled && mdExists && htmlExists) {
    if (expectedCompiled.ok) {
      const expectedMdBuf = Buffer.from(expectedCompiled.mdOutput, 'utf8');
      const expectedHtmlBuf = Buffer.from(expectedCompiled.htmlOutput, 'utf8');
      parity = {
        md_sha256: diskMdSha256,
        expected_md_sha256: expectedCompiled.mdSha256,
        html_sha256: diskHtmlSha256,
        expected_html_sha256: expectedCompiled.htmlSha256,
        artifact_version: expectedCompiled.artifactVersion,
      };
      if (!mdBuf.equals(expectedMdBuf) || diskMdSha256 !== expectedCompiled.mdSha256) {
        addErr(
          'report_out_of_sync_with_spec',
          `report.md 与 report-spec.json 及关联清单重编译字节/SHA-256 不一致（disk SHA-256=${diskMdSha256}，expected SHA-256=${expectedCompiled.mdSha256}；请改写结构化输入后重跑 quali.mjs render）`,
        );
      }
      const versionMatch = html.match(/<meta\s+name=["']artifact-version["']\s+content=["']([^"']+)["']\s*\/?>/i);
      const htmlVersion = versionMatch?.[1] ?? null;
      if (!htmlBuf.equals(expectedHtmlBuf) || diskHtmlSha256 !== expectedCompiled.htmlSha256 || htmlVersion !== expectedCompiled.artifactVersion) {
        addErr(
          'report_out_of_sync_with_spec',
          `report.html 与 report-spec.json 及关联清单重编译字节/SHA-256 不一致（disk SHA-256=${diskHtmlSha256}，expected SHA-256=${expectedCompiled.htmlSha256}，artifact-version=${htmlVersion ?? 'missing'}，期望 ${expectedCompiled.artifactVersion}；禁止直接手改 HTML，请改写结构化输入后重跑 quali.mjs render）`,
        );
      }
    } else if (errors.length === 0) {
      for (const failure of expectedCompiled.failures ?? []) {
        addErr('report_compile_error', `单源重编失败：${failure}`);
      }
    }
  }

  const stats = {
    evidence_entries: evidenceEntriesList.length,
    total_claims: claimsList.length,
    approved_claims: claimsList.filter((c) => c.status === 'approved').length,
    metrics: metrics.length,
  };

  // Gate 8: Auto-register verified_analysis handoff on PASS
  let handoff = { registered: false };
  if (errors.length === 0 && !noRegister && sourceIndexPath && sourceIndexDoc && mdExists && htmlExists) {
    const reg = await registerVerifiedAnalysisHandoff({
      runDir,
      sourceIndexPath,
      sourceIndexDoc,
      evidencePath,
      claimsPath,
      metricsPath,
      reportMdPath,
      spec: reportSpec,
      stats,
      strictFiles,
      customHandoffId,
    });
    if (!reg.ok) {
      addErr('verified_analysis_registration_failed', reg.error);
    } else {
      handoff = reg;
    }
  }

  const valid = errors.length === 0;
  const payload = {
    ok: valid,
    command: 'check',
    run_dir: runDir,
    valid,
    stats,
    ...(datasetSnapshot ? { dataset_snapshot: datasetSnapshot } : {}),
    ...(parity ? { parity } : {}),
    errors,
    warnings,
    handoff,
  };

  const stderrLines = [];
  for (const w of warnings) stderrLines.push(`WARN [${w.code}] ${w.message}`);
  for (const e of errors) stderrLines.push(`FAIL [${e.code}] ${e.message}`);

  return {
    code: valid ? 0 : 1,
    stdout: JSON.stringify(payload, null, 2),
    stderr: stderrLines.length ? stderrLines.join('\n') : null,
  };
}

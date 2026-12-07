/**
 * Hard verification gate & verified_analysis handoff module (`quali.mjs check`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { cliFail, parseStrictArgs, strFlag } from './cli-args.mjs';
import { moduleScript } from './planners-modules.mjs';
import { compileReportArtifacts } from './render-core.mjs';
import { validateReportHtml } from './report-assembly.mjs';
import { findRawHtmlInObject, validateWithContract } from './schema.mjs';
import {
  hasPlaceholders,
  readJson,
  validateEvidenceAgainstCorpus,
  validateEvidenceAndClaims,
  validateMetrics,
} from '../validation-core.mjs';

export const CHECK_HELP = `用法：
  node quali.mjs check <run-dir> [选项]
  node quali.mjs check --help

唯一确定性定性完成门禁：
  1. 调用 planners-fact-check 校验 source-index.json，硬拦截 provenance="summary" 来源支撑 approved 主张；
  2. 校验 evidence-index.json 逐字回溯至 normalized-corpus.jsonl（含脱敏声明强制检查与短句防断章提示）；
  3. 强制校验独立说话者/独立语境支持、显式反证或反证检索记录、禁止 evidence_role="unassigned"；
  4. 校验 metrics-ledger.json（支持 ratio 与 scalar）百分比/分数复算及 MD+HTML 双向整词数字扫描；
  5. 校验所有 approved 主张与引用代号真实出现在 report.md 与 report.html、拦截 report-spec.json 原始 HTML；
  6. 通过后写出 verified-analysis.json 并经 planners-fact-check 登记为 verified_analysis 交接层。

选项：
  --strict-files           校验来源台账时缺失源文件视为硬错误
  --register-handoff       校验通过后显式执行 verified_analysis 登记（存在双格式报告与台账时默认开启）
  --no-register-handoff    仅执行校验，不写入 verified-analysis.json 或更新 source-index.json
  --handoff-id <source_id> 自定义 verified_analysis 登记的 source_id
`;

const PROVENANCE_RANK = { primary: 4, secondary: 3, press: 2, summary: 1 };
const SAFE_SOURCE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const STALE_SELF_HANDOFF_CODES = new Set([
  'origin_hash_mismatch',
  'origin_bytes_mismatch',
  'verified_analysis_artifact_hash_mismatch',
  'audit_layer_hash_mismatch',
]);

function findSelfHandoffPrefixes(siDoc, siPath, runDir) {
  const siDir = path.dirname(siPath);
  const expectedManifest = path.resolve(runDir, 'verified-analysis.json');
  const prefixes = new Set();
  (siDoc?.sources ?? []).forEach((s, idx) => {
    if (s?.audit_layer?.mode !== 'verified_analysis') return;
    if (s.audit_layer.upstream_source_index) return;
    if (!s.audit_layer.path) return;
    if (path.resolve(siDir, s.audit_layer.path) === expectedManifest) {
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

function stripThousands(s) {
  return String(s).replace(/[,，]/g, '');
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

function extractHtmlVisibleText(html, { stripAppendix = false } = {}) {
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
  const text = decodeHtmlEntities(src.replace(/<[^>]+>/g, ' '));
  return text.replace(/\s+/g, ' ').trim();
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
 */
export function containsMetricToken(text, token) {
  if (!/^\d/.test(token)) return text.includes(token);
  const haystack = stripThousands(text);
  const needle = escapeRegExp(stripThousands(token));
  return new RegExp(`(?<![\\d.])${needle}(?![\\d.])`).test(haystack);
}

function containsHandleToken(text, handle) {
  const escaped = escapeRegExp(handle);
  return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`).test(text);
}

function buildRegisteredNumberPool({ metrics, evidenceEntries, reportSpec, sourceIndexDoc }) {
  const registered = new Set();
  const addFromStr = (str) => {
    const s = stripThousands(String(str ?? ''));
    for (const m of s.matchAll(/\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?%?/g)) {
      const cleaned = m[0].replace(/\s+/g, '');
      registered.add(cleaned);
      if (cleaned.endsWith('%')) registered.add(cleaned.slice(0, -1));
      if (cleaned.includes('/')) {
        for (const p of cleaned.split('/')) registered.add(p);
      }
    }
  };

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
    addFromStr(ev.text);
    addFromStr(ev.actor_identity);
    addFromStr(ev.context);
  }
  for (const ds of reportSpec?.data_sources ?? []) {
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
    }
  }
  for (const src of sourceIndexDoc?.sources ?? []) {
    if (src?.coverage?.counts && typeof src.coverage.counts === 'object') {
      for (const val of Object.values(src.coverage.counts)) {
        if (typeof val === 'number') registered.add(String(val));
      }
    }
  }

  return registered;
}

function scanUnregisteredNumbers(text, registered) {
  const scrubbed = String(text ?? '')
    .replace(/[0-9a-f]{12,}/gi, ' ')
    .replace(/\d{4}[-/.年]\d{1,2}(?:[-/.月]\d{1,2}日?)?/g, ' ')
    .replace(/\d{4}\s*年/g, ' ')
    .replace(/\d+(?:\.\d+)?°/g, ' ')
    .replace(/\b[A-Za-z]+\d+[A-Za-z0-9-]*\b/g, ' ');

  const found = new Map();
  // Match fractions (A/B), percentages (X% / X％), and multi-digit numbers
  const re = /(?<![A-Za-z\d.,])\d[\d,]*(?:\.\d+)?(?:\s*\/\s*\d[\d,]*(?:\.\d+)?|[%％])?(?![\d.])/g;
  for (const m of scrubbed.matchAll(re)) {
    const raw = m[0].replace('％', '%').replace(/\s+/g, '');
    const norm = stripThousands(raw);
    if (registered.has(norm)) continue;

    const isPct = norm.endsWith('%');
    const isFrac = norm.includes('/');
    if (!isPct && !isFrac) {
      const digitsOnly = norm.replace(/[^\d]/g, '');
      if (digitsOnly.length <= 2) continue;
      if (/^(?:19|20)\d{2}$/.test(norm)) continue;
    }
    found.set(norm, (found.get(norm) ?? 0) + 1);
  }
  return found;
}

function computeProvenanceCeiling(provenances) {
  let best = null;
  let bestRank = 0;
  for (const p of provenances) {
    const rank = PROVENANCE_RANK[p] || 0;
    if (rank > bestRank) {
      bestRank = rank;
      best = p;
    }
  }
  return best;
}

function makeDefaultHandoffId(spec) {
  const methodSlug = spec?.method ? String(spec.method).replace(/[^A-Za-z0-9._-]+/g, '-') : 'run';
  return `quali-verified-${methodSlug}`;
}

function registerVerifiedAnalysisHandoff({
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
    (s) => s.audit_layer?.mode !== 'verified_analysis' && s.source_id !== handoffId,
  );
  const derivedFromSources = upstreamSources.map((s) => s.source_id);
  const readableProvs = upstreamSources
    .filter((s) => s.coverage?.status !== 'unread' && s.coverage?.status !== 'excluded' && s.provenance)
    .map((s) => s.provenance);
  const provenanceCeiling = computeProvenanceCeiling(readableProvs);

  if (derivedFromSources.length === 0 || !provenanceCeiling) {
    return {
      ok: false,
      error: 'source-index.json 中不存在带合法 provenance 的可读上游原始来源，无法登记 verified_analysis',
    };
  }

  const manifestPath = path.join(runDir, 'verified-analysis.json');
  const codedCorpusPath = firstExisting([
    path.join(runDir, 'coded-corpus.jsonl'),
    path.join(runDir, 'work', '03_analysis', 'coded-corpus.jsonl'),
  ]);

  const rawArtifactPairs = [
    { role: 'evidence_index', abs: evidencePath },
    { role: 'claim_ledger', abs: claimsPath },
    ...(metricsPath ? [{ role: 'metrics_ledger', abs: metricsPath }] : []),
    { role: 'report_markdown', abs: reportMdPath },
    ...(codedCorpusPath ? [{ role: 'coded_corpus', abs: codedCorpusPath }] : []),
  ];

  const manifestArtifacts = rawArtifactPairs.map(({ role, abs }) => ({
    role,
    path: toPosixRelative(runDir, abs),
  }));

  const roleText = `已验证定性分析报告（${spec?.meta?.method_name || 'planners-quali-box'}）`;
  const methodTag = spec?.method ? `planners-quali-box/v3:${spec.method}` : 'planners-quali-box/v3';

  const manifest = {
    contract_version: 'verified-analysis/1.0.0',
    source_id: handoffId,
    report_path: toPosixRelative(runDir, reportMdPath),
    kind: 'document',
    role: roleText,
    method: methodTag,
    source_index: toPosixRelative(runDir, sourceIndexPath),
    derived_from_sources: derivedFromSources,
    analysis_artifacts: manifestArtifacts,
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

  const factCheckCli = moduleScript('planners-fact-check', 'scripts/fact-check.mjs');
  const regArgs = [
    'ledger', 'register', sourceIndexPath,
    '--id', handoffId,
    '--path', toPosixRelative(sourceRoot, reportMdPath),
    '--kind', 'document',
    '--role', roleText,
    '--provenance', provenanceCeiling,
    '--mode', 'verified_analysis',
    '--audit-path', toPosixRelative(indexDir, manifestPath),
    '--audit-method', methodTag,
    '--analysis-artifacts', JSON.stringify(indexArtifacts),
    '--derived-from-sources', JSON.stringify(derivedFromSources),
    '--counts', JSON.stringify(manifest.counts),
    '--stamp',
    ...(strictFiles ? ['--strict-files'] : []),
  ];

  const regRes = spawnSync(process.execPath, [factCheckCli, ...regArgs], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (regRes.status !== 0) {
    return {
      ok: false,
      error: `fact-check ledger register verified_analysis 失败：${(regRes.stderr || regRes.stdout || '').trim()}`,
    };
  }

  let regJson = null;
  try { regJson = JSON.parse(regRes.stdout); } catch { /* ignore */ }

  return {
    ok: true,
    registered: true,
    source_id: handoffId,
    provenance: provenanceCeiling,
    manifest_path: manifestPath,
    derived_from_sources: derivedFromSources,
    analysis_artifacts: manifestArtifacts.map((a) => a.path),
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
      const factCheckCli = moduleScript('planners-fact-check', 'scripts/fact-check.mjs');
      const valArgs = ['ledger', 'validate', sourceIndexPath, ...(strictFiles ? ['--strict-files'] : [])];
      const valRes = spawnSync(process.execPath, [factCheckCli, ...valArgs], {
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      });
      let valJson = null;
      try { valJson = JSON.parse(valRes.stdout); } catch { /* handled below */ }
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
  }

  // Gate 7a: Validate report-spec.json contract & reject raw HTML if present
  let reportSpec = null;
  if (reportSpecPath) {
    try {
      reportSpec = readJson(reportSpecPath);
      for (const sErr of validateWithContract(reportSpec, 'report-spec.schema.json', 'report-spec')) {
        addErr('report_spec_schema', sErr);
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
    } catch (err) {
      addErr('metrics_parse_error', `metrics-ledger.json 解析失败：${err.message}`);
    }
  } else if (Array.isArray(reportSpec?.metric_refs) && reportSpec.metric_refs.length > 0) {
    addErr('missing_metrics_ledger', 'report-spec.json 引用了 metric_refs 但缺少 metrics-ledger.json');
  }

  // Gate 6b + 7b: Report files existence, placeholders, offline HTML contract, metrics bidirectional scan, claim/handle closure
  const mdExists = fs.existsSync(reportMdPath);
  const htmlExists = fs.existsSync(reportHtmlPath);
  if (!mdExists) addErr('missing_report_md', '缺少 report.md');
  if (!htmlExists) addErr('missing_report_html', '缺少 report.html');

  const markdown = mdExists ? fs.readFileSync(reportMdPath, 'utf8') : '';
  const html = htmlExists ? fs.readFileSync(reportHtmlPath, 'utf8') : '';
  const htmlVisibleAll = htmlExists ? extractHtmlVisibleText(html, { stripAppendix: false }) : '';
  const htmlVisibleBody = htmlExists ? extractHtmlVisibleText(html, { stripAppendix: true }) : '';
  const mdBody = mdExists ? extractMdBodyForNumberScan(markdown) : '';

  if (mdExists && hasPlaceholders(markdown)) {
    addErr('unresolved_placeholders', 'report.md 含有未解析占位符');
  }
  if (htmlExists && hasPlaceholders(html)) {
    addErr('unresolved_placeholders', 'report.html 含有未解析占位符');
  }

  if (htmlExists) {
    const htmlCheck = validateReportHtml(html, {
      path: reportHtmlPath,
      requires: ['id="answer"', 'id="data"', 'nav-toggle'],
    });
    for (const w of htmlCheck.warnings) addWarn(w.code, `report.html: [${w.code}] ${w.message}`);
    for (const e of htmlCheck.errors) addErr(e.code, `report.html: [${e.code}] ${e.message}`);
  }

  // Forward whole-number metric token check on BOTH report.md and report.html visible text
  if (metrics.length && mdExists && htmlExists) {
    for (const metric of metrics) {
      for (const token of metric.report_tokens ?? []) {
        if (!containsMetricToken(markdown, token)) {
          addErr('missing_metric_token', `report.md 缺少指标字面 ${metric.metric_id}: ${token}`);
        }
        if (!containsMetricToken(htmlVisibleAll, token)) {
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
      reportSpec,
      sourceIndexDoc,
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

    for (const handle of citedHandles) {
      if (!containsHandleToken(markdown, handle)) {
        addErr('missing_evidence_handle_in_report', `引用证据代号 ${handle} 未出现在 report.md 中`);
      }
      if (!containsHandleToken(htmlVisibleAll, handle)) {
        addErr('missing_evidence_handle_in_report', `引用证据代号 ${handle} 未出现在 report.html 中`);
      }
    }
  }

  // Gate 7c: Deterministic MD/HTML compilation parity against report-spec.json + ledgers (blocks direct hot-patching)
  if (reportSpec && evidenceDoc && claimsDoc && mdExists && htmlExists) {
    const expected = compileReportArtifacts({
      spec: reportSpec,
      evidenceDoc,
      claimsDoc,
      metricsDoc: metricsDoc ?? { schema_version: '2.0', metrics: [] },
      sourceIndexDoc,
      validateMetricsSchema: false,
    });
    if (expected.ok) {
      const normEol = (s) => String(s ?? '').replace(/\r\n/g, '\n');
      if (normEol(markdown) !== normEol(expected.mdOutput)) {
        addErr(
          'report_out_of_sync_with_spec',
          'report.md 与 report-spec.json 及账本重编译结果不一致（疑似直接手改 report.md；请改写结构化输入后重跑 quali.mjs render）',
        );
      }
      const versionMatch = html.match(/<meta\s+name=["']artifact-version["']\s+content=["']([^"']+)["']\s*\/?>/i);
      const htmlVersion = versionMatch?.[1] ?? null;
      if (normEol(html) !== normEol(expected.htmlOutput) || htmlVersion !== expected.artifactVersion) {
        addErr(
          'report_out_of_sync_with_spec',
          `report.html 与 report-spec.json 及账本重编译结果不一致（artifact-version=${htmlVersion ?? 'missing'}，期望 ${expected.artifactVersion}；请改写结构化输入后重跑 quali.mjs render）`,
        );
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
    const reg = registerVerifiedAnalysisHandoff({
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

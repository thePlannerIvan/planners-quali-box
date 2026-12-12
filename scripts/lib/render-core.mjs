/**
 * Single-source MD + HTML compiler deep module (`quali.mjs render`).
 *
 * Compiles BOTH `report.md` and offline single-file `report.html` from a single
 * structured `report-spec.json` + `evidence-index.json` + `claim-ledger.json` +
 * optional `metrics-ledger.json` + optional `source-index.json`, guaranteeing
 * 100% claim/number/handle parity, zero raw HTML in spec, clean reader handles in
 * main body, machine locators confined to collapsed Appendix, canonical watermark,
 * and deterministic `<meta name="artifact-version">`.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cliFail, parseStrictArgs, strFlag } from './cli-args.mjs';
import {
  parseJsonlSnapshot,
  resolveAnalysisDatasetPath,
  resolveNormalizedCorpusPath,
  validateDatasetSnapshot,
} from './dataset-snapshot.mjs';
import { escHtml, escMdCell, humanizeEvidenceRole, renderCepMapSection, renderMethodSection } from './method-renderers.mjs';
import { resolveUpstreamMetricRefs } from './quanti-metrics.mjs';
import { assembleReport, CANONICAL_WATERMARK, writeVerifiedReportPair } from './report-assembly.mjs';
import { findRawHtmlInObject, validateWithContract } from './schema.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKILL_DIR = path.resolve(HERE, '..', '..');
const REPORT_SHELL_PATH = path.join(SKILL_DIR, 'assets', 'report-shell.html');

export const RENDER_HELP = `用法：
  node quali.mjs render <run-dir> [选项]
  node quali.mjs render --help

从单一结构化 report-spec.json + evidence-index.json + claim-ledger.json（及可选
metrics-ledger.json / source-index.json / analysis-dataset.jsonl / upstream_metric_refs）同步编译内容 100% 同源的
report.md 与离线单文件 report.html（禁止在 JSON 中嵌入原始 HTML 片段）。

分析底表快照校验：
  若运行目录存在不可变分析底表 analysis-dataset.jsonl（或存量 coded-corpus.jsonl，按
  analysis-dataset.jsonl > coded-corpus.jsonl 优先自动发现），render 会在落盘前校验其
  record_id 与不可变原始列完整性，并在回执 JSON 中透传 dataset_snapshot 摘要。

选项：
  --spec <path>          指定 report-spec.json 路径（默认 <run-dir>/report-spec.json）
  --evidence <path>      指定 evidence-index.json 路径（默认 <run-dir>/evidence-index.json）
  --claims <path>        指定 claim-ledger.json 路径（默认 <run-dir>/claim-ledger.json）
  --metrics <path>       指定 metrics-ledger.json 路径（默认 <run-dir>/metrics-ledger.json）
  --source-index <path>  指定 source-index.json 路径（默认 <run-dir>/source-index.json）
  --dataset <path>       可选：显式指定不可变分析底表 analysis-dataset.jsonl（向后兼容 coded-corpus.jsonl）
  --corpus <path>        可选：指定 normalized-corpus.jsonl 路径用于联动校验分析底表原始列
  --out-md <path>        指定 report.md 输出路径（默认 <run-dir>/report.md）
  --out-html <path>      指定 report.html 输出路径（默认 <run-dir>/report.html）
`;

function firstExisting(candidates) {
  return candidates.find((p) => p && fs.existsSync(p)) ?? null;
}

function readJsonStrict(filePath, label) {
  if (!filePath || !fs.existsSync(filePath)) {
    cliFail(`缺少 ${label}：${filePath ?? '(未提供)'}`, 1);
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    cliFail(`${label} 不是合法 JSON (${filePath})：${err.message}`, 1);
  }
}

function confidenceClass(level) {
  if (level === '高') return 'confidence--high';
  if (level === '中') return 'confidence--mid';
  return 'confidence--low';
}

function identityLabel(status) {
  if (status === 'verified') return '身份已确证';
  if (status === 'inferred') return '身份推断';
  return '身份未知';
}

export const PROVENANCE_DISPLAY_MAP = {
  source: '原始输入',
  verified_derived: '核验分析产物',
  unverified_summary: '无原件摘要',
  // Graceful read-only display fallback for legacy source-index/2.1.0 values
  primary: '原始输入',
  secondary: '原始输入',
  press: '原始输入',
  summary: '无原件摘要',
};

const COVERAGE_DISPLAY_MAP = {
  full: '完整覆盖',
  partial: '部分覆盖',
  sampled: '抽样覆盖',
  excluded: '已排除',
  unread: '未读取',
};

const CLAIM_STATUS_DISPLAY_MAP = {
  approved: '已核实',
  hypothesis: '待验证假设',
  downgraded: '降级诊断',
  rejected: '已驳回',
};

export function humanizeProvenance(val) {
  const key = String(val ?? '').trim();
  return PROVENANCE_DISPLAY_MAP[key] ?? key;
}

function humanizeCoverage(val) {
  const key = String(val ?? '').trim();
  return COVERAGE_DISPLAY_MAP[key] ?? key;
}

function humanizeClaimStatus(val) {
  const key = String(val ?? '').trim();
  return CLAIM_STATUS_DISPLAY_MAP[key] ?? key;
}

function normalizeClaimNature(val) {
  return val === 'generative_hypothesis' ? 'generative_hypothesis' : 'empirical';
}

function humanizeClaimNature(nature) {
  return nature === 'generative_hypothesis' ? '激发性假说' : '语料实证';
}

function claimNatureClass(nature) {
  return nature === 'generative_hypothesis' ? 'nature-tag--generative' : 'nature-tag--empirical';
}

function formatMetricExpression(metric) {
  if (metric.kind === 'scalar') {
    return `${metric.value}${metric.unit}（${metric.denominator_note}）`;
  }
  const pct = Math.round((metric.numerator / metric.denominator) * 1000) / 10;
  const pctStr = Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
  return `${metric.numerator}/${metric.denominator}（${pctStr}）`;
}

function renderEvidenceItemHtml(ev) {
  return `<li><code>[${escHtml(ev.handle)}]</code><span class="evidence-meta"><b>${escHtml(ev.actor_identity)}</b>（${escHtml(humanizeEvidenceRole(ev.evidence_role))} · ${escHtml(identityLabel(ev.identity_status))}）</span>「${escHtml(ev.text)}」${ev.context ? ` <span class="evidence-meta">（语境：${escHtml(ev.context)}）</span>` : ''}${ev.redaction_note ? ` <span class="evidence-meta">[已脱敏]</span>` : ''}</li>`;
}

function renderEvidenceItemMd(ev) {
  const ctx = ev.context ? `（语境：${ev.context}）` : '';
  const red = ev.redaction_note ? ' [已脱敏]' : '';
  return `  - [${ev.handle}] ${ev.actor_identity}（${humanizeEvidenceRole(ev.evidence_role)} · ${identityLabel(ev.identity_status)}）：「${ev.text}」${ctx}${red}`;
}

function buildMetricsSection(metrics) {
  if (!metrics.length) return { md: '', html: '' };
  const mdLines = [
    '## 关键指标汇总表',
    '',
    '| 指标 | 类型 | 计算值与口径 | 报告字面 | 筛选条件 |',
    '|---|---|---|---|---|',
  ];
  const rowsHtml = [];

  for (const m of metrics) {
    const kindLabel = m.kind === 'scalar' ? '标量统计' : '比率/构成';
    const expr = formatMetricExpression(m);
    const tokens = (m.report_tokens ?? []).join(' / ');
    mdLines.push(
      `| ${escMdCell(m.label)} | ${kindLabel} | ${escMdCell(expr)} | ${escMdCell(tokens)} | ${escMdCell(m.filter)} |`,
    );
    rowsHtml.push(`<tr>
      <td><b>${escHtml(m.label)}</b></td>
      <td>${escHtml(kindLabel)}</td>
      <td class="num">${escHtml(expr)}</td>
      <td class="num"><code>${escHtml(tokens)}</code></td>
      <td>${escHtml(m.filter)}</td>
    </tr>`);
  }

  const html = `<section class="section" id="metrics" data-nav-title="指标汇总" tabindex="-1">
    <p class="eyebrow">指标汇总</p>
    <h2>关键指标汇总表</h2>
    <p class="dek">正文与图表数值均源自本复算汇总表；完整明细表默认折叠，按需展开核对口径与筛选条件。</p>
    <details class="fold fold--panel" data-fold="metrics-ledger">
      <summary>展开完整关键指标汇总表</summary>
      <div class="table-wrap"><table>
        <thead><tr><th>指标</th><th>类型</th><th class="num">计算值与口径</th><th class="num">报告字面</th><th>筛选条件</th></tr></thead>
        <tbody>${rowsHtml.join('\n')}</tbody>
      </table></div>
    </details>
  </section>`;

  return { md: mdLines.join('\n'), html };
}

function buildUpstreamMetricsAppendix(resolvedUpstreamMetrics) {
  if (!Array.isArray(resolvedUpstreamMetrics) || resolvedUpstreamMetrics.length === 0) {
    return { mdLines: [], html: '' };
  }
  const mdLines = [
    '### 上游定量基准指标溯源',
    '',
    '| 指标说明 | 来源 source_id | 结果 result_id | 核验值 | 口径 / 置信区间 / 方法 | 来源等级 |',
    '|---|---|---|---|---|---|',
  ];
  const rowsHtml = [];

  for (const m of resolvedUpstreamMetrics) {
    const provLabel = humanizeProvenance(m.provenance);
    mdLines.push(
      `| ${escMdCell(m.label)} | \`${escMdCell(m.source_id)}\` | \`${escMdCell(m.result_id)}\` | ${escMdCell(m.display_value)} | ${escMdCell(m.meta_summary)} | ${escMdCell(provLabel)} |`,
    );
    const valCellClass = m.kind === 'scalar' ? ' class="num"' : '';
    rowsHtml.push(
      `<tr><td><b>${escHtml(m.label)}</b></td><td><code>${escHtml(m.source_id)}</code></td><td><code>${escHtml(m.result_id)}</code></td><td${valCellClass}>${escHtml(m.display_value)}</td><td>${escHtml(m.meta_summary)}</td><td>${escHtml(provLabel)}</td></tr>`,
    );
  }
  mdLines.push('');

  const html = `\n          <details class="fold fold--panel" data-fold="upstream-metrics"><summary>上游定量基准指标溯源（${resolvedUpstreamMetrics.length} 项）</summary><div class="table-wrap"><table><thead><tr><th>指标说明</th><th>来源 source_id</th><th>结果 result_id</th><th class="num">核验值</th><th>口径 / 置信区间 / 方法</th><th>来源等级</th></tr></thead><tbody>${rowsHtml.join('')}</tbody></table></div></details>`;

  return { mdLines, html };
}

const INLINE_SUPPORT_LIMIT = 2;

function buildClaimThemeMap(spec, claims = []) {
  const map = new Map();
  if (spec?.method !== 'inductive-thematic' || !Array.isArray(spec?.method_visual?.themes)) {
    return map;
  }
  const add = (claimId, theme) => {
    if (!claimId) return;
    const list = map.get(claimId) ?? [];
    if (!list.includes(theme)) list.push(theme);
    map.set(claimId, list);
  };
  for (const theme of spec.method_visual.themes) {
    for (const cid of theme.claim_ids ?? []) {
      add(cid, theme);
    }
  }
  for (const claim of claims) {
    if (map.has(claim.claim_id) || !claim.theme) continue;
    const key = String(claim.theme).trim();
    const matched = spec.method_visual.themes.find((t) => t.theme_id === key || t.name === key);
    if (matched) add(claim.claim_id, matched);
  }
  return map;
}

function renderThemeAnchorsHtml(linkedThemes) {
  if (!Array.isArray(linkedThemes) || linkedThemes.length === 0) return '';
  const badges = linkedThemes.map((t) => {
    const stat = t.count !== undefined && t.denominator !== undefined
      ? ` · ${t.count}/${t.denominator}${t.percentage !== undefined ? ` (${t.percentage}%)` : ''}`
      : '';
    return `<span class="status-tag status-tag--accent">${escHtml(t.theme_id)} · ${escHtml(t.name)}${escHtml(stat)}</span>`;
  });
  return `<div class="finding-anchors">${badges.join('')}</div>`;
}

function buildFindingsSection(claims, evidenceById, { themeByClaimId = new Map() } = {}) {
  const mdLines = ['## 主张、支持原音与反证', ''];
  const cardsHtml = [];

  for (const [idx, c] of claims.entries()) {
    const seq = String(idx + 1).padStart(2, '0');
    const statusLabel = humanizeClaimStatus(c.status);
    const claimNature = normalizeClaimNature(c.claim_nature);
    const natureLabel = humanizeClaimNature(claimNature);
    const heading = c.title ? `核心主张 ${seq} · ${c.title}` : `核心主张 ${seq}`;
    const supports = (c.support_ids ?? []).map((id) => evidenceById.get(id)).filter(Boolean);
    const counters = (c.counter_ids ?? []).map((id) => evidenceById.get(id)).filter(Boolean);
    const linkedThemes = themeByClaimId.get(c.claim_id) ?? [];

    mdLines.push(`### ${heading}`);
    mdLines.push(`- **主张（${statusLabel}${c.single_source_downgrade ? ' · 单源降信' : ''}）**：${c.claim}`);
    if (c.reasoning) mdLines.push(`- **推理说明**：${c.reasoning}`);
    mdLines.push(`- **置信度**：${c.confidence} · ${natureLabel} —— ${c.confidence_reason}`);
    mdLines.push(`- **适用边界**：${c.boundary}`);
    if (supports.length) {
      mdLines.push('- **支持原音**：');
      for (const ev of supports) mdLines.push(renderEvidenceItemMd(ev));
    }
    if (counters.length) {
      mdLines.push('- **反证原音**：');
      for (const ev of counters) mdLines.push(renderEvidenceItemMd(ev));
    } else if (c.counter_search_note) {
      mdLines.push(`- **反证检索记录**：${c.counter_search_note}`);
    }
    mdLines.push('');

    const inlineSupports = supports.slice(0, INLINE_SUPPORT_LIMIT);
    const extraSupports = supports.slice(INLINE_SUPPORT_LIMIT);

    const inlineSupportHtml = inlineSupports.length
      ? `<ul class="evidence evidence--inline">${inlineSupports.map(renderEvidenceItemHtml).join('\n')}</ul>`
      : '';
    const extraSupportHtml = extraSupports.length
      ? `<details class="fold" data-fold="extra-supports"><summary>展开其余佐证原音</summary><ul class="evidence">${extraSupports.map(renderEvidenceItemHtml).join('\n')}</ul></details>`
      : '';
    const counterHtml = counters.length
      ? `<details class="fold fold--counter" data-fold="counter-evidence"><summary>展开反证原音与边界记录</summary><div class="counter"><b>反证原音：</b><ul class="evidence">${counters.map(renderEvidenceItemHtml).join('\n')}</ul></div></details>`
      : `<details class="fold fold--counter" data-fold="counter-evidence"><summary>展开反证检索记录</summary><p class="counter-note"><b>反证检索记录：</b>${escHtml(c.counter_search_note || '未提供反证记录')}</p></details>`;

    cardsHtml.push(`<article class="finding" data-claim-id="${escHtml(c.claim_id)}" data-claim-nature="${escHtml(claimNature)}">
      <div class="finding-head"><span class="eyebrow">核心主张 ${seq} · ${escHtml(statusLabel)}${c.single_source_downgrade ? ' · 单源降信' : ''}</span>${renderThemeAnchorsHtml(linkedThemes)}</div>
      <h3>${escHtml(c.title || c.claim)}</h3>
      ${c.title ? `<p class="reasoning"><b>主张：</b>${escHtml(c.claim)}</p>` : ''}
      ${c.reasoning ? `<p class="reasoning">${escHtml(c.reasoning)}</p>` : ''}
      ${inlineSupportHtml}
      ${extraSupportHtml}
      ${counterHtml}
      <div class="finding-foot">
        <div class="finding-tags">
          <span class="nature-tag ${claimNatureClass(claimNature)}" data-claim-nature="${escHtml(claimNature)}">${escHtml(natureLabel)}</span>
          <span class="confidence ${confidenceClass(c.confidence)}">置信度：${escHtml(c.confidence)} · ${escHtml(c.confidence_reason)}</span>
        </div>
        <p class="boundary-note"><b>边界：</b>${escHtml(c.boundary)}</p>
      </div>
    </article>`);
  }

  const html = `<section class="section" id="findings" data-nav-title="主张与证据" tabindex="-1">
    <p class="eyebrow">主张与取证</p>
    <h2>主张、精选原音与反证</h2>
    ${cardsHtml.join('\n')}
  </section>`;

  return { md: mdLines.join('\n').trimEnd(), html };
}

function ensureArtifactVersionSlot(frameHtml, artifactVersion) {
  if (frameHtml.includes('{{ARTIFACT_VERSION}}')) {
    return frameHtml;
  }
  const metaTag = `<meta name="artifact-version" content="${artifactVersion}">`;
  if (frameHtml.includes('<meta name="author"')) {
    return frameHtml.replace(/(<meta name="author"[^>]*>)/, `$1\n  ${metaTag}`);
  }
  if (frameHtml.includes('</head>')) {
    return frameHtml.replace('</head>', `  ${metaTag}\n</head>`);
  }
  return frameHtml;
}

/**
 * Pure deterministic compiler from structured spec + ledgers -> { mdOutput, htmlOutput, artifactVersion }.
 * Shared by `quali.mjs render` (write-out) and `quali.mjs check` (anti-hot-patch parity verification).
 */
export function compileReportArtifacts({
  spec,
  evidenceDoc,
  claimsDoc,
  metricsDoc = { schema_version: '2.0', metrics: [] },
  sourceIndexDoc = null,
  sourceIndexPath = null,
  upstreamMetrics = null,
  validateMetricsSchema = false,
}) {
  const failures = [];
  for (const err of validateWithContract(spec, 'report-spec.schema.json', 'report-spec')) {
    failures.push(`report-spec schema: ${err}`);
  }
  const htmlHits = findRawHtmlInObject(spec, 'report-spec');
  for (const hit of htmlHits) {
    failures.push(`raw_html_in_report_spec: ${hit.path} 包含原始 HTML 片段 ${JSON.stringify(hit.tag)}`);
  }
  for (const err of validateWithContract(evidenceDoc, 'evidence-index.schema.json', 'evidence-index')) {
    failures.push(`evidence-index schema: ${err}`);
  }
  for (const err of validateWithContract(claimsDoc, 'claim-ledger.schema.json', 'claim-ledger')) {
    failures.push(`claim-ledger schema: ${err}`);
  }
  if (validateMetricsSchema) {
    for (const err of validateWithContract(metricsDoc, 'metrics-ledger.schema.json', 'metrics-ledger')) {
      failures.push(`metrics-ledger schema: ${err}`);
    }
  }

  const evidenceById = new Map();
  const seenHandles = new Set();
  for (const ev of evidenceDoc?.entries ?? []) {
    if (evidenceById.has(ev.evidence_id)) failures.push(`duplicate evidence_id: ${ev.evidence_id}`);
    evidenceById.set(ev.evidence_id, ev);
    if (seenHandles.has(ev.handle)) failures.push(`duplicate evidence handle: ${ev.handle}`);
    seenHandles.add(ev.handle);
  }

  const claimsById = new Map();
  for (const c of claimsDoc?.claims ?? []) {
    if (claimsById.has(c.claim_id)) failures.push(`duplicate claim_id: ${c.claim_id}`);
    claimsById.set(c.claim_id, c);
  }

  const metricsById = new Map();
  for (const m of metricsDoc?.metrics ?? []) {
    if (metricsById.has(m.metric_id)) failures.push(`duplicate metric_id: ${m.metric_id}`);
    metricsById.set(m.metric_id, m);
  }

  const selectedClaims = [];
  const claimRefSet = new Set(spec?.claim_refs ?? []);
  for (const cid of spec?.claim_refs ?? []) {
    const claim = claimsById.get(cid);
    if (!claim) failures.push(`report-spec.claim_refs 引用未知 claim_id：${cid}`);
    else selectedClaims.push(claim);
  }
  for (const c of claimsDoc?.claims ?? []) {
    if (c.status === 'approved' && !claimRefSet.has(c.claim_id)) {
      failures.push(`approved claim ${c.claim_id} 未纳入 report-spec.claim_refs`);
    }
  }

  const selectedMetrics = [];
  if (Array.isArray(spec?.metric_refs) && spec.metric_refs.length > 0) {
    for (const mid of spec.metric_refs) {
      const m = metricsById.get(mid);
      if (!m) failures.push(`report-spec.metric_refs 引用未知 metric_id：${mid}`);
      else selectedMetrics.push(m);
    }
    const refSet = new Set(spec.metric_refs);
    for (const m of metricsDoc?.metrics ?? []) {
      if (!refSet.has(m.metric_id)) selectedMetrics.push(m);
    }
  } else {
    selectedMetrics.push(...(metricsDoc?.metrics ?? []));
  }

  const usedEvidenceIds = new Set();
  for (const c of selectedClaims) {
    for (const eid of [...(c.support_ids ?? []), ...(c.counter_ids ?? [])]) {
      if (!evidenceById.has(eid)) failures.push(`claim ${c.claim_id} 引用未知 evidence_id：${eid}`);
      else usedEvidenceIds.add(eid);
    }
  }
  const collectVisualEvidenceIds = (node, scopeLabel = 'method_visual') => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((item) => collectVisualEvidenceIds(item, scopeLabel));
      return;
    }
    if (Array.isArray(node.evidence_ids)) {
      for (const eid of node.evidence_ids) {
        if (!evidenceById.has(eid)) failures.push(`${scopeLabel} 引用未知 evidence_id：${eid}`);
        else usedEvidenceIds.add(eid);
      }
    }
    for (const val of Object.values(node)) collectVisualEvidenceIds(val, scopeLabel);
  };
  collectVisualEvidenceIds(spec?.method_visual, 'method_visual');
  collectVisualEvidenceIds(spec?.cep_map, 'cep_map');

  let resolvedUpstreamMetrics = [];
  if (Array.isArray(spec?.upstream_metric_refs) && spec.upstream_metric_refs.length > 0) {
    const upRes = upstreamMetrics ?? resolveUpstreamMetricRefs(sourceIndexPath, spec);
    for (const e of upRes.errors ?? []) {
      failures.push(`${e.code}: ${e.message}`);
    }
    resolvedUpstreamMetrics = upRes.resolved ?? [];
  }

  if (failures.length > 0) {
    return { ok: false, stage: 'validation', failures };
  }

  const methodSection = renderMethodSection(spec.method, spec.method_visual, { evidenceById, metricsById });
  const cepSection = renderCepMapSection(spec.cep_map, { evidenceById });
  const themeByClaimId = buildClaimThemeMap(spec, selectedClaims);
  const findingsSection = buildFindingsSection(selectedClaims, evidenceById, { themeByClaimId });
  const metricsSection = buildMetricsSection(selectedMetrics);

  const appendixEvidence = [...evidenceDoc.entries];
  const blindSpots = Array.isArray(sourceIndexDoc?.blind_spots) ? sourceIndexDoc.blind_spots : [];
  const upstreamMetricsAppendix = buildUpstreamMetricsAppendix(resolvedUpstreamMetrics);

  const mdParts = [
    `# ${spec.meta.title}`,
    '',
    `> ${spec.meta.method_name} · ${spec.meta.report_type} · ${spec.meta.data_scope} · ${spec.meta.date_range} · ${spec.meta.sample_size} · ${spec.meta.analysis_date}`,
    '',
    spec.meta.subtitle,
    '',
    '## 先看答案',
    '',
    `**${spec.executive.headline}**`,
    '',
    spec.executive.summary,
    '',
    '### 核心结论',
    ...spec.executive.key_conclusions.map((item, idx) => `${idx + 1}. ${item}`),
    '',
    '### 建议动作',
    ...spec.executive.recommendations.map((item, idx) => `${idx + 1}. ${item}`),
    '',
    `- **整体置信度**：${spec.executive.overall_confidence}${spec.executive.overall_confidence_note ? `（${spec.executive.overall_confidence_note}）` : ''}`,
    `- **决策边界**：${spec.executive.decision_boundary}`,
    `- **分析确认范围**：${spec.executive.confirmation_scope}`,
    '',
    '## 数据来源',
    '',
    '| 来源名称 | 来源等级 | 覆盖状态 | 逻辑记录数 | 证据角色 | 说明 |',
    '|---|---|---|---|---|---|',
    ...spec.data_sources.map((s) => `| ${escMdCell(s.label)} | ${escMdCell(humanizeProvenance(s.provenance))} | ${escMdCell(humanizeCoverage(s.coverage))} | ${s.record_count} | ${escMdCell(humanizeEvidenceRole(s.evidence_role))} | ${escMdCell(s.notes || '')} |`),
    '',
    '### 样本构成与处理',
    ...spec.sample_ledger.map((item) => `- ${item}`),
    '',
    '### 字段、证据角色与缺口',
    ...spec.field_and_role_ledger.map((item) => `- ${item}`),
    '',
    methodSection.md,
    '',
    ...(cepSection.md ? [cepSection.md, ''] : []),
    findingsSection.md,
    '',
    ...(metricsSection.md ? [metricsSection.md, ''] : []),
    '## 附录：来源台账、方法参数与限制',
    '',
    '### 原始数据与抽样',
    ...spec.appendix.sampling.map((item) => `- ${item}`),
    '',
    '### 方法与参数',
    `- 分析确认范围：${spec.executive.confirmation_scope}`,
    ...(spec.meta.auxiliary_lenses?.length ? [`- 辅助镜头：${spec.meta.auxiliary_lenses.join('、')}`] : []),
    ...spec.appendix.parameters.map((item) => `- ${item}`),
    '',
    '### 来源与证据定位索引',
    '',
    '| 代号 | evidence_id | record_id | source_id | dataset_id | locator | 说话者 | 身份置信 | 证据角色 | 脱敏说明 |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...appendixEvidence.map((ev) => `| [${ev.handle}] | \`${ev.evidence_id}\` | \`${ev.record_id}\` | \`${ev.source_id}\` | \`${ev.dataset_id}\` | \`${ev.locator}\` | ${escMdCell(ev.actor_identity)} | ${ev.identity_status} | ${escMdCell(ev.evidence_role)} | ${escMdCell(ev.redaction_note || '-')} |`),
    '',
    ...upstreamMetricsAppendix.mdLines,
    ...(blindSpots.length
      ? [
          '### 未读盲区与覆盖缺口',
          ...blindSpots.map((b) => `- [${b.source_id || '全局'}] ${b.gap_scope ?? b.scope}：原因 ${b.reason}；影响 ${b.impact}`),
          '',
        ]
      : []),
    '### 局限与下一步',
    ...spec.appendix.limitations.map((item) => `- 局限：${item}`),
    ...spec.appendix.next_steps.map((item) => `- 下一步：${item}`),
    '',
    `---`,
    `*${CANONICAL_WATERMARK} · ${spec.meta.analysis_date}*`,
    '',
  ];
  const mdOutput = mdParts.join('\n');

  if (!fs.existsSync(REPORT_SHELL_PATH)) {
    return { ok: false, stage: 'shell', failures: [`找不到报告外壳模板：${REPORT_SHELL_PATH}`] };
  }
  const artifactVersionInput = resolvedUpstreamMetrics.length > 0
    ? {
        spec,
        evidenceDoc,
        claimsDoc,
        metricsDoc,
        blindSpots,
        upstreamMetrics: resolvedUpstreamMetrics.map((m) => ({
          source_id: m.source_id,
          result_id: m.result_id,
          label: m.label,
          display_value: m.display_value,
          meta_summary: m.meta_summary,
          provenance: m.provenance,
          results_sha256: m.results_sha256,
        })),
      }
    : { spec, evidenceDoc, claimsDoc, metricsDoc, blindSpots };
  const artifactVersion = crypto
    .createHash('sha256')
    .update(JSON.stringify(artifactVersionInput))
    .digest('hex')
    .slice(0, 32);

  const frameHtml = ensureArtifactVersionSlot(fs.readFileSync(REPORT_SHELL_PATH, 'utf8'), artifactVersion);

  const dataSourceTableHtml = `<table>
    <thead><tr><th>来源名称</th><th>来源等级</th><th>覆盖状态</th><th class="num">逻辑记录数</th><th>证据角色</th><th>说明</th></tr></thead>
    <tbody>${spec.data_sources.map((s) => `<tr><td>${escHtml(s.label)}</td><td>${escHtml(humanizeProvenance(s.provenance))}</td><td>${escHtml(humanizeCoverage(s.coverage))}</td><td class="num">${escHtml(s.record_count)}</td><td>${escHtml(humanizeEvidenceRole(s.evidence_role))}</td><td>${escHtml(s.notes || '')}</td></tr>`).join('')}</tbody>
  </table>`;

  const sourceIndexHtml = appendixEvidence
    .map((ev) => `<li><code>[${escHtml(ev.handle)}]</code> <code>${escHtml(ev.evidence_id)}</code> · <code>${escHtml(ev.record_id)}</code> · <code>${escHtml(ev.source_id)}</code> / <code>${escHtml(ev.locator)}</code> · ${escHtml(ev.actor_identity)}（${escHtml(ev.identity_status)} · ${escHtml(ev.evidence_role)}）${ev.redaction_note ? ` · 脱敏：${escHtml(ev.redaction_note)}` : ''}</li>`)
    .join('\n');

  const blindSpotsHtml = blindSpots.length
    ? `<p><b>未读盲区与覆盖缺口：</b></p><ul>${blindSpots.map((b) => `<li>[${escHtml(b.source_id || '全局')}] ${escHtml(b.gap_scope ?? b.scope)}（原因：${escHtml(b.reason)}；影响：${escHtml(b.impact)}）</li>`).join('')}</ul>`
    : '';

  const limitationsHtml = `<ul>${spec.appendix.limitations.map((item) => `<li><b>局限：</b>${escHtml(item)}</li>`).join('')}${spec.appendix.next_steps.map((item) => `<li><b>下一步：</b>${escHtml(item)}</li>`).join('')}</ul>${blindSpotsHtml}`;

  const contentHtml = [methodSection.html, cepSection.html, findingsSection.html, metricsSection.html].filter(Boolean).join('\n');

  const dynamicTocItems = [];
  for (const m of contentHtml.matchAll(/<section\b[^>]*\bclass="[^"]*\bsection\b[^"]*"[^>]*>/gi)) {
    const tag = m[0];
    const idMatch = tag.match(/\bid="([^"]+)"/i);
    const titleMatch = tag.match(/\bdata-nav-title="([^"]+)"/i);
    if (idMatch && titleMatch) {
      dynamicTocItems.push({ id: idMatch[1], titleHtml: titleMatch[1] });
    }
  }
  const tocItems = [
    { id: 'answer', titleHtml: '先看答案' },
    { id: 'data', titleHtml: '数据来源' },
    ...dynamicTocItems,
    { id: 'sources', titleHtml: '来源与附录' },
  ];
  const tocItemsHtml = tocItems
    .map((item, idx) => `<li><a href="#${item.id}"><span class="toc-num">${String(idx + 1).padStart(2, '0')}</span><span>${item.titleHtml}</span></a></li>`)
    .join('');

  const assembled = assembleReport({
    frameHtml,
    contentHtml,
    placeholders: {
      METHOD_SLUG: escHtml(spec.method),
      ARTIFACT_VERSION: artifactVersion,
      TOC_ITEMS: tocItemsHtml,
      REPORT_TITLE: escHtml(spec.meta.title),
      METHOD_NAME: escHtml(spec.meta.method_name),
      REPORT_TYPE: escHtml(spec.meta.report_type),
      REPORT_DECK: escHtml(spec.meta.subtitle),
      DATA_SCOPE: escHtml(spec.meta.data_scope),
      DATE_RANGE: escHtml(spec.meta.date_range),
      SAMPLE_SIZE: escHtml(spec.meta.sample_size),
      ANALYSIS_DATE: escHtml(spec.meta.analysis_date),
      DECISION_HEADLINE: escHtml(spec.executive.headline),
      DECISION_SUMMARY: escHtml(spec.executive.summary),
      KEY_CONCLUSIONS: spec.executive.key_conclusions
        .map((item, idx) => `<p>${idx + 1}. ${escHtml(item)}</p>`)
        .join(''),
      RECOMMENDATIONS: spec.executive.recommendations
        .map((item, idx) => `<p>${idx + 1}. ${escHtml(item)}</p>`)
        .join(''),
      OVERALL_CONFIDENCE: `整体置信度：${escHtml(spec.executive.overall_confidence)}${spec.executive.overall_confidence_note ? `（${escHtml(spec.executive.overall_confidence_note)}）` : ''}`,
      DECISION_BOUNDARY: `边界：${escHtml(spec.executive.decision_boundary)}｜分析确认范围：${escHtml(spec.executive.confirmation_scope)}`,
      DATA_SOURCE_TABLE: dataSourceTableHtml,
      SAMPLE_LEDGER: `<ul>${spec.sample_ledger.map((item) => `<li>${escHtml(item)}</li>`).join('')}</ul>`,
      FIELD_AND_ROLE_LEDGER: `<ul>${spec.field_and_role_ledger.map((item) => `<li>${escHtml(item)}</li>`).join('')}</ul>`,
      DATA_AND_SAMPLING: `<ul>${spec.appendix.sampling.map((item) => `<li>${escHtml(item)}</li>`).join('')}</ul>`,
      METHOD_AND_PARAMETERS: `<ul><li>分析确认范围：${escHtml(spec.executive.confirmation_scope)}</li>${spec.meta.auxiliary_lenses?.length ? `<li>辅助镜头：${escHtml(spec.meta.auxiliary_lenses.join('、'))}</li>` : ''}${spec.appendix.parameters.map((item) => `<li>${escHtml(item)}</li>`).join('')}</ul>`,
      SOURCE_INDEX: sourceIndexHtml,
      UPSTREAM_METRICS_APPENDIX: upstreamMetricsAppendix.html,
      LIMITATIONS: limitationsHtml,
    },
    watermark: CANONICAL_WATERMARK,
    outPath: null,
  });

  if (!assembled.valid) {
    const detail = assembled.error === 'external_dependency'
      ? `外部依赖：${assembled.externals.map((e) => e.message).join(' / ')}`
      : `未解析占位符：${assembled.unresolved.join(' ')}`;
    return { ok: false, stage: 'assembly', failures: [detail] };
  }

  const mdSha256 = crypto.createHash('sha256').update(Buffer.from(mdOutput, 'utf8')).digest('hex');
  const htmlSha256 = crypto.createHash('sha256').update(Buffer.from(assembled.html, 'utf8')).digest('hex');

  return {
    ok: true,
    mdOutput,
    htmlOutput: assembled.html,
    mdSha256,
    htmlSha256,
    htmlBytes: assembled.bytes,
    watermark: assembled.watermark,
    artifactVersion,
    claimsRendered: selectedClaims.length,
    evidenceEntries: appendixEvidence.length,
    evidenceHandlesCited: usedEvidenceIds.size,
    metricsRendered: selectedMetrics.length,
    upstreamMetricsRendered: resolvedUpstreamMetrics.length,
  };
}

export async function runRenderCommand(argv) {
  const parsed = parseStrictArgs(argv, {
    values: ['--spec', '--evidence', '--claims', '--metrics', '--source-index', '--dataset', '--corpus', '--out-md', '--out-html'],
  });
  if (parsed.help) return { code: 0, stdout: RENDER_HELP.trimEnd() };

  const runDirArg = parsed.positionals[0];
  if (!runDirArg && !strFlag(parsed.flags, '--spec')) {
    cliFail('用法：node quali.mjs render <run-dir> [--spec ...] [--dataset ...] [--out-md ...] [--out-html ...]');
  }

  const runDir = runDirArg ? path.resolve(runDirArg) : path.dirname(path.resolve(strFlag(parsed.flags, '--spec')));
  const specPath = strFlag(parsed.flags, '--spec')
    ? path.resolve(strFlag(parsed.flags, '--spec'))
    : path.join(runDir, 'report-spec.json');
  const evidencePath = strFlag(parsed.flags, '--evidence')
    ? path.resolve(strFlag(parsed.flags, '--evidence'))
    : firstExisting([
        path.join(runDir, 'evidence-index.json'),
        path.join(runDir, 'work', '04_audit', 'evidence-index.json'),
      ]);
  const claimsPath = strFlag(parsed.flags, '--claims')
    ? path.resolve(strFlag(parsed.flags, '--claims'))
    : firstExisting([
        path.join(runDir, 'claim-ledger.json'),
        path.join(runDir, 'work', '04_audit', 'claim-ledger.json'),
      ]);
  const metricsPath = strFlag(parsed.flags, '--metrics')
    ? path.resolve(strFlag(parsed.flags, '--metrics'))
    : firstExisting([
        path.join(runDir, 'metrics-ledger.json'),
        path.join(runDir, 'work', '04_audit', 'metrics-ledger.json'),
      ]);
  const sourceIndexPath = strFlag(parsed.flags, '--source-index')
    ? path.resolve(strFlag(parsed.flags, '--source-index'))
    : firstExisting([
        path.join(runDir, 'source-index.json'),
        path.join(runDir, 'work', '01_design', 'source-index.json'),
      ]);
  const explicitDatasetFlag = strFlag(parsed.flags, '--dataset');
  const datasetInfo = resolveAnalysisDatasetPath(runDir, { explicitPath: explicitDatasetFlag });
  if (explicitDatasetFlag && !datasetInfo) {
    cliFail(`缺少 --dataset 指定的分析底表：${path.resolve(explicitDatasetFlag)}`, 1);
  }
  const explicitCorpusFlag = strFlag(parsed.flags, '--corpus');
  const corpusPath = resolveNormalizedCorpusPath(runDir, { explicitPath: explicitCorpusFlag });
  if (explicitCorpusFlag && !corpusPath) {
    cliFail(`缺少 --corpus 指定的规范化语料：${path.resolve(explicitCorpusFlag)}`, 1);
  }
  const outMdPath = strFlag(parsed.flags, '--out-md')
    ? path.resolve(strFlag(parsed.flags, '--out-md'))
    : path.join(runDir, 'report.md');
  const outHtmlPath = strFlag(parsed.flags, '--out-html')
    ? path.resolve(strFlag(parsed.flags, '--out-html'))
    : path.join(runDir, 'report.html');

  const spec = readJsonStrict(specPath, 'report-spec.json');
  const evidenceDoc = readJsonStrict(evidencePath, 'evidence-index.json');
  const claimsDoc = readJsonStrict(claimsPath, 'claim-ledger.json');
  const metricsDoc = metricsPath ? readJsonStrict(metricsPath, 'metrics-ledger.json') : { schema_version: '2.0', metrics: [] };
  const sourceIndexDoc = sourceIndexPath ? readJsonStrict(sourceIndexPath, 'source-index.json') : null;

  let datasetSnapshot = null;
  if (datasetInfo) {
    const parsedDs = parseJsonlSnapshot(datasetInfo.path);
    if (parsedDs.errors.length > 0) {
      cliFail(`分析底表解析失败（未写入任何文件）：\n- ${parsedDs.errors.slice(0, 5).map((e) => e.message).join('\n- ')}`, 1);
    }
    let corpusById = null;
    if (corpusPath) {
      const parsedCorpus = parseJsonlSnapshot(corpusPath);
      if (parsedCorpus.errors.length > 0) {
        cliFail(`normalized-corpus.jsonl 解析失败（未写入任何文件）：\n- ${parsedCorpus.errors.slice(0, 5).map((e) => e.message).join('\n- ')}`, 1);
      }
      corpusById = new Map();
      for (const rec of parsedCorpus.records) {
        if (rec?.record_id) corpusById.set(String(rec.record_id).trim(), rec);
      }
    }
    const dsVal = validateDatasetSnapshot(parsedDs.records, corpusById, {
      label: path.basename(datasetInfo.path),
    });
    if (dsVal.errors.length > 0) {
      cliFail(`分析底表前置校验失败（未写入任何文件）：\n- ${dsVal.errors.slice(0, 5).map((e) => e.message).join('\n- ')}`, 1);
    }
    datasetSnapshot = {
      kind: datasetInfo.kind,
      path: datasetInfo.path,
      sha256: parsedDs.sha256,
      row_count: dsVal.rowCount,
      semantic_columns: dsVal.semanticColumns,
    };
  }

  const compiled = compileReportArtifacts({
    spec,
    evidenceDoc,
    claimsDoc,
    metricsDoc,
    sourceIndexDoc,
    sourceIndexPath,
    validateMetricsSchema: Boolean(metricsPath),
  });

  if (!compiled.ok) {
    if (compiled.stage === 'assembly') {
      cliFail(`report.html 离线装配失败（未写入任何文件）：${compiled.failures.join(' / ')}`, 1);
    }
    cliFail(`render 前置校验失败（未写入任何文件）：\n- ${compiled.failures.join('\n- ')}`, 1);
  }

  // Write BOTH report.md and report.html atomically and verify non-empty parseable output on disk
  try {
    writeVerifiedReportPair({
      htmlPath: outHtmlPath,
      htmlContent: compiled.htmlOutput,
      mdPath: outMdPath,
      mdContent: compiled.mdOutput,
    });
  } catch (err) {
    cliFail(`报告产物写盘核验失败（未覆盖既有文件）：${err.message}`, 1);
  }

  return {
    code: 0,
    stdout: JSON.stringify({
      ok: true,
      command: 'render',
      method: spec.method,
      md_path: outMdPath,
      html_path: outHtmlPath,
      md_sha256: compiled.mdSha256,
      html_sha256: compiled.htmlSha256,
      html_bytes: compiled.htmlBytes,
      watermark: compiled.watermark,
      artifact_version: compiled.artifactVersion,
      claims_rendered: compiled.claimsRendered,
      evidence_entries: compiled.evidenceEntries,
      evidence_handles_cited: compiled.evidenceHandlesCited,
      metrics_rendered: compiled.metricsRendered,
      ...(compiled.upstreamMetricsRendered > 0 ? { upstream_metrics_rendered: compiled.upstreamMetricsRendered } : {}),
      ...(datasetSnapshot ? { dataset_snapshot: datasetSnapshot } : {}),
    }, null, 2),
  };
}

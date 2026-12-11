#!/usr/bin/env node
/**
 * Hardening regression suite for planners-quali-box (Ticket #02):
 *  - Slice 1: source-index/3.0.0 migration & weakest-link provenance ceiling
 *  - Slice 2: Verbatim quote traceability (no dropped short segments) & closed redaction whitelist
 *  - Slice 3: Single-pass anti-injection HTML report assembly
 *  - Slice 4: Deterministic dual-format (.md + .html) byte/SHA-256 gate
 *  - Slice 5: Validator, number-whitelist word boundaries & raw-HTML tag tightening
 *  - Slice 6: CSV parser (CR-only / duplicate headers / unclosed quotes) & corpus-core fixes
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { moduleScript } from './lib/planners-modules.mjs';
import { runQualiCli } from './quali.mjs';
import { CliExit } from './lib/cli-args.mjs';
import { invokeFactCheck } from './lib/fact-check-client.mjs';
import { collectBoundMetricIds, computeProvenanceCeiling, containsMetricToken } from './lib/check-core.mjs';
import { compileReportArtifacts, humanizeProvenance } from './lib/render-core.mjs';
import { assembleReport, CANONICAL_WATERMARK, validateReportHtml } from './lib/report-assembly.mjs';
import { findRawHtmlInObject, validateWithContract } from './lib/schema.mjs';
import { parseDelimited } from './lib/ingest-core.mjs';
import {
  validateEvidenceAgainstCorpus,
  validateEvidenceAndClaims,
  validateMetrics,
} from './validation-core.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const QUALI_CLI = path.join(ROOT, 'scripts', 'quali.mjs');
const FACT_CHECK_CLI = moduleScript('planners-fact-check', 'scripts/fact-check.mjs');

function runCliSubprocess(args, { cwd = ROOT, env = process.env } = {}) {
  return spawnSync(process.execPath, [QUALI_CLI, ...args], {
    cwd,
    env,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

async function runCli(args, { cwd = ROOT, env = process.env } = {}) {
  if (env !== process.env) {
    return runCliSubprocess(args, { cwd, env });
  }
  const prevCwd = process.cwd();
  const targetCwd = cwd ? path.resolve(cwd) : null;
  if (targetCwd && targetCwd !== prevCwd) process.chdir(targetCwd);
  try {
    const res = await runQualiCli(args);
    return {
      status: res?.code ?? 0,
      stdout: res?.stdout !== undefined && res?.stdout !== null ? `${res.stdout}\n` : '',
      stderr: res?.stderr !== undefined && res?.stderr !== null ? `${res.stderr}\n` : '',
    };
  } catch (err) {
    if (err instanceof CliExit) {
      return {
        status: err.code,
        stdout: err.stdout !== null ? `${err.stdout}\n` : '',
        stderr: err.stderr !== null ? `${err.stderr}\n` : '',
      };
    }
    return {
      status: 1,
      stdout: '',
      stderr: `${err?.message || String(err)}\n`,
    };
  } finally {
    if (targetCwd && targetCwd !== prevCwd) process.chdir(prevCwd);
  }
}

async function runFactCheck(args, { cwd = ROOT } = {}) {
  return invokeFactCheck(args, { cwd });
}

function rmDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
}

async function createMinimalRun(baseDir, {
  provenance = 'source',
  extraDatasets = [],
  claimStatus = 'approved',
  csvRows = null,
  evidenceEntries = null,
  claims = null,
  metrics = null,
  specPatch = null,
} = {}) {
  const rawDir = path.join(baseDir, 'raw');
  const runDir = path.join(baseDir, 'run');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.mkdirSync(runDir, { recursive: true });

  const csvPath = path.join(rawDir, 'comments.csv');
  const rows = csvRows ?? [
    'id,author,role,thread,brand,body,note',
    'r1,用户甲,consumer_spontaneous,th-1,BrandA,这款产品核心功能质量很好，但续费提醒不够明显,测评A',
    'r2,用户乙,consumer_spontaneous,th-2,BrandA,整体质量很好，不过扣款前没收到通知有点突然,测评B',
    'r3,用户丙,consumer_spontaneous,th-3,BrandA,提前两天收到了短信提醒，续费流程很清楚,测评C',
  ];
  fs.writeFileSync(csvPath, `${rows.join('\n')}\n`, 'utf8');

  const cfgPath = path.join(baseDir, 'corpus-config.json');
  const mainDataset = {
    dataset_id: 'main-comments',
    path: 'raw/comments.csv',
    format: 'csv',
    provenance,
    role: '消费者评论原声',
    text_fields: ['body'],
    locator_fields: ['id'],
    actor_field: 'author',
    identity_status: 'inferred',
    evidence_role_field: 'role',
    thread_field: 'thread',
    group_field: 'brand',
    context_fields: ['note'],
  };
  fs.writeFileSync(cfgPath, JSON.stringify({ datasets: [mainDataset, ...extraDatasets] }, null, 2));

  const ing = await runCli(['ingest', cfgPath, runDir], { cwd: baseDir });
  assert.equal(ing.status, 0, `ingest failed: ${ing.stderr}\n${ing.stdout}`);

  const evidenceDoc = {
    schema_version: '2.0',
    entries: evidenceEntries ?? [
      {
        evidence_id: 'ev-1',
        record_id: 'main-comments__r1',
        source_id: 'main-comments',
        dataset_id: 'main-comments',
        locator: 'r1',
        actor_identity: '用户甲',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E01',
        text: '这款产品核心功能质量很好，但续费提醒不够明显',
        context: '测评A',
      },
      {
        evidence_id: 'ev-2',
        record_id: 'main-comments__r2',
        source_id: 'main-comments',
        dataset_id: 'main-comments',
        locator: 'r2',
        actor_identity: '用户乙',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E02',
        text: '整体质量很好，不过扣款前没收到通知有点突然',
        context: '测评B',
      },
      {
        evidence_id: 'ev-3',
        record_id: 'main-comments__r3',
        source_id: 'main-comments',
        dataset_id: 'main-comments',
        locator: 'r3',
        actor_identity: '用户丙',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E03',
        text: '提前两天收到了短信提醒，续费流程很清楚',
        context: '测评C',
      },
    ],
  };

  const claimsDoc = {
    schema_version: '2.0',
    claims: claims ?? [
      {
        claim_id: 'C01',
        title: '续费触达差异决定体验观感',
        claim: '用户普遍认可产品质量，但续费前是否有效触达提醒直接分化体验感受。',
        reasoning: '两位独立用户反馈缺少续费通知，另一位收到短信提醒的用户给出正面反馈。',
        support_ids: ['ev-1', 'ev-2'],
        counter_ids: ['ev-3'],
        confidence: '中',
        confidence_reason: '两名独立发言者交叉印证且具备反证边界，但样本仅 3 条。',
        boundary: '仅限当前 3 条评论样本，不代表总体比例。',
        status: claimStatus,
      },
    ],
  };

  const metricsDoc = {
    schema_version: '2.0',
    metrics: metrics ?? [
      {
        metric_id: 'm-notice',
        kind: 'ratio',
        label: '缺少续费提醒占比',
        numerator: 2,
        denominator: 3,
        percentage: 66.7,
        partition_id: 'notice-theme',
        filter: '全部有效样本（n=3）',
        generation: 'quali corpus aggregate --by code --partition notice-theme',
        report_tokens: ['2/3', '66.7%'],
      },
      {
        metric_id: 'm-clear',
        kind: 'ratio',
        label: '提醒清晰占比',
        numerator: 1,
        denominator: 3,
        percentage: 33.3,
        partition_id: 'notice-theme',
        filter: '全部有效样本（n=3）',
        generation: 'quali corpus aggregate --by code --partition notice-theme',
        report_tokens: ['1/3', '33.3%'],
      },
    ],
  };

  const baseSpec = {
    schema_version: '2.0',
    method: 'inductive-thematic',
    meta: {
      title: '续费触达定性加固测试报告',
      subtitle: '验证 3.0.0 血统来源等级与门禁加固',
      method_name: '通用归纳主题分析',
      report_type: '定性诊断报告',
      data_scope: '测试评论集',
      date_range: '2026-03',
      sample_size: '3 条逻辑记录',
      analysis_date: '2026-12-09',
    },
    executive: {
      headline: '续费提醒是否有效触达是当前样本的主要体验分水岭。',
      summary: '在 3 条评论中，缺少续费提醒占 2/3（66.7%），提醒清晰占 1/3（33.3%）。',
      key_conclusions: [
        '缺少续费提醒占 2/3（66.7%），成为负面观感焦点。',
        '提前短信提醒占 1/3（33.3%），显著改善流程清晰度。',
        '产品核心质量仍获得普遍正面认可。',
      ],
      recommendations: ['续费前增加双通道主动触达提醒。'],
      overall_confidence: '中',
      decision_boundary: '仅限当前 3 条样本，不可外推总体。',
      confirmation_scope: '已在对话中确认采用通用归纳主题分析路线。',
    },
    data_sources: [
      {
        source_id: 'main-comments',
        label: '消费者评论原声',
        provenance,
        coverage: 'full',
        record_count: 3,
        evidence_role: 'consumer_spontaneous',
      },
    ],
    sample_ledger: ['共纳入 3 条逻辑记录，无空文本。'],
    field_and_role_ledger: ['全部记录归属 consumer_spontaneous。'],
    method_visual: {
      headline: '续费提醒主题分布',
      diagnostic_level: 'full_thematic',
      codebook_summary: '基于 3 条记录归纳 2 个互斥主题。',
      themes: [
        {
          theme_id: 'T1',
          name: '缺少续费提醒',
          definition: '扣款前未收到明确通知。',
          count: 2,
          denominator: 3,
          percentage: 66.7,
          metric_id: 'm-notice',
          tension: '认可产品质量但反感突然扣款。',
          counter_note: '已有提前收到短信提醒的正面反例。',
          evidence_ids: ['ev-1', 'ev-2'],
          claim_ids: ['C01'],
        },
        {
          theme_id: 'T2',
          name: '提醒清晰顺畅',
          definition: '提前短信提醒带来良好预期管理。',
          count: 1,
          denominator: 3,
          percentage: 33.3,
          metric_id: 'm-clear',
          tension: '正向触达样本量偏少。',
          counter_note: '多数样本未收到同类提醒。',
          evidence_ids: ['ev-3'],
        },
      ],
      frequency_metric_ids: ['m-notice', 'm-clear'],
    },
    claim_refs: claimsDoc.claims.map((c) => c.claim_id),
    metric_refs: metricsDoc.metrics.map((m) => m.metric_id),
    appendix: {
      sampling: ['全量 3 条纳入分析。'],
      parameters: ['互斥分区 notice-theme。'],
      limitations: ['样本仅 3 条。'],
      next_steps: ['扩大样本验证触达渠道效果。'],
    },
  };

  const reportSpec = specPatch ? specPatch(baseSpec) : baseSpec;
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(evidenceDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(claimsDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(metricsDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(reportSpec, null, 2));

  return { rawDir, runDir, cfgPath, evidenceDoc, claimsDoc, metricsDoc, reportSpec };
}

// ===========================================================================
// Slice 1: source-index/3.0.0 migration & weakest-link provenance ceiling
// ===========================================================================

test('Slice 1: ingest emits source-index/3.0.0, accepts source/unverified_summary, and rejects legacy 2.1.0 & raw verified_derived', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s1-ingest-'));
  t.after(() => rmDir(dir));

  fs.writeFileSync(path.join(dir, 'raw.csv'), 'id,author,body\nr1,甲,质量不错\n', 'utf8');
  const writeCfg = (name, prov) => {
    const p = path.join(dir, `${name}.json`);
    fs.writeFileSync(p, JSON.stringify({
      datasets: [{
        dataset_id: 'ds1',
        path: 'raw.csv',
        provenance: prov,
        text_fields: ['body'],
        locator_fields: ['id'],
        actor_field: 'author',
      }],
    }));
    return p;
  };

  // Valid 3.0.0 source
  const outSource = path.join(dir, 'out-source');
  const rSource = await runCli(['ingest', writeCfg('cfg-source', 'source'), outSource], { cwd: dir });
  assert.equal(rSource.status, 0, `source ingest failed: ${rSource.stderr}`);
  const idx = JSON.parse(fs.readFileSync(path.join(outSource, 'source-index.json'), 'utf8'));
  assert.equal(idx.contract_version, 'source-index/3.0.0');
  assert.equal(idx.sources[0].provenance, 'source');

  // Valid 3.0.0 unverified_summary
  const outSummary = path.join(dir, 'out-summary');
  const rSummary = await runCli(['ingest', writeCfg('cfg-summary', 'unverified_summary'), outSummary], { cwd: dir });
  assert.equal(rSummary.status, 0, `unverified_summary ingest failed: ${rSummary.stderr}`);
  const idxSum = JSON.parse(fs.readFileSync(path.join(outSummary, 'source-index.json'), 'utf8'));
  assert.equal(idxSum.contract_version, 'source-index/3.0.0');
  assert.equal(idxSum.sources[0].provenance, 'unverified_summary');

  // Reject legacy 2.1.0 enums & raw verified_derived
  for (const badProv of ['primary', 'secondary', 'press', 'summary', 'verified_derived']) {
    const res = await runCli(['ingest', writeCfg(`cfg-${badProv}`, badProv), path.join(dir, `out-${badProv}`)], { cwd: dir });
    assert.equal(res.status, 1, `ingest MUST reject provenance="${badProv}"`);
  }
});

test('Slice 1: report-spec schema enforces 3.0.0 provenance enum and render displays 3.0.0 Chinese labels cleanly', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s1-render-'));
  t.after(() => rmDir(dir));

  const { runDir, evidenceDoc, claimsDoc, metricsDoc, reportSpec } = await createMinimalRun(dir, { provenance: 'source' });
  const rRender = await runCli(['render', runDir]);
  assert.equal(rRender.status, 0, `render failed: ${rRender.stderr}`);
  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
  assert.ok(md.includes('原始输入'), 'report.md must render source as 原始输入');
  assert.ok(html.includes('原始输入'), 'report.html must render source as 原始输入');

  // verified_derived & unverified_summary display labels
  const multiProvSpec = structuredClone(reportSpec);
  multiProvSpec.data_sources = [
    { source_id: 'main-comments', label: '原始评论', provenance: 'source', coverage: 'full', record_count: 3, evidence_role: 'consumer_spontaneous' },
    { source_id: 'upstream-box', label: '上游核验产物', provenance: 'verified_derived', coverage: 'full', record_count: 3, evidence_role: 'consumer_spontaneous' },
    { source_id: 'notes-clue', label: 'AI 摘要线索', provenance: 'unverified_summary', coverage: 'full', record_count: 3, evidence_role: 'consumer_spontaneous' },
  ];
  const compiled = compileReportArtifacts({ spec: multiProvSpec, evidenceDoc, claimsDoc, metricsDoc });
  assert.equal(compiled.ok, true, `3.0.0 provenance render failed: ${JSON.stringify(compiled.failures)}`);
  assert.ok(compiled.mdOutput.includes('原始输入'));
  assert.ok(compiled.mdOutput.includes('核验分析产物'));
  assert.ok(compiled.mdOutput.includes('无原件摘要'));
  assert.ok(compiled.htmlOutput.includes('核验分析产物'));
  assert.ok(compiled.htmlOutput.includes('无原件摘要'));

  // Legacy 2.1.0 provenance values MUST be rejected by report-spec.schema.json
  for (const legacy of ['primary', 'secondary', 'press', 'summary']) {
    const legacySpec = structuredClone(reportSpec);
    legacySpec.data_sources[0].provenance = legacy;
    const errs = validateWithContract(legacySpec, 'report-spec.schema.json', 'report-spec');
    assert.ok(errs.length > 0, `report-spec.schema.json MUST reject legacy provenance="${legacy}"`);
  }

  // Graceful read-only display fallback for legacy 2.1.0 provenance values & direct weakest-link ceiling checks
  assert.equal(humanizeProvenance('source'), '原始输入');
  assert.equal(humanizeProvenance('verified_derived'), '核验分析产物');
  assert.equal(humanizeProvenance('unverified_summary'), '无原件摘要');
  assert.equal(humanizeProvenance('primary'), '原始输入');
  assert.equal(humanizeProvenance('secondary'), '原始输入');
  assert.equal(humanizeProvenance('press'), '原始输入');
  assert.equal(humanizeProvenance('summary'), '无原件摘要');
  assert.equal(computeProvenanceCeiling([]), null);
  assert.equal(computeProvenanceCeiling(['source']), 'verified_derived');
  assert.equal(computeProvenanceCeiling(['source', 'verified_derived']), 'verified_derived');
  assert.equal(computeProvenanceCeiling(['source', 'unverified_summary']), 'unverified_summary');
  assert.equal(computeProvenanceCeiling(['primary', 'summary']), 'unverified_summary');
});

test('Slice 1: check issues verified_derived for clean source (+ excludes unread/excluded from derived_from_sources), and weakest-link NEVER issues verified_derived when mixed with unverified_summary', async (t) => {
  // Case A: clean source + unread dataset -> issues verified_derived and excludes unread from derived_from_sources
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s1-clean-'));
  t.after(() => rmDir(dirA));
  const runA = await createMinimalRun(dirA, {
    provenance: 'source',
    extraDatasets: [{
      dataset_id: 'unread-pdf',
      path: 'raw/does-not-exist.pdf',
      coverage_status: 'unread',
      gap_scope: '未读行业 PDF',
      coverage_reason: '扫描件暂不可读',
      impact_if_incomplete: '缺行业基准对照',
    }],
  });
  assert.equal((await runCli(['render', runA.runDir])).status, 0);
  const chkA = await runCli(['check', runA.runDir, '--strict-files']);
  assert.equal(chkA.status, 0, `clean + unread check failed:\n${chkA.stdout}\n${chkA.stderr}`);
  const outA = JSON.parse(chkA.stdout);
  assert.equal(outA.handoff?.registered, true);
  assert.equal(outA.handoff?.provenance, 'verified_derived');
  assert.deepEqual(outA.handoff?.derived_from_sources, ['main-comments'], 'unread source must NOT be in derived_from_sources');

  const valA = await runFactCheck(['ledger', 'validate', path.join(runA.runDir, 'source-index.json'), '--strict-files']);
  assert.equal(valA.status, 0, `fact-check validate failed:\n${valA.stdout}\n${valA.stderr}`);

  // Case B: mixed source + unverified_summary (with hypothesis claims) -> weakest-link downgrades handoff to unverified_summary!
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s1-mixed-'));
  t.after(() => rmDir(dirB));
  fs.mkdirSync(path.join(dirB, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(dirB, 'raw', 'ai_summary.csv'), 'id,author,role,body\ns1,AI摘要,consumer_spontaneous,整理后的二手压缩摘要\n', 'utf8');
  const runB = await createMinimalRun(dirB, {
    provenance: 'source',
    claimStatus: 'hypothesis',
    extraDatasets: [{
      dataset_id: 'ai-summary-clue',
      path: 'raw/ai_summary.csv',
      format: 'csv',
      provenance: 'unverified_summary',
      role: '二手 AI 压缩摘要线索',
      text_fields: ['body'],
      locator_fields: ['id'],
      actor_field: 'author',
      evidence_role_field: 'role',
    }],
  });
  assert.equal((await runCli(['render', runB.runDir])).status, 0);
  const chkB = await runCli(['check', runB.runDir, '--strict-files']);
  assert.equal(chkB.status, 0, `mixed source + unverified_summary hypothesis check failed:\n${chkB.stdout}\n${chkB.stderr}`);
  const outB = JSON.parse(chkB.stdout);
  assert.equal(outB.handoff?.registered, true);
  assert.equal(
    outB.handoff?.provenance,
    'unverified_summary',
    'mixed source + unverified_summary MUST downgrade handoff to unverified_summary (NEVER verified_derived)',
  );

  // Case C: unverified_summary backing approved claim -> MUST fail check
  const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s1-unver-approved-'));
  t.after(() => rmDir(dirC));
  const runC = await createMinimalRun(dirC, { provenance: 'unverified_summary', claimStatus: 'approved' });
  assert.equal((await runCli(['render', runC.runDir])).status, 0);
  const chkC = await runCli(['check', runC.runDir, '--no-register-handoff']);
  assert.equal(chkC.status, 1, 'unverified_summary backing approved claim MUST fail');
  assert.ok(JSON.parse(chkC.stdout).errors.some((e) => e.code === 'summary_source_backing_approved_claim'));
});

// ===========================================================================
// Slice 2: Verbatim quote traceability & closed redaction whitelist
// ===========================================================================

test('Slice 2: ellipsis NEVER silently drops short CJK/Latin segments (blocks polarity inversion & substring smuggling)', async () => {
  const mkEntry = (id, text, recordId = 'ds__r1', redactionNote = undefined) => ({
    evidence_id: id,
    record_id: recordId,
    source_id: 'ds',
    dataset_id: 'ds',
    locator: recordId.split('__')[1],
    actor_identity: 'U1',
    identity_status: 'inferred',
    evidence_role: 'consumer_spontaneous',
    handle: `E_${id}`,
    text,
    ...(redactionNote !== undefined ? { redaction_note: redactionNote } : {}),
  });

  const corpus = [
    { record_id: 'ds__r1', source_id: 'ds', dataset_id: 'ds', locator: 'r1', text: '质量很好，完全不后悔，官方渠道购买体验很好' },
    { record_id: 'ds__r2', source_id: 'ds', dataset_id: 'ds', locator: 'r2', text: 'Another notebook has great quality overall' },
    { record_id: 'ds__r3', source_id: 'ds', dataset_id: 'ds', locator: 'r3', text: '非常不满意，退货了，It is not really great at all' },
  ];

  // Polarity inversion via short CJK negations MUST FAIL
  for (const forged of [
    '不...质量很好', // "不" exists AFTER "质量很好" (out of order!)
    '没...质量很好', // "没" does not exist
    '无...质量很好', // "无" does not exist
    '非...官方渠道购买体验很好', // "非" does not exist
    '不……质量很好',
  ]) {
    const res = validateEvidenceAgainstCorpus({ entries: [mkEntry('ev1', forged, 'ds__r1')] }, corpus);
    assert.ok(
      res.errors.some((e) => e.code === 'quote_not_traceable'),
      `forged CJK ellipsis quote "${forged}" MUST fail quote_not_traceable, got ${JSON.stringify(res.errors)}`,
    );
  }

  // Short Latin negations smuggling inside longer words ("no" in "Another", "not" in "notebook") MUST FAIL
  for (const forged of [
    'no...great quality',
    'not...great quality',
    'no...has great quality',
  ]) {
    const res = validateEvidenceAgainstCorpus({ entries: [mkEntry('ev2', forged, 'ds__r2')] }, corpus);
    assert.ok(
      res.errors.some((e) => e.code === 'quote_not_traceable'),
      `forged Latin ellipsis quote "${forged}" MUST fail quote_not_traceable, got ${JSON.stringify(res.errors)}`,
    );
  }

  // Genuine verbatim short segments in original order MUST PASS
  for (const legit of ['不...退货了', 'not...great at all']) {
    const res = validateEvidenceAgainstCorpus({ entries: [mkEntry('ev3', legit, 'ds__r3')] }, corpus);
    assert.equal(res.errors.length, 0, `legitimate ordered ellipsis "${legit}" should pass, got ${JSON.stringify(res.errors)}`);
  }
});

test('Slice 2: verbatim bracket tokens pass literally, closed redaction whitelist passes with redaction_note, and AI gloss/fabrication hard-fails', async () => {
  const mkEntry = (id, text, recordId, redactionNote = undefined) => ({
    evidence_id: id,
    record_id: recordId,
    source_id: 'ds',
    dataset_id: 'ds',
    locator: recordId.split('__')[1],
    actor_identity: 'U1',
    identity_status: 'inferred',
    evidence_role: 'consumer_spontaneous',
    handle: `E_${id}`,
    text,
    ...(redactionNote !== undefined ? { redaction_note: redactionNote } : {}),
  });

  const corpus = [
    { record_id: 'ds__emoji', source_id: 'ds', dataset_id: 'ds', locator: 'emoji', text: '【官方】客服回复慢[微笑]真是无语[doge]太离谱[笑哭R]' },
    { record_id: 'ds__pii', source_id: 'ds', dataset_id: 'ds', locator: 'pii', text: '我在星光旗舰店花了599元，联系人张三电话13800138000微信wx_abc订单OD9981地址北京市朝阳区，体验很好' },
  ];

  // 1. Verbatim bracket tokens at original position -> PASS without redaction_note
  const verbatimRes = validateEvidenceAgainstCorpus(
    { entries: [mkEntry('e1', '【官方】客服回复慢[微笑]真是无语[doge]太离谱[笑哭R]', 'ds__emoji')] },
    corpus,
  );
  assert.equal(verbatimRes.errors.length, 0, `verbatim brackets should pass without redaction_note: ${JSON.stringify(verbatimRes.errors)}`);

  // 2. Verbatim bracket moved out of order -> MUST FAIL
  const reorderedRes = validateEvidenceAgainstCorpus(
    { entries: [mkEntry('e2', '[微笑]客服回复慢', 'ds__emoji')] },
    corpus,
  );
  assert.ok(reorderedRes.errors.length > 0, 'out-of-order verbatim bracket MUST fail');

  // 3. Closed redaction whitelist tokens WITH redaction_note & verbatim flanking segments -> PASS
  const approvedTokens = [
    '[已脱敏]', '[用户名]', '[人名]', '[品牌名]', '[门店名]', '[地名]',
    '[联系方式]', '[手机号]', '[微信号]', '[订单号]', '[价格已隐去]',
    '[隐私已隐藏]', '[已省略]', '[REDACTED]',
    '【已脱敏】', '【手机号】', '【门店名】', '【REDACTED】',
  ];
  for (const tok of approvedTokens) {
    const q = `我在${tok}花了599元...体验很好`;
    const okRes = validateEvidenceAgainstCorpus({ entries: [mkEntry('eok', q, 'ds__pii', '隐私脱敏')] }, corpus);
    assert.equal(okRes.errors.length, 0, `whitelisted redaction ${tok} with redaction_note should pass: ${JSON.stringify(okRes.errors)}`);

    // Same token WITHOUT redaction_note -> MUST FAIL redaction_note_required
    const noNoteRes = validateEvidenceAgainstCorpus({ entries: [mkEntry('eno', q, 'ds__pii')] }, corpus);
    assert.ok(
      noNoteRes.errors.some((e) => e.code === 'redaction_note_required'),
      `whitelisted redaction ${tok} without redaction_note MUST fail redaction_note_required`,
    );
  }

  // Omitting middle text WITHOUT ellipsis even with valid redaction token MUST FAIL
  const silentSkipRes = validateEvidenceAgainstCorpus(
    { entries: [mkEntry('eskip', '我在[门店名]花了599元，体验很好', 'ds__pii', '隐私脱敏')] },
    corpus,
  );
  assert.ok(silentSkipRes.errors.some((e) => e.code === 'quote_not_traceable'), 'silent middle deletion without ellipsis MUST fail');

  // 4. Non-whitelisted bracket fabrication or AI gloss -> MUST FAIL even WITH redaction_note!
  for (const badQuote of [
    '[完全编造的差评结论]体验很好',
    '我在[指代某品牌]花了599元',
    '【已脱敏：实际非常差】体验很好',
    '【AI补充说明】体验很好',
    '我在[]花了599元',
    '【官方】客服回复慢[愤怒]',
  ]) {
    const recordId = badQuote.includes('官方') ? 'ds__emoji' : 'ds__pii';
    const res = validateEvidenceAgainstCorpus(
      { entries: [mkEntry('ebad', badQuote, recordId, '试图用备注蒙混')] },
      corpus,
    );
    assert.ok(
      res.errors.some((e) => e.code === 'unapproved_redaction_token' || e.code === 'quote_not_traceable'),
      `unapproved bracket quote "${badQuote}" MUST fail hard, got ${JSON.stringify(res.errors)}`,
    );
  }

  // 5. Redaction-only quote with zero literal source text -> MUST FAIL
  const onlyRed = validateEvidenceAgainstCorpus(
    { entries: [mkEntry('eonly', '[已脱敏]', 'ds__pii', '全脱敏')] },
    corpus,
  );
  assert.ok(onlyRed.errors.some((e) => e.code === 'quote_not_traceable'), 'redaction-only quote with no literal source text MUST fail');
});

// ===========================================================================
// Slice 3: Single-pass anti-injection HTML report assembly
// ===========================================================================

test('Slice 3: assembleReport replaces template slots in a single pass so user content with {{WATERMARK}} / {{FOO}} is never re-substituted or crashes', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s3-assembly-'));
  t.after(() => rmDir(dir));

  const frameWithWatermark = [
    '<!doctype html><html><head><title>{{REPORT_TITLE}}</title><style>@media print{}{{REPORT_STYLE}}</style></head>',
    '<body><header>{{REPORT_DECK}}</header><main id="answer">{{REPORT_CONTENT}}</main><footer>{{WATERMARK}}</footer></body></html>',
  ].join('');

  const res = assembleReport({
    frameHtml: frameWithWatermark,
    styleCss: '.x{color:#111}',
    contentHtml: '<p>原音提到 {{WATERMARK}}、{{REPORT_TITLE}} 与 {{FOO}} 模板变量</p>',
    placeholders: {
      REPORT_TITLE: '测试标题',
      REPORT_DECK: '摘要提及 {{WATERMARK}} 和 {{BAR}}',
    },
  });

  assert.equal(res.valid, true, `single-pass assembly must NOT fail on user {{FOO}}/{{BAR}}: ${JSON.stringify(res)}`);
  assert.ok(
    res.html.includes('<p>原音提到 {{WATERMARK}}、{{REPORT_TITLE}} 与 {{FOO}} 模板变量</p>'),
    `contentHtml placeholders must remain literal (no secondary injection): ${res.html}`,
  );
  assert.ok(
    res.html.includes('<header>摘要提及 {{WATERMARK}} 和 {{BAR}}</header>'),
    `placeholder values must remain literal (no cross-placeholder injection): ${res.html}`,
  );
  assert.ok(res.html.includes(`<footer>${CANONICAL_WATERMARK}</footer>`), 'shell {{WATERMARK}} slot must still be replaced');
  assert.ok(res.html.includes('<title>测试标题</title>'), 'shell {{REPORT_TITLE}} slot must still be replaced');

  // Frame WITHOUT {{WATERMARK}} slot, but contentHtml contains {{WATERMARK}} -> must append badge, NEVER overwrite contentHtml!
  const frameNoSlot = '<!doctype html><html><head><style>@media print{}</style></head><body><main>{{REPORT_CONTENT}}</main></body></html>';
  const noSlotRes = assembleReport({
    frameHtml: frameNoSlot,
    contentHtml: '<p>Quote mentions {{WATERMARK}} literally</p>',
  });
  assert.equal(noSlotRes.valid, true, `no-slot assembly failed: ${JSON.stringify(noSlotRes)}`);
  assert.ok(
    noSlotRes.html.includes('<p>Quote mentions {{WATERMARK}} literally</p>'),
    `fallback watermark must NOT overwrite {{WATERMARK}} inside contentHtml: ${noSlotRes.html}`,
  );
  assert.ok(noSlotRes.html.includes(CANONICAL_WATERMARK), 'fallback watermark badge must be appended');

  // Genuine unresolved slot in frameHtml MUST still fail without writing disk
  const badOut = path.join(dir, 'should-not-exist.html');
  const badRes = assembleReport({
    frameHtml: '<!doctype html><html><body>{{REPORT_CONTENT}}{{MISSING_SHELL_SLOT}}</body></html>',
    contentHtml: '<p>ok</p>',
    outPath: badOut,
  });
  assert.equal(badRes.valid, false);
  assert.equal(badRes.error, 'unresolved_placeholders');
  assert.deepEqual(badRes.unresolved, ['{{MISSING_SHELL_SLOT}}']);
  assert.equal(fs.existsSync(badOut), false, 'must not write disk on unresolved shell placeholder');
});

test('Slice 3: E2E quali render + quali check succeed when user verbatim quote contains {{WATERMARK}} and {{FOO}}, while injected {{LEFTOVER}} still fails', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s3-e2e-'));
  t.after(() => rmDir(dir));

  const { runDir } = await createMinimalRun(dir, {
    csvRows: [
      'id,author,role,thread,brand,body,note',
      'r1,用户甲,consumer_spontaneous,th-1,BrandA,客服模板漏出 {{WATERMARK}} 和 {{FOO}} 变量，体验很割裂,测评A',
      'r2,用户乙,consumer_spontaneous,th-2,BrandA,整体质量很好，不过扣款前没收到通知有点突然,测评B',
      'r3,用户丙,consumer_spontaneous,th-3,BrandA,提前两天收到了短信提醒，续费流程很清楚,测评C',
    ],
    evidenceEntries: [
      {
        evidence_id: 'ev-1',
        record_id: 'main-comments__r1',
        source_id: 'main-comments',
        dataset_id: 'main-comments',
        locator: 'r1',
        actor_identity: '用户甲',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E01',
        text: '客服模板漏出 {{WATERMARK}} 和 {{FOO}} 变量，体验很割裂',
        context: '测评A',
      },
      {
        evidence_id: 'ev-2',
        record_id: 'main-comments__r2',
        source_id: 'main-comments',
        dataset_id: 'main-comments',
        locator: 'r2',
        actor_identity: '用户乙',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E02',
        text: '整体质量很好，不过扣款前没收到通知有点突然',
        context: '测评B',
      },
      {
        evidence_id: 'ev-3',
        record_id: 'main-comments__r3',
        source_id: 'main-comments',
        dataset_id: 'main-comments',
        locator: 'r3',
        actor_identity: '用户丙',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E03',
        text: '提前两天收到了短信提醒，续费流程很清楚',
        context: '测评C',
      },
    ],
  });

  const rRender = await runCli(['render', runDir]);
  assert.equal(rRender.status, 0, `render with {{WATERMARK}}/{{FOO}} quote failed:\n${rRender.stderr}\n${rRender.stdout}`);
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
  assert.ok(html.includes('客服模板漏出 {{WATERMARK}} 和 {{FOO}} 变量，体验很割裂'), 'user quote {{WATERMARK}}/{{FOO}} must survive verbatim in report.html');
  assert.ok(html.includes(CANONICAL_WATERMARK), 'canonical watermark must still be rendered in report.html shell');

  const rCheck = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rCheck.status, 0, `check with {{WATERMARK}}/{{FOO}} quote failed:\n${rCheck.stdout}\n${rCheck.stderr}`);

  // Hand-injecting an actual {{LEFTOVER}} placeholder into report.html MUST still fail
  fs.writeFileSync(path.join(runDir, 'report.html'), html.replace('</body>', '{{LEFTOVER}}</body>'), 'utf8');
  const rBad = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rBad.status, 1, 'hand-injected {{LEFTOVER}} in report.html MUST fail');
  const badErrors = JSON.parse(rBad.stdout).errors;
  assert.ok(badErrors.some((e) => e.code === 'unresolved_placeholders'), `expected unresolved_placeholders, got ${JSON.stringify(badErrors)}`);
});

// ===========================================================================
// Slice 4: Deterministic dual-format (.md + .html) byte/SHA-256 gate
// ===========================================================================

test('Slice 4: render emits deterministic SHA-256 dual-format artifacts, and check hard-blocks any direct HTML/MD byte tamper or missing report-spec.json', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s4-sha-'));
  t.after(() => rmDir(dir));

  const { runDir } = await createMinimalRun(dir);

  const r1 = await runCli(['render', runDir]);
  assert.equal(r1.status, 0, r1.stderr);
  const rec1 = JSON.parse(r1.stdout);
  const md1 = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html1 = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  assert.match(rec1.md_sha256 || '', /^[a-f0-9]{64}$/, 'render receipt must report md_sha256');
  assert.match(rec1.html_sha256 || '', /^[a-f0-9]{64}$/, 'render receipt must report html_sha256');
  assert.equal(rec1.md_sha256, sha256Text(md1));
  assert.equal(rec1.html_sha256, sha256Text(html1));

  // Second render must be 100% byte-identical
  const r2 = await runCli(['render', runDir]);
  assert.equal(r2.status, 0, r2.stderr);
  const rec2 = JSON.parse(r2.stdout);
  assert.equal(rec2.md_sha256, rec1.md_sha256);
  assert.equal(rec2.html_sha256, rec1.html_sha256);
  assert.equal(fs.readFileSync(path.join(runDir, 'report.md'), 'utf8'), md1);
  assert.equal(fs.readFileSync(path.join(runDir, 'report.html'), 'utf8'), html1);

  // Clean check succeeds and echoes verified parity hashes
  const chkClean = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(chkClean.status, 0, chkClean.stdout + chkClean.stderr);
  const chkOut = JSON.parse(chkClean.stdout);
  assert.equal(chkOut.parity?.md_sha256, rec1.md_sha256);
  assert.equal(chkOut.parity?.html_sha256, rec1.html_sha256);

  // Subtle direct HTML edits MUST ALL fail report_out_of_sync_with_spec with SHA-256 diagnostics
  const htmlMutations = [
    ['comment-edit', html1.replace('</body>', '<!-- hand hot-patch --></body>')],
    ['title-edit', html1.replace('<title>续费触达定性加固测试报告', '<title>手改标题测试报告')],
    ['svg-edit', html1.replace('缺少续费提醒', '缺少续费通知')],
    ['whitespace-byte-edit', `${html1} `],
    ['crlf-byte-edit', html1.replace('\n', '\r\n')],
  ];
  for (const [label, mutatedHtml] of htmlMutations) {
    fs.writeFileSync(path.join(runDir, 'report.html'), mutatedHtml, 'utf8');
    const res = await runCli(['check', runDir, '--no-register-handoff']);
    assert.equal(res.status, 1, `HTML mutation (${label}) MUST fail quali check`);
    const errs = JSON.parse(res.stdout).errors;
    const syncErr = errs.find((e) => e.code === 'report_out_of_sync_with_spec');
    assert.ok(syncErr, `HTML mutation (${label}) must report report_out_of_sync_with_spec, got ${JSON.stringify(errs)}`);
    assert.match(syncErr.message, /sha256|SHA-256/i, `sync error for ${label} must include SHA-256 diagnostic`);
  }
  fs.writeFileSync(path.join(runDir, 'report.html'), html1, 'utf8');

  // Deleting report-spec.json to try bypassing dual-format check MUST fail hard!
  const specPath = path.join(runDir, 'report-spec.json');
  const savedSpec = fs.readFileSync(specPath, 'utf8');
  fs.rmSync(specPath);
  const rNoSpec = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rNoSpec.status, 1, 'deleting report-spec.json MUST fail quali check (cannot bypass dual-format gate)');
  assert.ok(
    JSON.parse(rNoSpec.stdout).errors.some((e) => e.code === 'missing_report_spec' || e.code === 'missing_file'),
    `expected missing_report_spec error, got ${rNoSpec.stdout}`,
  );
  fs.writeFileSync(specPath, savedSpec, 'utf8');
});

// ===========================================================================
// Slice 5: Validator, number-whitelist boundaries & raw HTML tag tightening
// ===========================================================================

test('Slice 5: validateMetrics checks ALL numbers in scalar tokens, fixes 0.01 vs 0.05 tolerance bug, and eliminates IEEE-754 partition sum false positives', async () => {
  // 1. Multi-number scalar token smuggling a bogus 2nd number MUST FAIL
  const multiNum = validateMetrics({
    schema_version: '2.0',
    metrics: [{
      metric_id: 'm1',
      kind: 'scalar',
      label: '开放题中位字数',
      value: 32,
      unit: '字',
      denominator_note: '全量中位数',
      filter: 'all',
      generation: 'profile',
      report_tokens: ['32字（误写999字）'],
    }],
  });
  assert.ok(
    multiNum.errors.some((e) => e.code === 'metric_scalar_mismatch'),
    `multi-number scalar token with bogus 2nd number MUST fail metric_scalar_mismatch, got ${JSON.stringify(multiNum.errors)}`,
  );

  // 2. Small scalar tolerance: 0.01 vs 0.05 (500% error!) MUST FAIL, including ASCII unit suffix "0.05pp"
  for (const [val, tok] of [[0.01, '0.05'], [0.01, '0.05pp'], [0, '0.05'], [0.001, '0.02']]) {
    const res = validateMetrics({
      schema_version: '2.0',
      metrics: [{
        metric_id: 'm-tol',
        kind: 'scalar',
        label: '转化率增量',
        value: val,
        unit: 'pp',
        denominator_note: '实验组差值',
        filter: 'all',
        generation: 'calc',
        report_tokens: [tok],
      }],
    });
    assert.ok(
      res.errors.some((e) => e.code === 'metric_scalar_mismatch'),
      `value=${val} vs token="${tok}" MUST fail metric_scalar_mismatch, got ${JSON.stringify(res.errors)}`,
    );
  }

  // Reasonable scalar precision (0.01 vs "0.01pp", 1.5 vs "1.5kg", 12345 vs "1.23万") MUST PASS
  const okScalar = validateMetrics({
    schema_version: '2.0',
    metrics: [
      { metric_id: 's1', kind: 'scalar', label: 'A', value: 0.01, unit: 'pp', denominator_note: 'n=100', filter: 'all', generation: 'calc', report_tokens: ['0.01pp'] },
      { metric_id: 's2', kind: 'scalar', label: 'B', value: 12345, unit: '条', denominator_note: 'n=12345', filter: 'all', generation: 'calc', report_tokens: ['1.23万条'] },
      { metric_id: 's3', kind: 'scalar', label: 'C', value: 1.5, unit: 'kg', denominator_note: '实测重量', filter: 'all', generation: 'calc', report_tokens: ['1.5kg'] },
    ],
  });
  assert.deepEqual(okScalar.errors, [], `valid scalar tokens should pass, got ${JSON.stringify(okScalar.errors)}`);

  // 3. IEEE-754 floating-point partition sum (0.1 + 0.2 === 0.3; 0.1 + 0.1 + 0.1 + 0.7 === 1.0) MUST PASS
  const fpPart = validateMetrics({
    schema_version: '2.0',
    metrics: [
      { metric_id: 'p1', kind: 'ratio', label: '权重A', numerator: 0.1, denominator: 0.3, partition_id: 'fp-part', filter: 'all', generation: 'calc', report_tokens: ['33.3%'] },
      { metric_id: 'p2', kind: 'ratio', label: '权重B', numerator: 0.2, denominator: 0.3, partition_id: 'fp-part', filter: 'all', generation: 'calc', report_tokens: ['66.7%'] },
      { metric_id: 'q1', kind: 'ratio', label: '段1', numerator: 0.1, denominator: 1.0, partition_id: 'fp-one', filter: 'all', generation: 'calc', report_tokens: ['10%'] },
      { metric_id: 'q2', kind: 'ratio', label: '段2', numerator: 0.1, denominator: 1.0, partition_id: 'fp-one', filter: 'all', generation: 'calc', report_tokens: ['10%'] },
      { metric_id: 'q3', kind: 'ratio', label: '段3', numerator: 0.1, denominator: 1.0, partition_id: 'fp-one', filter: 'all', generation: 'calc', report_tokens: ['10%'] },
      { metric_id: 'q4', kind: 'ratio', label: '段4', numerator: 0.7, denominator: 1.0, partition_id: 'fp-one', filter: 'all', generation: 'calc', report_tokens: ['70%'] },
    ],
  });
  assert.deepEqual(fpPart.errors, [], `IEEE-754 partition sum should NOT false-positive, got ${JSON.stringify(fpPart.errors)}`);
});

test('Slice 5: number whitelist enforces word boundaries (user5000 != 5000), excludes unverified_summary & rejected claims, checks 1-2 digit quantifiers/decimals, and spares headings', async (t) => {
  // Case A: user5000 in actor_identity & SKU8888 in context MUST NOT whitelist 5000 or 8888
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s5-wb-'));
  t.after(() => rmDir(dirA));
  const runA = await createMinimalRun(dirA, {
    csvRows: [
      'id,author,role,thread,brand,body,note',
      'r1,user5000,consumer_spontaneous,th-1,BrandA,这款产品核心功能质量很好，但续费提醒不够明显,SKU8888',
      'r2,用户乙,consumer_spontaneous,th-2,BrandA,整体质量很好，不过扣款前没收到通知有点突然,测评B',
      'r3,用户丙,consumer_spontaneous,th-3,BrandA,提前两天收到了短信提醒，续费流程很清楚,测评C',
    ],
    evidenceEntries: [
      { evidence_id: 'ev-1', record_id: 'main-comments__r1', source_id: 'main-comments', dataset_id: 'main-comments', locator: 'r1', actor_identity: 'user5000', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E01', text: '这款产品核心功能质量很好，但续费提醒不够明显', context: 'SKU8888' },
      { evidence_id: 'ev-2', record_id: 'main-comments__r2', source_id: 'main-comments', dataset_id: 'main-comments', locator: 'r2', actor_identity: '用户乙', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E02', text: '整体质量很好，不过扣款前没收到通知有点突然', context: '测评B' },
      { evidence_id: 'ev-3', record_id: 'main-comments__r3', source_id: 'main-comments', dataset_id: 'main-comments', locator: 'r3', actor_identity: '用户丙', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E03', text: '提前两天收到了短信提醒，续费流程很清楚', context: '测评C' },
    ],
    specPatch: (s) => {
      s.executive.summary += ' 虚构提到 5000 条差评与 8888 元客单价。';
      return s;
    },
  });
  assert.equal((await runCli(['render', runA.runDir])).status, 0);
  const chkA = await runCli(['check', runA.runDir, '--no-register-handoff']);
  assert.equal(chkA.status, 1, 'user5000/SKU8888 MUST NOT whitelist 5000 or 8888');
  const errA = JSON.parse(chkA.stdout).errors.find((e) => e.code === 'unregistered_report_number');
  assert.ok(errA && errA.message.includes('5000') && errA.message.includes('8888'), `expected 5000 and 8888 flagged, got ${chkA.stdout}`);

  // Case B: unverified_summary source & rejected-only claim evidence MUST NOT whitelist numbers (7777 / 6666)
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s5-excl-'));
  t.after(() => rmDir(dirB));
  fs.mkdirSync(path.join(dirB, 'raw'), { recursive: true });
  fs.writeFileSync(path.join(dirB, 'raw', 'sum.csv'), 'id,author,role,body\ns1,AI摘要,consumer_spontaneous,网传销量高达7777件\n', 'utf8');
  const runB = await createMinimalRun(dirB, {
    csvRows: [
      'id,author,role,thread,brand,body,note',
      'r1,用户甲,consumer_spontaneous,th-1,BrandA,这款产品核心功能质量很好，但续费提醒不够明显,测评A',
      'r2,用户乙,consumer_spontaneous,th-2,BrandA,整体质量很好，不过扣款前没收到通知有点突然,测评B',
      'r3,用户丙,consumer_spontaneous,th-3,BrandA,提前两天收到了短信提醒，续费流程很清楚,测评C',
      'r4,用户丁,consumer_spontaneous,th-4,BrandA,传闻维修报价要6666元太离谱,测评D',
    ],
    extraDatasets: [{
      dataset_id: 'sum-src',
      path: 'raw/sum.csv',
      format: 'csv',
      provenance: 'unverified_summary',
      role: '无原件 AI 摘要',
      text_fields: ['body'],
      locator_fields: ['id'],
      actor_field: 'author',
      evidence_role_field: 'role',
    }],
    evidenceEntries: [
      { evidence_id: 'ev-1', record_id: 'main-comments__r1', source_id: 'main-comments', dataset_id: 'main-comments', locator: 'r1', actor_identity: '用户甲', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E01', text: '这款产品核心功能质量很好，但续费提醒不够明显', context: '测评A' },
      { evidence_id: 'ev-2', record_id: 'main-comments__r2', source_id: 'main-comments', dataset_id: 'main-comments', locator: 'r2', actor_identity: '用户乙', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E02', text: '整体质量很好，不过扣款前没收到通知有点突然', context: '测评B' },
      { evidence_id: 'ev-3', record_id: 'main-comments__r3', source_id: 'main-comments', dataset_id: 'main-comments', locator: 'r3', actor_identity: '用户丙', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E03', text: '提前两天收到了短信提醒，续费流程很清楚', context: '测评C' },
      { evidence_id: 'ev-sum', record_id: 'sum-src__s1', source_id: 'sum-src', dataset_id: 'sum-src', locator: 's1', actor_identity: 'AI摘要', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', handle: 'E04', text: '网传销量高达7777件', context: '' },
      { evidence_id: 'ev-rej', record_id: 'main-comments__r4', source_id: 'main-comments', dataset_id: 'main-comments', locator: 'r4', actor_identity: '用户丁', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E05', text: '传闻维修报价要6666元太离谱', context: '测评D' },
    ],
    claims: [
      {
        claim_id: 'C01',
        title: '续费触达差异决定体验观感',
        claim: '用户普遍认可产品质量，但续费前是否有效触达提醒直接分化体验感受。',
        support_ids: ['ev-1', 'ev-2'],
        counter_ids: ['ev-3'],
        confidence: '中',
        confidence_reason: '独立样本印证且有反证。',
        boundary: '仅限当前样本。',
        status: 'approved',
      },
      {
        claim_id: 'C_REJ',
        title: '被驳回的维修传闻主张',
        claim: '传闻维修报价极高。',
        support_ids: ['ev-rej'],
        counter_ids: [],
        confidence: '低',
        confidence_reason: '孤立传闻已被驳回。',
        boundary: '已驳回。',
        status: 'rejected',
      },
    ],
    specPatch: (s) => {
      s.claim_refs = ['C01'];
      s.executive.summary += ' 未核实宣称销量 7777 件且维修 6666 元。';
      return s;
    },
  });
  assert.equal((await runCli(['render', runB.runDir])).status, 0);
  const chkB = await runCli(['check', runB.runDir, '--no-register-handoff']);
  assert.equal(chkB.status, 1, 'unverified_summary (7777) & rejected claim (6666) MUST NOT whitelist numbers');
  const errB = JSON.parse(chkB.stdout).errors.find((e) => e.code === 'unregistered_report_number');
  assert.ok(errB && errB.message.includes('7777') && errB.message.includes('6666'), `expected 7777 and 6666 flagged, got ${chkB.stdout}`);

  // Case C: 1-2 digit numbers with quantifiers or decimals MUST be caught; headings like "第 1 阶段" MUST pass!
  const dirC = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s5-quant-'));
  t.after(() => rmDir(dirC));
  const runC = await createMinimalRun(dirC, {
    specPatch: (s) => {
      s.executive.recommendations = [
        '第 1 阶段先优化短信提醒，第 2 条建议跟进站内弹窗，阶段 1 分析完成后再复盘。',
      ];
      return s;
    },
  });
  assert.equal((await runCli(['render', runC.runDir])).status, 0);
  const chkCleanHeadings = await runCli(['check', runC.runDir, '--no-register-handoff']);
  assert.equal(chkCleanHeadings.status, 0, `headings like 第 1 阶段 must NOT false-alarm:\n${chkCleanHeadings.stdout}\n${chkCleanHeadings.stderr}`);

  // Now inject unregistered 1-2 digit quantified numbers & decimals
  const badQuantSpec = structuredClone(runC.reportSpec);
  badQuantSpec.executive.summary += ' 调研覆盖 15 条差评、20 人访谈，客诉翻了 3.5 倍、满意度仅 4.8 分、均价 99 元、影响 6 万户。';
  fs.writeFileSync(path.join(runC.runDir, 'report-spec.json'), JSON.stringify(badQuantSpec, null, 2));
  assert.equal((await runCli(['render', runC.runDir])).status, 0);
  const chkQuant = await runCli(['check', runC.runDir, '--no-register-handoff']);
  assert.equal(chkQuant.status, 1, 'unregistered 1-2 digit quantified numbers and decimals MUST fail');
  const errQuant = JSON.parse(chkQuant.stdout).errors.find((e) => e.code === 'unregistered_report_number');
  for (const expectedNum of ['15', '20', '3.5', '4.8', '99', '6']) {
    assert.ok(errQuant && errQuant.message.includes(expectedNum), `expected ${expectedNum} flagged, got ${chkQuant.stdout}`);
  }
});

test('Slice 5: RAW_HTML_TAG_RE allows angle-bracket brand placeholders like "对比 <BrandA> 与 <BrandB>" while blocking real HTML tags', async (t) => {
  assert.deepEqual(
    findRawHtmlInObject({ text: '对比 <BrandA> 与 <BrandB> 在 <TargetScene> 的表现，且 n < 50' }),
    [],
    'angle-bracket brand comparisons MUST NOT be flagged as raw HTML',
  );
  for (const rawHtml of [
    '含 <div class="hack">注入</div>',
    '含 <script>alert(1)</script>',
    '含 <b>加粗</b>',
    '含 <br/> 换行',
    '含 <img src=x onerror=alert(1)>',
    '含 <!-- 注释 -->',
    '含 <svg><rect width="10"/></svg>',
  ]) {
    assert.ok(findRawHtmlInObject({ text: rawHtml }).length > 0, `real HTML "${rawHtml}" MUST still be blocked`);
  }

  // E2E render + check with "对比 <BrandA> 与 <BrandB>" in report-spec.json
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s5-angle-'));
  t.after(() => rmDir(dir));
  const { runDir } = await createMinimalRun(dir, {
    specPatch: (s) => {
      s.executive.recommendations = ['后续可对比 <BrandA> 与 <BrandB> 的续费提醒触达体验。'];
      return s;
    },
  });
  const rRender = await runCli(['render', runDir]);
  assert.equal(rRender.status, 0, `render with <BrandA>/<BrandB> failed: ${rRender.stderr}`);
  const rCheck = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rCheck.status, 0, `check with <BrandA>/<BrandB> failed:\n${rCheck.stdout}\n${rCheck.stderr}`);
});

// ===========================================================================
// Slice 6: CSV parser & corpus-core hardening
// ===========================================================================

test('Slice 6: CSV parser supports CR-only (\\r) line endings, rejects duplicate headers loudly, and rejects unclosed quotes loudly', async (t) => {
  // 1. CR-only (\r) line endings
  const crCsv = 'id,author,body\rc1,甲,老式表格第一条\rc2,乙,老式表格第二条';
  const parsedCr = parseDelimited(crCsv, ',');
  assert.equal(parsedCr.records.length, 2, `CR-only CSV must parse 2 logical records, got ${parsedCr.records.length}`);
  assert.equal(parsedCr.records[0].id, 'c1');
  assert.equal(parsedCr.records[0].body, '老式表格第一条');
  assert.equal(parsedCr.records[1].id, 'c2');
  assert.equal(parsedCr.records[1].body, '老式表格第二条');

  // 2. Duplicate CSV headers MUST throw loudly (never silently overwrite)
  assert.throws(
    () => parseDelimited('id,body,body\nc1,第一列内容,第二列覆盖\n', ','),
    /重名|重复|duplicate/i,
    'duplicate CSV headers MUST throw loudly',
  );

  // 3. Unclosed CSV quotes MUST throw loudly (never swallow rest of file)
  assert.throws(
    () => parseDelimited('id,body\nc1,"未闭合的引号\nc2,被静默吞并的第二行\n', ','),
    /未闭合|引号|unclosed/i,
    'unclosed CSV quote MUST throw loudly',
  );

  // Also verify via CLI seam (`quali ingest`)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s6-csv-'));
  t.after(() => rmDir(dir));

  const runIngestCsv = async (name, content) => {
    fs.writeFileSync(path.join(dir, `${name}.csv`), content, 'utf8');
    const cfg = path.join(dir, `${name}.json`);
    fs.writeFileSync(cfg, JSON.stringify({
      datasets: [{
        dataset_id: `ds-${name}`,
        path: `${name}.csv`,
        format: 'csv',
        provenance: 'source',
        text_fields: ['body'],
        locator_fields: ['id'],
        actor_field: 'author',
      }],
    }));
    return await runCli(['ingest', cfg, path.join(dir, `out-${name}`)], { cwd: dir });
  };

  const rCr = await runIngestCsv('cr', crCsv);
  assert.equal(rCr.status, 0, `CLI ingest CR-only CSV failed: ${rCr.stderr}`);
  assert.equal(JSON.parse(rCr.stdout).total_records, 2);

  const rDup = await runIngestCsv('dup', 'id,author,body,body\nc1,甲,A,B\n');
  assert.equal(rDup.status, 1, 'CLI ingest duplicate CSV headers MUST exit 1');
  assert.match(rDup.stderr, /重名|重复|duplicate/i);

  const rUnclosed = await runIngestCsv('unclosed', 'id,author,body\nc1,甲,"未闭合\nc2,乙,下一行\n');
  assert.equal(rUnclosed.status, 1, 'CLI ingest unclosed CSV quote MUST exit 1');
  assert.match(rUnclosed.stderr, /未闭合|引号|unclosed/i);
});

test('Slice 6: corpus-core fixes LSH 13<->14 length cliff, crossPartId slug collisions, record_id.trim() normalization, and metrics-ledger 2.0 default', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-s6-corpus-'));
  t.after(() => rmDir(dir));

  // 1. LSH near-duplicate similarity across length 13 <-> 14 boundary
  const lshCorpus = path.join(dir, 'lsh-cliff.jsonl');
  const lshRecords = [
    // Normalized skeleton length 13 vs length 14 (only 1 char difference!)
    { record_id: 'lsh__r1', source_id: 'lsh', dataset_id: 'lsh', locator: 'r1', actor_identity: 'U1', text: '这双鞋子质量真的很不错啊呀' }, // 13 chars
    { record_id: 'lsh__r2', source_id: 'lsh', dataset_id: 'lsh', locator: 'r2', actor_identity: 'U2', text: '这双鞋子质量真的很不错啊呀呢' }, // 14 chars
    { record_id: 'lsh__r3', source_id: 'lsh', dataset_id: 'lsh', locator: 'r3', actor_identity: 'U3', text: '完全不相关的另一条评论反馈物流太慢了' },
  ];
  fs.writeFileSync(lshCorpus, `${lshRecords.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
  const profRes = await runCli(['corpus', 'profile', lshCorpus]);
  assert.equal(profRes.status, 0, profRes.stderr);
  const prof = JSON.parse(profRes.stdout);
  assert.ok(
    prof.duplicates.near_duplicate_clusters.some(
      (c) => c.sample_record_ids.includes('lsh__r1') && c.sample_record_ids.includes('lsh__r2'),
    ),
    `LSH must smoothly cluster length 13 <-> 14 near-duplicates without cliff: ${JSON.stringify(prof.duplicates)}`,
  );

  // 2. crossPartId slug collision ("A/B" vs "A-B", "Brand A" vs "Brand-A"), record_id.trim(), and default schema_version === "2.0"
  const normCorpus = path.join(dir, 'norm.jsonl');
  const codedCorpus = path.join(dir, 'coded.jsonl');
  const ledgerOut = path.join(dir, 'new-metrics-ledger.json');

  fs.writeFileSync(normCorpus, [
    JSON.stringify({ record_id: ' ds__r1 ', source_id: 'ds', dataset_id: 'ds', locator: 'r1', actor_identity: 'U1', group: 'A/B', text: '记录1' }),
    JSON.stringify({ record_id: 'ds__r2', source_id: 'ds', dataset_id: 'ds', locator: 'r2', actor_identity: 'U2', group: 'A-B', text: '记录2' }),
    JSON.stringify({ record_id: 'ds__r3', source_id: 'ds', dataset_id: 'ds', locator: 'r3', actor_identity: 'U3', group: 'Brand A', text: '记录3' }),
    JSON.stringify({ record_id: 'ds__r4', source_id: 'ds', dataset_id: 'ds', locator: 'r4', actor_identity: 'U4', group: 'Brand-A', text: '记录4' }),
  ].join('\n') + '\n', 'utf8');

  fs.writeFileSync(codedCorpus, [
    JSON.stringify({ record_id: 'ds__r1 ', code: 'theme_x' }),
    JSON.stringify({ record_id: ' ds__r2', code: 'theme_y' }),
    JSON.stringify({ record_id: 'ds__r3', code: 'theme_x' }),
    JSON.stringify({ record_id: 'ds__r4', code: 'theme_y' }),
  ].join('\n') + '\n', 'utf8');

  const aggRes = await runCli([
    'corpus', 'aggregate', codedCorpus,
    '--corpus', normCorpus,
    '--by', 'code',
    '--cross', 'group',
    '--partition', 'main-part',
    '--out', ledgerOut,
  ]);
  assert.equal(aggRes.status, 0, `corpus aggregate failed: ${aggRes.stderr}`);
  const agg = JSON.parse(aggRes.stdout);

  // record_id.trim() must allow joining `group: "A/B"` from normCorpus and emitting trimmed IDs
  assert.equal(agg.cross_tab.cells['A/B']?.total, 1, `record_id.trim() join failed; cross_tab=${JSON.stringify(agg.cross_tab)}`);
  assert.equal(agg.cross_tab.cells['(none)'], undefined, 'trimmed record_id must not fall through to (none)');
  assert.ok(agg.categories.every((c) => c.sample_record_ids.every((id) => id === id.trim())), 'sample_record_ids must be trimmed');

  const ledger = JSON.parse(fs.readFileSync(ledgerOut, 'utf8'));
  // Default schema_version MUST be "2.0"
  assert.equal(ledger.schema_version, '2.0', `new metrics-ledger must default to schema_version="2.0", got ${ledger.schema_version}`);
  // crossPartId must be collision-free across A/B vs A-B and Brand A vs Brand-A so validateMetrics passes!
  const crossPartitions = new Set(
    ledger.metrics.filter((m) => m.partition_id && m.partition_id !== 'main-part').map((m) => m.partition_id),
  );
  assert.equal(crossPartitions.size, 4, `expected 4 distinct cross partition_ids for 4 colliding groups, got ${JSON.stringify([...crossPartitions])}`);
  const mVal = validateMetrics(ledger);
  assert.deepEqual(mVal.errors, [], `emitted ledger with colliding cross slugs MUST pass validateMetrics, got ${JSON.stringify(mVal.errors)}`);

  // 3. validation-core record_id.trim() consistency
  const trimCorpus = [{ record_id: ' ds__r1 ', source_id: 'ds', dataset_id: 'ds', locator: 'r1', text: '质量稳定好用，推荐购买' }];
  const trimEv = {
    entries: [
      { evidence_id: 'e1', record_id: 'ds__r1', source_id: 'ds', dataset_id: 'ds', locator: 'r1', actor_identity: 'U1', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E1', text: '质量稳定好用' },
      { evidence_id: 'e2', record_id: ' ds__r1 ', source_id: 'ds', dataset_id: 'ds', locator: 'r1', actor_identity: 'U2', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E2', text: '推荐购买' },
    ],
  };
  const traceTrim = validateEvidenceAgainstCorpus(trimEv, trimCorpus);
  assert.deepEqual(traceTrim.errors, [], `trimmed record_id lookup should succeed, got ${JSON.stringify(traceTrim.errors)}`);
  const ecTrim = validateEvidenceAndClaims(trimEv, {
    claims: [{
      claim_id: 'C1',
      claim: '同条拆段测试',
      support_ids: ['e1', 'e2'],
      counter_ids: [],
      counter_search_note: '全量检索未发现任何反例说明情况',
      confidence: '中',
      confidence_reason: '测试',
      boundary: '测试',
      status: 'approved',
    }],
  }, { corpusById: traceTrim.corpusById });
  assert.ok(
    ecTrim.errors.some((e) => e.code === 'same_record_support'),
    `whitespace-padded duplicate record_id must still trigger same_record_support, got ${JSON.stringify(ecTrim.errors)}`,
  );
});

test('Slice 7: report-spec.schema.json and quali check reject evidence_role="unassigned" or blank in data_sources[] consistently with evidence-index', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-ev-role-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const specBase = JSON.parse(fs.readFileSync(path.join(ROOT, 'evals', 'fixtures', 'report-spec.json'), 'utf8'));

  // 1. Schema rejects literal "unassigned" in data_sources[].evidence_role
  const badSchemaSpec = structuredClone(specBase);
  badSchemaSpec.data_sources[0].evidence_role = 'unassigned';
  const schemaErrs = validateWithContract(badSchemaSpec, 'report-spec.schema.json', 'report-spec');
  assert.ok(
    schemaErrs.some((e) => /evidence_role/.test(e)),
    `report-spec.schema.json MUST reject data_sources[].evidence_role="unassigned", got ${JSON.stringify(schemaErrs)}`,
  );

  // 2. quali check rejects case-insensitive "UNASSIGNED" and blank whitespace in data_sources[].evidence_role
  const csvPath = path.join(dir, 'comments.csv');
  fs.writeFileSync(csvPath, [
    'id,author,role,text,context',
    'r1,用户甲,consumer_spontaneous,续航体验很稳，日常通勤够用,测评A',
    'r2,用户乙,consumer_spontaneous,音质通透，佩戴舒适不压耳,测评B',
    'r3,用户丙,consumer_spontaneous,充电速度一般，偶有发热提示,测评C',
  ].join('\n'), 'utf8');
  const cfgPath = path.join(dir, 'corpus-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [{
      dataset_id: 'ds1',
      source_id: 'ds1',
      path: csvPath,
      format: 'csv',
      provenance: 'source',
      coverage: 'full',
      role: '原始评论',
      text_field: 'text',
      actor_field: 'author',
      locator_field: 'id',
      context_field: 'context',
      evidence_role_field: 'role',
    }],
  }, null, 2), 'utf8');
  const runDir = path.join(dir, 'run');
  assert.equal((await runCli(['ingest', cfgPath, runDir])).status, 0);

  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify({
    schema_version: '2.0',
    entries: [
      { evidence_id: 'ev-1', record_id: 'ds1__r1', source_id: 'ds1', dataset_id: 'ds1', locator: 'r1', actor_identity: '用户甲', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E01', text: '续航体验很稳，日常通勤够用', context: '测评A' },
      { evidence_id: 'ev-2', record_id: 'ds1__r2', source_id: 'ds1', dataset_id: 'ds1', locator: 'r2', actor_identity: '用户乙', identity_status: 'inferred', evidence_role: 'experience_detail', handle: 'E02', text: '音质通透，佩戴舒适不压耳', context: '测评B' },
      { evidence_id: 'ev-3', record_id: 'ds1__r3', source_id: 'ds1', dataset_id: 'ds1', locator: 'r3', actor_identity: '用户丙', identity_status: 'inferred', evidence_role: 'counter_signal', handle: 'E03', text: '充电速度一般，偶有发热提示', context: '测评C' },
    ],
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C1',
      claim: '日常体验表现稳定但存在充电发热反馈',
      support_ids: ['ev-1', 'ev-2'],
      counter_ids: ['ev-3'],
      confidence: '中',
      confidence_reason: '两名独立用户支撑并含一条充电反证',
      boundary: '仅限当前评论样本',
      status: 'approved',
    }],
  }, null, 2), 'utf8');

  for (const badRole of ['UNASSIGNED', '   ']) {
    const spec = {
      schema_version: '2.0',
      method: 'inductive-thematic',
      meta: {
        title: '角色契约测试',
        subtitle: '副标题',
        method_name: '通用归纳主题分析',
        report_type: '定性分析报告',
        data_scope: '原始评论样本',
        date_range: '2026-01',
        sample_size: '有效评论 3 条',
        analysis_date: '2026-12-09',
      },
      executive: {
        headline: '体验稳定但充电偶有发热',
        summary: '综合评论形成初步归纳结论。',
        key_conclusions: ['续航与音质反馈积极，需关注充电温控。'],
        recommendations: ['优化充电热管理策略。'],
        overall_confidence: '中',
        decision_boundary: '仅限样本范围。',
        confirmation_scope: '已在方案确认环节锁定通用归纳主题分析。',
      },
      data_sources: [{
        source_id: 'ds1',
        label: '原始评论',
        provenance: 'source',
        coverage: 'full',
        record_count: 3,
        evidence_role: badRole,
      }],
      sample_ledger: ['有效逻辑记录 3 条。'],
      field_and_role_ledger: ['actor_identity 与 evidence_role 已分离登记。'],
      method_visual: {
        headline: '主题归纳总览',
        diagnostic_level: 'full_thematic',
        codebook_summary: '围绕核心使用体验归纳主题。',
        themes: [{
          theme_id: 'T1',
          name: '核心体验',
          definition: '续航与音质反馈',
          tension: '体验好评与充电发热并存',
          counter_note: '含充电发热反证',
          evidence_ids: ['ev-1', 'ev-2', 'ev-3'],
          claim_ids: ['C1'],
        }],
      },
      claim_refs: ['C1'],
      appendix: {
        sampling: ['全量读取 3 条样本。'],
        parameters: ['单源编译。'],
        limitations: ['样本量小。'],
        next_steps: ['扩大抽样复核。'],
      },
    };
    fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(spec, null, 2), 'utf8');
    await runCli(['render', runDir]);
    const chk = await runCli(['check', runDir]);
    assert.equal(chk.status, 1, `quali check MUST reject data_sources[].evidence_role=${JSON.stringify(badRole)} (stderr=${chk.stderr})`);
    const payload = JSON.parse(chk.stdout);
    assert.ok(
      payload.errors.some((e) => e.code === 'unassigned_evidence_role'),
      `expected unassigned_evidence_role for ${JSON.stringify(badRole)}, got ${JSON.stringify(payload.errors)}`,
    );
  }
});

// ===========================================================================
// Slice 8 (Wave 1 Q-03): Metric gate calibration & 4-digit ratio date regex
// ===========================================================================

test('Slice 8 (Q-03): unbound auxiliary backup metrics in metrics-ledger.json never trigger false missing_metric_token', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-q03-aux-'));
  t.after(() => rmDir(dir));

  const { runDir, metricsDoc } = await createMinimalRun(dir, {
    specPatch: (s) => {
      // Explicitly bind only m-notice and m-clear; auxiliary cross-tab metrics are NOT bound
      s.metric_refs = ['m-notice', 'm-clear'];
      return s;
    },
  });

  // Case A: Render cleanly with auxiliary backup metrics present in metrics-ledger.json (not cited in prose/diagram)
  const withAux = structuredClone(metricsDoc);
  withAux.metrics.push(
    {
      metric_id: 'aux-crosstab-1',
      kind: 'ratio',
      label: '辅助交叉表分组A占比',
      numerator: 17,
      denominator: 50,
      percentage: 34,
      filter: 'BrandA × 续费分组（辅助备份）',
      generation: 'quali corpus aggregate --by code --cross group',
      report_tokens: ['17/50', '34%'],
    },
    {
      metric_id: 'aux-crosstab-2',
      kind: 'scalar',
      label: '辅助中位回复长度',
      value: 28,
      unit: '字',
      denominator_note: '辅助备份中位数',
      filter: '全部备份评论',
      generation: 'quali corpus profile text_length.median',
      report_tokens: ['28字'],
    },
  );
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(withAux, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);

  const chkClean = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(chkClean.status, 0, `unbound auxiliary backup metrics must pass cleanly:\n${chkClean.stdout}\n${chkClean.stderr}`);

  // Case B: Even when an unbound auxiliary metric's tokens do not appear in report.md/report.html at all,
  // check must NOT emit missing_metric_token for the unbound auxiliary metric.
  const extraAux = structuredClone(withAux);
  extraAux.metrics.push({
    metric_id: 'aux-unrendered-backup',
    kind: 'ratio',
    label: '未写入正文备份交叉项',
    numerator: 11,
    denominator: 40,
    percentage: 27.5,
    filter: '未入正文备份指标',
    generation: 'quali corpus aggregate --by code --cross segment',
    report_tokens: ['11/40', '27.5%'],
  });
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(extraAux, null, 2));
  const chkNoToken = await runCli(['check', runDir, '--no-register-handoff']);
  const noTokenOut = JSON.parse(chkNoToken.stdout);
  assert.equal(
    noTokenOut.errors.some((e) => e.code === 'missing_metric_token' && e.message.includes('aux-unrendered-backup')),
    false,
    `unbound auxiliary metric must NEVER trigger missing_metric_token, got ${JSON.stringify(noTokenOut.errors)}`,
  );
});

test('Slice 8 (Q-03): bound metrics (metric_refs, method visual diagrams, summary slots) strictly fail when omitted or drifted, and reverse unregistered-number scan stays 100% strict', async (t) => {
  // 1. collectBoundMetricIds captures metric_refs, diagram bindings, and executive summary metric slots
  const boundSet = collectBoundMetricIds({
    metric_refs: ['m-ref-1'],
    executive: {
      summary_metrics: [{ label: '核心占比', metric_id: 'm-summary-slot' }],
      summary_metric_ids: ['m-summary-id'],
    },
    method_visual: {
      frequency_metric_ids: ['m-freq-1'],
      themes: [{ theme_id: 'T1', metric_id: 'm-theme-1' }],
    },
  });
  assert.deepEqual(
    [...boundSet].sort(),
    ['m-freq-1', 'm-ref-1', 'm-summary-id', 'm-summary-slot', 'm-theme-1'],
  );

  // 2. metric_refs bound metric omitted from prose & diagram MUST fail missing_metric_token even after render auto-prints the ledger table
  const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-q03-bound-omit-'));
  t.after(() => rmDir(dirA));
  const runA = await createMinimalRun(dirA, {
    specPatch: (s) => {
      s.metric_refs = ['m-notice', 'm-clear', 'm-omitted'];
      return s;
    },
  });
  const metricsA = structuredClone(runA.metricsDoc);
  metricsA.metrics.push({
    metric_id: 'm-omitted',
    kind: 'ratio',
    label: '已绑定但遗漏写入正文指标',
    numerator: 7,
    denominator: 20,
    percentage: 35,
    filter: '已绑定核验测试',
    generation: 'manual',
    report_tokens: ['7/20', '35%'],
  });
  fs.writeFileSync(path.join(runA.runDir, 'metrics-ledger.json'), JSON.stringify(metricsA, null, 2));
  assert.equal((await runCli(['render', runA.runDir])).status, 0);

  const chkA = await runCli(['check', runA.runDir, '--no-register-handoff']);
  assert.equal(chkA.status, 1, 'bound metric_refs metric omitted from narrative/diagram MUST fail even when auto-rendered in ledger table');
  const errsA = JSON.parse(chkA.stdout).errors;
  assert.ok(
    errsA.some((e) => e.code === 'missing_metric_token' && e.message.includes('report.md') && e.message.includes('m-omitted')),
    `expected report.md missing_metric_token for m-omitted, got ${JSON.stringify(errsA)}`,
  );
  assert.ok(
    errsA.some((e) => e.code === 'missing_metric_token' && e.message.includes('report.html') && e.message.includes('m-omitted')),
    `expected report.html missing_metric_token for m-omitted, got ${JSON.stringify(errsA)}`,
  );

  // 3. Diagram-bound metric (via themes[].metric_id / frequency_metric_ids, even with metric_refs=[]) passes when rendered in diagram,
  //    and strictly fails on missing token or unknown metric_id
  const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-q03-diag-bound-'));
  t.after(() => rmDir(dirB));
  const runB = await createMinimalRun(dirB, {
    specPatch: (s) => {
      s.metric_refs = [];
      // Remove 66.7% and 2/3 from executive prose; rely ONLY on method_visual diagram binding
      s.executive.summary = '在 3 条评论中，续费触达差异显著分化体验感受。';
      s.executive.key_conclusions = [
        '缺少续费提醒成为负面观感焦点。',
        '提前短信提醒显著改善流程清晰度。',
        '产品核心质量仍获得普遍正面认可。',
      ];
      return s;
    },
  });
  assert.equal((await runCli(['render', runB.runDir])).status, 0);
  const chkBPass = await runCli(['check', runB.runDir, '--no-register-handoff']);
  assert.equal(chkBPass.status, 0, `diagram-bound metrics rendered in SVG/table should pass:\n${chkBPass.stdout}\n${chkBPass.stderr}`);

  // Now drift themes[0] (remove m-notice from frequency_metric_ids and write drifted 68.5% in prose instead of 66.7%)
  const driftedSpec = structuredClone(runB.reportSpec);
  driftedSpec.method_visual.frequency_metric_ids = ['m-clear'];
  driftedSpec.method_visual.themes[0].count = 1;
  driftedSpec.method_visual.themes[0].percentage = 33.3;
  driftedSpec.executive.summary = '在 3 条评论中，缺少续费提醒疑似高达 68.5%，另有 42 条未登记反馈。';
  fs.writeFileSync(path.join(runB.runDir, 'report-spec.json'), JSON.stringify(driftedSpec, null, 2));
  assert.equal((await runCli(['render', runB.runDir])).status, 0);

  const chkBDrift = await runCli(['check', runB.runDir, '--no-register-handoff']);
  assert.equal(chkBDrift.status, 1, 'drifted diagram-bound metric & unregistered prose numbers MUST fail');
  const errsBDrift = JSON.parse(chkBDrift.stdout).errors;
  assert.ok(
    errsBDrift.some((e) => e.code === 'missing_metric_token' && e.message.includes('m-notice')),
    `expected missing_metric_token for diagram-bound m-notice, got ${JSON.stringify(errsBDrift)}`,
  );
  assert.ok(
    errsBDrift.some((e) => e.code === 'unregistered_report_number' && e.message.includes('68.5%') && e.message.includes('42')),
    `expected unregistered_report_number for drifted 68.5% and bare 42, got ${JSON.stringify(errsBDrift)}`,
  );

  // Unknown diagram-bound metric_id MUST fail unknown_metric_ref
  const ghostSpec = structuredClone(runB.reportSpec);
  ghostSpec.method_visual.themes[0].metric_id = 'm-nonexistent';
  fs.writeFileSync(path.join(runB.runDir, 'report-spec.json'), JSON.stringify(ghostSpec, null, 2));
  assert.equal((await runCli(['render', runB.runDir])).status, 0);
  const chkGhost = await runCli(['check', runB.runDir, '--no-register-handoff']);
  assert.equal(chkGhost.status, 1);
  assert.ok(
    JSON.parse(chkGhost.stdout).errors.some((e) => e.code === 'unknown_metric_ref' && e.message.includes('m-nonexistent')),
    `expected unknown_metric_ref for m-nonexistent, got ${chkGhost.stdout}`,
  );

  // Deleting metrics-ledger.json when method_visual binds metric_id (even with metric_refs=[]) MUST fail missing_metrics_ledger
  fs.rmSync(path.join(runB.runDir, 'metrics-ledger.json'));
  const chkNoLedger = await runCli(['check', runB.runDir, '--no-register-handoff']);
  assert.equal(chkNoLedger.status, 1);
  assert.ok(
    JSON.parse(chkNoLedger.stdout).errors.some((e) => e.code === 'missing_metrics_ledger'),
    `expected missing_metrics_ledger when diagram binds metric_id without ledger, got ${chkNoLedger.stdout}`,
  );
});

test('Slice 8 (Q-03): calendar date stripping spares 4-digit numerator ratios (1019/1501, 1354/1501, 1950/2000, 2001/12000) while stripping valid calendar dates and catching forged 4-digit ratios', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-q03-ratio-regex-'));
  t.after(() => rmDir(dir));

  const run = await createMinimalRun(dir, {
    metrics: [
      {
        metric_id: 'm-pos-ratio',
        kind: 'ratio',
        label: '有效讨论占比',
        numerator: 1019,
        denominator: 1501,
        percentage: 67.9,
        filter: '全量 1501 条评论',
        generation: 'quali corpus aggregate --by code',
        report_tokens: ['1019/1501', '67.9%'],
      },
      {
        metric_id: 'm-entity-ratio',
        kind: 'ratio',
        label: '实体覆盖占比',
        numerator: 1354,
        denominator: 1501,
        percentage: 90.2,
        filter: '全量 1501 条评论',
        generation: 'quali corpus aggregate --by entity_hit',
        report_tokens: ['1354/1501', '90.2%'],
      },
      {
        metric_id: 'm-yearlike-ratio',
        kind: 'ratio',
        label: '近两千样本高占比',
        numerator: 1950,
        denominator: 2000,
        percentage: 97.5,
        filter: '跨期复核样本',
        generation: 'quali corpus aggregate --by verified',
        report_tokens: ['1950/2000', '97.5%'],
      },
      {
        metric_id: 'm-monthlike-denom',
        kind: 'ratio',
        label: '万级样本核心占比',
        numerator: 2001,
        denominator: 12000,
        percentage: 16.7,
        filter: '万级样本核验',
        generation: 'quali corpus aggregate --by core',
        report_tokens: ['2001/12000', '16.7%'],
      },
    ],
    specPatch: (s) => {
      s.meta.date_range = '2026-03-01 至 2026-03-05';
      s.executive.summary = [
        '在 2026年3月（2026-03、2026/03 至 2026/12、2026.03、2026/03/15、2026年3月15日及 2025年）采集的评论中：',
        '有效讨论占 1019/1501 条（67.9%），实体覆盖占 1354/1501 条（90.2%），',
        '跨期复核占 1950/2000 条（97.5%），万级核验占 2001/12000 条（16.7%，亦写作 2,001/12,000）。',
      ].join('');
      s.executive.key_conclusions = [
        '有效讨论占 1019/1501（67.9%），2026-03-01 至 2026-03-05 保持稳定。',
        '实体覆盖占 1354/1501（90.2%），2026/01-2026/12 趋势一致。',
      ];
      s.method_visual.themes = [
        {
          theme_id: 'T1',
          name: '有效讨论核心主题',
          definition: '集中反映真实使用反馈。',
          count: 1019,
          denominator: 1501,
          percentage: 67.9,
          metric_id: 'm-pos-ratio',
          tension: '正向体验与触达摩擦并存。',
          counter_note: '已有提前收到短信提醒的正面反例。',
          evidence_ids: ['ev-1', 'ev-2'],
          claim_ids: ['C01'],
        },
        {
          theme_id: 'T2',
          name: '实体覆盖边界',
          definition: '明确提及品牌或产品实体。',
          count: 1354,
          denominator: 1501,
          percentage: 90.2,
          metric_id: 'm-entity-ratio',
          tension: '泛化讨论仍占少数。',
          counter_note: '部分泛化短评未指名实体。',
          evidence_ids: ['ev-3'],
        },
      ];
      s.method_visual.frequency_metric_ids = ['m-pos-ratio', 'm-entity-ratio'];
      s.metric_refs = ['m-pos-ratio', 'm-entity-ratio', 'm-yearlike-ratio', 'm-monthlike-denom'];
      return s;
    },
  });

  // Positive case: valid 4-digit ratios + valid calendar dates MUST pass with zero unregistered_report_number
  assert.equal((await runCli(['render', run.runDir])).status, 0);
  const chkOk = await runCli(['check', run.runDir, '--no-register-handoff']);
  assert.equal(chkOk.status, 0, `4-digit ratios (1019/1501, 1354/1501, 1950/2000, 2001/12000) + valid dates must pass cleanly:\n${chkOk.stdout}\n${chkOk.stderr}`);

  // Negative case 1: forged unregistered 4-digit ratios & year-like decimal MUST NOT be swallowed as dates!
  const forgedSpec = structuredClone(run.reportSpec);
  forgedSpec.executive.summary += ' 另编造未登记比例 9999/1501、2024/12000 与未登记单价 1999.5 元。';
  fs.writeFileSync(path.join(run.runDir, 'report-spec.json'), JSON.stringify(forgedSpec, null, 2));
  assert.equal((await runCli(['render', run.runDir])).status, 0);
  const chkForged = await runCli(['check', run.runDir, '--no-register-handoff']);
  assert.equal(chkForged.status, 1, 'forged unregistered 4-digit ratios & 1999.5 MUST fail unregistered_report_number');
  const forgedErr = JSON.parse(chkForged.stdout).errors.find((e) => e.code === 'unregistered_report_number');
  for (const rogue of ['9999/1501', '2024/12000', '1999.5']) {
    assert.ok(
      forgedErr && forgedErr.message.includes(rogue),
      `expected forged token "${rogue}" caught as unregistered_report_number (not eaten by date regex), got ${chkForged.stdout}`,
    );
  }

  // Negative case 2: validateMetrics scalar parser MUST NOT eat 1019/1501 into "01" matching value=1
  const badScalarRatio = validateMetrics({
    schema_version: '2.0',
    metrics: [{
      metric_id: 'm-scalar-ratio-bug',
      kind: 'scalar',
      label: '测试标量误写四位分数',
      value: 1,
      unit: '条',
      denominator_note: '测试',
      filter: 'all',
      generation: 'calc',
      report_tokens: ['1019/1501'],
    }],
  });
  assert.ok(
    badScalarRatio.errors.some((e) => e.code === 'metric_scalar_mismatch'),
    `scalar token "1019/1501" with value=1 MUST fail metric_scalar_mismatch (not get eaten to "01"), got ${JSON.stringify(badScalarRatio.errors)}`,
  );

  // Dogfood regression: Chinese clause comma `，` between adjacent metrics (`87/306，28.4%`) must NEVER glue numbers,
  // and integer percentage token `34%` matches exact `34.0%` (and vice versa) while preserving whole-number boundaries.
  assert.equal(containsMetricToken('高频款（ModelA 87/306，28.4%；ModelB 37/306，12.1%）', '87/306'), true);
  assert.equal(containsMetricToken('高频款（ModelA 87/306，28.4%；ModelB 37/306，12.1%）', '28.4%'), true);
  assert.equal(containsMetricToken('总计 1,501 条记录，占比 34.0%（511/1501）', '1501'), true);
  assert.equal(containsMetricToken('总计 1,501 条记录，占比 34.0%（511/1501）', '34%'), true);
  assert.equal(containsMetricToken('总计 1,501 条记录，占比 34%（511/1501）', '34.0%'), true);
  assert.equal(containsMetricToken('占比 134.0% 与 34.5% 与 12.6%', '34%'), false);
  assert.equal(containsMetricToken('占比 134.0% 与 34.5% 与 12.6%', '2.6%'), false);
});







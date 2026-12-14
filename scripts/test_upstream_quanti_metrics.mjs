#!/usr/bin/env node
/**
 * Black-box & property-based tests for Wave 2 Ticket #02:
 * Symmetric upstream quantitative metric citation (`upstream_metric_refs`).
 *
 * Seams under test:
 *  1. `scripts/lib/quanti-metrics.mjs` (`resolveUpstreamMetricRefs`)
 *  2. Unified CLI `quali.mjs render`, `quali.mjs check`, and `quali.mjs visual-smoke`
 *  3. Seeded isolation property over random upstream quantitative metric suites
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { invokeFactCheck } from './lib/fact-check-client.mjs';
import { CliExit } from './lib/cli-args.mjs';
import { collectBoundMetricIds } from './lib/check-core.mjs';
import { validateWithContract } from './lib/schema.mjs';
import { runQualiCli } from './quali.mjs';
import { assertPropertyAsync, gen } from '../evals/prop-engine.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const sha256 = (bufOrStr) => crypto.createHash('sha256').update(bufOrStr).digest('hex');
const sha256File = (p) => sha256(fs.readFileSync(p));

async function runQuali(argv, { cwd = ROOT } = {}) {
  const prevCwd = process.cwd();
  const targetCwd = cwd ? path.resolve(cwd) : null;
  if (targetCwd && targetCwd !== prevCwd) process.chdir(targetCwd);
  try {
    const res = await runQualiCli(argv);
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
    return { status: 1, stdout: '', stderr: `${err?.message || String(err)}\n` };
  } finally {
    if (targetCwd && targetCwd !== prevCwd) process.chdir(prevCwd);
  }
}

function rmDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * Scaffold a realistic upstream `planners-quanti-box` verified_analysis run directory
 * (raw CSV + analysis-results.json + optional plan.json + analysis-report.md +
 *  verified-analysis.json + stamped source-index/4.0.0) and import it via real
 * `planners-fact-check ledger import-analysis` into a downstream target source-index.json.
 */
async function scaffoldUpstreamQuantiRun(baseDir, {
  runName = 'quanti-run',
  sourceId = 'quanti-xhs-notes-study',
  rawProvenance = 'source',
  results = null,
  plan = null,
  skipPlan = false,
  omitDataset = false,
} = {}) {
  const quantiDir = path.join(baseDir, runName);
  fs.mkdirSync(quantiDir, { recursive: true });

  const rawCsvPath = path.join(quantiDir, 'raw_notes.csv');
  fs.writeFileSync(
    rawCsvPath,
    'note_id,tier,eng_rate,likes,text\nn1,top_5pct,0.084,1200,高藏爆文样例一\nn2,rest,0.012,120,普通笔记样例二\n',
    'utf8',
  );

  const planDoc = plan ?? {
    schema_version: '1.0',
    context_id: 'xhs-notes-study',
    tier: 'standard',
    decision_question: '高藏爆文群与普通笔记在互动率与规模上的定量差异',
    decision_context: { known: ['已清洗全量3000篇笔记'], unknown: ['爆文背后的定性机制'] },
    primary_method: 'stratified_segment_benchmark',
    secondary_methods: [],
    classification_enabled: false,
    viability: { status: 'ok', fatal_override_approved: false },
    dedup_policy: { policy: 'none' },
    metric_contracts: [
      {
        contract_id: 'eng_rate',
        observation_unit: 'note',
        definition: '单篇笔记互动率（点赞+收藏+评论）/曝光',
        denominator: '曝光量',
        unit: '%',
        time_window: '2026-Q1',
        allowed_uses: ['分层基准对比'],
        forbidden_uses: ['因果外推'],
      },
      {
        contract_id: 'segment_share',
        observation_unit: 'note',
        definition: '分群占全量笔记比例',
        denominator: '全量笔记数',
        unit: '%',
        time_window: '2026-Q1',
        allowed_uses: ['体量界定'],
        forbidden_uses: ['全市场份额'],
      },
      {
        contract_id: 'segment_n',
        observation_unit: 'note',
        definition: '分群逻辑记录数',
        denominator: null,
        unit: '篇',
        time_window: '2026-Q1',
        allowed_uses: ['样本量声明'],
        forbidden_uses: ['无'],
      },
      {
        contract_id: 'tier_summary',
        observation_unit: 'segment',
        definition: '各分层互动率与样本数',
        denominator: '分群内笔记',
        unit: '%',
        time_window: '2026-Q1',
        allowed_uses: ['分群对比'],
        forbidden_uses: ['因果归因'],
      },
    ],
    planned_views: [
      { view_id: 'v-tier', relation: '分层互动率对比', status: 'keep', omission_reason: null },
    ],
  };

  let planSha = null;
  if (!skipPlan) {
    const planPath = path.join(quantiDir, 'plan.json');
    const planText = `${JSON.stringify(planDoc, null, 2)}\n`;
    fs.writeFileSync(planPath, planText, 'utf8');
    planSha = sha256(planText);
  }

  const resultsDoc = {
    schema_version: '3.1',
    input: {
      data_snapshot_sha256: sha256File(rawCsvPath),
      plan_sha256: planSha,
      dataset_manifest_sha256: null,
      transformation_version: 'quanti-test-v1',
    },
    results: results ?? {
      top_5pct_median_eng_rate: {
        contract_id: 'eng_rate',
        kind: 'scalar',
        value: 0.084,
        computation_trace: {
          unit: '%',
          input_scale: 'fraction',
          digits: 1,
          ci: [0.071, 0.097],
          ci_level: 0.95,
          method: 'bootstrap_median',
          n: 150,
        },
      },
      top_5pct_share: {
        contract_id: 'segment_share',
        kind: 'scalar',
        value: 0.05,
        computation_trace: '150 / 3000',
      },
      top_5pct_n: {
        contract_id: 'segment_n',
        kind: 'scalar',
        value: 150,
      },
      tier_breakdown: {
        contract_id: 'tier_summary',
        kind: 'series',
        value: [
          { label: 'top_5pct', value: 8.4, n: 150 },
          { label: 'rest', value: 1.2, n: 2850 },
        ],
      },
      uncited_avg_likes: {
        contract_id: 'segment_n',
        kind: 'scalar',
        value: 4782,
      },
      uncited_bounce_rate: {
        contract_id: 'eng_rate',
        kind: 'scalar',
        value: 0.376,
      },
    },
  };

  const resultsPath = path.join(quantiDir, 'analysis-results.json');
  fs.writeFileSync(resultsPath, `${JSON.stringify(resultsDoc, null, 2)}\n`, 'utf8');

  const reportMdPath = path.join(quantiDir, 'analysis-report.md');
  fs.writeFileSync(reportMdPath, '# 定量基准分析报告\n\n高藏爆文群互动率中位数 8.4%（n=150）。\n', 'utf8');

  const datasetPath = path.join(quantiDir, 'enriched-dataset.jsonl');
  if (!omitDataset) {
    fs.writeFileSync(
      datasetPath,
      [
        JSON.stringify({ record_id: 'raw__n1', tier: 'top_5pct', eng_rate: 0.084, text: '高藏爆文样例一' }),
        JSON.stringify({ record_id: 'raw__n2', tier: 'rest', eng_rate: 0.012, text: '普通笔记样例二' }),
      ].join('\n') + '\n',
      'utf8',
    );
  }

  const siPath = path.join(quantiDir, 'source-index.json');
  const initRes = await invokeFactCheck(['ledger', 'init', siPath, '--source-root', '.']);
  assert.equal(initRes.status, 0, `quanti ledger init failed: ${initRes.stderr}`);

  const regRaw = await invokeFactCheck([
    'ledger', 'register', siPath, '--json-stdin', '--stamp', '--strict-files',
  ], {
    stdin: JSON.stringify({
      source_id: 'raw-notes',
      origin: { path: 'raw_notes.csv' },
      provenance: rawProvenance,
      coverage: { status: 'full', read_scope: null, reason: null, impact_if_incomplete: null },
      audit_layer: { mode: 'source_file' },
      meta: { kind: 'workbook', role: '原始社媒笔记表' },
    }),
  });
  assert.equal(regRaw.status, 0, `quanti ledger register raw failed: ${regRaw.stderr}`);

  const artifacts = [
    { role: 'analysis_results', path: 'analysis-results.json', sha256: sha256File(resultsPath) },
    { role: 'report_markdown', path: 'analysis-report.md', sha256: sha256File(reportMdPath) },
    ...(!omitDataset
      ? [{ role: 'analysis_dataset', path: 'enriched-dataset.jsonl', sha256: sha256File(datasetPath) }]
      : []),
  ];

  const manifestPath = path.join(quantiDir, 'verified-analysis.json');
  const manifestDoc = {
    contract_version: 'verified-analysis/1.0.0',
    source_id: sourceId,
    report_path: 'analysis-report.md',
    kind: 'document',
    role: '小红书笔记分层定量基准（已验证定量分析）',
    method: 'planners-quanti-box/v4',
    source_index: 'source-index.json',
    derived_from_sources: ['raw-notes'],
    artifacts,
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifestDoc, null, 2)}\n`, 'utf8');

  const handoffProv = rawProvenance === 'unverified_summary' ? 'unverified_summary' : 'verified_derived';
  const regHandoff = await invokeFactCheck([
    'ledger', 'register', siPath, '--json-stdin', '--stamp', '--strict-files',
  ], {
    stdin: JSON.stringify({
      source_id: sourceId,
      origin: { path: 'analysis-report.md' },
      provenance: handoffProv,
      coverage: { status: 'full', read_scope: null, reason: null, impact_if_incomplete: null },
      audit_layer: {
        mode: 'verified_analysis',
        path: 'verified-analysis.json',
        method: 'planners-quanti-box/v4',
        artifacts,
        derived_from_sources: ['raw-notes'],
      },
      meta: { kind: 'document', role: manifestDoc.role },
    }),
  });
  assert.equal(regHandoff.status, 0, `quanti ledger register verified_analysis failed: ${regHandoff.stderr}`);

  return { quantiDir, sourceId, siPath, manifestPath, resultsPath, reportMdPath };
}

test('Slice 1: quanti-metrics resolves real imported verified_analysis scalars, fractions, series, CI/unit/method metadata, and exact whitelisted tokens only', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-s1-'));
  t.after(() => rmDir(tmp));

  const upstream = await scaffoldUpstreamQuantiRun(tmp);
  const qualiDir = path.join(tmp, 'quali-run');
  fs.mkdirSync(qualiDir, { recursive: true });
  const qualiSiPath = path.join(qualiDir, 'source-index.json');
  assert.equal((await invokeFactCheck(['ledger', 'init', qualiSiPath, '--source-root', '.'])).status, 0);
  const imp = await invokeFactCheck([
    'ledger', 'import-analysis', qualiSiPath,
    '--from-analysis', upstream.quantiDir,
    '--stamp', '--strict-files',
  ]);
  assert.equal(imp.status, 0, `import-analysis failed: ${imp.stderr}\n${imp.stdout}`);

  const { resolveUpstreamMetricRefs } = await import('./lib/quanti-metrics.mjs');

  const res = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [
      {
        source_id: upstream.sourceId,
        result_id: 'top_5pct_median_eng_rate',
        label: 'Top 5% 高藏爆文互动率中位数',
      },
      {
        source_id: upstream.sourceId,
        result_id: 'top_5pct_share',
      },
      {
        source_id: upstream.sourceId,
        result_id: 'top_5pct_n',
        label: '高藏爆文样本量',
      },
      {
        source_id: upstream.sourceId,
        result_id: 'tier_breakdown',
        label: '分层互动率对照',
      },
    ],
  });

  assert.equal(res.citedCount, 4);
  assert.deepEqual(res.errors, [], `expected zero errors, got ${JSON.stringify(res.errors)}`);
  assert.equal(res.resolved.length, 4);

  const [mRate, mShare, mN, mSeries] = res.resolved;
  assert.equal(mRate.source_id, upstream.sourceId);
  assert.equal(mRate.result_id, 'top_5pct_median_eng_rate');
  assert.equal(mRate.label, 'Top 5% 高藏爆文互动率中位数');
  assert.equal(mRate.kind, 'scalar');
  assert.equal(mRate.contract_id, 'eng_rate');
  assert.equal(mRate.display_value, '8.4%');
  assert.equal(mRate.unit, '%');
  assert.equal(mRate.method, 'bootstrap_median');
  assert.match(mRate.ci_display, /7\.1%.*9\.7%/);
  assert.equal(mRate.provenance, 'verified_derived');
  assert.ok(mRate.registered_tokens.includes('8.4%'));
  assert.ok(mRate.registered_tokens.includes('0.084'));
  assert.ok(mRate.registered_tokens.includes('7.1%'));
  assert.ok(mRate.registered_tokens.includes('9.7%'));
  assert.ok(mRate.registered_tokens.includes('150'));

  // Fraction share 0.05 with unit % from SHA-verified plan.json -> 5% / 5.0%
  assert.equal(mShare.display_value, '5.0%');
  assert.ok(mShare.registered_tokens.includes('5%'));
  assert.ok(mShare.registered_tokens.includes('5.0%'));
  assert.ok(mShare.registered_tokens.includes('0.05'));
  assert.equal(mShare.label, 'top_5pct_share');

  // Scalar integer n=150 with unit 篇 from plan.json
  assert.equal(mN.display_value, '150 篇');
  assert.ok(mN.registered_tokens.includes('150'));
  assert.equal(mN.registered_tokens.includes('150%'), false, 'non-percent integer with unit 篇 must not whitelist %');

  // Series entry whitelists its own items (8.4, 150, 1.2, 2850)
  assert.equal(mSeries.kind, 'series');
  assert.match(mSeries.display_value, /top_5pct.*8\.4/);
  assert.ok(mSeries.registered_tokens.includes('2850'));
  assert.ok(mSeries.registered_tokens.includes('1.2'));

  // Strict isolation: uncited metrics (4782 and 0.376 / 37.6%) from the SAME analysis-results.json MUST NOT be whitelisted
  const allTokens = new Set(res.resolved.flatMap((r) => r.registered_tokens));
  assert.equal(allTokens.has('4782'), false, 'uncited_avg_likes (4782) must NOT leak into registered_tokens');
  assert.equal(allTokens.has('0.376'), false, 'uncited_bounce_rate (0.376) must NOT leak into registered_tokens');
  assert.equal(allTokens.has('37.6%'), false, 'uncited_bounce_rate (37.6%) must NOT leak into registered_tokens');
});

test('Slice 2: quanti-metrics blocks unknown/skipped/non-quanti sources, missing result_id, SHA-256 drift, unsafe paths, unverified_summary laundering, duplicate refs, and allows partial sliced coverage + standalone without plan.json', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-s2-'));
  t.after(() => rmDir(tmp));

  const { resolveUpstreamMetricRefs } = await import('./lib/quanti-metrics.mjs');

  const upstream = await scaffoldUpstreamQuantiRun(tmp, { runName: 'quanti-clean', sourceId: 'quanti-clean-src' });
  const summaryUpstream = await scaffoldUpstreamQuantiRun(tmp, {
    runName: 'quanti-summary',
    sourceId: 'quanti-summary-src',
    rawProvenance: 'unverified_summary',
  });
  const noPlanUpstream = await scaffoldUpstreamQuantiRun(tmp, {
    runName: 'quanti-noplan',
    sourceId: 'quanti-noplan-src',
    skipPlan: true,
  });

  const qualiDir = path.join(tmp, 'quali-run');
  fs.mkdirSync(qualiDir, { recursive: true });
  const rawQualiFile = path.join(qualiDir, 'comments.csv');
  fs.writeFileSync(rawQualiFile, 'id,text\n1,普通评论文本\n', 'utf8');

  const qualiSiPath = path.join(qualiDir, 'source-index.json');
  assert.equal((await invokeFactCheck(['ledger', 'init', qualiSiPath, '--source-root', '.'])).status, 0);
  assert.equal((await invokeFactCheck([
    'ledger', 'register', qualiSiPath, '--json-stdin', '--stamp', '--strict-files',
  ], {
    stdin: JSON.stringify({
      source_id: 'raw-comments',
      origin: { path: 'comments.csv' },
      provenance: 'source',
      coverage: { status: 'full', read_scope: null, reason: null, impact_if_incomplete: null },
      audit_layer: { mode: 'source_file' },
      meta: { kind: 'corpus', role: '定性评论原始表' },
    }),
  })).status, 0);
  assert.equal((await invokeFactCheck([
    'ledger', 'import-analysis', qualiSiPath,
    '--from-analysis', upstream.quantiDir,
    '--stamp', '--strict-files',
  ])).status, 0);
  assert.equal((await invokeFactCheck([
    'ledger', 'import-analysis', qualiSiPath,
    '--from-analysis', summaryUpstream.quantiDir,
    '--stamp', '--strict-files',
  ])).status, 0);
  assert.equal((await invokeFactCheck([
    'ledger', 'import-analysis', qualiSiPath,
    '--from-analysis', noPlanUpstream.quantiDir,
    '--stamp', '--strict-files',
  ])).status, 0);

  // 2a. Unknown source_id
  const rUnknownSrc = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'does-not-exist', result_id: 'top_5pct_n' }],
  });
  assert.ok(rUnknownSrc.errors.some((e) => e.code === 'upstream_metric_unknown_source'));
  assert.equal(rUnknownSrc.resolved.length, 0);

  // 2b. Non-quanti raw source_file
  const rRawSrc = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'raw-comments', result_id: 'top_5pct_n' }],
  });
  assert.ok(rRawSrc.errors.some((e) => e.code === 'upstream_metric_not_quanti'));
  assert.equal(rRawSrc.resolved.length, 0);

  // 2c. Missing result_id
  const rMissingId = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-clean-src', result_id: 'nonexistent_metric' }],
  });
  assert.ok(rMissingId.errors.some((e) => e.code === 'upstream_metric_not_found'));
  assert.equal(rMissingId.resolved.length, 0);

  // 2d. Direct unverified_summary imported verified_analysis MUST be blocked and whitelist ZERO tokens
  const rSummary = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-summary-src', result_id: 'top_5pct_n' }],
  });
  assert.ok(rSummary.errors.some((e) => e.code === 'upstream_metric_unverified_summary'));
  assert.equal(rSummary.resolved.length, 0);
  assert.equal(rSummary.registeredTokens.size, 0);

  // 2e. Duplicate (source_id, result_id) with different labels
  const rDup = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [
      { source_id: 'quanti-clean-src', result_id: 'top_5pct_n', label: 'A' },
      { source_id: 'quanti-clean-src', result_id: 'top_5pct_n', label: 'B' },
    ],
  });
  assert.ok(rDup.errors.some((e) => e.code === 'upstream_metric_duplicate_ref'));

  // 2f. Author-written label containing fake numbers MUST NOT leak into registeredTokens
  const rLabelSmuggle = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [
      { source_id: 'quanti-clean-src', result_id: 'top_5pct_n', label: '虚构营收 98765 万元 99.9%' },
    ],
  });
  assert.deepEqual(rLabelSmuggle.errors, []);
  assert.equal(rLabelSmuggle.registeredTokens.has('98765'), false);
  assert.equal(rLabelSmuggle.registeredTokens.has('99.9%'), false);
  assert.equal(rLabelSmuggle.registeredTokens.has('150'), true);

  // 2g. Standalone analysis-results.json without plan.json still works cleanly:
  //     explicitly typed computation_trace metrics emit % cleanly, while unitless scalars do NOT invent %
  const rNoPlan = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [
      { source_id: 'quanti-noplan-src', result_id: 'top_5pct_median_eng_rate' },
      { source_id: 'quanti-noplan-src', result_id: 'top_5pct_share' },
      { source_id: 'quanti-noplan-src', result_id: 'top_5pct_n' },
    ],
  });
  assert.deepEqual(rNoPlan.errors, []);
  assert.ok(rNoPlan.registeredTokens.has('8.4%'));
  assert.ok(rNoPlan.registeredTokens.has('0.084'));
  assert.ok(rNoPlan.registeredTokens.has('0.05'));
  assert.equal(rNoPlan.registeredTokens.has('5%'), false, 'unitless scalar 0.05 without plan.json/unit must NOT invent 5%');
  assert.equal(rNoPlan.registeredTokens.has('0.05%'), false, 'unitless scalar 0.05 must NOT invent 0.05%');
  assert.ok(rNoPlan.registeredTokens.has('150'));
  assert.equal(rNoPlan.registeredTokens.has('150%'), false, 'unitless count 150 must NOT invent 150%');

  // 2h. Partial coverage on imported quantitative verified_analysis (from Ticket #01 --where slicing) MUST succeed
  const partialSiPath = path.join(qualiDir, 'source-index-partial.json');
  const partialDoc = JSON.parse(fs.readFileSync(qualiSiPath, 'utf8'));
  const cleanEntry = partialDoc.sources.find((s) => s.source_id === 'quanti-clean-src');
  cleanEntry.coverage = { status: 'partial', read_scope: 'tier in [top_5pct] (150/3000)' };
  fs.writeFileSync(partialSiPath, JSON.stringify(partialDoc, null, 2));
  const rPartial = resolveUpstreamMetricRefs(partialSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-clean-src', result_id: 'top_5pct_n' }],
  });
  assert.deepEqual(rPartial.errors, [], `partial coverage quanti source must pass: ${JSON.stringify(rPartial.errors)}`);
  assert.equal(rPartial.resolved.length, 1);

  // 2i. Laundered provenance: source-index forged provenance="verified_derived" while upstream_provenance has unverified_summary -> BLOCKED
  const launderedSiPath = path.join(qualiDir, 'source-index-laundered.json');
  const launderedDoc = JSON.parse(fs.readFileSync(qualiSiPath, 'utf8'));
  const sumEntry = launderedDoc.sources.find((s) => s.source_id === 'quanti-summary-src');
  sumEntry.provenance = 'verified_derived'; // attempt to launder!
  fs.writeFileSync(launderedSiPath, JSON.stringify(launderedDoc, null, 2));
  const rLaunder1 = resolveUpstreamMetricRefs(launderedSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-summary-src', result_id: 'top_5pct_n' }],
  });
  assert.ok(rLaunder1.errors.some((e) => e.code === 'upstream_metric_unverified_summary'));

  // Even if BOTH provenance AND upstream_provenance are forged, upstream_source_index inspection MUST catch it!
  sumEntry.audit_layer.upstream_provenance = ['source'];
  fs.writeFileSync(launderedSiPath, JSON.stringify(launderedDoc, null, 2));
  const rLaunder2 = resolveUpstreamMetricRefs(launderedSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-summary-src', result_id: 'top_5pct_n' }],
  });
  assert.ok(rLaunder2.errors.some((e) => e.code === 'upstream_metric_unverified_summary'));

  // 2j. Unpinned (missing sha256) analysis_results MUST fail upstream_metric_hash_mismatch
  const unpinnedSiPath = path.join(qualiDir, 'source-index-unpinned.json');
  const unpinnedDoc = JSON.parse(fs.readFileSync(qualiSiPath, 'utf8'));
  const unpinEntry = unpinnedDoc.sources.find((s) => s.source_id === 'quanti-clean-src');
  for (const a of unpinEntry.audit_layer.artifacts) a.sha256 = null;
  unpinEntry.audit_layer.path = null;
  unpinEntry.audit_layer.sha256 = null;
  fs.writeFileSync(unpinnedSiPath, JSON.stringify(unpinnedDoc, null, 2));
  const rUnpinned = resolveUpstreamMetricRefs(unpinnedSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-clean-src', result_id: 'top_5pct_n' }],
  });
  assert.ok(rUnpinned.errors.some((e) => e.code === 'upstream_metric_hash_mismatch'));

  // 2k. Unsafe absolute path in audit_layer.artifacts MUST fail upstream_metric_integrity_error
  const absPathSi = path.join(qualiDir, 'source-index-abspath.json');
  const absDoc = JSON.parse(fs.readFileSync(qualiSiPath, 'utf8'));
  const absEntry = absDoc.sources.find((s) => s.source_id === 'quanti-clean-src');
  absEntry.audit_layer.artifacts[0].path = upstream.resultsPath;
  fs.writeFileSync(absPathSi, JSON.stringify(absDoc, null, 2));
  const rAbsPath = resolveUpstreamMetricRefs(absPathSi, {
    upstream_metric_refs: [{ source_id: 'quanti-clean-src', result_id: 'top_5pct_n' }],
  });
  assert.ok(rAbsPath.errors.some((e) => e.code === 'upstream_metric_integrity_error'));

  // 2l. Disk SHA-256 drift on upstream analysis-results.json MUST fail upstream_metric_hash_mismatch
  const origResultsBytes = fs.readFileSync(upstream.resultsPath);
  try {
    const mutated = JSON.parse(origResultsBytes.toString('utf8'));
    mutated.results.top_5pct_n.value = 999;
    fs.writeFileSync(upstream.resultsPath, `${JSON.stringify(mutated, null, 2)}\n`, 'utf8');
    const rDrift = resolveUpstreamMetricRefs(qualiSiPath, {
      upstream_metric_refs: [{ source_id: 'quanti-clean-src', result_id: 'top_5pct_n' }],
    });
    assert.ok(rDrift.errors.some((e) => e.code === 'upstream_metric_hash_mismatch'));
    assert.equal(rDrift.resolved.length, 0);
    assert.equal(rDrift.registeredTokens.size, 0);
  } finally {
    fs.writeFileSync(upstream.resultsPath, origResultsBytes);
  }

  // 2m. Manifest path traversal escape in verified-analysis.json MUST fail upstream_metric_integrity_error
  const outsideResults = path.join(tmp, 'outside-results.json');
  fs.writeFileSync(outsideResults, origResultsBytes);
  const escDir = path.join(tmp, 'quanti-esc');
  fs.mkdirSync(escDir, { recursive: true });
  const escManifest = path.join(escDir, 'verified-analysis.json');
  const escManifestContent = JSON.stringify({
    contract_version: 'verified-analysis/1.0.0',
    source_id: 'quanti-esc-src',
    report_path: 'analysis-report.md',
    kind: 'document',
    role: 'esc',
    method: 'planners-quanti-box/v4',
    source_index: 'source-index.json',
    derived_from_sources: ['raw'],
    artifacts: [
      { role: 'analysis_results', path: '../outside-results.json', sha256: sha256File(outsideResults) },
    ],
  });
  fs.writeFileSync(escManifest, escManifestContent, 'utf8');
  const escSiPath = path.join(qualiDir, 'source-index-esc.json');
  fs.writeFileSync(escSiPath, JSON.stringify({
    contract_version: 'source-index/4.0.0',
    source_root: '.',
    index_sha256: null,
    sources: [{
      source_id: 'quanti-esc-src',
      origin: { path: 'comments.csv', sha256: sha256File(rawQualiFile), bytes: fs.statSync(rawQualiFile).size },
      provenance: 'verified_derived',
      coverage: { status: 'full' },
      audit_layer: {
        mode: 'verified_analysis',
        path: '../quanti-esc/verified-analysis.json',
        sha256: sha256File(escManifest),
        artifacts: [
          { role: 'analysis_results', path: '../outside-results.json', sha256: sha256File(outsideResults) },
        ],
        derived_from_sources: ['raw'],
        upstream_provenance: ['source'],
      },
      meta: { kind: 'document', role: 'esc' },
    }],
    blind_spots: [],
  }, null, 2));
  const rEsc = resolveUpstreamMetricRefs(escSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-esc-src', result_id: 'top_5pct_n' }],
  });
  assert.ok(rEsc.errors.some((e) => e.code === 'upstream_metric_integrity_error'));
});

async function scaffoldQualiRunWithUpstreamQuanti(baseDir, {
  rawProvenance = 'source',
  upstreamResults = null,
  upstreamMetricRefs = undefined,
  executiveSummary = null,
  skipMetricsLedger = false,
  importUpstream = true,
} = {}) {
  const upstream = await scaffoldUpstreamQuantiRun(baseDir, {
    runName: 'quanti-run',
    sourceId: 'quanti-xhs-notes-study',
    rawProvenance,
    results: upstreamResults,
  });

  const rawDir = path.join(baseDir, 'raw');
  const runDir = path.join(baseDir, 'quali-run');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.mkdirSync(runDir, { recursive: true });

  const csvPath = path.join(rawDir, 'slice_notes.csv');
  fs.writeFileSync(csvPath, [
    'id,author,role,thread,segment,time,body',
    'n1,作者甲,consumer_spontaneous,th-1,top_5pct,2026-03-01,实测通勤对比图把步骤和避坑清单都写在一张图里，收藏之后照着买基本不踩雷',
    'n2,作者乙,consumer_spontaneous,th-2,top_5pct,2026-03-02,干货清单型结构让人忍不住先收藏，尤其是把具体参数对比列清楚之后转发率很高',
    'n3,作者丙,consumer_spontaneous,th-3,top_5pct,2026-03-03,纯氛围感大片虽然好看，但缺少实操信息，看完顺手点赞却很少真正收藏复看',
    'n4,作者丁,consumer_spontaneous,th-4,top_5pct,2026-03-04,也有少数情绪共鸣类长文收藏很高，未必每条高藏爆文都靠参数清单驱动',
  ].join('\n') + '\n', 'utf8');

  const cfgPath = path.join(baseDir, 'corpus-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [{
      dataset_id: 'xhs-top5-slice',
      path: 'raw/slice_notes.csv',
      format: 'csv',
      provenance: 'source',
      role: '高藏爆文分群切片定性文本',
      text_fields: ['body'],
      locator_fields: ['id'],
      actor_field: 'author',
      identity_status: 'inferred',
      evidence_role_field: 'role',
      thread_field: 'thread',
      group_field: 'segment',
      timestamp_field: 'time',
    }],
  }, null, 2));

  const ing = await runQuali(['ingest', cfgPath, runDir], { cwd: baseDir });
  assert.equal(ing.status, 0, `quali ingest failed: ${ing.stderr}\n${ing.stdout}`);

  const qualiSiPath = path.join(runDir, 'source-index.json');
  if (importUpstream) {
    const imp = await invokeFactCheck([
      'ledger', 'import-analysis', qualiSiPath,
      '--from-analysis', upstream.quantiDir,
      '--stamp', '--strict-files',
    ]);
    assert.equal(imp.status, 0, `import-analysis failed: ${imp.stderr}\n${imp.stdout}`);
  }

  const evidenceDoc = {
    schema_version: '2.0',
    entries: [
      {
        evidence_id: 'ev-01',
        record_id: 'xhs-top5-slice__n1',
        source_id: 'xhs-top5-slice',
        dataset_id: 'xhs-top5-slice',
        locator: 'n1',
        actor_identity: '作者甲',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E01',
        text: '实测通勤对比图把步骤和避坑清单都写在一张图里，收藏之后照着买基本不踩雷',
        context: 'top_5pct',
      },
      {
        evidence_id: 'ev-02',
        record_id: 'xhs-top5-slice__n2',
        source_id: 'xhs-top5-slice',
        dataset_id: 'xhs-top5-slice',
        locator: 'n2',
        actor_identity: '作者乙',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E02',
        text: '干货清单型结构让人忍不住先收藏，尤其是把具体参数对比列清楚之后转发率很高',
        context: 'top_5pct',
      },
      {
        evidence_id: 'ev-03',
        record_id: 'xhs-top5-slice__n3',
        source_id: 'xhs-top5-slice',
        dataset_id: 'xhs-top5-slice',
        locator: 'n3',
        actor_identity: '作者丙',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        handle: 'E03',
        text: '纯氛围感大片虽然好看，但缺少实操信息，看完顺手点赞却很少真正收藏复看',
        context: 'top_5pct',
      },
      {
        evidence_id: 'ev-04',
        record_id: 'xhs-top5-slice__n4',
        source_id: 'xhs-top5-slice',
        dataset_id: 'xhs-top5-slice',
        locator: 'n4',
        actor_identity: '作者丁',
        identity_status: 'inferred',
        evidence_role: 'counter_signal',
        handle: 'E04',
        text: '也有少数情绪共鸣类长文收藏很高，未必每条高藏爆文都靠参数清单驱动',
        context: 'top_5pct',
      },
    ],
  };

  const claimsDoc = {
    schema_version: '2.0',
    claims: [
      {
        claim_id: 'C01',
        title: '可执行避坑清单结构显著伴随高藏行为',
        claim: '高藏爆文群在文本结构上集中表现为步骤化实测对比与避坑清单，为用户提供可复看决策工具。',
        reasoning: '两位独立创作者原音均指向信息密度与清单可复用性，同时存在情绪共鸣长文作为边界反例。',
        support_ids: ['ev-01', 'ev-02'],
        counter_ids: ['ev-04'],
        confidence: '中',
        confidence_reason: '两条独立发言者原音复现并保留情绪共鸣长文反证边界。',
        boundary: '仅解释高藏爆文切片内的结构共性，不可外推至全量普通笔记。',
        status: 'approved',
      },
    ],
  };

  const metricsDoc = {
    schema_version: '2.0',
    metrics: [
      {
        metric_id: 'theme-checklist',
        kind: 'ratio',
        label: '清单实测结构占比',
        numerator: 2,
        denominator: 4,
        percentage: 50,
        filter: '已编码高藏切片样本（n=4）',
        generation: 'quali corpus aggregate',
        report_tokens: ['2/4', '50%'],
      },
    ],
  };

  const defaultRefs = [
    {
      source_id: upstream.sourceId,
      result_id: 'top_5pct_median_eng_rate',
      label: '高藏爆文群互动率中位数',
    },
    {
      source_id: upstream.sourceId,
      result_id: 'top_5pct_share',
      label: '高藏爆文群占全量比例',
    },
    {
      source_id: upstream.sourceId,
      result_id: 'top_5pct_n',
      label: '高藏爆文群定量样本量',
    },
  ];

  const reportSpec = {
    schema_version: '2.0',
    method: 'inductive-thematic',
    meta: {
      title: '高藏爆文群定性解码诊断',
      subtitle: '承接上游定量分群基准的解释顺序型定性研究',
      method_name: '通用归纳主题分析',
      report_type: '定性解释诊断报告',
      data_scope: '高藏爆文分群切片（n=4）',
      date_range: '2026-03-01 至 2026-03-04',
      sample_size: '4 条逻辑记录',
      analysis_date: '2026-12-11',
    },
    executive: {
      headline: '高藏爆文群互动率中位数达 8.4%（占全量 5.0%，n=150），其共性结构指向可执行清单价值。',
      summary: executiveSummary
        ?? '上游定量基准显示高藏爆文群互动率中位数为 8.4%（95% CI 7.1%–9.7%），占全量 5.0%，共 150 篇。定性切片中清单实测结构占 2/4（50%）。',
      key_conclusions: [
        '高藏爆文群在定量端互动率中位数达 8.4%（n=150），定性端呈现清晰的清单复用结构（2/4，50%）。',
        '纯氛围内容虽有浏览与点赞，但缺少可复查实操步骤导致收藏沉淀弱。',
        '情绪共鸣长文构成明确反证边界，说明高藏机制并非单一模板。',
      ],
      recommendations: [
        '围绕高意图决策场景沉淀一图避坑清单模板并做小步对照验证。',
      ],
      overall_confidence: '中',
      overall_confidence_note: '结合定量分群锚点与定性双独立原音',
      decision_boundary: '仅解释高藏爆文切片，不可替代全量因果归因。',
      confirmation_scope: '已在方案确认（Plan Sign-off）阶段确认以通用归纳主题解码上游定量高藏分群。',
    },
    data_sources: [
      {
        source_id: 'xhs-top5-slice',
        label: '高藏爆文切片定性原声',
        provenance: 'source',
        coverage: 'full',
        record_count: 4,
        evidence_role: 'consumer_spontaneous',
        notes: '承接定量高藏分群的定性文本样本',
      },
    ],
    sample_ledger: ['纳入 4 条完整逻辑记录用于深度归纳编码。'],
    field_and_role_ledger: ['证据角色均为消费者/创作者自发表达与反证边界，身份置信 inferred。'],
    method_visual: {
      headline: '高藏爆文群结构共性与边界',
      diagnostic_level: 'full_thematic',
      codebook_summary: '围绕清单结构、氛围短板与情绪长文边界三类编码归纳。',
      themes: [
        {
          theme_id: 'T1',
          name: '可执行避坑清单',
          definition: '以步骤拆解、参数对比和避坑清单提供可复看决策辅助',
          ...(skipMetricsLedger ? {} : { count: 2, denominator: 4, percentage: 50, metric_id: 'theme-checklist' }),
          tension: '高信息密度清单 vs 纯氛围观感',
          counter_note: '情绪共鸣长文同样可获得高收藏',
          evidence_ids: ['ev-01', 'ev-02'],
          claim_ids: ['C01'],
        },
      ],
      ...(skipMetricsLedger ? {} : { frequency_metric_ids: ['theme-checklist'] }),
    },
    claim_refs: ['C01'],
    ...(skipMetricsLedger ? {} : { metric_refs: ['theme-checklist'] }),
    ...(upstreamMetricRefs !== undefined
      ? (upstreamMetricRefs !== null ? { upstream_metric_refs: upstreamMetricRefs } : {})
      : { upstream_metric_refs: defaultRefs }),
    appendix: {
      sampling: ['承接上游定量高藏分群，细读 4 条典型原声。'],
      parameters: ['通用归纳主题编码 + 上游定量基准显式引证。'],
      limitations: ['小样本仅作解释性机理提炼。'],
      next_steps: ['扩大跨品类爆文对照样本并检验清单结构复现率。'],
    },
  };

  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(evidenceDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(claimsDoc, null, 2));
  if (!skipMetricsLedger) {
    fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(metricsDoc, null, 2));
  }
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(reportSpec, null, 2));

  return { runDir, upstream, reportSpec, evidenceDoc, claimsDoc, metricsDoc, qualiSiPath };
}

test('Slice 3: report-spec schema + quali.mjs check enforce upstream_metric_refs contract, whitelist ONLY cited values, block uncited same-file values, label smuggling, hash drift, unknown source/result_id, and unverified_summary', async (t) => {
  // 3a. Schema contract: additionalProperties=false, required source_id/result_id, optional label
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-s3-'));
  t.after(() => rmDir(baseDir));
  const clean = await scaffoldQualiRunWithUpstreamQuanti(baseDir);

  assert.deepEqual(
    validateWithContract(clean.reportSpec, 'report-spec.schema.json', 'report-spec'),
    [],
    'valid report-spec with upstream_metric_refs must pass report-spec.schema.json',
  );

  // Unknown extra field inside upstream_metric_refs item MUST fail additionalProperties: false
  const badExtraSpec = structuredClone(clean.reportSpec);
  badExtraSpec.upstream_metric_refs[0].sneaky = 'nope';
  const extraErrs = validateWithContract(badExtraSpec, 'report-spec.schema.json', 'report-spec');
  assert.ok(extraErrs.some((e) => e.includes('sneaky') && e.includes('not allowed')), `expected additionalProperties error, got ${JSON.stringify(extraErrs)}`);

  // Missing result_id MUST fail schema
  const missingResultSpec = structuredClone(clean.reportSpec);
  delete missingResultSpec.upstream_metric_refs[0].result_id;
  const missErrs = validateWithContract(missingResultSpec, 'report-spec.schema.json', 'report-spec');
  assert.ok(missErrs.some((e) => e.includes('result_id')));

  // collectBoundMetricIds MUST NOT confuse upstream_metric_refs with local metrics-ledger.json metric_ids
  const bound = collectBoundMetricIds(clean.reportSpec);
  assert.deepEqual([...bound], ['theme-checklist']);

  // 3b. Positive end-to-end render + check (including verified_analysis handoff & idempotent re-check)
  const r1 = await runQuali(['render', clean.runDir]);
  assert.equal(r1.status, 0, `render with valid upstream_metric_refs failed:\n${r1.stderr}\n${r1.stdout}`);
  const c1 = await runQuali(['check', clean.runDir]);
  assert.equal(c1.status, 0, `check with valid upstream_metric_refs failed:\n${c1.stdout}\n${c1.stderr}`);
  const c1Json = JSON.parse(c1.stdout);
  assert.equal(c1Json.valid, true);
  assert.equal(c1Json.handoff?.registered, true, 'verified_analysis handoff should succeed with imported quanti source');

  // Idempotent second check must also pass cleanly
  const c1Again = await runQuali(['check', clean.runDir]);
  assert.equal(c1Again.status, 0, `idempotent re-check failed:\n${c1Again.stdout}\n${c1Again.stderr}`);

  // 3c. Positive check WITHOUT metrics-ledger.json (only upstream_metric_refs) -> must NOT falsely require metrics-ledger.json
  const noLedgerDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-s3-noleger-'));
  t.after(() => rmDir(noLedgerDir));
  const noLedger = await scaffoldQualiRunWithUpstreamQuanti(noLedgerDir, {
    skipMetricsLedger: true,
    executiveSummary: '上游定量基准显示高藏爆文群互动率中位数为 8.4%，占全量 5.0%，样本量 150 篇。',
  });
  // Adjust key_conclusions to avoid local 2/4 50% when metrics-ledger is omitted
  noLedger.reportSpec.executive.key_conclusions = [
    '高藏爆文群在定量端互动率中位数达 8.4%（n=150），占全量 5.0%。',
    '定性原音显示可执行避坑清单结构反复出现。',
  ];
  fs.writeFileSync(path.join(noLedger.runDir, 'report-spec.json'), JSON.stringify(noLedger.reportSpec, null, 2));
  assert.equal((await runQuali(['render', noLedger.runDir])).status, 0);
  const cNoLedger = await runQuali(['check', noLedger.runDir, '--no-register-handoff']);
  assert.equal(cNoLedger.status, 0, `check without metrics-ledger.json but with upstream_metric_refs must pass:\n${cNoLedger.stdout}\n${cNoLedger.stderr}`);

  // 3d. CRITICAL ISOLATION: uncited number (4782 & 37.6%) from the SAME upstream analysis-results.json MUST STILL FAIL unregistered_report_number!
  const uncitedSpec = structuredClone(clean.reportSpec);
  uncitedSpec.executive.summary = `${clean.reportSpec.executive.summary} 同时该分层平均点赞 4782 次、跳出率 37.6%。`;
  fs.writeFileSync(path.join(clean.runDir, 'report-spec.json'), JSON.stringify(uncitedSpec, null, 2));
  assert.equal((await runQuali(['render', clean.runDir])).status, 0);
  const cUncited = await runQuali(['check', clean.runDir, '--no-register-handoff']);
  assert.equal(cUncited.status, 1, 'uncited numbers from the SAME upstream analysis-results.json MUST fail check');
  const cUncitedJson = JSON.parse(cUncited.stdout);
  const unregErrs = cUncitedJson.errors.filter((e) => e.code === 'unregistered_report_number');
  assert.ok(unregErrs.length > 0, `expected unregistered_report_number, got ${JSON.stringify(cUncitedJson.errors)}`);
  assert.ok(unregErrs.some((e) => e.message.includes('4782') && e.message.includes('37.6%')), `must flag 4782 and 37.6%, got ${JSON.stringify(unregErrs)}`);

  // 3e. Author-smuggled number inside upstream_metric_refs[].label MUST STILL FAIL unregistered_report_number!
  const smuggleSpec = structuredClone(clean.reportSpec);
  smuggleSpec.upstream_metric_refs[2].label = '高藏爆文参考营收 98765 万元';
  smuggleSpec.executive.summary = `${clean.reportSpec.executive.summary} 带来 98765 万元额外曝光。`;
  fs.writeFileSync(path.join(clean.runDir, 'report-spec.json'), JSON.stringify(smuggleSpec, null, 2));
  assert.equal((await runQuali(['render', clean.runDir])).status, 0);
  const cSmuggle = await runQuali(['check', clean.runDir, '--no-register-handoff']);
  assert.equal(cSmuggle.status, 1, 'author-smuggled number in upstream_metric_refs[].label MUST fail check');
  assert.ok(
    JSON.parse(cSmuggle.stdout).errors.some((e) => e.code === 'unregistered_report_number' && e.message.includes('98765')),
    `expected unregistered_report_number for 98765, got ${cSmuggle.stdout}`,
  );

  // Restore clean spec and render cleanly before testing post-render tampering
  fs.writeFileSync(path.join(clean.runDir, 'report-spec.json'), JSON.stringify(clean.reportSpec, null, 2));
  assert.equal((await runQuali(['render', clean.runDir])).status, 0);

  // 3f. Disk SHA-256 drift on upstream analysis-results.json AFTER clean render -> check MUST fail upstream_metric_hash_mismatch!
  const origUpstreamResults = fs.readFileSync(clean.upstream.resultsPath);
  try {
    const tampered = JSON.parse(origUpstreamResults.toString('utf8'));
    tampered.results.top_5pct_n.value = 151;
    fs.writeFileSync(clean.upstream.resultsPath, `${JSON.stringify(tampered, null, 2)}\n`, 'utf8');
    const cDrift = await runQuali(['check', clean.runDir, '--no-register-handoff']);
    assert.equal(cDrift.status, 1, 'SHA-256 drift on upstream analysis-results.json MUST fail check');
    assert.ok(
      JSON.parse(cDrift.stdout).errors.some((e) => e.code === 'upstream_metric_hash_mismatch'),
      `expected upstream_metric_hash_mismatch, got ${cDrift.stdout}`,
    );
  } finally {
    fs.writeFileSync(clean.upstream.resultsPath, origUpstreamResults);
  }

  // 3g. Missing result_id -> render fails AND check fails upstream_metric_not_found
  const badResIdSpec = structuredClone(clean.reportSpec);
  badResIdSpec.upstream_metric_refs = [{ source_id: clean.upstream.sourceId, result_id: 'does_not_exist' }];
  fs.writeFileSync(path.join(clean.runDir, 'report-spec.json'), JSON.stringify(badResIdSpec, null, 2));
  assert.equal((await runQuali(['render', clean.runDir])).status, 1, 'render must reject nonexistent result_id');
  const cBadResId = await runQuali(['check', clean.runDir, '--no-register-handoff']);
  assert.equal(cBadResId.status, 1);
  assert.ok(JSON.parse(cBadResId.stdout).errors.some((e) => e.code === 'upstream_metric_not_found'));

  // 3h. Unknown source_id & non-quanti source_id -> render fails AND check fails exact error code
  const badSrcSpec = structuredClone(clean.reportSpec);
  badSrcSpec.upstream_metric_refs = [{ source_id: 'ghost-source', result_id: 'top_5pct_n' }];
  fs.writeFileSync(path.join(clean.runDir, 'report-spec.json'), JSON.stringify(badSrcSpec, null, 2));
  assert.equal((await runQuali(['render', clean.runDir])).status, 1);
  const cBadSrc = await runQuali(['check', clean.runDir, '--no-register-handoff']);
  assert.equal(cBadSrc.status, 1);
  assert.ok(JSON.parse(cBadSrc.stdout).errors.some((e) => e.code === 'upstream_metric_unknown_source'));

  const nonQuantiSpec = structuredClone(clean.reportSpec);
  nonQuantiSpec.upstream_metric_refs = [{ source_id: 'xhs-top5-slice', result_id: 'top_5pct_n' }];
  fs.writeFileSync(path.join(clean.runDir, 'report-spec.json'), JSON.stringify(nonQuantiSpec, null, 2));
  assert.equal((await runQuali(['render', clean.runDir])).status, 1);
  const cNonQuanti = await runQuali(['check', clean.runDir, '--no-register-handoff']);
  assert.equal(cNonQuanti.status, 1);
  assert.ok(JSON.parse(cNonQuanti.stdout).errors.some((e) => e.code === 'upstream_metric_not_quanti'));

  // 3i. unverified_summary upstream quantitative analysis MUST fail render AND check with upstream_metric_unverified_summary
  const sumDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-s3-sum-'));
  t.after(() => rmDir(sumDir));
  const sumRun = await scaffoldQualiRunWithUpstreamQuanti(sumDir, { rawProvenance: 'unverified_summary' });
  const rSum = await runQuali(['render', sumRun.runDir]);
  assert.equal(rSum.status, 1, 'render must refuse unverified_summary upstream_metric_refs');
  const cSum = await runQuali(['check', sumRun.runDir, '--no-register-handoff']);
  assert.equal(cSum.status, 1);
  assert.ok(
    JSON.parse(cSum.stdout).errors.some((e) => e.code === 'upstream_metric_unverified_summary'),
    `expected upstream_metric_unverified_summary, got ${cSum.stdout}`,
  );
});

test('Slice 4: render emits 上游定量基准指标溯源 appendix table (HTML folded <details>, MD 100% expanded), preserves SHA-256 parity, omits when absent, and passes Chromium visual-smoke', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-s4-'));
  t.after(() => rmDir(tmp));

  // 4a. Report WITH upstream_metric_refs (scalar + CI + unit + series + angle-bracket escaping in label)
  const withRefsDir = path.join(tmp, 'with-refs');
  fs.mkdirSync(withRefsDir, { recursive: true });
  const withRefs = await scaffoldQualiRunWithUpstreamQuanti(withRefsDir, {
    upstreamMetricRefs: [
      {
        source_id: 'quanti-xhs-notes-study',
        result_id: 'top_5pct_median_eng_rate',
        label: 'Top 5% <高藏爆文 & 基准> 互动率中位数',
      },
      {
        source_id: 'quanti-xhs-notes-study',
        result_id: 'top_5pct_share',
        label: '高藏爆文群占比',
      },
      {
        source_id: 'quanti-xhs-notes-study',
        result_id: 'top_5pct_n',
        label: '高藏爆文群样本量',
      },
      {
        source_id: 'quanti-xhs-notes-study',
        result_id: 'tier_breakdown',
        label: '分层互动率对照序列',
      },
    ],
  });

  const renderRes = await runQuali(['render', withRefs.runDir]);
  assert.equal(renderRes.status, 0, `render failed:\n${renderRes.stderr}\n${renderRes.stdout}`);
  const renderJson = JSON.parse(renderRes.stdout);
  assert.equal(renderJson.upstream_metrics_rendered, 4);

  const md = fs.readFileSync(path.join(withRefs.runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(withRefs.runDir, 'report.html'), 'utf8');

  // Markdown: 100% expanded inside appendix, zero <details>, contains all cited refs & zero uncited refs
  assert.doesNotMatch(md, /<details/i, 'report.md must stay 100% expanded with zero <details>');
  const appendixIdx = md.indexOf('## 附录：');
  assert.ok(appendixIdx >= 0, 'report.md must have appendix');
  const mdAppendix = md.slice(appendixIdx);
  assert.match(mdAppendix, /### 上游定量基准指标溯源/, 'report.md appendix must include 上游定量基准指标溯源');
  for (const expected of [
    'quanti-xhs-notes-study',
    'top_5pct_median_eng_rate',
    'top_5pct_share',
    'top_5pct_n',
    'tier_breakdown',
    '8.4%',
    '5.0%',
    '150 篇',
    'bootstrap_median',
    '95% CI [7.1%, 9.7%]',
    '核验分析产物',
  ]) {
    assert.ok(mdAppendix.includes(expected), `report.md appendix missing "${expected}"`);
  }
  assert.equal(md.includes('uncited_avg_likes'), false, 'uncited result_id must NOT appear in report.md');
  assert.equal(md.includes('4782'), false, 'uncited metric value 4782 must NOT appear in report.md');

  // HTML: folded inside <details class="fold fold--panel" data-fold="upstream-metrics"> inside <section id="sources">
  assert.doesNotMatch(html, /<details\b[^>]*\bopen\b/i, 'all <details> blocks must start collapsed');
  const sourcesSecMatch = html.match(/<section\b[^>]*\bid="sources"[^>]*>[\s\S]*?<\/section>/);
  assert.ok(sourcesSecMatch, 'report.html must contain #sources appendix section');
  const upstreamFoldMatch = sourcesSecMatch[0].match(
    /<details\b[^>]*data-fold="upstream-metrics"[^>]*>[\s\S]*?<\/details>/,
  );
  assert.ok(upstreamFoldMatch, 'HTML #sources must contain collapsed <details data-fold="upstream-metrics">');
  const upstreamFoldHtml = upstreamFoldMatch[0];
  assert.match(upstreamFoldHtml, /<summary>[^<]*上游定量基准指标溯源/, 'summary must label 上游定量基准指标溯源');
  assert.match(upstreamFoldHtml, /<div class="table-wrap">\s*<table>/, 'table must be wrapped in .table-wrap');
  assert.ok(upstreamFoldHtml.includes('&lt;高藏爆文 &amp; 基准&gt;'), 'HTML table must escape angle brackets & ampersand');
  for (const expected of [
    'quanti-xhs-notes-study',
    'top_5pct_median_eng_rate',
    'tier_breakdown',
    '8.4%',
    '5.0%',
    '150 篇',
    'bootstrap_median',
    '核验分析产物',
  ]) {
    assert.ok(upstreamFoldHtml.includes(expected), `HTML upstream-metrics fold missing "${expected}"`);
  }
  assert.equal(html.includes('uncited_avg_likes'), false, 'uncited result_id must NOT appear in report.html');

  // Byte-exact MD/HTML single-source parity check via quali.mjs check
  const checkRes = await runQuali(['check', withRefs.runDir, '--no-register-handoff']);
  assert.equal(checkRes.status, 0, `check failed:\n${checkRes.stdout}\n${checkRes.stderr}`);
  const checkJson = JSON.parse(checkRes.stdout);
  assert.equal(checkJson.parity.md_sha256, checkJson.parity.expected_md_sha256);
  assert.equal(checkJson.parity.html_sha256, checkJson.parity.expected_html_sha256);

  // Tampering HTML upstream table must trip report_out_of_sync_with_spec
  const tamperedHtml = html.replace('150 篇', '159 篇');
  fs.writeFileSync(path.join(withRefs.runDir, 'report.html'), tamperedHtml, 'utf8');
  const tamperCheck = await runQuali(['check', withRefs.runDir, '--no-register-handoff']);
  assert.equal(tamperCheck.status, 1);
  assert.ok(JSON.parse(tamperCheck.stdout).errors.some((e) => e.code === 'report_out_of_sync_with_spec'));
  fs.writeFileSync(path.join(withRefs.runDir, 'report.html'), html, 'utf8');

  // 4b. Real headless Chromium visual-smoke pass on report with upstream_metric_refs
  const smokeOutDir = path.join(withRefs.runDir, 'smoke');
  const smokeRes = await runQuali([
    'visual-smoke',
    path.join(withRefs.runDir, 'report.html'),
    '--out', smokeOutDir,
    '--no-pdf',
  ]);
  assert.equal(smokeRes.status, 0, `visual-smoke failed:\n${smokeRes.stderr}\n${smokeRes.stdout}`);
  const smokeJson = JSON.parse(smokeRes.stdout);
  assert.equal(smokeJson.ok, true, `visual-smoke reported failure: ${smokeRes.stdout}`);
  const reviewJson = JSON.parse(fs.readFileSync(smokeJson.review_json, 'utf8'));
  assert.deepEqual(reviewJson.failures, []);
  assert.equal(reviewJson.audit.details_collapsed_default, true);
  assert.equal(reviewJson.audit.details_expandable, true);
  assert.equal(reviewJson.audit.horizontal_overflow, false);
  assert.deepEqual(reviewJson.audit.overflowing_elements, []);
  assert.deepEqual(reviewJson.audit.border_left_violations, []);
  assert.deepEqual(reviewJson.audit.watermark_overlaps_desktop, []);

  // 4c. Report WITHOUT upstream_metric_refs must NOT render 上游定量基准指标溯源 section
  const noRefsDir = path.join(tmp, 'no-refs');
  fs.mkdirSync(noRefsDir, { recursive: true });
  const noRefs = await scaffoldQualiRunWithUpstreamQuanti(noRefsDir, {
    upstreamMetricRefs: null,
    importUpstream: false,
    executiveSummary: '定性切片中清单实测结构占 2/4（50%），未引用上游定量基准。',
  });
  noRefs.reportSpec.executive.headline = '高藏爆文群定性结构指向可执行避坑清单。';
  noRefs.reportSpec.executive.key_conclusions = [
    '定性切片中清单复用结构占 2/4（50%）。',
    '情绪共鸣长文构成明确反证边界。',
  ];
  fs.writeFileSync(path.join(noRefs.runDir, 'report-spec.json'), JSON.stringify(noRefs.reportSpec, null, 2));
  assert.equal((await runQuali(['render', noRefs.runDir])).status, 0);
  const mdNoRefs = fs.readFileSync(path.join(noRefs.runDir, 'report.md'), 'utf8');
  const htmlNoRefs = fs.readFileSync(path.join(noRefs.runDir, 'report.html'), 'utf8');
  assert.equal(mdNoRefs.includes('上游定量基准指标溯源'), false);
  assert.equal(htmlNoRefs.includes('data-fold="upstream-metrics"'), false);
  assert.equal(htmlNoRefs.includes('上游定量基准指标溯源'), false);
  assert.equal((await runQuali(['check', noRefs.runDir, '--no-register-handoff'])).status, 0);
});

test('Slice 5a: edge guards — Quali verified_analysis without analysis_results, unread/excluded source, strict 4.0.0 provenance gate (retiring 2.1.0/3.0.0), and negative delta metric', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-s5a-'));
  t.after(() => rmDir(tmp));
  const { resolveUpstreamMetricRefs } = await import('./lib/quanti-metrics.mjs');

  // 1. Imported Quali verified_analysis (has evidence_index, NO analysis_results) -> upstream_metric_not_quanti
  const qualiUpstreamDir = path.join(tmp, 'quali-up');
  fs.mkdirSync(qualiUpstreamDir, { recursive: true });
  const evFile = path.join(qualiUpstreamDir, 'evidence-index.json');
  const repFile = path.join(qualiUpstreamDir, 'report.md');
  const manFile = path.join(qualiUpstreamDir, 'verified-analysis.json');
  fs.writeFileSync(evFile, '{"schema_version":"2.0","entries":[]}\n', 'utf8');
  fs.writeFileSync(repFile, '# Quali Report\n', 'utf8');
  fs.writeFileSync(manFile, JSON.stringify({
    contract_version: 'verified-analysis/1.0.0',
    source_id: 'quali-prev-run',
    report_path: 'report.md',
    kind: 'document',
    role: '前置定性分析',
    method: 'planners-quali-box/v4:inductive-thematic',
    source_index: 'source-index.json',
    derived_from_sources: ['raw'],
    artifacts: [
      { role: 'evidence_index', path: 'evidence-index.json', sha256: sha256File(evFile) },
      { role: 'report_markdown', path: 'report.md', sha256: sha256File(repFile) },
    ],
  }), 'utf8');

  const edgeSiPath = path.join(tmp, 'edge-source-index.json');
  const upstreamQ = await scaffoldUpstreamQuantiRun(tmp, {
    runName: 'quanti-delta',
    sourceId: 'quanti-delta-src',
    results: {
      nps_delta_rate: {
        contract_id: 'eng_rate',
        kind: 'scalar',
        value: -0.042,
        computation_trace: { unit: '%', input_scale: 'fraction', digits: 1, method: 'did_estimate' },
      },
    },
  });

  fs.writeFileSync(edgeSiPath, JSON.stringify({
    contract_version: 'source-index/4.0.0',
    source_root: '.',
    index_sha256: null,
    sources: [
      {
        source_id: 'quali-prev-run',
        origin: { path: 'quali-up/report.md', sha256: sha256File(repFile), bytes: fs.statSync(repFile).size },
        provenance: 'verified_derived',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: 'quali-up/verified-analysis.json',
          sha256: sha256File(manFile),
          artifacts: [
            { role: 'evidence_index', path: 'quali-up/evidence-index.json', sha256: sha256File(evFile) },
            { role: 'report_markdown', path: 'quali-up/report.md', sha256: sha256File(repFile) },
          ],
          derived_from_sources: ['raw'],
          upstream_provenance: ['source'],
        },
        meta: { kind: 'document', role: '前置定性分析' },
      },
      {
        source_id: 'quanti-unread',
        origin: { path: 'quanti-delta/analysis-report.md', sha256: null },
        provenance: 'verified_derived',
        coverage: { status: 'unread', reason: '暂未纳入', impact_if_incomplete: '暂缺基准' },
        audit_layer: {
          mode: 'verified_analysis',
          path: 'quanti-delta/verified-analysis.json',
          sha256: sha256File(upstreamQ.manifestPath),
          artifacts: [
            { role: 'analysis_results', path: 'quanti-delta/analysis-results.json', sha256: sha256File(upstreamQ.resultsPath) },
          ],
          derived_from_sources: ['raw-notes'],
          upstream_provenance: ['source'],
        },
        meta: { kind: 'document', role: '未读定量来源' },
      },
      {
        source_id: 'quanti-deprecated-4-0',
        origin: { path: 'quanti-delta/analysis-report.md', sha256: sha256File(upstreamQ.reportMdPath), bytes: fs.statSync(upstreamQ.reportMdPath).size },
        provenance: 'primary',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: 'quanti-delta/verified-analysis.json',
          sha256: sha256File(upstreamQ.manifestPath),
          artifacts: [
            { role: 'analysis_results', path: 'quanti-delta/analysis-results.json', sha256: sha256File(upstreamQ.resultsPath) },
          ],
          derived_from_sources: ['raw-notes'],
          upstream_provenance: ['source'],
        },
        meta: { kind: 'document', role: '错误使用旧枚举的 4.0.0 来源' },
      },
      {
        source_id: 'quanti-delta-src',
        origin: { path: 'quanti-delta/analysis-report.md', sha256: sha256File(upstreamQ.reportMdPath), bytes: fs.statSync(upstreamQ.reportMdPath).size },
        provenance: 'verified_derived',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: 'quanti-delta/verified-analysis.json',
          sha256: sha256File(upstreamQ.manifestPath),
          artifacts: [
            { role: 'analysis_results', path: 'quanti-delta/analysis-results.json', sha256: sha256File(upstreamQ.resultsPath) },
          ],
          derived_from_sources: ['raw-notes'],
          upstream_provenance: ['source'],
        },
        meta: { kind: 'document', role: '负向变化率定量基准' },
      },
    ],
    blind_spots: [],
  }, null, 2));

  assert.ok(
    resolveUpstreamMetricRefs(edgeSiPath, {
      upstream_metric_refs: [{ source_id: 'quali-prev-run', result_id: 'nps_delta_rate' }],
    }).errors.some((e) => e.code === 'upstream_metric_not_quanti'),
  );
  assert.ok(
    resolveUpstreamMetricRefs(edgeSiPath, {
      upstream_metric_refs: [{ source_id: 'quanti-unread', result_id: 'nps_delta_rate' }],
    }).errors.some((e) => e.code === 'upstream_metric_unknown_source'),
  );
  assert.ok(
    resolveUpstreamMetricRefs(edgeSiPath, {
      upstream_metric_refs: [{ source_id: 'quanti-deprecated-4-0', result_id: 'nps_delta_rate' }],
    }).errors.some((e) => e.code === 'upstream_metric_unverified_summary'),
  );

  // Negative delta metric resolves cleanly with signed display_value and whitelists magnitude token 4.2%
  const rNeg = resolveUpstreamMetricRefs(edgeSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-delta-src', result_id: 'nps_delta_rate' }],
  });
  assert.deepEqual(rNeg.errors, []);
  assert.equal(rNeg.resolved[0].display_value, '-4.2%');
  assert.ok(rNeg.registeredTokens.has('4.2%'));
  assert.ok(rNeg.registeredTokens.has('0.042'));

  // Legacy source-index/2.1.0 and source-index/3.0.0 ledgers MUST be strictly rejected under v4.0 (2.1.0 mapping retired)
  const legacySiPath = path.join(tmp, 'legacy-210-source-index.json');
  fs.writeFileSync(legacySiPath, JSON.stringify({
    contract_version: 'source-index/2.1.0',
    source_root: '.',
    index_sha256: null,
    sources: [
      {
        source_id: 'legacy-primary',
        origin: { path: 'quanti-delta/analysis-report.md', sha256: sha256File(upstreamQ.reportMdPath), bytes: fs.statSync(upstreamQ.reportMdPath).size },
        provenance: 'primary',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: 'quanti-delta/verified-analysis.json',
          sha256: sha256File(upstreamQ.manifestPath),
          artifacts: [
            { role: 'analysis_results', path: 'quanti-delta/analysis-results.json', sha256: sha256File(upstreamQ.resultsPath) },
          ],
          derived_from_sources: ['raw-notes'],
          upstream_provenance: ['primary'],
        },
      },
      {
        source_id: 'legacy-summary',
        origin: { path: 'quanti-delta/analysis-report.md', sha256: sha256File(upstreamQ.reportMdPath), bytes: fs.statSync(upstreamQ.reportMdPath).size },
        provenance: 'summary',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: 'quanti-delta/verified-analysis.json',
          sha256: sha256File(upstreamQ.manifestPath),
          artifacts: [
            { role: 'analysis_results', path: 'quanti-delta/analysis-results.json', sha256: sha256File(upstreamQ.resultsPath) },
          ],
          derived_from_sources: ['raw-notes'],
          upstream_provenance: ['summary'],
        },
      },
    ],
    blind_spots: [],
  }, null, 2));

  const rLegPrimary = resolveUpstreamMetricRefs(legacySiPath, {
    upstream_metric_refs: [{ source_id: 'legacy-primary', result_id: 'nps_delta_rate' }],
  });
  assert.ok(rLegPrimary.errors.length > 0, 'legacy 2.1.0 primary MUST be rejected under source-index/4.0.0');

  const rLegSummary = resolveUpstreamMetricRefs(legacySiPath, {
    upstream_metric_refs: [{ source_id: 'legacy-summary', result_id: 'nps_delta_rate' }],
  });
  assert.ok(rLegSummary.errors.length > 0, 'legacy 2.1.0 summary MUST be rejected under source-index/4.0.0');
});

test('Slice 5c: diamond-graph shared upstream ledger & nested same-ledger verified_analysis lineage walk catch unverified_summary and missing refs', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-s5c-'));
  t.after(() => rmDir(tmp));
  const { resolveUpstreamMetricRefs } = await import('./lib/quanti-metrics.mjs');
  const { computeIndexSha256 } = await import('./lib/json-hash.mjs');

  const writeStampedIndex = (dir, doc) => {
    fs.mkdirSync(dir, { recursive: true });
    const full = { contract_version: 'source-index/4.0.0', source_root: '.', blind_spots: [], ...doc, index_sha256: null };
    full.index_sha256 = computeIndexSha256(full);
    const p = path.join(dir, 'source-index.json');
    fs.writeFileSync(p, JSON.stringify(full, null, 2), 'utf8');
    return { path: p, sha256: full.index_sha256 };
  };

  // Shared results fixture used by all synthetic upstream nodes
  const qResDir = path.join(tmp, 'quanti-target');
  fs.mkdirSync(qResDir, { recursive: true });
  const resultsFile = path.join(qResDir, 'analysis-results.json');
  const reportFile = path.join(qResDir, 'analysis-report.md');
  const manifestFile = path.join(qResDir, 'verified-analysis.json');
  fs.writeFileSync(resultsFile, JSON.stringify({
    schema_version: '3.1',
    input: { data_snapshot_sha256: 'a'.repeat(64), transformation_version: 'v1' },
    results: {
      bench_rate: { kind: 'scalar', contract_id: 'rate', value: 0.25, computation_trace: { unit: '%', input_scale: 'fraction', digits: 1 } },
    },
  }, null, 2), 'utf8');
  fs.writeFileSync(reportFile, '# Bench Report\n', 'utf8');
  fs.writeFileSync(manifestFile, JSON.stringify({
    contract_version: 'verified-analysis/1.0.0',
    source_id: 'quanti-diamond',
    report_path: 'analysis-report.md',
    kind: 'document',
    role: 'diamond bench',
    method: 'planners-quanti-box/v4',
    source_index: 'source-index.json',
    derived_from_sources: ['branch-a', 'branch-b'],
    artifacts: [
      { role: 'analysis_results', path: 'analysis-results.json', sha256: sha256File(resultsFile) },
      { role: 'report_markdown', path: 'analysis-report.md', sha256: sha256File(reportFile) },
    ],
  }, null, 2), 'utf8');

  // 1. Diamond graph: shared-ledger has good_raw (source) & bad_summary (unverified_summary)
  const sharedDir = path.join(tmp, 'shared-ledger');
  fs.mkdirSync(sharedDir, { recursive: true });
  const goodFile = path.join(sharedDir, 'good.csv');
  const badFile = path.join(sharedDir, 'bad.md');
  fs.writeFileSync(goodFile, 'id,v\n1,10\n', 'utf8');
  fs.writeFileSync(badFile, '# unverified summary\n', 'utf8');
  const sharedIdx = writeStampedIndex(sharedDir, {
    sources: [
      {
        source_id: 'good_raw',
        origin: { path: 'good.csv', sha256: sha256File(goodFile), bytes: fs.statSync(goodFile).size },
        provenance: 'source',
        coverage: { status: 'full' },
        audit_layer: { mode: 'source_file' },
        meta: { kind: 'workbook', role: 'good raw' },
      },
      {
        source_id: 'bad_summary',
        origin: { path: 'bad.md', sha256: sha256File(badFile), bytes: fs.statSync(badFile).size },
        provenance: 'unverified_summary',
        coverage: { status: 'full' },
        audit_layer: { mode: 'source_file' },
        meta: { kind: 'document', role: 'unverified summary' },
      },
    ],
  });

  const branchADir = path.join(tmp, 'branch-a');
  const branchAIdx = writeStampedIndex(branchADir, {
    sources: [{
      source_id: 'va-a',
      origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
      provenance: 'verified_derived',
      coverage: { status: 'full' },
      audit_layer: {
        mode: 'verified_analysis',
        path: '../quanti-target/verified-analysis.json',
        sha256: sha256File(manifestFile),
        derived_from_sources: ['good_raw'],
        upstream_provenance: ['source'],
        upstream_source_index: { path: '../shared-ledger/source-index.json', index_sha256: sharedIdx.sha256 },
      },
      meta: { kind: 'document', role: 'branch A' },
    }],
  });

  const branchBDir = path.join(tmp, 'branch-b');
  const branchBIdx = writeStampedIndex(branchBDir, {
    sources: [{
      source_id: 'va-b',
      origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
      provenance: 'verified_derived',
      coverage: { status: 'full' },
      audit_layer: {
        mode: 'verified_analysis',
        path: '../quanti-target/verified-analysis.json',
        sha256: sha256File(manifestFile),
        derived_from_sources: ['bad_summary'],
        upstream_provenance: ['source'],
        upstream_source_index: { path: '../shared-ledger/source-index.json', index_sha256: sharedIdx.sha256 },
      },
      meta: { kind: 'document', role: 'branch B (laundered)' },
    }],
  });

  const midDir = path.join(tmp, 'mid-ledger');
  const midIdx = writeStampedIndex(midDir, {
    sources: [
      {
        source_id: 'branch-a',
        origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
        provenance: 'verified_derived',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: '../quanti-target/verified-analysis.json',
          sha256: sha256File(manifestFile),
          derived_from_sources: ['va-a'],
          upstream_provenance: ['source'],
          upstream_source_index: { path: '../branch-a/source-index.json', index_sha256: branchAIdx.sha256 },
        },
        meta: { kind: 'document', role: 'mid A' },
      },
      {
        source_id: 'branch-b',
        origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
        provenance: 'verified_derived',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: '../quanti-target/verified-analysis.json',
          sha256: sha256File(manifestFile),
          derived_from_sources: ['va-b'],
          upstream_provenance: ['source'],
          upstream_source_index: { path: '../branch-b/source-index.json', index_sha256: branchBIdx.sha256 },
        },
        meta: { kind: 'document', role: 'mid B' },
      },
    ],
  });

  const diamondQualiDir = path.join(tmp, 'quali-diamond');
  const diamondSi = writeStampedIndex(diamondQualiDir, {
    sources: [{
      source_id: 'quanti-diamond',
      origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
      provenance: 'verified_derived',
      coverage: { status: 'full' },
      audit_layer: {
        mode: 'verified_analysis',
        path: '../quanti-target/verified-analysis.json',
        sha256: sha256File(manifestFile),
        artifacts: [
          { role: 'analysis_results', path: '../quanti-target/analysis-results.json', sha256: sha256File(resultsFile) },
        ],
        derived_from_sources: ['branch-a', 'branch-b'],
        upstream_provenance: ['source'],
        upstream_source_index: { path: '../mid-ledger/source-index.json', index_sha256: midIdx.sha256 },
      },
      meta: { kind: 'document', role: 'diamond root' },
    }],
  });

  const rDiamond = resolveUpstreamMetricRefs(diamondSi.path, {
    upstream_metric_refs: [{ source_id: 'quanti-diamond', result_id: 'bench_rate' }],
  });
  assert.ok(
    rDiamond.errors.some((e) => e.code === 'upstream_metric_unverified_summary' && e.message.includes('bad_summary')),
    `diamond graph second branch unverified_summary MUST be caught, got ${JSON.stringify(rDiamond.errors)}`,
  );

  // 2. Nested same-ledger verified_analysis (upstream_source_index absent) hiding unverified_summary
  const localNestedDir = path.join(tmp, 'local-nested');
  const localNestedIdx = writeStampedIndex(localNestedDir, {
    sources: [
      {
        source_id: 'local-raw-summary',
        origin: { path: '../shared-ledger/bad.md', sha256: sha256File(badFile), bytes: fs.statSync(badFile).size },
        provenance: 'unverified_summary',
        coverage: { status: 'full' },
        audit_layer: { mode: 'source_file' },
        meta: { kind: 'document', role: 'local summary' },
      },
      {
        source_id: 'local-inner-va',
        origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
        provenance: 'verified_derived',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: '../quanti-target/verified-analysis.json',
          sha256: sha256File(manifestFile),
          derived_from_sources: ['local-raw-summary'],
          upstream_provenance: ['source'],
        },
        meta: { kind: 'document', role: 'same-ledger verified analysis (laundered)' },
      },
      {
        source_id: 'local-broken-va',
        origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
        provenance: 'verified_derived',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: '../quanti-target/verified-analysis.json',
          sha256: sha256File(manifestFile),
          derived_from_sources: ['nonexistent-local-src'],
          upstream_provenance: ['source'],
        },
        meta: { kind: 'document', role: 'same-ledger verified analysis with missing ref' },
      },
    ],
  });

  const nestedQualiDir = path.join(tmp, 'quali-nested');
  const nestedSi = writeStampedIndex(nestedQualiDir, {
    sources: [
      {
        source_id: 'quanti-local-launder',
        origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
        provenance: 'verified_derived',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: '../quanti-target/verified-analysis.json',
          sha256: sha256File(manifestFile),
          artifacts: [
            { role: 'analysis_results', path: '../quanti-target/analysis-results.json', sha256: sha256File(resultsFile) },
          ],
          derived_from_sources: ['local-inner-va'],
          upstream_provenance: ['source'],
          upstream_source_index: { path: '../local-nested/source-index.json', index_sha256: localNestedIdx.sha256 },
        },
        meta: { kind: 'document', role: 'imports local-inner-va' },
      },
      {
        source_id: 'quanti-local-broken',
        origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
        provenance: 'verified_derived',
        coverage: { status: 'full' },
        audit_layer: {
          mode: 'verified_analysis',
          path: '../quanti-target/verified-analysis.json',
          sha256: sha256File(manifestFile),
          artifacts: [
            { role: 'analysis_results', path: '../quanti-target/analysis-results.json', sha256: sha256File(resultsFile) },
          ],
          derived_from_sources: ['local-broken-va'],
          upstream_provenance: ['source'],
          upstream_source_index: { path: '../local-nested/source-index.json', index_sha256: localNestedIdx.sha256 },
        },
        meta: { kind: 'document', role: 'imports local-broken-va' },
      },
    ],
  });

  const rLocalLaunder = resolveUpstreamMetricRefs(nestedSi.path, {
    upstream_metric_refs: [{ source_id: 'quanti-local-launder', result_id: 'bench_rate' }],
  });
  assert.ok(
    rLocalLaunder.errors.some((e) => e.code === 'upstream_metric_unverified_summary' && e.message.includes('local-raw-summary')),
    `nested same-ledger verified_analysis unverified_summary MUST be caught, got ${JSON.stringify(rLocalLaunder.errors)}`,
  );

  const rLocalBroken = resolveUpstreamMetricRefs(nestedSi.path, {
    upstream_metric_refs: [{ source_id: 'quanti-local-broken', result_id: 'bench_rate' }],
  });
  assert.ok(
    rLocalBroken.errors.some((e) => e.code === 'upstream_metric_integrity_error' && e.message.includes('nonexistent-local-src')),
    `nested same-ledger missing derived_from_sources MUST fail integrity check, got ${JSON.stringify(rLocalBroken.errors)}`,
  );

  // 3. Missing nested upstream_source_index file on disk MUST fail integrity check
  const missingUpDir = path.join(tmp, 'missing-up-nested');
  const missingUpIdx = writeStampedIndex(missingUpDir, {
    sources: [{
      source_id: 'missing-nested-va',
      origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
      provenance: 'verified_derived',
      coverage: { status: 'full' },
      audit_layer: {
        mode: 'verified_analysis',
        path: '../quanti-target/verified-analysis.json',
        sha256: sha256File(manifestFile),
        derived_from_sources: ['deep-src'],
        upstream_provenance: ['source'],
        upstream_source_index: { path: '../does-not-exist/source-index.json', index_sha256: 'b'.repeat(64) },
      },
      meta: { kind: 'document', role: 'points to deleted nested ledger' },
    }],
  });
  const missingUpQualiDir = path.join(tmp, 'quali-missing-up');
  const missingUpSi = writeStampedIndex(missingUpQualiDir, {
    sources: [{
      source_id: 'quanti-missing-nested-up',
      origin: { path: '../quanti-target/analysis-report.md', sha256: sha256File(reportFile), bytes: fs.statSync(reportFile).size },
      provenance: 'verified_derived',
      coverage: { status: 'full' },
      audit_layer: {
        mode: 'verified_analysis',
        path: '../quanti-target/verified-analysis.json',
        sha256: sha256File(manifestFile),
        artifacts: [
          { role: 'analysis_results', path: '../quanti-target/analysis-results.json', sha256: sha256File(resultsFile) },
        ],
        derived_from_sources: ['missing-nested-va'],
        upstream_provenance: ['source'],
        upstream_source_index: { path: '../missing-up-nested/source-index.json', index_sha256: missingUpIdx.sha256 },
      },
      meta: { kind: 'document', role: 'imports missing-nested-va' },
    }],
  });
  const rMissingUp = resolveUpstreamMetricRefs(missingUpSi.path, {
    upstream_metric_refs: [{ source_id: 'quanti-missing-nested-up', result_id: 'bench_rate' }],
  });
  assert.ok(
    rMissingUp.errors.some((e) => e.code === 'upstream_metric_integrity_error' && e.message.includes('不存在')),
    `missing nested upstream_source_index file MUST fail integrity check, got ${JSON.stringify(rMissingUp.errors)}`,
  );
});

test('Slice 5d: unitless raw scalars never invent % tokens (raw count 15 never whitelists 15% in report prose), mutually exclusive % scale, and array results rejected', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-s5d-'));
  t.after(() => rmDir(tmp));
  const { resolveUpstreamMetricRefs } = await import('./lib/quanti-metrics.mjs');

  const unitlessUp = await scaffoldUpstreamQuantiRun(tmp, {
    runName: 'quanti-unitless',
    sourceId: 'quanti-unitless-src',
    skipPlan: true,
    results: {
      raw_count_15: {
        contract_id: 'raw_count',
        kind: 'scalar',
        value: 15,
      },
      raw_decimal_half: {
        contract_id: 'raw_score',
        kind: 'scalar',
        value: 0.5,
      },
      ratio_explicit: {
        contract_id: 'share_ratio',
        kind: 'scalar',
        value: 0.25,
        computation_trace: { unit: 'ratio_0_1', digits: 1 },
      },
      pct_explicit_word: {
        contract_id: 'pct_val',
        kind: 'scalar',
        value: 12.5,
        computation_trace: { unit: 'percent', digits: 1 },
      },
      pp_explicit: {
        contract_id: 'delta_pp',
        kind: 'scalar',
        value: 4.5,
        computation_trace: { unit: 'pp', digits: 1 },
      },
      format_fraction: {
        contract_id: 'fmt_rate',
        kind: 'scalar',
        value: 0.084,
        computation_trace: { format: 'percent', input_scale: 'fraction', digits: 1 },
      },
    },
  });

  const qualiDir = path.join(tmp, 'quali-unitless');
  fs.mkdirSync(qualiDir, { recursive: true });
  const qualiSiPath = path.join(qualiDir, 'source-index.json');
  assert.equal((await invokeFactCheck(['ledger', 'init', qualiSiPath, '--source-root', '.'])).status, 0);
  assert.equal((await invokeFactCheck([
    'ledger', 'import-analysis', qualiSiPath,
    '--from-analysis', unitlessUp.quantiDir,
    '--stamp', '--strict-files',
  ])).status, 0);

  // 1. Unitless raw count 15 -> ONLY "15", NEVER "15%" or "15.0%"
  const r15 = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-unitless-src', result_id: 'raw_count_15' }],
  });
  assert.deepEqual(r15.errors, []);
  assert.equal(r15.registeredTokens.has('15'), true);
  assert.equal(r15.registeredTokens.has('15%'), false, 'unitless scalar 15 MUST NOT whitelist "15%"');
  assert.equal(r15.registeredTokens.has('15.0%'), false, 'unitless scalar 15 MUST NOT whitelist "15.0%"');

  // 2. Unitless raw decimal 0.5 -> ONLY "0.5", NEVER "50%" AND NEVER "0.5%"
  const rHalf = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-unitless-src', result_id: 'raw_decimal_half' }],
  });
  assert.deepEqual(rHalf.errors, []);
  assert.equal(rHalf.registeredTokens.has('0.5'), true);
  assert.equal(rHalf.registeredTokens.has('50%'), false, 'unitless scalar 0.5 MUST NOT invent "50%"');
  assert.equal(rHalf.registeredTokens.has('0.5%'), false, 'unitless scalar 0.5 MUST NOT invent "0.5%"');

  // 3. Explicit percentage/rate/ratio units emit ONLY the matching scale (never both abs*100% and abs%)
  const rRatio = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-unitless-src', result_id: 'ratio_explicit' }],
  });
  assert.deepEqual(rRatio.errors, []);
  assert.equal(rRatio.registeredTokens.has('25%'), true);
  assert.equal(rRatio.registeredTokens.has('0.25%'), false, 'ratio_0_1 0.25 MUST NOT also emit 0.25%');

  const rPctWord = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-unitless-src', result_id: 'pct_explicit_word' }],
  });
  assert.deepEqual(rPctWord.errors, []);
  assert.equal(rPctWord.registeredTokens.has('12.5%'), true);
  assert.equal(rPctWord.registeredTokens.has('1250%'), false);

  const rPp = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-unitless-src', result_id: 'pp_explicit' }],
  });
  assert.deepEqual(rPp.errors, []);
  assert.equal(rPp.registeredTokens.has('4.5%'), true);
  assert.equal(rPp.registeredTokens.has('450%'), false);

  const rFmt = resolveUpstreamMetricRefs(qualiSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-unitless-src', result_id: 'format_fraction' }],
  });
  assert.deepEqual(rFmt.errors, []);
  assert.equal(rFmt.registeredTokens.has('8.4%'), true);
  assert.equal(rFmt.registeredTokens.has('0.084%'), false);

  // 4. End-to-end quali render + check: citing unitless count 15 MUST NOT whitelist "15%" in report prose!
  const run = await scaffoldQualiRunWithUpstreamQuanti(tmp, {
    upstreamResults: {
      raw_count_15: {
        contract_id: 'raw_count_no_unit',
        kind: 'scalar',
        value: 15,
      },
    },
    upstreamMetricRefs: [
      { source_id: 'quanti-xhs-notes-study', result_id: 'raw_count_15', label: '定量识别样本条数' },
    ],
    executiveSummary: '上游定量样本共 15 条，且声称占比高达 15%，定性清单结构占 2/4（50%）。',
  });
  run.reportSpec.executive.headline = '上游定量样本共 15 条，定性共性指向清单结构。';
  run.reportSpec.executive.key_conclusions = [
    '上游定量样本共 15 条，但误写占比 15% 必须被拦截；定性端清单结构占 2/4（50%）。',
    '情绪共鸣长文构成明确反证边界。',
  ];
  fs.writeFileSync(path.join(run.runDir, 'report-spec.json'), JSON.stringify(run.reportSpec, null, 2));
  assert.equal((await runQuali(['render', run.runDir])).status, 0);
  const chkLeak = await runQuali(['check', run.runDir, '--no-register-handoff']);
  assert.equal(chkLeak.status, 1, 'citing raw count 15 MUST NOT whitelist "15%" in report prose');
  const leakErrs = JSON.parse(chkLeak.stdout).errors.filter((e) => e.code === 'unregistered_report_number');
  assert.ok(
    leakErrs.some((e) => e.message.includes('15%')),
    `expected unregistered_report_number catching 15%, got ${JSON.stringify(leakErrs)}`,
  );

  // 5. Speculative array-shaped results MUST be rejected (forbidden by analysis-results.schema.json)
  const arrUp = await scaffoldUpstreamQuantiRun(tmp, {
    runName: 'quanti-arr-results',
    sourceId: 'quanti-arr-src',
    skipPlan: true,
    results: [{ result_id: 'x', kind: 'scalar', value: 15 }],
  });
  const arrQualiDir = path.join(tmp, 'quali-arr');
  fs.mkdirSync(arrQualiDir, { recursive: true });
  const arrSiPath = path.join(arrQualiDir, 'source-index.json');
  assert.equal((await invokeFactCheck(['ledger', 'init', arrSiPath, '--source-root', '.'])).status, 0);
  assert.equal((await invokeFactCheck([
    'ledger', 'import-analysis', arrSiPath,
    '--from-analysis', arrUp.quantiDir,
    '--stamp', '--strict-files',
  ])).status, 0);
  const rArr = resolveUpstreamMetricRefs(arrSiPath, {
    upstream_metric_refs: [{ source_id: 'quanti-arr-src', result_id: 'x' }],
  });
  assert.ok(
    rArr.errors.some((e) => e.code === 'upstream_metric_integrity_error'),
    `array-shaped analysis-results.json results MUST fail integrity check, got ${JSON.stringify(rArr.errors)}`,
  );
});

test('Slice 5b (Seeded Property): strict upstream_metric_refs isolation — cited values always pass, uncited same-file values & smuggled label values ALWAYS fail unregistered_report_number', async (t) => {
  const propCaseGen = gen.record({
    citedCount: gen.int(120, 490),
    citedRateTenths: gen.int(31, 189), // 3.1% .. 18.9% (fraction 0.031 .. 0.189)
    uncitedCount: gen.int(5100, 9800), // disjoint range from citedCount & local corpus counts
    uncitedRateTenths: gen.int(611, 899), // 61.1% .. 89.9% (disjoint from citedRate & local 50%)
    smuggledLabelNum: gen.int(11000, 19000),
  });

  await assertPropertyAsync(propCaseGen, async (tc) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-qmetrics-prop-'));
    try {
      const citedRateFrac = Number((tc.citedRateTenths / 1000).toFixed(4));
      const citedRatePct = `${(tc.citedRateTenths / 10).toFixed(1)}%`;
      const uncitedRateFrac = Number((tc.uncitedRateTenths / 1000).toFixed(4));
      const uncitedRatePct = `${(tc.uncitedRateTenths / 10).toFixed(1)}%`;

      const run = await scaffoldQualiRunWithUpstreamQuanti(tmp, {
        upstreamResults: {
          cited_rate: {
            contract_id: 'eng_rate',
            kind: 'scalar',
            value: citedRateFrac,
            computation_trace: { unit: '%', input_scale: 'fraction', digits: 1, method: 'prop_median' },
          },
          cited_n: {
            contract_id: 'segment_n',
            kind: 'scalar',
            value: tc.citedCount,
          },
          uncited_total: {
            contract_id: 'segment_n',
            kind: 'scalar',
            value: tc.uncitedCount,
          },
          uncited_rate: {
            contract_id: 'eng_rate',
            kind: 'scalar',
            value: uncitedRateFrac,
            computation_trace: { unit: '%', input_scale: 'fraction', digits: 1, method: 'prop_other' },
          },
        },
        upstreamMetricRefs: [
          {
            source_id: 'quanti-xhs-notes-study',
            result_id: 'cited_rate',
            label: `引用互动率基准（附注编号 ${tc.smuggledLabelNum}）`,
          },
          {
            source_id: 'quanti-xhs-notes-study',
            result_id: 'cited_n',
            label: '引用样本量',
          },
        ],
        executiveSummary: `上游定量基准显示目标分层互动率为 ${citedRatePct}（n=${tc.citedCount}），定性清单结构占 2/4（50%）。`,
      });

      run.reportSpec.executive.headline = `目标分层互动率 ${citedRatePct}（n=${tc.citedCount}），定性共性指向清单结构。`;
      run.reportSpec.executive.key_conclusions = [
        `定量端互动率 ${citedRatePct}（n=${tc.citedCount}），定性端清单结构占 2/4（50%）。`,
        '情绪共鸣长文构成明确反证边界。',
      ];
      fs.writeFileSync(path.join(run.runDir, 'report-spec.json'), JSON.stringify(run.reportSpec, null, 2));

      // 1. Cited metrics pass render + check cleanly
      const rOk = await runQuali(['render', run.runDir]);
      assert.equal(rOk.status, 0, `render failed: ${rOk.stderr}`);
      const cOk = await runQuali(['check', run.runDir, '--no-register-handoff']);
      assert.equal(cOk.status, 0, `valid cited metrics failed check: ${cOk.stdout}`);

      // 2. Uncited numbers from the SAME upstream analysis-results.json MUST ALWAYS fail unregistered_report_number
      const leakSpec = structuredClone(run.reportSpec);
      leakSpec.executive.summary = `${run.reportSpec.executive.summary} 全量池共 ${tc.uncitedCount} 篇，对照率 ${uncitedRatePct}。`;
      fs.writeFileSync(path.join(run.runDir, 'report-spec.json'), JSON.stringify(leakSpec, null, 2));
      assert.equal((await runQuali(['render', run.runDir])).status, 0);
      const cLeak = await runQuali(['check', run.runDir, '--no-register-handoff']);
      assert.equal(cLeak.status, 1, 'uncited upstream numbers must fail check');
      const leakErrs = JSON.parse(cLeak.stdout).errors.filter((e) => e.code === 'unregistered_report_number');
      assert.ok(
        leakErrs.some((e) => e.message.includes(String(tc.uncitedCount)) && e.message.includes(uncitedRatePct)),
        `must catch both uncited ${tc.uncitedCount} and ${uncitedRatePct}, got ${JSON.stringify(leakErrs)}`,
      );

      // 3. Smuggled label number MUST ALWAYS fail unregistered_report_number
      const labelLeakSpec = structuredClone(run.reportSpec);
      labelLeakSpec.executive.summary = `${run.reportSpec.executive.summary} 虚构外推金额 ${tc.smuggledLabelNum} 元。`;
      fs.writeFileSync(path.join(run.runDir, 'report-spec.json'), JSON.stringify(labelLeakSpec, null, 2));
      assert.equal((await runQuali(['render', run.runDir])).status, 0);
      const cLabelLeak = await runQuali(['check', run.runDir, '--no-register-handoff']);
      assert.equal(cLabelLeak.status, 1, 'smuggled label number must fail check');
      assert.ok(
        JSON.parse(cLabelLeak.stdout).errors.some(
          (e) => e.code === 'unregistered_report_number' && e.message.includes(String(tc.smuggledLabelNum)),
        ),
      );
    } finally {
      rmDir(tmp);
    }
  }, { runs: 10, seed: 20261211 });
});





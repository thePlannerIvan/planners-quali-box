#!/usr/bin/env node
/**
 * End-to-end evidence pipeline, canonical schema, single-source render, unified check,
 * and offline HTML contract regression suite for planners-quali-box.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { moduleScript } from './lib/planners-modules.mjs';
import { CANONICAL_WATERMARK, assembleReport, validateReportHtml } from './lib/report-assembly.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const scripts = (name) => path.join(root, 'scripts', name);
const fixture = (name) => path.join(root, 'evals', 'fixtures', name);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-pipeline-test-'));

function run(script, args, expectedStatus = 0) {
  const result = spawnSync(process.execPath, [scripts(script), ...args], { encoding: 'utf8' });
  if (result.status !== expectedStatus) {
    throw new Error(`${script} returned ${result.status}; expected ${expectedStatus}\n${result.stdout}\n${result.stderr}`);
  }
  return result;
}

try {
  // 1. quali.mjs ingest -> normalized-corpus.jsonl + source-index/3.0.0
  const preparedDir = path.join(temp, 'prepared');
  run('quali.mjs', ['ingest', fixture('corpus-config.json'), preparedDir]);
  const prepared = fs.readFileSync(path.join(preparedDir, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  if (prepared.length !== 3 || prepared[0].record_id !== 'consumer-comments__c-01' || prepared[0].source_id !== 'consumer-comments') {
    throw new Error('quali ingest did not preserve stable logical record_id and file-level source_id');
  }
  const preparedSourceIndex = JSON.parse(fs.readFileSync(path.join(preparedDir, 'source-index.json'), 'utf8'));
  if (preparedSourceIndex.contract_version !== 'source-index/3.0.0') {
    throw new Error(`expected contract_version source-index/3.0.0, got ${preparedSourceIndex.contract_version}`);
  }
  if (preparedSourceIndex.sources[0]?.provenance !== 'source') {
    throw new Error(`expected explicit source provenance, got ${preparedSourceIndex.sources[0]?.provenance}`);
  }
  if (!/^[a-f0-9]{64}$/.test(preparedSourceIndex.index_sha256 || '')) {
    throw new Error(`expected stamped index_sha256 from planners-fact-check, got ${preparedSourceIndex.index_sha256}`);
  }

  const modCheck = spawnSync(process.execPath, [scripts('lib/planners-modules.mjs'), '--check'], { encoding: 'utf8' });
  if (modCheck.status !== 0 || !modCheck.stdout.includes('✓ planners-fact-check →') || modCheck.stdout.includes('planners-source-index')) {
    throw new Error(`planners-modules --check must resolve planners-fact-check without planners-source-index:\n${modCheck.stdout}`);
  }

  // 2. Anti-laundering & provenance flag tests
  const sampleCsv = path.join(temp, 'corpus-sample.csv');
  fs.copyFileSync(fixture('corpus-sample.csv'), sampleCsv);
  const baseDataset = { ...JSON.parse(fs.readFileSync(fixture('corpus-config.json'), 'utf8')).datasets[0], path: 'corpus-sample.csv' };
  delete baseDataset.provenance;

  const missingProvCfg = path.join(temp, 'missing-prov-config.json');
  fs.writeFileSync(missingProvCfg, JSON.stringify({ datasets: [baseDataset] }));
  run('quali.mjs', ['ingest', missingProvCfg, path.join(temp, 'out-missing-prov')], 1);

  const invalidProvCfg = path.join(temp, 'invalid-prov-config.json');
  fs.writeFileSync(invalidProvCfg, JSON.stringify({ datasets: [{ ...baseDataset, provenance: 'derived' }] }));
  run('quali.mjs', ['ingest', invalidProvCfg, path.join(temp, 'out-invalid-prov')], 1);

  const flagProvDir = path.join(temp, 'out-flag-prov');
  run('quali.mjs', ['ingest', missingProvCfg, flagProvDir, '--provenance', 'unverified_summary']);
  const flagProvIdx = JSON.parse(fs.readFileSync(path.join(flagProvDir, 'source-index.json'), 'utf8'));
  if (flagProvIdx.sources[0]?.provenance !== 'unverified_summary') {
    throw new Error(`expected --provenance unverified_summary, got ${flagProvIdx.sources[0]?.provenance}`);
  }

  // 3. Non-full (partial / sampled) blind_spots[] schema & validation tests
  const factCheckCli = moduleScript('planners-fact-check', 'scripts/fact-check.mjs');
  const badBlindCfg = path.join(temp, 'bad-blind-config.json');
  fs.writeFileSync(badBlindCfg, JSON.stringify({
    datasets: [{ ...baseDataset, provenance: 'source', coverage_status: 'partial', read_scope: '前 2 条' }],
    blind_spots: [{ dataset: 'corpus-sample.csv', reason: '缺 gap_scope 和 impact' }],
  }));
  run('quali.mjs', ['ingest', badBlindCfg, path.join(temp, 'out-bad-blind')], 1);

  for (const [status, prov, scopeRead, blindEntry] of [
    ['partial', 'source', '仅前 2 条评论', { dataset: 'corpus-sample.csv', gap_scope: '第 3 条起未读取', reason: '先导截断', impact: '长尾观点可能遗漏' }],
    ['sampled', 'source', '按热度分层抽样 2 条', { dataset: 'consumer-comments', gap_scope: '低赞评论未抽中', reason: '分层抽样控制体量', impact: '沉默群体比例不可外推' }],
  ]) {
    const cfgPath = path.join(temp, `${status}-config.json`);
    const outDir = path.join(temp, `out-${status}`);
    fs.writeFileSync(cfgPath, JSON.stringify({
      datasets: [{ ...baseDataset, provenance: prov, coverage_status: status, read_scope: scopeRead }],
      blind_spots: [blindEntry],
    }));
    run('quali.mjs', ['ingest', cfgPath, outDir]);
    const idxPath = path.join(outDir, 'source-index.json');
    const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    if (idx.contract_version !== 'source-index/3.0.0') throw new Error(`${status}: expected 3.0.0`);
    if (idx.sources[0]?.provenance !== prov) throw new Error(`${status}: expected provenance ${prov}`);
    if (idx.sources[0]?.coverage?.read_scope !== scopeRead) throw new Error(`${status}: expected read_scope ${scopeRead}`);
    const spot = idx.blind_spots?.[0];
    if (!spot || spot.source_id !== 'consumer-comments' || spot.gap_scope !== blindEntry.gap_scope || spot.reason !== blindEntry.reason || spot.impact !== blindEntry.impact) {
      throw new Error(`${status}: invalid blind_spots entry ${JSON.stringify(spot)}`);
    }
    if ('impact_if_incomplete' in spot) throw new Error(`${status}: blind_spots must not contain impact_if_incomplete`);
    const valRes = spawnSync(process.execPath, [factCheckCli, 'ledger', 'validate', idxPath], { encoding: 'utf8' });
    if (valRes.status !== 0) throw new Error(`${status}: fact-check ledger validate failed: ${valRes.stdout}\n${valRes.stderr}`);
  }

  // 4. Canonical v3 single-source render + unified check (via quali.mjs)
  const runDir = path.join(temp, 'run');
  fs.mkdirSync(runDir);
  fs.copyFileSync(fixture('evidence-index.json'), path.join(runDir, 'evidence-index.json'));
  fs.copyFileSync(fixture('claim-ledger.json'), path.join(runDir, 'claim-ledger.json'));
  fs.copyFileSync(fixture('metrics-ledger.json'), path.join(runDir, 'metrics-ledger.json'));
  fs.copyFileSync(fixture('report-spec.json'), path.join(runDir, 'report-spec.json'));
  fs.copyFileSync(path.join(preparedDir, 'normalized-corpus.jsonl'), path.join(runDir, 'normalized-corpus.jsonl'));
  fs.copyFileSync(path.join(preparedDir, 'source-index.json'), path.join(runDir, 'source-index.json'));

  run('quali.mjs', ['render', runDir]);
  run('quali.mjs', ['check', runDir, '--no-register-handoff']);

  // Also verify quali.mjs check passes with non-full (partial) source-index/3.0.0 after re-rendering blind spots
  fs.copyFileSync(path.join(temp, 'out-partial', 'source-index.json'), path.join(runDir, 'source-index.json'));
  run('quali.mjs', ['render', runDir]);
  run('quali.mjs', ['check', runDir, '--no-register-handoff']);
  fs.copyFileSync(path.join(preparedDir, 'source-index.json'), path.join(runDir, 'source-index.json'));
  run('quali.mjs', ['render', runDir]);

  // Negative evidence, claim, corpus-trace, and metric mutations
  const goodClaims = JSON.parse(fs.readFileSync(path.join(runDir, 'claim-ledger.json'), 'utf8'));
  const brokenClaims = structuredClone(goodClaims);
  brokenClaims.claims[0].support_ids[0] = 'missing-evidence-id';
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(brokenClaims));
  run('quali.mjs', ['check', runDir, '--no-register-handoff'], 1);

  const badConfidence = structuredClone(goodClaims);
  badConfidence.claims[0].confidence = '中高';
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(badConfidence));
  run('quali.mjs', ['check', runDir, '--no-register-handoff'], 1);
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(goodClaims));

  const goodEvidence = JSON.parse(fs.readFileSync(path.join(runDir, 'evidence-index.json'), 'utf8'));
  const badRecord = structuredClone(goodEvidence);
  badRecord.entries[0].record_id = 'invented__r999';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(badRecord));
  run('quali.mjs', ['check', runDir, '--no-register-handoff'], 1);

  const badLocator = structuredClone(goodEvidence);
  badLocator.entries[0].locator = 'wrong-locator';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(badLocator));
  run('quali.mjs', ['check', runDir, '--no-register-handoff'], 1);

  const paraphrased = structuredClone(goodEvidence);
  paraphrased.entries[0].text = '用户既追求轻量，又要求完全不损失稳定性。';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(paraphrased));
  run('quali.mjs', ['check', runDir, '--no-register-handoff'], 1);
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(goodEvidence));

  const badMetrics = JSON.parse(fs.readFileSync(path.join(runDir, 'metrics-ledger.json'), 'utf8'));
  badMetrics.metrics[2].numerator = 3;
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(badMetrics));
  const metricFailure = run('quali.mjs', ['check', runDir, '--no-register-handoff'], 1);
  if (!metricFailure.stderr.includes('partition interaction-type')) {
    throw new Error(`metric partition inconsistency was not diagnosed:\n${metricFailure.stderr}`);
  }
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), fs.readFileSync(fixture('metrics-ledger.json'), 'utf8'));

  // 5. Local report assembly & offline contract tests (zero dependency on external packages)
  const renderedHtmlPath = path.join(runDir, 'report.html');
  const goodHtml = fs.readFileSync(renderedHtmlPath, 'utf8');
  if (!goodHtml.includes(CANONICAL_WATERMARK)) {
    throw new Error(`rendered report.html missing canonical watermark ${CANONICAL_WATERMARK}`);
  }

  // assembleReport refuses unresolved shell placeholders and external deps without writing disk
  const baseFrame = '<!doctype html><html><head><style>@media print{}</style></head><body><main id="answer">{{REPORT_DECK}}{{LIMITATIONS}}</main></body></html>';
  const brokenFrame = '<!doctype html><html><head><style>@media print{}</style></head><body><main id="answer">{{REPORT_DECK}}{{UNRESOLVED_KEY}}{{LIMITATIONS}}</main></body></html>';
  const neverWrittenUnresolved = path.join(temp, 'never-written-unresolved.html');
  const unresolvedRes = assembleReport({
    frameHtml: brokenFrame,
    placeholders: { REPORT_DECK: 'ok', LIMITATIONS: 'ok' },
    outPath: neverWrittenUnresolved,
  });
  if (unresolvedRes.valid || fs.existsSync(neverWrittenUnresolved)) {
    throw new Error('assembleReport wrote file despite unresolved placeholder');
  }
  if (!unresolvedRes.unresolved?.includes('{{UNRESOLVED_KEY}}')) {
    throw new Error(`assembleReport did not report UNRESOLVED_KEY: ${JSON.stringify(unresolvedRes)}`);
  }

  const neverWrittenExternal = path.join(temp, 'never-written-external.html');
  const externalRes = assembleReport({
    frameHtml: baseFrame,
    placeholders: { REPORT_DECK: 'ok', LIMITATIONS: '<script src="https://cdn.example.com/x.js"></script>' },
    outPath: neverWrittenExternal,
  });
  if (externalRes.valid || externalRes.error !== 'external_dependency' || fs.existsSync(neverWrittenExternal)) {
    throw new Error('assembleReport wrote file despite external dependency');
  }

  // quali.mjs render --help & re-render
  run('quali.mjs', ['render', '--help']);
  run('quali.mjs', ['render', runDir]);

  // quali.mjs check must reject every offline contract violation in report.html
  const offlineMutations = [
    ['external_script', (h) => h.replace('</body>', '<script src="https://cdn.example.com/x.js"></script></body>')],
    ['external_stylesheet', (h) => h.replace('</body>', '<link rel="stylesheet" href="https://cdn.example.com/x.css"></body>')],
    ['css_import', (h) => h.replace('</style>', '@import url("https://cdn.example.com/font.css");</style>')],
    ['css_url', (h) => h.replace('</style>', '@font-face{src:url(https://fonts.example.com/x.woff2)}</style>')],
    ['external_iframe', (h) => h.replace('</body>', '<iframe src="https://cdn.example.com/frame"></iframe></body>')],
    ['missing_watermark', (h) => h.replaceAll(CANONICAL_WATERMARK, '某某人')],
    ['missing_print_style', (h) => h.replace(/@media\s+print\{[^}]*?(?:\{[^}]*\}[^}]*?)*\}/g, '')],
    ['unresolved_placeholders', (h) => h.replace('</body>', '{{LEFTOVER}}</body>')],
    ['missing_required_marker', (h) => h.replaceAll('nav-toggle', 'nav-removed')],
  ];
  for (const [expectedCode, mutate] of offlineMutations) {
    fs.writeFileSync(renderedHtmlPath, mutate(goodHtml));
    const res = run('quali.mjs', ['check', runDir, '--no-register-handoff'], 1);
    if (!res.stderr.includes(expectedCode)) {
      throw new Error(`quali.mjs check did not catch ${expectedCode}; stderr=${res.stderr}`);
    }
  }
  fs.writeFileSync(renderedHtmlPath, goodHtml);
  run('quali.mjs', ['check', runDir, '--no-register-handoff']);

  // Direct seam tests: fallback watermark injection, $ literal preservation, --require, suspiciously_small
  const noSlotRes = assembleReport({
    frameHtml: '<!doctype html><html><head><style>@media print{}</style></head><body><main id="answer">{{REPORT_CONTENT}}</main></body></html>',
    contentHtml: '<p>Price $$100 &amp; $&amp;</p>',
  });
  if (!noSlotRes.valid || !noSlotRes.html.includes(CANONICAL_WATERMARK) || !noSlotRes.html.includes('Price $$100')) {
    throw new Error('assembleReport fallback watermark or literal $ handling failed');
  }
  const smallRes = validateReportHtml(noSlotRes.html, { requires: ['id="answer"', 'missing-marker'] });
  if (smallRes.valid || !smallRes.errors.some((e) => e.code === 'missing_required_marker')) {
    throw new Error('validateReportHtml did not flag missing_required_marker');
  }
  if (!smallRes.warnings.some((w) => w.code === 'suspiciously_small')) {
    throw new Error('validateReportHtml did not warn suspiciously_small for < 800 byte HTML');
  }
  const smallPassingRes = validateReportHtml(noSlotRes.html, { requires: ['id="answer"'] });
  if (!smallPassingRes.valid || !smallPassingRes.warnings.some((w) => w.code === 'suspiciously_small')) {
    throw new Error('validateReportHtml should pass valid=true with suspiciously_small warning when marker exists');
  }

  console.log('PASS QualiBox pipeline (ingest, corpus traceability, canonical evidence/claims/metrics, single-source render, unified check, offline HTML contract)');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

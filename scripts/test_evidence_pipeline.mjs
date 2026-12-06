#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { moduleScript } from './lib/planners-modules.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const scripts = name => path.join(root, 'scripts', name);
const fixture = name => path.join(root, 'evals', 'fixtures', name);
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-pipeline-test-'));

function run(script, args, expectedStatus = 0) {
  const result = spawnSync(process.execPath, [scripts(script), ...args], { encoding: 'utf8' });
  if (result.status !== expectedStatus) throw new Error(`${script} returned ${result.status}; expected ${expectedStatus}\n${result.stdout}\n${result.stderr}`);
  return result;
}

try {
  run('validate_evidence.mjs', [fixture('evidence-index.json'), fixture('claim-ledger.json')]);
  const broken = JSON.parse(fs.readFileSync(fixture('claim-ledger.json'), 'utf8'));
  broken.claims[0].support_ids[0] = 'missing:source';
  const brokenPath = path.join(temp, 'broken-claims.json');
  fs.writeFileSync(brokenPath, JSON.stringify(broken));
  run('validate_evidence.mjs', [fixture('evidence-index.json'), brokenPath], 1);
  const badConfidence = JSON.parse(fs.readFileSync(fixture('claim-ledger.json'), 'utf8'));
  badConfidence.claims[0].confidence = '中高';
  const badConfidencePath = path.join(temp, 'bad-confidence.json');
  fs.writeFileSync(badConfidencePath, JSON.stringify(badConfidence));
  run('validate_evidence.mjs', [fixture('evidence-index.json'), badConfidencePath], 1);

  const preparedDir = path.join(temp, 'prepared');
  run('prepare_corpus.mjs', [fixture('corpus-config.json'), preparedDir]);
  const prepared = fs.readFileSync(path.join(preparedDir, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  if (prepared.length !== 3 || prepared[0].source_id !== 'consumer-comments:c-01') throw new Error('prepare_corpus did not preserve stable logical IDs');
  const preparedSourceIndex = JSON.parse(fs.readFileSync(path.join(preparedDir, 'source-index.json'), 'utf8'));
  if (preparedSourceIndex.contract_version !== 'source-index/2.1.0') {
    throw new Error(`expected contract_version source-index/2.1.0, got ${preparedSourceIndex.contract_version}`);
  }
  if (preparedSourceIndex.sources[0]?.provenance !== 'primary') {
    throw new Error(`expected explicit primary provenance, got ${preparedSourceIndex.sources[0]?.provenance}`);
  }
  if (!/^[a-f0-9]{64}$/.test(preparedSourceIndex.index_sha256 || '')) {
    throw new Error(`expected stamped index_sha256 from planners-fact-check source-index CLI, got ${preparedSourceIndex.index_sha256}`);
  }

  const modCheck = spawnSync(process.execPath, [scripts('lib/planners-modules.mjs'), '--check'], { encoding: 'utf8' });
  if (modCheck.status !== 0 || !modCheck.stdout.includes('✓ planners-fact-check →') || modCheck.stdout.includes('planners-source-index')) {
    throw new Error(`planners-modules --check must resolve planners-fact-check without planners-source-index:\n${modCheck.stdout}`);
  }

  // Anti-laundering & provenance flag tests
  const sampleCsv = path.join(temp, 'corpus-sample.csv');
  fs.copyFileSync(fixture('corpus-sample.csv'), sampleCsv);
  const baseDataset = { ...JSON.parse(fs.readFileSync(fixture('corpus-config.json'), 'utf8')).datasets[0], path: 'corpus-sample.csv' };
  delete baseDataset.provenance;

  const missingProvCfg = path.join(temp, 'missing-prov-config.json');
  fs.writeFileSync(missingProvCfg, JSON.stringify({ datasets: [baseDataset] }));
  run('prepare_corpus.mjs', [missingProvCfg, path.join(temp, 'out-missing-prov')], 1);

  const invalidProvCfg = path.join(temp, 'invalid-prov-config.json');
  fs.writeFileSync(invalidProvCfg, JSON.stringify({ datasets: [{ ...baseDataset, provenance: 'derived' }] }));
  run('prepare_corpus.mjs', [invalidProvCfg, path.join(temp, 'out-invalid-prov')], 1);

  const flagProvDir = path.join(temp, 'out-flag-prov');
  run('prepare_corpus.mjs', [missingProvCfg, flagProvDir, '--provenance', 'secondary']);
  const flagProvIdx = JSON.parse(fs.readFileSync(path.join(flagProvDir, 'source-index.json'), 'utf8'));
  if (flagProvIdx.sources[0]?.provenance !== 'secondary') {
    throw new Error(`expected --provenance secondary, got ${flagProvIdx.sources[0]?.provenance}`);
  }

  // Non-full (partial / sampled) blind_spots[] schema & validation tests
  const sourceIndexValidator = moduleScript('planners-fact-check', 'scripts/validate-source-index.mjs');
  const badBlindCfg = path.join(temp, 'bad-blind-config.json');
  fs.writeFileSync(badBlindCfg, JSON.stringify({
    datasets: [{ ...baseDataset, provenance: 'primary', coverage_status: 'partial', coverage_scope: '前 2 条' }],
    blind_spots: [{ dataset: 'corpus-sample.csv', reason: '缺 scope 和 impact' }],
  }));
  run('prepare_corpus.mjs', [badBlindCfg, path.join(temp, 'out-bad-blind')], 1);

  for (const [status, prov, scopeRead, blindEntry] of [
    ['partial', 'secondary', '仅前 2 条评论', { dataset: 'corpus-sample.csv', scope: '第 3 条起未读取', reason: '先导截断', impact: '长尾观点可能遗漏' }],
    ['sampled', 'press', '按热度分层抽样 2 条', { dataset: 'consumer-comments', scope: '低赞评论未抽中', reason: '分层抽样控制体量', impact: '沉默群体比例不可外推' }],
  ]) {
    const cfgPath = path.join(temp, `${status}-config.json`);
    const outDir = path.join(temp, `out-${status}`);
    fs.writeFileSync(cfgPath, JSON.stringify({
      datasets: [{ ...baseDataset, provenance: prov, coverage_status: status, coverage_scope: scopeRead }],
      blind_spots: [blindEntry],
    }));
    run('prepare_corpus.mjs', [cfgPath, outDir]);
    const idxPath = path.join(outDir, 'source-index.json');
    const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
    if (idx.contract_version !== 'source-index/2.1.0') throw new Error(`${status}: expected 2.1.0`);
    if (idx.sources[0]?.provenance !== prov) throw new Error(`${status}: expected provenance ${prov}`);
    const spot = idx.blind_spots?.[0];
    if (!spot || spot.source_id !== 'consumer-comments' || spot.scope !== blindEntry.scope || spot.reason !== blindEntry.reason || spot.impact !== blindEntry.impact) {
      throw new Error(`${status}: invalid blind_spots entry ${JSON.stringify(spot)}`);
    }
    if ('impact_if_incomplete' in spot) throw new Error(`${status}: blind_spots must not contain impact_if_incomplete`);
    const valRes = spawnSync(process.execPath, [sourceIndexValidator, idxPath], { encoding: 'utf8' });
    if (valRes.status !== 0) throw new Error(`${status}: validate-source-index failed: ${valRes.stdout}\n${valRes.stderr}`);
  }

  const runDir = path.join(temp, 'run');
  fs.mkdirSync(runDir);
  fs.copyFileSync(fixture('evidence-index.json'), path.join(runDir, 'evidence-index.json'));
  fs.copyFileSync(fixture('claim-ledger.json'), path.join(runDir, 'claim-ledger.json'));
  fs.copyFileSync(fixture('metrics-ledger.json'), path.join(runDir, 'metrics-ledger.json'));
  fs.copyFileSync(path.join(preparedDir, 'normalized-corpus.jsonl'), path.join(runDir, 'normalized-corpus.jsonl'));
  // 来源索引现在是必需产物：prepare_corpus 产出它，validate_run 会真的打开它
  fs.copyFileSync(path.join(preparedDir, 'source-index.json'), path.join(runDir, 'source-index.json'));
  fs.writeFileSync(path.join(runDir, 'report.md'), '# Report\n\n作者回复 2/5；成员回复 1/5；一次性互动 2/5。\n');
  run('render_report.mjs', [fixture('report-data.json'), path.join(runDir, 'report.html')]);
  run('validate_run.mjs', [runDir]);

  // Also verify validate_run.mjs passes with non-full (partial) source-index/2.1.0
  fs.copyFileSync(path.join(temp, 'out-partial', 'source-index.json'), path.join(runDir, 'source-index.json'));
  run('validate_run.mjs', [runDir]);
  fs.copyFileSync(path.join(preparedDir, 'source-index.json'), path.join(runDir, 'source-index.json'));

  const goodEvidence = JSON.parse(fs.readFileSync(path.join(runDir, 'evidence-index.json'), 'utf8'));
  const badSource = structuredClone(goodEvidence);
  badSource.entries[0].source_id = 'invented:source';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(badSource));
  run('validate_run.mjs', [runDir], 1);

  const badLocator = structuredClone(goodEvidence);
  badLocator.entries[0].locator = 'wrong-locator';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(badLocator));
  run('validate_run.mjs', [runDir], 1);

  const paraphrased = structuredClone(goodEvidence);
  paraphrased.entries[0].text = '用户既追求轻量，又要求完全不损失稳定性。';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(paraphrased));
  run('validate_run.mjs', [runDir], 1);

  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(goodEvidence));

  const badMetrics = JSON.parse(fs.readFileSync(path.join(runDir, 'metrics-ledger.json'), 'utf8'));
  badMetrics.metrics[2].numerator = 3;
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(badMetrics));
  const metricFailure = run('validate_run.mjs', [runDir], 1);
  if (!metricFailure.stderr.includes('partition interaction-type')) throw new Error('metric partition inconsistency was not diagnosed');
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), fs.readFileSync(fixture('metrics-ledger.json'), 'utf8'));

  // Local report assembly & offline contract tests (zero dependency on planners-report-kit)
  const { CANONICAL_WATERMARK, assembleReport, validateReportHtml } = await import('./lib/report-assembly.mjs');
  const renderedHtmlPath = path.join(runDir, 'report.html');
  const goodHtml = fs.readFileSync(renderedHtmlPath, 'utf8');
  if (!goodHtml.includes(CANONICAL_WATERMARK)) {
    throw new Error(`rendered report.html missing canonical watermark ${CANONICAL_WATERMARK}`);
  }

  // Unresolved placeholder & external dependency must refuse writing disk in render_report.mjs
  const baseData = JSON.parse(fs.readFileSync(fixture('report-data.json'), 'utf8'));
  const unresolvedData = structuredClone(baseData);
  unresolvedData.placeholders.REPORT_DECK = 'Broken {{UNRESOLVED_KEY}}';
  const unresolvedDataPath = path.join(temp, 'unresolved-report-data.json');
  const neverWrittenUnresolved = path.join(temp, 'never-written-unresolved.html');
  fs.writeFileSync(unresolvedDataPath, JSON.stringify(unresolvedData));
  const unresolvedRes = run('render_report.mjs', [unresolvedDataPath, neverWrittenUnresolved], 1);
  if (fs.existsSync(neverWrittenUnresolved)) throw new Error('render_report.mjs wrote file despite unresolved placeholder');
  if (!unresolvedRes.stderr.includes('UNRESOLVED_KEY')) throw new Error('render_report.mjs did not report UNRESOLVED_KEY');

  const externalData = structuredClone(baseData);
  externalData.placeholders.LIMITATIONS = '<script src="https://cdn.example.com/x.js"></script>';
  const externalDataPath = path.join(temp, 'external-report-data.json');
  const neverWrittenExternal = path.join(temp, 'never-written-external.html');
  fs.writeFileSync(externalDataPath, JSON.stringify(externalData));
  run('render_report.mjs', [externalDataPath, neverWrittenExternal], 1);
  if (fs.existsSync(neverWrittenExternal)) throw new Error('render_report.mjs wrote file despite external dependency');

  // validate_run.mjs must reject every offline contract violation in report.html
  const offlineMutations = [
    ['external_script', h => h.replace('</body>', '<script src="https://cdn.example.com/x.js"></script></body>')],
    ['external_stylesheet', h => h.replace('</body>', '<link rel="stylesheet" href="https://cdn.example.com/x.css"></body>')],
    ['css_import', h => h.replace('</style>', '@import url("https://cdn.example.com/font.css");</style>')],
    ['css_url', h => h.replace('</style>', '@font-face{src:url(https://fonts.example.com/x.woff2)}</style>')],
    ['external_iframe', h => h.replace('</body>', '<iframe src="https://cdn.example.com/frame"></iframe></body>')],
    ['missing_watermark', h => h.replaceAll(CANONICAL_WATERMARK, '某某人')],
    ['missing_print_style', h => h.replace(/@media\s+print\{[^}]*?(?:\{[^}]*\}[^}]*?)*\}/g, '')],
    ['unresolved_placeholders', h => h.replace('</body>', '{{LEFTOVER}}</body>')],
    ['missing_required_marker', h => h.replaceAll('nav-toggle', 'nav-removed')],
  ];
  for (const [expectedCode, mutate] of offlineMutations) {
    fs.writeFileSync(renderedHtmlPath, mutate(goodHtml));
    const res = run('validate_run.mjs', [runDir], 1);
    if (!res.stderr.includes(expectedCode)) {
      throw new Error(`validate_run.mjs did not catch ${expectedCode}; stderr=${res.stderr}`);
    }
  }
  fs.writeFileSync(renderedHtmlPath, goodHtml);
  run('validate_run.mjs', [runDir]);

  // Direct seam tests: fallback watermark injection, $ literal preservation, --require, suspiciously_small
  const noSlotRes = assembleReport({
    frameHtml: '<!doctype html><html><head><style>@media print{}</style></head><body><main id="answer">{{REPORT_CONTENT}}</main></body></html>',
    contentHtml: '<p>Price $$100 &amp; $&amp;</p>',
  });
  if (!noSlotRes.valid || !noSlotRes.html.includes(CANONICAL_WATERMARK) || !noSlotRes.html.includes('Price $$100')) {
    throw new Error('assembleReport fallback watermark or literal $ handling failed');
  }
  const smallRes = validateReportHtml(noSlotRes.html, { requires: ['id="answer"', 'missing-marker'] });
  if (smallRes.valid || !smallRes.errors.some(e => e.code === 'missing_required_marker')) {
    throw new Error('validateReportHtml did not flag missing_required_marker');
  }
  if (!smallRes.warnings.some(w => w.code === 'suspiciously_small')) {
    throw new Error('validateReportHtml did not warn suspiciously_small for < 800 byte HTML');
  }
  const smallPassingRes = validateReportHtml(noSlotRes.html, { requires: ['id="answer"'] });
  if (!smallPassingRes.valid || !smallPassingRes.warnings.some(w => w.code === 'suspiciously_small')) {
    throw new Error('validateReportHtml should pass valid=true with suspiciously_small warning when marker exists');
  }

  console.log('PASS QualiBox pipeline (prepare, corpus traceability, evidence, render, unified validation, metric rejection, offline HTML contract)');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

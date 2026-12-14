import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runQualiCli } from './quali.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const FIXTURES = path.join(ROOT, 'evals', 'fixtures');

function makeTempDir(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function setupQualiRun(baseDir) {
  const workDir = path.join(baseDir, 'run');
  fs.mkdirSync(workDir, { recursive: true });
  const csvPath = path.join(baseDir, 'comments.csv');
  fs.writeFileSync(
    csvPath,
    'id,author,group,text\n'
      + 'c1,u1,BrandA,"质量不错，物流也很快。"\n'
      + 'c2,u2,BrandA,"包装细致，但是价格有点贵。"\n'
      + 'c3,u3,BrandB,"味道不错，会复购。"\n',
    'utf8',
  );
  const cfgPath = path.join(baseDir, 'corpus-config.json');
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      datasets: [
        {
          source_id: 'src-comments',
          path: 'comments.csv',
          provenance: 'source',
          role: '用户评论原始样本',
          text_fields: ['text'],
          locator_fields: ['id'],
          actor_field: 'author',
          group_field: 'group',
          evidence_role: 'consumer_spontaneous',
        },
      ],
    }, null, 2),
    'utf8',
  );
  return { cfgPath, workDir };
}

function createFakeCliOnlyModulesHome(baseDir, realFactCheckDir) {
  const fakeHome = path.join(baseDir, 'fake-modules');
  const fakeFc = path.join(fakeHome, 'planners-fact-check');
  fs.mkdirSync(path.join(fakeFc, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(fakeFc, 'SKILL.md'), '# mock cli-only planners-fact-check\n', 'utf8');
  const realCli = path.join(realFactCheckDir, 'scripts', 'fact-check.mjs');
  // Proxy CLI script without api.mjs sibling -> forces transparent CLI fallback
  fs.writeFileSync(
    path.join(fakeFc, 'scripts', 'fact-check.mjs'),
    `#!/usr/bin/env node\nimport { main } from ${JSON.stringify(new URL(`file://${realCli}`).href)};\nawait main();\n`,
    'utf8',
  );
  return fakeHome;
}

test('quali-box fact-check-client uses in-process ESM by default and transparently falls back to CLI on PLANNERS_FORCE_CLI=1 or absent api.mjs', async () => {
  const { invokeFactCheck, resolveFactCheckCli } = await import('./lib/fact-check-client.mjs');
  const tmp = makeTempDir('quali-fc-client-');
  try {
    const realCli = resolveFactCheckCli();
    const realFcDir = path.resolve(path.dirname(realCli), '..');

    const idxA = path.join(tmp, 'a', 'source-index.json');
    const esmRes = await invokeFactCheck(['ledger', 'init', idxA, '--source-root', '.']);
    assert.equal(esmRes.status, 0);
    assert.equal(esmRes.transport, 'esm', 'default invocation must use in-process ESM transport');

    const idxB = path.join(tmp, 'b', 'source-index.json');
    const forcedCliRes = await invokeFactCheck(['ledger', 'init', idxB, '--source-root', '.'], {
      env: { ...process.env, PLANNERS_FORCE_CLI: '1' },
    });
    assert.equal(forcedCliRes.status, 0);
    assert.equal(forcedCliRes.transport, 'cli', 'PLANNERS_FORCE_CLI=1 must use CLI subprocess fallback');
    assert.equal(fs.readFileSync(idxA, 'utf8'), fs.readFileSync(idxB, 'utf8'));

    // Absent api.mjs fallback
    const fakeHome = createFakeCliOnlyModulesHome(tmp, realFcDir);
    const idxC = path.join(tmp, 'c', 'source-index.json');
    const absentApiRes = await invokeFactCheck(['ledger', 'init', idxC, '--source-root', '.'], {
      env: { ...process.env, PLANNERS_MODULES_HOME: fakeHome, PLANNERS_FORCE_CLI: '' },
    });
    assert.equal(absentApiRes.status, 0, `absent api.mjs fallback failed: ${absentApiRes.stderr}`);
    assert.equal(absentApiRes.transport, 'cli', 'absent api.mjs must transparently fall back to CLI');
    assert.equal(fs.readFileSync(idxA, 'utf8'), fs.readFileSync(idxC, 'utf8'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('quali-box ingest produces identical source-index.json and stdout under ESM mode (0 subprocesses) vs PLANNERS_FORCE_CLI=1', async () => {
  const { getFactCheckStats, resetFactCheckStats } = await import('./lib/fact-check-client.mjs');
  const tmpA = makeTempDir('quali-ingest-esm-');
  const tmpB = makeTempDir('quali-ingest-cli-');
  const origForce = process.env.PLANNERS_FORCE_CLI;
  try {
    const runA = setupQualiRun(tmpA);
    delete process.env.PLANNERS_FORCE_CLI;
    resetFactCheckStats();
    const resEsm = await runQualiCli(['ingest', runA.cfgPath, runA.workDir]);
    assert.equal(resEsm.code, 0, `ESM ingest failed: ${resEsm.stderr}`);
    const esmStats = getFactCheckStats();
    assert.ok(esmStats.esm >= 2, `expected >= 2 ESM calls during ingest, got ${JSON.stringify(esmStats)}`);
    assert.equal(esmStats.cli, 0, `expected 0 CLI subprocess spawns in ESM mode, got ${JSON.stringify(esmStats)}`);

    const runB = setupQualiRun(tmpB);
    process.env.PLANNERS_FORCE_CLI = '1';
    resetFactCheckStats();
    const resCli = await runQualiCli(['ingest', runB.cfgPath, runB.workDir]);
    assert.equal(resCli.code, 0, `CLI ingest failed: ${resCli.stderr}`);
    const cliStats = getFactCheckStats();
    assert.equal(cliStats.esm, 0, `expected 0 ESM calls when PLANNERS_FORCE_CLI=1, got ${JSON.stringify(cliStats)}`);
    assert.ok(cliStats.cli >= 2, `expected >= 2 CLI calls when PLANNERS_FORCE_CLI=1, got ${JSON.stringify(cliStats)}`);

    const outA = JSON.parse(resEsm.stdout);
    const outB = JSON.parse(resCli.stdout);
    assert.equal(outA.corpus_sha256, outB.corpus_sha256);
    assert.equal(outA.total_records, outB.total_records);
    assert.equal(outA.registered_sources, outB.registered_sources);

    const siA = JSON.parse(fs.readFileSync(path.join(runA.workDir, 'source-index.json'), 'utf8'));
    const siB = JSON.parse(fs.readFileSync(path.join(runB.workDir, 'source-index.json'), 'utf8'));
    assert.equal(siA.contract_version, 'source-index/4.0.0');
    assert.equal(siB.contract_version, 'source-index/4.0.0');
    assert.equal(siA.sources.length, siB.sources.length);
    assert.equal(siA.sources[0].origin.sha256, siB.sources[0].origin.sha256);
    assert.equal(siA.sources[0].audit_layer.sha256, siB.sources[0].audit_layer.sha256);
  } finally {
    if (origForce === undefined) delete process.env.PLANNERS_FORCE_CLI;
    else process.env.PLANNERS_FORCE_CLI = origForce;
    fs.rmSync(tmpA, { recursive: true, force: true });
    fs.rmSync(tmpB, { recursive: true, force: true });
  }
});

test('quali-box check + verified_analysis handoff behaves identically under ESM mode vs PLANNERS_FORCE_CLI=1', async () => {
  const runFixtureCheck = async (forceCli) => {
    const dir = makeTempDir(forceCli ? 'quali-chk-cli-' : 'quali-chk-esm-');
    const runDir = path.join(dir, 'run');
    fs.mkdirSync(runDir, { recursive: true });
    const origForce = process.env.PLANNERS_FORCE_CLI;
    try {
      if (forceCli) process.env.PLANNERS_FORCE_CLI = '1';
      else delete process.env.PLANNERS_FORCE_CLI;

      fs.copyFileSync(path.join(FIXTURES, 'corpus-sample.csv'), path.join(dir, 'corpus-sample.csv'));
      const rawCfg = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'corpus-config.json'), 'utf8'));
      rawCfg.datasets[0].path = 'corpus-sample.csv';
      const cfgPath = path.join(dir, 'corpus-config.json');
      fs.writeFileSync(cfgPath, JSON.stringify(rawCfg, null, 2));

      const ing = await runQualiCli(['ingest', cfgPath, runDir]);
      assert.equal(ing.code, 0, ing.stderr);

      for (const f of ['evidence-index.json', 'claim-ledger.json', 'metrics-ledger.json', 'report-spec.json']) {
        fs.copyFileSync(path.join(FIXTURES, f), path.join(runDir, f));
      }
      const ren = await runQualiCli(['render', runDir]);
      assert.equal(ren.code, 0, ren.stderr);

      const chk = await runQualiCli(['check', runDir]);
      assert.equal(chk.code, 0, `check failed (forceCli=${forceCli}):\n${chk.stderr}\n${chk.stdout}`);
      return JSON.parse(chk.stdout);
    } finally {
      if (origForce === undefined) delete process.env.PLANNERS_FORCE_CLI;
      else process.env.PLANNERS_FORCE_CLI = origForce;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  const esmPayload = await runFixtureCheck(false);
  const cliPayload = await runFixtureCheck(true);
  assert.equal(esmPayload.valid, true);
  assert.equal(cliPayload.valid, true);
  assert.deepEqual(esmPayload.stats, cliPayload.stats);
  assert.equal(esmPayload.handoff.registered, true);
  assert.equal(cliPayload.handoff.registered, true);
  assert.equal(esmPayload.handoff.provenance, cliPayload.handoff.provenance);
  assert.equal(esmPayload.handoff.source_id, cliPayload.handoff.source_id);
});

test('quali-box read_excel.py reads only selected sheet on demand with unified 1-based --header-row and --meta-only support', async () => {
  const { spawnSync } = await import('node:child_process');
  const readExcelPy = path.join(ROOT, 'scripts', 'lib', 'read_excel.py');
  const tmp = makeTempDir('quali-excel-ondemand-');
  try {
    const xlsxPath = path.join(tmp, 'multi20.xlsx');
    const py = spawnSync('python3', ['-c', `
import openpyxl
wb = openpyxl.Workbook()
wb.remove(wb.active)
for s in range(1, 21):
    ws = wb.create_sheet(title=f"Tab_{s}")
    ws.append([f"Banner {s}"])
    ws.append(["Meta"])
    ws.append([])
    ws.append(["id", "author", "text", "brand"])
    for r in range(1, 201):
        ws.append([f"s{s}_r{r}", f"u{r}", f"评论 {s}-{r} 但是价格偏高", "BrandA"])
wb.save(${JSON.stringify(xlsxPath)})
wb.close()
`], { encoding: 'utf8' });
    assert.equal(py.status, 0, py.stderr);

    // 0-based --header-row 0 MUST be rejected with exit code 2
    const badHeader = spawnSync('python3', [readExcelPy, xlsxPath, '--sheets', '["Tab_20"]', '--header-row', '0'], { encoding: 'utf8' });
    assert.equal(badHeader.status, 2);

    // On-demand single sheet via --sheet alias OR --sheets with 1-based --header-row 4
    const single = spawnSync('python3', [readExcelPy, xlsxPath, '--sheet', 'Tab_20', '--header-row', '4'], { encoding: 'utf8' });
    assert.equal(single.status, 0, `single-sheet read failed: ${single.stderr}`);
    const parsed = JSON.parse(single.stdout);
    assert.equal(parsed.sheets.length, 1);
    assert.equal(parsed.sheets[0].name, 'Tab_20');
    assert.equal(parsed.sheets[0].header_row, 4);
    assert.equal(parsed.sheets[0].rows.length, 200);
    assert.equal(parsed.sheets[0].rows[0].__logical_row, 5);
    assert.equal(parsed.sheets[0].rows[0].id, 's20_r1');

    // --meta-only returns all sheet names without materializing all rows
    const meta = spawnSync('python3', [readExcelPy, xlsxPath, '--meta-only', '--header-row', '4'], { encoding: 'utf8' });
    assert.equal(meta.status, 0, `meta-only failed: ${meta.stderr}`);
    const metaParsed = JSON.parse(meta.stdout);
    assert.equal(metaParsed.sheets.length, 20);
    assert.equal(metaParsed.sheets[19].name, 'Tab_20');
    assert.deepEqual(metaParsed.sheets[19].headers, ['id', 'author', 'text', 'brand']);
    assert.deepEqual(metaParsed.sheets[19].rows, []);

    // End-to-end quali ingest using single sheet + 1-based header_row: 4
    const cfgPath = path.join(tmp, 'cfg.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      datasets: [{
        source_id: 'src-xl',
        path: 'multi20.xlsx',
        sheet: 'Tab_20',
        header_row: 4,
        provenance: 'source',
        role: '多表 Excel 抽表',
        text_fields: ['text'],
        locator_fields: ['id'],
        actor_field: 'author',
        group_field: 'brand',
      }],
    }, null, 2));
    const runDir = path.join(tmp, 'out');
    const ing = await runQualiCli(['ingest', cfgPath, runDir]);
    assert.equal(ing.code, 0, ing.stderr);
    const ingOut = JSON.parse(ing.stdout);
    assert.equal(ingOut.total_records, 200);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('quali-box corpus search hoists regex compilation outside per-record loop with identical match semantics and zero lastIndex leak', async () => {
  const { CONTRASTIVE_RE, NEGATION_RE, runCorpusCommand } = await import('./lib/corpus-core.mjs');
  const tmp = makeTempDir('quali-regex-hoist-');
  try {
    const corpusPath = path.join(tmp, 'corpus.jsonl');
    const lines = [];
    for (let i = 0; i < 200; i += 1) {
      lines.push(JSON.stringify({
        record_id: `r_${i}`,
        source_id: 's1',
        dataset_id: 'd1',
        text: i % 2 === 0
          ? `记录 ${i}：本来很期待，但是质量不如预期，不会再买。`
          : `记录 ${i}：普通反馈，物流正常。`,
        context: '',
      }));
    }
    fs.writeFileSync(corpusPath, `${lines.join('\n')}\n`, 'utf8');

    const OrigRegExp = globalThis.RegExp;
    let regExpConstructions = 0;
    globalThis.RegExp = new Proxy(OrigRegExp, {
      construct(target, argArray, newTarget) {
        regExpConstructions += 1;
        return Reflect.construct(target, argArray, newTarget);
      },
    });
    let res1;
    let res2;
    try {
      res1 = await runCorpusCommand([
        'search', corpusPath, '--contrastive', '--negation', '--regex', '期待|质量', '--limit', '0',
      ]);
      res2 = await runCorpusCommand([
        'search', corpusPath, '--contrastive', '--negation', '--regex', '期待|质量', '--limit', '0',
      ]);
    } finally {
      globalThis.RegExp = OrigRegExp;
    }

    assert.equal(res1.code, 0);
    assert.equal(res2.code, 0);
    const p1 = JSON.parse(res1.stdout);
    const p2 = JSON.parse(res2.stdout);
    assert.equal(p1.total_matches, 100);
    assert.deepEqual(p1.matches, p2.matches, 'repeated searches must return identical results');
    assert.equal(CONTRASTIVE_RE.lastIndex, 0, 'CONTRASTIVE_RE.lastIndex must be clean after search');
    assert.equal(NEGATION_RE.lastIndex, 0, 'NEGATION_RE.lastIndex must be clean after search');
    assert.ok(
      regExpConstructions <= 4,
      `expected O(1) RegExp compilations across 400 record scans (<=4), got ${regExpConstructions}`,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('quali-box ingest registers repaired_from audit_layer.artifacts natively in a single atomic ledger register --json-stdin call without post-batch re-stamp backdoor', async () => {
  const { getFactCheckStats, invokeFactCheck, resetFactCheckStats } = await import('./lib/fact-check-client.mjs');
  const { validateRepairedLineageInSourceIndex } = await import('./lib/repaired-lineage.mjs');
  const tmp = makeTempDir('quali-repaired-native-');
  const origForce = process.env.PLANNERS_FORCE_CLI;
  try {
    delete process.env.PLANNERS_FORCE_CLI;
    fs.mkdirSync(path.join(tmp, 'raw'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'work'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'raw', 'dirty.tsv'), 'id\tauthor\ttext\n1\tu1\t很好\nid\tauthor\ttext\n2\tu2\t一般\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'work', 'clean.tsv'), 'id\tauthor\ttext\n1\tu1\t很好\n2\tu2\t一般\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'work', 'repair.py'), '#!/usr/bin/env python3\nprint("dedup stitched header")\n', 'utf8');
    const logPath = path.join(tmp, 'work', 'repair-log.md');
    fs.writeFileSync(logPath, '# Repair Log\n\n- Removed duplicate stitched header at line 3.\n', 'utf8');

    const cfgPath = path.join(tmp, 'corpus-config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({
      datasets: [
        {
          source_id: 'src-repaired',
          path: 'work/clean.tsv',
          format: 'tsv',
          provenance: 'source',
          role: '修复后评论语料',
          text_fields: ['text'],
          locator_fields: ['id'],
          actor_field: 'author',
          repaired_from: {
            path: 'raw/dirty.tsv',
            script: 'work/repair.py',
            log: 'work/repair-log.md',
            summary: '去重拼接表头',
          },
        },
      ],
    }, null, 2), 'utf8');

    const outDir = path.join(tmp, 'run-esm');
    resetFactCheckStats();
    const res = await runQualiCli(['ingest', cfgPath, outDir, '--strict-files']);
    assert.equal(res.code, 0, `repaired_from ingest failed: ${res.stderr}`);
    const stats = getFactCheckStats();
    assert.deepEqual(
      stats,
      { esm: 2, cli: 0 },
      `repaired_from ingest must invoke fact-check exactly twice (init + atomic register --json-stdin --stamp) with zero post-batch overwrite/re-stamp, got ${JSON.stringify(stats)}`,
    );

    const siPath = path.join(outDir, 'source-index.json');
    const valClean = await invokeFactCheck(['ledger', 'validate', siPath, '--strict-files']);
    assert.equal(valClean.status, 0, `fact-check validate failed on native repaired_from entry: ${valClean.stdout}`);

    const siDoc = JSON.parse(fs.readFileSync(siPath, 'utf8'));
    assert.equal(siDoc.contract_version, 'source-index/4.0.0');
    const entry = siDoc.sources[0];
    assert.equal(entry.audit_layer.artifacts.length, 3);
    assert.equal(entry.audit_layer.artifacts.find((a) => a.role === 'repair_log')?.non_empty, true);
    assert.equal(entry.meta?.repaired_from?.summary, '去重拼接表头');

    // Tampering with repair-log.md is caught generically by fact-check (artifact_hash_mismatch) AND specifically by repaired-lineage (repaired_log_hash_mismatch)
    fs.appendFileSync(logPath, '\n- tampered\n', 'utf8');
    const valTampered = await invokeFactCheck(['ledger', 'validate', siPath, '--strict-files']);
    assert.notEqual(valTampered.status, 0, 'fact-check validate --strict-files must reject tampered repair-log.md');
    assert.ok(valTampered.json?.errors?.some((e) => e.code === 'artifact_hash_mismatch'));
    const repTampered = validateRepairedLineageInSourceIndex(siDoc, siPath);
    assert.ok(repTampered.errors.some((e) => e.code === 'repaired_log_hash_mismatch'));
  } finally {
    if (origForce === undefined) delete process.env.PLANNERS_FORCE_CLI;
    else process.env.PLANNERS_FORCE_CLI = origForce;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

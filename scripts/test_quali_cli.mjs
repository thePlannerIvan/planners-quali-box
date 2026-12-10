#!/usr/bin/env node
/**
 * Black-box CLI contract & behavior tests for `scripts/quali.mjs` (ingest + corpus toolkit).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { moduleScript } from './lib/planners-modules.mjs';
import { validateMetrics } from './validation-core.mjs';
import { runQualiCli } from './quali.mjs';
import { CliExit } from './lib/cli-args.mjs';
import { invokeFactCheck } from './lib/fact-check-client.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const QUALI_CLI = path.join(ROOT, 'scripts', 'quali.mjs');
const FACT_CHECK_CLI = moduleScript('planners-fact-check', 'scripts/fact-check.mjs');

function runCliSubprocess(args, { cwd = ROOT, env = process.env, input = undefined } = {}) {
  return spawnSync(process.execPath, [QUALI_CLI, ...args], {
    cwd,
    env,
    input,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

async function runCli(args, { cwd = ROOT, env = process.env, input = undefined } = {}) {
  if (env !== process.env || input !== undefined) {
    return runCliSubprocess(args, { cwd, env, input });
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

// ---------------------------------------------------------------------------
// Slice 1: Root & subcommand --help + strict argument parsing + legacy retirement
// ---------------------------------------------------------------------------

test('legacy disconnected Python scripts are completely retired', async () => {
  for (const retired of [
    'scripts/preprocess_comments.py',
    'scripts/extract_wordfreq.py',
    'scripts/phase1_analyze.py',
    'scripts/deepen.py',
    'scripts/requirements-ogilvy.txt',
  ]) {
    assert.equal(fs.existsSync(path.join(ROOT, retired)), false, `${retired} should be removed`);
  }
});

test('--help exits 0 at root, ingest, corpus, and every corpus subcommand', async () => {
  const helpPaths = [
    ['--help'],
    ['-h'],
    ['ingest', '--help'],
    ['corpus', '--help'],
    ['corpus', 'profile', '--help'],
    ['corpus', 'sample', '--help'],
    ['corpus', 'search', '--help'],
    ['corpus', 'group', '--help'],
    ['corpus', 'aggregate', '--help'],
  ];
  for (const args of helpPaths) {
    const res = await runCli(args);
    assert.equal(res.status, 0, `expected exit 0 for quali ${args.join(' ')}, got ${res.status}: ${res.stderr}`);
    assert.match(res.stdout, /用法|Usage/i, `expected usage text for quali ${args.join(' ')}`);
  }
});

test('strict arg parser rejects unknown commands, unknown flags, and legacy --scope', async () => {
  assert.equal(runCliSubprocess(['--help']).status, 0);
  const badCmd = runCliSubprocess(['unknown-cmd']);
  assert.equal(badCmd.status, 2);
  assert.match(badCmd.stderr, /未知命令/);

  const badCorpusSub = await runCli(['corpus', 'cluster-magic']);
  assert.equal(badCorpusSub.status, 2);
  assert.match(badCorpusSub.stderr, /未知 corpus 子命令/);

  const unknownFlag = await runCli(['ingest', '--nonexistent-flag', 'a.json', 'out']);
  assert.equal(unknownFlag.status, 2);
  assert.match(unknownFlag.stderr, /未知参数/);

  const legacyScope = await runCli(['ingest', 'a.json', 'out', '--scope', 'all']);
  assert.equal(legacyScope.status, 2);
  assert.match(legacyScope.stderr, /--read-scope.*--gap-scope/);
});

// ---------------------------------------------------------------------------
// Slice 2: ingest (CSV embedded newlines, TSV, JSON, JSONL, XLSX, unread/excluded, read_scope/gap_scope)
// ---------------------------------------------------------------------------

test('ingest handles RFC-4180 CSV with embedded newlines, maps all canonical fields, separates record_id from source_id, and passes fact-check ledger validate', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-ingest-csv-'));
  t.after(() => rmDir(dir));

  const csvContent = [
    '\uFEFFid,user,role,parent,thread,time,likes,brand,note,body',
    'c-01,Alice,consumer_spontaneous,,t-1,2026-01-10T09:00:00Z,1.2万,BrandA,首发测评,"第一行很轻\n第二行但是鞋底偏硬，说""太滑了"""',
    'c-02,Bob,consumer_spontaneous,c-01,t-1,2026-01-10T10:30:00Z,"1,250",BrandA,首发测评,"同感！\r\n雨天不敢穿"',
    'c-03,BrandA_Official,brand_official,,t-2,2026-01-11T08:00:00Z,85,BrandA,官方发帖,"全新防滑大底上线"',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'comments.csv'), csvContent, 'utf8');

  const configPath = path.join(dir, 'corpus-config.json');
  fs.writeFileSync(configPath, JSON.stringify({
    datasets: [{
      dataset_id: 'social-comments',
      path: 'comments.csv',
      format: 'csv',
      provenance: 'source',
      role: '社媒原始评论',
      text_fields: ['body'],
      locator_fields: ['id'],
      actor_field: 'user',
      identity_status: 'inferred',
      evidence_role_field: 'role',
      parent_field: 'parent',
      thread_field: 'thread',
      timestamp_field: 'time',
      engagement_field: 'likes',
      group_field: 'brand',
      context_fields: ['note'],
    }],
  }, null, 2));

  const outDir = path.join(dir, 'out');
  const res = await runCli(['ingest', configPath, outDir]);
  assert.equal(res.status, 0, `ingest failed: ${res.stderr}`);
  const summary = JSON.parse(res.stdout);
  assert.equal(summary.ok, true);
  assert.equal(summary.total_records, 3);

  const lines = fs.readFileSync(path.join(outDir, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 3, 'logical records must equal 3 despite embedded newlines (6 physical lines)');
  const records = lines.map(JSON.parse);

  assert.equal(records[0].record_id, 'social-comments__c-01');
  assert.equal(records[0].source_id, 'social-comments');
  assert.equal(records[0].dataset_id, 'social-comments');
  assert.equal(records[0].locator, 'c-01');
  assert.equal(records[0].actor_identity, 'Alice');
  assert.equal(records[0].identity_status, 'inferred');
  assert.equal(records[0].evidence_role, 'consumer_spontaneous');
  assert.equal(records[0].parent_id, null);
  assert.equal(records[0].thread_id, 't-1');
  assert.equal(records[0].timestamp, '2026-01-10T09:00:00Z');
  assert.equal(records[0].engagement, 12000);
  assert.equal(records[0].group, 'BrandA');
  assert.equal(records[0].context, '首发测评');
  assert.equal(records[0].text, '第一行很轻\n第二行但是鞋底偏硬，说"太滑了"');
  assert.equal(typeof records[0].raw_meta, 'object');

  assert.equal(records[1].record_id, 'social-comments__c-02');
  assert.equal(records[1].parent_id, 'c-01');
  assert.equal(records[1].engagement, 1250);
  assert.match(records[1].text, /同感！\r?\n雨天不敢穿/);

  const idxPath = path.join(outDir, 'source-index.json');
  const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  assert.equal(idx.contract_version, 'source-index/3.0.0');
  assert.match(idx.index_sha256, /^[a-f0-9]{64}$/);
  assert.equal(idx.sources[0].coverage.counts.logical_records, 3);
  assert.ok(idx.sources[0].coverage.counts.physical_lines > 3, 'physical_lines must exceed logical_records');

  const val = await runFactCheck(['ledger', 'validate', idxPath, '--strict-files']);
  assert.equal(val.status, 0, `fact-check ledger validate failed:\n${val.stdout}\n${val.stderr}`);
  const valJson = JSON.parse(val.stdout);
  assert.equal(valJson.valid, true);
  assert.equal(valJson.errors.length, 0);
  assert.equal(valJson.warnings.length, 0);
});

test('ingest supports TSV, nested JSON, and JSONL in one batch and enforces JSON locator_fields', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-ingest-multi-'));
  t.after(() => rmDir(dir));

  // TSV with mid-field inch quote (15" screen) that must NOT break quoting
  fs.writeFileSync(path.join(dir, 'survey.tsv'), [
    'qid\tuser\tanswer\tgroup',
    'q1\tU1\t我喜欢 15" 大屏但太重\tLaptopA',
    'q2\tU2\t续航不错\tLaptopB',
  ].join('\n'), 'utf8');

  // Nested JSON
  fs.writeFileSync(path.join(dir, 'nested.json'), JSON.stringify({
    posts: [
      {
        post_id: 'p1',
        title: '夏季测评',
        comments: [
          { cid: 'm1', author: 'Carol', text: '虽然便宜但质感一般' },
          { cid: 'm2', author: 'Dave', text: '本来冲颜值买的结果很实用' },
        ],
      },
    ],
  }), 'utf8');

  // JSONL
  fs.writeFileSync(path.join(dir, 'logs.jsonl'), [
    JSON.stringify({ id: 'l1', speaker: 'Eve', content: '以前很爱买，现在觉得贵了', brand: 'BrandX' }),
    '',
    JSON.stringify({ id: 'l2', speaker: 'Frank', content: '客服响应挺快', brand: 'BrandX' }),
  ].join('\n') + '\n', 'utf8');

  const cfgPath = path.join(dir, 'multi.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    provenance: 'source',
    datasets: [
      {
        dataset_id: 'tsv-open',
        path: 'survey.tsv',
        text_fields: ['answer'],
        locator_fields: ['qid'],
        actor_field: 'user',
        group_field: 'group',
        evidence_role: 'survey_open_ended',
      },
      {
        dataset_id: 'json-posts',
        path: 'nested.json',
        record_path: 'posts[].comments[]',
        text_fields: ['text'],
        locator_fields: ['post_id', 'cid'],
        actor_field: 'author',
        context_fields: ['title'],
        evidence_role: 'consumer_spontaneous',
      },
      {
        dataset_id: 'jsonl-notes',
        path: 'logs.jsonl',
        text_fields: ['content'],
        locator_fields: ['id'],
        actor_field: 'speaker',
        group_field: 'brand',
        evidence_role: 'interview_excerpt',
      },
    ],
  }, null, 2));

  const outDir = path.join(dir, 'out');
  const res = await runCli(['ingest', cfgPath, outDir]);
  assert.equal(res.status, 0, `multi ingest failed: ${res.stderr}`);
  const records = fs.readFileSync(path.join(outDir, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(records.length, 6);
  assert.equal(records[0].text, '我喜欢 15" 大屏但太重');
  assert.equal(records[2].record_id, 'json-posts__p1-m1');
  assert.equal(records[2].context, '夏季测评');
  assert.equal(records[4].record_id, 'jsonl-notes__l1');
  assert.equal(records[4].group, 'BrandX');

  const val = await runFactCheck(['ledger', 'validate', path.join(outDir, 'source-index.json'), '--strict-files']);
  assert.equal(val.status, 0, val.stdout + val.stderr);

  // Nested JSON without locator_fields and without allow_positional_locator must fail
  const badJsonCfg = path.join(dir, 'bad-json.json');
  fs.writeFileSync(badJsonCfg, JSON.stringify({
    provenance: 'source',
    datasets: [{ dataset_id: 'bad-json', path: 'nested.json', record_path: 'posts[].comments[]', text_fields: ['text'] }],
  }));
  const badRes = await runCli(['ingest', badJsonCfg, path.join(dir, 'out-bad')]);
  assert.equal(badRes.status, 1);
  assert.match(badRes.stderr, /locator_fields|allow_positional_locator/);
});

test('ingest reads multi-sheet .xlsx with embedded cell newlines and gives crisp 1-line install hint when openpyxl is missing', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-ingest-xlsx-'));
  t.after(() => rmDir(dir));

  const xlsxPath = path.join(dir, 'multi_sheet.xlsx');
  const pyMake = spawnSync('python3', ['-c', `
import openpyxl, sys
wb = openpyxl.Workbook()
ws1 = wb.active
ws1.title = "Notes"
ws1.append(["id", "author", "text", "brand"])
ws1.append(["n1", "Alice", "第一行体验\\n第二行反思", "BrandA"])
ws1.append(["n2", "Bob", "价格涨了但品质没升", "BrandB"])
ws2 = wb.create_sheet("Replies")
ws2.append(["id", "author", "text", "brand"])
ws2.append(["r1", "Carol", "同意楼上观点", "BrandA"])
wb.save(sys.argv[1])
`, xlsxPath], { encoding: 'utf8' });
  assert.equal(pyMake.status, 0, `failed to create test xlsx: ${pyMake.stderr}`);

  const cfgPath = path.join(dir, 'xlsx-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [{
      dataset_id: 'xhs-workbook',
      path: 'multi_sheet.xlsx',
      provenance: 'source',
      role: '多工作表小红书语料',
      text_fields: ['text'],
      locator_fields: ['id'],
      actor_field: 'author',
      group_field: 'brand',
      evidence_role: 'consumer_spontaneous',
    }],
  }, null, 2));

  const outDir = path.join(dir, 'out');
  const res = await runCli(['ingest', cfgPath, outDir]);
  assert.equal(res.status, 0, `xlsx ingest failed: ${res.stderr}`);
  const records = fs.readFileSync(path.join(outDir, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(records.length, 3);
  assert.equal(records[0].record_id, 'xhs-workbook__Notes__n1');
  assert.equal(records[0].text, '第一行体验\n第二行反思');
  assert.equal(records[2].record_id, 'xhs-workbook__Replies__r1');
  assert.equal(records[2].source_id, 'xhs-workbook');

  const val = await runFactCheck(['ledger', 'validate', path.join(outDir, 'source-index.json'), '--strict-files']);
  assert.equal(val.status, 0, val.stdout + val.stderr);

  // Test graceful missing-openpyxl error with a real python wrapper using -S (disables site-packages)
  const noSiteShim = path.join(dir, 'python-no-openpyxl.sh');
  fs.writeFileSync(noSiteShim, '#!/bin/sh\nexec python3 -S "$@"\n', { mode: 0o755 });
  const missRes = await runCli(['ingest', cfgPath, path.join(dir, 'out-miss')], {
    env: { ...process.env, PLANNERS_PYTHON: noSiteShim },
  });
  assert.equal(missRes.status, 1);
  assert.match(missRes.stderr, /pip install openpyxl/);
});

test('ingest skips disk reads for unread/excluded datasets (no audit_layer_unbound), separates read_scope vs gap_scope, and passes fact-check ledger validate', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-ingest-coverage-'));
  t.after(() => rmDir(dir));

  fs.writeFileSync(path.join(dir, 'sampled.csv'), 'id,user,text\ns1,U1,采样到的第一条评论\ns2,U2,采样到的第二条评论\n', 'utf8');

  // Note: unread.pdf and excluded.csv intentionally DO NOT EXIST on disk!
  const cfgPath = path.join(dir, 'coverage-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [
      {
        dataset_id: 'sampled-comments',
        path: 'sampled.csv',
        provenance: 'source',
        role: '抽样评论集',
        text_fields: ['text'],
        locator_fields: ['id'],
        actor_field: 'user',
        evidence_role: 'consumer_spontaneous',
        coverage_status: 'sampled',
        read_scope: '按热度分层抽样前 2 条',
        gap_scope: '低互动长尾 98 条未抽样',
        coverage_reason: '首轮校准控制样本规模',
        impact_if_incomplete: '低赞沉默用户比例不可外推',
      },
      {
        dataset_id: 'unread-deck',
        path: 'does-not-exist-unread.pdf',
        coverage_status: 'unread',
        gap_scope: '整份未读行业扫描 PDF',
        coverage_reason: '扫描件暂未完成 OCR',
        impact_if_incomplete: '缺少线下渠道对比语境',
      },
      {
        dataset_id: 'excluded-ads',
        path: 'does-not-exist-excluded.csv',
        coverage_status: 'excluded',
        gap_scope: '全部 300 条硬广投放文案',
        coverage_reason: '非消费者自发表达，与研究目标无关',
        impact_if_incomplete: '不反映品牌官方付费创意话术',
      },
    ],
  }, null, 2));

  const outDir = path.join(dir, 'out');
  const res = await runCli(['ingest', cfgPath, outDir]);
  assert.equal(res.status, 0, `coverage ingest failed: ${res.stderr}`);

  const records = fs.readFileSync(path.join(outDir, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(records.length, 2, 'unread and excluded datasets must emit zero corpus records');

  const idxPath = path.join(outDir, 'source-index.json');
  const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  assert.equal(idx.sources.length, 3);
  const sampledSrc = idx.sources.find(s => s.source_id === 'sampled-comments');
  const unreadSrc = idx.sources.find(s => s.source_id === 'unread-deck');
  const excludedSrc = idx.sources.find(s => s.source_id === 'excluded-ads');
  assert.equal(sampledSrc.coverage.read_scope, '按热度分层抽样前 2 条');
  assert.equal(unreadSrc.origin.sha256, null);
  assert.equal(excludedSrc.origin.sha256, null);
  assert.equal(idx.blind_spots.length, 3);
  assert.equal(idx.blind_spots.find(b => b.source_id === 'sampled-comments').gap_scope, '低互动长尾 98 条未抽样');

  const val = await runFactCheck(['ledger', 'validate', idxPath, '--strict-files']);
  assert.equal(val.status, 0, `ledger validate failed:\n${val.stdout}\n${val.stderr}`);
  const valJson = JSON.parse(val.stdout);
  assert.equal(valJson.valid, true);
  assert.equal(valJson.errors.length, 0);
  assert.equal(valJson.warnings.length, 0);

  // CLI --read-scope + --gap-scope + --reason + --impact overrides for partial dataset
  const cliPartialCfg = path.join(dir, 'cli-partial.json');
  fs.writeFileSync(cliPartialCfg, JSON.stringify({
    datasets: [{
      dataset_id: 'cli-sampled',
      path: 'sampled.csv',
      provenance: 'source',
      text_fields: ['text'],
      locator_fields: ['id'],
      coverage_status: 'partial',
    }],
  }));
  const cliOut = path.join(dir, 'out-cli');
  const cliRes = await runCli([
    'ingest', cliPartialCfg, cliOut,
    '--read-scope', '仅读取前 2 行',
    '--gap-scope', '第 3 行之后截断未读',
    '--reason', '先导测试截断',
    '--impact', '尾部样本未知',
  ]);
  assert.equal(cliRes.status, 0, cliRes.stderr);
  const cliIdx = JSON.parse(fs.readFileSync(path.join(cliOut, 'source-index.json'), 'utf8'));
  assert.equal(cliIdx.sources[0].coverage.read_scope, '仅读取前 2 行');
  assert.equal(cliIdx.blind_spots[0].gap_scope, '第 3 行之后截断未读');

  // Invalid source_id with colon or slash must be rejected
  const badIdCfg = path.join(dir, 'bad-id.json');
  fs.writeFileSync(badIdCfg, JSON.stringify({
    datasets: [{ dataset_id: 'bad:id/here', path: 'sampled.csv', provenance: 'source', text_fields: ['text'] }],
  }));
  const badIdRes = await runCli(['ingest', badIdCfg, path.join(dir, 'out-bad-id')]);
  assert.equal(badIdRes.status, 1);
  assert.match(badIdRes.stderr, /source_id/);
});

// ---------------------------------------------------------------------------
// Slice 3: corpus profile (small exact check + 10,000-record large corpus <2s & burst detection)
// ---------------------------------------------------------------------------

test('corpus profile computes exact distributions, time span, actor concentration, duplicates, and template bursts', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-profile-small-'));
  t.after(() => rmDir(dir));

  const corpusPath = path.join(dir, 'normalized-corpus.jsonl');
  const records = [
    { record_id: 'ds1__r1', source_id: 'ds1', dataset_id: 'ds1', locator: 'r1', actor_identity: 'Alice', identity_status: 'verified', evidence_role: 'consumer_spontaneous', timestamp: '2026-01-01T10:00:00Z', engagement: 50, group: 'BrandA', text: '鞋子非常轻便透气，夏天跑步很舒服', context: '测评A' },
    { record_id: 'ds1__r2', source_id: 'ds1', dataset_id: 'ds1', locator: 'r2', actor_identity: 'Alice', identity_status: 'verified', evidence_role: 'consumer_spontaneous', timestamp: '2026-01-05T10:00:00Z', engagement: 20, group: 'BrandA', text: '鞋子非常轻便透气，夏天跑步很舒服', context: '测评A' },
    { record_id: 'ds1__r3', source_id: 'ds1', dataset_id: 'ds1', locator: 'r3', actor_identity: 'Bot1', identity_status: 'unknown', evidence_role: 'commercial_promo', timestamp: '2026-01-06T12:00:00Z', engagement: 1, group: 'BrandB', text: '【福利】限时99元领券，加微信号 10001 马上发货！', context: '推广' },
    { record_id: 'ds1__r4', source_id: 'ds1', dataset_id: 'ds1', locator: 'r4', actor_identity: 'Bot2', identity_status: 'unknown', evidence_role: 'commercial_promo', timestamp: '2026-01-06T12:01:00Z', engagement: 1, group: 'BrandB', text: '【福利】限时99元领券，加微信号 20002 马上发货！', context: '推广' },
    { record_id: 'ds1__r5', source_id: 'ds1', dataset_id: 'ds1', locator: 'r5', actor_identity: 'Bot3', identity_status: 'unknown', evidence_role: 'commercial_promo', timestamp: '2026-01-06T12:02:00Z', engagement: 1, group: 'BrandB', text: '【福利】限时99元领券，加微信号 30003 马上发货！', context: '推广' },
    { record_id: 'ds1__r6', source_id: 'ds1', dataset_id: 'ds1', locator: 'r6', actor_identity: 'Carol', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', timestamp: '2026-01-10T15:00:00Z', engagement: 5, group: 'BrandA', text: '', context: '空评论' },
    { record_id: 'ds2__r7', source_id: 'ds2', dataset_id: 'ds2', locator: 'r7', actor_identity: 'Dave', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', timestamp: '2026-01-12T08:00:00Z', engagement: 120, group: 'BrandB', text: '这双跑鞋中底缓震衰减太快了，跑了五十公里就明显塌陷', context: '长测' },
    { record_id: 'ds2__r8', source_id: 'ds2', dataset_id: 'ds2', locator: 'r8', actor_identity: 'Eve', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', timestamp: '2026-01-13T08:00:00Z', engagement: 15, group: 'BrandB', text: '这双跑鞋中底缓震衰减太快了，跑了五十公里就明显塌陷啦', context: '长测' },
  ];
  fs.writeFileSync(corpusPath, records.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const outPath = path.join(dir, 'profile.json');
  const res = await runCli(['corpus', 'profile', corpusPath, '--out', outPath]);
  assert.equal(res.status, 0, `corpus profile failed: ${res.stderr}`);
  const receipt = JSON.parse(res.stdout);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.out_path, outPath);

  const prof = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  assert.equal(prof.total_records, 8);
  assert.equal(prof.empty_text_count, 1);
  assert.equal(prof.non_empty_records, 7);
  assert.equal(prof.text_length.min, 0);
  assert.ok(prof.text_length.median > 0);
  assert.ok(prof.text_length.p90 >= prof.text_length.median);
  assert.equal(prof.text_length.max, 28);
  assert.equal(prof.time_span.earliest, '2026-01-01T10:00:00.000Z');
  assert.equal(prof.time_span.latest, '2026-01-13T08:00:00.000Z');

  assert.equal(prof.breakdowns.by_dataset.find((b) => b.key === 'ds1').count, 6);
  assert.equal(prof.breakdowns.by_dataset.find((b) => b.key === 'ds2').count, 2);
  assert.equal(prof.breakdowns.by_group.find((b) => b.key === 'BrandB').count, 5);
  assert.equal(prof.breakdowns.by_evidence_role.find((b) => b.key === 'commercial_promo').count, 3);

  assert.equal(prof.actor_concentration.top_actors[0].actor_identity, 'Alice');
  assert.equal(prof.actor_concentration.top_actors[0].count, 2);
  assert.deepEqual(prof.actor_concentration.top_actors[0].sample_record_ids, ['ds1__r1', 'ds1__r2']);

  assert.equal(prof.duplicates.exact_duplicate_count, 1);
  assert.equal(prof.duplicates.exact_duplicate_groups, 1);
  assert.ok(prof.duplicates.template_bursts.some((b) => b.count === 3 && b.sample_record_ids.includes('ds1__r3')));
  assert.ok(prof.duplicates.near_duplicate_clusters.some((c) => c.sample_record_ids.includes('ds2__r7') && c.sample_record_ids.includes('ds2__r8')));
});

test('corpus profile processes 10,000-record synthetic large corpus in <2s and detects bot bursts and duplicates', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-profile-10k-'));
  t.after(() => rmDir(dir));

  const corpusPath = path.join(dir, 'large-10k.jsonl');
  const lines = [];
  const brands = ['BrandA', 'BrandB', 'BrandC', 'BrandD'];
  const scenes = ['晨跑通勤', '半马比赛', '雨天湿滑', '健身房训练', '日常逛街', '长途旅行'];
  const pros = ['脚感弹软', '鞋面透气', '包裹贴合', '配色耐看', '性价比高', '防滑扎实'];
  const cons = ['鞋带容易松', '后跟略磨脚', '尺码偏小半码', '价格涨太快', '客服回复慢', '鞋垫太薄'];

  // 200 exact bot duplicates
  for (let i = 0; i < 200; i += 1) {
    lines.push(JSON.stringify({
      record_id: `big__exact-${i}`,
      source_id: 'big',
      dataset_id: 'big',
      locator: `exact-${i}`,
      actor_identity: i < 120 ? 'SpamMaster' : `BotExact${i % 20}`,
      identity_status: 'unknown',
      evidence_role: 'consumer_spontaneous',
      timestamp: `2026-02-01T10:${String(i % 60).padStart(2, '0')}:00Z`,
      engagement: 0,
      group: 'BrandA',
      text: '真不错超级推荐闭眼冲冲冲！！！',
      context: '促销贴',
    }));
  }

  // 150 template burst records with varying numbers/handles
  for (let i = 0; i < 150; i += 1) {
    lines.push(JSON.stringify({
      record_id: `big__tpl-${i}`,
      source_id: 'big',
      dataset_id: 'big',
      locator: `tpl-${i}`,
      actor_identity: `PromoAcc${i % 30}`,
      identity_status: 'unknown',
      evidence_role: 'commercial_promo',
      timestamp: `2026-02-02T11:${String(i % 60).padStart(2, '0')}:00Z`,
      engagement: 2,
      group: 'BrandB',
      text: `【限时补贴】内部隐藏券立减${80 + (i % 50)}元，私信 @客服${1000 + i} 领取口令${90000 + i}！`,
      context: '引流帖',
    }));
  }

  // 40 fuzzy near-duplicate records
  for (let i = 0; i < 40; i += 1) {
    lines.push(JSON.stringify({
      record_id: `big__near-${i}`,
      source_id: 'big',
      dataset_id: 'big',
      locator: `near-${i}`,
      actor_identity: `NearUser${i}`,
      identity_status: 'unknown',
      evidence_role: 'consumer_spontaneous',
      timestamp: '2026-02-05T09:00:00Z',
      engagement: 5,
      group: 'BrandC',
      text: `穿了三个月感觉这双鞋的鞋底抓地力在瓷砖上真的很一般，每次下雨进地铁站都差点滑倒${['啊', '呢', '呀', '！', '。'][i % 5]}${i % 2 === 0 ? '慎买' : '小心'}`,
      context: '测评',
    }));
  }

  // 9,610 unique records
  for (let i = 0; i < 9610; i += 1) {
    const b = brands[i % brands.length];
    const s = scenes[i % scenes.length];
    const p = pros[(i * 7) % pros.length];
    const c = cons[(i * 13) % cons.length];
    lines.push(JSON.stringify({
      record_id: `big__u-${i}`,
      source_id: 'big',
      dataset_id: 'big',
      locator: `u-${i}`,
      actor_identity: `User${i % 2500}`,
      identity_status: 'unknown',
      evidence_role: i % 10 === 0 ? 'brand_official' : 'consumer_spontaneous',
      timestamp: `2026-02-${String(1 + (i % 28)).padStart(2, '0')}T12:00:00Z`,
      engagement: (i * 17) % 500,
      group: b,
      text: `第${i}位用户实测${b}在${s}表现：优点是${p}，但是${c}，对比第${(i * 3) % 97}代改进${(i % 9) + 1}分。`,
      context: s,
    }));
  }
  fs.writeFileSync(corpusPath, lines.join('\n') + '\n', 'utf8');

  const t0 = Date.now();
  const res = await runCli(['corpus', 'profile', corpusPath]);
  const elapsedMs = Date.now() - t0;

  assert.equal(res.status, 0, `10k profile failed: ${res.stderr}`);
  assert.ok(elapsedMs < 2000, `10,000-record corpus profile took ${elapsedMs}ms; must complete in <2000ms`);

  const prof = JSON.parse(res.stdout);
  assert.equal(prof.total_records, 10000);
  assert.equal(prof.actor_concentration.top_actors[0].actor_identity, 'SpamMaster');
  assert.equal(prof.actor_concentration.top_actors[0].count, 120);
  assert.ok(prof.duplicates.exact_duplicate_count >= 199);
  assert.ok(prof.duplicates.template_bursts.some((b) => b.count >= 150), 'must detect 150-item template burst');
  assert.ok(prof.duplicates.template_bursts.some((b) => b.count >= 200), 'must detect 200-item exact spam burst');
  assert.ok(
    prof.duplicates.near_duplicate_clusters.some((c) => c.count >= 30)
    || prof.duplicates.template_bursts.some((b) => b.kind === 'near_duplicate' && b.count >= 30),
    'must detect fuzzy near-duplicate cluster',
  );
});

// ---------------------------------------------------------------------------
// Slice 4: corpus sample (stratified, extremes, tail, boundary, random — deterministic seeded)
// ---------------------------------------------------------------------------

test('corpus sample supports stratified, extremes, tail, boundary, and random with deterministic seed and full record_id preservation', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-sample-'));
  t.after(() => rmDir(dir));

  const corpusPath = path.join(dir, 'corpus.jsonl');
  const records = [];
  // 20 BrandA high/mid engagement, some duplicates
  for (let i = 0; i < 20; i += 1) {
    records.push({
      record_id: `ds__a-${i}`,
      source_id: 'ds',
      dataset_id: 'ds',
      locator: `a-${i}`,
      actor_identity: i < 5 ? 'LoudUser' : `UserA${i}`,
      identity_status: 'unknown',
      evidence_role: 'consumer_spontaneous',
      timestamp: `2026-01-${String(1 + i).padStart(2, '0')}T10:00:00Z`,
      engagement: i === 0 ? 5000 : (i === 1 ? 3000 : 100 + i * 5),
      group: 'BrandA',
      text: i < 5 ? '大热爆款推荐买买买' : `品牌A日常体验反馈第${i}条`,
      context: `主题A-${i}`,
    });
  }
  // 8 BrandB mixed
  for (let i = 0; i < 8; i += 1) {
    records.push({
      record_id: `ds__b-${i}`,
      source_id: 'ds',
      dataset_id: 'ds',
      locator: `b-${i}`,
      actor_identity: `UserB${i}`,
      identity_status: 'unknown',
      evidence_role: 'consumer_spontaneous',
      timestamp: `2026-02-${String(1 + i).padStart(2, '0')}T10:00:00Z`,
      engagement: i === 0 ? 0 : i * 2,
      group: 'BrandB',
      text: i === 0 ? '本来冲着轻量买的，结果鞋底开胶反而更糟心' : (i === 1 ? '并不是宣传的那样防滑，以前很信任现在有点失望' : `品牌B低赞独特观察${i}，细节做工还可以`),
      context: `主题B-${i}`,
    });
  }
  // 2 BrandC minority
  for (let i = 0; i < 2; i += 1) {
    records.push({
      record_id: `ds__c-${i}`,
      source_id: 'ds',
      dataset_id: 'ds',
      locator: `c-${i}`,
      actor_identity: `RareUser${i}`,
      identity_status: 'verified',
      evidence_role: 'consumer_spontaneous',
      timestamp: `2026-03-${String(10 + i).padStart(2, '0')}T10:00:00Z`,
      engagement: 0,
      group: 'BrandC',
      text: `小众品牌C深度长评${i}：虽然几乎没人讨论但是缓震调校非常克制且耐久度超出预期`.repeat(i === 1 ? 3 : 1),
      context: `小众笔记-${i}`,
    });
  }
  fs.writeFileSync(corpusPath, records.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  // 1. Stratified deterministic with --out sample.jsonl
  const out1 = path.join(dir, 'strat1.jsonl');
  const out2 = path.join(dir, 'strat2.jsonl');
  const outDiff = path.join(dir, 'strat-diff.jsonl');
  const s1 = await runCli(['corpus', 'sample', corpusPath, '--strategy', 'stratified', '--by', 'group', '--n', '6', '--seed', '7', '--out', out1]);
  const s2 = await runCli(['corpus', 'sample', corpusPath, '--strategy', 'stratified', '--by', 'group', '--n', '6', '--seed', '7', '--out', out2]);
  const sDiff = await runCli(['corpus', 'sample', corpusPath, '--strategy', 'stratified', '--by', 'group', '--n', '6', '--seed', '99', '--out', outDiff]);
  assert.equal(s1.status, 0, s1.stderr);
  assert.equal(s2.status, 0, s2.stderr);
  assert.equal(sDiff.status, 0, sDiff.stderr);

  const stratLines1 = fs.readFileSync(out1, 'utf8').trim().split('\n').map(JSON.parse);
  const stratLines2 = fs.readFileSync(out2, 'utf8').trim().split('\n').map(JSON.parse);
  const stratLinesDiff = fs.readFileSync(outDiff, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(stratLines1.length, 6);
  assert.deepEqual(stratLines1.map((r) => r.record_id), stratLines2.map((r) => r.record_id), 'same seed must be identical');
  assert.notDeepEqual(stratLines1.map((r) => r.record_id), stratLinesDiff.map((r) => r.record_id), 'different seed should differ');
  assert.equal(new Set(stratLines1.map((r) => r.record_id)).size, 6, 'zero duplicate record_ids');
  const sampledGroups = new Set(stratLines1.map((r) => r.group));
  assert.ok(sampledGroups.has('BrandA') && sampledGroups.has('BrandB') && sampledGroups.has('BrandC'), 'minority stratum BrandC must be represented');
  assert.ok(stratLines1.every((r) => typeof r.context === 'string' && r.context.length > 0 && r.source_id === 'ds'));

  // 2. Extremes
  const extRes = await runCli(['corpus', 'sample', corpusPath, '--strategy', 'extremes', '--n', '4', '--seed', '42']);
  assert.equal(extRes.status, 0, extRes.stderr);
  const extJson = JSON.parse(extRes.stdout);
  assert.equal(extJson.records.length, 4);
  const extIds = new Set(extJson.records.map((r) => r.record_id));
  assert.ok(extIds.has('ds__a-0'), 'extremes must include highest engagement record');
  assert.ok(extJson.records.some((r) => r.engagement === 0), 'extremes must include lowest engagement record');

  // 3. Tail (prioritizes low engagement + rare actors + unique text over high-engagement duplicates)
  const tailRes = await runCli(['corpus', 'sample', corpusPath, '--strategy', 'tail', '--n', '5', '--seed', '42']);
  assert.equal(tailRes.status, 0, tailRes.stderr);
  const tailJson = JSON.parse(tailRes.stdout);
  assert.equal(tailJson.records.length, 5);
  assert.ok(!tailJson.records.some((r) => r.record_id === 'ds__a-0'), 'tail should not pick top viral post');
  assert.ok(tailJson.records.some((r) => r.group === 'BrandC' || r.engagement === 0), 'tail should surface quiet/minority voices');

  // 4. Boundary (surfaces contrastive / negation / edge-length / edge-time candidates)
  const bndRes = await runCli(['corpus', 'sample', corpusPath, '--strategy', 'boundary', '--n', '5', '--seed', '42']);
  assert.equal(bndRes.status, 0, bndRes.stderr);
  const bndJson = JSON.parse(bndRes.stdout);
  assert.equal(bndJson.records.length, 5);
  const bndIds = new Set(bndJson.records.map((r) => r.record_id));
  assert.ok(bndIds.has('ds__b-0') || bndIds.has('ds__b-1') || bndIds.has('ds__c-1'), 'boundary must surface contrastive/negation/edge records');

  // 5. Random determinism & invalid strategy rejection
  const r1 = await runCli(['corpus', 'sample', corpusPath, '--strategy', 'random', '--n', '5', '--seed', '123']);
  const r2 = await runCli(['corpus', 'sample', corpusPath, '--strategy', 'random', '--n', '5', '--seed', '123']);
  assert.equal(r1.status, 0, r1.stderr);
  assert.deepEqual(JSON.parse(r1.stdout).records.map((r) => r.record_id), JSON.parse(r2.stdout).records.map((r) => r.record_id));

  const badStrat = await runCli(['corpus', 'sample', corpusPath, '--strategy', 'magic', '--n', '5']);
  assert.equal(badStrat.status, 2);
});

// ---------------------------------------------------------------------------
// Slice 5: corpus search (query, regex, contrastive, negation, exclude, metadata filters)
// ---------------------------------------------------------------------------

test('corpus search supports keyword, regex, contrastive tension cues, negation, exclude, metadata filters, and matched snippets', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-search-'));
  t.after(() => rmDir(dir));

  const corpusPath = path.join(dir, 'search-corpus.jsonl');
  const records = [
    { record_id: 'ds1__s1', source_id: 'ds1', dataset_id: 'ds1', locator: 's1', actor_identity: 'A1', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '鞋子很轻但是雨天特别滑，根本不敢跑快', context: '测评1' },
    { record_id: 'ds1__s2', source_id: 'ds1', dataset_id: 'ds1', locator: 's2', actor_identity: 'A2', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '虽然定价高但穿着非常省力，以前穿别的牌子现在只穿这双', context: '测评2' },
    { record_id: 'ds1__s3', source_id: 'ds1', dataset_id: 'ds1', locator: 's3', actor_identity: 'A3', identity_status: 'verified', evidence_role: 'brand_official', group: 'BrandA', text: '全新氮气缓震科技，轻盈回弹一步到位', context: '官方宣发' },
    { record_id: 'ds2__s4', source_id: 'ds2', dataset_id: 'ds2', locator: 's4', actor_identity: 'B1', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandB', text: 'I used to buy BrandA, now I wear BrandB instead; however sizing runs narrow.', context: 'EN review' },
    { record_id: 'ds2__s5', source_id: 'ds2', dataset_id: 'ds2', locator: 's5', actor_identity: 'B2', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandB', text: '本来以为很耐磨，结果跑了两次就起毛，反而比旧款差', context: '长测' },
    { record_id: 'ds2__s6', source_id: 'ds2', dataset_id: 'ds2', locator: 's6', actor_identity: 'B3', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandB', text: '并不是宣传的那样透气，夏天穿太闷了', context: '差评' },
  ];
  fs.writeFileSync(corpusPath, records.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  // 1. Built-in --contrastive matcher (vital for TBWA & Levi-Strauss)
  const conRes = await runCli(['corpus', 'search', corpusPath, '--contrastive']);
  assert.equal(conRes.status, 0, conRes.stderr);
  const conJson = JSON.parse(conRes.stdout);
  assert.equal(conJson.total_matches, 4);
  const conIds = conJson.matches.map((m) => m.record_id);
  assert.deepEqual(conIds, ['ds1__s1', 'ds1__s2', 'ds2__s4', 'ds2__s5']);
  for (const m of conJson.matches) {
    assert.ok(m.record_id && m.source_id && m.actor_identity && m.context && m.text);
    assert.ok(Array.isArray(m.matched_snippets) && m.matched_snippets.length >= 1);
  }

  // 2. --contrastive + --dataset + --role + --limit
  const scopedRes = await runCli(['corpus', 'search', corpusPath, '--contrastive', '--dataset', 'ds1', '--role', 'consumer_spontaneous', '--limit', '1']);
  assert.equal(scopedRes.status, 0, scopedRes.stderr);
  const scopedJson = JSON.parse(scopedRes.stdout);
  assert.equal(scopedJson.total_matches, 2);
  assert.equal(scopedJson.returned, 1);
  assert.equal(scopedJson.matches[0].record_id, 'ds1__s1');

  // 3. --query + --exclude
  const qRes = await runCli(['corpus', 'search', corpusPath, '--query', '轻', '--exclude', '氮气']);
  assert.equal(qRes.status, 0, qRes.stderr);
  const qJson = JSON.parse(qRes.stdout);
  assert.deepEqual(qJson.matches.map((m) => m.record_id), ['ds1__s1']);

  // 4. --regex + invalid regex error
  const rxRes = await runCli(['corpus', 'search', corpusPath, '--regex', '起毛|透气']);
  assert.equal(rxRes.status, 0, rxRes.stderr);
  assert.deepEqual(JSON.parse(rxRes.stdout).matches.map((m) => m.record_id), ['ds2__s5', 'ds2__s6']);

  const badRx = await runCli(['corpus', 'search', corpusPath, '--regex', '[unclosed']);
  assert.equal(badRx.status, 2);
  assert.match(badRx.stderr, /正则/);

  // 5. --negation
  const negRes = await runCli(['corpus', 'search', corpusPath, '--negation']);
  assert.equal(negRes.status, 0, negRes.stderr);
  const negIds = JSON.parse(negRes.stdout).matches.map((m) => m.record_id);
  assert.ok(negIds.includes('ds2__s6'));
  assert.ok(!negIds.includes('ds1__s3'));
});

// ---------------------------------------------------------------------------
// Slice 6: corpus group (--by actor timelines & --by thread reply chains)
// ---------------------------------------------------------------------------

test('corpus group builds chronological actor timelines (Brand Relationship) and reply chains with member-to-member depth (Brand Community)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-group-'));
  t.after(() => rmDir(dir));

  const corpusPath = path.join(dir, 'group-corpus.jsonl');
  const records = [
    // Out-of-order Alice timeline (3 events across 90 days)
    { record_id: 'rel__e3', source_id: 'rel', dataset_id: 'rel', locator: 'e3', actor_identity: 'Alice', identity_status: 'verified', evidence_role: 'consumer_spontaneous', timestamp: '2026-04-01T10:00:00Z', group: 'BrandA', text: '售后爽快换新，又重拾信任了', context: '复购回访' },
    { record_id: 'rel__e1', source_id: 'rel', dataset_id: 'rel', locator: 'e1', actor_identity: 'Alice', identity_status: 'verified', evidence_role: 'consumer_spontaneous', timestamp: '2026-01-01T10:00:00Z', group: 'BrandA', text: '第一次入坑非常惊艳', context: '初次购买' },
    { record_id: 'rel__e2', source_id: 'rel', dataset_id: 'rel', locator: 'e2', actor_identity: 'Alice', identity_status: 'verified', evidence_role: 'consumer_spontaneous', timestamp: '2026-02-15T10:00:00Z', group: 'BrandA', text: '鞋面开裂有点失望', context: '使用故障' },
    // Two anonymous unknown comments (must NOT be merged as one actor timeline)
    { record_id: 'rel__u1', source_id: 'rel', dataset_id: 'rel', locator: 'u1', actor_identity: 'unknown', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', timestamp: '2026-01-05T10:00:00Z', group: 'BrandA', text: '路过看看', context: '独立贴1' },
    { record_id: 'rel__u2', source_id: 'rel', dataset_id: 'rel', locator: 'u2', actor_identity: 'unknown', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', timestamp: '2026-01-06T10:00:00Z', group: 'BrandA', text: '挺好看的', context: '独立贴2' },
    // Deep community reply chain (depth 3, 2 member-to-member replies)
    { record_id: 'com__root', source_id: 'com', dataset_id: 'com', locator: 'root', actor_identity: 'BrandHost', identity_status: 'verified', evidence_role: 'brand_official', parent_id: null, thread_id: 'th-1', timestamp: '2026-03-01T09:00:00Z', group: 'BrandA', text: '周末十公里配速跑报名开始', context: '官方活动' },
    { record_id: 'com__c1', source_id: 'com', dataset_id: 'com', locator: 'c1', actor_identity: 'MemberA', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', parent_id: 'root', thread_id: 'th-1', timestamp: '2026-03-01T09:10:00Z', group: 'BrandA', text: '新手 630 配速能跟上吗？', context: '官方活动' },
    { record_id: 'com__c2', source_id: 'com', dataset_id: 'com', locator: 'c2', actor_identity: 'MemberB', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', parent_id: 'c1', thread_id: 'th-1', timestamp: '2026-03-01T09:15:00Z', group: 'BrandA', text: '完全可以！我带 630 兔队，放心来', context: '官方活动' },
    { record_id: 'com__c3', source_id: 'com', dataset_id: 'com', locator: 'c3', actor_identity: 'MemberA', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', parent_id: 'c2', thread_id: 'th-1', timestamp: '2026-03-01T09:20:00Z', group: 'BrandA', text: '太暖了，那我报名了！', context: '官方活动' },
    // Flat context fallback (no parent_id / thread_id)
    { record_id: 'com__f1', source_id: 'com', dataset_id: 'com', locator: 'f1', actor_identity: 'Flat1', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', timestamp: '2026-03-02T10:00:00Z', group: 'BrandA', text: '好看想买', context: '新品海报' },
    { record_id: 'com__f2', source_id: 'com', dataset_id: 'com', locator: 'f2', actor_identity: 'Flat2', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', timestamp: '2026-03-02T11:00:00Z', group: 'BrandA', text: '同感不错', context: '新品海报' },
  ];
  fs.writeFileSync(corpusPath, records.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  // 1. --by actor --min-size 2
  const actorRes = await runCli(['corpus', 'group', corpusPath, '--by', 'actor', '--min-size', '2']);
  assert.equal(actorRes.status, 0, actorRes.stderr);
  const actorJson = JSON.parse(actorRes.stdout);
  assert.equal(actorJson.skipped_unknown_records, 2);
  assert.equal(actorJson.groups.length, 2); // Alice (3) and MemberA (2)
  const alice = actorJson.groups.find((g) => g.actor_identity === 'Alice');
  assert.ok(alice);
  assert.equal(alice.event_count, 3);
  assert.equal(alice.time_span.duration_days, 90);
  assert.deepEqual(alice.record_ids, ['rel__e1', 'rel__e2', 'rel__e3']);
  assert.deepEqual(alice.timeline.map((e) => e.record_id), ['rel__e1', 'rel__e2', 'rel__e3']);

  // 2. --by thread --min-size 2
  const threadRes = await runCli(['corpus', 'group', corpusPath, '--by', 'thread', '--min-size', '2']);
  assert.equal(threadRes.status, 0, threadRes.stderr);
  const threadJson = JSON.parse(threadRes.stdout);
  const mainThread = threadJson.threads.find((th) => th.thread_id === 'th-1');
  assert.ok(mainThread, 'must reconstruct th-1 reply chain');
  assert.equal(mainThread.grouping_basis, 'reply_chain');
  assert.equal(mainThread.root_record_id, 'com__root');
  assert.equal(mainThread.message_count, 4);
  assert.equal(mainThread.unique_participants, 3);
  assert.equal(mainThread.max_depth, 3);
  assert.equal(mainThread.member_to_member_replies, 2);
  assert.equal(mainThread.has_member_to_member, true);
  assert.deepEqual(mainThread.record_ids, ['com__root', 'com__c1', 'com__c2', 'com__c3']);

  const flatThread = threadJson.threads.find((th) => th.thread_id === 'context:新品海报');
  assert.ok(flatThread, 'must fall back to context grouping when thread_id/parent_id absent');
  assert.equal(flatThread.grouping_basis, 'context_fallback');
  assert.equal(flatThread.max_depth, 0);
  assert.equal(flatThread.has_member_to_member, false);

  const badBy = await runCli(['corpus', 'group', corpusPath, '--by', 'invalid']);
  assert.equal(badBy.status, 2);
});

// ---------------------------------------------------------------------------
// Slice 7: corpus aggregate (single/multi-label, cross-tab, partition, metrics-ledger, unknown record_id guard)
// ---------------------------------------------------------------------------

test('corpus aggregate validates record_ids, computes single/multi-label counts, cross-tabs, mutually exclusive partitions, and updates metrics-ledger.json', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-agg-'));
  t.after(() => rmDir(dir));

  const corpusPath = path.join(dir, 'normalized-corpus.jsonl');
  const baseRecords = [
    { record_id: 'ds__r1', source_id: 'ds', dataset_id: 'ds', locator: 'r1', actor_identity: 'U1', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '很轻便' },
    { record_id: 'ds__r2', source_id: 'ds', dataset_id: 'ds', locator: 'r2', actor_identity: 'U2', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '轻盈好穿' },
    { record_id: 'ds__r3', source_id: 'ds', dataset_id: 'ds', locator: 'r3', actor_identity: 'U3', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '太贵了不划算' },
    { record_id: 'ds__r4', source_id: 'ds', dataset_id: 'ds', locator: 'r4', actor_identity: 'U4', evidence_role: 'consumer_spontaneous', group: 'BrandB', text: '轻量脚感棒' },
    { record_id: 'ds__r5', source_id: 'ds', dataset_id: 'ds', locator: 'r5', actor_identity: 'U5', evidence_role: 'consumer_spontaneous', group: 'BrandB', text: '性价比低涨价太快' },
  ];
  fs.writeFileSync(corpusPath, baseRecords.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  // 1. Single-label mutually exclusive + --cross group + --partition + --out metrics-ledger.json
  const singleCodedPath = path.join(dir, 'coded-single.jsonl');
  const singleCoded = [
    { record_id: 'ds__r1', code: 'lightweight' },
    { record_id: 'ds__r2', code: 'lightweight' },
    { record_id: 'ds__r3', code: 'price_barrier' },
    { record_id: 'ds__r4', code: 'lightweight' },
    { record_id: 'ds__r5', code: 'price_barrier' },
  ];
  fs.writeFileSync(singleCodedPath, singleCoded.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  // Pre-seed metrics-ledger.json with an unrelated metric to verify incremental merge
  const ledgerPath = path.join(dir, 'metrics-ledger.json');
  fs.writeFileSync(ledgerPath, JSON.stringify({
    schema_version: '1.0',
    metrics: [{
      metric_id: 'existing-custom',
      label: '既有手动指标',
      numerator: 1,
      denominator: 5,
      filter: 'manual test',
      generation: 'manual',
      report_tokens: ['1/5'],
    }],
  }, null, 2));

  const singleRes = await runCli([
    'corpus', 'aggregate', singleCodedPath,
    '--corpus', corpusPath,
    '--by', 'code',
    '--cross', 'group',
    '--partition', 'primary-theme',
    '--out', ledgerPath,
  ]);
  assert.equal(singleRes.status, 0, `single aggregate failed: ${singleRes.stderr}`);
  const singleJson = JSON.parse(singleRes.stdout);
  assert.equal(singleJson.ok, true);
  assert.equal(singleJson.is_multi_label, false);
  assert.equal(singleJson.denominator, 5);
  assert.equal(singleJson.partition_id, 'primary-theme');
  assert.equal(singleJson.partition_sum, 5);

  const lwCat = singleJson.categories.find((c) => c.label === 'lightweight');
  const prCat = singleJson.categories.find((c) => c.label === 'price_barrier');
  assert.equal(lwCat.count, 3);
  assert.equal(lwCat.percentage, 60);
  assert.deepEqual(lwCat.sample_record_ids, ['ds__r1', 'ds__r2', 'ds__r4']);
  assert.equal(prCat.count, 2);
  assert.equal(prCat.percentage, 40);

  // Cross-tab joined `group` from normalized-corpus.jsonl
  assert.equal(singleJson.cross_tab.field, 'group');
  assert.equal(singleJson.cross_tab.cells.BrandA.total, 3);
  assert.equal(singleJson.cross_tab.cells.BrandA.counts.lightweight.count, 2);
  assert.equal(singleJson.cross_tab.cells.BrandA.counts.price_barrier.count, 1);
  assert.equal(singleJson.cross_tab.cells.BrandB.total, 2);
  assert.equal(singleJson.cross_tab.cells.BrandB.counts.lightweight.count, 1);
  assert.equal(singleJson.cross_tab.cells.BrandB.counts.price_barrier.count, 1);

  // Emitted metrics-ledger.json preserves existing metric AND passes validateMetrics()!
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  assert.ok(ledger.metrics.some((m) => m.metric_id === 'existing-custom'), 'must preserve unrelated existing metrics');
  const partMetrics = ledger.metrics.filter((m) => m.partition_id === 'primary-theme');
  assert.equal(partMetrics.length, 2);
  assert.equal(partMetrics.reduce((s, m) => s + m.numerator, 0), 5);
  const validation = validateMetrics(ledger);
  assert.deepEqual(validation.failures, [], `emitted metrics-ledger failed validateMetrics: ${validation.failures.join('; ')}`);

  // 2. Multi-label coding succeeds without --partition and rejects --partition
  const multiCodedPath = path.join(dir, 'coded-multi.jsonl');
  const multiCoded = [
    { record_id: 'ds__r1', codes: ['lightweight', 'comfort', 'lightweight'] }, // duplicate label inside same record must dedup
    { record_id: 'ds__r2', codes: ['lightweight', 'grip'] },
    { record_id: 'ds__r3', codes: ['price'] },
    { record_id: 'ds__r4', codes: ['lightweight', 'comfort'] },
    { record_id: 'ds__r5', codes: ['price', 'grip'] },
  ];
  fs.writeFileSync(multiCodedPath, multiCoded.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const multiBadPart = await runCli([
    'corpus', 'aggregate', multiCodedPath,
    '--corpus', corpusPath,
    '--by', 'codes',
    '--partition', 'illegal-multi',
  ]);
  assert.equal(multiBadPart.status, 1);
  assert.match(multiBadPart.stderr, /互斥|multi|partition/i);

  const multiRes = await runCli([
    'corpus', 'aggregate', multiCodedPath,
    '--corpus', corpusPath,
    '--by', 'codes',
    '--out', ledgerPath,
  ]);
  assert.equal(multiRes.status, 0, multiRes.stderr);
  const multiJson = JSON.parse(multiRes.stdout);
  assert.equal(multiJson.is_multi_label, true);
  assert.equal(multiJson.denominator, 5);
  assert.equal(multiJson.categories.find((c) => c.label === 'lightweight').count, 3);
  assert.equal(multiJson.categories.find((c) => c.label === 'comfort').count, 2);

  const ledgerAfterMulti = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  const valAfterMulti = validateMetrics(ledgerAfterMulti);
  assert.deepEqual(valAfterMulti.failures, []);

  // 3. Unknown record_id in coded-corpus.jsonl MUST be rejected
  const unknownCodedPath = path.join(dir, 'coded-unknown.jsonl');
  fs.writeFileSync(unknownCodedPath, [
    JSON.stringify({ record_id: 'ds__r1', code: 'lightweight' }),
    JSON.stringify({ record_id: 'ds__INVENTED', code: 'price_barrier' }),
  ].join('\n') + '\n', 'utf8');
  const neverOut = path.join(dir, 'never-written-ledger.json');
  const unknownRes = await runCli(['corpus', 'aggregate', unknownCodedPath, '--corpus', corpusPath, '--by', 'code', '--out', neverOut]);
  assert.equal(unknownRes.status, 1);
  assert.match(unknownRes.stderr, /ds__INVENTED/);
  assert.equal(fs.existsSync(neverOut), false, 'must not write ledger when unknown record_id found');

  // 4. Duplicate record_id in coded-corpus.jsonl MUST be rejected
  const dupCodedPath = path.join(dir, 'coded-dup.jsonl');
  fs.writeFileSync(dupCodedPath, [
    JSON.stringify({ record_id: 'ds__r1', code: 'lightweight' }),
    JSON.stringify({ record_id: 'ds__r1', code: 'price_barrier' }),
  ].join('\n') + '\n', 'utf8');
  const dupRes = await runCli(['corpus', 'aggregate', dupCodedPath, '--corpus', corpusPath, '--by', 'code']);
  assert.equal(dupRes.status, 1);
  assert.match(dupRes.stderr, /重复.*ds__r1|duplicate.*ds__r1/i);
});

test('boolean flags before positionals do not swallow arguments, read_excel.py --help exits 0, and Chinese-label ingest-to-aggregate chain works end to end', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-e2e-chain-'));
  t.after(() => rmDir(dir));

  // read_excel.py --help exits 0
  const pyHelp = spawnSync('python3', [path.join(ROOT, 'scripts', 'lib', 'read_excel.py'), '--help'], { encoding: 'utf8' });
  assert.equal(pyHelp.status, 0, pyHelp.stderr);
  assert.match(pyHelp.stdout, /usage/i);

  fs.writeFileSync(path.join(dir, 'raw.csv'), [
    'id,user,brand,body',
    'r1,甲,品牌甲,"虽然很轻但鞋底太滑"',
    'r2,乙,品牌乙,"价格涨太快，性价比不高"',
    'r3,丙,品牌甲,"脚感柔软但是不够透气"',
  ].join('\n') + '\n', 'utf8');

  const cfgPath = path.join(dir, 'cfg.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [{
      dataset_id: 'cn-chain',
      path: 'raw.csv',
      provenance: 'source',
      text_fields: ['body'],
      locator_fields: ['id'],
      actor_field: 'user',
      group_field: 'brand',
      evidence_role: 'consumer_spontaneous',
    }],
  }));

  // Boolean --strict-files placed BEFORE positional args must not swallow cfgPath
  const outDir = path.join(dir, 'work');
  const ing = await runCli(['ingest', '--strict-files', cfgPath, outDir]);
  assert.equal(ing.status, 0, ing.stderr);

  const corpusPath = path.join(outDir, 'normalized-corpus.jsonl');
  // Boolean --contrastive placed BEFORE positional corpusPath must not swallow corpusPath
  const srch = await runCli(['corpus', 'search', '--contrastive', corpusPath]);
  assert.equal(srch.status, 0, srch.stderr);
  assert.equal(JSON.parse(srch.stdout).total_matches, 2);

  // Chinese labels aggregate + cross-tab
  const codedPath = path.join(dir, 'coded-cn.jsonl');
  fs.writeFileSync(codedPath, [
    JSON.stringify({ record_id: 'cn-chain__r1', theme: '防滑与透气短板' }),
    JSON.stringify({ record_id: 'cn-chain__r2', theme: '价格与性价比阻力' }),
    JSON.stringify({ record_id: 'cn-chain__r3', theme: '防滑与透气短板' }),
  ].join('\n') + '\n', 'utf8');

  const ledgerPath = path.join(outDir, 'metrics-ledger.json');
  const agg = await runCli(['corpus', 'aggregate', codedPath, '--corpus', corpusPath, '--by', 'theme', '--cross', 'group', '--partition', '核心主题', '--out', ledgerPath]);
  assert.equal(agg.status, 0, agg.stderr);
  const aggJson = JSON.parse(agg.stdout);
  assert.equal(aggJson.partition_sum, 3);
  assert.equal(aggJson.categories.find((c) => c.label === '防滑与透气短板').percentage, 66.7);
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  assert.deepEqual(validateMetrics(ledger).failures, []);
});

function rmDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}


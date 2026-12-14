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
    ['corpus', 'prepack', '--help'],
    ['corpus', 'expand', '--help'],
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
  assert.equal(idx.contract_version, 'source-index/4.0.0');
  assert.match(idx.index_sha256, /^[a-f0-9]{64}$/);
  assert.equal(idx.sources[0].meta.counts.logical_records, 3);
  assert.ok(idx.sources[0].meta.counts.physical_lines > 3, 'physical_lines must exceed logical_records');
  assert.equal(idx.sources[0].meta.role, '社媒原始评论');
  assert.equal(idx.sources[0].meta.kind, 'corpus');
  assert.ok(Array.isArray(idx.sources[0].meta.anchors) && idx.sources[0].meta.anchors.length >= 2);
  assert.equal(idx.sources[0].coverage.counts, undefined, 'passive counts must live under meta, not coverage');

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
    schema_version: '2.0',
    metrics: [{
      metric_id: 'existing-custom',
      label: '既有手动指标',
      numerator: 1,
      denominator: 5,
      percentage: 20,
      ratio: 0.2,
      filter: 'manual test',
      generation: 'manual',
      report_tokens: ['1/5', '20%'],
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

  // Emitted metrics-ledger.json preserves existing metric, materializes explicit percentage & ratio on every ratio metric, AND passes validateMetrics()!
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  assert.ok(ledger.metrics.some((m) => m.metric_id === 'existing-custom'), 'must preserve unrelated existing metrics');
  const partMetrics = ledger.metrics.filter((m) => m.partition_id === 'primary-theme');
  assert.equal(partMetrics.length, 2);
  assert.equal(partMetrics.reduce((s, m) => s + m.numerator, 0), 5);
  for (const m of ledger.metrics) {
    assert.equal(typeof m.percentage, 'number', `ratio metric ${m.metric_id} must materialize numeric percentage`);
    assert.equal(typeof m.ratio, 'number', `ratio metric ${m.metric_id} must materialize numeric ratio`);
  }
  const brandALw = ledger.metrics.find((m) => m.label === 'BrandA × lightweight');
  assert.equal(brandALw?.percentage, 66.7);
  assert.equal(brandALw?.ratio, 0.666667);

  const validation = validateMetrics(ledger);
  assert.deepEqual(validation.failures, [], `emitted metrics-ledger failed validateMetrics: ${validation.failures.join('; ')}`);

  // Omitting materialized percentage or mismatching ratio MUST fail validateMetrics
  const missingPctVal = validateMetrics({
    schema_version: '2.0',
    metrics: [{
      metric_id: 'no-pct',
      kind: 'ratio',
      label: '缺少物化百分比',
      numerator: 1,
      denominator: 3,
      filter: 'all',
      generation: 'manual',
      report_tokens: ['1/3'],
    }],
  });
  assert.ok(
    missingPctVal.errors.some((e) => e.code === 'metric_percentage_required'),
    `omitted percentage must fail with metric_percentage_required, got ${JSON.stringify(missingPctVal.errors)}`,
  );
  const badRatioVal = validateMetrics({
    schema_version: '2.0',
    metrics: [{
      metric_id: 'bad-ratio',
      kind: 'ratio',
      label: '错误比率',
      numerator: 1,
      denominator: 3,
      percentage: 33.3,
      ratio: 0.5,
      filter: 'all',
      generation: 'manual',
      report_tokens: ['1/3', '33.3%'],
    }],
  });
  assert.ok(
    badRatioVal.errors.some((e) => e.code === 'metric_ratio_mismatch'),
    `mismatched ratio must fail with metric_ratio_mismatch, got ${JSON.stringify(badRatioVal.errors)}`,
  );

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

// ---------------------------------------------------------------------------
// Slice 8: ingest repaired_from lineage (untouched raw origin + script/log hashes in audit_layer)
// ---------------------------------------------------------------------------

test('ingest supports optional repaired_from: anchors untouched raw origin as source + SHA-256, records script/log/working hashes & summary in audit_layer, passes fact-check validate, and blocks malformed/excluded declarations', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-repaired-ingest-'));
  t.after(() => rmDir(dir));

  // Verify ingest --help reflects repaired_from contract
  const helpRes = await runCli(['ingest', '--help']);
  assert.equal(helpRes.status, 0);
  assert.match(helpRes.stdout, /repaired_from/, 'ingest --help must document repaired_from contract');
  assert.match(helpRes.stdout, /repair-log\.md|log/, 'ingest --help must mention repair log');

  fs.mkdirSync(path.join(dir, 'raw'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'repaired'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });

  // Untouched dirty raw TSV (stitched duplicate header + broken line)
  const rawDirtyPath = path.join(dir, 'raw', 'comments_dirty.tsv');
  const rawDirtyContent = [
    'id\tuser\tbrand\tbody',
    'c1\tAlice\tBrandA\t第一条原始评论',
    'id\tuser\tbrand\tbody',
    'c2\tBob\tBrandB\t第二条拼接评论',
  ].join('\n') + '\n';
  fs.writeFileSync(rawDirtyPath, rawDirtyContent, 'utf8');

  // Repaired working TSV
  const repairedCleanPath = path.join(dir, 'repaired', 'comments_clean.tsv');
  const repairedCleanContent = [
    'id\tuser\tbrand\tbody',
    'c1\tAlice\tBrandA\t第一条原始评论',
    'c2\tBob\tBrandB\t第二条拼接评论',
  ].join('\n') + '\n';
  fs.writeFileSync(repairedCleanPath, repairedCleanContent, 'utf8');

  // Reproducible repair script
  const repairScriptPath = path.join(dir, 'scripts', 'repair_comments.py');
  const repairScriptContent = '#!/usr/bin/env python3\n# Deterministic dedup of stitched header row 3\nprint("repaired 1 stitched header row")\n';
  fs.writeFileSync(repairScriptPath, repairScriptContent, 'utf8');

  // Mandatory repair-log.md
  const repairLogPath = path.join(dir, 'repaired', 'repair-log.md');
  const repairLogContent = '# Repair Log\n\n- Input: raw/comments_dirty.tsv (4 lines)\n- Removed stitched duplicate header at physical line 3\n- Output: repaired/comments_clean.tsv (2 logical records)\n';
  fs.writeFileSync(repairLogPath, repairLogContent, 'utf8');

  const sha256File = async (p) => {
    const { createHash } = await import('node:crypto');
    return createHash('sha256').update(fs.readFileSync(p)).digest('hex');
  };

  const summaryText = '剔除第3行拼接重复表头，保留全部2条逻辑记录';
  const cfgPath = path.join(dir, 'corpus-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [{
      dataset_id: 'dirty-social',
      path: 'repaired/comments_clean.tsv',
      format: 'tsv',
      provenance: 'source',
      role: '经确定性脚本修复的社媒原始评论',
      text_fields: ['body'],
      locator_fields: ['id'],
      actor_field: 'user',
      group_field: 'brand',
      evidence_role: 'consumer_spontaneous',
      repaired_from: {
        path: 'raw/comments_dirty.tsv',
        script: 'scripts/repair_comments.py',
        log: 'repaired/repair-log.md',
        summary: summaryText,
      },
    }],
  }, null, 2));

  const outDir = path.join(dir, 'run');
  const res = await runCli(['ingest', cfgPath, outDir, '--strict-files'], { cwd: dir });
  assert.equal(res.status, 0, `repaired_from ingest failed:\n${res.stderr}\n${res.stdout}`);

  const outJson = JSON.parse(res.stdout);
  assert.equal(outJson.total_records, 2, 'must ingest logical records from repaired working file');
  assert.equal(outJson.datasets[0].repaired_from.summary, summaryText);

  const records = fs.readFileSync(path.join(outDir, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(records.length, 2);
  assert.equal(records[0].record_id, 'dirty-social__c1');
  assert.equal(records[1].record_id, 'dirty-social__c2');

  // Verify source-index.json honors source-index/4.0.0 without a 4th provenance enum
  const idxPath = path.join(outDir, 'source-index.json');
  const idx = JSON.parse(fs.readFileSync(idxPath, 'utf8'));
  assert.equal(idx.contract_version, 'source-index/4.0.0');
  assert.equal(idx.sources.length, 1);

  const src = idx.sources[0];
  assert.equal(src.source_id, 'dirty-social');
  assert.equal(src.provenance, 'source', 'repaired dataset must stay provenance="source" (no 4th enum)');
  assert.equal(src.coverage.status, 'full', 'untouched raw origin must NOT be excluded/unread');
  assert.equal(src.origin.path, 'raw/comments_dirty.tsv', 'origin.path must anchor the untouched dirty raw file');
  assert.equal(src.origin.sha256, await sha256File(rawDirtyPath), 'origin.sha256 must match untouched raw file');
  assert.equal(src.audit_layer.mode, 'normalized_corpus');
  assert.equal(src.audit_layer.derived_from_sha256, src.origin.sha256, 'derived_from_sha256 must bind untouched raw file');
  assert.equal(src.audit_layer.snapshot_sha256, await sha256File(repairedCleanPath), 'snapshot_sha256 must bind repaired working file');
  assert.ok(src.audit_layer.method.includes(summaryText), 'audit_layer.method must preserve repair summary');
  assert.equal(src.meta?.repaired_from?.summary, summaryText, 'meta.repaired_from.summary must preserve repair summary');
  assert.equal(src.meta?.evidence_role, 'consumer_spontaneous', 'passive evidence_role must live under meta');

  const arts = src.audit_layer.artifacts ?? [];
  const byRole = new Map(arts.map((a) => [a.role, a]));
  assert.equal(byRole.get('repaired_working_file')?.sha256, await sha256File(repairedCleanPath));
  assert.equal(byRole.get('repair_script')?.sha256, await sha256File(repairScriptPath));
  assert.equal(byRole.get('repair_log')?.sha256, await sha256File(repairLogPath));
  assert.equal(byRole.get('repair_log')?.non_empty, true, 'repair_log artifact must declare non_empty: true');
  for (const a of arts) {
    assert.equal(path.isAbsolute(a.path), false, `artifact path must be relative (public hygiene): ${a.path}`);
  }

  // Must pass unmodified planners-fact-check ledger validate --strict-files with 0 errors and 0 warnings
  const val = await runFactCheck(['ledger', 'validate', idxPath, '--strict-files']);
  assert.equal(val.status, 0, `fact-check ledger validate failed:\n${val.stdout}\n${val.stderr}`);
  const valJson = JSON.parse(val.stdout);
  assert.equal(valJson.valid, true);
  assert.deepEqual(valJson.errors, []);
  assert.deepEqual(valJson.warnings, []);

  // Negative cases: each must fail loudly before writing output directory
  const baseDataset = {
    dataset_id: 'dirty-neg',
    path: 'repaired/comments_clean.tsv',
    format: 'tsv',
    provenance: 'source',
    role: '修复语料',
    text_fields: ['body'],
    locator_fields: ['id'],
    repaired_from: {
      path: 'raw/comments_dirty.tsv',
      script: 'scripts/repair_comments.py',
      log: 'repaired/repair-log.md',
      summary: summaryText,
    },
  };

  const emptyLogPath = path.join(dir, 'repaired', 'empty-log.md');
  fs.writeFileSync(emptyLogPath, '   \n\t\n', 'utf8');

  const negativeCases = [
    ['missing raw file', { ...baseDataset, repaired_from: { ...baseDataset.repaired_from, path: 'raw/does-not-exist.tsv' } }, /原件|raw|不存在/i],
    ['missing repair script', { ...baseDataset, repaired_from: { ...baseDataset.repaired_from, script: 'scripts/missing.py' } }, /脚本|script|不存在/i],
    ['missing repair log', { ...baseDataset, repaired_from: { ...baseDataset.repaired_from, log: 'repaired/missing-log.md' } }, /日志|log|不存在/i],
    ['empty repair log', { ...baseDataset, repaired_from: { ...baseDataset.repaired_from, log: 'repaired/empty-log.md' } }, /日志|log|空/i],
    ['missing summary', { ...baseDataset, repaired_from: { ...baseDataset.repaired_from, summary: '   ' } }, /summary|摘要/i],
    ['in-place mutation (raw === working)', { ...baseDataset, repaired_from: { ...baseDataset.repaired_from, path: 'repaired/comments_clean.tsv' } }, /原地|相同|同一/i],
    ['excluded coverage with repaired_from', { ...baseDataset, coverage_status: 'excluded', coverage_reason: '脏数据', impact_if_incomplete: '无' }, /excluded|unread/i],
    ['unread coverage with repaired_from', { ...baseDataset, coverage_status: 'unread', coverage_reason: '脏数据', impact_if_incomplete: '无' }, /excluded|unread/i],
    ['unverified_summary provenance with repaired_from', { ...baseDataset, provenance: 'unverified_summary' }, /provenance.*source/i],
    ['invented 4th provenance enum', { ...baseDataset, provenance: 'repaired_source' }, /provenance/i],
  ];

  for (const [idxCase, [label, dsObj, errRe]] of negativeCases.entries()) {
    const negCfg = path.join(dir, `neg-${idxCase}.json`);
    const negOut = path.join(dir, `neg-out-${idxCase}`);
    fs.writeFileSync(negCfg, JSON.stringify({ datasets: [dsObj] }, null, 2));
    const negRes = await runCli(['ingest', negCfg, negOut], { cwd: dir });
    assert.equal(negRes.status, 1, `negative case "${label}" must fail with exit 1, got ${negRes.status}`);
    assert.match(negRes.stderr, errRe, `negative case "${label}" stderr mismatch: ${negRes.stderr}`);
    assert.equal(fs.existsSync(negOut), false, `negative case "${label}" must not write partial output dir`);
  }

  // Cross-dataset anti-exclusion: declaring a second excluded entry for the same dirty raw file must fail
  const crossExcludedCfg = path.join(dir, 'neg-cross-excluded.json');
  const crossExcludedOut = path.join(dir, 'neg-cross-excluded-out');
  fs.writeFileSync(crossExcludedCfg, JSON.stringify({
    datasets: [
      baseDataset,
      {
        dataset_id: 'dirty-raw-excluded',
        path: 'raw/comments_dirty.tsv',
        coverage_status: 'excluded',
        coverage_reason: '脏导出已清洗',
        impact_if_incomplete: '原件被排除',
      },
    ],
  }, null, 2));
  const crossExclRes = await runCli(['ingest', crossExcludedCfg, crossExcludedOut], { cwd: dir });
  assert.equal(crossExclRes.status, 1, 'separate excluded entry pointing to repaired_from raw file must fail');
  assert.match(crossExclRes.stderr, /excluded|unread/i);
  assert.equal(fs.existsSync(crossExcludedOut), false);
});

// ---------------------------------------------------------------------------
// Slice 9: Immutable analysis-dataset.jsonl snapshot contract + legacy coded-corpus.jsonl compatibility
// ---------------------------------------------------------------------------

test('corpus aggregate and ingest support immutable analysis-dataset.jsonl with multi-dimensional single/array semantic columns, snapshot emission, origin-mutation blocking, and legacy coded-corpus.jsonl fallback', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-analysis-dataset-'));
  t.after(() => rmDir(dir));

  // Verify --help across root, corpus, and corpus aggregate reflects analysis-dataset.jsonl & repaired_from
  const rootHelp = await runCli(['--help']);
  assert.equal(rootHelp.status, 0);
  assert.match(rootHelp.stdout, /repaired_from/);
  assert.match(rootHelp.stdout, /analysis-dataset\.jsonl/);

  const corpusHelp = await runCli(['corpus', '--help']);
  assert.equal(corpusHelp.status, 0);
  assert.match(corpusHelp.stdout, /analysis-dataset\.jsonl/);

  const aggHelp = await runCli(['corpus', 'aggregate', '--help']);
  assert.equal(aggHelp.status, 0);
  assert.match(aggHelp.stdout, /analysis-dataset\.jsonl/);
  assert.match(aggHelp.stdout, /coded-corpus\.jsonl/);
  assert.match(aggHelp.stdout, /--dims/);
  assert.match(aggHelp.stdout, /--out-dataset/);

  // 1. Ingest clean corpus
  fs.writeFileSync(path.join(dir, 'raw.csv'), [
    'id,author,role,brand,score,body',
    'r1,U1,consumer_spontaneous,BrandA,9,很轻便但比竞品X贵一点',
    'r2,U2,consumer_spontaneous,BrandA,8,续航给力，对比竞品X和竞品Y更有优势',
    'r3,U3,consumer_spontaneous,BrandB,4,价格偏高且鞋底打滑',
    'r4,U4,consumer_spontaneous,BrandB,5,鞋底防滑一般，准备换竞品Y',
  ].join('\n') + '\n', 'utf8');

  const cfgPath = path.join(dir, 'cfg.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [{
      dataset_id: 'shoe-comments',
      path: 'raw.csv',
      provenance: 'source',
      role: '跑鞋评论一手语料',
      text_fields: ['body'],
      locator_fields: ['id'],
      actor_field: 'author',
      evidence_role_field: 'role',
      group_field: 'brand',
    }],
  }, null, 2));

  const runDir = path.join(dir, 'run');
  const ingRes = await runCli(['ingest', cfgPath, runDir], { cwd: dir });
  assert.equal(ingRes.status, 0, ingRes.stderr);
  const corpusPath = path.join(runDir, 'normalized-corpus.jsonl');

  // 2. Materialize immutable analysis-dataset.jsonl from minimal coded rows via --out-dataset
  const rawCodedPath = path.join(dir, 'coded-draft.jsonl');
  const codedDraft = [
    { record_id: 'shoe-comments__r1', code: 'lightweight', codes: ['lightweight', 'price'], sentiment: 'mixed', brand_stance: 'pro_a', brand_stance_explicit: true, competitors: ['BrandX'], friction_tags: ['价格'] },
    { record_id: 'shoe-comments__r2', code: 'battery', codes: ['battery'], sentiment: 'positive', brand_stance: 'pro_a', brand_stance_explicit: true, competitors: ['BrandX', 'BrandY'], friction_tags: [] },
    { record_id: 'shoe-comments__r3', code: 'grip_issue', codes: ['grip_issue', 'price'], sentiment: 'negative', brand_stance: 'anti_b', brand_stance_explicit: false, competitors: [], friction_tags: ['价格', '防滑'] },
    { record_id: 'shoe-comments__r4', code: 'grip_issue', codes: ['grip_issue'], sentiment: 'negative', brand_stance: 'switch_intent', brand_stance_explicit: true, competitors: ['BrandY'], friction_tags: ['防滑'] },
  ];
  fs.writeFileSync(rawCodedPath, codedDraft.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const snapshotPath = path.join(runDir, 'analysis-dataset.jsonl');
  const ledgerPath = path.join(runDir, 'metrics-ledger.json');
  const matRes = await runCli([
    'corpus', 'aggregate', rawCodedPath,
    '--corpus', corpusPath,
    '--by', 'code',
    '--partition', 'primary-theme',
    '--dims', 'sentiment,competitors,friction_tags,brand_stance_explicit',
    '--out', ledgerPath,
    '--out-dataset', snapshotPath,
  ]);
  assert.equal(matRes.status, 0, `materialize analysis-dataset failed:\n${matRes.stderr}\n${matRes.stdout}`);
  const matJson = JSON.parse(matRes.stdout);
  assert.equal(matJson.out_dataset_path, snapshotPath);
  assert.match(matJson.out_dataset_sha256, /^[a-f0-9]{64}$/);
  assert.equal(matJson.dimensions.sentiment.is_multi_label, false);
  assert.equal(matJson.dimensions.sentiment.categories.find((c) => c.label === 'negative').count, 2);
  assert.equal(matJson.dimensions.competitors.is_multi_label, true);
  assert.equal(matJson.dimensions.competitors.denominator, 3, 'r3 has empty competitors array -> denominator=3');
  assert.equal(matJson.dimensions.competitors.categories.find((c) => c.label === 'BrandX').count, 2);
  assert.equal(matJson.dimensions.competitors.categories.find((c) => c.label === 'BrandY').count, 2);
  assert.equal(matJson.dimensions.friction_tags.is_multi_label, true);
  assert.equal(matJson.dimensions.brand_stance_explicit.categories.find((c) => c.label === 'true').count, 3);
  assert.equal(matJson.dimensions.brand_stance_explicit.categories.find((c) => c.label === 'false').count, 1);

  // Emitted metrics-ledger.json passes validateMetrics cleanly
  const emittedLedger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
  assert.deepEqual(validateMetrics(emittedLedger).failures, []);

  // Verify emitted analysis-dataset.jsonl preserves complete immutable origin columns + multi-dim columns
  const snapRows = fs.readFileSync(snapshotPath, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(snapRows.length, 4);
  assert.equal(snapRows[0].record_id, 'shoe-comments__r1');
  assert.equal(snapRows[0].source_id, 'shoe-comments');
  assert.equal(snapRows[0].text, '很轻便但比竞品X贵一点');
  assert.equal(snapRows[0].raw_meta.score, '9');
  assert.equal(snapRows[0].sentiment, 'mixed');
  assert.equal(snapRows[0].brand_stance_explicit, true);
  assert.deepEqual(snapRows[1].competitors, ['BrandX', 'BrandY']);

  // Refuses in-place overwrite of input file via --out-dataset
  const inplaceRes = await runCli([
    'corpus', 'aggregate', snapshotPath,
    '--corpus', corpusPath,
    '--by', 'code',
    '--out-dataset', snapshotPath,
  ]);
  assert.equal(inplaceRes.status, 1, 'must refuse overwriting analysis-dataset.jsonl in place');
  assert.match(inplaceRes.stderr, /原地|覆写|不可变|in-place/i);

  // 3. Auto-priority over legacy coded-corpus.jsonl when given runDir + array-valued --cross
  const legacyCodedPath = path.join(runDir, 'coded-corpus.jsonl');
  fs.writeFileSync(legacyCodedPath, [
    JSON.stringify({ record_id: 'shoe-comments__r1', code: 'legacy_only_label' }),
    JSON.stringify({ record_id: 'shoe-comments__r2', code: 'legacy_only_label' }),
    JSON.stringify({ record_id: 'shoe-comments__r3', code: 'legacy_only_label' }),
    JSON.stringify({ record_id: 'shoe-comments__r4', code: 'legacy_only_label' }),
  ].join('\n') + '\n', 'utf8');

  const dirAggRes = await runCli([
    'corpus', 'aggregate', runDir,
    '--by', 'code',
    '--cross', 'competitors',
  ]);
  assert.equal(dirAggRes.status, 0, `runDir aggregate failed: ${dirAggRes.stderr}`);
  const dirAggJson = JSON.parse(dirAggRes.stdout);
  assert.equal(dirAggJson.dataset_kind, 'analysis-dataset', 'must prefer analysis-dataset.jsonl over legacy coded-corpus.jsonl');
  assert.ok(!dirAggJson.categories.some((c) => c.label === 'legacy_only_label'), 'must not read legacy file when analysis-dataset.jsonl exists');
  assert.equal(dirAggJson.cross_tab.cells.BrandX.total, 2, 'array-valued --cross competitors must expand BrandX cleanly');
  assert.equal(dirAggJson.cross_tab.cells.BrandY.total, 2, 'array-valued --cross competitors must expand BrandY cleanly');
  assert.equal(dirAggJson.cross_tab.cells['(none)'].total, 1);

  // 4. Transparent backward-compatible fallback to coded-corpus.jsonl when analysis-dataset.jsonl is absent
  const legacyOnlyDir = path.join(dir, 'legacy-run');
  fs.mkdirSync(legacyOnlyDir, { recursive: true });
  fs.copyFileSync(corpusPath, path.join(legacyOnlyDir, 'normalized-corpus.jsonl'));
  fs.copyFileSync(legacyCodedPath, path.join(legacyOnlyDir, 'coded-corpus.jsonl'));

  const legRes = await runCli(['corpus', 'aggregate', legacyOnlyDir, '--by', 'code']);
  assert.equal(legRes.status, 0, `legacy fallback failed: ${legRes.stderr}`);
  const legJson = JSON.parse(legRes.stdout);
  assert.equal(legJson.dataset_kind, 'coded-corpus');
  assert.equal(legJson.categories[0].label, 'legacy_only_label');

  // 5. Mutated immutable origin column (text or raw_meta) in analysis-dataset.jsonl MUST fail loudly
  const mutatedRows = structuredClone(snapRows);
  mutatedRows[0].text = '篡改后的评论正文';
  const mutatedPath = path.join(dir, 'mutated-dataset.jsonl');
  fs.writeFileSync(mutatedPath, mutatedRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  const mutRes = await runCli(['corpus', 'aggregate', mutatedPath, '--corpus', corpusPath, '--by', 'code']);
  assert.equal(mutRes.status, 1, 'mutated immutable origin column MUST fail');
  assert.match(mutRes.stderr, /不可变|篡改|不一致|text/i);

  const mutatedMetaRows = structuredClone(snapRows);
  mutatedMetaRows[0].raw_meta.score = '999';
  const mutatedMetaPath = path.join(dir, 'mutated-meta-dataset.jsonl');
  fs.writeFileSync(mutatedMetaPath, mutatedMetaRows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  const mutMetaRes = await runCli(['corpus', 'aggregate', mutatedMetaPath, '--corpus', corpusPath, '--by', 'code']);
  assert.equal(mutMetaRes.status, 1, 'mutated raw_meta origin key MUST fail');
  assert.match(mutMetaRes.stderr, /raw_meta|不可变|不一致/i);

  // 6. Re-ingesting an upstream analysis-dataset.jsonl preserves existing record_id verbatim (never re-minted)
  const reIngCfg = path.join(dir, 'reingest-cfg.json');
  fs.writeFileSync(reIngCfg, JSON.stringify({
    datasets: [{
      dataset_id: 'round2-inherit',
      path: 'run/analysis-dataset.jsonl',
      format: 'jsonl',
      provenance: 'source',
      role: '继承上游分析底表开展二次编码',
      text_fields: ['text'],
      actor_field: 'actor_identity',
      group_field: 'group',
      evidence_role_field: 'evidence_role',
    }],
  }, null, 2));
  const round2Dir = path.join(dir, 'round2-run');
  const reIngRes = await runCli(['ingest', reIngCfg, round2Dir], { cwd: dir });
  assert.equal(reIngRes.status, 0, `re-ingest analysis-dataset.jsonl failed: ${reIngRes.stderr}`);
  const round2Records = fs.readFileSync(path.join(round2Dir, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(
    round2Records.map((r) => r.record_id),
    ['shoe-comments__r1', 'shoe-comments__r2', 'shoe-comments__r3', 'shoe-comments__r4'],
    'inheriting upstream analysis-dataset.jsonl must preserve existing record_id without re-minting',
  );
});

// ---------------------------------------------------------------------------
// Slice 10: corpus prepack & expand (Cluster-Audited Coding + lossless 100% row-expansion invariant)
// ---------------------------------------------------------------------------

test('corpus prepack collapses whitespace-normalized exact duplicates with lossless unit_id -> record_id[] map, flags pure-symbol/empty noise without deleting rows, and applies optional entity dict/regex pre-tags', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-prepack-dedup-'));
  t.after(() => rmDir(dir));

  // Verify --help documents prepack & expand flags/schema clearly
  const rootHelp = await runCli(['--help']);
  assert.equal(rootHelp.status, 0);
  assert.match(rootHelp.stdout, /prepack/);
  assert.match(rootHelp.stdout, /expand/);

  const prepackHelp = await runCli(['corpus', 'prepack', '--help']);
  assert.equal(prepackHelp.status, 0);
  assert.match(prepackHelp.stdout, /--out-dir/);
  assert.match(prepackHelp.stdout, /--entity-dict/);
  assert.match(prepackHelp.stdout, /cluster-audit\.md/);

  const corpusPath = path.join(dir, 'normalized-corpus.jsonl');
  const records = [
    { record_id: 'ds__r1', source_id: 'ds', dataset_id: 'ds', locator: 'r1', actor_identity: 'U1', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '北风   Trail Pro 鞋底防滑很好，跑步很稳', context: '测评1', raw_meta: { score: 9 } },
    { record_id: 'ds__r2', source_id: 'ds', dataset_id: 'ds', locator: 'r2', actor_identity: 'U2', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '  北风 Trail Pro 鞋底防滑很好，跑步很稳\n', context: '测评2', raw_meta: { score: 8 } },
    { record_id: 'ds__r3', source_id: 'ds', dataset_id: 'ds', locator: 'r3', actor_identity: 'U3', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandB', text: 'Aster 缓震不错但价格偏贵', context: '测评3', raw_meta: { score: 6 } },
    { record_id: 'ds__r4', source_id: 'ds', dataset_id: 'ds', locator: 'r4', actor_identity: 'U4', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandB', text: 'aster   缓震不错但价格偏贵', context: '测评4', raw_meta: { score: 6 } },
    { record_id: 'ds__r5', source_id: 'ds', dataset_id: 'ds', locator: 'r5', actor_identity: 'U5', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '', context: '空评1', raw_meta: { score: 0 } },
    { record_id: 'ds__r6', source_id: 'ds', dataset_id: 'ds', locator: 'r6', actor_identity: 'U6', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '   \t\n  ', context: '空评2', raw_meta: { score: 0 } },
    { record_id: 'ds__r7', source_id: 'ds', dataset_id: 'ds', locator: 'r7', actor_identity: 'U7', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '！！！😂😂👍', context: '纯符号1', raw_meta: { score: 0 } },
    { record_id: 'ds__r8', source_id: 'ds', dataset_id: 'ds', locator: 'r8', actor_identity: 'U8', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '。。。---???', context: '纯符号2', raw_meta: { score: 0 } },
    { record_id: 'ds__r9', source_id: 'ds', dataset_id: 'ds', locator: 'r9', actor_identity: 'U9', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', group: 'BrandA', text: '666', context: '短数字信号', raw_meta: { score: 5 } },
  ];
  fs.writeFileSync(corpusPath, `${records.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');

  const dictPath = path.join(dir, 'entity-dict.json');
  fs.writeFileSync(dictPath, JSON.stringify({
    fields: {
      entities: {
        Northwind: ['北风', 'northwind'],
        Aster: ['星辰', 'aster'],
      },
      models: [
        { tag: 'Trail Pro', regex: 'trail\\s*pro', flags: 'iu' },
      ],
    },
  }, null, 2), 'utf8');

  const outDir = path.join(dir, 'prepack-out');
  const res = await runCli(['corpus', 'prepack', corpusPath, '--out-dir', outDir, '--entity-dict', dictPath]);
  assert.equal(res.status, 0, `corpus prepack failed:\n${res.stderr}\n${res.stdout}`);

  const receipt = JSON.parse(res.stdout);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.command, 'corpus prepack');
  assert.equal(receipt.total_records, 9);
  assert.equal(receipt.unique_units, 6, '9 rows collapse to 6 unique units (2 dup pairs + 1 empty dup pair + 2 distinct pure symbols + 1 short digit)');
  assert.equal(receipt.exact_duplicate_records, 3);
  assert.equal(receipt.noise_units, 3, 'empty + two pure-symbol variants');
  assert.equal(receipt.noise_records, 4, 'r5, r6, r7, r8 flagged as noise, NEVER deleted');
  assert.equal(receipt.non_noise_units, 3, 'r1/r2, r3/r4, and r9 ("666") remain non-noise');
  assert.equal(receipt.non_noise_records, 5);

  // Verify lossless unit-map.json covers 100% of original record_ids with zero drops and zero duplicates
  const unitMap = JSON.parse(fs.readFileSync(path.join(outDir, 'unit-map.json'), 'utf8'));
  assert.equal(unitMap.total_records, 9);
  const allMappedIds = Object.values(unitMap.unit_to_record_ids).flat();
  assert.equal(allMappedIds.length, 9, 'unit_to_record_ids must map 100% of original records');
  assert.deepEqual(new Set(allMappedIds), new Set(records.map((r) => r.record_id)));

  const unitsByFirstId = new Map(unitMap.units.map((u) => [u.record_ids[0], u]));
  assert.deepEqual(unitsByFirstId.get('ds__r1').record_ids, ['ds__r1', 'ds__r2']);
  assert.equal(unitsByFirstId.get('ds__r1').is_noise, false);
  assert.deepEqual(unitsByFirstId.get('ds__r1').pre_tags, { entities: ['Northwind'], models: ['Trail Pro'] });

  assert.deepEqual(unitsByFirstId.get('ds__r3').record_ids, ['ds__r3', 'ds__r4']);
  assert.deepEqual(unitsByFirstId.get('ds__r3').pre_tags, { entities: ['Aster'] });

  assert.deepEqual(unitsByFirstId.get('ds__r5').record_ids, ['ds__r5', 'ds__r6']);
  assert.equal(unitsByFirstId.get('ds__r5').is_noise, true);
  assert.equal(unitsByFirstId.get('ds__r5').noise_reason, 'empty');

  assert.equal(unitsByFirstId.get('ds__r7').is_noise, true);
  assert.equal(unitsByFirstId.get('ds__r7').noise_reason, 'pure_symbol');
  assert.equal(unitsByFirstId.get('ds__r8').is_noise, true);
  assert.equal(unitsByFirstId.get('ds__r8').noise_reason, 'pure_symbol');
  assert.equal(unitsByFirstId.get('ds__r9').is_noise, false, '"666" contains digits and must NOT be discarded as pure_symbol');

  // Invalid regex in --entity-dict must fail loudly
  const badDictPath = path.join(dir, 'bad-dict.json');
  fs.writeFileSync(badDictPath, JSON.stringify({ rules: [{ field: 'entities', tag: 'Bad', regex: '[unclosed' }] }), 'utf8');
  const badDictRes = await runCli(['corpus', 'prepack', corpusPath, '--out-dir', path.join(dir, 'bad-out'), '--entity-dict', badDictPath]);
  assert.equal(badDictRes.status, 1);
  assert.match(badDictRes.stderr, /正则|regex/i);

  // Duplicate record_id in input corpus must fail loudly
  const dupCorpusPath = path.join(dir, 'dup-corpus.jsonl');
  fs.writeFileSync(dupCorpusPath, `${[records[0], { ...records[1], record_id: 'ds__r1' }].map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
  const dupRes = await runCli(['corpus', 'prepack', dupCorpusPath, '--out-dir', path.join(dir, 'dup-out')]);
  assert.equal(dupRes.status, 1);
  assert.match(dupRes.stderr, /重复.*ds__r1|duplicate.*ds__r1/i);
});

test('corpus prepack runs deterministic pure-Node 2-3gram TF-IDF rough clustering with distinctive terms, rep/boundary samples, cluster-audit.md scaffold, and processes 2,500 records in <1.5s', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-prepack-cluster-'));
  t.after(() => rmDir(dir));

  // 1. Multi-topic corpus with 4 distinct themes + duplicates + boundary/noise rows
  const topicTexts = {
    grip: [
      '这双鞋底防滑实在太差了，下雨走瓷砖直接打滑',
      '雨天防滑表现很一般，鞋底在湿滑路面容易打滑',
      '大底抓地力不足，下雨天进地铁站瓷砖特别滑',
      '晴天还行但雨天鞋底打滑严重，防滑急需改进',
      '湿滑瓷砖路面完全不敢快走，防滑鞋底太滑了',
      '鞋底防滑很一般，每次下雨走大理石都会打滑',
      '防滑确实是最大短板，雨天湿滑路面脚底打滑',
      '跑步遇到洒水路面直接打滑，鞋底抓地力偏弱',
    ],
    price: [
      '定价涨价太快了，性价比明显不如去年划算',
      '现在原价太贵了，不打折根本没有性价比可言',
      '这代价格涨幅太大，性价比越来越低劝退老粉',
      '发售价偏贵，对比同类跑鞋性价比确实一般',
      '价格太高了，等双十一降价打折才考虑性价比',
      '涨价之后性价比大跌，这个定价确实有点太贵',
      '原价买太贵不划算，性价比已经不如以前了',
      '价格门槛偏高，预算有限觉得性价比不够高',
    ],
    sizing: [
      '尺码整体偏小半码，前掌鞋楦偏窄有点挤脚',
      '脚宽的人穿前掌很挤脚，建议尺码拍大半码',
      '前掌偏窄挤脚明显，尺码标准偏小需要买大一码',
      '鞋楦前掌太窄了，穿厚袜子挤脚而且尺码偏小',
      '按平时尺码买明显偏小，前掌偏窄久走挤脚',
      '宽脚友好度不高，前掌挤脚建议尺码选大半码',
      '尺码偏小半码且前掌偏窄，脚背高穿着略紧',
      '上脚前掌有点挤脚，尺码偏小换大半码才合脚',
    ],
    service: [
      '官方客服响应很慢，物流发货拖了四天才揽收',
      '物流发货速度太慢了，找客服催单一直回复模板',
      '退换货客服沟通效率很低，物流揽收也很慢',
      '下单三天物流还没发货，客服回复慢体验很差',
      '售后客服处理退换太慢，快递物流卡在中转站',
      '客服回复速度慢吞吞的，发货物流比别家慢两天',
      '物流发货延迟严重，联系官方客服始终不解决',
      '客服售后响应太慢，退换货物流等了一周多',
    ],
  };

  const records = [];
  let seq = 0;
  for (const [topic, texts] of Object.entries(topicTexts)) {
    for (let i = 0; i < texts.length; i += 1) {
      seq += 1;
      records.push({
        record_id: `c__${topic}-${i}`,
        source_id: 'c',
        dataset_id: 'c',
        locator: `${topic}-${i}`,
        actor_identity: `User${seq}`,
        identity_status: 'unknown',
        evidence_role: 'consumer_spontaneous',
        group: 'BrandA',
        text: texts[i],
        context: '评论',
      });
      // Add duplicate copies on first 2 texts of each topic
      if (i < 2) {
        seq += 1;
        records.push({
          record_id: `c__${topic}-dup-${i}`,
          source_id: 'c',
          dataset_id: 'c',
          locator: `${topic}-dup-${i}`,
          actor_identity: `DupUser${seq}`,
          identity_status: 'unknown',
          evidence_role: 'consumer_spontaneous',
          group: 'BrandA',
          text: `  ${texts[i]}  `,
          context: '评论',
        });
      }
    }
  }
  // Add 3 noise records
  records.push(
    { record_id: 'c__noise-1', source_id: 'c', dataset_id: 'c', locator: 'n1', actor_identity: 'N1', text: '' },
    { record_id: 'c__noise-2', source_id: 'c', dataset_id: 'c', locator: 'n2', actor_identity: 'N2', text: '👍👍👍' },
    { record_id: 'c__noise-3', source_id: 'c', dataset_id: 'c', locator: 'n3', actor_identity: 'N3', text: '。。。' },
  );

  const corpusPath = path.join(dir, 'topics.jsonl');
  fs.writeFileSync(corpusPath, `${records.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');

  const out1 = path.join(dir, 'run1');
  const out2 = path.join(dir, 'run2');
  const r1 = await runCli(['corpus', 'prepack', corpusPath, '--out-dir', out1, '--max-clusters', '8']);
  const r2 = await runCli(['corpus', 'prepack', corpusPath, '--out-dir', out2, '--max-clusters', '8']);
  assert.equal(r1.status, 0, `prepack run1 failed: ${r1.stderr}`);
  assert.equal(r2.status, 0, `prepack run2 failed: ${r2.stderr}`);

  // 100% byte-for-byte determinism across all written artifacts
  for (const fname of ['unit-map.json', 'unique-units.jsonl', 'clusters.json', 'cluster-audit.md']) {
    assert.equal(
      fs.readFileSync(path.join(out1, fname), 'utf8'),
      fs.readFileSync(path.join(out2, fname), 'utf8'),
      `${fname} must be byte-for-byte deterministic across repeated runs`,
    );
  }

  const clustersDoc = JSON.parse(fs.readFileSync(path.join(out1, 'clusters.json'), 'utf8'));
  assert.ok(clustersDoc.clusters.length >= 4, `expected >= 4 clusters for 4 distinct topics, got ${clustersDoc.clusters.length}`);

  const totalClusterRecords = clustersDoc.clusters.reduce((s, c) => s + c.record_count, 0);
  const totalClusterUnits = clustersDoc.clusters.reduce((s, c) => s + c.unit_count, 0);
  assert.equal(totalClusterRecords + clustersDoc.summary.noise_records, records.length, 'cluster + noise record counts must equal total records');
  assert.equal(totalClusterUnits + clustersDoc.summary.noise_units, clustersDoc.summary.unique_units, 'cluster + noise unit counts must equal unique units');

  for (const c of clustersDoc.clusters) {
    assert.ok(c.cluster_id && c.unit_count >= 1 && c.record_count >= c.unit_count);
    assert.ok(Array.isArray(c.top_terms) && c.top_terms.length >= 1, `${c.cluster_id} must export distinctive top 2-3grams`);
    assert.ok(Array.isArray(c.representative_samples) && c.representative_samples.length >= 1, `${c.cluster_id} must export centroid representative samples`);
    if (c.unit_count >= 2) {
      assert.ok(Array.isArray(c.boundary_samples) && c.boundary_samples.length >= 1, `${c.cluster_id} (unit_count>=2) must export low-similarity boundary samples`);
      assert.ok(
        c.boundary_samples[0].similarity <= c.representative_samples[0].similarity + 1e-6,
        `${c.cluster_id} boundary similarity (${c.boundary_samples[0].similarity}) must be <= representative similarity (${c.representative_samples[0].similarity})`,
      );
    }
  }

  // Verify semantic topic purity across the 4 topics (each topic has >= 75% of its units in a dominant cluster, and the 4 topics map to 4 distinct clusters)
  const unitMap = JSON.parse(fs.readFileSync(path.join(out1, 'unit-map.json'), 'utf8'));
  const dominantByTopic = new Map();
  for (const topic of Object.keys(topicTexts)) {
    const counts = new Map();
    let total = 0;
    for (const u of unitMap.units) {
      if (u.record_ids[0].startsWith(`c__${topic}-`)) {
        total += 1;
        counts.set(u.cluster_id, (counts.get(u.cluster_id) ?? 0) + 1);
      }
    }
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    assert.ok(sorted[0][1] / total >= 0.75, `topic ${topic} should achieve >=75% dominant cluster purity, got ${JSON.stringify(sorted)}`);
    dominantByTopic.set(topic, sorted[0][0]);
  }
  assert.equal(new Set(dominantByTopic.values()).size, 4, `4 distinct topics must map to 4 distinct dominant clusters, got ${JSON.stringify([...dominantByTopic])}`);

  // Verify cluster-audit.md scaffold contains routing choices & cluster summaries
  const auditMd = fs.readFileSync(path.join(out1, 'cluster-audit.md'), 'utf8');
  assert.match(auditMd, /cluster_assign/);
  assert.match(auditMd, /fast_batch/);
  assert.match(auditMd, /sampled/);
  for (const c of clustersDoc.clusters) {
    assert.ok(auditMd.includes(c.cluster_id), `cluster-audit.md must include ${c.cluster_id}`);
  }

  // Verify unique-units.jsonl is grouped contiguously by cluster_id (ready for cluster-sorted fast_batch)
  const unitLines = fs.readFileSync(path.join(out1, 'unique-units.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(unitLines.length, unitMap.unique_units);
  const seenClusterBlocks = new Set();
  let prevCluster = null;
  for (const u of unitLines) {
    if (u.cluster_id !== prevCluster) {
      assert.equal(seenClusterBlocks.has(u.cluster_id), false, `unique-units.jsonl must group cluster ${u.cluster_id} contiguously`);
      seenClusterBlocks.add(u.cluster_id);
      prevCluster = u.cluster_id;
    }
  }

  // 2. All-noise corpus edge case succeeds cleanly without dropping any rows
  const noiseOnlyPath = path.join(dir, 'noise-only.jsonl');
  fs.writeFileSync(noiseOnlyPath, [
    JSON.stringify({ record_id: 'n__1', text: '' }),
    JSON.stringify({ record_id: 'n__2', text: '   ' }),
    JSON.stringify({ record_id: 'n__3', text: '！！！😂😂' }),
  ].join('\n') + '\n', 'utf8');
  const noiseOut = path.join(dir, 'noise-out');
  const noiseRes = await runCli(['corpus', 'prepack', noiseOnlyPath, '--out-dir', noiseOut]);
  assert.equal(noiseRes.status, 0, `all-noise prepack failed: ${noiseRes.stderr}`);
  const noiseReceipt = JSON.parse(noiseRes.stdout);
  assert.equal(noiseReceipt.total_records, 3);
  assert.equal(noiseReceipt.noise_records, 3);
  assert.equal(noiseReceipt.clusters_count, 0);

  // 3. Synthetic 2,500-record performance benchmark (< 1,500ms)
  const bigLines = [];
  const stems = [
    ['鞋底防滑', '雨天瓷砖打滑', '抓地力偏弱', '湿滑路面慎穿'],
    ['价格太贵', '性价比偏低', '涨价幅度太大', '原价买不划算'],
    ['尺码偏小', '前掌鞋楦偏窄', '宽脚穿着挤脚', '建议拍大半码'],
    ['中底缓震', '回弹脚感扎实', '长距离不震脚', '跑步脚感舒适'],
    ['鞋面透气', '夏天穿不闷脚', '网布轻盈舒爽', '散热表现不错'],
    ['客服响应', '物流发货太慢', '退换货流程慢', '催单回复敷衍'],
    ['配色耐看', '复古颜值在线', '日常百搭好看', '做工走线工整'],
    ['鞋带易松', '后跟轻微磨脚', '鞋舌容易跑偏', '包裹细节待改'],
    ['耐磨大底', '跑五百公里无损', '大底橡胶扎实', '耐穿度超出预期'],
    ['重量轻便', '上脚几乎无负担', '通勤轻盈好走', '单只克重控制好'],
  ];
  const modifiers = ['实测体验', '穿着两周反馈', '个人真实感受', '跑友对比评价', '复购第二双评价', '日常通勤实测', '半马长测记录', '门店试穿感受'];
  for (let i = 0; i < 2500; i += 1) {
    let text;
    if (i < 150) {
      text = i % 3 === 0 ? '' : (i % 3 === 1 ? '！！！😂😂' : '......');
    } else if (i < 650) {
      // 500 exact/whitespace duplicate records across 10 stems
      const st = stems[i % stems.length];
      text = `${st[0]}，${st[1]}，${st[2]}${i % 2 === 0 ? '' : '   '}`;
    } else {
      const st = stems[i % stems.length];
      const mod = modifiers[(i * 3) % modifiers.length];
      const extra = `第${(i * 7) % 180}次穿着${st[(i * 5) % st.length]}`;
      text = `${mod}：${st[0]}明显，${st[(i + 1) % st.length]}且${st[(i + 2) % st.length]}，${extra}。`;
    }
    bigLines.push(JSON.stringify({
      record_id: `big__r-${i}`,
      source_id: 'big',
      dataset_id: 'big',
      locator: `r-${i}`,
      actor_identity: `U${i % 600}`,
      text,
    }));
  }
  const bigPath = path.join(dir, 'big-2500.jsonl');
  fs.writeFileSync(bigPath, `${bigLines.join('\n')}\n`, 'utf8');

  const bigOut = path.join(dir, 'big-out');
  const t0 = Date.now();
  const bigRes = await runCli(['corpus', 'prepack', bigPath, '--out-dir', bigOut, '--max-clusters', '16']);
  const elapsedMs = Date.now() - t0;
  assert.equal(bigRes.status, 0, `2,500-record prepack failed: ${bigRes.stderr}`);
  assert.ok(elapsedMs < 1500, `2,500-record corpus prepack took ${elapsedMs}ms; must complete in <1500ms`);

  const bigReceipt = JSON.parse(bigRes.stdout);
  assert.equal(bigReceipt.total_records, 2500);
  assert.equal(bigReceipt.noise_records, 150);
  assert.ok(bigReceipt.exact_duplicate_records >= 500, 'must collapse exact duplicates');
  assert.ok(bigReceipt.clusters_count >= 5 && bigReceipt.clusters_count <= 17);
  const bigMap = JSON.parse(fs.readFileSync(path.join(bigOut, 'unit-map.json'), 'utf8'));
  assert.equal(Object.values(bigMap.unit_to_record_ids).flat().length, 2500, '2,500-record unit-map must preserve 100% of record_ids');
});

test('corpus expand losslessly maps cluster/unit/record coding back to 100% of original record_ids as immutable analysis-dataset.jsonl, protects upstream derived columns, blocks all integrity violations, and feeds corpus aggregate', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-expand-'));
  t.after(() => rmDir(dir));

  const expandHelp = await runCli(['corpus', 'expand', '--help']);
  assert.equal(expandHelp.status, 0);
  assert.match(expandHelp.stdout, /--unit-map/);
  assert.match(expandHelp.stdout, /--coded/);
  assert.match(expandHelp.stdout, /--out/);
  assert.match(expandHelp.stdout, /--conflict-prefix/);
  assert.match(expandHelp.stdout, /--noise-code/);

  // Build upstream analysis-dataset-like corpus with immutable origin fields + existing upstream derived columns
  const corpusRecords = [
    {
      record_id: 'ds__r1', source_id: 'ds', dataset_id: 'ds', locator: 'r1',
      actor_identity: 'Alice', identity_status: 'verified', evidence_role: 'consumer_spontaneous',
      parent_id: null, thread_id: 't1', timestamp: '2026-03-01T10:00:00Z', engagement: 120, group: 'BrandA',
      text: 'Northwind 鞋底防滑太差，下雨走瓷砖直接打滑', context: '测评A', raw_meta: { score: 3, city: '上海' },
      engagement_tier: 'top_10pct', exploratory_sentiment: 'exploratory_neg',
    },
    {
      record_id: 'ds__r2', source_id: 'ds', dataset_id: 'ds', locator: 'r2',
      actor_identity: 'Bob', identity_status: 'inferred', evidence_role: 'consumer_spontaneous',
      parent_id: 'r1', thread_id: 't1', timestamp: '2026-03-01T11:00:00Z', engagement: 15, group: 'BrandA',
      text: '  Northwind  鞋底防滑太差，下雨走瓷砖直接打滑  ', context: '测评A', raw_meta: { score: 4, city: '北京' },
      engagement_tier: 'mid', exploratory_sentiment: 'exploratory_neg',
    },
    {
      record_id: 'ds__r3', source_id: 'ds', dataset_id: 'ds', locator: 'r3',
      actor_identity: 'Carol', identity_status: 'unknown', evidence_role: 'consumer_spontaneous',
      parent_id: null, thread_id: 't2', timestamp: '2026-03-02T09:00:00Z', engagement: 8, group: 'BrandA',
      text: '雨天鞋底防滑很一般，湿滑瓷砖容易打滑', context: '测评B', raw_meta: { score: 4, city: '广州' },
      engagement_tier: 'low', exploratory_sentiment: 'exploratory_neg',
    },
    {
      record_id: 'ds__r4', source_id: 'ds', dataset_id: 'ds', locator: 'r4',
      actor_identity: 'Dave', identity_status: 'unknown', evidence_role: 'consumer_spontaneous',
      parent_id: null, thread_id: 't3', timestamp: '2026-03-03T09:00:00Z', engagement: 50, group: 'BrandB',
      text: 'Aster 价格涨价太快，原价买性价比偏低', context: '测评C', raw_meta: { score: 5, city: '深圳' },
      engagement_tier: 'top_10pct', exploratory_sentiment: 'exploratory_neg',
    },
    {
      record_id: 'ds__r5', source_id: 'ds', dataset_id: 'ds', locator: 'r5',
      actor_identity: 'Eve', identity_status: 'unknown', evidence_role: 'consumer_spontaneous',
      parent_id: null, thread_id: 't4', timestamp: '2026-03-03T12:00:00Z', engagement: 2, group: 'BrandB',
      text: '定价偏贵不划算，性价比明显不如去年', context: '测评D', raw_meta: { score: 5, city: '杭州' },
      engagement_tier: 'low', exploratory_sentiment: 'exploratory_neutral',
    },
    {
      record_id: 'ds__r6', source_id: 'ds', dataset_id: 'ds', locator: 'r6',
      actor_identity: 'Frank', identity_status: 'unknown', evidence_role: 'consumer_spontaneous',
      parent_id: null, thread_id: null, timestamp: '2026-03-04T08:00:00Z', engagement: 0, group: 'BrandA',
      text: '', context: '空评', raw_meta: { score: 0, city: '成都' },
      engagement_tier: 'low', exploratory_sentiment: 'none',
    },
    {
      record_id: 'ds__r7', source_id: 'ds', dataset_id: 'ds', locator: 'r7',
      actor_identity: 'Grace', identity_status: 'unknown', evidence_role: 'consumer_spontaneous',
      parent_id: null, thread_id: null, timestamp: '2026-03-04T09:00:00Z', engagement: 1, group: 'BrandA',
      text: '！！！😂😂', context: '纯符号', raw_meta: { score: 0, city: '武汉' },
      engagement_tier: 'low', exploratory_sentiment: 'none',
    },
  ];
  const corpusPath = path.join(dir, 'upstream-analysis-dataset.jsonl');
  fs.writeFileSync(corpusPath, `${corpusRecords.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');

  const dictPath = path.join(dir, 'dict.json');
  fs.writeFileSync(dictPath, JSON.stringify({
    Northwind: ['northwind', '北风'],
    Aster: ['aster', '星辰'],
  }), 'utf8');

  const prepackDir = path.join(dir, 'prepack');
  const preRes = await runCli(['corpus', 'prepack', corpusPath, '--out-dir', prepackDir, '--entity-dict', dictPath, '--min-cluster-size', '1']);
  assert.equal(preRes.status, 0, preRes.stderr);

  const unitMap = JSON.parse(fs.readFileSync(path.join(prepackDir, 'unit-map.json'), 'utf8'));
  const uniqueUnits = fs.readFileSync(path.join(prepackDir, 'unique-units.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);

  const gripUnit1 = unitMap.units.find((u) => u.record_ids.includes('ds__r1'));
  const gripUnit2 = unitMap.units.find((u) => u.record_ids.includes('ds__r3'));
  const priceUnits = unitMap.units.filter((u) => !u.is_noise && u.cluster_id !== gripUnit1.cluster_id);
  assert.ok(gripUnit1 && gripUnit2 && priceUnits.length >= 1);

  // 1. Happy path: cluster-level coding for grip cluster + unit-level coding for remaining non-noise units (plus unit override on r3) + record override on r2 + --noise-code + --include-pre-tags
  const codedClustersPath = path.join(dir, 'coded-clusters.json');
  fs.writeFileSync(codedClustersPath, JSON.stringify([
    {
      cluster_id: gripUnit1.cluster_id,
      code: 'grip_issue',
      sentiment: 'negative',
      friction_tags: ['防滑'],
      coding_route: 'cluster_assign',
    },
  ], null, 2), 'utf8');

  const codedUnitsPath = path.join(dir, 'coded-units.jsonl');
  const unitCodedRows = [
    // Unit-level override inside grip cluster (copies unique-units scaffolding fields to verify clean stripping)
    {
      ...uniqueUnits.find((u) => u.unit_id === gripUnit2.unit_id),
      code: 'wet_surface_caution',
      sentiment: 'mixed',
      friction_tags: ['湿滑'],
      coding_route: 'fast_batch',
    },
    // Unit-level coding for all remaining non-noise units
    ...priceUnits.map((u) => ({
      ...uniqueUnits.find((x) => x.unit_id === u.unit_id),
      code: 'price_barrier',
      sentiment: 'negative',
      friction_tags: ['价格'],
      coding_route: 'fast_batch',
    })),
  ];
  fs.writeFileSync(codedUnitsPath, `${unitCodedRows.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');

  const codedOverridesPath = path.join(dir, 'coded-overrides.jsonl');
  fs.writeFileSync(codedOverridesPath, `${JSON.stringify({
    record_id: 'ds__r2',
    code: 'grip_audit_override',
    sentiment: 'negative',
    coding_route: 'flagship_audit_override',
  })}\n`, 'utf8');

  const outDatasetPath = path.join(dir, 'run', 'analysis-dataset.jsonl');
  const expRes = await runCli([
    'corpus', 'expand', corpusPath,
    '--unit-map', prepackDir,
    '--coded', codedClustersPath,
    '--coded', codedUnitsPath,
    '--coded', codedOverridesPath,
    '--noise-code', 'noise_non_substantive',
    '--include-pre-tags',
    '--out', outDatasetPath,
  ]);
  assert.equal(expRes.status, 0, `corpus expand failed:\n${expRes.stderr}\n${expRes.stdout}`);

  const expJson = JSON.parse(expRes.stdout);
  assert.equal(expJson.ok, true);
  assert.equal(expJson.command, 'corpus expand');
  assert.equal(expJson.total_corpus_records, 7);
  assert.equal(expJson.expanded_records, 7);
  assert.equal(expJson.coverage_ratio, 1);
  assert.match(expJson.out_sha256, /^[a-f0-9]{64}$/);

  const expandedRows = fs.readFileSync(outDatasetPath, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(expandedRows.length, 7, '100% row-expansion invariant: row count must match input corpus');
  assert.deepEqual(
    expandedRows.map((r) => r.record_id),
    corpusRecords.map((r) => r.record_id),
    '100% row-expansion invariant: exact record_id order & set must match input corpus',
  );

  // Every immutable origin column AND existing upstream derived column preserved verbatim
  for (let i = 0; i < corpusRecords.length; i += 1) {
    const orig = corpusRecords[i];
    const got = expandedRows[i];
    for (const k of ['record_id', 'source_id', 'dataset_id', 'locator', 'actor_identity', 'identity_status', 'evidence_role', 'parent_id', 'thread_id', 'timestamp', 'engagement', 'group', 'text', 'context', 'raw_meta', 'engagement_tier', 'exploratory_sentiment']) {
      assert.deepEqual(got[k], orig[k], `row ${orig.record_id} column ${k} must remain identical`);
    }
    // Prepack scaffolding metadata must not pollute analysis-dataset.jsonl
    assert.equal(got.record_ids, undefined);
    assert.equal(got.centroid_similarity, undefined);
  }

  // Verify exact precedence: record_id > unit_id > cluster_id, and duplicate unit expanded cleanly!
  const byId = new Map(expandedRows.map((r) => [r.record_id, r]));
  assert.equal(byId.get('ds__r1').code, 'grip_issue', 'r1 gets cluster_assign code');
  assert.deepEqual(byId.get('ds__r1').entities, ['Northwind'], 'pre_tags merged cleanly on r1');
  assert.equal(byId.get('ds__r2').code, 'grip_audit_override', 'r2 gets record_id override while sharing unit with r1');
  assert.deepEqual(byId.get('ds__r2').friction_tags, ['防滑'], 'r2 retains cluster-level non-overridden field friction_tags');
  assert.deepEqual(byId.get('ds__r2').entities, ['Northwind'], 'duplicate record r2 also inherits unit pre_tags');
  assert.equal(byId.get('ds__r3').code, 'wet_surface_caution', 'r3 unit_id coding overrides cluster_id coding');
  assert.equal(byId.get('ds__r4').code, 'price_barrier');
  assert.deepEqual(byId.get('ds__r4').entities, ['Aster']);
  assert.equal(byId.get('ds__r5').code, 'price_barrier');
  assert.equal(byId.get('ds__r6').code, 'noise_non_substantive');
  assert.equal(byId.get('ds__r6').is_noise, true);
  assert.equal(byId.get('ds__r6').noise_reason, 'empty');
  assert.equal(byId.get('ds__r7').code, 'noise_non_substantive');
  assert.equal(byId.get('ds__r7').is_noise, true);
  assert.equal(byId.get('ds__r7').noise_reason, 'pure_symbol');

  // Seamless downstream consumption by corpus aggregate -> denominator === 7 (zero dropped rows!)
  const ledgerPath = path.join(dir, 'run', 'metrics-ledger.json');
  const aggRes = await runCli([
    'corpus', 'aggregate', outDatasetPath,
    '--corpus', corpusPath,
    '--by', 'code',
    '--partition', 'primary-theme',
    '--dims', 'sentiment,entities',
    '--out', ledgerPath,
  ]);
  assert.equal(aggRes.status, 0, `aggregate after expand failed: ${aggRes.stderr}`);
  const aggJson = JSON.parse(aggRes.stdout);
  assert.equal(aggJson.denominator, 7, 'downstream aggregate denominator must equal all 7 original records');
  assert.equal(aggJson.partition_sum, 7);
  assert.deepEqual(validateMetrics(JSON.parse(fs.readFileSync(ledgerPath, 'utf8'))).failures, []);

  // 2. Upstream derived column collision guard: default fails loudly; --conflict-prefix preserves upstream & writes prefixed column
  const collidingCodedPath = path.join(dir, 'coded-collision.jsonl');
  fs.writeFileSync(collidingCodedPath, unitMap.units.map((u) => JSON.stringify({
    unit_id: u.unit_id,
    code: u.is_noise ? 'noise' : 'calibrated_theme',
    exploratory_sentiment: 'calibrated_pos', // collides with upstream exploratory_sentiment!
  })).join('\n') + '\n', 'utf8');

  const blockedCollisionOut = path.join(dir, 'should-not-exist-collision.jsonl');
  const collBlockRes = await runCli([
    'corpus', 'expand', corpusPath,
    '--unit-map', prepackDir,
    '--coded', collidingCodedPath,
    '--out', blockedCollisionOut,
  ]);
  assert.equal(collBlockRes.status, 1, 'silent overwrite of upstream derived column MUST fail loudly without --conflict-prefix');
  assert.match(collBlockRes.stderr, /exploratory_sentiment|冲突|静默覆盖|conflict-prefix/i);
  assert.equal(fs.existsSync(blockedCollisionOut), false);

  const prefixedOut = path.join(dir, 'prefixed-dataset.jsonl');
  const collPrefixRes = await runCli([
    'corpus', 'expand', corpusPath,
    '--unit-map', prepackDir,
    '--coded', collidingCodedPath,
    '--conflict-prefix', 'calibrated_',
    '--out', prefixedOut,
  ]);
  assert.equal(collPrefixRes.status, 0, `expand with --conflict-prefix failed: ${collPrefixRes.stderr}`);
  const prefixedRows = fs.readFileSync(prefixedOut, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(prefixedRows[0].exploratory_sentiment, 'exploratory_neg', 'upstream derived column MUST remain untouched');
  assert.equal(prefixedRows[0].calibrated_exploratory_sentiment, 'calibrated_pos', 'colliding column MUST be written under --conflict-prefix');

  // 3. Hard failure guards (each exits 1 and writes zero output)
  const fullUnitCoded = unitMap.units.map((u) => ({ unit_id: u.unit_id, code: u.is_noise ? 'noise' : 'ok' }));
  const fullUnitPath = path.join(dir, 'full-unit.jsonl');
  fs.writeFileSync(fullUnitPath, `${fullUnitCoded.map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');

  // 3a. Refuses in-place overwrite of input corpus or coded file
  const inplaceCorpusRes = await runCli(['corpus', 'expand', corpusPath, '--unit-map', prepackDir, '--coded', fullUnitPath, '--out', corpusPath]);
  assert.equal(inplaceCorpusRes.status, 1);
  assert.match(inplaceCorpusRes.stderr, /原地|覆写|不可变/i);

  const inplaceCodedRes = await runCli(['corpus', 'expand', corpusPath, '--unit-map', prepackDir, '--coded', fullUnitPath, '--out', fullUnitPath]);
  assert.equal(inplaceCodedRes.status, 1);
  assert.match(inplaceCodedRes.stderr, /原地|覆写|不可变/i);

  // 3b. Missing unit coverage -> fails loudly
  const missingUnitPath = path.join(dir, 'missing-unit.jsonl');
  fs.writeFileSync(missingUnitPath, `${fullUnitCoded.slice(1).map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
  const missingOut = path.join(dir, 'never-missing.jsonl');
  const missingRes = await runCli(['corpus', 'expand', corpusPath, '--unit-map', prepackDir, '--coded', missingUnitPath, '--out', missingOut]);
  assert.equal(missingRes.status, 1);
  assert.match(missingRes.stderr, /遗漏|缺失|覆盖|missing/i);
  assert.equal(fs.existsSync(missingOut), false);

  // 3c. Uncovered noise units without --noise-code -> fails loudly
  const nonNoiseOnlyPath = path.join(dir, 'non-noise-only.jsonl');
  fs.writeFileSync(nonNoiseOnlyPath, `${unitMap.units.filter((u) => !u.is_noise).map((u) => JSON.stringify({ unit_id: u.unit_id, code: 'ok' })).join('\n')}\n`, 'utf8');
  const noNoiseOut = path.join(dir, 'never-noise.jsonl');
  const noNoiseRes = await runCli(['corpus', 'expand', corpusPath, '--unit-map', prepackDir, '--coded', nonNoiseOnlyPath, '--out', noNoiseOut]);
  assert.equal(noNoiseRes.status, 1);
  assert.equal(fs.existsSync(noNoiseOut), false);

  // 3d. Duplicate unit_id -> fails loudly
  const dupUnitPath = path.join(dir, 'dup-unit.jsonl');
  fs.writeFileSync(dupUnitPath, `${[...fullUnitCoded, fullUnitCoded[0]].map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
  const dupUnitRes = await runCli(['corpus', 'expand', corpusPath, '--unit-map', prepackDir, '--coded', dupUnitPath, '--out', path.join(dir, 'never-dup.jsonl')]);
  assert.equal(dupUnitRes.status, 1);
  assert.match(dupUnitRes.stderr, /重复|duplicate/i);

  // 3e. Unknown unit_id / cluster_id / record_id -> fails loudly
  const unknownUnitPath = path.join(dir, 'unknown-unit.jsonl');
  fs.writeFileSync(unknownUnitPath, `${[...fullUnitCoded, { unit_id: 'U9999', code: 'x' }].map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
  const unkRes = await runCli(['corpus', 'expand', corpusPath, '--unit-map', prepackDir, '--coded', unknownUnitPath, '--out', path.join(dir, 'never-unk.jsonl')]);
  assert.equal(unkRes.status, 1);
  assert.match(unkRes.stderr, /U9999/);

  // 3f. Origin column mutation on record_id override -> fails loudly
  const mutRecPath = path.join(dir, 'mut-record.jsonl');
  fs.writeFileSync(mutRecPath, `${JSON.stringify({ record_id: 'ds__r1', text: '被篡改的正文', code: 'grip_issue' })}\n`, 'utf8');
  const mutRecRes = await runCli(['corpus', 'expand', corpusPath, '--unit-map', prepackDir, '--coded', fullUnitPath, '--coded', mutRecPath, '--out', path.join(dir, 'never-mut.jsonl')]);
  assert.equal(mutRecRes.status, 1);
  assert.match(mutRecRes.stderr, /不可变|篡改|text/i);

  // 3g. Origin column smuggling on unit-level row -> fails loudly
  const mutUnitPath = path.join(dir, 'mut-unit.jsonl');
  fs.writeFileSync(mutUnitPath, `${fullUnitCoded.map((r, i) => (i === 0 ? { ...r, actor_identity: 'EvilBot' } : r)).map((r) => JSON.stringify(r)).join('\n')}\n`, 'utf8');
  const mutUnitRes = await runCli(['corpus', 'expand', corpusPath, '--unit-map', prepackDir, '--coded', mutUnitPath, '--out', path.join(dir, 'never-mutu.jsonl')]);
  assert.equal(mutUnitRes.status, 1);
  assert.match(mutUnitRes.stderr, /actor_identity|原始列|禁止/i);

  // 3h. Tampered unit-map.json missing a record_id -> fails loudly
  const badMap = structuredClone(unitMap);
  badMap.units[0].record_ids = badMap.units[0].record_ids.slice(0, 1);
  badMap.unit_to_record_ids[badMap.units[0].unit_id] = badMap.units[0].record_ids;
  const badMapPath = path.join(dir, 'bad-unit-map.json');
  fs.writeFileSync(badMapPath, JSON.stringify(badMap, null, 2), 'utf8');
  const badMapRes = await runCli(['corpus', 'expand', corpusPath, '--unit-map', badMapPath, '--coded', fullUnitPath, '--out', path.join(dir, 'never-badmap.jsonl')]);
  assert.equal(badMapRes.status, 1);
  assert.match(badMapRes.stderr, /unit-map|遗漏|缺失|不一致/i);

  // 4. Sampled route (--allow-uncoded): STILL emits 100% of original rows with explicit uncoded label
  const sampledOut = path.join(dir, 'sampled-dataset.jsonl');
  const sampledRes = await runCli([
    'corpus', 'expand', corpusPath,
    '--unit-map', prepackDir,
    '--coded', codedClustersPath,
    '--allow-uncoded',
    '--uncoded-code', 'unsampled',
    '--out', sampledOut,
  ]);
  assert.equal(sampledRes.status, 0, `sampled expand failed: ${sampledRes.stderr}`);
  const sampledRows = fs.readFileSync(sampledOut, 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(sampledRows.length, 7, 'even under --allow-uncoded, 100% of original rows MUST be preserved');
  assert.equal(sampledRows.find((r) => r.record_id === 'ds__r4').code, 'unsampled');
});

function rmDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}


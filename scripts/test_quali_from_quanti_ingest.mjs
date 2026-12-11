#!/usr/bin/env node
/**
 * Wave 2 Ticket #01 black-box CLI tests for `quali.mjs ingest --from-quanti-analysis` / `--quanti-run`,
 * declarative `--where` slicing, `raw_meta` + `record_id` preservation, `partial` coverage + blind spots,
 * `exploratory_columns` propagation (`exploratory_upstream_segment`), round-trip `Quali -> Quanti -> Quali`,
 * path-safety (`realpathSync`), and anti-laundering / integrity failure guards.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runQualiCli } from './quali.mjs';
import { CliExit } from './lib/cli-args.mjs';
import { invokeFactCheck } from './lib/fact-check-client.mjs';
import { runQuantiCli } from '../../planners-quanti-box/scripts/quanti.mjs';
import { CliExit as QuantiCliExit } from '../../planners-quanti-box/scripts/lib/cli-args.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

function sha256File(absPath) {
  return crypto.createHash('sha256').update(fs.readFileSync(absPath)).digest('hex');
}

function readJsonl(absPath) {
  const raw = fs.readFileSync(absPath, 'utf8').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line));
}

async function runQuali(args, { cwd = ROOT } = {}) {
  const prevCwd = process.cwd();
  const targetCwd = cwd ? path.resolve(cwd) : null;
  if (targetCwd && targetCwd !== prevCwd) process.chdir(targetCwd);
  try {
    const res = await runQualiCli(args);
    return {
      status: res?.code ?? 0,
      stdout: res?.stdout !== undefined && res?.stdout !== null && res.stdout !== '' ? `${res.stdout}\n` : '',
      stderr: res?.stderr !== undefined && res?.stderr !== null && res.stderr !== '' ? `${res.stderr}\n` : '',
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

async function runQuanti(args, { cwd = ROOT } = {}) {
  const prevCwd = process.cwd();
  const targetCwd = cwd ? path.resolve(cwd) : null;
  if (targetCwd && targetCwd !== prevCwd) process.chdir(targetCwd);
  try {
    const res = await runQuantiCli(args);
    return {
      status: res?.code ?? 0,
      stdout: res?.stdout !== undefined && res?.stdout !== null && res.stdout !== '' ? `${res.stdout}\n` : '',
      stderr: res?.stderr !== undefined && res?.stderr !== null && res.stderr !== '' ? `${res.stderr}\n` : '',
    };
  } catch (err) {
    if (err instanceof QuantiCliExit) {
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

function makeQuantiPlanAndSpec(runDir, {
  contextId = 'xhs-notes-study',
  classificationEnabled = false,
  exploratoryClaim = false,
} = {}) {
  const plan = {
    schema_version: '1.0',
    context_id: contextId,
    tier: 'standard',
    decision_question: '不同分层笔记在互动表现上是否存在差异？',
    decision_context: {
      known: ['拥有标准化笔记样本'],
      unknown: ['缺少投放成本字段'],
    },
    primary_method: 'descriptive-comparative',
    secondary_methods: [],
    classification_enabled: classificationEnabled,
    viability: { status: 'ok', fatal_override_approved: false, fork_scope: null },
    dedup_policy: { entity_key: null, policy: 'none' },
    metric_contracts: [
      {
        contract_id: 'note-count',
        observation_unit: '笔记',
        definition: '样本笔记数',
        denominator: null,
        allowed_uses: ['规模描述'],
        forbidden_uses: ['因果推断'],
      },
      {
        contract_id: 'avg-likes',
        observation_unit: '笔记',
        definition: '平均点赞数',
        denominator: '样本笔记数',
        allowed_uses: ['描述对比'],
        forbidden_uses: ['因果推断'],
      },
    ],
    planned_views: [
      { view_id: 'brand-likes-bar', relation: '品牌与平均点赞对比', status: 'keep', omission_reason: null },
    ],
    confirmation_scope: '用户已确认基于当前样本做描述性对比与行级分层回写，不做因果推断。',
  };
  fs.writeFileSync(path.join(runDir, 'plan.json'), JSON.stringify(plan, null, 2), 'utf8');

  const spec = {
    schema_version: '3.1',
    context_id: contextId,
    title: '小红书笔记定量分层分析',
    subtitle: '用于 Quanti -> Quali 反向交接测试。',
    tier: 'standard',
    confirmation_scope: '用户已确认基于当前样本做描述性对比与行级分层回写，不做因果推断。',
    meta: { 样本规模: '{{metric:total_notes}}' },
    metrics: {
      total_notes: { result_id: 'total_notes', format: 'number', digits: 0, unit: '篇' },
      avg_likes: { result_id: 'avg_likes', format: 'number', digits: 0, unit: '赞' },
    },
    facts: [
      {
        fact_id: 'f-scale',
        type: 'fact',
        robustness_status: 'verified',
        title: '样本规模与均值概览',
        text: '共纳入 {{metric:total_notes}}，平均点赞为 {{metric:avg_likes}}。',
        result_refs: ['total_notes', 'avg_likes', 'brand_likes_series'],
        source: '规范化笔记样本',
        limitations: ['样本量较小'],
      },
    ],
    judgments: [
      {
        judgment_id: 'j-scale',
        title: '当前样本呈现分层互动差异，建议交接定性箱深挖内容机制',
        fact_refs: ['f-scale'],
        result_refs: ['total_notes', 'avg_likes'],
        interpretation: '样本均值达到 {{metric:avg_likes}}，需结合定性内容结构进一步验证。',
        decision_change: '暂缓全量调整策略，待定性深挖后复核。',
        counterevidence: ['样本仅 {{metric:total_notes}}，单条波动影响大。'],
        limitation: '仅反映当前描述性样本，不证明因果关系。',
        claim_status: exploratoryClaim ? 'exploratory' : 'conditional',
        action_status: 'data-needed',
        action: '交接定性箱开展内容结构解码后再评估策略动作。',
      },
    ],
    hero: {
      judgment_id: 'j-scale',
      eyebrow: 'DECISION REPORT',
      answer: '当前共纳入 {{metric:total_notes}}，均值 {{metric:avg_likes}}，需定性解码后再决策。',
      evidence: ['样本量 {{metric:total_notes}}，平均点赞 {{metric:avg_likes}}。'],
      kpis: [
        { label: '样本规模', metric: 'total_notes', note: '全量入库' },
        { label: '平均点赞', metric: 'avg_likes', note: '描述均值' },
      ],
      conclusions: [{ judgment_id: 'j-scale', summary: '待定性深挖复核。', target: 'sec-scale' }],
    },
    sections: [
      {
        id: 'sec-scale',
        judgment_id: 'j-scale',
        nav: '分层概览',
        lede: '核对样本规模与各品牌平均点赞。',
        charts: [
          {
            view_id: 'brand-likes-bar',
            type: 'bar',
            kicker: 'LIKES',
            title: '各品牌平均点赞对比',
            reading_guide: '比较两品牌平均点赞柱长差异。',
            result_refs: ['avg_likes'],
            data_ref: 'brand_likes_series',
            source: '规范化笔记样本',
            denominator: '全部样本笔记',
            note: '仅作描述性对比。',
          },
        ],
      },
    ],
    methodology: [{ title: '方法与确认范围', content: ['方案确认已锁定仅做描述性对比。'] }],
  };
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(spec, null, 2), 'utf8');
}

async function buildLiveQuantiRun(baseDir, {
  csvText,
  contextId = 'xhs-notes-study',
  emitDerived = true,
  derivedBodyJs = null,
  partialCoverage = false,
  classificationAudit = null,
  exploratoryClaim = false,
} = {}) {
  const rawDir = path.join(baseDir, 'quanti-raw');
  const runDir = path.join(baseDir, 'quanti-run');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.mkdirSync(path.join(runDir, 'work'), { recursive: true });

  const csvPath = path.join(rawDir, 'notes.csv');
  fs.writeFileSync(csvPath, csvText, 'utf8');

  const profilePath = path.join(runDir, 'data-profile.json');
  const inspRes = await runQuanti(['inspect', csvPath, '--output', profilePath], { cwd: baseDir });
  assert.equal(inspRes.status, 0, `quanti inspect failed: ${inspRes.stderr}`);
  const profile = JSON.parse(fs.readFileSync(profilePath, 'utf8'));

  const normArgs = [
    'normalize', csvPath,
    '--output', runDir,
    '--source-snapshot', profile.snapshot.sha256,
    '--provenance', 'source',
  ];
  if (partialCoverage) {
    normArgs.push(
      '--coverage', 'partial',
      '--read-scope', '2026年Q1前6条样本笔记',
      '--gap-scope', '2026年Q2及之后大促期笔记尚未导出',
      '--reason', 'Q1阶段性截断导出',
      '--impact', '大促期流量波动未纳入定量分层均值',
    );
  }
  const normRes = await runQuanti(normArgs, { cwd: baseDir });
  assert.equal(normRes.status, 0, `quanti normalize failed: ${normRes.stderr}`);

  makeQuantiPlanAndSpec(runDir, {
    contextId,
    classificationEnabled: Boolean(classificationAudit),
    exploratoryClaim,
  });

  if (classificationAudit) {
    const baseRows = readJsonl(path.join(runDir, 'analysis-dataset.jsonl'));
    const auditDoc = typeof classificationAudit === 'function'
      ? classificationAudit(baseRows.map((r) => r.record_id))
      : classificationAudit;
    fs.writeFileSync(path.join(runDir, 'classification-audit.json'), JSON.stringify(auditDoc, null, 2), 'utf8');
  }

  const computeScript = path.join(runDir, 'work', 'compute_notes.mjs');
  const defaultDerivedJs = `
    fs.writeFileSync(
      process.env.QUANTI_DERIVED_OUT,
      rows.map((r) => JSON.stringify({
        record_id: r.record_id,
        viral_tier: r.likes >= 1200 ? 'top_5pct' : (r.likes >= 700 ? 'mid_tier' : 'baseline'),
        eng_rate: Number((r.saves / r.likes).toFixed(4)),
        is_vip: r.likes >= 1200,
        score_bucket: r.likes >= 1200 ? 5 : 2,
      })).join('\\n') + '\\n',
    );
  `;
  fs.writeFileSync(computeScript, `
import fs from 'node:fs';
import path from 'node:path';
const rows = fs.readFileSync(path.join(process.env.QUANTI_RUN_DIR, 'analysis-dataset.jsonl'), 'utf8')
  .trim().split('\\n').map((l) => JSON.parse(l));
${emitDerived ? (derivedBodyJs ?? defaultDerivedJs) : '// no derived columns emitted'}
const avgLikes = Math.round(rows.reduce((s, r) => s + Number(r.likes || 0), 0) / rows.length);
const byBrand = new Map();
for (const r of rows) {
  const b = r.brand || 'Unknown';
  const cur = byBrand.get(b) || { sum: 0, n: 0 };
  cur.sum += Number(r.likes || 0);
  cur.n += 1;
  byBrand.set(b, cur);
}
fs.writeFileSync(process.env.QUANTI_OUT, JSON.stringify({
  schema_version: '3.1',
  input: { transformation_version: 'wave2-q2q-v1' },
  results: {
    total_notes: { contract_id: 'note-count', kind: 'scalar', value: rows.length },
    avg_likes: { contract_id: 'avg-likes', kind: 'scalar', value: avgLikes },
    brand_likes_series: {
      contract_id: 'avg-likes',
      kind: 'series',
      value: [...byBrand.entries()].map(([label, v]) => ({ label, value: Math.round(v.sum / v.n) })),
    },
  },
}, null, 2));
`, 'utf8');

  const compRes = await runQuanti(['compute', '--script', computeScript, '--run-dir', runDir], { cwd: baseDir });
  assert.equal(compRes.status, 0, `quanti compute failed:\n${compRes.stdout}\n${compRes.stderr}`);
  const rendRes = await runQuanti(['render', runDir], { cwd: baseDir });
  assert.equal(rendRes.status, 0, `quanti render failed:\n${rendRes.stdout}\n${rendRes.stderr}`);
  const chkRes = await runQuanti(['check', runDir, '--stage', 'final', '--json'], { cwd: baseDir });
  assert.equal(chkRes.status, 0, `quanti check --stage final failed:\n${chkRes.stdout}\n${chkRes.stderr}`);

  return { runDir, rawDir, csvPath, checkReport: JSON.parse(chkRes.stdout) };
}

test('Slice 1: ingest --help documents reverse intake flags, and ingest --from-quanti-analysis / --quanti-run ingests live enriched & base Quanti runs preserving record_id, raw_meta, lineage, blind_spots, and full corpus toolkit compatibility', async (t) => {
  // 1a. Help documents all Wave 2 ingest flags
  const helpRes = await runQuali(['ingest', '--help']);
  assert.equal(helpRes.status, 0);
  for (const token of [
    '--from-quanti-analysis',
    '--quanti-run',
    '--where',
    '--text-field',
    '--group-field',
    '--actor-field',
    '--role',
    '--identity-status',
  ]) {
    assert.ok(helpRes.stdout.includes(token), `ingest --help must document ${token}`);
  }

  const rootHelp = await runQuali(['--help']);
  assert.equal(rootHelp.status, 0);
  assert.match(rootHelp.stdout, /--from-quanti-analysis/);

  // 1b. Live Quanti run with enriched-dataset.jsonl + upstream partial blind spot
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-w2-s1-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const csvText = [
    'note_id,author,brand,likes,saves,post_body',
    'n1,作者甲,BrandA,1500,450,实测跑鞋缓震回弹表现扎实，但是湿滑瓷砖抓地偏弱',
    'n2,作者乙,BrandA,800,120,日常通勤穿起来轻便舒服，配色耐看',
    'n3,作者丙,BrandB,2000,700,高藏低赞深度测评，拆解中底材料与透气结构',
    'n4,作者丁,BrandB,400,40,普通开箱记录，暂时没有明显亮点',
    'n5,作者甲,BrandA,1300,390,第二次长距离拉练回访，鞋面包裹稳定但是透气一般',
    'n6,作者戊,BrandB,500,50,外观尚可，但是性价比不如去年款',
  ].join('\n') + '\n';

  const quanti = await buildLiveQuantiRun(tmp, {
    csvText,
    contextId: 'xhs-notes-study',
    emitDerived: true,
    partialCoverage: true,
  });

  const enrichedRows = readJsonl(path.join(quanti.runDir, 'enriched-dataset.jsonl'));
  assert.equal(enrichedRows.length, 6);

  // 1c. Run quali ingest --from-quanti-analysis (full dataset, explicit mappings)
  const qualiOut = path.join(tmp, 'quali-out-full');
  const ingRes = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    qualiOut,
    '--text-field', 'post_body',
    '--group-field', 'viral_tier',
    '--actor-field', 'author',
    '--role', 'consumer_spontaneous',
    '--identity-status', 'inferred',
  ], { cwd: tmp });
  assert.equal(ingRes.status, 0, `ingest --from-quanti-analysis failed:\n${ingRes.stdout}\n${ingRes.stderr}`);

  const receipt = JSON.parse(ingRes.stdout);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.command, 'ingest');
  assert.equal(receipt.total_records, 6);
  assert.equal(receipt.registered_sources, 1);
  assert.equal(receipt.quanti_handoff.source_id, 'quanti-xhs-notes-study');
  assert.equal(receipt.quanti_handoff.provenance, 'verified_derived');
  assert.equal(receipt.quanti_handoff.upstream_total_records, 6);
  assert.equal(receipt.quanti_handoff.matched_records, 6);
  assert.equal(receipt.quanti_handoff.excluded_records, 0);
  assert.equal(receipt.quanti_handoff.coverage_status, 'full');
  assert.deepEqual(receipt.quanti_handoff.derived_columns, ['viral_tier', 'eng_rate', 'is_vip', 'score_bucket']);
  assert.deepEqual(receipt.quanti_handoff.exploratory_columns, []);
  assert.equal(receipt.quanti_handoff.exploratory_upstream_segment, false);
  assert.ok(receipt.quanti_handoff.inherited_blind_spots >= 1);

  // Verify normalized-corpus.jsonl preserves exact upstream record_id verbatim & carries all cols into raw_meta
  const corpusPath = path.join(qualiOut, 'normalized-corpus.jsonl');
  const corpusRows = readJsonl(corpusPath);
  assert.equal(corpusRows.length, 6);
  assert.deepEqual(
    corpusRows.map((r) => r.record_id),
    enrichedRows.map((r) => r.record_id),
    'must preserve exact upstream record_id verbatim in original order (never re-minting)',
  );
  assert.equal(corpusRows[0].source_id, 'quanti-xhs-notes-study');
  assert.equal(corpusRows[0].dataset_id, 'quanti-xhs-notes-study');
  assert.equal(corpusRows[0].text, '实测跑鞋缓震回弹表现扎实，但是湿滑瓷砖抓地偏弱');
  assert.equal(corpusRows[0].group, 'top_5pct');
  assert.equal(corpusRows[0].actor_identity, '作者甲');
  assert.equal(corpusRows[0].identity_status, 'inferred');
  assert.equal(corpusRows[0].evidence_role, 'consumer_spontaneous');
  assert.equal(corpusRows[0].raw_meta.likes, 1500);
  assert.equal(corpusRows[0].raw_meta.saves, 450);
  assert.equal(corpusRows[0].raw_meta.viral_tier, 'top_5pct');
  assert.equal(corpusRows[0].raw_meta.eng_rate, 0.3);
  assert.equal(corpusRows[0].raw_meta.is_vip, true);
  assert.equal(corpusRows[0].raw_meta.score_bucket, 5);
  assert.equal(corpusRows[0].raw_meta.brand, 'BrandA');

  // Verify source-index.json passes planners-fact-check ledger validate --strict-files with 0 errors and 0 warnings
  const siPath = path.join(qualiOut, 'source-index.json');
  const fcVal = await invokeFactCheck(['ledger', 'validate', siPath, '--strict-files']);
  assert.equal(fcVal.status, 0, `source-index validate failed:\n${fcVal.stdout}\n${fcVal.stderr}`);
  assert.equal(fcVal.json.valid, true);
  assert.deepEqual(fcVal.json.errors, []);
  assert.deepEqual(fcVal.json.warnings, []);

  const siDoc = JSON.parse(fs.readFileSync(siPath, 'utf8'));
  assert.equal(siDoc.contract_version, 'source-index/3.0.0');
  assert.equal(siDoc.sources.length, 1);
  assert.equal(siDoc.sources[0].source_id, 'quanti-xhs-notes-study');
  assert.equal(siDoc.sources[0].provenance, 'verified_derived');
  assert.equal(siDoc.sources[0].audit_layer.mode, 'verified_analysis');
  assert.equal(siDoc.sources[0].coverage.status, 'full');
  assert.equal(siDoc.sources[0].coverage.counts.logical_records, 6);
  assert.ok(
    siDoc.blind_spots.some((b) => b.gap_scope.includes('2026年Q2及之后大促期笔记尚未导出')),
    'must inherit upstream Quanti blind_spots[]',
  );

  // 1d. Verify corpus profile / sample / search / group / prepack / expand / aggregate work seamlessly with quantitative raw_meta
  const profRes = await runQuali(['corpus', 'profile', corpusPath]);
  assert.equal(profRes.status, 0, profRes.stderr);
  const profJson = JSON.parse(profRes.stdout);
  assert.equal(profJson.total_records, 6);
  assert.ok(profJson.breakdowns.by_group.some((b) => b.key === 'top_5pct' && b.count === 3));

  const sampRes = await runQuali(['corpus', 'sample', corpusPath, '--strategy', 'stratified', '--by', 'raw_meta.viral_tier', '--n', '3', '--seed', '7']);
  assert.equal(sampRes.status, 0, sampRes.stderr);
  const sampJson = JSON.parse(sampRes.stdout);
  assert.equal(sampJson.returned_n, 3);
  assert.equal(sampJson.strata_counts.top_5pct, 1);
  assert.equal(sampJson.strata_counts.mid_tier, 1);
  assert.equal(sampJson.strata_counts.baseline, 1);

  const searchRes = await runQuali(['corpus', 'search', corpusPath, '--group', 'top_5pct', '--contrastive']);
  assert.equal(searchRes.status, 0, searchRes.stderr);
  const searchJson = JSON.parse(searchRes.stdout);
  assert.equal(searchJson.total_matches, 2);

  const grpRes = await runQuali(['corpus', 'group', corpusPath, '--by', 'actor', '--min-size', '2']);
  assert.equal(grpRes.status, 0, grpRes.stderr);
  const grpJson = JSON.parse(grpRes.stdout);
  assert.equal(grpJson.returned, 1);
  assert.equal(grpJson.groups[0].actor_identity, '作者甲');

  const prepackDir = path.join(qualiOut, 'prepack');
  const preRes = await runQuali(['corpus', 'prepack', corpusPath, '--out-dir', prepackDir]);
  assert.equal(preRes.status, 0, preRes.stderr);
  const codedFile = path.join(qualiOut, 'coded.jsonl');
  fs.writeFileSync(
    codedFile,
    corpusRows.map((r) => JSON.stringify({ record_id: r.record_id, code: r.raw_meta.viral_tier === 'top_5pct' ? '深度实测' : '日常反馈' })).join('\n') + '\n',
    'utf8',
  );
  const expandedDataset = path.join(qualiOut, 'analysis-dataset.jsonl');
  const expRes = await runQuali(['corpus', 'expand', corpusPath, '--unit-map', prepackDir, '--coded', codedFile, '--out', expandedDataset]);
  assert.equal(expRes.status, 0, expRes.stderr);
  const aggRes = await runQuali(['corpus', 'aggregate', expandedDataset, '--corpus', corpusPath, '--by', 'code', '--cross', 'raw_meta.viral_tier']);
  assert.equal(aggRes.status, 0, aggRes.stderr);
  const aggJson = JSON.parse(aggRes.stdout);
  assert.equal(aggJson.cross_tab.cells.top_5pct.total, 3);

  // 1e. Alias --quanti-run + fallback to base analysis-dataset.jsonl (no QUANTI_DERIVED_OUT) + automatic default `text` column
  const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-w2-s1-base-'));
  t.after(() => fs.rmSync(baseTmp, { recursive: true, force: true }));
  const quantiBase = await buildLiveQuantiRun(baseTmp, {
    csvText: [
      'note_id,brand,likes,saves,text',
      'b1,BrandA,1200,300,默认文本列自动识别测试第一条',
      'b2,BrandB,800,100,默认文本列自动识别测试第二条',
    ].join('\n') + '\n',
    contextId: 'base-fallback-study',
    emitDerived: false,
  });
  const qualiBaseOut = path.join(baseTmp, 'quali-base-out');
  const aliasRes = await runQuali(['ingest', '--quanti-run', quantiBase.runDir, qualiBaseOut], { cwd: baseTmp });
  assert.equal(aliasRes.status, 0, `ingest --quanti-run failed:\n${aliasRes.stdout}\n${aliasRes.stderr}`);
  const aliasJson = JSON.parse(aliasRes.stdout);
  assert.equal(aliasJson.quanti_handoff.analysis_dataset_rel_path, 'analysis-dataset.jsonl');
  assert.equal(aliasJson.quanti_handoff.text_field, 'text');
  assert.equal(aliasJson.total_records, 2);
  const baseFcVal = await invokeFactCheck(['ledger', 'validate', path.join(qualiBaseOut, 'source-index.json'), '--strict-files']);
  assert.equal(baseFcVal.status, 0, baseFcVal.stdout + baseFcVal.stderr);
});

test('Slice 2: repeatable --where col=val1,val2 (AND across flags, OR across commas, type-normalized matching) locks coverage=partial with exact matched/total read_scope, gap_scope, and blind_spots[] iff matched < total', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-w2-s2-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const csvText = [
    'note_id,author,brand,likes,saves,text',
    'n1,作者甲,BrandA,1500,450,爆文笔记一：缓震表现扎实',
    'n2,作者乙,BrandA,800,120,中腰笔记二：通勤穿着轻便',
    'n3,作者丙,BrandB,2000,700,爆文笔记三：高藏深度拆解',
    'n4,作者丁,BrandB,400,40,长尾笔记四：普通开箱记录',
    'n5,作者戊,BrandA,1300,390,爆文笔记五：长距离实测反馈',
    'n6,作者己,BrandB,500,50,长尾笔记六：外观普通无亮点',
  ].join('\n') + '\n';

  const quanti = await buildLiveQuantiRun(tmp, {
    csvText,
    contextId: 'slice-where-study',
    emitDerived: true,
    derivedBodyJs: `
      fs.writeFileSync(
        process.env.QUANTI_DERIVED_OUT,
        rows.map((r, i) => JSON.stringify({
          record_id: r.record_id,
          viral_tier: r.likes >= 1200 ? 'top_5pct' : (r.likes >= 700 ? 'mid_tier' : 'baseline'),
          is_vip: r.likes >= 1200,
          score_bucket: r.likes >= 1200 ? 5 : (r.likes >= 700 ? 3 : 1),
          opt_flag: i === 3 ? null : 'ok',
          tags: r.likes >= 1200 ? ['high_save', 'verified_hit'] : ['ordinary'],
        })).join('\\n') + '\\n',
      );
    `,
    partialCoverage: true,
  });

  const enrichedRows = readJsonl(path.join(quanti.runDir, 'enriched-dataset.jsonl'));
  assert.equal(enrichedRows.length, 6);

  // 2a. Repeatable --where (AND across flags, OR across commas) + numeric & boolean type-normalized comparison
  const outSlice = path.join(tmp, 'quali-sliced');
  const sliceRes = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outSlice,
    '--where', 'viral_tier=top_5pct,mid_tier',
    '--where', 'brand=BrandA',
    '--where', 'is_vip=true',
    '--where', 'score_bucket=5.0',
    '--group-field', 'brand',
  ], { cwd: tmp });
  assert.equal(sliceRes.status, 0, `sliced ingest failed:\n${sliceRes.stdout}\n${sliceRes.stderr}`);

  const sliceJson = JSON.parse(sliceRes.stdout);
  assert.equal(sliceJson.total_records, 2);
  assert.equal(sliceJson.quanti_handoff.upstream_total_records, 6);
  assert.equal(sliceJson.quanti_handoff.matched_records, 2);
  assert.equal(sliceJson.quanti_handoff.excluded_records, 4);
  assert.equal(sliceJson.quanti_handoff.coverage_status, 'partial');
  assert.equal(
    sliceJson.quanti_handoff.where_expression,
    'viral_tier in [top_5pct, mid_tier] AND brand in [BrandA] AND is_vip in [true] AND score_bucket in [5.0]',
  );
  assert.ok(sliceJson.quanti_handoff.added_blind_spots.includes('slice'));

  const slicedCorpus = readJsonl(path.join(outSlice, 'normalized-corpus.jsonl'));
  assert.deepEqual(
    slicedCorpus.map((r) => r.record_id),
    [enrichedRows[0].record_id, enrichedRows[4].record_id],
    'must match exact BrandA + top_5pct/mid_tier + is_vip=true + score_bucket=5 rows preserving record_ids',
  );

  // Verify source-index.json coverage=partial, exact read_scope/gap_scope, counts, inherited + slice blind spots, 0 warnings/errors
  const siPath = path.join(outSlice, 'source-index.json');
  const fcVal = await invokeFactCheck(['ledger', 'validate', siPath, '--strict-files']);
  assert.equal(fcVal.status, 0, `sliced source-index validate failed:\n${fcVal.stdout}\n${fcVal.stderr}`);
  assert.deepEqual(fcVal.json.errors, []);
  assert.deepEqual(fcVal.json.warnings, []);

  const siDoc = JSON.parse(fs.readFileSync(siPath, 'utf8'));
  const srcEntry = siDoc.sources[0];
  assert.equal(srcEntry.coverage.status, 'partial');
  assert.equal(
    srcEntry.coverage.read_scope,
    'viral_tier in [top_5pct, mid_tier] AND brand in [BrandA] AND is_vip in [true] AND score_bucket in [5.0] (2/6 records)',
  );
  assert.equal(srcEntry.coverage.counts.logical_records, 2);
  assert.equal(srcEntry.coverage.counts.upstream_total_records, 6);
  assert.equal(srcEntry.coverage.counts.excluded_records, 4);
  assert.ok(srcEntry.coverage.reason && srcEntry.coverage.impact_if_incomplete);

  const sliceSpot = siDoc.blind_spots.find((b) => b.gap_scope.includes('4/6 records excluded'));
  assert.ok(sliceSpot, `expected slice blind spot with 4/6 excluded, got ${JSON.stringify(siDoc.blind_spots)}`);
  assert.equal(sliceSpot.source_id, 'quanti-slice-where-study');
  assert.equal(
    sliceSpot.gap_scope,
    '4/6 records excluded by quantitative slice filter (viral_tier in [top_5pct, mid_tier] AND brand in [BrandA] AND is_vip in [true] AND score_bucket in [5.0])',
  );
  // Upstream blind spot still inherited alongside slice blind spot!
  assert.ok(siDoc.blind_spots.some((b) => b.gap_scope.includes('2026年Q2及之后大促期笔记尚未导出')));

  // 2b. Array cell matching (`tags=high_save`) and null literal matching (`opt_flag=null`)
  const outNull = path.join(tmp, 'quali-null');
  const nullRes = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outNull,
    '--where', 'opt_flag=null',
  ], { cwd: tmp });
  assert.equal(nullRes.status, 0, nullRes.stderr);
  assert.deepEqual(
    readJsonl(path.join(outNull, 'normalized-corpus.jsonl')).map((r) => r.record_id),
    [enrichedRows[3].record_id],
  );

  const outArr = path.join(tmp, 'quali-arr');
  const arrRes = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outArr,
    '--where', 'tags=verified_hit',
  ], { cwd: tmp });
  assert.equal(arrRes.status, 0, arrRes.stderr);
  assert.equal(JSON.parse(arrRes.stdout).total_records, 3);

  // 2c. When --where matches 100% of rows (matched === total), coverage stays `full` and NO slice blind spot is added
  const outAllMatched = path.join(tmp, 'quali-all-matched');
  const allRes = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outAllMatched,
    '--where', 'brand=BrandA,BrandB',
  ], { cwd: tmp });
  assert.equal(allRes.status, 0, allRes.stderr);
  const allJson = JSON.parse(allRes.stdout);
  assert.equal(allJson.quanti_handoff.matched_records, 6);
  assert.equal(allJson.quanti_handoff.excluded_records, 0);
  assert.equal(allJson.quanti_handoff.coverage_status, 'full');
  assert.deepEqual(allJson.quanti_handoff.added_blind_spots, []);
  const allSi = JSON.parse(fs.readFileSync(path.join(outAllMatched, 'source-index.json'), 'utf8'));
  assert.equal(allSi.sources[0].coverage.status, 'full');
  assert.equal(allSi.blind_spots.some((b) => b.gap_scope.includes('excluded by quantitative slice filter')), false);
  const allFcVal = await invokeFactCheck(['ledger', 'validate', path.join(outAllMatched, 'source-index.json'), '--strict-files']);
  assert.equal(allFcVal.status, 0, allFcVal.stdout + allFcVal.stderr);
});

function makeDowngradedClassificationAudit(recordIds) {
  return {
    schema_version: '2.0',
    sample_plan: '分层抽取边界与随机样本执行两轮语义复核。',
    agreement_threshold: 0.85,
    review_rounds: [
      {
        round: 1,
        summary: '首轮抽检',
        sampled_rows: [
          { record_id: recordIds[0], initial_label: '测评', reviewed_label: '测评', agreed: true, note: '一致' },
          { record_id: recordIds[1], initial_label: '种草', reviewed_label: '测评', agreed: false, note: '边界模糊' },
        ],
      },
      {
        round: 2,
        summary: '二轮复核',
        sampled_rows: [
          { record_id: recordIds[2], initial_label: '测评', reviewed_label: '测评', agreed: true, note: '一致' },
          { record_id: recordIds[3], initial_label: '种草', reviewed_label: '测评', agreed: false, note: '仍存在边界分歧' },
        ],
      },
    ],
    revision_delta: {
      changed_rows: 1,
      total_rows: recordIds.length,
      share_changed: Number((1 / recordIds.length).toFixed(4)),
      class_shift_summary: '边界样本存在标签漂移。',
    },
    disagreements: ['种草与测评边界模糊'],
    baseline_alignment: { has_baseline: false },
    status: 'exploratory',
  };
}

test('Slice 3: upstream exploratory_columns propagates exploratory_upstream_segment blind spot for active (--where/--group-field/--text-field/--actor-field) AND carried/inherited exploratory columns', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-w2-s3-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const csvText = [
    'note_id,brand,likes,saves,text',
    'n1,BrandA,1400,420,横向对比实测参数与缓震表现',
    'n2,BrandA,800,100,通勤好物分享种草记录',
    'n3,BrandB,1800,600,深度拆解中底结构测评报告',
    'n4,BrandB,450,60,日常上脚体验种草笔记',
  ].join('\n') + '\n';

  const quanti = await buildLiveQuantiRun(tmp, {
    csvText,
    contextId: 'exploratory-cls-study',
    emitDerived: true,
    exploratoryClaim: true,
    classificationAudit: (rids) => makeDowngradedClassificationAudit(rids),
    derivedBodyJs: `
      const labels = ['测评', '种草', '测评', '种草'];
      fs.writeFileSync(
        process.env.QUANTI_DERIVED_OUT,
        rows.map((r, i) => JSON.stringify({
          record_id: r.record_id,
          content_type: labels[i],
          viral_tier: r.likes >= 1400 ? 'top_5pct' : 'baseline',
          eng_rate: Number((r.saves / r.likes).toFixed(4)),
        })).join('\\n') + '\\n',
      );
    `,
  });

  // Verify Quanti indeed marked content_type as exploratory_columns
  const vaDoc = JSON.parse(fs.readFileSync(path.join(quanti.runDir, 'verified-analysis.json'), 'utf8'));
  const dsArt = vaDoc.analysis_artifacts.find((a) => a.role === 'analysis_dataset');
  assert.deepEqual(dsArt.exploratory_columns, ['content_type']);

  // 3a. --where hits exploratory column -> emits BOTH slice and exploratory_upstream_segment blind spots
  const outWhere = path.join(tmp, 'quali-exp-where');
  const resWhere = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outWhere,
    '--where', 'content_type=测评',
  ], { cwd: tmp });
  assert.equal(resWhere.status, 0, resWhere.stderr);
  const jsonWhere = JSON.parse(resWhere.stdout);
  assert.equal(jsonWhere.quanti_handoff.exploratory_upstream_segment, true);
  assert.deepEqual(jsonWhere.quanti_handoff.exploratory_segment_hits, [
    { column: 'content_type', used_by: ['where'] },
  ]);
  assert.deepEqual(jsonWhere.quanti_handoff.added_blind_spots, ['slice', 'exploratory_upstream_segment']);

  const siWhere = JSON.parse(fs.readFileSync(path.join(outWhere, 'source-index.json'), 'utf8'));
  assert.ok(
    siWhere.blind_spots.some((b) => b.gap_scope.includes('exploratory_upstream_segment') && b.gap_scope.includes('content_type')),
    `expected exploratory_upstream_segment blind spot, got ${JSON.stringify(siWhere.blind_spots)}`,
  );
  assert.ok(siWhere.blind_spots.some((b) => b.gap_scope.includes('2/4 records excluded')));
  const valWhere = await invokeFactCheck(['ledger', 'validate', path.join(outWhere, 'source-index.json'), '--strict-files']);
  assert.equal(valWhere.status, 0, valWhere.stdout + valWhere.stderr);
  assert.deepEqual(valWhere.json.warnings, []);

  // 3b. --group-field hits exploratory column (even without --where, full coverage) -> emits exploratory_upstream_segment
  const outGroup = path.join(tmp, 'quali-exp-group');
  const resGroup = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outGroup,
    '--group-field', 'content_type',
  ], { cwd: tmp });
  assert.equal(resGroup.status, 0, resGroup.stderr);
  const jsonGroup = JSON.parse(resGroup.stdout);
  assert.equal(jsonGroup.quanti_handoff.coverage_status, 'full');
  assert.equal(jsonGroup.quanti_handoff.exploratory_upstream_segment, true);
  assert.deepEqual(jsonGroup.quanti_handoff.exploratory_segment_hits, [
    { column: 'content_type', used_by: ['group-field'] },
  ]);
  assert.deepEqual(jsonGroup.quanti_handoff.added_blind_spots, ['exploratory_upstream_segment']);
  const siGroup = JSON.parse(fs.readFileSync(path.join(outGroup, 'source-index.json'), 'utf8'));
  assert.ok(siGroup.blind_spots.some((b) => b.gap_scope.includes('exploratory_upstream_segment') && b.gap_scope.includes('content_type')));
  const valGroup = await invokeFactCheck(['ledger', 'validate', path.join(outGroup, 'source-index.json'), '--strict-files']);
  assert.equal(valGroup.status, 0, valGroup.stdout + valGroup.stderr);

  // 3c. Both --where and --group-field hit same exploratory column -> merged cleanly
  const outBoth = path.join(tmp, 'quali-exp-both');
  const resBoth = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outBoth,
    '--where', 'content_type=测评',
    '--group-field', 'content_type',
  ], { cwd: tmp });
  assert.equal(resBoth.status, 0, resBoth.stderr);
  assert.deepEqual(JSON.parse(resBoth.stdout).quanti_handoff.exploratory_segment_hits, [
    { column: 'content_type', used_by: ['where', 'group-field'] },
  ]);

  // 3d. Non-exploratory --where & --group-field while exploratory column is carried in raw_meta -> STILL emits exploratory_upstream_segment distinguishing inherited_column!
  const outCarried = path.join(tmp, 'quali-exp-carried');
  const resCarried = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outCarried,
    '--where', 'viral_tier=top_5pct',
    '--group-field', 'brand',
  ], { cwd: tmp });
  assert.equal(resCarried.status, 0, resCarried.stderr);
  const jsonCarried = JSON.parse(resCarried.stdout);
  assert.equal(jsonCarried.quanti_handoff.exploratory_upstream_segment, true);
  assert.deepEqual(jsonCarried.quanti_handoff.exploratory_segment_hits, [
    { column: 'content_type', used_by: ['inherited_column'] },
  ]);
  assert.deepEqual(jsonCarried.quanti_handoff.exploratory_active_columns, []);
  assert.deepEqual(jsonCarried.quanti_handoff.exploratory_inherited_columns, ['content_type']);
  assert.deepEqual(jsonCarried.quanti_handoff.exploratory_columns, ['content_type']);
  assert.deepEqual(jsonCarried.quanti_handoff.added_blind_spots, ['slice', 'exploratory_upstream_segment']);
  const siCarried = JSON.parse(fs.readFileSync(path.join(outCarried, 'source-index.json'), 'utf8'));
  assert.ok(
    siCarried.blind_spots.some((b) => b.gap_scope.includes('exploratory_upstream_segment') && b.gap_scope.includes('content_type') && b.gap_scope.includes('inherited_column')),
    `expected inherited exploratory_upstream_segment blind spot, got ${JSON.stringify(siCarried.blind_spots)}`,
  );

  // 3e. Full ingest WITHOUT any --where or --group-field STILL propagates carried exploratory column risk!
  const outNoWhere = path.join(tmp, 'quali-exp-nowhere');
  const resNoWhere = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outNoWhere,
  ], { cwd: tmp });
  assert.equal(resNoWhere.status, 0, resNoWhere.stderr);
  const jsonNoWhere = JSON.parse(resNoWhere.stdout);
  assert.equal(jsonNoWhere.quanti_handoff.coverage_status, 'full');
  assert.equal(jsonNoWhere.quanti_handoff.exploratory_upstream_segment, true);
  assert.deepEqual(jsonNoWhere.quanti_handoff.exploratory_active_columns, []);
  assert.deepEqual(jsonNoWhere.quanti_handoff.exploratory_inherited_columns, ['content_type']);
  assert.deepEqual(jsonNoWhere.quanti_handoff.added_blind_spots, ['exploratory_upstream_segment']);

  // 3f. --text-field and --actor-field hitting exploratory column record active usage
  const outTextActor = path.join(tmp, 'quali-exp-text-actor');
  const resTextActor = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    outTextActor,
    '--text-field', 'content_type',
    '--actor-field', 'content_type',
  ], { cwd: tmp });
  assert.equal(resTextActor.status, 0, resTextActor.stderr);
  const jsonTA = JSON.parse(resTextActor.stdout);
  assert.equal(jsonTA.quanti_handoff.exploratory_upstream_segment, true);
  assert.deepEqual(jsonTA.quanti_handoff.exploratory_segment_hits, [
    { column: 'content_type', used_by: ['text-field', 'actor-field'] },
  ]);
  assert.deepEqual(jsonTA.quanti_handoff.exploratory_active_columns, ['content_type']);
  assert.deepEqual(jsonTA.quanti_handoff.exploratory_inherited_columns, []);
});

test('Slice 4a: 3-hop Quali -> Quanti -> Quali round-trip preserves original record_id, prior qualitative fields & columns, Quanti derived columns, transitive blind_spots, and immutable snapshots', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-w2-s4-rt-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // Hop 1: Quali #1 (with partial blind spot + full qualitative fields)
  const q1RawDir = path.join(tmp, 'q1-raw');
  const q1RunDir = path.join(tmp, 'q1-run');
  fs.mkdirSync(q1RawDir, { recursive: true });
  fs.mkdirSync(q1RunDir, { recursive: true });

  const q1Csv = path.join(q1RawDir, 'feedback.csv');
  fs.writeFileSync(q1Csv, [
    'id,author,role,parent,thread,time,engagement,segment,likes,saves,note,body',
    'r1,受访者甲,survey_open_ended,,th-1,2026-06-01,120,贬损者,1500,450,Q3回访,自动续费前没有提醒，扣款后申诉缓慢',
    'r2,受访者乙,survey_open_ended,r1,th-1,2026-06-02,95,贬损者,1400,420,Q3回访,价格调整前没有公告，邮件落入垃圾箱',
    'r3,受访者丙,survey_open_ended,,th-2,2026-06-03,40,推荐者,500,50,Q3回访,年付前两天收到短信提醒，流程透明清晰',
    'r4,受访者丁,survey_open_ended,,th-3,2026-06-04,80,中立者,600,70,Q3回访,离线同步偶发冲突，基础功能整体可用',
  ].join('\n') + '\n', 'utf8');

  const q1Cfg = path.join(tmp, 'q1-config.json');
  fs.writeFileSync(q1Cfg, JSON.stringify({
    datasets: [{
      dataset_id: 'q1-feedback',
      path: path.relative(tmp, q1Csv),
      format: 'csv',
      provenance: 'source',
      role: '首轮开放题原始反馈',
      text_fields: ['body'],
      locator_fields: ['id'],
      actor_field: 'author',
      identity_status: 'verified',
      evidence_role_field: 'role',
      parent_field: 'parent',
      thread_field: 'thread',
      timestamp_field: 'time',
      engagement_field: 'engagement',
      group_field: 'segment',
      context_fields: ['note'],
      coverage_status: 'partial',
      read_scope: '首批4条Q3回访记录',
      gap_scope: 'Q3下半月回访记录尚未导出',
      coverage_reason: '首批校准窗口截断',
      impact_if_incomplete: '下半月大促用户反馈尚未纳入',
    }],
  }, null, 2), 'utf8');

  assert.equal((await runQuali(['ingest', q1Cfg, q1RunDir], { cwd: tmp })).status, 0);
  const q1CorpusPath = path.join(q1RunDir, 'normalized-corpus.jsonl');
  const q1PrepackDir = path.join(q1RunDir, 'prepack');
  assert.equal((await runQuali(['corpus', 'prepack', q1CorpusPath, '--out-dir', q1PrepackDir], { cwd: tmp })).status, 0);

  const q1CodedPath = path.join(q1RunDir, 'coded.jsonl');
  fs.writeFileSync(q1CodedPath, [
    { record_id: 'q1-feedback__r1', primary_code: '续费触达', codes: ['续费触达'] },
    { record_id: 'q1-feedback__r2', primary_code: '续费触达', codes: ['续费触达'] },
    { record_id: 'q1-feedback__r3', primary_code: '续费触达', codes: ['续费触达', '正面口碑'] },
    { record_id: 'q1-feedback__r4', primary_code: '离线同步', codes: ['离线同步'] },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  const q1DatasetPath = path.join(q1RunDir, 'analysis-dataset.jsonl');
  assert.equal(
    (await runQuali(['corpus', 'expand', q1CorpusPath, '--unit-map', q1PrepackDir, '--coded', q1CodedPath, '--out', q1DatasetPath], { cwd: tmp })).status,
    0,
  );
  const q1DatasetShaBefore = sha256File(q1DatasetPath);

  fs.writeFileSync(path.join(q1RunDir, 'evidence-index.json'), JSON.stringify({
    schema_version: '2.0',
    entries: [
      { evidence_id: 'ev-1', record_id: 'q1-feedback__r1', source_id: 'q1-feedback', dataset_id: 'q1-feedback', locator: 'r1', actor_identity: '受访者甲', identity_status: 'verified', evidence_role: 'survey_open_ended', handle: 'E01', text: '自动续费前没有提醒，扣款后申诉缓慢', context: 'Q3回访' },
      { evidence_id: 'ev-2', record_id: 'q1-feedback__r2', source_id: 'q1-feedback', dataset_id: 'q1-feedback', locator: 'r2', actor_identity: '受访者乙', identity_status: 'verified', evidence_role: 'survey_open_ended', handle: 'E02', text: '价格调整前没有公告，邮件落入垃圾箱', context: 'Q3回访' },
      { evidence_id: 'ev-3', record_id: 'q1-feedback__r3', source_id: 'q1-feedback', dataset_id: 'q1-feedback', locator: 'r3', actor_identity: '受访者丙', identity_status: 'verified', evidence_role: 'survey_open_ended', handle: 'E03', text: '年付前两天收到短信提醒，流程透明清晰', context: 'Q3回访' },
    ],
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(q1RunDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C1',
      claim: '续费触达透明度直接区分贬损者与推荐者体验。',
      support_ids: ['ev-1', 'ev-2'],
      counter_ids: ['ev-3'],
      confidence: '中',
      confidence_reason: '两位独立贬损者支撑并附一条推荐者反例',
      boundary: '仅限首批回访样本',
      status: 'approved',
    }],
  }, null, 2), 'utf8');
  fs.writeFileSync(path.join(q1RunDir, 'report-spec.json'), JSON.stringify({
    schema_version: '2.0',
    method: 'inductive-thematic',
    meta: { title: '首轮定性诊断', subtitle: '往返钻取首轮', method_name: '通用归纳主题分析', report_type: '定性分析报告', data_scope: '首批回访', date_range: '2026-06', sample_size: '4 条记录', analysis_date: '2026-12-11' },
    executive: { headline: '续费触达透明度主导口碑分化', summary: '贬损者集中反映续费触达缺失，推荐者认可提前短信提醒。', key_conclusions: ['触达提醒差异构成口碑分水岭。'], recommendations: ['将高互动贬损群交由定量与二轮定性钻取。'], overall_confidence: '中', decision_boundary: '仅限当前批次', confirmation_scope: '方案确认已锁定通用归纳主题分析。' },
    data_sources: [{ source_id: 'q1-feedback', label: '首轮开放题', provenance: 'source', coverage: 'partial', record_count: 4, evidence_role: 'survey_open_ended' }],
    sample_ledger: ['有效逻辑记录 4 条。'],
    field_and_role_ledger: ['已区分 actor_identity 与 evidence_role。'],
    method_visual: { headline: '首轮主题结构', diagnostic_level: 'full_thematic', codebook_summary: '聚焦续费触达。', themes: [{ theme_id: 'T1', name: '续费触达', definition: '续费前通知机制评价', tension: '无提醒抱怨与短信提醒好评并存', counter_note: '含推荐者反证', evidence_ids: ['ev-1', 'ev-2', 'ev-3'], claim_ids: ['C1'] }] },
    claim_refs: ['C1'],
    appendix: { sampling: ['首批4条全量入库。'], parameters: ['单源编译。'], limitations: ['下半月未导出。'], next_steps: ['交接定量分层。'] },
  }, null, 2), 'utf8');
  assert.equal((await runQuali(['render', q1RunDir], { cwd: tmp })).status, 0);
  const q1Chk = await runQuali(['check', q1RunDir, '--strict-files'], { cwd: tmp });
  assert.equal(q1Chk.status, 0, `Quali #1 check failed:\n${q1Chk.stdout}\n${q1Chk.stderr}`);

  // Hop 2: Quanti consumes Quali #1 via --from-quali-analysis, enriches with viral_tier & eng_rate
  const quantiDir = path.join(tmp, 'quanti-hop2');
  fs.mkdirSync(path.join(quantiDir, 'work'), { recursive: true });
  const inspRes = await runQuanti(['inspect', q1DatasetPath, '--output', path.join(quantiDir, 'data-profile.json')], { cwd: tmp });
  assert.equal(inspRes.status, 0, inspRes.stderr);
  const q2Prof = JSON.parse(fs.readFileSync(path.join(quantiDir, 'data-profile.json'), 'utf8'));
  const normRes = await runQuanti([
    'normalize',
    '--from-quali-analysis', q1RunDir,
    '--output', quantiDir,
    '--source-snapshot', q2Prof.snapshot.sha256,
  ], { cwd: tmp });
  assert.equal(normRes.status, 0, `Quanti normalize --from-quali-analysis failed:\n${normRes.stdout}\n${normRes.stderr}`);

  makeQuantiPlanAndSpec(quantiDir, { contextId: 'hop2-quanti-enrich' });
  const hop2Script = path.join(quantiDir, 'work', 'enrich_hop2.mjs');
  fs.writeFileSync(hop2Script, `
import fs from 'node:fs';
import path from 'node:path';
const rows = fs.readFileSync(path.join(process.env.QUANTI_RUN_DIR, 'analysis-dataset.jsonl'), 'utf8')
  .trim().split('\\n').map((l) => JSON.parse(l));
fs.writeFileSync(
  process.env.QUANTI_DERIVED_OUT,
  rows.map((r) => JSON.stringify({
    record_id: r.record_id,
    viral_tier: Number(r.likes) >= 1200 ? 'top_5pct' : 'baseline',
    eng_rate: Number((Number(r.saves) / Number(r.likes)).toFixed(4)),
  })).join('\\n') + '\\n',
);
const avgLikes = Math.round(rows.reduce((s, r) => s + Number(r.likes), 0) / rows.length);
fs.writeFileSync(process.env.QUANTI_OUT, JSON.stringify({
  schema_version: '3.1',
  input: { transformation_version: 'hop2-v1' },
  results: {
    total_notes: { contract_id: 'note-count', kind: 'scalar', value: rows.length },
    avg_likes: { contract_id: 'avg-likes', kind: 'scalar', value: avgLikes },
    brand_likes_series: {
      contract_id: 'avg-likes',
      kind: 'series',
      value: [{ label: 'top_5pct', value: 1450 }, { label: 'baseline', value: 550 }],
    },
  },
}, null, 2));
`, 'utf8');
  assert.equal((await runQuanti(['compute', '--script', hop2Script, '--run-dir', quantiDir], { cwd: tmp })).status, 0);
  assert.equal((await runQuanti(['render', quantiDir], { cwd: tmp })).status, 0);
  const hop2Chk = await runQuanti(['check', quantiDir, '--stage', 'final', '--json'], { cwd: tmp });
  assert.equal(hop2Chk.status, 0, `Quanti hop2 check failed:\n${hop2Chk.stdout}\n${hop2Chk.stderr}`);
  const quantiEnrichedShaBefore = sha256File(path.join(quantiDir, 'enriched-dataset.jsonl'));

  // Hop 3: Quali #2 drills down on viral_tier=top_5pct WITHOUT overriding prior qualitative fields
  const q2RunDir = path.join(tmp, 'q2-run');
  const q2Ing = await runQuali([
    'ingest',
    '--from-quanti-analysis', quantiDir,
    q2RunDir,
    '--where', 'viral_tier=top_5pct',
  ], { cwd: tmp });
  assert.equal(q2Ing.status, 0, `Quali #2 round-trip ingest failed:\n${q2Ing.stdout}\n${q2Ing.stderr}`);

  const q2Corpus = readJsonl(path.join(q2RunDir, 'normalized-corpus.jsonl'));
  assert.deepEqual(
    q2Corpus.map((r) => r.record_id),
    ['q1-feedback__r1', 'q1-feedback__r2'],
    '3-hop round-trip MUST preserve exact original Quali #1 record_ids verbatim',
  );
  // Prior qualitative fields automatically preserved
  assert.equal(q2Corpus[0].locator, 'r1');
  assert.equal(q2Corpus[0].actor_identity, '受访者甲');
  assert.equal(q2Corpus[0].identity_status, 'verified');
  assert.equal(q2Corpus[0].evidence_role, 'survey_open_ended');
  assert.equal(q2Corpus[0].thread_id, 'th-1');
  assert.equal(q2Corpus[1].parent_id, 'r1');
  assert.equal(q2Corpus[0].timestamp, '2026-06-01');
  assert.equal(q2Corpus[0].engagement, 120);
  assert.equal(q2Corpus[0].group, '贬损者');
  assert.equal(q2Corpus[0].context, 'Q3回访');
  // Both prior Quali #1 coding columns AND Quanti derived columns preserved in raw_meta
  assert.equal(q2Corpus[0].raw_meta.primary_code, '续费触达');
  assert.equal(q2Corpus[0].raw_meta.viral_tier, 'top_5pct');
  assert.equal(q2Corpus[0].raw_meta.eng_rate, 0.3);

  // Transitive blind spots from Quali #1 + Quali #2 slice blind spot both present & strict validate passes
  const q2SiPath = path.join(q2RunDir, 'source-index.json');
  const q2Val = await invokeFactCheck(['ledger', 'validate', q2SiPath, '--strict-files']);
  assert.equal(q2Val.status, 0, `Quali #2 source-index validate failed:\n${q2Val.stdout}\n${q2Val.stderr}`);
  assert.deepEqual(q2Val.json.warnings, []);
  const q2Si = JSON.parse(fs.readFileSync(q2SiPath, 'utf8'));
  assert.equal(q2Si.sources[0].provenance, 'verified_derived');
  assert.equal(q2Si.sources[0].coverage.status, 'partial');
  assert.ok(q2Si.blind_spots.some((b) => b.gap_scope.includes('Q3下半月回访记录尚未导出')), 'must transitively inherit Quali #1 blind spot');
  assert.ok(q2Si.blind_spots.some((b) => b.gap_scope.includes('2/4 records excluded')), 'must record Quali #2 slice blind spot');

  // Quali #2 writes a clean new immutable analysis-dataset.jsonl without touching Quali #1 or Quanti snapshots
  const q2Prepack = path.join(q2RunDir, 'prepack');
  assert.equal((await runQuali(['corpus', 'prepack', path.join(q2RunDir, 'normalized-corpus.jsonl'), '--out-dir', q2Prepack], { cwd: tmp })).status, 0);
  const q2Coded = path.join(q2RunDir, 'coded2.jsonl');
  fs.writeFileSync(q2Coded, [
    { record_id: 'q1-feedback__r1', drilldown_frame: '事前失告知' },
    { record_id: 'q1-feedback__r2', drilldown_frame: '渠道触达失效' },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  const q2Ds = path.join(q2RunDir, 'analysis-dataset.jsonl');
  assert.equal(
    (await runQuali(['corpus', 'expand', path.join(q2RunDir, 'normalized-corpus.jsonl'), '--unit-map', q2Prepack, '--coded', q2Coded, '--out', q2Ds], { cwd: tmp })).status,
    0,
  );
  assert.equal(sha256File(q1DatasetPath), q1DatasetShaBefore, 'Quali #1 analysis-dataset.jsonl MUST remain untouched');
  assert.equal(sha256File(path.join(quantiDir, 'enriched-dataset.jsonl')), quantiEnrichedShaBefore, 'Quanti enriched-dataset.jsonl MUST remain untouched');
});

test('Slice 4b: fail-fast security, integrity, schema, empty/missing text, unknown/0-row --where, and provenance anti-laundering guards leave zero partial files on disk', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-w2-s4-neg-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const quanti = await buildLiveQuantiRun(tmp, {
    csvText: [
      'note_id,brand,likes,saves,text,empty_col',
      'n1,BrandA,1500,450,爆文实测笔记一,',
      'n2,BrandB,600,60,长尾普通笔记二,',
    ].join('\n') + '\n',
    contextId: 'neg-guard-study',
    emitDerived: true,
  });

  const assertFailsCleanly = async (args, pattern, outDirCheck, label) => {
    const res = await runQuali(args, { cwd: tmp });
    assert.notEqual(res.status, 0, `${label}: expected non-zero exit, got 0 (${res.stdout})`);
    assert.match(res.stderr, pattern, `${label}: stderr "${res.stderr}" did not match ${pattern}`);
    if (outDirCheck) {
      assert.equal(fs.existsSync(outDirCheck), false, `${label}: failed ingest MUST NOT create dirty output dir ${outDirCheck}`);
    }
  };

  // 1. Missing verified-analysis.json
  const emptyDir = path.join(tmp, 'no-manifest');
  fs.mkdirSync(emptyDir, { recursive: true });
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', emptyDir, path.join(tmp, 'out-no-va')],
    /verified-analysis\.json/,
    path.join(tmp, 'out-no-va'),
    'missing verified-analysis.json',
  );

  // 2. Missing analysis_dataset artifact in verified-analysis.json
  const noDsDir = path.join(tmp, 'quanti-no-ds');
  fs.cpSync(quanti.runDir, noDsDir, { recursive: true });
  const noDsVaPath = path.join(noDsDir, 'verified-analysis.json');
  const noDsVa = JSON.parse(fs.readFileSync(noDsVaPath, 'utf8'));
  noDsVa.analysis_artifacts = noDsVa.analysis_artifacts.filter((a) => a.role !== 'analysis_dataset');
  fs.writeFileSync(noDsVaPath, JSON.stringify(noDsVa, null, 2), 'utf8');
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', noDsDir, path.join(tmp, 'out-no-ds')],
    /analysis_dataset/,
    path.join(tmp, 'out-no-ds'),
    'missing analysis_dataset',
  );

  // 3a. Path traversal (../escape.jsonl) in analysis_dataset.path
  const outsideFile = path.join(tmp, 'outside-secret.jsonl');
  fs.writeFileSync(outsideFile, JSON.stringify({ record_id: 'r1', text: 'outside' }) + '\n', 'utf8');
  const travDir = path.join(tmp, 'quanti-trav');
  fs.cpSync(quanti.runDir, travDir, { recursive: true });
  const travVaPath = path.join(travDir, 'verified-analysis.json');
  const travVa = JSON.parse(fs.readFileSync(travVaPath, 'utf8'));
  travVa.analysis_artifacts.find((a) => a.role === 'analysis_dataset').path = '../outside-secret.jsonl';
  travVa.analysis_artifacts.find((a) => a.role === 'analysis_dataset').sha256 = sha256File(outsideFile);
  fs.writeFileSync(travVaPath, JSON.stringify(travVa, null, 2), 'utf8');
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', travDir, path.join(tmp, 'out-trav')],
    /越界|路径穿越/,
    path.join(tmp, 'out-trav'),
    'path traversal in analysis_dataset',
  );

  // 3b. Symlink escape inside quanti-run-dir pointing outside (realpathSync guard)
  const symDir = path.join(tmp, 'quanti-symlink');
  fs.cpSync(quanti.runDir, symDir, { recursive: true });
  const symPath = path.join(symDir, 'escaped-link.jsonl');
  fs.symlinkSync(outsideFile, symPath);
  const symVaPath = path.join(symDir, 'verified-analysis.json');
  const symVa = JSON.parse(fs.readFileSync(symVaPath, 'utf8'));
  symVa.analysis_artifacts.find((a) => a.role === 'analysis_dataset').path = 'escaped-link.jsonl';
  symVa.analysis_artifacts.find((a) => a.role === 'analysis_dataset').sha256 = sha256File(outsideFile);
  fs.writeFileSync(symVaPath, JSON.stringify(symVa, null, 2), 'utf8');
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', symDir, path.join(tmp, 'out-sym')],
    /越界|软链/,
    path.join(tmp, 'out-sym'),
    'symlink escape in analysis_dataset',
  );

  // 4a. analysis_dataset SHA-256 drift (1-byte tamper)
  const driftDsDir = path.join(tmp, 'quanti-drift-ds');
  fs.cpSync(quanti.runDir, driftDsDir, { recursive: true });
  const driftDsFile = path.join(driftDsDir, 'enriched-dataset.jsonl');
  fs.writeFileSync(driftDsFile, fs.readFileSync(driftDsFile, 'utf8').replace('top_5pct', 'tampered'), 'utf8');
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', driftDsDir, path.join(tmp, 'out-drift-ds')],
    /SHA-256/,
    path.join(tmp, 'out-drift-ds'),
    'analysis_dataset SHA-256 drift',
  );

  // 4b. analysis_results SHA-256 drift (1-byte tamper)
  const driftResDir = path.join(tmp, 'quanti-drift-res');
  fs.cpSync(quanti.runDir, driftResDir, { recursive: true });
  const driftResFile = path.join(driftResDir, 'analysis-results.json');
  fs.writeFileSync(driftResFile, fs.readFileSync(driftResFile, 'utf8') + '\n', 'utf8');
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', driftResDir, path.join(tmp, 'out-drift-res')],
    /SHA-256/,
    path.join(tmp, 'out-drift-res'),
    'analysis_results SHA-256 drift',
  );

  // 5a. Pure numeric table without default `text` column -> fails fast
  const numBase = path.join(tmp, 'num-only-base');
  const numQuanti = await buildLiveQuantiRun(numBase, {
    csvText: 'note_id,brand,likes,saves\nn1,BrandA,1500,450\nn2,BrandB,600,60\n',
    contextId: 'numeric-only-study',
    emitDerived: true,
  });
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', numQuanti.runDir, path.join(tmp, 'out-num-only')],
    /--text-field|默认文本列/,
    path.join(tmp, 'out-num-only'),
    'missing default text column',
  );

  // 5b. Explicit unknown --text-field -> fails fast
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-bad-tf'), '--text-field', 'no_such_col'],
    /--text-field.*不存在/,
    path.join(tmp, 'out-bad-tf'),
    'unknown --text-field',
  );

  // 6. All-empty text values in selected column -> fails fast
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-empty-txt'), '--text-field', 'empty_col'],
    /全部为空/,
    path.join(tmp, 'out-empty-txt'),
    'all-empty text column',
  );

  // 7. Unknown --where column, unknown --group-field, malformed --where, 0-row --where
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-unk-where'), '--where', 'ghost_col=foo'],
    /ghost_col.*不存在/,
    path.join(tmp, 'out-unk-where'),
    'unknown --where column',
  );
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-unk-grp'), '--group-field', 'ghost_grp'],
    /ghost_grp.*不存在/,
    path.join(tmp, 'out-unk-grp'),
    'unknown --group-field',
  );
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-bad-where'), '--where', 'viral_tier'],
    /非法 --where/,
    path.join(tmp, 'out-bad-where'),
    'malformed --where without =',
  );
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-bad-where2'), '--where', 'viral_tier='],
    /非法 --where/,
    path.join(tmp, 'out-bad-where2'),
    'malformed --where empty values',
  );
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-zero'), '--where', 'viral_tier=nonexistent_tier'],
    /0\/2|未命中任何记录/,
    path.join(tmp, 'out-zero'),
    '0 matched rows',
  );

  // 8. Output dir colliding with quanti-run-dir, mixing config+flag, invalid identity-status
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, quanti.runDir],
    /不得与上游定量运行目录相同/,
    null,
    'output dir equals quanti-run-dir',
  );
  await assertFailsCleanly(
    ['ingest', 'cfg.json', path.join(tmp, 'out-both'), '--from-quanti-analysis', quanti.runDir],
    /用法/,
    path.join(tmp, 'out-both'),
    'both config and --from-quanti-analysis',
  );
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-bad-idst'), '--identity-status', 'bogus'],
    /非法 --identity-status/,
    path.join(tmp, 'out-bad-idst'),
    'invalid --identity-status',
  );

  // 9a. Missing nested upstream_source_index file on disk MUST fail loudly (never silently skipped!)
  const ghostHopDir = path.join(tmp, 'quanti-ghost-hop');
  fs.cpSync(quanti.runDir, ghostHopDir, { recursive: true });
  const ghostUpIdx = path.join(ghostHopDir, 'nested-missing-source-index.json');
  const ghostSiPath = path.join(ghostHopDir, 'source-index.json');
  const ghostSi = JSON.parse(fs.readFileSync(ghostSiPath, 'utf8'));
  const ghostVaReport = path.join(ghostHopDir, 'upstream-report.md');
  fs.writeFileSync(ghostVaReport, '# upstream\n', 'utf8');
  const ghostVaManifest = path.join(ghostHopDir, 'upstream-va.json');
  fs.writeFileSync(ghostVaManifest, JSON.stringify({ contract_version: 'verified-analysis/1.0.0', source_id: 'nested-va' }), 'utf8');
  fs.writeFileSync(ghostUpIdx, JSON.stringify({
    contract_version: 'source-index/3.0.0',
    source_root: '.',
    index_sha256: null,
    sources: [{
      source_id: 'deep-raw',
      origin: { path: 'upstream-report.md', sha256: sha256File(ghostVaReport), bytes: fs.statSync(ghostVaReport).size },
      kind: 'document',
      role: 'deep raw',
      provenance: 'source',
      coverage: { status: 'full' },
      audit_layer: { mode: 'source_file' },
    }],
    blind_spots: [],
  }, null, 2), 'utf8');
  assert.equal((await invokeFactCheck(['ledger', 'stamp', ghostUpIdx])).status, 0);
  const ghostUpDoc = JSON.parse(fs.readFileSync(ghostUpIdx, 'utf8'));
  const ghostSourceRoot = path.resolve(ghostHopDir, ghostSi.source_root || '.');
  const ghostOriginRel = path.relative(ghostSourceRoot, ghostVaReport).split(path.sep).join('/');
  ghostSi.sources.push({
    source_id: 'nested-va',
    origin: { path: ghostOriginRel, sha256: sha256File(ghostVaReport), bytes: fs.statSync(ghostVaReport).size },
    kind: 'document',
    role: 'nested verified analysis',
    provenance: 'verified_derived',
    coverage: { status: 'full' },
    audit_layer: {
      mode: 'verified_analysis',
      method: 'planners-quanti-box/v3',
      path: 'upstream-va.json',
      sha256: sha256File(ghostVaManifest),
      analysis_artifacts: [{ role: 'report_markdown', path: 'upstream-report.md', sha256: sha256File(ghostVaReport) }],
      derived_from_sources: ['deep-raw'],
      upstream_provenance: ['source'],
      upstream_source_index: { path: 'nested-missing-source-index.json', index_sha256: ghostUpDoc.index_sha256 },
    },
  });
  ghostSi.index_sha256 = null;
  fs.writeFileSync(ghostSiPath, JSON.stringify(ghostSi, null, 2), 'utf8');
  const stampGhost = await invokeFactCheck(['ledger', 'stamp', ghostSiPath]);
  assert.equal(stampGhost.status, 0, stampGhost.stderr + stampGhost.stdout);
  const ghostVaPath = path.join(ghostHopDir, 'verified-analysis.json');
  const ghostVaDoc = JSON.parse(fs.readFileSync(ghostVaPath, 'utf8'));
  ghostVaDoc.derived_from_sources = ['nested-va'];
  fs.writeFileSync(ghostVaPath, JSON.stringify(ghostVaDoc, null, 2), 'utf8');
  // Delete the nested upstream_source_index file on disk (non-strict mode MUST STILL fail!)
  fs.rmSync(ghostUpIdx);
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', ghostHopDir, path.join(tmp, 'out-ghost-hop')],
    /upstream_source_index|不存在|缺失|source-index/,
    path.join(tmp, 'out-ghost-hop'),
    'missing nested upstream_source_index on disk',
  );

  // 9b. Legacy provenance "primary" inside verified-analysis.json under source-index/3.0.0 MUST be rejected strictly (never mapped to "source")
  const legacyManDir = path.join(tmp, 'quanti-legacy-man');
  fs.cpSync(quanti.runDir, legacyManDir, { recursive: true });
  const legacyManVaPath = path.join(legacyManDir, 'verified-analysis.json');
  const legacyManVa = JSON.parse(fs.readFileSync(legacyManVaPath, 'utf8'));
  legacyManVa.provenance = 'primary';
  fs.writeFileSync(legacyManVaPath, JSON.stringify(legacyManVa, null, 2), 'utf8');
  const legacyManSiPath = path.join(legacyManDir, 'source-index.json');
  const legacyManSi = JSON.parse(fs.readFileSync(legacyManSiPath, 'utf8'));
  const legacySelf = legacyManSi.sources.find((s) => s.audit_layer?.path === 'verified-analysis.json');
  if (legacySelf) legacySelf.audit_layer.sha256 = sha256File(legacyManVaPath);
  legacyManSi.index_sha256 = null;
  fs.writeFileSync(legacyManSiPath, JSON.stringify(legacyManSi, null, 2), 'utf8');
  assert.equal((await invokeFactCheck(['ledger', 'stamp', legacyManSiPath])).status, 0);
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', legacyManDir, path.join(tmp, 'out-legacy-man')],
    /verified_analysis_provenance_laundered.*primary/,
    path.join(tmp, 'out-legacy-man'),
    'legacy provenance="primary" in verified-analysis.json under 3.0.0',
  );

  // 10. --read-scope and --gap-scope MUST be rejected in --from-quanti-analysis mode (protect exact matched/total slice scopes!)
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-override-rs'), '--where', 'viral_tier=top_5pct', '--read-scope', 'forged full scope'],
    /--read-scope.*禁止|禁止.*--read-scope/,
    path.join(tmp, 'out-override-rs'),
    '--read-scope override in --from-quanti-analysis mode',
  );
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-override-gs'), '--where', 'viral_tier=top_5pct', '--gap-scope', 'forged empty gap'],
    /--gap-scope.*禁止|禁止.*--gap-scope/,
    path.join(tmp, 'out-override-gs'),
    '--gap-scope override in --from-quanti-analysis mode',
  );

  // 9. Provenance anti-laundering against unverified_summary upstream
  const unvBase = path.join(tmp, 'unverified-upstream');
  const unvRaw = path.join(unvBase, 'raw');
  const unvQuantiDir = path.join(unvBase, 'quanti-run');
  fs.mkdirSync(unvRaw, { recursive: true });
  fs.mkdirSync(unvQuantiDir, { recursive: true });

  const unvCsv = path.join(unvRaw, 'summary_notes.csv');
  fs.writeFileSync(unvCsv, 'note_id,brand,likes,text\nn1,BrandA,1500,二手转述摘要第一条\nn2,BrandB,600,二手转述摘要第二条\n', 'utf8');
  const unvDs = path.join(unvQuantiDir, 'enriched-dataset.jsonl');
  fs.writeFileSync(unvDs, [
    { record_id: 'unv__r1', brand: 'BrandA', likes: 1500, viral_tier: 'top_5pct', text: '二手转述摘要第一条' },
    { record_id: 'unv__r2', brand: 'BrandB', likes: 600, viral_tier: 'baseline', text: '二手转述摘要第二条' },
  ].map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  const unvRes = path.join(unvQuantiDir, 'analysis-results.json');
  fs.writeFileSync(unvRes, JSON.stringify({ schema_version: '3.1', results: {} }, null, 2), 'utf8');
  const unvRep = path.join(unvQuantiDir, 'analysis-report.md');
  fs.writeFileSync(unvRep, '# Unverified Summary Quanti Report\n', 'utf8');

  // Build valid upstream source-index.json where raw source is unverified_summary
  const unvSi = path.join(unvQuantiDir, 'source-index.json');
  assert.equal((await invokeFactCheck(['ledger', 'init', unvSi, '--source-root', '..'])).status, 0);
  assert.equal((await invokeFactCheck([
    'ledger', 'register', unvSi,
    '--id', 'raw-summary',
    '--path', 'raw/summary_notes.csv',
    '--kind', 'workbook',
    '--role', '无原件二手摘要表',
    '--provenance', 'unverified_summary',
    '--stamp', '--strict-files',
  ])).status, 0);

  const unvVa = path.join(unvQuantiDir, 'verified-analysis.json');
  const unvVaDoc = {
    contract_version: 'verified-analysis/1.0.0',
    source_id: 'quanti-unverified-demo',
    report_path: 'analysis-report.md',
    kind: 'document',
    role: '基于无原件摘要的定量草稿',
    method: 'planners-quanti-box/v3',
    source_index: 'source-index.json',
    derived_from_sources: ['raw-summary'],
    analysis_artifacts: [
      { role: 'analysis_results', path: 'analysis-results.json', sha256: sha256File(unvRes) },
      { role: 'report_markdown', path: 'analysis-report.md', sha256: sha256File(unvRep) },
      { role: 'analysis_dataset', path: 'enriched-dataset.jsonl', sha256: sha256File(unvDs), row_count: 2, derived_columns: ['viral_tier'], exploratory_columns: [] },
    ],
  };
  fs.writeFileSync(unvVa, JSON.stringify(unvVaDoc, null, 2), 'utf8');

  // 9a. Default ingest WITHOUT --provenance inherits unverified_summary (NEVER launders to verified_derived)
  const unvQualiOut = path.join(tmp, 'out-unv-inherited');
  const unvOk = await runQuali(['ingest', '--from-quanti-analysis', unvQuantiDir, unvQualiOut], { cwd: tmp });
  assert.equal(unvOk.status, 0, `expected unverified_summary inheritance to succeed:\n${unvOk.stdout}\n${unvOk.stderr}`);
  const unvOkJson = JSON.parse(unvOk.stdout);
  assert.equal(unvOkJson.quanti_handoff.provenance, 'unverified_summary');
  const unvQualiSi = JSON.parse(fs.readFileSync(path.join(unvQualiOut, 'source-index.json'), 'utf8'));
  assert.equal(unvQualiSi.sources[0].provenance, 'unverified_summary');
  assert.equal((await invokeFactCheck(['ledger', 'validate', path.join(unvQualiOut, 'source-index.json'), '--strict-files'])).status, 0);

  // 9b. Attempting --provenance verified_derived over unverified_summary upstream -> HARD BLOCKED before writing outputDir!
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', unvQuantiDir, path.join(tmp, 'out-launder-vd'), '--provenance', 'verified_derived'],
    /verified_analysis_provenance_laundered|洗白|上限/,
    path.join(tmp, 'out-launder-vd'),
    'launder unverified_summary -> verified_derived via --provenance',
  );

  // 9c. Attempting --provenance source on ANY verified_analysis -> HARD BLOCKED before writing outputDir!
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', quanti.runDir, path.join(tmp, 'out-launder-src'), '--provenance', 'source'],
    /verified_analysis_provenance_laundered|禁止|非法 --provenance/,
    path.join(tmp, 'out-launder-src'),
    'launder verified_analysis -> source via --provenance',
  );

  // 9d. Upstream verified-analysis.json forged to declare provenance="verified_derived" while upstream source is unverified_summary -> HARD BLOCKED!
  const forgedVaDir = path.join(tmp, 'quanti-forged-prov');
  fs.cpSync(unvQuantiDir, forgedVaDir, { recursive: true });
  const forgedVaPath = path.join(forgedVaDir, 'verified-analysis.json');
  fs.writeFileSync(forgedVaPath, JSON.stringify({ ...unvVaDoc, provenance: 'verified_derived' }, null, 2), 'utf8');
  // Re-point source_root since copied one level up
  const forgedSi = path.join(forgedVaDir, 'source-index.json');
  const forgedSiDoc = JSON.parse(fs.readFileSync(forgedSi, 'utf8'));
  forgedSiDoc.source_root = path.relative(forgedVaDir, unvBase).split(path.sep).join('/');
  forgedSiDoc.index_sha256 = null;
  fs.writeFileSync(forgedSi, JSON.stringify(forgedSiDoc, null, 2), 'utf8');
  assert.equal((await invokeFactCheck(['ledger', 'stamp', forgedSi, '--strict-files'])).status, 0);
  await assertFailsCleanly(
    ['ingest', '--from-quanti-analysis', forgedVaDir, path.join(tmp, 'out-forged-va')],
    /verified_analysis_provenance_laundered|洗白|上限/,
    path.join(tmp, 'out-forged-va'),
    'forged manifest.provenance=verified_derived over unverified_summary',
  );
});

test('Slice 4c: sliced Quanti -> Quali run completes full quali render + quali check --strict-files handoff and propagates all blind spots to downstream fact-check import-analysis (including cross-root cwd)', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-w2-s4c-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const quanti = await buildLiveQuantiRun(tmp, {
    csvText: [
      'note_id,author,brand,likes,saves,text',
      'n1,作者甲,BrandA,1500,450,实测跑鞋缓震回弹表现扎实，长距离穿着脚感稳定',
      'n2,作者乙,BrandA,1600,480,高藏实测中底支撑稳定，通勤与慢跑体验都很顺手',
      'n3,作者丙,BrandB,1300,390,缓震不错但是湿滑瓷砖抓地力略显不足需要改进',
      'n4,作者丁,BrandB,400,40,普通开箱记录，暂无明显深度感受',
    ].join('\n') + '\n',
    contextId: 'closure-study',
    emitDerived: true,
    partialCoverage: true,
  });

  // Intentionally run with cwd=ROOT (outside os.tmpdir()) to verify macOS symlinked tmpdir path math
  const qualiDir = path.join(tmp, 'quali-closure');
  const ingRes = await runQuali([
    'ingest',
    '--from-quanti-analysis', quanti.runDir,
    qualiDir,
    '--where', 'viral_tier=top_5pct',
    '--group-field', 'brand',
    '--actor-field', 'author',
    '--role', 'consumer_spontaneous',
    '--identity-status', 'inferred',
    '--strict-files',
  ], { cwd: ROOT });
  assert.equal(ingRes.status, 0, `cross-cwd ingest failed:\n${ingRes.stdout}\n${ingRes.stderr}`);

  const corpusRows = readJsonl(path.join(qualiDir, 'normalized-corpus.jsonl'));
  assert.equal(corpusRows.length, 3);

  fs.writeFileSync(path.join(qualiDir, 'evidence-index.json'), JSON.stringify({
    schema_version: '2.0',
    entries: corpusRows.map((r, idx) => ({
      evidence_id: `ev-${idx + 1}`,
      record_id: r.record_id,
      source_id: r.source_id,
      dataset_id: r.dataset_id,
      locator: r.locator,
      actor_identity: r.actor_identity,
      identity_status: r.identity_status,
      evidence_role: idx === 2 ? 'counter_signal' : r.evidence_role,
      handle: `E0${idx + 1}`,
      text: r.text,
      context: `分群:${r.group}`,
    })),
  }, null, 2), 'utf8');

  fs.writeFileSync(path.join(qualiDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C1',
      claim: '高互动爆文群集中认可缓震与中底稳定表现，但湿滑抓地力构成边界反例。',
      support_ids: ['ev-1', 'ev-2'],
      counter_ids: ['ev-3'],
      confidence: '中',
      confidence_reason: '两位独立作者支撑并纳入一条湿滑抓地力边界反证',
      boundary: '仅限 viral_tier=top_5pct 子集，不外推至被排除样本',
      status: 'approved',
    }],
  }, null, 2), 'utf8');

  fs.writeFileSync(path.join(qualiDir, 'report-spec.json'), JSON.stringify({
    schema_version: '2.0',
    method: 'inductive-thematic',
    meta: {
      title: '高互动爆文群定性解释报告',
      subtitle: '承接定量箱 top_5pct 切片开展内容解码',
      method_name: '通用归纳主题分析',
      report_type: '定性分析报告',
      data_scope: '上游定量 top_5pct 切片（部分覆盖）',
      date_range: '2026-Q1',
      sample_size: '3 条高互动切片记录（上游共 4 条）',
      analysis_date: '2026-12-11',
    },
    executive: {
      headline: '高互动爆文群围绕缓震稳定形成正向共识，同时暴露湿滑抓地边界。',
      summary: '在定量切片命中的 3 条高互动笔记中，正向实测聚焦缓震与支撑稳定，边界反证指向湿滑瓷砖抓地不足。',
      key_conclusions: ['缓震与中底稳定是高互动实测笔记的核心共识主题。'],
      recommendations: ['针对湿滑抓地场景补齐后续专项验证。'],
      overall_confidence: '中',
      decision_boundary: '仅覆盖 top_5pct 切片，不得外推至全量笔记。',
      confirmation_scope: '已在方案确认（Plan Sign-off）锁定通用归纳主题分析。',
    },
    data_sources: [{
      source_id: 'quanti-closure-study',
      label: '上游已验证定量分层分析底表（top_5pct 切片）',
      provenance: 'verified_derived',
      coverage: 'partial',
      record_count: 3,
      evidence_role: 'consumer_spontaneous',
    }],
    sample_ledger: ['命中 3 条高互动记录，排除 1 条长尾记录。'],
    field_and_role_ledger: ['保留上游 record_id 并分离 actor_identity 与 evidence_role。'],
    method_visual: {
      headline: '爆文群核心主题结构',
      diagnostic_level: 'full_thematic',
      codebook_summary: '聚焦缓震稳定共识与湿滑抓地边界。',
      themes: [{
        theme_id: 'T1',
        name: '缓震稳定与湿滑边界',
        definition: '高互动实测笔记中关于脚感稳定与抓地表现的讨论',
        tension: '中底缓震稳定好评与湿滑抓地不足反例并存',
        counter_note: '含湿滑瓷砖抓地不足边界反证',
        evidence_ids: ['ev-1', 'ev-2', 'ev-3'],
        claim_ids: ['C1'],
      }],
    },
    claim_refs: ['C1'],
    appendix: {
      sampling: ['声明式切片 viral_tier=top_5pct。'],
      parameters: ['单源编译产出同源 MD 与 HTML。'],
      limitations: ['未覆盖长尾笔记与 Q2 大促期样本。'],
      next_steps: ['扩大跨周期样本验证。'],
    },
  }, null, 2), 'utf8');

  const rendRes = await runQuali(['render', qualiDir], { cwd: ROOT });
  assert.equal(rendRes.status, 0, `quali render failed:\n${rendRes.stdout}\n${rendRes.stderr}`);

  const chkRes = await runQuali(['check', qualiDir, '--strict-files'], { cwd: ROOT });
  assert.equal(chkRes.status, 0, `quali check --strict-files failed:\n${chkRes.stdout}\n${chkRes.stderr}`);
  const chkJson = JSON.parse(chkRes.stdout);
  assert.equal(chkJson.valid, true);
  assert.equal(chkJson.handoff.registered, true);
  assert.equal(chkJson.handoff.provenance, 'verified_derived');

  // Downstream fact-check import-analysis inherits BOTH Quanti upstream blind spot AND Quali slice blind spot!
  const downDir = path.join(tmp, 'downstream-proposal');
  fs.mkdirSync(downDir, { recursive: true });
  const downSi = path.join(downDir, 'source-index.json');
  assert.equal((await invokeFactCheck(['ledger', 'init', downSi, '--source-root', '.'])).status, 0);
  const impRes = await invokeFactCheck(['ledger', 'import-analysis', downSi, '--from-analysis', qualiDir, '--stamp', '--strict-files']);
  assert.equal(impRes.status, 0, `downstream import-analysis failed:\n${impRes.stdout}\n${impRes.stderr}`);
  const downDoc = JSON.parse(fs.readFileSync(downSi, 'utf8'));
  assert.equal(downDoc.sources[0].provenance, 'verified_derived');
  assert.ok(downDoc.blind_spots.some((b) => b.gap_scope.includes('2026年Q2及之后大促期笔记尚未导出')));
  assert.ok(downDoc.blind_spots.some((b) => b.gap_scope.includes('1/4 records excluded')));
});





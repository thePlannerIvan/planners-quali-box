#!/usr/bin/env node
/**
 * Black-box contract & behavior tests for `quali.mjs render`, `quali.mjs check`,
 * 8+1 method templates (including inductive-thematic & multi-brand GWTB),
 * canonical 4-schema validation, hard qualitative gates, and verified_analysis handoff.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { moduleScript } from './lib/planners-modules.mjs';
import { CANONICAL_WATERMARK } from './lib/report-assembly.mjs';
import { runQualiCli } from './quali.mjs';
import { CliExit } from './lib/cli-args.mjs';
import { invokeFactCheck } from './lib/fact-check-client.mjs';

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

function runScript(scriptPath, args, { cwd = ROOT } = {}) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  });
}

async function runFactCheck(args, { cwd = ROOT } = {}) {
  return invokeFactCheck(args, { cwd });
}

function rmDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

async function createInductiveRun(baseDir, {
  provenance = 'source',
  coverageStatus = 'full',
  extraDatasets = [],
  repairedFrom = false,
} = {}) {
  const rawDir = path.join(baseDir, 'raw');
  const runDir = path.join(baseDir, 'run');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.mkdirSync(runDir, { recursive: true });

  const cleanCsvText = [
    'id,author,role,thread,segment,time,body,note',
    'r1,用户甲,survey_open_ended,th-1,贬损者,2026-03-01,自动续费前完全没有弹窗提醒，扣款后找客服还要等3天，但产品核心同步功能确实好用,NPS-Q2',
    'r2,用户乙,survey_open_ended,th-2,贬损者,2026-03-02,价格涨了却没有提前通知老用户，续费提示藏在邮箱垃圾箱里很劝退,NPS-Q2',
    'r3,用户丙,survey_open_ended,th-3,推荐者,2026-03-03,年付前两天收到了短信提醒，续费流程很清楚，是我用过最省心的工具,NPS-Q2',
    'r4,用户丁,survey_open_ended,th-4,贬损者,2026-03-04,移动端离线编辑经常同步冲突，导出PDF偶尔排版错位，电话联系13800138000也没人接,NPS-Q2',
    'r5,用户戊,survey_open_ended,th-5,中立者,2026-03-05,基础功能够用，但是移动端离线编辑还是会丢草稿,NPS-Q2',
  ].join('\n') + '\n';

  let datasetPathRel = 'raw/nps_open.csv';
  let repairedPaths = null;
  if (repairedFrom) {
    const repDir = path.join(baseDir, 'repaired');
    const scriptsDir = path.join(baseDir, 'scripts');
    fs.mkdirSync(repDir, { recursive: true });
    fs.mkdirSync(scriptsDir, { recursive: true });

    const dirtyRawPath = path.join(rawDir, 'nps_open_dirty.csv');
    const workingCleanPath = path.join(repDir, 'nps_open_clean.csv');
    const repairScriptPath = path.join(scriptsDir, 'repair_nps.py');
    const repairLogPath = path.join(repDir, 'repair-log.md');

    fs.writeFileSync(dirtyRawPath, cleanCsvText.replace('r3,', 'id,author,role,thread,segment,time,body,note\nr3,'), 'utf8');
    fs.writeFileSync(workingCleanPath, cleanCsvText, 'utf8');
    fs.writeFileSync(repairScriptPath, '#!/usr/bin/env python3\n# Removes stitched duplicate header row 4\nprint("ok")\n', 'utf8');
    fs.writeFileSync(repairLogPath, '# Repair Log\n\n- Source: raw/nps_open_dirty.csv\n- Removed duplicate stitched header at line 4\n- Output: repaired/nps_open_clean.csv (5 records)\n', 'utf8');

    datasetPathRel = 'repaired/nps_open_clean.csv';
    repairedPaths = { dirtyRawPath, workingCleanPath, repairScriptPath, repairLogPath };
  } else {
    const csvPath = path.join(rawDir, 'nps_open.csv');
    fs.writeFileSync(csvPath, cleanCsvText, 'utf8');
  }

  const cfgPath = path.join(baseDir, 'corpus-config.json');
  const mainDataset = {
    dataset_id: 'nps-open-q2',
    path: datasetPathRel,
    format: 'csv',
    provenance,
    role: 'NPS 开放题一手原声',
    text_fields: ['body'],
    locator_fields: ['id'],
    actor_field: 'author',
    identity_status: 'inferred',
    evidence_role_field: 'role',
    thread_field: 'thread',
    group_field: 'segment',
    timestamp_field: 'time',
    context_fields: ['note', 'segment'],
    ...(repairedFrom
      ? {
          repaired_from: {
            path: 'raw/nps_open_dirty.csv',
            script: 'scripts/repair_nps.py',
            log: 'repaired/repair-log.md',
            summary: '剔除第4行拼接重复表头，保留5条原始开放题记录',
          },
        }
      : {}),
    ...(coverageStatus === 'partial'
      ? {
          coverage_status: 'partial',
          read_scope: '2026年3月前5条样本',
          gap_scope: '3月6日之后未导出开放题',
          coverage_reason: '首批校准截断',
          impact_if_incomplete: '月末大促期间用户怨气未覆盖',
        }
      : {}),
  };

  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [mainDataset, ...extraDatasets],
  }, null, 2));

  const ing = await runCli(['ingest', cfgPath, runDir], { cwd: baseDir });
  assert.equal(ing.status, 0, `ingest failed: ${ing.stderr}\n${ing.stdout}`);

  // Same record_id (nps-open-q2__r1) produces TWO distinct evidence_ids (ev-01a and ev-01b)
  const evidenceIndex = {
    schema_version: '2.0',
    entries: [
      {
        evidence_id: 'ev-01a',
        record_id: 'nps-open-q2__r1',
        source_id: 'nps-open-q2',
        dataset_id: 'nps-open-q2',
        locator: 'r1',
        actor_identity: '用户甲',
        identity_status: 'inferred',
        evidence_role: 'survey_open_ended',
        handle: 'E01',
        text: '自动续费前完全没有弹窗提醒，扣款后找客服还要等3天',
        context: 'NPS-Q2 | 贬损者',
      },
      {
        evidence_id: 'ev-01b',
        record_id: 'nps-open-q2__r1',
        source_id: 'nps-open-q2',
        dataset_id: 'nps-open-q2',
        locator: 'r1',
        actor_identity: '用户甲',
        identity_status: 'inferred',
        evidence_role: 'counter_signal',
        handle: 'E02',
        text: '产品核心同步功能确实好用',
        context: 'NPS-Q2 | 贬损者',
      },
      {
        evidence_id: 'ev-02',
        record_id: 'nps-open-q2__r2',
        source_id: 'nps-open-q2',
        dataset_id: 'nps-open-q2',
        locator: 'r2',
        actor_identity: '用户乙',
        identity_status: 'inferred',
        evidence_role: 'survey_open_ended',
        handle: 'E03',
        text: '价格涨了却没有提前通知老用户，续费提示藏在邮箱垃圾箱里很劝退',
        context: 'NPS-Q2 | 贬损者',
      },
      {
        evidence_id: 'ev-03',
        record_id: 'nps-open-q2__r3',
        source_id: 'nps-open-q2',
        dataset_id: 'nps-open-q2',
        locator: 'r3',
        actor_identity: '用户丙',
        identity_status: 'inferred',
        evidence_role: 'survey_open_ended',
        handle: 'E04',
        text: '年付前两天收到了短信提醒，续费流程很清楚',
        context: 'NPS-Q2 | 推荐者',
      },
      {
        evidence_id: 'ev-04',
        record_id: 'nps-open-q2__r4',
        source_id: 'nps-open-q2',
        dataset_id: 'nps-open-q2',
        locator: 'r4',
        actor_identity: '用户丁',
        identity_status: 'inferred',
        evidence_role: 'survey_open_ended',
        handle: 'E05',
        text: '移动端离线编辑经常同步冲突，导出PDF偶尔排版错位，电话联系[已脱敏]也没人接',
        context: 'NPS-Q2 | 贬损者',
        redaction_note: '隐去受访者原文中的11位手机号以保护个人隐私',
      },
      {
        evidence_id: 'ev-05',
        record_id: 'nps-open-q2__r5',
        source_id: 'nps-open-q2',
        dataset_id: 'nps-open-q2',
        locator: 'r5',
        actor_identity: '用户戊',
        identity_status: 'inferred',
        evidence_role: 'survey_open_ended',
        handle: 'E06',
        text: '基础功能够用，但是移动端离线编辑还是会丢草稿',
        context: 'NPS-Q2 | 中立者',
      },
    ],
  };

  const claimLedger = {
    schema_version: '2.0',
    claims: [
      {
        claim_id: 'C01',
        title: '续费前通知触达失效是贬损者不满的首要触发点',
        claim: '贬损者对续费的反感主要源于扣款前缺少有效触达提醒，而非否定核心同步价值。',
        reasoning: '两位独立贬损者均明确指出续费前缺少有效提醒，同时其中一位仍认可核心同步体验，而推荐者则因收到短信提醒给出正面评价。',
        support_ids: ['ev-01a', 'ev-02'],
        counter_ids: ['ev-03', 'ev-01b'],
        confidence: '中',
        confidence_reason: '两条独立受访者原音指向一致，且有推荐者反证界定触达渠道差异，但样本量仅5条。',
        boundary: '仅反映本批开放题中的续费感知机制，不代表全量用户比例。',
        status: 'approved',
      },
      {
        claim_id: 'C02',
        title: '移动端离线编辑冲突引发跨分群体验摩擦',
        claim: '移动端离线编辑与草稿同步不稳定在贬损者与中立者中均引发明显挫败。',
        reasoning: '两位不同分群的独立用户均报告移动端离线编辑存在同步冲突或丢草稿问题。',
        support_ids: ['ev-04', 'ev-05'],
        counter_ids: [],
        counter_search_note: '已在全量5条语料检索「离线」「移动端」「草稿」及转折词，未发现称赞移动端离线编辑稳定的反例。',
        confidence: '低',
        confidence_reason: '虽有两位独立发言者佐证，但未见推荐者对移动端的直接评价，需补充移动端专项样本。',
        boundary: '仅限当前开放题样本内的移动端离线场景，不可外推至桌面端稳定性。',
        status: 'approved',
      },
    ],
  };

  const metricsLedger = {
    schema_version: '2.0',
    metrics: [
      {
        metric_id: 'theme-billing',
        kind: 'ratio',
        label: '续费通知与价格透明',
        numerator: 3,
        denominator: 5,
        percentage: 60,
        partition_id: 'primary-theme',
        filter: '全部有效开放题记录（n=5）',
        generation: 'quali corpus aggregate --by code --partition primary-theme',
        report_tokens: ['3/5', '60%'],
      },
      {
        metric_id: 'theme-mobile-sync',
        kind: 'ratio',
        label: '移动端离线与同步稳定',
        numerator: 2,
        denominator: 5,
        percentage: 40,
        partition_id: 'primary-theme',
        filter: '全部有效开放题记录（n=5）',
        generation: 'quali corpus aggregate --by code --partition primary-theme',
        report_tokens: ['2/5', '40%'],
      },
      {
        metric_id: 'corpus-span-days',
        kind: 'scalar',
        label: '样本覆盖天数',
        value: 5,
        unit: '天',
        denominator_note: '全部有效开放题时间跨度（2026-03-01 至 2026-03-05）',
        filter: '全部有效开放题记录',
        generation: 'quali corpus profile time_span',
        report_tokens: ['5天'],
      },
      {
        metric_id: 'median-response-chars',
        kind: 'scalar',
        label: '开放题中位字数',
        value: 32,
        unit: '字',
        denominator_note: '5条非空逻辑记录字符长度中位数',
        filter: '全部非空开放题记录',
        generation: 'quali corpus profile text_length.median',
        report_tokens: ['32字'],
      },
    ],
  };

  const reportSpec = {
    schema_version: '2.0',
    method: 'inductive-thematic',
    meta: {
      title: 'Q2 NPS 开放题通用归纳主题诊断',
      subtitle: '围绕续费触达与移动端离线稳定性的自下而上主题归因',
      method_name: '通用归纳主题分析',
      report_type: '定性主题诊断报告',
      data_scope: 'Q2 NPS 问卷开放题',
      date_range: '2026-03-01 至 2026-03-05',
      sample_size: '5 条逻辑记录',
      analysis_date: '2026-12-07',
    },
    executive: {
      headline: '续费前提醒触达失效与移动端离线丢稿是当前开放题最突出的两类体验阻力。',
      summary: '在5条有效开放题中，续费通知与价格透明占 3/5（60%），移动端离线与同步稳定占 2/5（40%）；核心同步能力本身仍有正向认可。',
      key_conclusions: [
        '续费通知与价格透明（3/5，60%）体现为渠道触达落差：短信触达者评价顺畅，邮箱漏看者转为贬损。',
        '移动端离线与同步稳定（2/5，40%）同时出现在贬损者与中立者中，核心风险是冲突与丢草稿。',
        '样本覆盖 5天、中位字数 32字，已暴露清晰机制线索，但不可外推为全量占比。',
      ],
      recommendations: [
        '在年付自动续费前 48 小时增加站内强弹窗与短信双通道提醒。',
        '优先复现并加固移动端离线编辑冲突提示与本地草稿保护机制。',
      ],
      overall_confidence: '中',
      overall_confidence_note: '两条主判断均有独立原音及反证边界，受限于先导样本规模。',
      decision_boundary: '仅限本批 Q2 开放题语料内诊断，不代表全量付费用户总体构成。',
      confirmation_scope: '已在方案确认（Plan Sign-off）阶段确认采用通用归纳主题分析主路线，围绕续费与产品体验问题开展归因。',
    },
    data_sources: [
      {
        source_id: 'nps-open-q2',
        label: 'Q2 NPS 问卷开放题',
        provenance,
        coverage: coverageStatus,
        record_count: 5,
        evidence_role: 'survey_open_ended',
        notes: '包含推荐者、中立者与贬损者自述原声',
      },
    ],
    sample_ledger: [
      '共纳入 5 条逻辑记录，无空文本与模板刷屏。',
      '样本覆盖 5天（2026-03-01 至 2026-03-05），单条中位字数 32字。',
    ],
    field_and_role_ledger: [
      '所有开放题归属 survey_open_ended 证据角色，反证片段另标 counter_signal。',
      '说话者昵称来自表单字段，身份置信维持 inferred，不做官方或实名升格。',
    ],
    method_visual: {
      headline: '两大归纳主题分布与内部张力剖面',
      diagnostic_level: 'full_thematic',
      codebook_summary: '基于全部 5 条异质开放题归纳出两类互斥主主题（单标签编码，合计 5 条）。',
      themes: [
        {
          theme_id: 'T1',
          name: '续费通知与价格透明',
          definition: '围绕自动续费提醒是否及时触达、涨价告知是否透明的体验判断。',
          count: 3,
          denominator: 5,
          percentage: 60,
          metric_id: 'theme-billing',
          tension: '认可核心同步价值，却因续费扣款前缺少有效触达而产生背刺感。',
          segment_contrast: '贬损者多卡在邮箱/无弹窗盲区；推荐者因短信提前提醒觉得流程清晰。',
          counter_note: '已有推荐者正面反证与同一受访者对核心功能的正向肯定。',
          evidence_ids: ['ev-01a', 'ev-02', 'ev-03'],
          claim_ids: ['C01'],
        },
        {
          theme_id: 'T2',
          name: '移动端离线与同步稳定',
          definition: '移动端离线编辑场景下的同步冲突、草稿丢失与导出异常。',
          count: 2,
          denominator: 5,
          percentage: 40,
          metric_id: 'theme-mobile-sync',
          tension: '基础功能满足日常需要，但离线关键时刻丢稿直接击穿可靠性底线。',
          segment_contrast: '贬损者叠加导出与客服响应慢，中立者聚焦离线丢稿痛点。',
          counter_note: '定向检索全量语料未见移动端离线稳定性正面反证。',
          evidence_ids: ['ev-04', 'ev-05'],
          claim_ids: ['C02'],
        },
      ],
      frequency_metric_ids: ['theme-billing', 'theme-mobile-sync'],
    },
    claim_refs: ['C01', 'C02'],
    metric_refs: ['theme-billing', 'theme-mobile-sync', 'corpus-span-days', 'median-response-chars'],
    appendix: {
      sampling: ['本次先导样本全部 5 条均纳入开放阅读与单标签编码。'],
      parameters: ['采用单标签互斥分区 primary-theme，由 quali corpus aggregate 复算。'],
      limitations: ['样本量有限，占比仅反映当前开放题集合，不能外推至总体付费盘。'],
      next_steps: ['扩样至完整季度 NPS 开放题，并联动定量箱检验续费提醒渠道与退订率关系。'],
    },
  };

  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(evidenceIndex, null, 2));
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(claimLedger, null, 2));
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(metricsLedger, null, 2));
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(reportSpec, null, 2));

  return { rawDir, runDir, evidenceIndex, claimLedger, metricsLedger, reportSpec, repairedPaths };
}

// ---------------------------------------------------------------------------
// Slice 1: CLI --help, legacy validate_evidence retirement, schema contracts
// ---------------------------------------------------------------------------

test('legacy transitional shims and report-template.md are retired, contracts exist, and quali render/check --help exit 0', async () => {
  for (const retired of [
    'scripts/validate_evidence.mjs',
    'scripts/prepare_corpus.mjs',
    'scripts/validate_run.mjs',
    'scripts/render_report.mjs',
    'scripts/review_report.mjs',
    'assets/report-template.md',
  ]) {
    assert.equal(
      fs.existsSync(path.join(ROOT, retired)),
      false,
      `${retired} must be deleted (retired)`,
    );
  }

  for (const schemaName of [
    'evidence-index.schema.json',
    'claim-ledger.schema.json',
    'metrics-ledger.schema.json',
    'report-spec.schema.json',
  ]) {
    const schemaPath = path.join(ROOT, 'contracts', schemaName);
    assert.equal(fs.existsSync(schemaPath), true, `missing contracts/${schemaName}`);
    const parsed = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
    assert.equal(typeof parsed, 'object');
  }

  const subHelp = runCliSubprocess(['--help']);
  assert.equal(subHelp.status, 0, `subprocess --help failed: ${subHelp.stderr}`);
  assert.match(subHelp.stdout, /用法|Usage/i);
  assert.equal(runCliSubprocess(['check', '--bogus-opt', '.']).status, 2);
  for (const args of [['--help'], ['ingest', '--help'], ['corpus', '--help'], ['render', '--help'], ['check', '--help'], ['visual-smoke', '--help']]) {
    const res = await runCli(args);
    assert.equal(res.status, 0, `expected exit 0 for quali ${args.join(' ')}, got ${res.status}: ${res.stderr}`);
    assert.match(res.stdout, /用法|Usage/i);
  }

  const badFlag = await runCli(['check', '--bogus-opt', '.']);
  assert.equal(badFlag.status, 2);
  assert.match(badFlag.stderr, /未知参数/);

  const badRenderFlag = await runCli(['render', '--bogus-opt', '.']);
  assert.equal(badRenderFlag.status, 2);
  assert.match(badRenderFlag.stderr, /未知参数/);
});

// ---------------------------------------------------------------------------
// Slice 2: Single-source render for inductive-thematic + same record_id multi-evidence + raw HTML guard
// ---------------------------------------------------------------------------

test('quali render compiles single-source report.md and offline report.html with 100% parity, clean handles in body, locators in appendix, and blocks raw HTML in report-spec.json', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-render-inductive-'));
  t.after(() => rmDir(dir));

  const { runDir, reportSpec } = await createInductiveRun(dir);

  const res = await runCli(['render', runDir]);
  assert.equal(res.status, 0, `render failed: ${res.stderr}\n${res.stdout}`);
  const receipt = JSON.parse(res.stdout);
  assert.equal(receipt.ok, true);
  assert.equal(receipt.command, 'render');
  assert.equal(receipt.method, 'inductive-thematic');
  assert.equal(receipt.watermark, CANONICAL_WATERMARK);
  assert.match(receipt.artifact_version, /^[a-f0-9]{16,64}$/);

  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
  const icon = html.match(/<link rel="icon"[^>]*href="data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)"/);
  assert.ok(icon, 'offline report must embed its tab icon');
  const iconSvg = Buffer.from(icon[1], 'base64').toString();
  assert.match(iconSvg, /prefers-color-scheme:\s*dark/);
  assert.match(iconSvg, /<circle\b/);

  // Offline & watermark & artifact-version checks
  assert.ok(html.includes(CANONICAL_WATERMARK), 'report.html must contain canonical watermark');
  assert.ok(html.includes(`<meta name="artifact-version" content="${receipt.artifact_version}">`), 'report.html must include deterministic artifact-version meta tag');
  assert.ok(html.includes('id="answer"') && html.includes('id="data"') && html.includes('nav-toggle'));

  // 100% claim, metric token, and handle parity between MD and HTML
  for (const expectedText of [
    reportSpec.executive.headline,
    '贬损者对续费的反感主要源于扣款前缺少有效触达提醒，而非否定核心同步价值。',
    '移动端离线编辑与草稿同步不稳定在贬损者与中立者中均引发明显挫败。',
    '3/5', '60%', '2/5', '40%', '5天', '32字',
    'E01', 'E02', 'E03', 'E04', 'E05', 'E06',
    '续费通知与价格透明',
    '移动端离线与同步稳定',
  ]) {
    assert.ok(md.includes(expectedText), `report.md missing: ${expectedText}`);
    assert.ok(html.includes(expectedText), `report.html missing: ${expectedText}`);
  }

  // Body hygiene: raw machine record_ids and engineering tokens must NOT leak into visible main body
  const mdBody = md.split('## 附录')[0];
  assert.equal(mdBody.includes('nps-open-q2__r1'), false, 'raw record_id must not appear in report.md body');
  assert.equal(mdBody.includes('nps_open.csv'), false, 'raw filename must not appear in report.md body');
  assert.equal(mdBody.includes('CP0 确认范围'), false, 'raw CP0 确认范围 label must not appear in report.md body');
  assert.equal(mdBody.includes('source-index.json'), false, 'source-index.json filename must not appear in report.md body');
  assert.equal(md.includes('source-index.json'), false, 'source-index.json filename must not appear in reader-facing report.md prose');
  assert.ok(mdBody.includes('核心主张 01 ·'), 'report.md must use clean Chinese claim heading');
  assert.ok(mdBody.includes('已核实'), 'report.md must humanize claim status');
  assert.ok(mdBody.includes('原始输入') && mdBody.includes('完整覆盖'), 'report.md Data Sources table must humanize provenance and coverage');
  assert.ok(mdBody.includes('问卷开放题'), 'report.md must humanize evidence_role consistently with HTML');
  assert.ok(md.includes('nps-open-q2__r1'), 'raw record_id must be traceable in report.md appendix');

  const htmlBeforeAppendix = html.split('id="sources"')[0];
  assert.equal(htmlBeforeAppendix.includes('nps-open-q2__r1'), false, 'raw record_id must not appear in report.html body');
  assert.equal(htmlBeforeAppendix.includes('CP0 确认范围'), false, 'raw CP0 label must not appear in report.html body');
  assert.equal(htmlBeforeAppendix.includes('C01 · approved'), false, 'raw C01 · approved eyebrow must not appear in report.html body');
  assert.equal(html.includes('source-index.json'), false, 'source-index.json filename must not appear in report.html');
  assert.equal(html.includes('record_id / source_id / locator'), false, 'raw technical summary text must not appear in report.html');
  assert.ok(htmlBeforeAppendix.includes('核心主张 01 · 已核实'), 'report.html must render humanized Chinese claim eyebrow');
  assert.ok(htmlBeforeAppendix.includes('原始输入') && htmlBeforeAppendix.includes('完整覆盖'), 'report.html Data Sources table must humanize provenance and coverage');
  assert.ok(htmlBeforeAppendix.includes('分析确认范围'), 'report.html must use 分析确认范围');
  assert.ok(html.includes('<summary>数据范围、抽样与确认口径</summary>'), 'report.html appendix must use clean summary label');
  assert.ok(html.includes('<summary>详细证据溯源索引</summary>'), 'report.html appendix must use clean evidence index summary label');
  assert.ok(html.split('id="sources"')[1].includes('nps-open-q2__r1'), 'raw record_id must appear in collapsed report.html appendix');

  // Raw HTML injection in report-spec.json MUST be rejected without overwriting output
  const badDir = path.join(dir, 'bad-html-run');
  fs.cpSync(runDir, badDir, { recursive: true });
  fs.rmSync(path.join(badDir, 'report.md'));
  fs.rmSync(path.join(badDir, 'report.html'));
  const badSpec = structuredClone(reportSpec);
  badSpec.executive.summary = '含恶意原始标签 <div class="hack">注入</div> 不应通过';
  fs.writeFileSync(path.join(badDir, 'report-spec.json'), JSON.stringify(badSpec, null, 2));

  const badRes = await runCli(['render', badDir]);
  assert.equal(badRes.status, 1, 'render must reject raw HTML in report-spec.json');
  assert.match(badRes.stderr, /HTML|raw_html/i);
  assert.equal(fs.existsSync(path.join(badDir, 'report.html')), false, 'must not write report.html when raw HTML rejected');
  assert.equal(fs.existsSync(path.join(badDir, 'report.md')), false, 'must not write report.md when raw HTML rejected');
});

// ---------------------------------------------------------------------------
// Slice 3: Multi-brand GWTB (2–8 brands side-by-side matrix) & all 9 method slugs
// ---------------------------------------------------------------------------

test('quali render supports multi-brand GWTB (3 brands side-by-side matrix) and rejects invalid brand counts', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-render-gwtb-multi-'));
  t.after(() => rmDir(dir));

  const { runDir, reportSpec } = await createInductiveRun(dir);

  const gwtbSpec = {
    ...structuredClone(reportSpec),
    method: 'gwtb',
    meta: {
      ...reportSpec.meta,
      title: '三品牌跑鞋沟通策略 GWTB 并排对照',
      method_name: 'GWTB 多品牌沟通策略对照',
    },
    method_visual: {
      headline: '三大跑鞋品牌在 GET / WHO / TO / BY 上的错位与沟通空白',
      mode: 'multi-brand',
      brands: [
        {
          brand: 'BrandAlpha',
          officiality_note: '官方账号已核实，叠加消费者原声校准',
          official_coverage: 'verified_official',
          confidence: '中',
          get: { statement: '追求日常通勤与轻跑兼顾的城市跑者', reason: '官方强调全天候场景', evidence_ids: ['ev-01a'] },
          who: { statement: '想要轻量却担心扣款与售后失联的谨慎买家', reason: '消费者吐槽续费与客服等待', evidence_ids: ['ev-02'] },
          to: { statement: '从观望转为年度复购并信任透明服务', reason: '消除续费顾虑', evidence_ids: ['ev-03'] },
          by: { statement: '通过透明提前提醒与核心稳定同步体验兑现承诺', reason: '正面原声佐证', evidence_ids: ['ev-01b'] },
        },
        {
          brand: 'BrandBeta',
          officiality_note: '达人合作与消费者评论混池，官方自述待补',
          official_coverage: 'mixed',
          confidence: '低',
          get: { statement: '重视移动办公效率的多端重度用户', reason: '围绕多端同步场景展开', evidence_ids: ['ev-04'] },
          who: { statement: '日常够用但害怕离线关键时刻丢稿的用户', reason: '两类用户均提离线摩擦', evidence_ids: ['ev-05'] },
          to: { statement: '在外出弱网场景继续放心深度编辑', reason: '建立可靠性心智', evidence_ids: ['ev-04'] },
          by: { statement: '可核验的冲突保护与本地自动备份机制', reason: '直击核心摩擦', evidence_ids: ['ev-05'] },
        },
        {
          brand: 'BrandGamma',
          officiality_note: '仅有笔记标题清单，诚实降级为标题层传播诊断',
          official_coverage: 'title_only',
          confidence: '低',
          get: { statement: '对价格敏感的入门尝鲜人群（传播推断）', reason: '标题高频强调门槛低', evidence_ids: ['ev-02'] },
          who: { statement: '担心隐性涨价的预算敏感消费者（待评论补证）', reason: '暂缺完整正文与评论', evidence_ids: ['ev-01a'] },
          to: { statement: '完成首次试用转化（传播推断）', reason: '标题导向首单', evidence_ids: ['ev-03'] },
          by: { statement: '明码标价与短信提醒机制（待核实）', reason: '仅标题可见', evidence_ids: ['ev-03'] },
        },
      ],
      comparison_summary: [
        { dimension: '受众与张力空白', insight: '三品牌均未正面回应弱网离线可靠性与续费透明度组合焦虑。' },
        { dimension: '证据对称性提示', insight: 'BrandGamma 仅覆盖标题层，不可与 BrandAlpha 拉平置信度。' },
      ],
      officiality_review: [
        '所有品牌均按单一 GWTB 整合官方与消费者证据，未拆分 A/B 双报告。',
        'BrandGamma 缺失正文与评论，已在矩阵与结论中标明标题层降级。',
      ],
    },
  };

  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(gwtbSpec, null, 2));
  const res = await runCli(['render', runDir]);
  assert.equal(res.status, 0, `multi-brand gwtb render failed: ${res.stderr}`);

  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
  for (const token of ['BrandAlpha', 'BrandBeta', 'BrandGamma', '多品牌并排对照（3 个品牌）', '受众与张力空白', 'E01', 'E05']) {
    assert.ok(md.includes(token), `gwtb md missing ${token}`);
    assert.ok(html.includes(token) || token === '多品牌并排对照（3 个品牌）', `gwtb html missing ${token}`);
  }
  assert.ok(html.includes('GWTB 多品牌并排对照（3 个品牌）'));
  assert.ok(html.includes('BrandAlpha') && html.includes('BrandBeta') && html.includes('BrandGamma'));

  // Multi-brand GWTB must also pass full quali check cleanly!
  const chkGwtb = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(chkGwtb.status, 0, `multi-brand gwtb check failed:\n${chkGwtb.stdout}\n${chkGwtb.stderr}`);

  // Reject multi-brand mode with only 1 brand
  const invalidMulti = structuredClone(gwtbSpec);
  invalidMulti.method_visual.brands = [invalidMulti.method_visual.brands[0]];
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(invalidMulti, null, 2));
  const badRes = await runCli(['render', runDir]);
  assert.equal(badRes.status, 1, 'multi-brand GWTB with 1 brand must fail schema validation');
});

test('quali render compiles all remaining 7 method slugs cleanly with MD/HTML parity', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-render-all9-'));
  t.after(() => rmDir(dir));

  const { runDir, reportSpec } = await createInductiveRun(dir);

  const visuals = {
    ogilvy: {
      headline: '从续费摩擦下潜到掌控感缺口',
      levels: [
        { level: 'L1', title: '表层话题', summary: '用户集中讨论续费扣款与离线冲突。', status: 'supported' },
        { level: 'L2', title: '人性真相', summary: '人们想省心托管订阅，却害怕失去对花钱与数据的掌控。', status: 'supported' },
        { level: 'L3', title: '文化张力', summary: '自动化便利 vs 知情自主权。', status: 'supported' },
        { level: 'L4', title: '条件性品牌资格', summary: '仅当产品透明提醒落地后才具备沟通资格。', status: 'conditional' },
      ],
      tension: {
        title: '省心托管 vs 失控焦虑',
        old_norm: '默认静默自动续费',
        old_norm_evidence: '多位贬损者对无弹窗扣款产生强烈反弹。',
        new_desire: '提前透明告知与随时可控',
        new_desire_evidence: '收到短信提醒的推荐者评价流程最省心。',
        unresolved_cost: '静默续费换来的短期留存正在侵蚀长期口碑。',
      },
    },
    needscope: {
      headline: '品牌意图偏向 Blue 掌控，消费者实际体验滑向摩擦边缘',
      markers: [
        { label: '官方意图', role: 'brand_intent', angle_deg: 210, radius: 0.65, uncertainty_radius: 0.12, space: 'Blue', note: '强调专业可靠' },
        { label: '消费者感知', role: 'consumer_experience', angle_deg: 255, radius: 0.55, uncertainty_radius: 0.18, space: 'Brown', note: '担心被静默扣款' },
      ],
      gap: { current_position: 'Brown 谨慎顾虑', desired_position: 'Blue 掌控信赖', explanation: '扣款与离线冲突拉低掌控感。' },
    },
    tbwa: {
      headline: '打破软件订阅行业默认静默扣款的惯例',
      disruption_path: {
        convention: '把自动续费提醒藏在低触达邮件里',
        fatigue: '用户把静默扣款视作陷阱并转向差评',
        vision: '把透明提醒做成品牌信任护城河',
        disruption_action: '上线续费前双通道确认与一键暂缓',
        fine_line: '改变不透明扣款惯例，守住核心同步工具效率资产',
      },
      conventions: [
        { title: '静默自动续费', layer: '商业模式', maintained_by: '订阅软件同行', fatigue_signal: '贬损者集中吐槽无弹窗扣款', evidence_ids: ['ev-01a', 'ev-02'] },
      ],
    },
    'levi-strauss': {
      headline: '自动托管与自主掌控的二元张力转换',
      opposition: {
        pole_a: '无缝自动托管',
        pole_a_evidence: '核心同步与自动年付带来省心预期',
        pole_b: '显性自主掌控',
        pole_b_evidence: '用户要求提前提醒并掌控本地草稿',
        mediator: '高透明度提前提醒机制',
      },
      transformation: { formula: '静默便利 → 知情信任', explanation: '提醒机制从合规义务转为信任资产。' },
      trend_hypotheses: [
        {
          title: '反静默订阅成为效率工具标配',
          shift: '从隐藏退订入口转向主动提醒确认',
          trigger: '老用户涨价投诉叠加社交平台曝光',
          observable_signal: '主流工具上线短信与弹窗双提醒',
          invalidation: '若多数用户仍对无提醒续费无感则假设失效',
          confidence: '低',
        },
      ],
    },
    'jobs-value-chain': {
      headline: '移动办公中无中断续写与可控付费的核心任务',
      context_trigger: '外出弱网切换设备编辑与年付到期前一周',
      context_evidence: '多位受访者在续费和移动端离线场景触发强烈情绪',
      core_job: '在不担心丢稿和意外扣款的前提下完成跨端内容工作',
      job_outcome: '零意外扣费且离线编辑草稿完整同步',
      acv_chains: [
        {
          attribute: '年付前两天短信提醒',
          consequence: '清晰掌握扣费节点并提前决策',
          value: '省心与被尊重的长期掌控感',
          chain_type: 'explicit',
          evidence_ids: ['ev-03'],
        },
      ],
      barriers_and_alternatives: [
        { kind: 'barrier', label: '邮箱提醒沉底', detail: '续费通知被折叠进垃圾箱导致错过窗口。' },
      ],
    },
    'brand-relationship': {
      headline: '从工具依赖滑向信任裂缝的早期关系信号',
      diagnostic_level: 'relationship_signal',
      events: [
        { stage: '日常使用', event: '认可核心同步功能好用', evidence_ids: ['ev-01b'] },
        { stage: '信任冲突', event: '无提醒自动续费且客服等待3天', evidence_ids: ['ev-01a'] },
      ],
      dimensions: [
        { name: '品牌伙伴质量', status: 'mixed', summary: '核心功能可靠但续费沟通失职', counter: '短信触达者评价流程清晰', evidence_ids: ['ev-01a', 'ev-03'] },
        { name: '承诺', status: 'insufficient', summary: '缺纵向复购历史，证据不足' },
      ],
      maintenance_and_fracture: {
        maintenance: '核心同步工具价值仍提供基础黏性。',
        fracture: '静默续费与离线丢稿直接破坏伙伴可靠性预期。',
      },
    },
    'brand-community': {
      headline: '当前开放题仅见个体使用评价，未见品牌社群结构',
      maturity_level: 'shared_preference',
      maturity_boundary: '缺乏成员间互动链与共同仪式证据，严禁宣称社群已形成。',
      member_group_a: { name: '独立满意用户', relations: '各自评价工具省心，无成员互助记录。' },
      brand_node: '效率工具品牌',
      member_group_b: { name: '受挫反馈用户', relations: '单向向品牌吐槽续费与离线问题。' },
      markers: [
        { name: '共同意识', state: 'insufficient', summary: '无群体归属或内外边界表达。' },
        { name: '仪式与传统', state: 'insufficient', summary: '未见重复传承的社群惯例。' },
        { name: '道德责任', state: 'insufficient', summary: '无成员间互助与新老传帮带证据。' },
      ],
      boundaries_and_roles: ['当前材料为单向问卷开放题，缺少成员回复链与社群角色证据。'],
    },
  };

  for (const [method, visual] of Object.entries(visuals)) {
    const spec = { ...structuredClone(reportSpec), method, method_visual: visual };
    fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(spec, null, 2));
    const res = await runCli(['render', runDir]);
    assert.equal(res.status, 0, `render failed for method ${method}: ${res.stderr}`);
    const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
    const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
    assert.ok(md.includes(visual.headline), `${method}: md missing visual headline`);
    assert.ok(html.includes(visual.headline), `${method}: html missing visual headline`);
    assert.ok(html.includes(CANONICAL_WATERMARK), `${method}: html missing watermark`);
    const chk = await runCli(['check', runDir, '--no-register-handoff']);
    assert.equal(chk.status, 0, `check failed for method ${method}:\n${chk.stdout}\n${chk.stderr}`);
  }
});

// ---------------------------------------------------------------------------
// Slice 4: Hardened `quali.mjs check` gates (all positive & negative cases)
// ---------------------------------------------------------------------------

test('quali check passes clean inductive-thematic run (ratio + scalar metrics, same record_id multi-evidence, redaction_note, counter_search_note)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-check-pass-'));
  t.after(() => rmDir(dir));

  const { runDir } = await createInductiveRun(dir);
  assert.equal((await runCli(['render', runDir])).status, 0);

  const chk = await runCli(['check', runDir, '--no-register-handoff', '--strict-files']);
  assert.equal(chk.status, 0, `check failed on clean run:\n${chk.stdout}\n${chk.stderr}`);
  const out = JSON.parse(chk.stdout);
  assert.equal(out.ok, true);
  assert.equal(out.valid, true);
  assert.equal(out.errors.length, 0);
});

test('quali check hard-blocks provenance=unverified_summary backing approved claim, while allowing hypothesis/downgraded', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-check-summary-'));
  t.after(() => rmDir(dir));

  const { runDir, claimLedger } = await createInductiveRun(dir, { provenance: 'unverified_summary' });
  assert.equal((await runCli(['render', runDir])).status, 0);

  const failRes = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(failRes.status, 1, 'unverified_summary source backing approved claim MUST fail');
  const failOut = JSON.parse(failRes.stdout);
  assert.ok(
    failOut.errors.some((e) => e.code === 'summary_source_backing_approved_claim'),
    `expected summary_source_backing_approved_claim, got ${JSON.stringify(failOut.errors)}`,
  );

  // Downgrade all claims to hypothesis -> no approved claim backed by unverified_summary
  const hypClaims = structuredClone(claimLedger);
  for (const c of hypClaims.claims) c.status = 'hypothesis';
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(hypClaims, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);

  const passRes = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(passRes.status, 0, `unverified_summary backing hypothesis should pass:\n${passRes.stdout}\n${passRes.stderr}`);
});

test('quali check enforces verbatim traceability, redaction_note for bracketed redaction, and flags overly short single-token quotes', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-check-trace-'));
  t.after(() => rmDir(dir));

  const { runDir, evidenceIndex } = await createInductiveRun(dir);
  assert.equal((await runCli(['render', runDir])).status, 0);

  // 1. Missing redaction_note when [...] redaction is used
  const noRedNote = structuredClone(evidenceIndex);
  delete noRedNote.entries.find((e) => e.evidence_id === 'ev-04').redaction_note;
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(noRedNote, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rNoRed = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rNoRed.status, 1);
  assert.ok(JSON.parse(rNoRed.stdout).errors.some((e) => e.code === 'redaction_note_required'));

  // 2. Paraphrased / non-verbatim text
  const paraphrased = structuredClone(evidenceIndex);
  paraphrased.entries[0].text = '用户希望系统提供更加友好的自动扣费提示服务';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(paraphrased, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rPara = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rPara.status, 1);
  assert.ok(JSON.parse(rPara.stdout).errors.some((e) => e.code === 'quote_not_traceable'));

  // 3. Overly short single-token quote (<4 CJK chars or <8 ASCII chars, still verbatim in corpus) -> warning short_quote_truncation_risk
  const shortEv = structuredClone(evidenceIndex);
  shortEv.entries.find((e) => e.evidence_id === 'ev-02').text = '很劝退';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(shortEv, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rShort = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rShort.status, 0, `short verbatim quote should warn, not fail: ${rShort.stdout}\n${rShort.stderr}`);
  assert.ok(
    JSON.parse(rShort.stdout).warnings.some((w) => w.code === 'short_quote_truncation_risk'),
    `expected short_quote_truncation_risk warning, got ${rShort.stdout}`,
  );

  // Also verify ASCII <8 char quote warning (using "PDF" from ev-04 verbatim text)
  const shortAsciiEv = structuredClone(evidenceIndex);
  shortAsciiEv.entries.find((e) => e.evidence_id === 'ev-04').text = 'PDF';
  delete shortAsciiEv.entries.find((e) => e.evidence_id === 'ev-04').redaction_note;
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(shortAsciiEv, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rShortAscii = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rShortAscii.status, 0, `short ASCII verbatim quote should warn, not fail: ${rShortAscii.stdout}\n${rShortAscii.stderr}`);
  assert.ok(
    JSON.parse(rShortAscii.stdout).warnings.some((w) => w.code === 'short_quote_truncation_risk' && w.message.includes('PDF')),
    `expected ASCII short_quote_truncation_risk warning, got ${rShortAscii.stdout}`,
  );

  // 4. Verbatim platform emoji shortcodes like [笑哭R] / [doge] present in raw corpus MUST NOT falsely require redaction_note
  const emojiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-check-emoji-'));
  t.after(() => rmDir(emojiDir));
  const emojiRun = await createInductiveRun(emojiDir);
  const rawCsv = path.join(emojiDir, 'raw', 'nps_open.csv');
  fs.writeFileSync(
    rawCsv,
    fs.readFileSync(rawCsv, 'utf8').replace(
      '扣款后找客服还要等3天',
      '扣款后找客服还要等3天[笑哭R]真是无语[doge]',
    ),
    'utf8',
  );
  assert.equal((await runCli(['ingest', path.join(emojiDir, 'corpus-config.json'), emojiRun.runDir], { cwd: emojiDir })).status, 0);
  const emojiEv = structuredClone(emojiRun.evidenceIndex);
  emojiEv.entries.find((e) => e.evidence_id === 'ev-01a').text = '自动续费前完全没有弹窗提醒，扣款后找客服还要等3天[笑哭R]真是无语[doge]';
  fs.writeFileSync(path.join(emojiRun.runDir, 'evidence-index.json'), JSON.stringify(emojiEv, null, 2));
  assert.equal((await runCli(['render', emojiRun.runDir])).status, 0);
  const rEmoji = await runCli(['check', emojiRun.runDir, '--no-register-handoff']);
  assert.equal(rEmoji.status, 0, `verbatim platform emoji shortcodes [笑哭R]/[doge] must NOT trigger redaction_note_required:\n${rEmoji.stdout}\n${rEmoji.stderr}`);
});

test('quali check rejects same-author / same-record / same-thread-unknown double support unless downgraded', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-check-indep-'));
  t.after(() => rmDir(dir));

  // Build corpus where Alice posts TWO comments in the SAME thread, and two unknown authors post in the same thread
  const rawDir = path.join(dir, 'raw');
  const runDir = path.join(dir, 'run');
  fs.mkdirSync(rawDir, { recursive: true });
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(rawDir, 'dup_author.csv'), [
    'id,author,role,thread,body,note',
    'a1,Alice,consumer_spontaneous,th-same,这款耳机续航缩水很严重，用两小时就掉电,帖子A',
    'a2,Alice,consumer_spontaneous,th-same,真的掉电太快了，通勤路上直接关机,帖子A',
    'a3,Bob,consumer_spontaneous,th-other,我每天通勤用五天充一次电，续航还挺稳的,帖子B',
    'u1,unknown,consumer_spontaneous,th-anon,音质闷闷的不够通透，低频糊成一片,帖子C',
    'u2,unknown,consumer_spontaneous,th-anon,同意楼上说的，人声确实发闷不清亮,帖子C',
    'm1,Carol,consumer_spontaneous,,充电盒盖子用一周就松动异响,帖子D',
    'm2,unknown,consumer_spontaneous,,同款充电盒转轴也有明显松动声,帖子D',
    'm3,unknown,consumer_spontaneous,,换到独立讨论贴里我也遇到盒盖松动问题,帖子E',
  ].join('\n') + '\n', 'utf8');

  const cfgPath = path.join(dir, 'cfg.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [{
      dataset_id: 'earbuds',
      path: 'raw/dup_author.csv',
      provenance: 'source',
      text_fields: ['body'],
      locator_fields: ['id'],
      actor_field: 'author',
      identity_status: 'inferred',
      evidence_role_field: 'role',
      thread_field: 'thread',
      context_fields: ['note'],
    }],
  }));
  assert.equal((await runCli(['ingest', cfgPath, runDir], { cwd: dir })).status, 0);

  const evidence = {
    schema_version: '2.0',
    entries: [
      { evidence_id: 'ev-a1', record_id: 'earbuds__a1', source_id: 'earbuds', dataset_id: 'earbuds', locator: 'a1', actor_identity: 'Alice', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E01', text: '这款耳机续航缩水很严重，用两小时就掉电', context: '帖子A', thread_id: 'th-same' },
      { evidence_id: 'ev-a1b', record_id: 'earbuds__a1', source_id: 'earbuds', dataset_id: 'earbuds', locator: 'a1', actor_identity: 'Alice', identity_status: 'inferred', evidence_role: 'experience_detail', handle: 'E02', text: '用两小时就掉电', context: '帖子A', thread_id: 'th-same' },
      { evidence_id: 'ev-a2', record_id: 'earbuds__a2', source_id: 'earbuds', dataset_id: 'earbuds', locator: 'a2', actor_identity: 'Alice', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E03', text: '真的掉电太快了，通勤路上直接关机', context: '帖子A', thread_id: 'th-same' },
      { evidence_id: 'ev-b1', record_id: 'earbuds__a3', source_id: 'earbuds', dataset_id: 'earbuds', locator: 'a3', actor_identity: 'Bob', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E04', text: '我每天通勤用五天充一次电，续航还挺稳的', context: '帖子B', thread_id: 'th-other' },
      { evidence_id: 'ev-u1', record_id: 'earbuds__u1', source_id: 'earbuds', dataset_id: 'earbuds', locator: 'u1', actor_identity: 'unknown', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', handle: 'E05', text: '音质闷闷的不够通透，低频糊成一片', context: '帖子C', thread_id: 'th-anon' },
      { evidence_id: 'ev-u2', record_id: 'earbuds__u2', source_id: 'earbuds', dataset_id: 'earbuds', locator: 'u2', actor_identity: 'unknown', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', handle: 'E06', text: '同意楼上说的，人声确实发闷不清亮', context: '帖子C', thread_id: 'th-anon' },
      { evidence_id: 'ev-m1', record_id: 'earbuds__m1', source_id: 'earbuds', dataset_id: 'earbuds', locator: 'm1', actor_identity: 'Carol', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', handle: 'E07', text: '充电盒盖子用一周就松动异响', context: '帖子D' },
      { evidence_id: 'ev-m2', record_id: 'earbuds__m2', source_id: 'earbuds', dataset_id: 'earbuds', locator: 'm2', actor_identity: 'unknown', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', handle: 'E08', text: '同款充电盒转轴也有明显松动声', context: '帖子D' },
      { evidence_id: 'ev-m3', record_id: 'earbuds__m3', source_id: 'earbuds', dataset_id: 'earbuds', locator: 'm3', actor_identity: 'unknown', identity_status: 'unknown', evidence_role: 'consumer_spontaneous', handle: 'E09', text: '换到独立讨论贴里我也遇到盒盖松动问题', context: '帖子E' },
    ],
  };

  const baseSpec = {
    schema_version: '2.0',
    method: 'inductive-thematic',
    meta: { title: '耳机体验诊断', subtitle: '独立来源验证', method_name: '通用归纳主题分析', report_type: '定性诊断', data_scope: '耳机评论', date_range: '2026-03', sample_size: '5 条', analysis_date: '2026-12-07' },
    executive: { headline: '续航与音质存在单源争议', summary: '需核实多来源独立性。', key_conclusions: ['续航掉电抱怨目前来自同一发言者。'], recommendations: ['补充更多独立用户评论。'], overall_confidence: '低', decision_boundary: '仅限当前5条评论。', confirmation_scope: '已在方案确认（Plan Sign-off）阶段确认归纳主题诊断。' },
    data_sources: [{ source_id: 'earbuds', label: '耳机评论样本', provenance: 'source', coverage: 'full', record_count: 5, evidence_role: 'consumer_spontaneous' }],
    sample_ledger: ['共 5 条逻辑记录。'],
    field_and_role_ledger: ['评论归属 consumer_spontaneous。'],
    method_visual: { headline: '主题分布', diagnostic_level: 'full_thematic', codebook_summary: '归纳两类主题。', themes: [{ theme_id: 'T1', name: '续航争议', definition: '掉电快抱怨', tension: '个体抱怨与正面体验并存', counter_note: '已有 Bob 反证', evidence_ids: ['ev-a1', 'ev-a2', 'ev-b1'] }] },
    claim_refs: ['C01'],
    appendix: { sampling: ['全量 5 条'], parameters: ['归纳编码'], limitations: ['样本量小'], next_steps: ['补充独立样本'] },
  };

  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(evidence, null, 2));
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(baseSpec, null, 2));

  // Case 1: Alice + Alice (same author in same thread) for approved claim -> FAIL
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C01',
      claim: '通勤场景下耳机续航衰减严重。',
      support_ids: ['ev-a1', 'ev-a2'],
      counter_ids: ['ev-b1'],
      confidence: '中',
      confidence_reason: '两条评论提及掉电。',
      boundary: '仅限当前评论样本。',
      status: 'approved',
    }],
  }, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rSameAuthor = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rSameAuthor.status, 1, 'same-author double support MUST fail');
  assert.ok(JSON.parse(rSameAuthor.stdout).errors.some((e) => e.code === 'insufficient_independent_sources'));

  // Case 2: Same record_id split into ev-a1 + ev-a1b -> FAIL
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C01',
      claim: '通勤场景下耳机续航衰减严重。',
      support_ids: ['ev-a1', 'ev-a1b'],
      counter_ids: ['ev-b1'],
      confidence: '中',
      confidence_reason: '拆成两条节选。',
      boundary: '仅限当前评论样本。',
      status: 'approved',
    }],
  }, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rSameRec = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rSameRec.status, 1, 'same record_id split support MUST fail');
  assert.ok(JSON.parse(rSameRec.stdout).errors.some((e) => e.code === 'insufficient_independent_sources' || e.code === 'same_record_support'));

  // Case 3: Two unknown actors in the SAME thread (th-anon) -> FAIL
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C01',
      claim: '低频调音发闷影响人声清晰度。',
      support_ids: ['ev-u1', 'ev-u2'],
      counter_ids: ['ev-b1'],
      confidence: '中',
      confidence_reason: '两条匿名跟评。',
      boundary: '仅限当前评论样本。',
      status: 'approved',
    }],
  }, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rAnonSameThread = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rAnonSameThread.status, 1, 'two unknown actors in same thread MUST fail');
  assert.ok(JSON.parse(rAnonSameThread.stdout).errors.some((e) => e.code === 'insufficient_independent_sources'));

  // Case 3b: 1 named actor (Carol) + 1 unknown actor with NO distinct thread_id and IDENTICAL context (帖子D) & same dataset_id -> MUST FAIL
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C01',
      claim: '充电盒盖子在日常使用中容易出现松动异响。',
      support_ids: ['ev-m1', 'ev-m2'],
      counter_ids: ['ev-b1'],
      confidence: '中',
      confidence_reason: '具名用户加同贴匿名跟评。',
      boundary: '仅限当前评论样本。',
      status: 'approved',
    }],
  }, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rMixedSameCtx = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rMixedSameCtx.status, 1, '1 named actor + 1 unknown actor with no distinct thread_id and identical context MUST fail');
  assert.ok(JSON.parse(rMixedSameCtx.stdout).errors.some((e) => e.code === 'insufficient_independent_sources'));

  // Case 3c: 1 named actor (Carol, 帖子D) + 1 unknown actor in DISTINCT context (帖子E) -> PASS
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C01',
      claim: '充电盒盖子在日常使用中容易出现松动异响。',
      support_ids: ['ev-m1', 'ev-m3'],
      counter_ids: ['ev-b1'],
      confidence: '中',
      confidence_reason: '具名用户与另一独立讨论贴匿名反馈交叉印证。',
      boundary: '仅限当前评论样本。',
      status: 'approved',
    }],
  }, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rMixedDiffCtx = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rMixedDiffCtx.status, 0, `1 named actor + 1 unknown actor in distinct context should pass:\n${rMixedDiffCtx.stdout}\n${rMixedDiffCtx.stderr}`);

  // Case 4: single_source_downgrade=true with confidence=中 -> FAIL; with confidence=低 -> PASS
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C01',
      claim: '通勤场景下耳机续航衰减严重。',
      support_ids: ['ev-a1', 'ev-a2'],
      counter_ids: ['ev-b1'],
      single_source_downgrade: true,
      confidence: '中',
      confidence_reason: '单源语料。',
      boundary: '仅限单一受访者。',
      status: 'approved',
    }],
  }, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rBadDowngrade = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rBadDowngrade.status, 1);
  assert.ok(JSON.parse(rBadDowngrade.stdout).errors.some((e) => e.code === 'single_source_downgrade_requires_low_confidence'));

  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify({
    schema_version: '2.0',
    claims: [{
      claim_id: 'C01',
      claim: '通勤场景下耳机续航衰减严重。',
      support_ids: ['ev-a1', 'ev-a2'],
      counter_ids: ['ev-b1'],
      single_source_downgrade: true,
      confidence: '低',
      confidence_reason: '语料内仅有单一用户反馈掉电，显式按单源降信。',
      boundary: '仅限单一受访者个案线索。',
      status: 'approved',
    }],
  }, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rOkDowngrade = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rOkDowngrade.status, 0, `single_source_downgrade with confidence=低 should pass:\n${rOkDowngrade.stdout}\n${rOkDowngrade.stderr}`);
});

test('quali check rejects empty counter_ids without counter_search_note, unassigned evidence_role, bad metric arithmetic, whole-number collisions, unregistered bare numbers, and missing report closures', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-check-gates-'));
  t.after(() => rmDir(dir));

  const { runDir, evidenceIndex, claimLedger, metricsLedger, reportSpec } = await createInductiveRun(dir);
  const resetAll = async () => {
    fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(evidenceIndex, null, 2));
    fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(claimLedger, null, 2));
    fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(metricsLedger, null, 2));
    fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(reportSpec, null, 2));
    assert.equal((await runCli(['render', runDir])).status, 0);
  };

  // 1. Empty counter_ids without counter_search_note -> FAIL
  await resetAll();
  const noCounter = structuredClone(claimLedger);
  delete noCounter.claims[1].counter_search_note;
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(noCounter, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rNoCounter = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rNoCounter.status, 1);
  assert.ok(JSON.parse(rNoCounter.stdout).errors.some((e) => e.code === 'counter_evidence_required'));

  // Lazy placeholder counter_search_note ("无") -> FAIL
  noCounter.claims[1].counter_search_note = '无';
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(noCounter, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rLazyCounter = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rLazyCounter.status, 1);
  assert.ok(JSON.parse(rLazyCounter.stdout).errors.some((e) => e.code === 'counter_evidence_required'));

  // 2. evidence_role: "unassigned" -> FAIL
  await resetAll();
  const unassignedEv = structuredClone(evidenceIndex);
  unassignedEv.entries[0].evidence_role = 'unassigned';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(unassignedEv, null, 2));
  const rUnassigned = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rUnassigned.status, 1);
  assert.ok(JSON.parse(rUnassigned.stdout).errors.some((e) => e.code === 'unassigned_evidence_role' || /unassigned/i.test(e.message)));

  // 3. Ratio arithmetic mismatch: 2/5 reported as 90% -> FAIL
  await resetAll();
  const badPctMetrics = structuredClone(metricsLedger);
  badPctMetrics.metrics[1].report_tokens = ['2/5', '90%'];
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(badPctMetrics, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rBadPct = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rBadPct.status, 1);
  assert.ok(JSON.parse(rBadPct.stdout).errors.some((e) => e.code === 'metric_percentage_mismatch'));

  // 4. Scalar mismatch: value 32 reported as 99字 -> FAIL
  await resetAll();
  const badScalar = structuredClone(metricsLedger);
  badScalar.metrics[3].report_tokens = ['99字'];
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(badScalar, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rBadScalar = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rBadScalar.status, 1);
  assert.ok(JSON.parse(rBadScalar.stdout).errors.some((e) => e.code === 'metric_scalar_mismatch'));

  // 5. Whole-number boundary collision: bound metric token "2.6%" MUST NOT match "12.6%"
  await resetAll();
  const boundaryMetrics = structuredClone(metricsLedger);
  boundaryMetrics.metrics.push({
    metric_id: 'tiny-share',
    kind: 'ratio',
    label: '边缘提及率',
    numerator: 26,
    denominator: 1000,
    percentage: 2.6,
    filter: '边界测试',
    generation: 'manual',
    report_tokens: ['2.6%'],
  });
  const boundarySpec = structuredClone(reportSpec);
  boundarySpec.metric_refs = [...boundarySpec.metric_refs, 'tiny-share'];
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(boundaryMetrics, null, 2));
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(boundarySpec, null, 2));
  // Manually replace 2.6% with 12.6% in report.md so substring exists but whole-number does NOT
  const mdOrig = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  fs.writeFileSync(path.join(runDir, 'report.md'), `${mdOrig}\n边缘测试提到 12.6%。\n`);
  const rBoundary = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rBoundary.status, 1);
  assert.ok(JSON.parse(rBoundary.stdout).errors.some((e) => e.code === 'missing_metric_token'));

  // 6. Bidirectional reverse unregistered-number scan on BOTH report.md AND report.html
  await resetAll();
  const mdGood = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const htmlGood = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  fs.writeFileSync(path.join(runDir, 'report.md'), mdGood.replace('核心同步能力本身仍有正向认可。', '核心同步能力满意度高达 87%，仍有正向认可。'));
  const rRogueMd = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rRogueMd.status, 1, 'unregistered 87% in report.md MUST fail');
  assert.ok(JSON.parse(rRogueMd.stdout).errors.some((e) => e.code === 'unregistered_report_number' && e.message.includes('87%')));

  fs.writeFileSync(path.join(runDir, 'report.md'), mdGood);
  fs.writeFileSync(path.join(runDir, 'report.html'), htmlGood.replace('核心同步能力本身仍有正向认可。', '核心同步能力满意度高达 93%，仍有正向认可。'));
  const rRogueHtml = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rRogueHtml.status, 1, 'unregistered 93% in report.html MUST fail');
  assert.ok(JSON.parse(rRogueHtml.stdout).errors.some((e) => e.code === 'unregistered_report_number' && e.message.includes('93%')));

  // 6b. Numeric actor_identity (e.g. real Xiaohongshu nickname "1012") and numeric context in evidence-index MUST NOT false-positive as unregistered_report_number
  await resetAll();
  const numActorEv = structuredClone(evidenceIndex);
  numActorEv.entries[0].actor_identity = '1012';
  numActorEv.entries[0].context = '双11回访 | 500人样本池';
  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(numActorEv, null, 2));
  assert.equal((await runCli(['render', runDir])).status, 0);
  const rNumActor = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rNumActor.status, 0, `numeric actor_identity/context from evidence-index must NOT fail unregistered_report_number:\n${rNumActor.stdout}\n${rNumActor.stderr}`);

  // 7. Missing approved claim in report.md or report.html -> FAIL
  await resetAll();
  const mdDropClaim = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8')
    .replaceAll('移动端离线编辑与草稿同步不稳定在贬损者与中立者中均引发明显挫败。', '（已删去该条主张）');
  fs.writeFileSync(path.join(runDir, 'report.md'), mdDropClaim);
  const rDropClaim = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rDropClaim.status, 1);
  assert.ok(JSON.parse(rDropClaim.stdout).errors.some((e) => e.code === 'missing_approved_claim_in_report'));

  // 8. Missing cited evidence handle in report.html -> FAIL
  await resetAll();
  const htmlDropHandle = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8').replaceAll('E03', 'REMOVED_HANDLE');
  fs.writeFileSync(path.join(runDir, 'report.html'), htmlDropHandle);
  const rDropHandle = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rDropHandle.status, 1);
  assert.ok(JSON.parse(rDropHandle.stdout).errors.some((e) => e.code === 'missing_evidence_handle_in_report'));

  // 9. Raw HTML embedded in report-spec.json -> FAIL
  await resetAll();
  const rawHtmlSpec = structuredClone(reportSpec);
  rawHtmlSpec.executive.decision_boundary = '仅限当前语料 <b>加粗注入</b>';
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(rawHtmlSpec, null, 2));
  const rRawSpec = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rRawSpec.status, 1);
  assert.ok(JSON.parse(rRawSpec.stdout).errors.some((e) => e.code === 'raw_html_in_report_spec'));

  // 10. Direct hot-patch to report.md or report.html without recompiling from report-spec.json -> FAIL report_out_of_sync_with_spec
  await resetAll();
  const cleanMd = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const cleanHtml = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  fs.writeFileSync(path.join(runDir, 'report.md'), cleanMd.replace('核心同步能力本身仍有正向认可。', '核心同步能力本身仍获高度正向评价。'));
  const rHotPatchMd = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rHotPatchMd.status, 1, 'hot-patching report.md directly without recompiling MUST fail');
  assert.ok(
    JSON.parse(rHotPatchMd.stdout).errors.some((e) => e.code === 'report_out_of_sync_with_spec'),
    `expected report_out_of_sync_with_spec for report.md, got ${rHotPatchMd.stdout}`,
  );

  fs.writeFileSync(path.join(runDir, 'report.md'), cleanMd);
  fs.writeFileSync(path.join(runDir, 'report.html'), cleanHtml.replace('核心同步能力本身仍有正向认可。', '核心同步能力本身仍获高度正向评价。'));
  const rHotPatchHtml = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rHotPatchHtml.status, 1, 'hot-patching report.html directly without recompiling MUST fail');
  assert.ok(
    JSON.parse(rHotPatchHtml.stdout).errors.some((e) => e.code === 'report_out_of_sync_with_spec'),
    `expected report_out_of_sync_with_spec for report.html, got ${rHotPatchHtml.stdout}`,
  );
});

// ---------------------------------------------------------------------------
// Slice 5: verified_analysis auto-registration & planners-fact-check E2E handoff
// ---------------------------------------------------------------------------

test('quali check auto-registers verified_analysis on PASS, preserves provenance ceiling & blind spots, is idempotent, and passes fact-check ledger validate, import-analysis, and surface', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-handoff-e2e-'));
  t.after(() => rmDir(dir));

  const { runDir } = await createInductiveRun(dir, { provenance: 'source', coverageStatus: 'partial' });
  assert.equal((await runCli(['render', runDir])).status, 0);

  // 1st run: auto-registers verified_analysis
  const chk1 = await runCli(['check', runDir, '--strict-files']);
  assert.equal(chk1.status, 0, `check with handoff failed:\n${chk1.stdout}\n${chk1.stderr}`);
  const out1 = JSON.parse(chk1.stdout);
  assert.equal(out1.valid, true);
  assert.equal(out1.handoff?.registered, true);
  assert.equal(out1.handoff?.provenance, 'verified_derived', 'verified_analysis handoff from source must issue verified_derived (never launder to raw source)');

  const manifestPath = path.join(runDir, 'verified-analysis.json');
  assert.equal(fs.existsSync(manifestPath), true, 'verified-analysis.json must be written on check PASS');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.deepEqual(manifest.derived_from_sources, ['nps-open-q2']);
  const artPaths = (manifest.artifacts ?? []).map((a) => (typeof a === 'string' ? a : a.path));
  for (const expectedArt of ['evidence-index.json', 'claim-ledger.json', 'metrics-ledger.json', 'report.md']) {
    assert.ok(artPaths.includes(expectedArt), `manifest artifacts missing ${expectedArt}`);
  }

  // Validate runDir/source-index.json directly via fact-check.mjs ledger validate
  const runIdxPath = path.join(runDir, 'source-index.json');
  const valRunIdx = await runFactCheck(['ledger', 'validate', runIdxPath, '--strict-files']);
  assert.equal(valRunIdx.status, 0, `fact-check ledger validate on run source-index failed:\n${valRunIdx.stdout}\n${valRunIdx.stderr}`);
  const runIdxDoc = JSON.parse(fs.readFileSync(runIdxPath, 'utf8'));
  assert.equal(runIdxDoc.contract_version, 'source-index/4.0.0');
  const vaEntry = runIdxDoc.sources.find((s) => s.audit_layer?.mode === 'verified_analysis');
  assert.ok(vaEntry, 'source-index.json must contain verified_analysis entry');
  assert.equal(vaEntry.provenance, 'verified_derived');
  assert.ok(Array.isArray(vaEntry.audit_layer.artifacts) && vaEntry.audit_layer.artifacts.length >= 4);
  assert.equal(vaEntry.meta?.counts?.evidence_entries, 6);

  // 2nd run: idempotency check (must NOT fail with verified_analysis_cycle!)
  const chk2 = await runCli(['check', runDir, '--strict-files']);
  assert.equal(chk2.status, 0, `2nd quali check failed (idempotency):\n${chk2.stdout}\n${chk2.stderr}`);

  // Downstream project imports verified_analysis via fact-check.mjs ledger import-analysis
  const downstreamDir = path.join(dir, 'bypage-downstream');
  fs.mkdirSync(path.join(downstreamDir, 'raw'), { recursive: true });
  const downIdxPath = path.join(downstreamDir, 'source-index.json');
  assert.equal((await runFactCheck(['ledger', 'init', downIdxPath, '--source-root', 'raw'])).status, 0);
  const imp = await runFactCheck(['ledger', 'import-analysis', downIdxPath, '--from-analysis', runDir, '--stamp', '--strict-files']);
  assert.equal(imp.status, 0, `import-analysis failed:\n${imp.stdout}\n${imp.stderr}`);

  const downIdxDoc = JSON.parse(fs.readFileSync(downIdxPath, 'utf8'));
  const downVa = downIdxDoc.sources.find((s) => s.audit_layer?.mode === 'verified_analysis');
  assert.equal(downVa.provenance, 'verified_derived');
  assert.ok(
    downIdxDoc.blind_spots.some((b) => b.gap_scope === '3月6日之后未导出开放题'),
    'downstream source-index must inherit upstream blind_spots[]',
  );
  const valDown = await runFactCheck(['ledger', 'validate', downIdxPath, '--strict-files']);
  assert.equal(valDown.status, 0, `downstream ledger validate failed:\n${valDown.stdout}\n${valDown.stderr}`);

  // Downstream draft scanned by fact-check.mjs surface recognizes verified ratio/scalar/quote numbers & catches fabricated ones
  const draftMd = path.join(downstreamDir, 'by-page.md');
  fs.writeFileSync(draftMd, [
    '# 续费与移动端体验诊断页',
    '',
    '续费通知与价格透明占比 60%（3/5），移动端离线冲突占 40%（2/5）。',
    '本批开放题覆盖 5 天，中位字数 32 字；受访者吐槽客服等待 3 天。',
    '虚构漂移：满意度高达 91%，客诉积压 888 件。',
    '',
  ].join('\n'), 'utf8');

  const surf = await runFactCheck(['surface', draftMd, '--source-index', downIdxPath]);
  assert.equal(surf.status, 0, `fact-check surface failed:\n${surf.stdout}\n${surf.stderr}`);
  const surfDoc = JSON.parse(surf.stdout);
  const orphans = (surfDoc.unmatched_in_sources ?? []).map((u) => u.surface);
  for (const okNum of ['60', '3', '5', '40', '2', '32']) {
    assert.equal(orphans.includes(okNum), false, `verified number ${okNum} must NOT be flagged as orphan; orphans=${JSON.stringify(orphans)}`);
  }
  assert.ok(orphans.includes('91'), `fabricated 91 must be flagged as orphan; orphans=${JSON.stringify(orphans)}`);
  assert.ok(orphans.includes('888'), `fabricated 888 must be flagged as orphan; orphans=${JSON.stringify(orphans)}`);

  // Materialized ratio/percentage values in metrics-ledger.json (even for non-terminating 1/3 with fraction-only report_tokens)
  // are recognized natively by fact-check surface v2 without numerator/denominator division special-casing
  const ratioDir = path.join(dir, 'ratio-materialization');
  const { runDir: ratioRunDir } = await createInductiveRun(ratioDir);
  const ratioMetrics = JSON.parse(fs.readFileSync(path.join(ratioRunDir, 'metrics-ledger.json'), 'utf8'));
  ratioMetrics.metrics.push({
    metric_id: 'm-third-aux',
    kind: 'ratio',
    label: '三分之一辅助占比',
    numerator: 1,
    denominator: 3,
    ratio: 0.333333,
    percentage: 33.3,
    filter: '三分之一子样本',
    generation: 'quali corpus aggregate',
    report_tokens: ['1/3'],
  });
  fs.writeFileSync(path.join(ratioRunDir, 'metrics-ledger.json'), `${JSON.stringify(ratioMetrics, null, 2)}\n`, 'utf8');
  assert.equal((await runCli(['render', ratioRunDir])).status, 0);
  const ratioChk = await runCli(['check', ratioRunDir, '--strict-files']);
  assert.equal(ratioChk.status, 0, `ratio materialization check failed:\n${ratioChk.stdout}\n${ratioChk.stderr}`);
  const ratioDownDir = path.join(dir, 'ratio-downstream');
  fs.mkdirSync(path.join(ratioDownDir, 'raw'), { recursive: true });
  const ratioDownIdx = path.join(ratioDownDir, 'source-index.json');
  assert.equal((await runFactCheck(['ledger', 'init', ratioDownIdx, '--source-root', 'raw'])).status, 0);
  assert.equal((await runFactCheck(['ledger', 'import-analysis', ratioDownIdx, '--from-analysis', ratioRunDir, '--stamp', '--strict-files'])).status, 0);
  const ratioDraft = path.join(ratioDownDir, 'deck.md');
  fs.writeFileSync(ratioDraft, '该项占比为 33.3%（约 33%，精确 33.33%），而未核实数据 47% 应被拦下。\n', 'utf8');
  const ratioSurf = await runFactCheck(['surface', ratioDraft, '--source-index', ratioDownIdx]);
  assert.equal(ratioSurf.status, 0, `ratio surface failed:\n${ratioSurf.stdout}\n${ratioSurf.stderr}`);
  const ratioOrphans = (JSON.parse(ratioSurf.stdout).unmatched_in_sources ?? []).map((u) => u.surface);
  for (const okPct of ['33.3', '33', '33.33']) {
    assert.equal(ratioOrphans.includes(okPct), false, `materialized ratio percentage ${okPct}% must match natively without division special-case; orphans=${JSON.stringify(ratioOrphans)}`);
  }
  assert.ok(ratioOrphans.includes('47'), `unbacked 47% must still be flagged as orphan; orphans=${JSON.stringify(ratioOrphans)}`);
});

// ---------------------------------------------------------------------------
// Slice 6: check repaired_from integrity gate (happy path + all tamper/missing/excluded blocks)
// ---------------------------------------------------------------------------

test('quali check verifies repaired_from lineage end-to-end (including handoff & idempotency) and blocks missing raw/script/log, hash drift, empty log, or excluded/unread raw origins', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-repaired-check-'));
  t.after(() => rmDir(dir));

  // Verify check --help documents repaired_from & analysis-dataset.jsonl
  const helpRes = await runCli(['check', '--help']);
  assert.equal(helpRes.status, 0);
  assert.match(helpRes.stdout, /repaired_from/, 'check --help must document repaired_from verification');
  assert.match(helpRes.stdout, /analysis-dataset\.jsonl/, 'check --help must document analysis-dataset.jsonl');

  const { runDir, repairedPaths } = await createInductiveRun(dir, { repairedFrom: true });
  assert.equal((await runCli(['render', runDir])).status, 0);

  // 1. Clean repaired_from run passes check + auto verified_analysis handoff + idempotent 2nd check + downstream import-analysis
  const chk1 = await runCli(['check', runDir, '--strict-files']);
  assert.equal(chk1.status, 0, `repaired_from check failed:\n${chk1.stdout}\n${chk1.stderr}`);
  const out1 = JSON.parse(chk1.stdout);
  assert.equal(out1.valid, true);
  assert.equal(out1.handoff?.registered, true);
  assert.equal(out1.handoff?.provenance, 'verified_derived');

  const chk2 = await runCli(['check', runDir, '--strict-files']);
  assert.equal(chk2.status, 0, `2nd repaired_from check (idempotency) failed:\n${chk2.stdout}\n${chk2.stderr}`);

  const downDir = path.join(dir, 'downstream');
  fs.mkdirSync(path.join(downDir, 'raw'), { recursive: true });
  const downIdx = path.join(downDir, 'source-index.json');
  assert.equal((await runFactCheck(['ledger', 'init', downIdx, '--source-root', 'raw'])).status, 0);
  const impRes = await runFactCheck(['ledger', 'import-analysis', downIdx, '--from-analysis', runDir, '--stamp', '--strict-files']);
  assert.equal(impRes.status, 0, `downstream import-analysis on repaired run failed:\n${impRes.stdout}\n${impRes.stderr}`);

  // Backup clean files for negative tamper assertions
  const idxPath = path.join(runDir, 'source-index.json');
  const cleanIdxText = fs.readFileSync(idxPath, 'utf8');
  const cleanRawText = fs.readFileSync(repairedPaths.dirtyRawPath, 'utf8');
  const cleanWorkingText = fs.readFileSync(repairedPaths.workingCleanPath, 'utf8');
  const cleanScriptText = fs.readFileSync(repairedPaths.repairScriptPath, 'utf8');
  const cleanLogText = fs.readFileSync(repairedPaths.repairLogPath, 'utf8');

  const restoreClean = () => {
    fs.writeFileSync(idxPath, cleanIdxText, 'utf8');
    fs.writeFileSync(repairedPaths.dirtyRawPath, cleanRawText, 'utf8');
    fs.writeFileSync(repairedPaths.workingCleanPath, cleanWorkingText, 'utf8');
    fs.writeFileSync(repairedPaths.repairScriptPath, cleanScriptText, 'utf8');
    fs.writeFileSync(repairedPaths.repairLogPath, cleanLogText, 'utf8');
  };

  // 2. Missing untouched raw file -> MUST block even without --strict-files
  restoreClean();
  fs.unlinkSync(repairedPaths.dirtyRawPath);
  const rMissingRaw = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rMissingRaw.status, 1, 'missing untouched raw file MUST fail check');
  assert.ok(
    JSON.parse(rMissingRaw.stdout).errors.some((e) => e.code === 'repaired_origin_missing'),
    `expected repaired_origin_missing, got ${rMissingRaw.stdout}`,
  );

  // 3. Untouched raw file hash drift -> MUST block
  restoreClean();
  fs.writeFileSync(repairedPaths.dirtyRawPath, `${cleanRawText}# tampered\n`, 'utf8');
  const rDriftRaw = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rDriftRaw.status, 1);
  assert.ok(
    JSON.parse(rDriftRaw.stdout).errors.some((e) => e.code === 'repaired_origin_hash_mismatch' || e.code === 'source_index_origin_hash_mismatch'),
    `expected raw origin hash mismatch, got ${rDriftRaw.stdout}`,
  );

  // 4. Missing repair script -> MUST block
  restoreClean();
  fs.unlinkSync(repairedPaths.repairScriptPath);
  const rMissingScript = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rMissingScript.status, 1);
  assert.ok(
    JSON.parse(rMissingScript.stdout).errors.some((e) => e.code === 'repaired_script_missing'),
    `expected repaired_script_missing, got ${rMissingScript.stdout}`,
  );

  // 5. Repair script hash drift -> MUST block
  restoreClean();
  fs.writeFileSync(repairedPaths.repairScriptPath, `${cleanScriptText}# sneaky edit\n`, 'utf8');
  const rDriftScript = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rDriftScript.status, 1);
  assert.ok(
    JSON.parse(rDriftScript.stdout).errors.some((e) => e.code === 'repaired_script_hash_mismatch'),
    `expected repaired_script_hash_mismatch, got ${rDriftScript.stdout}`,
  );

  // 6. Missing repair-log.md -> MUST block
  restoreClean();
  fs.unlinkSync(repairedPaths.repairLogPath);
  const rMissingLog = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rMissingLog.status, 1);
  assert.ok(
    JSON.parse(rMissingLog.stdout).errors.some((e) => e.code === 'repaired_log_missing'),
    `expected repaired_log_missing, got ${rMissingLog.stdout}`,
  );

  // 7. Repair log hash drift -> MUST block
  restoreClean();
  fs.writeFileSync(repairedPaths.repairLogPath, `${cleanLogText}\n- Edited after ingest\n`, 'utf8');
  const rDriftLog = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rDriftLog.status, 1);
  assert.ok(
    JSON.parse(rDriftLog.stdout).errors.some((e) => e.code === 'repaired_log_hash_mismatch'),
    `expected repaired_log_hash_mismatch, got ${rDriftLog.stdout}`,
  );

  // 8. Repaired working file hash drift -> MUST block
  restoreClean();
  fs.writeFileSync(repairedPaths.workingCleanPath, `${cleanWorkingText}\n`, 'utf8');
  const rDriftWorking = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rDriftWorking.status, 1);
  assert.ok(
    JSON.parse(rDriftWorking.stdout).errors.some((e) => e.code === 'repaired_working_file_hash_mismatch'),
    `expected repaired_working_file_hash_mismatch, got ${rDriftWorking.stdout}`,
  );

  // 9. Hand-edited & re-stamped source-index.json dropping repair_log from audit_layer.artifacts -> MUST block
  restoreClean();
  const droppedLogDoc = JSON.parse(cleanIdxText);
  const rawEntry1 = droppedLogDoc.sources.find((s) => s.source_id === 'nps-open-q2');
  rawEntry1.audit_layer.artifacts = rawEntry1.audit_layer.artifacts.filter((a) => a.role !== 'repair_log');
  droppedLogDoc.index_sha256 = null;
  fs.writeFileSync(idxPath, `${JSON.stringify(droppedLogDoc, null, 2)}\n`, 'utf8');
  assert.equal((await runFactCheck(['ledger', 'validate', idxPath, '--stamp'])).status, 0);
  const rDroppedLog = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rDroppedLog.status, 1);
  assert.ok(
    JSON.parse(rDroppedLog.stdout).errors.some((e) => e.code === 'repaired_log_missing'),
    `expected repaired_log_missing when artifact dropped, got ${rDroppedLog.stdout}`,
  );

  // 10. Hand-edited & re-stamped source-index.json marking repaired raw source as excluded -> MUST block
  restoreClean();
  const excludedDoc = JSON.parse(cleanIdxText);
  excludedDoc.sources = excludedDoc.sources.filter((s) => s.audit_layer?.mode !== 'verified_analysis');
  const rawEntry2 = excludedDoc.sources.find((s) => s.source_id === 'nps-open-q2');
  rawEntry2.origin.sha256 = null;
  delete rawEntry2.origin.bytes;
  rawEntry2.coverage.status = 'excluded';
  rawEntry2.coverage.reason = '错把脏原件标为 excluded';
  rawEntry2.coverage.impact_if_incomplete = '破坏回源血统';
  excludedDoc.index_sha256 = null;
  fs.writeFileSync(idxPath, `${JSON.stringify(excludedDoc, null, 2)}\n`, 'utf8');
  assert.equal((await runFactCheck(['ledger', 'validate', idxPath, '--stamp'])).status, 0);
  const rExcludedRaw = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rExcludedRaw.status, 1);
  assert.ok(
    JSON.parse(rExcludedRaw.stdout).errors.some((e) => e.code === 'repaired_origin_skipped_coverage'),
    `expected repaired_origin_skipped_coverage, got ${rExcludedRaw.stdout}`,
  );

  // 11. Separate excluded source entry pointing to the same dirty raw file -> MUST block
  restoreClean();
  const dupExcludedDoc = JSON.parse(cleanIdxText);
  dupExcludedDoc.sources.push({
    source_id: 'dirty-raw-excluded-copy',
    origin: { path: 'raw/nps_open_dirty.csv', sha256: null },
    provenance: 'source',
    audit_layer: { mode: 'normalized_corpus', path: null, sha256: null, derived_from_sha256: null, snapshot_sha256: null, method: 'excluded', anchor_marks: null },
    coverage: { status: 'excluded', read_scope: null, reason: '脏数据已另存清洗稿', impact_if_incomplete: '原件被排除' },
    meta: { kind: 'corpus' },
  });
  dupExcludedDoc.index_sha256 = null;
  fs.writeFileSync(idxPath, `${JSON.stringify(dupExcludedDoc, null, 2)}\n`, 'utf8');
  assert.equal((await runFactCheck(['ledger', 'validate', idxPath, '--stamp'])).status, 0);
  const rDupExcluded = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rDupExcluded.status, 1);
  assert.ok(
    JSON.parse(rDupExcluded.stdout).errors.some((e) => e.code === 'repaired_origin_marked_excluded'),
    `expected repaired_origin_marked_excluded, got ${rDupExcluded.stdout}`,
  );

  // 12. Repaired source downgraded to unverified_summary -> MUST block
  restoreClean();
  const badProvDoc = JSON.parse(cleanIdxText);
  badProvDoc.sources = badProvDoc.sources.filter((s) => s.audit_layer?.mode !== 'verified_analysis');
  badProvDoc.sources.find((s) => s.source_id === 'nps-open-q2').provenance = 'unverified_summary';
  badProvDoc.index_sha256 = null;
  fs.writeFileSync(idxPath, `${JSON.stringify(badProvDoc, null, 2)}\n`, 'utf8');
  assert.equal((await runFactCheck(['ledger', 'validate', idxPath, '--stamp'])).status, 0);
  const rBadProv = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rBadProv.status, 1);
  assert.ok(
    JSON.parse(rBadProv.stdout).errors.some((e) => e.code === 'repaired_origin_invalid_provenance'),
    `expected repaired_origin_invalid_provenance, got ${rBadProv.stdout}`,
  );

  // 13. Repaired source marked unread -> MUST block
  restoreClean();
  const unreadDoc = JSON.parse(cleanIdxText);
  unreadDoc.sources = unreadDoc.sources.filter((s) => s.audit_layer?.mode !== 'verified_analysis');
  const rawEntry3 = unreadDoc.sources.find((s) => s.source_id === 'nps-open-q2');
  rawEntry3.origin.sha256 = null;
  delete rawEntry3.origin.bytes;
  rawEntry3.coverage.status = 'unread';
  rawEntry3.coverage.reason = '错把脏原件标为 unread';
  rawEntry3.coverage.impact_if_incomplete = '破坏回源血统';
  unreadDoc.index_sha256 = null;
  fs.writeFileSync(idxPath, `${JSON.stringify(unreadDoc, null, 2)}\n`, 'utf8');
  assert.equal((await runFactCheck(['ledger', 'validate', idxPath, '--stamp'])).status, 0);
  const rUnreadRaw = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rUnreadRaw.status, 1);
  assert.ok(
    JSON.parse(rUnreadRaw.stdout).errors.some((e) => e.code === 'repaired_origin_skipped_coverage'),
    `expected repaired_origin_skipped_coverage for unread, got ${rUnreadRaw.stdout}`,
  );

  // 14. Empty repair-log.md even if hash matches -> MUST block BOTH fact-check artifact_empty (non_empty: true) AND quali repaired_log_empty
  restoreClean();
  fs.writeFileSync(repairedPaths.repairLogPath, '   \n', 'utf8');
  const { createHash } = await import('node:crypto');
  const { computeIndexSha256 } = await import('./lib/json-hash.mjs');
  const emptyLogSha = createHash('sha256').update(fs.readFileSync(repairedPaths.repairLogPath)).digest('hex');
  const emptyLogDoc = JSON.parse(cleanIdxText);
  emptyLogDoc.sources = emptyLogDoc.sources.filter((s) => s.audit_layer?.mode !== 'verified_analysis');
  emptyLogDoc.sources.find((s) => s.source_id === 'nps-open-q2')
    .audit_layer.artifacts.find((a) => a.role === 'repair_log').sha256 = emptyLogSha;
  emptyLogDoc.index_sha256 = computeIndexSha256(emptyLogDoc);
  fs.writeFileSync(idxPath, `${JSON.stringify(emptyLogDoc, null, 2)}\n`, 'utf8');
  const fcEmptyVal = await runFactCheck(['ledger', 'validate', idxPath, '--strict-files']);
  assert.equal(fcEmptyVal.status, 1, 'fact-check must reject empty repair_log via non_empty: true');
  assert.ok(JSON.parse(fcEmptyVal.stdout).errors.some((e) => e.code === 'artifact_empty'));
  const rEmptyLog = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(rEmptyLog.status, 1);
  assert.ok(
    JSON.parse(rEmptyLog.stdout).errors.some((e) => e.code === 'repaired_log_empty'),
    `expected repaired_log_empty, got ${rEmptyLog.stdout}`,
  );
});

// ---------------------------------------------------------------------------
// Slice 7: render & check analysis-dataset.jsonl priority + legacy coded-corpus.jsonl compatibility
// ---------------------------------------------------------------------------

test('quali render and check prioritize immutable analysis-dataset.jsonl (registering analysis_dataset artifact), block mutated origin columns, and keep legacy coded-corpus.jsonl transparent compatibility', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-dataset-render-check-'));
  t.after(() => rmDir(dir));

  // Verify render --help reflects analysis-dataset.jsonl & coded-corpus.jsonl
  const renderHelp = await runCli(['render', '--help']);
  assert.equal(renderHelp.status, 0);
  assert.match(renderHelp.stdout, /analysis-dataset\.jsonl/, 'render --help must document analysis-dataset.jsonl');
  assert.match(renderHelp.stdout, /coded-corpus\.jsonl/, 'render --help must mention coded-corpus.jsonl compatibility');

  // Case A: Canonical analysis-dataset.jsonl run
  const dirA = path.join(dir, 'canonical');
  const { runDir: runA } = await createInductiveRun(dirA);
  const corpusA = fs.readFileSync(path.join(runA, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  const analysisDatasetA = corpusA.map((rec, i) => ({
    ...rec,
    code: i < 3 ? '续费通知与价格透明' : '移动端离线与同步稳定',
    sentiment: i === 2 ? 'positive' : 'negative',
    friction_tags: i < 3 ? ['续费提醒'] : ['离线冲突', '草稿丢失'],
  }));
  const datasetPathA = path.join(runA, 'analysis-dataset.jsonl');
  fs.writeFileSync(datasetPathA, analysisDatasetA.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  // Also drop a legacy coded-corpus.jsonl alongside to prove analysis-dataset.jsonl takes priority
  fs.writeFileSync(
    path.join(runA, 'coded-corpus.jsonl'),
    corpusA.map((rec) => JSON.stringify({ record_id: rec.record_id, code: 'legacy' })).join('\n') + '\n',
    'utf8',
  );

  const renA = await runCli(['render', runA]);
  assert.equal(renA.status, 0, `render with analysis-dataset.jsonl failed:\n${renA.stderr}\n${renA.stdout}`);
  const renAJson = JSON.parse(renA.stdout);
  assert.equal(renAJson.dataset_snapshot?.kind, 'analysis-dataset');
  assert.equal(renAJson.dataset_snapshot?.row_count, 5);
  assert.ok(renAJson.dataset_snapshot?.semantic_columns?.some((c) => c.name === 'friction_tags' && c.kind === 'multi'));

  const chkA = await runCli(['check', runA, '--strict-files']);
  assert.equal(chkA.status, 0, `check with analysis-dataset.jsonl failed:\n${chkA.stdout}\n${chkA.stderr}`);
  const chkAJson = JSON.parse(chkA.stdout);
  assert.equal(chkAJson.valid, true);
  assert.equal(chkAJson.dataset_snapshot?.kind, 'analysis-dataset');
  const manifestA = JSON.parse(fs.readFileSync(path.join(runA, 'verified-analysis.json'), 'utf8'));
  const dsArtA = (manifestA.artifacts ?? []).find((a) => a.role === 'analysis_dataset');
  assert.ok(dsArtA && dsArtA.path === 'analysis-dataset.jsonl', `verified-analysis.json must register analysis_dataset artifact: ${JSON.stringify(manifestA.artifacts)}`);

  // Negative: Mutating an origin column inside analysis-dataset.jsonl MUST fail both render and check
  const mutatedA = structuredClone(analysisDatasetA);
  mutatedA[0].text = '篡改过的原音';
  fs.writeFileSync(datasetPathA, mutatedA.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');

  const renMut = await runCli(['render', runA]);
  assert.equal(renMut.status, 1, 'render must reject analysis-dataset.jsonl with mutated origin column');
  assert.match(renMut.stderr, /不可变|不一致|text/i);

  const chkMut = await runCli(['check', runA, '--no-register-handoff']);
  assert.equal(chkMut.status, 1, 'check must reject analysis-dataset.jsonl with mutated origin column');
  assert.ok(
    JSON.parse(chkMut.stdout).errors.some((e) => e.code === 'analysis_dataset_origin_mutated'),
    `expected analysis_dataset_origin_mutated, got ${chkMut.stdout}`,
  );

  // Negative: Unknown record_id in analysis-dataset.jsonl MUST fail check
  const unknownIdA = structuredClone(analysisDatasetA);
  unknownIdA.push({ ...analysisDatasetA[0], record_id: 'nps-open-q2__INVENTED' });
  fs.writeFileSync(datasetPathA, unknownIdA.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8');
  const chkUnknown = await runCli(['check', runA, '--no-register-handoff']);
  assert.equal(chkUnknown.status, 1);
  assert.ok(
    JSON.parse(chkUnknown.stdout).errors.some((e) => e.code === 'analysis_dataset_unknown_record_id'),
    `expected analysis_dataset_unknown_record_id, got ${chkUnknown.stdout}`,
  );

  // Case B: Legacy coded-corpus.jsonl only (no analysis-dataset.jsonl) remains 100% compatible
  const dirB = path.join(dir, 'legacy');
  const { runDir: runB } = await createInductiveRun(dirB);
  const corpusB = fs.readFileSync(path.join(runB, 'normalized-corpus.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  fs.writeFileSync(
    path.join(runB, 'coded-corpus.jsonl'),
    corpusB.map((rec, i) => JSON.stringify({ record_id: rec.record_id, code: i < 3 ? '续费通知与价格透明' : '移动端离线与同步稳定' })).join('\n') + '\n',
    'utf8',
  );

  const renB = await runCli(['render', runB]);
  assert.equal(renB.status, 0, `render with legacy coded-corpus.jsonl failed: ${renB.stderr}`);
  assert.equal(JSON.parse(renB.stdout).dataset_snapshot?.kind, 'coded-corpus');

  const chkB = await runCli(['check', runB, '--strict-files']);
  assert.equal(chkB.status, 0, `check with legacy coded-corpus.jsonl failed:\n${chkB.stdout}\n${chkB.stderr}`);
  const chkBJson = JSON.parse(chkB.stdout);
  assert.equal(chkBJson.valid, true);
  assert.equal(chkBJson.dataset_snapshot?.kind, 'coded-corpus');
  const manifestB = JSON.parse(fs.readFileSync(path.join(runB, 'verified-analysis.json'), 'utf8'));
  const dsArtB = (manifestB.artifacts ?? []).find((a) => a.role === 'coded_corpus');
  assert.ok(dsArtB && dsArtB.path === 'coded-corpus.jsonl', 'legacy coded-corpus.jsonl must continue registering coded_corpus artifact');

  // Case C: Renaming handoff-id (or method) after modifying & re-rendering report must prune stale self-handoff entry without self-locking
  const specB = JSON.parse(fs.readFileSync(path.join(runB, 'report-spec.json'), 'utf8'));
  specB.meta.subtitle = `${specB.meta.subtitle}（修订版）`;
  fs.writeFileSync(path.join(runB, 'report-spec.json'), JSON.stringify(specB, null, 2), 'utf8');
  assert.equal((await runCli(['render', runB])).status, 0);
  const chkRenamed = await runCli(['check', runB, '--strict-files', '--handoff-id', 'quali-renamed-v2']);
  assert.equal(chkRenamed.status, 0, `renamed handoff-id check self-locked:\n${chkRenamed.stdout}\n${chkRenamed.stderr}`);
  const manifestRenamed = JSON.parse(fs.readFileSync(path.join(runB, 'verified-analysis.json'), 'utf8'));
  assert.equal(manifestRenamed.source_id, 'quali-renamed-v2');
  assert.ok(!manifestRenamed.derived_from_sources.includes('quali-verified-inductive-thematic'));
  const siB = JSON.parse(fs.readFileSync(path.join(runB, 'source-index.json'), 'utf8'));
  assert.equal(siB.sources.some((s) => s.source_id === 'quali-verified-inductive-thematic'), false, 'stale self-handoff entry must be pruned');
  assert.equal(siB.sources.some((s) => s.source_id === 'quali-renamed-v2'), true);
});

// ---------------------------------------------------------------------------
// Slice 8 (v3.1 #03): Two-tier claim_nature (empirical vs generative_hypothesis)
// ---------------------------------------------------------------------------

test('claim_nature supports empirical (default when omitted) vs generative_hypothesis with restrained Swiss MD+HTML tags and rejects invalid values', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-claim-nature-'));
  t.after(() => rmDir(dir));

  const { runDir, claimLedger, reportSpec } = await createInductiveRun(dir);

  // C01 omits claim_nature (must default to empirical -> 语料实证)
  // C02 explicitly declares claim_nature: "generative_hypothesis" (must render -> 激发性假说)
  const mixedClaims = structuredClone(claimLedger);
  delete mixedClaims.claims[0].claim_nature;
  mixedClaims.claims[1].claim_nature = 'generative_hypothesis';
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(mixedClaims, null, 2));

  const ogilvySpec = {
    ...structuredClone(reportSpec),
    method: 'ogilvy',
    meta: { ...reportSpec.meta, method_name: 'Ogilvy 消费者洞察' },
    method_visual: {
      headline: '从续费摩擦下潜至知情掌控张力',
      levels: [
        { level: 'L1', title: '表层观察', summary: '贬损者吐槽静默自动续费与离线丢稿。', status: 'supported' },
        { level: 'L2', title: '人性真相', summary: '人们想托管省心，却害怕失去对花钱和草稿的掌控。', status: 'supported' },
        { level: 'L3', title: '文化张力', summary: '平台默认自动化便利与用户知情自主权的对撞。', status: 'conditional' },
      ],
      tension: {
        title: '默认托管 vs 知情掌控',
        old_norm: '静默自动续费',
        old_norm_evidence: '两位贬损者均反馈无弹窗提醒即扣款。',
        new_desire: '提前透明告知与随时可控',
        new_desire_evidence: '收到短信提醒的推荐者评价流程最省心。',
        unresolved_cost: '用隐蔽续费换取短期留存正在侵蚀核心口碑。',
      },
    },
  };
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(ogilvySpec, null, 2));

  const renderRes = await runCli(['render', runDir]);
  assert.equal(renderRes.status, 0, `render with claim_nature failed: ${renderRes.stderr}\n${renderRes.stdout}`);

  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  // Both MD and HTML must clearly distinguish 语料实证 (default empirical) and 激发性假说 (generative_hypothesis)
  assert.ok(md.includes('语料实证'), 'report.md must render 语料实证 for empirical/default claims');
  assert.ok(md.includes('激发性假说'), 'report.md must render 激发性假说 for generative_hypothesis claims');
  assert.ok(html.includes('语料实证'), 'report.html must render 语料实证 tag for empirical/default claims');
  assert.ok(html.includes('激发性假说'), 'report.html must render 激发性假说 tag for generative_hypothesis claims');
  assert.match(html, /data-claim-nature="empirical"/, 'report.html must tag default/empirical claim with data-claim-nature="empirical"');
  assert.match(html, /data-claim-nature="generative_hypothesis"/, 'report.html must tag generative claim with data-claim-nature="generative_hypothesis"');
  assert.doesNotMatch(html, /border-left\s*:/i, 'nature tags must respect Swiss Paper-White zero border-left rule');
  assert.doesNotMatch(html, /border-radius\s*:\s*999px/i, 'nature tags must respect Swiss Paper-White 0px sharp geometry');

  // Must pass full quali check
  const chk = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(chk.status, 0, `check with claim_nature failed:\n${chk.stdout}\n${chk.stderr}`);

  // Invalid claim_nature must fail schema/validation on render & check
  const badClaims = structuredClone(mixedClaims);
  badClaims.claims[0].claim_nature = 'wild_guess';
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(badClaims, null, 2));
  const badRender = await runCli(['render', runDir]);
  assert.equal(badRender.status, 1, 'invalid claim_nature must be rejected by render');
  const badCheck = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(badCheck.status, 1, 'invalid claim_nature must be rejected by check');
});

// ---------------------------------------------------------------------------
// Slice 9 (v3.1 #03): Cultural Semiotics (levi-strauss + Greimas Square + Williams RDE)
// ---------------------------------------------------------------------------

test('upgraded levi-strauss compiles optional semiotic_square and rde_codes with MD+HTML parity, evidence validation, Swiss 0px geometry, and legacy compatibility', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-cultural-semiotics-'));
  t.after(() => rmDir(dir));

  const { runDir, claimLedger, reportSpec } = await createInductiveRun(dir);

  const semioticsClaims = structuredClone(claimLedger);
  semioticsClaims.claims[0].claim_nature = 'empirical';
  semioticsClaims.claims[1].claim_nature = 'generative_hypothesis';
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(semioticsClaims, null, 2));

  const upgradedSpec = {
    ...structuredClone(reportSpec),
    method: 'levi-strauss',
    meta: {
      ...reportSpec.meta,
      title: '订阅软件文化符号与趋势推演',
      method_name: '文化符号与趋势推演',
    },
    method_visual: {
      headline: '从黑箱默认续费向透明共治订阅的文化符号演进',
      opposition: {
        pole_a: '无缝自动托管',
        pole_a_evidence: '自动续费与后台同步降低日常操作摩擦。',
        pole_b: '显性自主掌控',
        pole_b_evidence: '用户要求扣费前清晰触达并掌控本地草稿安全。',
        mediator: '可预期的主动告知机制',
        mediator_status: '早期涌现中介项',
      },
      transformation: {
        formula: 'f_静默(便利) : f_中断(掌控) :: f_主动预告(掌控) : f_去黑箱(便利)',
        explanation: '提前透明提醒把「扣费提醒」从合规负担反转为信任符号资产。',
      },
      semiotic_square: {
        s1: '无缝自动托管',
        s2: '显性自主掌控',
        not_s1: '低摩擦半自动确认',
        not_s2: '有边界的轻托管',
        white_space_note: '「有边界的轻托管（~S2 → S1）」在不打断日常效率的前提下给出关键节点主权，是当前品类未被充分占据的信任空白位。',
      },
      rde_codes: {
        residual: {
          label: '买断制与明码凭证伦理',
          codes: ['先告知再扣费的契约感', '本地文件实体留存安全感'],
          note: '虽源自买断时代，但在高客单年付订阅中仍保持活跃情感共鸣（非失活陈迹）。',
          evidence_ids: ['ev-01a', 'ev-02'],
        },
        dominant: {
          label: '无摩擦默认自动续费',
          codes: ['静默扣款与低触达邮件通知', '云端同步优先于本地草稿提示'],
          note: '当前订阅软件默认商业与体验惯例。',
          evidence_ids: ['ev-04'],
        },
        emergent: {
          label: '可逆透明订阅与离线主权',
          codes: ['扣费前双通道强提醒', '离线冲突可视化保护'],
          note: '由少数提前短信触达正面反馈与弱网用户倒逼萌芽。',
          evidence_ids: ['ev-03', 'ev-05'],
        },
      },
      trend_hypotheses: [
        {
          title: '反静默订阅成为效率工具信任基线',
          shift: '提前透明告知从边缘口碑分化点演进为主流品类标配。',
          trigger: '老用户涨价抱怨叠加社媒公开曝光推动用户比对续费体验。',
          observable_signal: '头部效率工具陆续上线短信与站内弹窗双提醒。',
          invalidation: '若多数用户对无提醒自动扣款持续无感，则该趋势假设失效。',
          confidence: '中',
        },
        {
          title: '本地优先与云端同步并重的混合安全范式',
          shift: '用户不再接受纯云端黑箱覆盖，转向可回滚的本地草稿主权。',
          trigger: '移动弱网办公频次上升引发跨设备冲突吐槽。',
          observable_signal: '产品发布说明与评测开始重点对比离线冲突保护能力。',
          invalidation: '若全场景高速网络普及使离线编辑需求消失，则假设失效。',
          confidence: '低',
        },
      ],
    },
  };

  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(upgradedSpec, null, 2));
  const renderRes = await runCli(['render', runDir]);
  assert.equal(renderRes.status, 0, `upgraded levi-strauss render failed: ${renderRes.stderr}\n${renderRes.stdout}`);

  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  for (const token of [
    '文化符号与趋势推演',
    '无缝自动托管',
    '显性自主掌控',
    '低摩擦半自动确认',
    '有边界的轻托管',
    '有边界的轻托管（~S2 → S1）',
    '买断制与明码凭证伦理',
    '无摩擦默认自动续费',
    '可逆透明订阅与离线主权',
    '先告知再扣费的契约感',
    '扣费前双通道强提醒',
    '激发性假说',
    'E01',
    'E03',
    'E05',
  ]) {
    assert.ok(md.includes(token), `upgraded levi-strauss report.md missing: ${token}`);
    assert.ok(html.includes(token), `upgraded levi-strauss report.html missing: ${token}`);
  }

  assert.match(html, /data-diagram="levi-strauss-topology"/);
  assert.match(html, /data-has-semiotic-square="true"/);
  assert.match(html, /data-has-rde="true"/);
  assert.match(html, /对立/);
  assert.match(html, /矛盾/);
  assert.match(html, /蕴含/);
  assert.doesNotMatch(html, /\brx="(?:[89]|1[0-4])"/, 'semiotic square & RDE SVG must use 0px Swiss geometry');
  assert.doesNotMatch(html, /status-pill/, 'must use Swiss status-tag, never legacy status-pill');

  // Must pass full quali check cleanly (no unregistered numbers from SVG!)
  const chk = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(chk.status, 0, `upgraded levi-strauss check failed:\n${chk.stdout}\n${chk.stderr}`);

  // Unknown evidence_id inside rde_codes MUST be caught by render
  const badEvSpec = structuredClone(upgradedSpec);
  badEvSpec.method_visual.rde_codes.emergent.evidence_ids = ['ev-nonexistent'];
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(badEvSpec, null, 2));
  const badEvRes = await runCli(['render', runDir]);
  assert.equal(badEvRes.status, 1, 'unknown evidence_id in rde_codes must fail render');

  // Incomplete semiotic_square (missing not_s2) MUST fail schema validation
  const badSqSpec = structuredClone(upgradedSpec);
  delete badSqSpec.method_visual.semiotic_square.not_s2;
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(badSqSpec, null, 2));
  const badSqRes = await runCli(['render', runDir]);
  assert.equal(badSqRes.status, 1, 'incomplete semiotic_square must fail schema validation');

  // Legacy levi-strauss (WITHOUT semiotic_square and rde_codes) MUST still render & check cleanly
  const legacySpec = structuredClone(upgradedSpec);
  delete legacySpec.method_visual.semiotic_square;
  delete legacySpec.method_visual.rde_codes;
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(legacySpec, null, 2));
  const legacyRender = await runCli(['render', runDir]);
  assert.equal(legacyRender.status, 0, `legacy levi-strauss render failed: ${legacyRender.stderr}`);
  const legacyHtml = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
  assert.doesNotMatch(legacyHtml, /data-has-semiotic-square="true"/);
  assert.doesNotMatch(legacyHtml, /data-has-rde="true"/);
  const legacyChk = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(legacyChk.status, 0, `legacy levi-strauss check failed:\n${legacyChk.stdout}\n${legacyChk.stderr}`);
});

// ---------------------------------------------------------------------------
// Slice 10 (v3.1 #03): JTBD Four Forces + Empirical Unbinding (optional acv_chains[].value)
// ---------------------------------------------------------------------------

test('jobs-value-chain supports 2-step A→C chains (omitted/null value) and Four Forces balance diagram in MD, HTML, and quali check', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-jtbd-four-forces-'));
  t.after(() => rmDir(dir));

  const { runDir, reportSpec } = await createInductiveRun(dir);
  const jtbdSpec = {
    ...structuredClone(reportSpec),
    method: 'jobs-value-chain',
    meta: {
      ...reportSpec.meta,
      title: '订阅续费与移动办公切换四力诊断',
      method_name: '消费任务与价值链诊断',
    },
    method_visual: {
      headline: '切换受阻于迁移焦虑与既有同步习惯，部分语料仅支撑属性→后果双段链',
      context_trigger: '年付扣款临近且移动端弱网出差频发',
      context_evidence: '多位受访者在续费节点与离线编辑冲突时萌生替换念头。',
      core_job: '在不丢失草稿与不被静默扣费的前提下完成跨端日常写作',
      job_outcome: '扣费前知情可控、弱网离线编辑零丢稿',
      acv_chains: [
        {
          attribute: '年付前两天短信提醒',
          consequence: '清晰掌握扣费节点并主动做续订决策',
          value: '被尊重的长期省心与消费掌控感',
          chain_type: 'explicit',
          evidence_ids: ['ev-03'],
        },
        {
          attribute: '移动端本地草稿保护机制缺失',
          consequence: '外出弱网编辑后出现同步冲突与草稿丢失',
          chain_type: 'explicit',
          evidence_ids: ['ev-04', 'ev-05'],
        },
        {
          attribute: '续费通知仅发往易被折叠的邮件渠道',
          consequence: '老用户未察觉涨价与扣款窗口而产生背刺感',
          value: null,
          chain_type: 'aggregated_hypothesis',
          evidence_ids: ['ev-01a', 'ev-02'],
        },
      ],
      four_forces: {
        push: {
          summary: '静默扣款、客服等待与弱网丢稿持续累积退出推力。',
          strength: 'strong',
          evidence_ids: ['ev-01a', 'ev-04'],
        },
        pull: {
          summary: '竞品承诺透明续费提醒与本地优先离线保护形成吸引力。',
          strength: 'moderate',
          evidence_ids: ['ev-03'],
        },
        anxiety: {
          summary: '担心切换新工具后历史文档迁移错位或学习成本偏高。',
          strength: 'moderate',
          evidence_ids: ['ev-05'],
        },
        habit: {
          summary: '核心同步功能顺手且已沉淀日常工作流，形成强劲既有惯性。',
          strength: 'strong',
          evidence_ids: ['ev-01b'],
        },
        switching_verdict: '当前 Push 强但 Habit 仍稳固；仅当新方案同步消除迁移焦虑并兑现离线可靠性时，推动力才会越过切换临界线。',
      },
      barriers_and_alternatives: [
        { kind: 'barrier', label: '邮箱提醒沉底', detail: '续费通知被折叠进垃圾箱导致错过窗口。' },
      ],
    },
  };

  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(jtbdSpec, null, 2));
  const res = await runCli(['render', runDir]);
  assert.equal(res.status, 0, `JTBD four_forces + 2-step A→C render failed:\n${res.stderr}\n${res.stdout}`);

  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  for (const token of [
    '个人价值待验证',
    '现状推力',
    '新方案拉力',
    '新方案焦虑',
    '既有习惯惯性',
    '静默扣款、客服等待与弱网丢稿持续累积退出推力。',
    '核心同步功能顺手且已沉淀日常工作流，形成强劲既有惯性。',
    '切换临界线',
  ]) {
    assert.ok(md.includes(token), `JTBD report.md missing: ${token}`);
    assert.ok(html.includes(token), `JTBD report.html missing: ${token}`);
  }
  assert.doesNotMatch(md, /\bundefined\b|\bnull\b/, 'JTBD report.md must not leak undefined/null for omitted value');
  assert.doesNotMatch(html, /\bundefined\b|→\s*null/, 'JTBD report.html must not leak undefined/null for omitted value');
  assert.match(html, /data-subdiagram="jobs-four-forces"/, 'JTBD SVG must include Four Forces balance subdiagram');
  assert.doesNotMatch(html, /\brx="(?:[89]|1[0-4])"|status-pill/, 'JTBD SVG/HTML must obey Swiss 0px geometry and zero status-pill');

  const chk = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(chk.status, 0, `JTBD four_forces check failed:\n${chk.stdout}\n${chk.stderr}`);
});

// ---------------------------------------------------------------------------
// Slice 11 (v3.1 #03): Brand Relationship Fournier 15-Form Strip (NO radar/score)
// ---------------------------------------------------------------------------

test('brand-relationship renders Fournier relationship_types strip in MD, SVG/HTML, and passes quali check without radar or composite score', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-brq-fournier-'));
  t.after(() => rmDir(dir));

  const { runDir, reportSpec } = await createInductiveRun(dir);
  const brqSpec = {
    ...structuredClone(reportSpec),
    method: 'brand-relationship',
    meta: {
      ...reportSpec.meta,
      title: '订阅软件消费者—品牌关系形态与 BRQ 诊断',
      method_name: '品牌关系诊断',
    },
    method_visual: {
      headline: '核心用户以权宜婚姻维持使用，续费摩擦触发局部敌意裂变',
      diagnostic_level: 'full_relationship',
      events: [
        { stage: '日常依赖', event: '凭借核心同步能力建立高频使用习惯', actor_signal: '功能黏性', evidence_ids: ['ev-01b', 'ev-03'] },
        { stage: '信任冲击', event: '年付静默扣款与涨价通知缺位引发反弹', actor_signal: '契约失信', evidence_ids: ['ev-01a', 'ev-02'] },
        { stage: '边缘流失', event: '弱网丢稿叠加客服失联加速关系裂变', actor_signal: '修复失败', evidence_ids: ['ev-04', 'ev-05'] },
      ],
      relationship_types: [
        {
          form: 'Marriages of Convenience（权宜婚姻）',
          cluster: '场景/功能与默认型',
          trajectory: 'fragile',
          signal: '用户明确认可核心同步功能够用，但因续费与离线体验受损仅靠迁移成本维系留存。',
          evidence_ids: ['ev-01b', 'ev-05'],
        },
        {
          form: 'Best Friendships（挚友）',
          cluster: '正向深绑',
          trajectory: 'stable',
          signal: '提前收到短信提醒的年付推荐者将产品视作省心可靠的日常工具伙伴。',
          evidence_ids: ['ev-03'],
        },
        {
          form: 'Enmities（敌意/怨偶）',
          cluster: '负向/压迫型',
          trajectory: 'fracturing',
          signal: '遭遇无提醒扣款与客服失联的贬损者产生明显背刺感与主动劝退情绪。',
          evidence_ids: ['ev-01a', 'ev-02', 'ev-04'],
        },
      ],
      dimensions: [
        { name: '爱与激情', status: 'insufficient', summary: '仅见工具省心评价，缺少高情绪依恋原音。', evidence_ids: ['ev-03'] },
        { name: '相互依赖', status: 'supported', summary: '高频跨端写作与同步构成日常行为嵌入。', evidence_ids: ['ev-01b', 'ev-05'] },
        { name: '品牌伙伴质量', status: 'mixed', summary: '核心功能可靠但扣款通知与客服响应显著失职。', counter: '短信触达者认为流程透明顺畅。', evidence_ids: ['ev-01a', 'ev-03', 'ev-04'] },
      ],
      maintenance_and_fracture: {
        maintenance: '核心同步工具顺手且短信提醒触达清晰时可稳住伙伴信任。',
        fracture: '静默续费、涨价通知缺位与弱网丢稿叠加造成契约背叛感。',
      },
    },
  };

  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(brqSpec, null, 2));
  const res = await runCli(['render', runDir]);
  assert.equal(res.status, 0, `BRQ Fournier render failed:\n${res.stderr}\n${res.stdout}`);

  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  for (const token of [
    'Marriages of Convenience（权宜婚姻）',
    'Best Friendships（挚友）',
    'Enmities（敌意/怨偶）',
    '场景/功能与默认型',
    '正向深绑',
    '负向/压迫型',
    '脆弱波动',
    '裂变/疏离',
  ]) {
    assert.ok(md.includes(token), `BRQ report.md missing: ${token}`);
    assert.ok(html.includes(token), `BRQ report.html missing: ${token}`);
  }
  assert.match(html, /data-diagram="brand-relationship-forms"/, 'BRQ HTML must render Fournier relationship forms SVG strip');
  assert.doesNotMatch(html, /综合总分\s*[:：]?\s*\d|BRQ\s*总分/i, 'BRQ must NEVER emit composite numeric score');
  assert.doesNotMatch(html, /<polygon\b[^>]*radar/i, 'BRQ must NEVER render radar chart');
  assert.doesNotMatch(html, /\brx="(?:[89]|1[0-4])"|status-pill/, 'BRQ forms strip must obey Swiss 0px geometry and zero status-pill');

  const chk = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(chk.status, 0, `BRQ Fournier check failed:\n${chk.stdout}\n${chk.stderr}`);
});

// ---------------------------------------------------------------------------
// Slice 12 (v3.1 #03): NeedScope Empirical Unbinding (optional/null desired_position)
// ---------------------------------------------------------------------------

test('needscope allows omitted or null gap.desired_position without fabricating target dot or migration arrow', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-needscope-unbind-'));
  t.after(() => rmDir(dir));

  const { runDir, reportSpec } = await createInductiveRun(dir);

  for (const variant of ['omitted', 'null']) {
    const gapObj = variant === 'null'
      ? {
          current_position: '品牌意图位于 Blue 理性胜任区，消费者体验滑向 Brown 谨慎顾虑区',
          desired_position: null,
          explanation: '当前项目未提供外部 Brief 目标位，仅基于实证语料呈现官方意图、消费感知与竞品参照之间的偏移。',
        }
      : {
          current_position: '品牌意图位于 Blue 理性胜任区，消费者体验滑向 Brown 谨慎顾虑区',
          explanation: '当前项目未提供外部 Brief 目标位，仅基于实证语料呈现官方意图、消费感知与竞品参照之间的偏移。',
        };

    const nsSpec = {
      ...structuredClone(reportSpec),
      method: 'needscope',
      meta: {
        ...reportSpec.meta,
        title: '无 Brief 情境下的 NeedScope 社媒实证诊断',
        method_name: 'NeedScope 情感定位诊断',
      },
      method_visual: {
        headline: '官方理性掌控表达与用户续费谨慎顾虑之间存在明显象限错位',
        markers: [
          { label: '官方意图', role: 'brand_intent', angle_deg: 208, radius: 0.66, uncertainty_radius: 0.12, space: 'Blue', note: '强调专业同步与省心掌控' },
          { label: '消费者体验', role: 'consumer_experience', angle_deg: 262, radius: 0.58, uncertainty_radius: 0.16, space: 'Brown', note: '担心静默扣款与丢稿风险' },
          { label: '参照竞品', role: 'competitor', angle_deg: 325, radius: 0.62, uncertainty_radius: 0.14, space: 'Orange', note: '以透明提醒塑造亲和信任' },
        ],
        gap: gapObj,
      },
    };

    fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(nsSpec, null, 2));
    const res = await runCli(['render', runDir]);
    assert.equal(res.status, 0, `NeedScope (${variant}) render failed:\n${res.stderr}\n${res.stdout}`);

    const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
    const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

    assert.doesNotMatch(md, /\bundefined\b|\bnull\b/, `NeedScope (${variant}) md leaked undefined/null`);
    assert.doesNotMatch(html, /\bundefined\b|→\s*null/, `NeedScope (${variant}) html leaked undefined/null`);
    assert.doesNotMatch(html, /marker-end="url\(#ns-arr/, `NeedScope (${variant}) must NOT draw migration arrow when no desired marker`);
    assert.doesNotMatch(html, /◆ 目标迁移/, `NeedScope (${variant}) legend header must omit desired role when no desired marker`);
    assert.match(html, /data-has-desired="false"/, `NeedScope (${variant}) SVG must declare data-has-desired="false"`);
    assert.ok(md.includes('无外部 Brief 目标位') || md.includes('意图—感知差距'), `NeedScope (${variant}) md must explain empirical gap without target`);
    assert.ok(html.includes(gapObj.current_position), `NeedScope (${variant}) html missing current_position`);

    const chk = await runCli(['check', runDir, '--no-register-handoff']);
    assert.equal(chk.status, 0, `NeedScope (${variant}) check failed:\n${chk.stdout}\n${chk.stderr}`);
  }
});

// ---------------------------------------------------------------------------
// Slice 13 (v3.1 #03): Gioia 3-Tier Inductive Ladder (first_order_terms + aggregate_dimension)
// ---------------------------------------------------------------------------

test('inductive-thematic supports Gioia 3-tier ladder (first_order_terms + aggregate_dimension) in MD, HTML, and quali check', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-gioia-ladder-'));
  t.after(() => rmDir(dir));

  const { runDir, reportSpec } = await createInductiveRun(dir);
  const gioiaSpec = structuredClone(reportSpec);
  gioiaSpec.method_visual.themes[0].first_order_terms = [
    '自动续费前完全没有弹窗提醒',
    '续费提示藏在邮箱垃圾箱里很劝退',
    '年付前两天收到了短信提醒',
  ];
  gioiaSpec.method_visual.themes[0].aggregate_dimension = '契约透明度与主动掌控感';
  gioiaSpec.method_visual.themes[1].first_order_terms = [
    '移动端离线编辑经常同步冲突',
    '移动端离线编辑还是会丢草稿',
  ];
  gioiaSpec.method_visual.themes[1].aggregate_dimension = '多端可靠性底线';

  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(gioiaSpec, null, 2));
  const res = await runCli(['render', runDir]);
  assert.equal(res.status, 0, `Gioia inductive-thematic render failed:\n${res.stderr}\n${res.stdout}`);

  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  for (const token of [
    '自动续费前完全没有弹窗提醒',
    '续费提示藏在邮箱垃圾箱里很劝退',
    '契约透明度与主动掌控感',
    '移动端离线编辑经常同步冲突',
    '多端可靠性底线',
  ]) {
    assert.ok(md.includes(token), `Gioia report.md missing: ${token}`);
    assert.ok(html.includes(token), `Gioia report.html missing: ${token}`);
  }
  assert.match(html, /class="gioia-ladder"/, 'Gioia HTML must render .gioia-ladder structured 3-tier progression');
  assert.doesNotMatch(html, /border-left\s*:/i, 'Gioia HTML must have zero decorative border-left');
  assert.doesNotMatch(html, /border-radius\s*:\s*10px/i, 'Gioia HTML must use Swiss 0px sharp geometry');

  const chk = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(chk.status, 0, `Gioia check failed:\n${chk.stdout}\n${chk.stderr}`);
});

// ---------------------------------------------------------------------------
// Slice 14 (v3.1 #03): CEP 7W Auxiliary Lens Block (MD + borderless Swiss SVG + Sticky TOC + check validation)
// ---------------------------------------------------------------------------

test('top-level cep_map 7W auxiliary lens renders in MD and HTML (with borderless cep-7w-map SVG and Sticky Left TOC link), and validates evidence_ids in render and check', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-cep-7w-'));
  t.after(() => rmDir(dir));

  const { runDir, reportSpec } = await createInductiveRun(dir);
  const cepSpec = structuredClone(reportSpec);
  cepSpec.meta.auxiliary_lenses = ['CEP 7W 品类入口图谱'];
  cepSpec.cep_map = {
    headline: '跨端效率工具 7W 品类入口图谱（触发场景与品牌共现）',
    caveat: '定性候选触发场景，仅基于本批开放题提炼品类入口线索，绝非定量心智显著性（Mental Availability / Salience）得分。',
    entries: [
      {
        w_dimension: 'Why',
        trigger_moment: '避免跨设备写稿丢失并保持多端实时同步',
        co_occurring_brands: ['竞品云文档A'],
        opportunity_note: '同步稳定性仍是核心进入动机，但离线弱网保护存在明显空白。',
        evidence_ids: ['ev-01b', 'ev-05'],
      },
      {
        w_dimension: 'When',
        trigger_moment: '年付自动续费扣款前两天提醒窗口期',
        co_occurring_brands: ['竞品笔记B'],
        opportunity_note: '续费前触达透明度直接影响留存或转向竞品检索。',
        evidence_ids: ['ev-01a', 'ev-03'],
      },
      {
        w_dimension: 'Where',
        trigger_moment: '出差高铁或飞机等弱网移动场景',
        opportunity_note: '强离线可用与冲突恢复可建立鲜明场景心智联想。',
        evidence_ids: ['ev-04'],
      },
      {
        w_dimension: 'While',
        trigger_moment: '外出途中整理会议纪要并准备导出交付',
        evidence_ids: ['ev-04', 'ev-05'],
      },
      {
        w_dimension: 'With/For Whom',
        trigger_moment: '老用户续订评估或向团队成员推荐省心工具时',
        evidence_ids: ['ev-02', 'ev-03'],
      },
      {
        w_dimension: 'With What',
        trigger_moment: '搭配手机短信提醒与邮箱账单管理订阅支出',
        evidence_ids: ['ev-02', 'ev-03'],
      },
      {
        w_dimension: 'hoW feeling',
        trigger_moment: '被静默扣款后感到失控与背刺，急寻更透明替代品',
        co_occurring_brands: ['开源本地工具C'],
        opportunity_note: '情绪触发点往往加速竞品切换检索。',
        evidence_ids: ['ev-01a', 'ev-02'],
      },
    ],
  };

  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(cepSpec, null, 2));
  const res = await runCli(['render', runDir]);
  assert.equal(res.status, 0, `CEP 7W render failed:\n${res.stderr}\n${res.stdout}`);

  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');
  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  for (const token of [
    '跨端效率工具 7W 品类入口图谱（触发场景与品牌共现）',
    '避免跨设备写稿丢失并保持多端实时同步',
    '出差高铁或飞机等弱网移动场景',
    '被静默扣款后感到失控与背刺，急寻更透明替代品',
    '竞品云文档A',
    '开源本地工具C',
    'Mental Availability',
    'Why',
    'When',
    'Where',
    'While',
    'With/For Whom',
    'With What',
    'hoW feeling',
  ]) {
    assert.ok(md.includes(token), `CEP 7W report.md missing: ${token}`);
    assert.ok(html.includes(token), `CEP 7W report.html missing: ${token}`);
  }
  assert.match(html, /id="auxiliary-cep"/, 'CEP 7W HTML must render #auxiliary-cep section');
  assert.match(html, /href="#auxiliary-cep"/, 'Sticky Left TOC Rail must automatically link to #auxiliary-cep');
  assert.match(html, /<svg\b[^>]*class="[^"]*method-svg[^"]*"[^>]*data-diagram="cep-7w-map"/, 'CEP 7W HTML must render publication-grade borderless SVG diagram cep-7w-map');
  assert.doesNotMatch(html, /border-left\s*:/i, 'CEP 7W HTML must not contain decorative border-left');
  assert.doesNotMatch(html, /\brx="(?:[89]|1[0-4])"|status-pill/, 'CEP 7W SVG/HTML must obey Swiss 0px geometry and zero status-pill');

  const chk = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(chk.status, 0, `CEP 7W check failed:\n${chk.stdout}\n${chk.stderr}`);

  // Negative check: unknown evidence_id in cep_map must fail both render and check
  const badCep = structuredClone(cepSpec);
  badCep.cep_map.entries[0].evidence_ids = ['ev-nonexistent-999'];
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(badCep, null, 2));

  const badRender = await runCli(['render', runDir]);
  assert.equal(badRender.status, 1, 'render must reject unknown evidence_id in cep_map');
  assert.match(badRender.stderr, /cep_map|ev-nonexistent-999/);

  const badCheck = await runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(badCheck.status, 1, 'check must reject unknown evidence_id in cep_map');
  assert.ok(
    JSON.parse(badCheck.stdout).errors.some((e) => e.code === 'unknown_cep_evidence_id'),
    `expected unknown_cep_evidence_id error, got ${badCheck.stdout}`,
  );
});







#!/usr/bin/env node
/**
 * planners-quali-box 唯一统一回归入口（零外部 npm 依赖）。
 *
 * 一次串联全部黑盒回归套：
 *  1. SKILL.md 结构/行数（70–90 行）、Wave 1 术语/退役清扫防回归与 evals.json 完整性检查
 *  2. scripts/test_quali_cli.mjs（ingest 含 repaired_from + corpus 七子命令含 prepack/expand/多维聚合 + 大语料性能）
 *  3. scripts/test_quali_render_and_check.mjs（8+1 单源编译 + 硬门禁 + analysis-dataset.jsonl + verified_analysis 交接）
 *  4. scripts/test_quali_visuals_and_shell.mjs（瑞士纸白出版风外壳 + 左侧轻目录 + <details> 渐进折叠 + 9 套结构图 + visual-smoke Chromium）
 *  5. scripts/test_evidence_pipeline.mjs（端到端证据管线 + 离线契约）
 *  6. scripts/test_no_review_surface.mjs（无内嵌审阅缝/静态确认表单/web storage 守卫）
 *  7. scripts/lib/planners-modules.test.mjs（公共底座只读解析适配器）
 *  8. scripts/test_fact_check_esm_and_excel.mjs（ESM 直调 / CLI 回退等价 + 单表 Excel + 语料正则外提）
 *  9. scripts/test_quali_properties.mjs（零依赖种子性质测试：原音溯源/极性反转、单遍防注入、CSV 往返、双格式确定性防篡改、定量反向入箱切片）
 * 10. scripts/test_quali_from_quanti_ingest.mjs（Wave 2 #01：--from-quanti-analysis 反向入箱、--where 切片盲区、exploratory_columns 透传、往返钻取与防洗白守卫）
 * 11. scripts/test_upstream_quanti_metrics.mjs（Wave 2 #02 上游定量基准指标对称引证：quanti-metrics、SHA-256 防篡改、防洗白、隔离性质与 Chromium visual-smoke）
 *
 * 用法：
 *   node evals/run.mjs
 *   node evals/run.mjs --help
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(`用法：
  node evals/run.mjs
  node evals/run.mjs --help

运行 planners-quali-box 全部黑盒单元、契约、端到端、无内嵌审阅缝、适配器与 Chromium 视觉自检回归。`);
  process.exit(0);
}
if (args.length > 0) {
  console.error(`未知参数：${args.join(' ')}\n用法：node evals/run.mjs [--help]`);
  process.exit(2);
}

const EVALS_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(EVALS_DIR, '..');

function runCheckStaticDocs() {
  const skillMdPath = path.join(ROOT, 'SKILL.md');
  const skillText = fs.readFileSync(skillMdPath, 'utf8');
  const lineCount = skillText.trimEnd().split('\n').length;
  assert.ok(
    lineCount >= 70 && lineCount <= 90,
    `SKILL.md must be 70–90 lines (got ${lineCount} lines)`,
  );
  assert.match(skillText, /## 目标与判据（OKR）/, 'SKILL.md must contain OKR section');
  assert.match(skillText, /## 工具（Tools）/, 'SKILL.md must contain Tools section');
  assert.match(skillText, /## 执行路线（Playbook）/, 'SKILL.md must contain Playbook section');
  assert.match(skillText, /Mid-stream resumption|中途重入/, 'SKILL.md must document Mid-stream resumption');
  assert.match(skillText, /GLOSSARY\.md/, 'SKILL.md must link to GLOSSARY.md');
  assert.match(skillText, /planners-annotate/, 'SKILL.md must document optional post-delivery planners-annotate write-back to report-spec.json');
  assert.match(skillText, /分析底表（Analysis Dataset）/, 'SKILL.md must align with GLOSSARY term 分析底表（Analysis Dataset）');
  assert.match(skillText, /修复溯源（Repaired Lineage）/, 'SKILL.md must align with GLOSSARY term 修复溯源（Repaired Lineage）');
  assert.match(skillText, /聚类审计编码（Cluster-Audited Coding）/, 'SKILL.md must align with GLOSSARY term 聚类审计编码（Cluster-Audited Coding）');
  assert.match(skillText, /渐进折叠（Progressive Disclosure）/, 'SKILL.md must align with GLOSSARY term 渐进折叠（Progressive Disclosure）');
  assert.match(skillText, /prepack\\?\|expand/, 'SKILL.md Tools corpus row must include prepack and expand');
  assert.match(skillText, /repaired_from/, 'SKILL.md must include Context Pointer for repaired_from');
  assert.match(skillText, /--from-quanti-analysis/, 'SKILL.md must expose --from-quanti-analysis reverse handoff');
  assert.match(skillText, /--where/, 'SKILL.md must expose declarative --where slicing');
  assert.match(skillText, /upstream_metric_refs/, 'SKILL.md must expose upstream_metric_refs citation pointer');
  assert.match(skillText, /实证诊断型透镜（Diagnostic Lenses）/, 'SKILL.md must document Diagnostic Lenses tier');
  assert.match(skillText, /策略激发型透镜（Generative Lenses）/, 'SKILL.md must document Generative Lenses tier');
  assert.match(skillText, /claim_nature/, 'SKILL.md must document claim_nature tag distinction');
  assert.match(skillText, /cep_map/, 'SKILL.md must document cep_map CEP 7W auxiliary lens');
  assert.doesNotMatch(skillText, /confirmation_status/, 'SKILL.md must not revive confirmation_status state machine');
  assert.doesNotMatch(skillText, /report-data\.json|validate_evidence\.mjs|assets\/methods\//, 'SKILL.md must not reference retired legacy scaffolding');
  assert.doesNotMatch(skillText, /编码语料（coded-corpus）|coded-corpus\.jsonl/, 'SKILL.md must use 分析底表（Analysis Dataset） rather than retired primary coded-corpus wording');

  // Wave 2 reverse handoff & metric citation contracts in reference docs
  const routingMd = fs.readFileSync(path.join(ROOT, 'references', '06-script-routing.md'), 'utf8');
  for (const [rx, label] of [
    [/--from-quanti-analysis/, '--from-quanti-analysis flag'],
    [/--quanti-run/, '--quanti-run alias'],
    [/--where/, '--where slicing contract'],
    [/exploratory_columns/, 'exploratory_columns inspection'],
    [/exploratory_upstream_segment/, 'exploratory_upstream_segment blind spot'],
    [/read_scope/, 'slice read_scope'],
    [/gap_scope/, 'slice gap_scope'],
    [/raw_meta/, 'raw_meta preservation'],
    [/upstream_metric_refs/, 'upstream_metric_refs citation'],
    [/unregistered_report_number/, 'strict prose whitelist isolation'],
    [/data-fold="upstream-metrics"/, 'HTML upstream-metrics fold appendix'],
  ]) {
    assert.match(routingMd, rx, `references/06-script-routing.md must document ${label}`);
  }

  const stagesMd = fs.readFileSync(path.join(ROOT, 'references', 'stages.md'), 'utf8');
  for (const [rx, label] of [
    [/--from-quanti-analysis/, '--from-quanti-analysis reverse intake'],
    [/--where/, '--where slicing and partial coverage'],
    [/exploratory_upstream_segment/, 'exploratory_upstream_segment propagation'],
    [/upstream_metric_refs/, 'upstream_metric_refs symmetric citation'],
    [/unregistered_report_number/, 'strict prose whitelist isolation'],
  ]) {
    assert.match(stagesMd, rx, `references/stages.md must document ${label}`);
  }

  // Wave 1 Deprecation Sweep anti-regression across active docs (excluding GLOSSARY _Avoid_ notes, CHANGELOG, and docs/)
  const activeDocs = [
    'SKILL.md',
    'README.md',
    'assets/report-style-guide.md',
    'evals/rubric.md',
    'evals/runbook.md',
    ...fs.readdirSync(path.join(ROOT, 'references'))
      .filter((name) => name.endsWith('.md'))
      .map((name) => path.join('references', name)),
  ];
  const retiredDocPatterns = [
    { rx: /编码语料/, label: 'retired term 编码语料' },
    { rx: /#111111|#B8321A|#E8E8E2/i, label: 'retired legacy color token (#111111 / #B8321A / #E8E8E2)' },
    { rx: /纯黑顶部锚定块|左侧纯黑目录导航|深色抽屉|黑底首屏|哑光赭石/, label: 'retired dark hero/drawer or legacy TBWA palette wording' },
    { rx: /账本|样本账目|官方性账目|来源索引|护栏|闸门|围栏|防线|审阅页|审计副本|Storyline 工作台|核查工作台/, label: 'GLOSSARY _Avoid_ term' },
  ];
  for (const rel of activeDocs) {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const { rx, label } of retiredDocPatterns) {
      assert.doesNotMatch(text, rx, `${rel} must not contain ${label}`);
    }
  }

  const evalsJson = JSON.parse(fs.readFileSync(path.join(EVALS_DIR, 'evals.json'), 'utf8'));
  assert.ok(Array.isArray(evalsJson.cases) && evalsJson.cases.length >= 10, 'evals.json must cover routing + all 8+1 methods (>=10 cases)');
  for (const c of evalsJson.cases) {
    const promptAbs = path.join(EVALS_DIR, c.prompt);
    assert.equal(fs.existsSync(promptAbs), true, `missing eval prompt for ${c.id}: ${c.prompt}`);
    for (const relFile of c.files ?? []) {
      const fileAbs = path.join(EVALS_DIR, relFile);
      assert.equal(fs.existsSync(fileAbs), true, `missing eval dataset for ${c.id}: ${relFile}`);
    }
  }
  assert.ok(!(evalsJson.judge?.required_artifacts ?? []).includes('report-data.json'), 'evals.json must not require retired report-data.json');
  assert.ok(!(evalsJson.judge?.required_artifacts ?? []).includes('run-notes.md'), 'evals.json must not require retired run-notes.md');
  console.log(`PASS static docs & evals integrity (SKILL.md=${lineCount} lines, ${evalsJson.cases.length} eval cases verified)`);
}

const SUITES = [
  { name: 'quali-cli', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_quali_cli.mjs')] },
  { name: 'quali-render-and-check', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_quali_render_and_check.mjs')] },
  { name: 'quali-visuals-and-shell', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_quali_visuals_and_shell.mjs')] },
  { name: 'quali-hardening', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_quali_hardening.mjs')] },
  { name: 'evidence-pipeline', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_evidence_pipeline.mjs')] },
  { name: 'no-review-surface', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_no_review_surface.mjs')] },
  { name: 'planners-modules', cmd: [process.execPath, '--test', path.join(ROOT, 'scripts', 'lib', 'planners-modules.test.mjs')] },
  { name: 'fact-check-esm-and-excel', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_fact_check_esm_and_excel.mjs')] },
  { name: 'quali-from-quanti-ingest', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_quali_from_quanti_ingest.mjs')] },
  { name: 'quali-properties', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_quali_properties.mjs')] },
  { name: 'upstream-quanti-metrics', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_upstream_quanti_metrics.mjs')] },
];

runCheckStaticDocs();

let failed = 0;
for (const suite of SUITES) {
  console.log(`\n=== [${suite.name}] ===`);
  const res = spawnSync(suite.cmd[0], suite.cmd.slice(1), {
    cwd: ROOT,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    console.error(`FAIL [${suite.name}] exited with code ${res.status}`);
    failed += 1;
  }
}

if (failed > 0) {
  console.error(`\nFAIL planners-quali-box unified evals: ${failed} suite(s) failed`);
  process.exit(1);
}

console.log(`\nPASS planners-quali-box unified evals (${SUITES.length + 1}/${SUITES.length + 1} checks green)`);

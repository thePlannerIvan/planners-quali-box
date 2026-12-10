#!/usr/bin/env node
/**
 * planners-quali-box 唯一统一回归入口（零外部 npm 依赖）。
 *
 * 一次串联全部黑盒回归套：
 *  1. SKILL.md 结构/行数（70–90 行）与 evals.json 数据集/Prompt 完整性检查
 *  2. scripts/test_quali_cli.mjs（ingest + corpus 五子命令 + 大语料性能）
 *  3. scripts/test_quali_render_and_check.mjs（8+1 单源编译 + 硬门禁 + verified_analysis 交接）
 *  4. scripts/test_quali_visuals_and_shell.mjs（Swiss Editorial 外壳 + 9 套结构图 + visual-smoke Chromium）
 *  5. scripts/test_evidence_pipeline.mjs（端到端证据管线 + 离线契约）
 *  6. scripts/test_no_review_surface.mjs（无内嵌审阅缝/静态确认表单/web storage 守卫）
 *  7. scripts/lib/planners-modules.test.mjs（公共底座只读解析适配器）
 *  8. scripts/test_fact_check_esm_and_excel.mjs（ESM 直调 / CLI 回退等价 + 单表 Excel + 语料正则外提）
 *  9. scripts/test_quali_properties.mjs（零依赖种子性质测试：原音溯源/极性反转、单遍防注入、CSV 往返、双格式确定性防篡改）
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
  assert.match(skillText, /open-artifact/, 'SKILL.md must document optional post-delivery open-artifact write-back to report-spec.json');
  assert.doesNotMatch(skillText, /confirmation_status/, 'SKILL.md must not revive confirmation_status state machine');
  assert.doesNotMatch(skillText, /report-data\.json|validate_evidence\.mjs|assets\/methods\//, 'SKILL.md must not reference retired legacy scaffolding');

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
  { name: 'quali-properties', cmd: [process.execPath, path.join(ROOT, 'scripts', 'test_quali_properties.mjs')] },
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

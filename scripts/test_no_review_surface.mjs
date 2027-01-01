#!/usr/bin/env node
/**
 * 防回退守卫：本 Skill 的方案确认（Plan Sign-off）协商留在纯对话中，严禁内嵌审阅桥、静态确认表单或自起服务器。
 *
 * 精准收窄范围（v3）：
 *  - 硬红阻断：内嵌审阅桥注入点（`{{REVIEW_BRIDGE}}` / `ReviewBridge` / `review-bridge`）、
 *    内嵌审阅面契约（`review-surface` / `writeSurface`）、自起审阅服务器（`review-host.mjs` /
 *    `serve-review.mjs` / `createServer` / `.listen`）及静态确认表单/收件反馈文件；
 *  - 明确放行：成品静态 `report.html` 的 `<meta name="artifact-version">` 版本锚点，以及文档中
 *    关于交付后可选用外部 `planners-annotate` 空间批注并回写 `report-spec.json` 重编译的规程说明；
 *  - 沙箱清洁：报告外壳与脚本已彻底移除 `localStorage` / `sessionStorage`，确保零沙箱软提示。
 *
 * 跑法：node scripts/test_no_review_surface.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__']);
const TEXT_EXT = new Set(['.mjs', '.js', '.cjs', '.json', '.md', '.html', '.css', '.py', '.txt', '.jsonl']);
const SELF = path.relative(root, fileURLToPath(import.meta.url));

// 硬红：内嵌审阅桥、静态确认表单、收件文件或自起服务器一出现即红
const MARKERS = [
  { pattern: /\{\{REVIEW_BRIDGE\}\}/, why: '内嵌审阅桥注入点（本 Skill 不内嵌审阅桥）' },
  { pattern: /\bReviewBridge\b/, why: '内嵌公共桥全局对象' },
  { pattern: /\breview-bridge\b/, why: '内嵌公共桥脚本引用' },
  { pattern: /\breview[-_]surface\b/, why: '内嵌 review-surface 契约文件或字段' },
  { pattern: /\bwriteSurface\b/, why: '内嵌审阅面生命周期 API' },
  { pattern: /(review-host|serve-review|review-inbox)\.mjs/, why: '内嵌或自起审阅宿主服务器' },
  { pattern: /\bcreateServer\b|\.listen\s*\(/, why: '脚本/页面禁止自起本地 HTTP 服务器' },
  { pattern: /\bconfirmation-record\b|cp[0][-_]form|反馈文件|反馈词表/, why: '静态方案确认表单或收件反馈文件' },
];

// 沙箱清洁提醒：静态 HTML 不应调用 web storage（否则在不透明帧下抛异常）
const ADVISORY = [
  { pattern: /\b(localStorage|sessionStorage)\b/, why: '不透明沙箱帧内访问 web storage 会抛异常' },
];

// 极窄豁免：仅放行文档/总入口中登记本回归测试脚本名自身的那一行
const ALLOW = {
  'SKILL.md': [/scripts\/test_no_review_surface\.mjs/],
  'evals/run.mjs': [/test_no_review_surface\.mjs/],
  'scripts/test_quali_visuals_and_shell.mjs': [/test_no_review_surface\.mjs/],
};
const allowed = (rel, line) => (ALLOW[rel] || []).some((pattern) => pattern.test(line));

const reds = [];
const advisories = [];

function scanFile(file) {
  const rel = path.relative(root, file);
  if (rel === SELF) return;
  const base = path.basename(file);
  if (/^review-surface.*\.json$/.test(base) || /^review[-_]?(feedback|bridge)/i.test(base)) {
    reds.push({ rel, why: '内嵌审阅缝标志物文件', text: base });
    return;
  }
  if (!TEXT_EXT.has(path.extname(file).toLowerCase())) return;
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
  text.split('\n').forEach((line, index) => {
    const hit = (list) => list.find(({ pattern }) => pattern.test(line));
    const red = hit(MARKERS);
    if (red && !allowed(rel, line)) {
      reds.push({ rel, line: index + 1, why: red.why, text: line.trim().slice(0, 160) });
      return;
    }
    const soft = hit(ADVISORY);
    if (soft && !allowed(rel, line)) {
      advisories.push({ rel, line: index + 1, why: soft.why });
    }
  });
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.isFile()) scanFile(full);
  }
}

walk(root);

if (advisories.length) {
  console.log(`NOTE 沙箱软提示 ${advisories.length} 处：`);
  for (const a of advisories) console.log(`  ${a.rel}:${a.line}  [${a.why}]`);
}
if (reds.length) {
  console.error('FAIL 扫描到内嵌审阅缝/静态确认表单/自起服务器标志物：');
  for (const red of reds) {
    console.error(`  ${red.rel}${red.line ? `:${red.line}` : ''}  [${red.why}]`);
    if (red.text) console.error(`      ${red.text}`);
  }
  process.exit(1);
}
console.log(`PASS no embedded review surface (scanned whole Skill tree; zero bridge/static-signoff-form/self-hosted-server; advisory ${advisories.length})`);

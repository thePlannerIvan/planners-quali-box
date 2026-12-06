#!/usr/bin/env node
/**
 * quali 的报告渲染入口（保留原 CLI：report-data.json report.html）。
 *
 * 使用本 Skill 自带的 `scripts/lib/report-assembly.mjs` 在进程内完成
 * 骨架拼接、占位符替换、标准署名水印注入与离线写盘前闸门（外链 / 未解析占位符均拒写盘）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleReport } from './lib/report-assembly.mjs';

const [dataPath, outputPathArg] = process.argv.slice(2);
if (!dataPath || !outputPathArg) {
  console.error('Usage: node render_report.mjs report-data.json report.html');
  process.exit(2);
}
const skillDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const method = data.method;
if (!/^[a-z0-9-]+$/.test(method ?? '')) throw new Error('report-data.json requires a safe method slug');

const framePath = path.join(skillDir, 'assets', 'report-shell.html');
const methodPath = path.join(skillDir, 'assets', 'methods', `${method}.html`);
if (!fs.existsSync(framePath)) {
  console.error(`找不到骨架：${framePath}`);
  process.exit(2);
}
if (!fs.existsSync(methodPath)) {
  console.error(`找不到方法模板：${methodPath}`);
  process.exit(2);
}

const assembled = assembleReport({
  frameHtml: fs.readFileSync(framePath, 'utf8'),
  contentHtml: fs.readFileSync(methodPath, 'utf8'),
  placeholders: data.placeholders ?? {},
  outPath: outputPathArg,
});

if (!assembled.valid) {
  const payload = assembled.error === 'external_dependency'
    ? { valid: false, error: assembled.error, externals: assembled.externals, written: false }
    : { valid: false, error: assembled.error, unresolved: assembled.unresolved, written: false };
  console.log(JSON.stringify(payload, null, 2));
  if (assembled.error === 'external_dependency') {
    console.error(`外部依赖：${assembled.externals.map((e) => e.message).join(' / ')} —— report.html 未写盘`);
  } else {
    console.error(`未解析的占位符：${assembled.unresolved.join(' ')} —— report.html 未写盘`);
  }
  process.exit(1);
}

console.log(JSON.stringify({
  valid: true,
  out: assembled.out,
  bytes: assembled.bytes,
  watermark: assembled.watermark,
}, null, 2));
console.log(`Rendered ${outputPathArg} with method ${method}`);

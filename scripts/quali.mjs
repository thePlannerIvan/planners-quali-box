#!/usr/bin/env node
/**
 * planners-quali-box 唯一深模块主 CLI（零外部 npm 依赖）。
 *
 * 子命令群：
 *   ingest    将 CSV/TSV/JSON/JSONL/Excel 规范化为稳定 record_id 语料并经 planners-fact-check 批量写入盖章来源台账
 *   corpus    零重型 ML 依赖的原生语料分析原语（profile / sample / search / group / prepack / expand / aggregate）
 *   render    从单一结构化 report-spec.json 同步编译同源 report.md 与离线单文件 report.html
 *   check     唯一确定性定性完成门禁（来源/原音/独立性/反证/指标复算/双格式闭环 + verified_analysis 自动登记）
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CliExit, cliFail } from './lib/cli-args.mjs';
import { runCheckCommand } from './lib/check-core.mjs';
import { runCorpusCommand } from './lib/corpus-core.mjs';
import { runIngestCommand } from './lib/ingest-core.mjs';
import { runRenderCommand } from './lib/render-core.mjs';
import { runVisualSmokeCommand } from './lib/visual-smoke-core.mjs';

export const ROOT_HELP = `用法：
  node quali.mjs <命令> [子命令] [参数]
  node quali.mjs <命令> --help
  node quali.mjs --help

命令：
  ingest        将 CSV/TSV/JSON/JSONL/Excel 语料规范化为稳定 record_id 语料并批量写入盖章 source-index.json（支持可选 repaired_from 脏数据修复溯源、上游 analysis-dataset.jsonl 主键继承与 --from-quanti-analysis 定量反向入箱切片）
  corpus        零重型 ML 依赖的原生语料工具箱（profile / sample / search / group / prepack / expand / aggregate；优先支持不可变 analysis-dataset.jsonl 并向后兼容 coded-corpus.jsonl）
  render        从单一结构化 report-spec.json 同步编译同源 report.md 与离线单文件 report.html（自动校验并透传 analysis-dataset.jsonl / coded-corpus.jsonl 快照）
  check         唯一确定性完成门禁（含来源等级、repaired_from 修复溯源、analysis-dataset.jsonl 原始列不可变校验、逐字回溯、独立性、反证、指标复算、成稿闭环与 verified_analysis 登记）
  visual-smoke  单次无头 Chromium 会话检查桌面 1440×900 首屏、方法主图、移动 390px、打印布局与零控制台错误
`;

export async function runQualiCli(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
    return { code: 0, stdout: ROOT_HELP.trimEnd() };
  }
  if (cmd === 'ingest') return runIngestCommand(rest);
  if (cmd === 'corpus') return runCorpusCommand(rest);
  if (cmd === 'render') return runRenderCommand(rest);
  if (cmd === 'check') return runCheckCommand(rest);
  if (cmd === 'visual-smoke') return runVisualSmokeCommand(rest);
  cliFail(`未知命令：${cmd}\n\n${ROOT_HELP.trimEnd()}`);
}

export async function main(argv = process.argv.slice(2)) {
  try {
    const res = await runQualiCli(argv);
    if (res?.stdout !== undefined && res?.stdout !== null) console.log(res.stdout);
    if (res?.stderr !== undefined && res?.stderr !== null) console.error(res.stderr);
    process.exit(res?.code ?? 0);
  } catch (err) {
    if (err instanceof CliExit) {
      if (err.stdout !== null) console.log(err.stdout);
      if (err.stderr !== null) console.error(err.stderr);
      process.exit(err.code);
    }
    console.error(err?.message || String(err));
    process.exit(1);
  }
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  await main();
}

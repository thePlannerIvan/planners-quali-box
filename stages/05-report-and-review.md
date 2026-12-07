# Stage 5：单源编译、硬门禁与视觉验收

## 任务

只从通过审计的 `evidence-index.json`、`claim-ledger.json` 与 `metrics-ledger.json` 组装纯结构化 `report-spec.json`，经唯一编译器一次产出内容 100% 一致的 `report.md` 与离线单文件 `report.html`，通过确定性硬门禁与单次无头 Chromium 视觉验收后交付。

## 动作

1. **填写纯结构化 `report-spec.json`**：遵循 `contracts/report-spec.schema.json`，先写摘要式答案（1 句短回答、3–5 条单句结论、1–3 条单句建议、整体置信度、一行决策边界与一句话 CP0 确认范围），再补数据来源、对应主方法的 `method_visual` 结构字段、`claim_refs`、`metric_refs` 与附录字段。全字段保持纯文本结构（零原始 HTML 片段），正文仅引用干净短代号（`[E01]`、`[E02]`）。
2. **单源同步编译双格式报告**：运行 `node scripts/quali.mjs render <run-dir>`，一次生成内容完全同源的 `report.md` 与离线单文件 `report.html`（内置 Editorial Monograph 骨架、对应主方法的出版级 SVG 结构图、`<meta name="artifact-version">` 与标准署名水印，所有机器定位符自动收进默认折叠附录）。
3. **执行唯一完成门禁与交接登记**：运行 `node scripts/quali.mjs check <run-dir>`，一次性验证来源台账与禁 `summary` 支撑、逐字回溯、独立说话者、反证记录、比率/标量指标复算、双向整词数字扫描及双格式闭环；通过后自动写出 `verified-analysis.json` 并登记至 `source-index.json` 的 `verified_analysis` 交接层。失败时修正源账本或 `report-spec.json` 并重跑 `render` → `check`。
4. **单次浏览器视觉自检**：运行 `node scripts/quali.mjs visual-smoke <run-dir>/report.html <run-dir>/visual-smoke`，在单次无头 Chromium 会话中产出 1440×900 首屏、方法主图、390×844 移动端、打印 PDF 与 `report-review.json`。对截图做一次目标目检；发现具体排版或图注异常时修正源数据或渲染器再针对性复核。
5. **直接打开交付与批注返修规程**：检查全部通过后，立即用当前环境本地浏览器直接打开 `report.html` 供用户查看。若用户交付后按需通过 `planners-review-core` 的 `open-artifact` 提交空间批注修改，**必须回写 `report-spec.json`（或对应上游账本）再重跑 `render` → `check` → `visual-smoke`**，保持 Markdown 与 HTML 永久同源。

## 完成标准

- 事实、解释、假设和建议在文字与视觉上可区分；方法主图与所选主路线严格对应且无标签重叠或裁切。
- 1440×900 首屏不滚动即可看到一句核心答案和至少三条短结论；390px 移动端与打印版清洁无溢出。
- `quali.mjs check` 退出码为 `0`（含双格式一致性、全部已过审主张落地与 `verified_analysis` 登记）。
- `quali.mjs visual-smoke` 退出码为 `0` 且 `report-review.json` 状态为 `PASS`。
- `report.html` 已在本地浏览器直接打开供用户查看。

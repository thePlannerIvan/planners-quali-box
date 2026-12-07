# 脚本与统一 CLI 路由

脚本只负责确定性的入库规范化、语料体检、抽样检索、归组聚合、单源编译与硬门禁校验，不替代语义判断与方法路由。全部参数权威以对应子命令 `--help` 输出为准。

## 唯一主 CLI：`scripts/quali.mjs`

零外部 npm 依赖、零重型 ML 依赖（纯 Node ESM）；仅在读取多工作表 `.xlsx`/`.xls` 时调用可选轻量 `scripts/lib/read_excel.py`（依赖 `openpyxl` / `xlrd`，缺失时给出单行安装提示）。

| 命令 | 调用时机（Seam）与职责 | 产出与消费方式 |
|---|---|---|
| `node scripts/quali.mjs ingest <corpus-config.json> <out-dir>` | CP0 确认后一次性规范化 CSV / TSV / JSON / JSONL / Excel（严格保持逻辑记录 ≠ 物理行） | 写出带稳定 `record_id` 与文件级 `source_id` 的 `normalized-corpus.jsonl`，并经 `planners-fact-check` 批量写入盖章 `source-index.json`（自动跳过 `unread`/`excluded` 读盘并分离 `read_scope` 与 `gap_scope`） |
| `node scripts/quali.mjs corpus profile <corpus.jsonl>` | 入库后体检语料规模、空值、字长分位、时间跨度、分组/角色分布、说话者集中度及精确/近似重复与模板刷屏 | stdout JSON 或 `--out profile.json`（保留每组 `sample_record_ids`） |
| `node scripts/quali.mjs corpus sample <corpus.jsonl> --strategy <mode> --n <k>` | Stage 2 校准与 Stage 3 深读抽样（`stratified` / `extremes` / `tail` / `boundary` / `random`，带 `--seed` 可复现） | stdout JSON 或 `--out sample.jsonl`（完整保留原记录与 `record_id`） |
| `node scripts/quali.mjs corpus search <corpus.jsonl>` | 按 `--query`、`--regex`、`--contrastive`（中英文转折/张力）、`--negation`、`--exclude` 及元数据过滤回查原文 | stdout JSON 或 `--out results.json`，直接返回 `record_id`、`source_id`、`actor_identity`、`context`、`text` 与命中片段 |
| `node scripts/quali.mjs corpus group <corpus.jsonl> --by <actor\|thread>` | 品牌关系时间线（`--by actor`）与品牌社群回复链及成员互评深度（`--by thread`） | stdout JSON 或 `--out groups.json`，全程保留有序 `record_id` |
| `node scripts/quali.mjs corpus aggregate <coded-corpus.jsonl> --corpus <corpus.jsonl>` | 汇总模型编码结果，强校验全部 `record_id` 存在且唯一，确定性计算单/多标签频次、交叉表与互斥分区合计 | stdout JSON 并可选写入/增量更新合规 `metrics-ledger.json` |
| `node scripts/quali.mjs render <run-dir>` | Stage 5 从单一结构化 `report-spec.json` + 三本规范账本同步编译双格式报告（禁止 JSON 嵌入原始 HTML） | 一次产出内容 100% 同源的 `report.md` 与离线单文件 `report.html`（含标准署名水印与 `<meta name="artifact-version">`） |
| `node scripts/quali.mjs check <run-dir>` | 唯一确定性完成门禁：校验来源台账与禁 `summary` 支撑正式主张、逐字回溯与脱敏声明、独立说话者/语境、显式反证、禁 `unassigned` 角色、比率/标量指标复算与双向整词数字扫描、双格式成稿闭环 | stdout JSON 回执与 stderr 诊断；通过后自动写出 `verified-analysis.json` 并经 `planners-fact-check` 登记 `verified_analysis` 交接层 |
| `node scripts/quali.mjs visual-smoke <report.html> [out-dir]` | 单次无头 Chromium 会话执行桌面 1440×900 首屏、方法主图、移动 390px、打印 PDF 与零控制台错误自检 | 产出 `report-review.json` 与高清截图供一次目标目检 |

## 规范化契约（`contracts/`）

- `contracts/evidence-index.schema.json`：使用唯一 `evidence_id`（允许同一 `record_id` 衍生多条不同节选或 `evidence_role`）、`record_id`、`source_id`、`dataset_id`、`locator`、`actor_identity`、`identity_status`、`evidence_role`（严禁 `"unassigned"`）、干净短代号 `handle`、`text`、`context` 与可选 `redaction_note`。
- `contracts/claim-ledger.schema.json`：记录 `claim_id`、`claim`、`support_ids[]`、`counter_ids[]`、空反证时必填的 `counter_search_note`、单源语料降信开关 `single_source_downgrade`、`confidence`、`confidence_reason`、`boundary` 与 `status`。
- `contracts/metrics-ledger.schema.json`：同时支持 `kind: "ratio"`（比率/构成与互斥 `partition_id`）及 `kind: "scalar"`（非比率标量统计，含 `value`、`unit`、`denominator_note`）。
- `contracts/report-spec.schema.json`：覆盖全部 8+1 套主方法（含 `inductive-thematic` 与单/多品牌 `gwtb`）的纯结构化报告规格，严禁嵌入任何原始 HTML 标签。

## 配置与落盘约定

- `corpus-config.json` 仅描述本次输入映射：`dataset_id`（文件级 `source_id`，仅含 `[A-Za-z0-9._-]`）、`path`、`format`、`provenance`（`primary|secondary|press|summary`，非 `unread`/`excluded` 必填）、字段映射（`text_fields`、`locator_fields`、`actor_field`、`evidence_role` / `evidence_role_field`、`parent_field`、`thread_field`、`timestamp_field`、`engagement_field`、`group_field`、`context_fields`）及覆盖范围（`read_scope`、`gap_scope`、`coverage_reason`、`impact_if_incomplete`）。
- 嵌套 JSON 指定 `record_path` 时默认要求提供 `locator_fields`；确实缺少自然逻辑 ID 时才显式声明 `allow_positional_locator: true`。
- `partial` / `sampled` 数据集必须分别提供 `read_scope` 与 `gap_scope`（连同 `reason` 与 `impact`）；`unread` / `excluded` 数据集必须提供 `reason` 与 `impact`，入库时跳过磁盘读取与语料输出。
- 所有运行产物写入当次任务输出目录（如 `outputs/<project>/<method>/`），保持 Skill 目录洁净。

# CLI 配置约定与语料子命令指南

脚本承担确定性的入库规范化、语料体检、抽样检索、归组聚合、`单源编译（Single-source render）`与`门禁（Gate）`校验；语义判断与方法路由留给模型。各命令完整参数以 `node scripts/quali.mjs <subcommand> --help` 为准，完整 JSON 结构以 `contracts/*.schema.json` 为准。

## 运行环境与可选 Excel 辅助

- 主 CLI `scripts/quali.mjs` 采用纯 Node ESM，零外部 npm 或重型 ML 依赖，原生支持 CSV / TSV / JSON / JSONL 入库与全部语料分析原语。
- 仅直接读取多工作表 `.xlsx` / `.xls` 时自动调用轻量 `scripts/lib/read_excel.py`（依赖 `openpyxl` / `xlrd`，缺失时输出单行安装提示）。

## `corpus` 五子命令用法约定

| 子命令 | 典型场景 | 关键产出约定 |
|---|---|---|
| `corpus profile <corpus.jsonl>` | 入库后体检语料规模、空值、字长分位、时间跨度、分组/角色分布、说话者集中度及重复/刷屏模板 | 输出 JSON（支持 `--out profile.json`），每组保留 `sample_record_ids` |
| `corpus sample <corpus.jsonl> --strategy <mode> --n <k>` | 校准与深读抽样（`stratified` / `extremes` / `tail` / `boundary` / `random`，配合 `--seed` 可复现） | 完整保留原始记录与 `record_id` |
| `corpus search <corpus.jsonl>` | 按 `--query`、`--regex`、`--contrastive`（中英文转折/张力）、`--negation`、`--exclude` 及元数据过滤回查原文 | 直接返回 `record_id`、`source_id`、`actor_identity`、`context`、`text` 与命中片段 |
| `corpus group <corpus.jsonl> --by <actor\|thread>` | 品牌关系时间线（`--by actor`）与品牌社群回复链及成员互评深度（`--by thread`） | 全程保留有序 `record_id` |
| `corpus aggregate <coded-corpus.jsonl> --corpus <corpus.jsonl>` | 汇总模型编码结果，校验全部 `record_id` 存在且唯一，确定性计算单/多标签频次、交叉表与互斥分区合计 | 输出 JSON 并可直接写出或增量更新合规 `metrics-ledger.json` |

## 契约关键约束（非显而易见的约定）

- **`evidence-index.json`**（`contracts/evidence-index.schema.json`）：允许同一 `record_id` 在不同节选片段或不同 `evidence_role` 下衍生多条独立 `evidence_id`；每条必须显式分配合法的 `evidence_role`，隐私脱敏时填写 `redaction_note` 并保留足够连续原文供逐字回溯。
- **`claim-ledger.json`**（`contracts/claim-ledger.schema.json`）：每条正式主张配显式 `counter_ids`；经定向检索确无反例时必填 `counter_search_note` 说明检索词与范围。单来源语料显式设 `single_source_downgrade: true`。
- **`metrics-ledger.json`**（`contracts/metrics-ledger.schema.json`）：同时支持 `kind: "ratio"`（带互斥 `partition_id`）与 `kind: "scalar"`（非比率标量统计，含 `value`、`unit`、`denominator_note`）。
- **`report-spec.json`**（`contracts/report-spec.schema.json`）：覆盖全部 8+1 套主方法（含 `inductive-thematic` 与单/多品牌 `gwtb`），全字段保持纯结构化文本，由 `quali.mjs render` 统一转译 HTML。
- **`quali.mjs check` 交接**：校验退出码 `0` 时自动写出 `verified-analysis.json` 并经 `planners-fact-check` 登记回 `source-index.json` 的`可继承的分析结果（verified_analysis）`。

## `corpus-config.json` 与落盘约定

- `dataset_id` 作为文件级 `source_id`，字符集限定为 `[A-Za-z0-9._-]`；非 `unread`/`excluded` 数据集必填 `provenance`（`primary` / `secondary` / `press` / `summary`）。
- 嵌套 JSON 指定 `record_path` 时优先提供自然逻辑 ID 的 `locator_fields`；确实无自然逻辑 ID 时显式声明 `allow_positional_locator: true`。
- `partial` / `sampled` 数据集分别写明 `read_scope` 与 `gap_scope`（连同 `coverage_reason` 与 `impact_if_incomplete`）；`unread` / `excluded` 数据集提供原因与影响，入库时自动跳过磁盘读取。
- 全部运行产物写入当次任务输出目录（如 `outputs/<project>/<method>/`），保持 Skill 目录洁净。

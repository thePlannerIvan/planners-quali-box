# CLI 配置约定与语料子命令指南

脚本承担确定性的入库规范化、语料体检、抽样检索、归组聚合、`单源编译（Single-source render）`与`门禁（Gate）`校验；语义判断与方法路由留给模型。命令中 `<Q>` 为本 Skill 根目录；完整参数与输出结构以 `node "<Q>/scripts/quali.mjs" <subcommand> --help` 及 `contracts/*.schema.json` 为准，本文只记录非显而易见的使用约定。

## 运行环境与可选 Excel 辅助

- 主 CLI `node "<Q>/scripts/quali.mjs"` 采用纯 Node ESM，零外部 npm 或重型 ML 依赖，原生支持 CSV / TSV / JSON / JSONL 入库与全部语料分析原语。
- 仅直接读取多工作表 `.xlsx` / `.xls` 时自动调用轻量 `scripts/lib/read_excel.py`（依赖 `openpyxl` / `xlrd`，缺失时输出单行安装提示）。

## `corpus` 子命令路由时机

| 子命令 | 何时调用 |
|---|---|
| `corpus profile` | 入库后体检语料规模、空值、字长分位、分组/角色分布、说话者集中度及刷屏模板 |
| `corpus sample` | 校准与深读抽样（分层、极值、长尾、边界或可复现随机样本），保留完整 `record_id` |
| `corpus search` | 按关键词、正则、中英文转折/否定信号及元数据回查原文与上下文 |
| `corpus group` | 品牌关系按说话者建时间线，或品牌社群按帖子建回复链与成员互评深度 |
| `corpus aggregate` | 校验 `coded-corpus.jsonl` 的 `record_id` 完整性，确定性汇总单/多标签频次、交叉表并写入 `metrics-ledger.json` |

## 契约与落盘的易错约定

- **`evidence-index.json`**：允许同一 `record_id` 在不同节选片段或不同 `evidence_role` 下衍生多条独立 `evidence_id`；隐私脱敏时必填 `redaction_note` 并保留足够连续原文供逐字回溯。
- **`claim-ledger.json`**：经定向检索确无反例时必填 `counter_search_note` 说明检索词与范围；天然单源语料显式设 `single_source_downgrade: true`。
- **`metrics-ledger.json`**：互斥占比（`kind: "ratio"`）声明 `partition_id` 供聚合校验合计等于分母；多标签计数省略 `partition_id`；非比率统计用 `kind: "scalar"`。
- **`corpus-config.json`**：`dataset_id` 作为文件级 `source_id`，字符集限定为 `[A-Za-z0-9._-]`；非 `unread`/`excluded` 数据集必填 `provenance`（`source` 原始输入资料 / `unverified_summary` 无原件摘要；`verified_derived` 仅由 `quali check` 门禁通过后配对 `verified_analysis` 签发）。嵌套 JSON 指定 `record_path` 时优先提供自然逻辑 ID 的 `locator_fields`，确无自然 ID 时显式声明 `allow_positional_locator: true`。
- **缺口登记与目录洁净**：`partial` / `sampled` 数据集分离 `read_scope` 与 `gap_scope`（连同原因与影响）；`unread` / `excluded` 数据集记录原因与影响并在入库时自动跳过读盘。全部运行产物写入当次任务输出目录（如 `outputs/<project>/<method>/`），保持 Skill 目录洁净。

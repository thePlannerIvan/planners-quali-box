# CLI 配置约定、修复溯源与分析底表指南

脚本承担确定性的入库规范化、语料体检、抽样检索、归组、`聚类审计编码（Cluster-Audited Coding）`预打包与展开回写、多维聚合、`单源编译（Single-source render）`与`门禁（Gate）`校验；语义判断、聚类纯度审验与方法路由留给模型。命令中 `<Q>` 为本 Skill 根目录；完整参数与输出结构以 `node "<Q>/scripts/quali.mjs" <subcommand> --help` 及 `contracts/*.schema.json` 为准，本文只记录非显而易见的配置与契约约定。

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
| `corpus prepack` | 中大规模语料（`>300` 条）0 Token 确定性预打包：精确去重（保留无损 `unit_id -> record_id[]` 映射）、纯符号/空文本噪音标记、可选实体词典预标与纯原生 2–3gram TF-IDF 粗聚类，导出 `unit-map.json`、`unique-units.jsonl`、`clusters.json` 与 `cluster-audit.md` 审验脚手架 |
| `corpus expand` | 将簇级（`cluster_id`）、单元级（`unit_id`）或记录级（`record_id`）编码结果 100% 无损展开还原回全部原始 `record_id`，写出不可变`分析底表（Analysis Dataset）`（`analysis-dataset.jsonl`）；按 `record_id > unit_id > cluster_id` 优先级合并，保留原始列与上游派生列并阻断静默覆盖 |
| `corpus aggregate` | 优先消费不可变 `analysis-dataset.jsonl`（向后兼容存量 `coded-corpus.jsonl`），强校验 `record_id` 与不可变原始列，确定性汇总主主题及多维单值/数组型语义列（`--dims`、`--cross`）、互斥分区，写入 `metrics-ledger.json`（可选 `--out-dataset` 落盘新快照） |

## 脏数据 `repaired_from` `修复溯源（Repaired Lineage）`配置

当原始导出存在多帖拼接重复表头、字段错列、跨行换行破损或整块重复导致原生解析器无法直读时，先编写可复现清洗脚本产出修复工作文件与 `repair-log.md`（须记录增删行号、去重块映射与逐行还原规则），再在 `corpus-config.json` 对应数据集条目声明可选的 `repaired_from`：

```json
{
  "dataset_id": "social_comments_clean",
  "path": "repaired-comments.jsonl",
  "format": "jsonl",
  "provenance": "source",
  "coverage": "full",
  "repaired_from": {
    "path": "../raw/untouched-export.tsv",
    "script": "repair_raw_tsv.py",
    "log": "repair-log.md",
    "summary": "剥离重复表头与整块粘贴重复行，拼接跨行评论并保留原行号映射"
  }
}
```

- **血统不变量**：沿用 `source-index/4.0.0` 三值 `来源等级（Provenance）`（`source` / `verified_derived` / `unverified_summary`），不新增第四级枚举；未改动脏原件始终登记在 `origin` 侧并保留 `provenance: "source"` 与原件 SHA-256，绝不将未改动原件标为 `excluded` 或 `unread`。
- **审计挂链**：`dataset.path` 指向实际解析入库的修复工作文件；`audit_layer.artifacts[]` 自动登记工作文件、修复脚本与非空 `repair-log.md` 的相对路径与 SHA-256，修复血统元数据写入 `meta.repaired_from`。
- **门禁校验**：`quali.mjs check`（及 `--strict-files`）核验原件存在性、原件/脚本/`repair-log.md`/工作文件 SHA-256 一致性，并硬拦截误标原件为 `excluded` 或缺日志的声明。

## 上游定量反向入箱（`--from-quanti-analysis` / `--quanti-run`）与声明式 `--where` 切片

当定性分析承接上游 `planners-quanti-box` 已通过 `check --stage final` 的运行目录（开展 `Quanti → Quali` 解释性深挖，或 `Quali → Quanti → Quali` 往返钻取）时，直接通过反向入箱模式消费上游`分析底表（Analysis Dataset）`：

```bash
node "<Q>/scripts/quali.mjs" ingest \
  --from-quanti-analysis <quanti-run-dir> <out-dir> \
  --text-field <col> \
  [--group-field <col>] [--actor-field <col>] \
  [--role <evidence_role>] [--identity-status <verified|inferred|unknown>] \
  [--where <col=val1,val2>] [--where <col2=val3>]
```

- **上游绑定与防洗白校验**：`--from-quanti-analysis`（别名 `--quanti-run`）定位 `<quanti-run-dir>/verified-analysis.json` 与 `<quanti-run-dir>/source-index.json`，解析 `role: "analysis_dataset"` 产物（优先富化快照 `enriched-dataset.jsonl`，回退单表规范化基表），通过 `realpathSync` 与磁盘 SHA-256 防篡改验真，再经 `planners-fact-check ledger import-analysis` 递归继承全部上游 `blind_spots[]` 与最差兜底`来源等级（Provenance）`上限（严禁将含 `unverified_summary` 的定量分析洗白为 `verified_derived`；缺 `verified-analysis.json` 或哈希漂移时立即报错阻断）。
- **`record_id` 与 `raw_meta` 完整保留**：`--text-field` 未指定时默认回退 `text` 列（不存在或命中记录全为空文本时报错阻断）；原样保留全部命中记录的上游 `record_id`（绝不重铸），并将所有定量原列、定量衍生列及前轮定性列完整保留在 `normalized-corpus.jsonl` 的 `raw_meta` 中（传 `--group-field` 时同步映射至 `group` 字段，供 `corpus profile` / `sample` / `search` / `aggregate --cross` 直接按定量分群切片）；往返重入时自动继承既有 `actor_identity`、`identity_status`、`evidence_role`、`thread_id`、`timestamp`、`engagement` 与 `context`。
- **声明式 `--where` 切片与自动盲区登记**：`--where <col=val1,val2>` 可重复传入，多参数之间取 **AND**、单参数逗号分隔值之间取 **OR**；过滤列不存在或命中 `0` 条记录时直接报错阻断。只要切片排除了任意记录（`matchedCount < totalCount`），自动将导入来源的 `coverage.status` 锁为 `partial`，精确写入总分母 `read_scope`（`<whereExpr> (<matched>/<total> records)`）与排除口径 `gap_scope`（`<excluded>/<total> records excluded by quantitative slice filter (<whereExpr>)`），并向 `source-index.json` 的 `blind_spots[]` 写入对应切片盲区；`--from-quanti-analysis` 模式下禁止传入 `--read-scope` / `--gap-scope` 手动覆盖精确切片范围。
- **`exploratory_columns` 全量透传**：入箱自动检查上游 `analysis_dataset` 声明的 `exploratory_columns`；凡主动用于 `--where` / `--group-field` / `--text-field` / `--actor-field`，或随 `raw_meta` 透传进入本轮语料的任意上游探索性衍生列（区分主动使用与 `inherited_column` 透传），均自动向 `source-index.json` 的 `blind_spots[]` 追加结构化 `exploratory_upstream_segment` 盲区，并在 `ingest` JSON 回执中输出 `exploratory_upstream_segment: true`、`exploratory_segment_hits`、`exploratory_active_columns` 与 `exploratory_inherited_columns`。

## 上游定量基准指标对称引证（`upstream_metric_refs`）

当 `Quanti → Quali` 或往返钻取报告需在定性正文中锚定上游定量识别的分群基准数字（如互动率中位数、分群占比、样本量或对比序列）时，在 `report-spec.json` 顶层声明可选字段 `upstream_metric_refs`（与定量箱引用定性 `evidence_refs` 严格对称，`contracts/report-spec.schema.json` 保持 `additionalProperties: false`）：

```json
"upstream_metric_refs": [
  {
    "source_id": "quanti-xhs-notes-study",
    "result_id": "top_5pct_median_eng_rate",
    "label": "Top 5% 高藏爆文互动率中位数"
  }
]
```

- **哈希/血统校验与严格正文白名单隔离（`quali.mjs check`）**：逐条核验 `source_id` 为 `source-index.json` 中已导入的定量 `verified_analysis` 条目（`audit_layer.mode === "verified_analysis"`），定位其绑定的 `role: "analysis_results"`（`analysis-results.json`），校验路径安全、盘面 SHA-256 与上游 `source-index.json` 血统上限（严禁 `unverified_summary` 支撑正式主张），确认 `result_id` 存在（支持 `scalar` 与 `series`）。**仅将显式绑定的 `upstream_metric_refs` 数值标记注入定性正文数字白名单**；同一上游 `analysis-results.json` 中未显式绑定的其余数字若直接写入正文，仍会被 `unregistered_report_number` 硬拦截。
- **双格式同源附录渲染（`quali.mjs render`）**：当 `upstream_metric_refs` 非空时，单源编译在附录自动生成「上游定量基准指标溯源」表（含指标说明、来源 `source_id`、结果 `result_id`、核验值、口径/置信区间/方法与来源等级）：离线 HTML 折叠于 `<details class="fold fold--panel" data-fold="upstream-metrics">`，同源 `report.md` 保持 100% 全展开，并纳入 `artifact-version` 哈希与 MD/HTML 逐字节同源校验。

## 不可变`分析底表（Analysis Dataset）`快照与主键约定

- **每轮不可变快照**：定性编码标准落盘文件为 `analysis-dataset.jsonl`；`corpus aggregate`、`render` 与 `check` 均按 `analysis-dataset.jsonl` 优先解析，并对历史项目的 `coded-corpus.jsonl` 保持透明只读向后兼容。
- **统一主键与只增不毁**：与 `planners-quanti-box` 共享唯一`记录标识（record_id）`主键；导入上游已带 `record_id` 的 `analysis-dataset.jsonl`（或配置 `preserve_record_id: true`）时原样继承既有主键，不重新生成。原始列（`record_id`、`source_id`、`dataset_id`、`locator`、`text`、`context`、`actor_identity`、`identity_status`、`evidence_role` 及原始元数据）与上游派生列永不篡改；若重校准列与上游非原始派生列重名且值不同，须使用独立新列名或传 `corpus expand --conflict-prefix <prefix>` 保留原列。
- **多维结构化语义列**：校准阶段除主主题（`code` / `codes`）外，按研究问题同步定义并追加已校准语义列（如 `sentiment`、`brand_stance`、`brand_stance_explicit`、`intent`、`entities`、`models`、`competitors`、`friction_tags`），实现一次编码、定性聚合与定量建模双箱复用。

## 契约与落盘的易错约定

- **`evidence-index.json`**：允许同一 `record_id` 在不同节选片段或不同 `evidence_role` 下衍生多条独立 `evidence_id`；隐私脱敏时必填 `redaction_note` 并保留足够连续原文供逐字回溯。
- **`claim-ledger.json`**：经定向检索确无反例时必填 `counter_search_note` 说明检索词与范围；天然单源语料显式设 `single_source_downgrade: true`；支持可选认识论性质标签 `claim_nature`（`"empirical"` 语料实证，省略时默认；`"generative_hypothesis"` 激发性假说，供策略激发型透镜标记张力/空白/趋势推演假说）。
- **`report-spec.json` 叠加 `cep_map`**：任意主方法报告均可在顶层声明可选 `cep_map`（Romaniuk 7W `品类入口图谱（CEP 7W Map）`，含 `headline`、可选 `caveat` 与 `entries[]`），由 `render` 同步编译无框 SVG 图谱、左侧目录锚点与 Markdown 表格，并由 `check` 强校验全部 `evidence_ids` 溯源闭环。
- **`metrics-ledger.json`**：互斥占比（`kind: "ratio"`）声明 `partition_id` 供聚合校验合计等于分母；多标签计数省略 `partition_id`；非比率统计用 `kind: "scalar"`。台账可完整保留全部已复算聚合与交叉表备份指标；`quali.mjs check` 仅对 `report-spec.json` 的 `metric_refs` 与结构图绑定指标执行正向存在校验，同时对正文全部数字维持 100% 反向未登记数字全扫。
- **`corpus-config.json`**：`dataset_id` 作为文件级 `source_id`，字符集限定为 `[A-Za-z0-9._-]`；非 `unread`/`excluded` 数据集必填 `provenance`（`source` / `unverified_summary`；`verified_derived` 仅由 `quali check` 门禁通过后配对 `verified_analysis` 签发）。嵌套 JSON 指定 `record_path` 时优先提供自然逻辑 ID 的 `locator_fields`，确无自然 ID 时显式声明 `allow_positional_locator: true`。
- **缺口登记与目录洁净**：`partial` / `sampled` 数据集分离 `read_scope` 与 `gap_scope`（连同原因与影响）；`unread` / `excluded` 数据集记录原因与影响并在入库时自动跳过读盘。全部运行产物写入当次任务输出目录（如 `outputs/<project>/<method>/`），保持 Skill 目录洁净。

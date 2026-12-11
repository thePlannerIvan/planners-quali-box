# 01: `ingest --from-quanti-analysis` 反向入箱与声明式 `--where` 切片盲区自动登记

**What to build:** 为定性 `ingest` 深模块新增 `--from-quanti-analysis <quanti-run-dir>`（别名 `--quanti-run`）反向入箱能力，原生读取上游定量 `verified-analysis.json`、`source-index.json` 与 `analysis_dataset` 快照，校验哈希与血统上限，原样保留上游 `记录标识（record_id）` 与全部定量衍生列；同时支持 `--text-field`、可选分组/角色映射与可重复的声明式 `--where col=val1,val2` 切片过滤，只要排除任意记录即自动将覆盖态锁为 `partial` 并写入精确总分母 `read_scope`、`gap_scope` 及 `blind_spots[]`，且自动透传上游 `exploratory_columns` 探索性风险。

**Blocked by:** planners-quanti-box Wave 2 #02: `verified-analysis.json` 双向交接登记与定量文档对齐

**Status:** done

- [x] `quali.mjs ingest --from-quanti-analysis <quanti-run-dir> <out-dir>` 自动解析上游 `verified-analysis.json` 中的 `analysis_dataset` 快照并核验磁盘 SHA-256，经 `planners-fact-check` `import-analysis` 继承最差兜底血统等级与全部上游 `blind_spots[]`
- [x] 原样保留每条匹配记录的上游 `record_id`（不重铸新 ID），并将全部上游数值、分群与既有定性列透传进 `raw_meta`（支持 `--text-field`、`--group-field`、`--actor-field`、`--role`、`--identity-status`），供 `corpus profile/sample/search/group/prepack` 原生按定量分群切片使用
- [x] 支持可重复声明式过滤 `--where col=val1,val2`（多参数间 AND、单参数逗号间 OR）；排除任意行时自动设 `coverage: "partial"` 并写入精确 `matched/total` 的 `read_scope`、`gap_scope` 与切片盲区；过滤列或分组列命中上游 `exploratory_columns` 时自动写入 `exploratory_upstream_segment` 盲区
- [x] 缺失 `verified-analysis.json`、底表 SHA-256 漂移、无文本列或全空文本、`--where` 引用不存在列、过滤命中 0 行，或试图将 `unverified_summary` 上游洗白为 `verified_derived` 时均快速阻断报错
- [x] 补齐 CLI 黑盒正反例测试与种子性质测试（断言 `matched + excluded === total`、`partial` 触发精确性与 `record_id` 子集保真）并通过 `evals/run.mjs`

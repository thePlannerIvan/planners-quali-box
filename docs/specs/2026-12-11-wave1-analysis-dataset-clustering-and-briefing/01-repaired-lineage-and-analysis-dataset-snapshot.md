# 01: 脏数据 `repaired_from` 修复溯源与 `分析底表` 快照契约

**What to build:** 让定性分析箱在入库脏导出数据时，能够通过可选的 `repaired_from` 声明把未改动原始文件锁定在 `来源台账（Source Index）` 的 `origin` 中保持 `source` 等级与原件 SHA-256（绝不标为 `excluded`），并在 `audit_layer` 记录可复现修复脚本哈希与强制的 `repair-log.md`；同时确立每轮不可变宽表快照 `analysis-dataset.jsonl`（统一 `record_id` 主键与多维已校准结构化语义列），且无缝兼容存量 `coded-corpus.jsonl` 只读消费。

**Blocked by:** None (can start immediately)

**Status:** done

- [x] `ingest` 配置支持可选的 `repaired_from: { path, script, log, summary }`，将未改动原件登记为 `origin`（`provenance: "source"` + SHA-256），并在 `audit_layer` 写入修复脚本哈希、日志哈希与转换摘要，不新增第四级 `来源等级（Provenance）`
- [x] `check` 强制校验 `repaired_from` 完整性：缺失原件、缺失修复脚本或 `repair-log.md`、哈希漂移，或把脏原件错误标为 `excluded`/`unread` 时均阻断并给出明确诊断
- [x] `corpus aggregate`、`render` 与 `check` 优先支持不可变 `analysis-dataset.jsonl` 快照（完整透传 `record_id`、不可变原始列及多维单值/数组型语义属性列），同时对存量 `coded-corpus.jsonl` 保持透明向后兼容
- [x] CLI `--help` 完整反映 `repaired_from` 与 `analysis-dataset.jsonl` 契约，并在现有 CLI / 门禁黑盒测试套件中补齐正反例回归测试且全绿通过

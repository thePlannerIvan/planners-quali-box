# 02: `quanti-metrics.mjs` 显式上游定量基准指标对称引证（`upstream_metric_refs`）

**What to build:** 建立与定量箱引用定性 `evidence_refs` 完全对称的上游定量基准指标引证机制：新增零依赖 `quanti-metrics.mjs` 并扩展定性 `report-spec.schema.json` 支持可选 `upstream_metric_refs: [{ source_id, result_id, label? }]`；`check` 逐条校验上游定量 `verified_analysis` 的 `analysis-results.json` SHA-256、非 `unverified_summary` 血统与 `result_id` 存在性，仅将显式绑定指标的值注入正文数字白名单（同文件未引用数字继续严格拦截）；`render` 在 HTML `<details>` 附录与全展开 Markdown 自动渲染「上游定量基准指标溯源」表并保持双格式字节级同源一致。

**Blocked by:** planners-quanti-box Wave 2 #02: `verified-analysis.json` 双向交接登记与定量文档对齐

**Status:** done

- [x] 新增零依赖 `quanti-metrics.mjs` 从 `source-index.json` 读取已导入定量 `verified_analysis` 条目，校验绑定 `analysis-results.json` 磁盘 SHA-256 与上游 `source-index/3.0.0` 血统防洗白边界
- [x] `report-spec.schema.json` 扩展可选顶层数组 `upstream_metric_refs`（`source_id`、`result_id`、可选 `label`），保持 `additionalProperties: false`
- [x] `quali.mjs check` 强制核验每条 `upstream_metric_refs`：阻断未知 `source_id`、不存在的 `result_id`、上游 `analysis-results.json` 哈希漂移，以及用 `unverified_summary` 上游定量指标支撑已核实正式主张；仅把显式验证通过的指标数值加入正文 `registeredPool` 白名单（同上游未引用的其他数值仍触发 `unregistered_report_number`）
- [x] `quali.mjs render` 在存在 `upstream_metric_refs` 时于附录自动渲染「上游定量基准指标溯源」表（HTML 折叠于 `<details>`、Markdown 100% 展开），且双格式字节级 SHA-256 校验与 `visual-smoke` 全部通过
- [x] 补齐门禁黑盒正反例与隔离性质测试并全绿通过 `evals/run.mjs`

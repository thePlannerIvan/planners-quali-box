# 03: 指标门禁精度校准与四位分子日期正则修复

**What to build:** 校准定性终检门禁的数值校验逻辑：允许 `metrics-ledger.json` 完整保存 `corpus aggregate` 复算出的全量辅助聚合指标，`missing_metric_token` 正向检查仅针对 `report-spec.json` 中 `metric_refs` 与方法结构图显式引用的核心指标，同时维持 100% 严格的反向未登记正文数字扫描；并修复日期剥离正则误吞四位分子分数（如 `1019/1501`）的缺陷。

**Blocked by:** None (can start immediately)

**Status:** done

- [x] `metrics-ledger.json` 包含未写入正文的辅助聚合备份指标时，`check` 不再误报 `missing_metric_token`
- [x] 被 `report-spec.json` 的 `metric_refs`、方法结构图或摘要指标槽显式绑定的指标在成稿缺失或数值漂移时，`check` 依然严格阻断；正文出现任何未登记于台账的裸数字时，反向扫描依然 100% 阻断
- [x] 修正日期剥离正则，确保合法日历日期仍被正确剥离，而四位分子比例（如 `1019/1501`、`1354/1501`）不再被误吞成 `YYYY/MM` 触发误报的 `unregistered_report_number`
- [x] 在现有门禁与性质测试套件中补齐正反例回归测试并全绿通过

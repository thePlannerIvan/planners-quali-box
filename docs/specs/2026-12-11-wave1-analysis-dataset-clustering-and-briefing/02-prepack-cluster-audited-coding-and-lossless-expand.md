# 02: 零重型依赖 `corpus prepack / expand` 聚类审计编码管线

**What to build:** 在定性语料深模块中新增零外部 ML 依赖的 `prepack` 与 `expand` 子命令，打通中大规模文本语料的四段式 `聚类审计编码（Cluster-Audited Coding）`：先确定性折叠精确重复文本、标记纯符号噪音、支持可选词典预标，再以纯原生 2–3gram TF-IDF 执行粗聚类并输出代表样本、边界样本与 `cluster-audit.md` 审验脚手架；编码完成后经 `expand` 将标签无损展开写回至 `analysis-dataset.jsonl` 中的 **100% 原始 `record_id`**，绝不删行或改动原始列。

**Blocked by:** 01: 脏数据 `repaired_from` 修复溯源与 `分析底表` 快照契约

**Status:** done

- [x] `corpus prepack` 实现精确去重并持久化无损 `unit_id -> record_id[]` 映射、显式标记纯符号/空文本噪音（绝不删除记录）、支持可选词典/正则实体预标
- [x] `corpus prepack` 在纯 Node ESM 下实现零外部依赖 2–3gram TF-IDF 粗聚类，输出聚类规模、特征词、中心代表样本、低相似度边界样本，并生成可供旗舰模型填报纯度与分流决策的 `cluster-audit.md` 脚手架
- [x] `corpus expand` 将单位级或簇级编码结果无损展开写回不可变 `analysis-dataset.jsonl` 快照，保留全部上游原始列与既有多维属性；缺失任意原始 `record_id`、出现主键重复或篡改原始列时直接报错阻断
- [x] 新增 CLI 黑盒测试与种子性质测试，验证展开前后总行数、原始 `record_id` 集合与原始字段 100% 一致，且无重复文本行被误删扭曲下游分母

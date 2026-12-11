# 辅助镜头与跨箱交接指引

辅助镜头只回答一个局部问题，不拥有整份报告。一次最多使用两个；须在`方案确认（Plan Sign-off）`中说明为何需要、将改变哪部分分析及其边界。镜头不产生综合评分。

## 隐喻与符号表达

**使用信号**：材料包含持续出现的比喻、视觉、包装、仪式性物件、空间/身体/旅程等表达，且这些表达影响对品牌、品类或生活处境的理解。

**操作**：区分字面对象、能指、所指、语境中的联想和可能被自然化的文化假设；保留竞争解读，比较同一符号在不同群体/时间的变化。视觉不可用时不描述画面细节。

**边界与命名**：仅在执行完整 ZMET 访谈协议（选图、讲述、遗漏图像、分类、构念引出、隐喻扩展、感官图像与综合图景）时使用 ZMET 命名；其余文本隐喻分析统一命名为「隐喻与符号表达分析」。

## 区别性资产与品类入口候选

**使用信号**：材料含包装、色彩、图形、人物、声音、口号、语言习惯，或清楚的购买/使用触发情境。

**操作**：提取品牌 cue 与 Category Entry Point 候选，记录品牌共现、误认、竞品共享、使用场景和反例；区分消费者自发回忆与材料暴露后的复述。

**边界与命名**：定性语料产出「区别性资产候选」与「品类入口候选」；Fame、Uniqueness、资产象限与 Mental Availability / Salience 须交由具备类别购买者抽样与无提示回忆测量的定量研究评估。

## 品牌人格候选词

**使用信号**：用户明确需要描述“品牌像什么样的人”，且材料包含人格化判断。

**操作**：先从语料归纳特质，再把 Jennifer Aaker 的 Sincerity、Excitement、Competence、Sophistication、Ruggedness 作为比较镜头；报告本地语言中无法稳定对应或超出五维的特质。

**边界与命名**：Jennifer Aaker 五维仅作定性比较镜头，将语料中的人格化表达与五维逐项对照并单列本地超出维度，保持无总分定性描述；同时保持与 David Aaker 品牌身份体系、Jung 十二原型和 NeedScope 六空间各自独立。

## 跨箱交接指引（`planners-quali-box` ⇄ `planners-quanti-box`）

当任务需要把定性发现推进至统计建模、显著性检验或品牌资产测量（如 Kantar MDS、BAV、Ipsos BVC）时，保持定性产出为无评分证据与不可变`分析底表（Analysis Dataset）`，按标准跨箱接力协议直接交接给 `planners-quanti-box`：

1. **交接载体**：交付保留全部 `record_id`、不可变原始列及主主题与多维已校准结构化语义列（如情绪、品牌立场、实体、竞品、摩擦标签、意图）的不可变`分析底表（Analysis Dataset）`快照（`analysis-dataset.jsonl`，向下兼容历史项目的 `coded-corpus.jsonl`），以及通过 `quali.mjs check` `门禁（Gate）`校验并登记为`可继承的分析结果（verified_analysis）`（`audit_layer.mode: "verified_analysis"`）的 `verified-analysis.json`、`source-index.json` 与 `evidence-index.json`。
2. **下游消费与往返钻取**：`planners-quanti-box` 通过 `normalize --from-quali-analysis` 直接读入 `analysis-dataset.jsonl` 开展分群统计、交叉显著性与建模，并在定量报告证据区通过 `evidence_id` 合法引用定性箱已验证原音，自动继承上游 `provenance` 上限与全部 `blind_spots[]`；当定量箱经 `compute` 回写新的定量分群/异常衍生列（`enriched-dataset.jsonl`）并通过 `check --stage final` 后，本 Skill 可直接执行 `quali.mjs ingest --from-quanti-analysis`（配可选 `--where` 切片）原样继承同一 `record_id` 与盲区开展解释性深挖或往返钻取，并在 `report-spec.json` 通过 `upstream_metric_refs` 对称引证上游定量基准指标（详见 [references/06-script-routing.md](06-script-routing.md)）。

## 来源

- Aaker, J. L. (1997), *Dimensions of Brand Personality*, Journal of Marketing Research 34, 347–356。
- Coulter, R. A., Zaltman, G. & Coulter, K. S. (2001), *Interpreting Consumer Perceptions of Advertising: An Application of ZMET*, Journal of Advertising 30(4), 1–21。
- Ehrenberg-Bass Institute / Jenni Romaniuk, *Brands of Distinction*：区别性资产需要 Fame 与 Uniqueness 指标。
- Kantar, *Meaningful, Different and Salient* 官方框架；其中 Salient 属于品牌资产测量，不由定性文本频率替代。

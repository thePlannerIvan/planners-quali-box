# 辅助镜头与跨箱交接指引

辅助镜头只回答一个局部问题，不拥有整份报告。一次最多使用两个；须在`方案确认（Plan Sign-off）`中说明为何需要、将改变哪部分分析及其边界。镜头不产生综合评分。

## 隐喻与符号表达

**使用信号**：材料包含持续出现的比喻、视觉、包装、仪式性物件、空间/身体/旅程等表达，且这些表达影响对品牌、品类或生活处境的理解。

**操作**：区分字面对象、能指、所指、语境中的联想和可能被自然化的文化假设；保留竞争解读，比较同一符号在不同群体/时间的变化。视觉不可用时不描述画面细节。

**禁区**：不要把普通文本隐喻分析称为 ZMET。ZMET 需要参与者选图、讲述、遗漏图像、分类、构念引出、隐喻扩展、感官图像和综合图景等访谈程序。没有该协议就只叫“隐喻与符号表达分析”。

## 区别性资产与品类入口候选

**使用信号**：材料含包装、色彩、图形、人物、声音、口号、语言习惯，或清楚的购买/使用触发情境。

**操作**：提取品牌 cue 与 Category Entry Point 候选，记录品牌共现、误认、竞品共享、使用场景和反例；区分消费者自发回忆与材料暴露后的复述。

**禁区**：定性材料只能发现候选。没有类别购买者的识别/归属测量，不判断 Fame、Uniqueness 或资产象限；没有无提示回忆和合适抽样，不测量 mental availability 或 Salience。

## 品牌人格候选词

**使用信号**：用户明确需要描述“品牌像什么样的人”，且材料包含人格化判断。

**操作**：先从语料归纳特质，再把 Jennifer Aaker 的 Sincerity、Excitement、Competence、Sophistication、Ruggedness 作为比较镜头；报告本地语言中无法稳定对应或超出五维的特质。

**禁区**：五维来自量表开发，不能由关键词频率生成品牌人格分数；跨文化使用需重新验证。不得把 David Aaker 的品牌身份体系、通用 Jung 十二原型、NeedScope 六空间和 Jennifer Aaker 五维视为同一模型。

## 跨箱交接指引（`planners-quali-box` → `planners-quanti-box`）

当任务需要把定性发现推进至统计建模、显著性检验、或品牌资产测量（如 Kantar MDS、BAV、Ipsos BVC）时，**绝不在定性箱内自造“品牌资产定性桥接评分”或 Salient 分数**；按标准跨箱接力协议直接交接给 `planners-quanti-box`：

1. **交接载体**：交付保留全部 `record_id` 与校准编码列的`编码语料（coded-corpus）`（`coded-corpus.jsonl`），以及通过 `quali.mjs check` `门禁（Gate）`校验并登记为`可继承的分析结果（verified_analysis）`（`audit_layer.mode: "verified_analysis"`）的 `verified-analysis.json`、`source-index.json` 与 `evidence-index.json`。
2. **下游消费**：`planners-quanti-box` 直接读入 `coded-corpus.jsonl` 与原表数值列做统计分析，并在定量报告证据区通过 `evidence_id` 合法引用定性箱已验证原音，自动继承上游 `provenance` 上限与全部 `blind_spots[]`。

## 来源

- Aaker, J. L. (1997), *Dimensions of Brand Personality*, Journal of Marketing Research 34, 347–356。
- Coulter, R. A., Zaltman, G. & Coulter, K. S. (2001), *Interpreting Consumer Perceptions of Advertising: An Application of ZMET*, Journal of Advertising 30(4), 1–21。
- Ehrenberg-Bass Institute / Jenni Romaniuk, *Brands of Distinction*：区别性资产需要 Fame 与 Uniqueness 指标。
- Kantar, *Meaningful, Different and Salient* 官方框架；其中 Salient 属于品牌资产测量，不由定性文本频率替代。

# 辅助镜头与跨箱交接指引

辅助镜头只回答一个局部问题，不拥有整份报告。一次最多使用两个；须在`方案确认（Plan Sign-off）`中说明为何需要、将改变哪部分分析及其边界。镜头不产生综合评分。

## 隐喻与符号表达

**使用信号**：材料包含持续出现的比喻、视觉、包装、仪式性物件、空间/身体/旅程等表达，且这些表达影响对品牌、品类或生活处境的理解。

**操作**：区分字面对象、能指、所指、语境中的联想和可能被自然化的文化假设；保留竞争解读，比较同一符号在不同群体/时间的变化。视觉不可用时不描述画面细节。

**边界与命名**：仅在执行完整 ZMET 访谈协议（选图、讲述、遗漏图像、分类、构念引出、隐喻扩展、感官图像与综合图景）时使用 ZMET 命名；其余文本隐喻分析统一命名为「隐喻与符号表达分析」。

## 区别性资产与品类入口图谱（CEP 7W 协议）

**使用信号**：材料包含包装、色彩、图形、人物、声音、口号、语言习惯，或清楚的品类购买/使用触发情境与竞品联想线索。

### 1. 品类入口图谱（CEP 7W Map）编码协议（Romaniuk, 2023）

依据 Jenni Romaniuk（2023）*Better Brand Health*（Ehrenberg-Bass Institute），逐条检索并按经核验的 **7W 维度**归集消费者进入品类的触发情境线索：

| 7W 维度 | 规范字段值 | 触发场景定义与编码提取要点 |
|---|---|---|
| **Why（动机/目标）** | `Why` | 触发进入品类的底层需求、待解决难题或具体目标 |
| **When（时间/节点）** | `When` | 一天中的时段、星期、季节、特定节点、人生事件或紧迫时刻 |
| **Where（地点/环境）** | `Where` | 需求浮现时的物理场所或数字媒介环境 |
| **While（伴随活动）** | `While` | 触发当下正在同时进行的伴随活动或工作流 |
| **With / For Whom（在场/购买对象）** | `With/For Whom`（或 `With Whom`） | 社交与购买对象语境：当下与谁同行、或为谁而买 |
| **With What（搭配/互补品类）** | `With What` | 同场景下搭配使用或一并购买的互补产品、服务或品类 |
| **hoW feeling（当下情绪状态）** | `hoW feeling` | 进入品类前或决策当下正在经历的情绪与心境状态 |

**编码操作与共现对照**：

1. 为每条候选触发场景记录具体 `trigger_moment` 与可追溯 `evidence_ids[]`，区分消费者自发提及与广告/问卷提示后的复述；
2. 记录同场景下共同被提及的竞品（`co_occurring_brands[]`），标出多品牌密集共现的共有入口与尚未被对手占据的潜在空白（`opportunity_note`）；
3. 语料中未浮现的 W 维度保持诚实空缺，报告渲染器自动在 7W 无框图谱顶带标注「未见信号」，不做补全猜测；
4. 区别性资产（Distinctive Brand Assets）同步记录包装、色彩、口号、图形等线索的误认、竞品共享与反例。

**报告落盘与通用页面呈现**：

在任意主方法的 `report-spec.json` 顶层添加可选 `cep_map`（含 `headline`、`caveat?` 与 `entries[]`），`quali.mjs render` 自动同步编译入 `report.md`（结构化 7W 触发场景表）与 `report.html`（瑞士纸白出版风无框 7W SVG 图谱 + 2 栏卡片矩阵 + 左侧目录锚点 + 边界声明），`quali.mjs check` 同步校验其中全部 `evidence_ids` 的溯源闭环。

**严格定性边界（Ehrenberg-Bass Hygiene）**：定性文本仅用于发现**候选品类入口（Category Entry Point Candidates）**与竞品共现线索，并提炼后续量化验证清单；没有面向品类购买者的无提示抽样定量测量，绝不宣称 Mental Availability（心智显著性）、Mental Penetration（心智渗透率）、Network Size（联想网络规模）、Salience 得分，亦不判断区别性资产的 Fame / Uniqueness 象限。

## 品牌人格候选词

**使用信号**：用户明确需要描述“品牌像什么样的人”，且材料包含人格化判断。

**操作**：先从语料归纳特质，再把 Jennifer Aaker 的 Sincerity、Excitement、Competence、Sophistication、Ruggedness 作为比较镜头；报告本地语言中无法稳定对应或超出五维的特质。

**边界与命名**：Jennifer Aaker 五维仅作定性比较镜头，将语料中的人格化表达与五维逐项对照并单列本地超出维度，保持无总分定性描述；同时保持与 David Aaker 品牌身份体系、Jung 十二原型和 NeedScope 六空间各自独立。

## 跨箱交接指引（`planners-quali-box` ⇄ `planners-quanti-box`）

当任务需要把定性发现推进至统计建模、显著性检验或品牌资产测量（如 Kantar MDS、BAV、Ipsos BVC）时，保持定性产出为无评分证据与不可变`分析底表（Analysis Dataset）`，按标准跨箱接力协议直接交接给 `planners-quanti-box`：

1. **交接载体**：交付保留全部 `record_id`、不可变原始列及主主题与多维已校准结构化语义列（如情绪、品牌立场、实体、竞品、摩擦标签、意图）的不可变`分析底表（Analysis Dataset）`快照（`analysis-dataset.jsonl`，向下兼容历史项目的 `coded-corpus.jsonl`），以及通过 `quali.mjs check` `门禁（Gate）`校验并登记为`可继承的分析结果（verified_analysis）`（`audit_layer.mode: "verified_analysis"`）的 `verified-analysis.json`、`source-index.json` 与 `evidence-index.json`。
2. **下游消费与往返钻取**：`planners-quanti-box` 通过 `normalize --from-quali-analysis` 直接读入 `analysis-dataset.jsonl` 开展分群统计、交叉显著性与建模，并在定量报告证据区通过 `evidence_id` 合法引用定性箱已验证原音，自动继承上游 `provenance` 上限与全部 `blind_spots[]`；当定量箱经 `compute` 回写新的定量分群/异常衍生列（`enriched-dataset.jsonl`）并通过 `check --stage final` 后，本 Skill 可直接执行 `quali.mjs ingest --from-quanti-analysis`（配可选 `--where` 切片）原样继承同一 `record_id` 与盲区开展解释性深挖或往返钻取，并在 `report-spec.json` 通过 `upstream_metric_refs` 对称引证上游定量基准指标（详见 [references/06-script-routing.md](06-script-routing.md)）。

## 来源

- Romaniuk, J. (2023), *Better Brand Health: Measures and Metrics for a How Brands Grow World*, Oxford University Press, ISBN `9780190340902`（Ehrenberg-Bass Institute；7W Category Entry Points 触发场景网与定性边界）。
- Romaniuk, J. (2018), *Building Distinctive Brand Assets*, Oxford University Press（区别性品牌资产需以 Fame 与 Uniqueness 定量测量）。
- Aaker, J. L. (1997), *Dimensions of Brand Personality*, Journal of Marketing Research 34, 347–356。
- Coulter, R. A., Zaltman, G. & Coulter, K. S. (2001), *Interpreting Consumer Perceptions of Advertising: An Application of ZMET*, Journal of Advertising 30(4), 1–21。
- Kantar, *Meaningful, Different and Salient* 官方框架；其中 Salient 属于品牌资产测量，不由定性文本频率替代。

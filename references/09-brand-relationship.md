# 品牌关系诊断

> 认识论档位：**实证诊断型透镜（Diagnostic Lenses）**。忠实还原消费者与品牌在时间线中的真实互动、关系形态与脆弱节点；严格采用定性关系形态归类与逐构面质性评估，绝不输出雷达图或综合 BRQ 总分。

## 方法身份

本路线依据 Susan Fournier（1998）的消费者—品牌关系理论，将品牌关系理解为消费者生活史中具有意义、会动态演化的关系系统，而非笼统的“忠粉/路人/黑粉”或复购同义词。

分析同时包含两层质性结构：

1. **十五种消费者—品牌关系形态谱系（Fournier, 1998, Table 1）**：识别语料中实际并存的具体关系形态及其演变轨迹；
2. **Brand Relationship Quality（BRQ）六构面**：Love/Passion（爱与激情）、Self-Connection（自我连接）、Interdependence（相互依赖）、Commitment（承诺）、Intimacy（亲密）、Brand Partner Quality（品牌伙伴质量）。六构面用于逐项解释关系性质与证据缺口，绝不换算为数值得分或综合总分。

## Fournier（1998）Table 1 十五种关系形态谱系（四簇编码指南）

编码时按真实语料线索对照以下 15 种规范形态归类（同一品牌在不同人群或人生阶段可同时并存多种形态）：

| 诊断簇 | 规范关系形态（EN / CN） | 核心定义与典型语料信号 |
|---|---|---|
| **正向深绑（Deep / Positive Bonds）** | 1. **Committed Partnerships（忠贞伴侣）** | 长期、高度珍视、高承诺且高亲密的稳固绑定（如多年相伴、视作生活基石） |
| | 2. **Best Friendships（挚友）** | 持续支持、彼此坦诚、双向信任的日常陪伴型关系 |
| | 3. **Childhood Friendships（童年故交）** | 植根于过往成长阶段、承载深厚怀旧情感资产的持久连结 |
| | 4. **Courtships（追求/探索热恋期）** | 充满新鲜感与探索兴奋、正朝长期承诺推进的过渡成长关系 |
| **场景/功能与默认型（Functional / Situational / Inherited）** | 5. **Casual Friends / Buddies（泛泛之交）** | 低情感投入、低接触频率的便利型友好关系 |
| | 6. **Compartmentalized Friendships（场景化之交）** | 严格限定于特定场景、角色或兴趣爱好边界内的专属关系 |
| | 7. **Marriages of Convenience（权宜婚姻）** | 出于默认习惯或环境现实必要性维持的长期依赖，而非出于热爱 |
| | 8. **Arranged Marriages（包办婚姻）** | 由第三方（雇主、家庭、学校、平台生态）施加的非自愿长期排他关系 |
| | 9. **Kinships（亲缘传承）** | 经由家族传统、代际习惯或文化血脉继承的非自愿纽带 |
| **波动/隐秘/过渡型（Transitional / Volatile / Clandestine）** | 10. **Flings（短暂迷恋）** | 短期、高热度、机会主义或浅层卷入、缺乏长期承诺的短暂吸引 |
| | 11. **Rebounds / Avoidance-Driven Relationships（替代/疗伤关系）** | 主要源于对前一品牌失望或退出后的反作用力而建立的过渡关系 |
| | 12. **Secret Affairs（秘密情人）** | 刻意避开社交审视的私密绑定，常伴随愧疚、越界或低调享受心理 |
| | 13. **Dependencies（强依赖）** | 离开品牌即产生焦虑或无力感的强迫性、难以替代的依附状态 |
| **负向/压迫型（Negative / Coercive）** | 14. **Enmities（敌意/怨偶）** | 充满主动反感、挫败与怨恨的深度负向对立关系 |
| | 15. **Enslavements（受困/奴役）** | 因缺乏可行替代品而被迫留下、感到被困或被剥削的压迫型非自愿关系 |

## 适用问题与最低证据

适合回答：消费者与品牌形成了哪类或哪几类关系形态、关系靠什么维持、哪里出现裂缝、不同关系形态为何对同一品牌事件反应迥异。

优先数据：第一人称使用历史、关键事件、重复互动、替代与分离经历、品牌行动及消费者回应。单次购买评价、抽奖留言、品牌自述或仅含“喜欢/讨厌”的短句不足以支撑完整关系诊断，应`按证据强度限定结论`为 `diagnostic_level: "relationship_signal"`。

必须区分：

- 消费者对品牌的投射与品牌实际行动；
- 当前瞬时情绪与跨时间关系历史；
- 关系形态（15 种）、BRQ 六构面质性证据与行为结果；
- 正向关系、权宜/波动关系、负向敌对及无关系状态。

## 工作流

1. 建立消费者—品牌事件线（使用 `node "<Q>/scripts/quali.mjs" corpus group --by actor` 恢复单主体时间序）：相识、采用、关键互动、维持、冲突、修复、疏远或退出。
2. 对照 Fournier 15 种规范形态识别语料中实际浮现的关系形态，标注所属诊断簇、演变轨迹（`deepening / stable / fragile / fracturing`）、具体语料信号与 `evidence_ids`。
3. 逐项检视六个 BRQ 构面的支持、混合张力、反证与证据缺口（`supported / mixed / insufficient`），不强行填满所有构面。
4. 分析品牌作为关系伙伴被赋予的可靠性、关怀、公平或背叛；无法核实品牌客观事实时，明确写为消费者归因。
5. 提炼关系维持机制、破裂脆弱点、修复/维护动作及需要纵向跟踪验证的假设。

## 专属 Gate

- 至少具备「消费者、品牌对象、时间/重复互动」三要素中的两项；缺少纵向关系历史时将诊断限定为「关系信号诊断」（`diagnostic_level: "relationship_signal"`）。
- 识别到的关系形态采用 Fournier（1998）Table 1 规范形态命名并附真实原音信号，避免退化为“忠粉/黑粉”二分。
- 六个 BRQ 构面逐项允许 `insufficient`，严禁强行补齐、绘制雷达图或合成综合总分。
- 将「伙伴质量」界定为消费者对品牌关系行动（可靠性、关怀、公平等）的评价，与产品功能评价分列。
- 将复购、推荐、粉丝身份与正面情绪视为辅助线索（亦可能是权宜婚姻、包办婚姻或强依赖），涉及承诺、亲密或高情感依恋的结论须有对应关系体验原音支撑。
- 品牌帖子仅作品牌单方表达证据，消费者单条帖子仅作消费者归因证据；将诊断范围限定为已采样个案的关系机制，人群占比、关系因果与长期稳定性均列为待定量或纵向验证假设。

## 输出结构与报告表达

关系诊断摘要 → 关系事件线 → Fournier 关系形态卡带 → 六构面质性证据剖面 → 维持/破裂机制与反证 → 关系维护或修复动作与待补证据。

将事件线（`events`）、可选关系形态识别（`relationship_types[]`，含 `form`、`cluster?`、`trajectory?`、`signal`、`evidence_ids?`）、BRQ 六构面质性状态（`dimensions`）及维持/破裂机制写入 `report-spec.json`（`method: "brand-relationship"`），运行 `node "<Q>/scripts/quali.mjs" render <run-dir>` 经`单源编译（Single-source render）`一次生成同源 `report.md` 与单文件 `report.html`。页面自上而下依次呈现关系演变事件时间轴、可选无框 Fournier 关系形态 SVG 卡带与明细表，以及无总分、非雷达图的六构面质性证据带。

## 权威来源

- Fournier, S. (1998), *Consumers and Their Brands: Developing Relationship Theory in Consumer Research*, Journal of Consumer Research 24(4), 343–373, DOI `10.1086/209515`（Table 1 提出 15 种消费者—品牌关系形态谱系，并将 BRQ 六构面定位为待持续检验的质性工作框架，而非自动文本量表）。

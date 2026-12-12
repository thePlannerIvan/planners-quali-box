# NeedScope 品牌情感定位诊断

> 认识论档位：**实证诊断型透镜（Diagnostic Lenses）**。NeedScope 是 Kantar 的品牌情感定位体系。本流程将公开框架用于社媒证据诊断，不替代 Kantar 的正式常模、量表或授权研究；无外部 Brief 目标位时，仅忠实绘制实证落点与意图—感知差距，绝不杜撰目标迁移位置。

## 回答的问题

品牌当前被感知在哪个情感空间？官方表达与消费者体验是否一致？目标位置与当前位置之间的缺口是什么？

仅有社媒文本时，报告名称使用“NeedScope-inspired 社媒证据诊断”或“基于 NeedScope 公开框架的定位诊断”，以区别于 Kantar 正式测量报告。

## 正确的模型

主模型是一张连续的二维情感空间图，不是六个互相独立的分数，也不是雷达图。

- 横轴：**Affiliative 亲和/群体联结 ↔ Individualistic 个体/自我主张**
- 纵轴：**Introverted 内敛/克制 ↔ Extroverted 外放/能量**

六个相邻情感空间沿圆周连续变化：

| 颜色空间 | 核心情感 | BrandZ 常见原型对（辅助命名） |
|---|---|---|
| Yellow | Fun-loving / Carefree / Spontaneous，快乐、无拘束、自发 | Joker / Free Spirit |
| Red | Bold / Dynamic / Independent，大胆、动感、独立 | Rebel / Hero |
| Purple | Self-assured / Assertive / Forthright，自信、坚定、直接 | Enchanter / Ruler |
| Blue | Focused / Competent / Controlled，专注、胜任、掌控 | Sage / Expert |
| Brown | Careful / Caring / Sensitive，谨慎、关怀、敏感 | Caregiver / Innocent |
| Orange | Friendly / Approachable / Open，友好、亲近、开放 | Best Friend / Networker |

十二原型是六个空间内的细分解释，始终隶属于上述连续二维圆周模型，与通用 Jung 十二原型雷达图严格区分。

## 证据角色

先判定每条材料在回答谁：

- `brand_intent`：品牌官方账号、官网、广告或可确认的品牌自述；
- `commercial_expression`：达人合作、商业笔记，代表传播执行，不自动等于官方战略；
- `consumer_experience`：消费者评论与自发笔记，代表被体验到的品牌；
- `category_context`：竞品和品类语境；
- `unknown`：身份不足，不能强归因。

“是否官方笔记”的判断顺序：账号主体/认证信息 > 明确来源字段 > 文本线索推断。若只能推断，必须显示置信度。

## 工作流

### 1. 建立研究边界

记录品牌、竞品、平台、时间、样本量、字段和去重口径。判断是当前定位诊断、当前/目标差距、竞品地图还是传播一致性检验。

### 2. 对象相关性过滤

排除只讨论渠道、交易、物流或无关人物且不能映射到品牌体验的文本。保留反讽、否定和矛盾材料。为每条保留稳定 `record_id`。

### 3. 分层抽样与开放编码

按证据角色、品牌、平台、时间和互动层抽样。先从完整原文提炼需要、情绪、关系姿态与控制感，再映射到情感空间。

推荐编码字段：

```text
record_id | evidence_role | verbatim | need_expression | affiliation_axis
| activation_axis | primary_space | secondary_space | polarity
| irony_or_negation | coder_reason | confidence
```

### 4. 空间映射

每条有效证据给出横纵轴方向和强度，再判断主空间与邻近空间。相邻色可构成过渡；跨越对角线的双重落点须有明确原文证据支撑。

关键词、词频、表情与互动量用于协助检索与抽样，坐标始终依据完整语境中的情感需要和关系姿态判定。

### 5. 质量 Gate

进入结论前检查：

- 重要落点至少有两条独立原音，不靠同一转述重复计数；
- 官方意图与消费者体验分别编码，没有混在同一平均值中；
- 对否定、反讽和语境做过复核；
- 至少记录一个竞争解释或反证；
- 样本不足或来源单一时使用宽不确定性区间，并降低置信度。

### 6. 定位判断（实证落点与可选目标位）

按实际可用证据分别绘制：

- 当前品牌自述位置（`brand_intent`）；
- 当前消费者感知位置（`consumer_experience`）；
- 竞品参照位置（`competitor`，如有）；
- 目标迁移位置（`desired`，**仅当项目存在外部 Brief 或明确策略依据时才绘制**）。

当项目缺少外部 Brief 或目标定位依据时，在 `report-spec.json` 中**省略 `gap.desired_position`（或置 `null`）且不添加 `role: "desired"` 标记点**；极坐标轮盘仅绘制实证落点与不确定性虚线环，并在差距卡片中聚焦「品牌自述意图 vs 消费者实际体验」及竞品相对偏移，绝不强迫绘制虚假目标点或迁移箭头。

点的位置表达相对方向，半透明 halo 表达不确定性，有明确目标位时以虚线箭头表达迁移路径；若需展示证据量，放在关键指标汇总表或附录条形图并明确标注为编码样本分布而非品牌得分。

### 7. 战略解释

先解释当前空间带来的意义，再解释缺口：哪些表达应该强化、哪些触点造成偏移、迁移时什么资产必须保留。建议必须回到证据，而不是只给人格形容词。

## 报告表达

将定位点极坐标（`angle_deg`、`radius`、`uncertainty_radius`）与定位差距（`gap.current_position`、`gap.explanation` 及**可选** `gap.desired_position`）写入 `report-spec.json`（`method: "needscope"`），运行 `node "<Q>/scripts/quali.mjs" render <run-dir>` 一次编译同源 `report.md` 与单文件 `report.html`。主视觉采用瑞士纸白纯白极坐标配 `#E2E2DA` 同心环与清晰几何符号、不确定性虚线环、深朱红（`#AE3A28`）虚线迁移箭头与右侧齐整防碰撞中文编号目录；省略 `desired_position` 且无 `desired` 标记点时自动隐藏目标图例与迁移箭头，仅呈现当前实证落点与意图—感知差距（区别于雷达图、六条独立进度条或正式常模测量）。

推荐页面顺序：

1. 一句话定位判断、迁移建议与置信度；
2. 原始数据、证据角色、样本构成和诊断边界；
3. 二维情感空间主图；
4. 官方意图 vs 消费者感知；
5. 各落点证据与反证；
6. 差距与迁移路径；
7. 来源、编码和限制。

## 置信度

- **高**：多来源、多角色证据一致，反证少，编码理由清楚；
- **中**：方向稳定但样本、平台或身份字段有限；
- **低**：单一来源、推断距离长、官方性不明或相反证据显著。

## 公开依据

- Kantar, “Archetypes and emotion help build meaningful difference”
- Kantar Brand Strategy / NeedScope Positioner 公开介绍
- Kantar BrandZ Most Valuable Global Brands 报告中的 NeedScope archetype framework

网址及核对日期记录于 `references/07-needscope-sources.md`。正式商业使用应核对授权与最新官方材料。

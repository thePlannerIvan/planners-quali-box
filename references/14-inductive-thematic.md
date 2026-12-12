# 通用归纳主题分析（Inductive Thematic Analysis）

> 认识论档位：**实证诊断型透镜（Diagnostic Lenses）**。结合 Braun & Clarke（2006 / 2021）反思性主题分析与 Gioia, Corley & Hamilton（2013）三阶归纳数据结构，确保每项抽象主题都可沿受访者原话逐层回溯。

## 定位与路由信号

当研究问题不预设任何 4A 品牌策略框架（Ogilvy、NeedScope、GWTB、TBWA、文化符号与趋势推演、JTBD/MEC、品牌关系或品牌社群），核心目标是**从原始文本中自下而上归纳高频与关键主题、识别主题内部张力与分群差异**时，默认路由本主方法。

典型适用场景：

- 问卷开放题与自由填写原因；
- NPS 推荐者 / 中立者 / 贬损者原因归因；
- 产品评价、差评工单、客服记录与体验问题排查；
- 深度访谈、用户调研纪要或跨渠道自由讨论的主题提炼。

本路线同时遵循两项经学术核验的归纳纪律：

1. **反思性主题分析（Braun & Clarke, 2006 / 2021）**：主题必须从语料语义与语境张力中生长出来，而不是套用预设营销模型或照抄高频词表；
2. **Gioia 三阶归纳阶梯（Gioia, Corley & Hamilton, 2013）**：在编码与报告呈现中显式区分三层抽象，防止将高频词直接改写成缺乏依据的咨询口号：
   - **1st-Order Concepts（一阶受访者原话概念）**：紧贴受访者自己的日常表述与本土词组（写入 `first_order_terms[]`），保留原汁原味的经验语境；
   - **2nd-Order Themes（二阶研究者抽象主题）**：归纳同一组一阶概念背后的机制、模式与内部张力（对应主题 `name`、`definition` 与 `tension`）；
   - **Aggregate Dimensions（聚合维度）**：将若干紧密关联的二阶主题收束至更高阶的结构性解释维度（写入可选 `aggregate_dimension`）。

## 最低证据条件与按证据强度限定结论

### 最低证据条件

- 规范化后的逻辑记录（`record_id`）包含可理解的完整语境文本，而不只是单个词或符号；
- 若需做分群对照（如 NPS 推荐者 vs 贬损者、新老版本、不同产品线），原始材料必须带有可追溯的分组字段（映射至 `group` 或 `raw_meta`）；
- 若语料混杂不同说话者角色（用户原声、客服回复、官方公告），先拆清 `evidence_role` 再分角色归纳。

### 非品牌场景的结论限定规则

1. **仅标题 / 短标签 / 碎片关键词**：缺少完整场景与原因表述时，限定为**「表层话题 / 标题层归类诊断」**（`diagnostic_level: "title_or_surface_only"`），仅汇总表层议题分布而不声称深层因果动机。
2. **非概率样本与语料占比边界**：社媒评论、客服工单与方便抽样开放题属于非概率语料；编码频次与百分比限定表述为**「本批分析底表（Analysis Dataset）语义编码列内占比」**，保持在当前样本范围内解读。
3. **身份置信边界**：匿名问卷、工单或社媒昵称默认维持 `identity_status: "unknown"` 或 `"inferred"`；仅具备可核验主体依据时才标为 `verified`。
4. **单代理复核边界**：由单一模型或分析师复查边界样例并修订编码本，如实称为**「单代理边界复核」**，与双盲编码者间一致率（Cohen's κ / Krippendorff's α）明确区分。
5. **单一发声源降信**：若某项诊断天然仅来源于单一发声主体或单一访谈对象，显式标记 `single_source_downgrade: true` 并将置信度降为 `低`，明示不可推广。

## 工作流

### 1. 语料体检与去噪

使用统一主 CLI 完成入库后，先运行体检识别数据分布、字长分位、分组失衡与刷屏模板：

```bash
node "<Q>/scripts/quali.mjs" corpus profile <normalized-corpus.jsonl> --out profile.json
```

识别并记录重复提交、机器人/模板刷屏与超高频单一发言者，防止重复刷屏扭曲主题权重。

### 2. 异质抽样与归纳编码本校准

按分组、极值、长尾与转折边界抽取 30–60 条异质样本（大语料按分层扩大）进行开放阅读：

```bash
node "<Q>/scripts/quali.mjs" corpus sample <normalized-corpus.jsonl> --strategy stratified --n 30 --seed 42 --out sample-strat.jsonl
node "<Q>/scripts/quali.mjs" corpus sample <normalized-corpus.jsonl> --strategy tail --n 15 --seed 42 --out sample-tail.jsonl
node "<Q>/scripts/quali.mjs" corpus sample <normalized-corpus.jsonl> --strategy boundary --n 15 --seed 42 --out sample-boundary.jsonl
```

基于异质样本起草**归纳编码本（Codebook）**，沿 Gioia 三阶阶梯为每个候选主题写明：

- **一阶原话概念（`first_order_terms[]`）**：直接摘录具代表性的受访者本土措辞，锚定抽象边界；
- **二阶主题名称（`name`）**：表达具体问题、动机或张力，而非笼统名词（例如用「续费前缺少透明提醒引发信任受损」替代「价格问题」）；
- **聚合维度（`aggregate_dimension`，可选）**：当多个二阶主题归属同一上层结构维度时予以标注；
- **纳入边界（Inclusion）**：满足哪些语义特征才归入本主题；
- **排除边界（Exclusion）**：与相邻主题的切分线，附边界 `record_id` 示例；
- **单标签 vs 多标签口径**：明确每条记录归入唯一主主题（可声明互斥 `partition_id`），还是允许同时命中多个主题（多标签省略 `partition_id`）。

### 3. 全量或分层编码（含四段式`聚类审计编码`）与确定性聚合

- **`<=300` 条小语料**：按已校准编码本直接全量编码，写出不可变`分析底表（Analysis Dataset）`（`analysis-dataset.jsonl`，保留全部原始列、`record_id`、主主题 `code`/`codes[]` 及按需定义的多维结构化语义列如 `sentiment`、`brand_stance`、`entities`、`competitors`、`friction_tags`、`intent`）。
- **`>300` 条中大语料**：按 [references/stages.md](stages.md) 执行四段式`聚类审计编码（Cluster-Audited Coding）`——运行 `corpus prepack` 去重降噪与 2–3gram TF-IDF 粗聚类 → 旗舰模型填写 `cluster-audit.md` 审验纯度并显式分流（`cluster_assign` + 15% 行抽审 / `fast_batch` / `>3,000` `sampled`）→ 30–50 行旗舰独立复核 → 运行 `corpus expand` 将编码 **100% 无损展开写回全部原始 `record_id`**，落盘不可变 `analysis-dataset.jsonl`。

由确定性聚合命令消费 `analysis-dataset.jsonl`（向后透明兼容存量 `coded-corpus.jsonl`），生成频次、多维语义分布、交叉表与指标清单：

```bash
# 单标签互斥分类 + 多维语义列同步汇总（自动校验分类合计 === 分母）
node "<Q>/scripts/quali.mjs" corpus aggregate analysis-dataset.jsonl \
  --corpus normalized-corpus.jsonl --by code --cross group \
  --dims sentiment,brand_stance --partition primary-theme --out metrics-ledger.json

# 多标签分类（不传 --partition，防止伪造 100% 互斥构成）
node "<Q>/scripts/quali.mjs" corpus aggregate analysis-dataset.jsonl \
  --corpus normalized-corpus.jsonl --by codes --cross group \
  --out metrics-ledger.json
```

### 4. 主题张力与反证深挖

合格的主题不是「关键词归堆」，而必须呈现**主题内部的张力、条件差异与反证边界**。对每个核心主题定向检索转折与否定原音：

```bash
node "<Q>/scripts/quali.mjs" corpus search <normalized-corpus.jsonl> --query "<主题关键词>" --contrastive
node "<Q>/scripts/quali.mjs" corpus search <normalized-corpus.jsonl> --query "<主题关键词>" --negation
```

每个主题须回答四问：

1. **核心模式**：用户反复指出的具体事实、阻碍或诉求是什么？
2. **内部张力**：同一主题下是否存在两难权衡或条件反转（例如「想要极简操作，但遇到异常时缺少高级排查入口」）？
3. **分群对比**：在不同分组（如 NPS 推荐者 vs 贬损者、付费 vs 免费、新旧版本）中表现有何差异？
4. **反证与边界**：哪些真实原音不支持该主题，或限定了它只适用于特定人群/情境？若经定向检索确无反例，必须在 `claim-ledger.json` 写明 `counter_search_note`（说明检索词、范围与未发现原因）。

### 5. 单源编译（Single-source render）与门禁（Gate）校验

将结论、主题定义、张力、分群对比、反证与指标引用写入结构化 `report-spec.json`（`method: "inductive-thematic"`），经`单源编译（Single-source render）`与`门禁（Gate）`完成交付：

```bash
node "<Q>/scripts/quali.mjs" render <run-dir>
node "<Q>/scripts/quali.mjs" check <run-dir>
```

## 报告表达

单源编译同时产出 100% 全展开的 `report.md` 与瑞士纸白`渐进折叠（Progressive Disclosure）`单文件离线 `report.html`：

- **主视觉**：零圆角直标频次与占比的水平 SVG 条形图（直接绑定 `metrics-ledger.json`，深朱红 `#AE3A28` 锁定真实最大值）+ 折叠式主题编码明细（提供 `first_order_terms[]` 与 `aggregate_dimension` 时同步渲染 Gioia 三阶归纳阶梯条），与合并后的主张卡共享主题锚点，主栏内联 1–2 条精选原音，其余佐证与反证检索收纳于原生 `<details>`；
- **页面顺序**：纸白首屏一句话核心观察判断与优先试点建议 → 数据来源与样本构成 → 主题频次分布图与折叠编码明细 → 合并主张卡（原音与反证渐进折叠）→ 折叠完整指标表与技术附录（抽样、编码参数、机器定位索引与局限）。
- **正文可读性规范与观察性表达**：正文只保留短可读代号（如 `[E01]`）与观察性短题（隔离因果说服动词），所有 `record_id`、`locator` 与原始文件名收进折叠附录。

## 专属 Gate

- 主题由校准后的归纳编码本产出，而非高频词表直抄或硬套 4A 品牌框架；
- 多标签编码绝不伪装成合计 100% 的互斥构成，互斥 `partition_id` 经 `corpus aggregate` 确定性复算一致；
- 每条 `approved` 主题主张至少由两条来自独立说话者或独立语境的 `evidence_id` 支撑（单来源语料须显式 `single_source_downgrade: true` 且置信度降为 `低`）；
- 每条 `approved` 主张必须具备显式 `counter_ids` 或经检索留痕的 `counter_search_note`；
- 仅标题/短标签语料已按证据强度限定为表层归类诊断，且语料内占比明确限定在当前样本范围内；
- 所有数字、过审主张与证据代号通过 `quali.mjs check` 双向校验。

## 权威来源

- Braun, V. & Clarke, V. (2006), *Using thematic analysis in psychology*, Qualitative Research in Psychology 3(2), 77–101, DOI `10.1080/14780887.2006.9682034`。
- Braun, V. & Clarke, V. (2021), *Thematic Analysis: A Practical Guide*, SAGE Publications。
- Gioia, D. A., Corley, K. G., & Hamilton, A. L. (2013), *Seeking Qualitative Rigor in Inductive Research: Notes on the Gioia Methodology*, Organizational Research Methods 16(1), 15–31, DOI `10.1177/1094428112452151`。

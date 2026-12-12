# Ogilvy 社交情绪洞察与战略提炼

> **认识论档位：策略激发型透镜（Generative Lenses）**。本流程保留原 Skill 多轮测试后形成的 L1–L4 下潜与文化张力倒逼机制（Big IdeaL = Cultural Tension ∩ Brand's Best Self，见 Mitchell & Shaw / Ogilvy & Mather, 2010）。不以规避风险为由把 L3/L4 降格为平淡的现象罗列，而是通过 `claim_nature` 显式分层：可回溯的 L1 表层与具象 L2 人性矛盾标为 `empirical`（语料实证），跨越表层倒逼出的高阶 L3 文化张力与条件性 L4 品牌信念假说标为 `generative_hypothesis`（激发性假说）。

## 回答的问题

消费者表层话题下面有什么情绪与人性真相？不同话题之间形成怎样的文化张力？品牌是否有资格提出 Brand Big IdeaL？

## 推理层级与假说分层

- **L1 What**（`claim_nature: "empirical"`）：人们在谈什么，可由脚本协助发现并直接回溯原文；
- **L2 Why**（`claim_nature: "empirical"`）：他们为什么在意，包含欲望、恐惧、矛盾与代价；
- **L3 Culture**（`claim_nature: "generative_hypothesis"`，须以多条实证 L2 为底座）：多个 L2 共同指向的跨主题文化张力（旧规范 vs 新渴望及未解代价）；
- **L4 Brand Big IdeaL**（`claim_nature: "generative_hypothesis"`）：品牌以自身最佳资产（Brand's Best Self）介入文化张力的可信行动假说，仅在品牌资格证据充分时给出，缺品牌材料时诚实止步 L3。

## 数据与预处理

### 小样本（少于约 300 条）

全量或分层阅读，经异质小样本校准编码本后直接语义编码，写入不可变`分析底表（Analysis Dataset）`（`analysis-dataset.jsonl`）。不要为了运行脚本扩充伪样本。

### 中大型样本（`>300` 条）

使用统一原生语料工具箱（零重型 ML 依赖，全程锁定 `record_id`）：

1. 运行 `node "<Q>/scripts/quali.mjs" corpus profile <normalized-corpus.jsonl>` 识别精确重复、刷屏模板、说话者集中度与分布结构；
2. 运行 `node "<Q>/scripts/quali.mjs" corpus sample` 组合 `stratified`、`extremes`、`tail` 与 `boundary` 生成可复现校准样本，再按 [references/stages.md](stages.md) 执行四段式`聚类审计编码（Cluster-Audited Coding）`（`corpus prepack` → 旗舰 `cluster-audit.md` 审验分流 → 30–50 行复核 → `corpus expand` 100% 展开回写不可变 `analysis-dataset.jsonl`）；
3. 运行 `node "<Q>/scripts/quali.mjs" corpus aggregate` 确定性汇总主题与多维语义分布并写入 `metrics-ledger.json`。

抽样与编码参数（策略、随机种子、分层字段、排除的刷屏簇）须如实记入方法附录；主题数由材料决定，不设固定配额。

## 工作流

### 1. Triage

检查主题是否只是同义、产品词或平台套话。合并重复主题，拆开内部动机相反的主题，保留罕见但解释力强的异常信号。每个保留主题至少有原音和占样说明。

### 2. 深化阅读

用 `node "<Q>/scripts/quali.mjs" corpus search <normalized-corpus.jsonl>` 按关键词、正则、`--contrastive`（转折张力）和 `--negation`（否定质疑）回查原文并保留 `record_id`。每个主题回答：

- 触发情境是什么；
- 人们明说的感受与隐含需要分别是什么；
- 他们在保护什么、害怕失去什么；
- 哪些反例会推翻当前解释。

### 3. 提炼 L2 人性真相

用“人们想要……，但……”或同等可反驳的句式。L2 必须比情绪标签更深、比普遍真理更具体，并由至少两条独立原音支持。

### 4. 合成 L3 文化张力

跨主题寻找共享矛盾，不把多个 L2 简单拼句。合格 L3 同时说明旧规范、新渴望和仍未解决的代价，并注明覆盖了哪些主题、有哪些反证。

### 5. 条件性 L4

只有品牌资产、文化张力和真实行动资格三者相交时才给 Brand Big IdeaL。缺品牌证据时止于 L3，并列出需要补充的材料。

### 6. 审阅

逐条检查事实/推断、原音 `record_id`、反证、置信度和重复证据。互动量只是信号强度之一，不能当总体代表性。

## 报告表达

将结论与 L1–L4 下潜结构写入 `report-spec.json`（`method: "ogilvy"`），运行 `node "<Q>/scripts/quali.mjs" render <run-dir>` 经`单源编译（Single-source render）`一次生成同源 `report.md` 与单文件 `report.html`。视觉采用瑞士纸白出版风（Swiss Paper-White Editorial）无框缩进大序号纵深阶梯（最高已证层级采用深墨 `#1A1A18` 锚定块，缺证时显式呈现浅灰虚线降级带以`按证据强度限定结论`）配深朱红（`#AE3A28`）中轴文化张力矩阵，不使用通用仪表盘。

页面顺序：一句话文化判断与行动建议 → 数据来源 → L1–L4 下潜地图 → L1/L2 洞察篇章 → L3 张力桥 → 条件性 L4 → 证据、方法与限制。

## Gate

- 主题不是脚本标签的照抄；
- 每个 L2 有情境、矛盾、代价和原音；
- L3 真正跨主题且包含反证；
- L4 不超越品牌资格；
- 报告公开实际预处理方法与限制。

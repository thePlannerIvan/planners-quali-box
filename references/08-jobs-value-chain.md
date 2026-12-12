# 消费任务与价值链诊断

> 认识论档位：**实证诊断型透镜（Diagnostic Lenses）**。以忠实还原受访者情境、任务、切换阻力与经验关联为最高准绳；语料仅覆盖属性与使用后果时，诚实止步于 `Attribute → Consequence` 双段链，不代受访者补写未被言明的个人价值观。

## 方法身份

本路线组合三个互补视角：

- **Jobs-to-be-Done（JTBD）**识别人在特定情境下想取得的进展、核心功能任务、相关任务、情感/社会任务和成功结果；
- **切换四力（Four Forces of Progress，Moesta & Spiek / Moesta & Engle, 2020）**刻画消费者是否转向新方案的四股对抗力量：推动改变的**现状推力（Push）**与**新方案拉力（Pull）**，对抗阻碍改变的**新方案焦虑（Anxiety）**与**既有习惯惯性（Habit）**；
- **Means–End Chain（MEC，Gutman, 1982）**把对象属性或做法连接到使用后果，并在存在明确证据时进一步连接到个人价值（`Attribute → Consequence [→ Value]`）。

Laddering 是通过持续追问“为什么这很重要”来引出 MEC 的访谈与分析技术。没有追问轨迹时，报告定性为「基于现成文本重建的消费任务与价值链假设诊断」，区别于完整 Laddering 研究；Outcome-Driven Innovation（ODI）为专有定量优先级流程，本工具箱仅输出定性任务与结果结构，不输出 ODI 分数。

## 切换四力编码与判别协议（Four Forces of Progress）

凡语料包含选购犹豫、种草观望、换牌子经历、退订或放弃尝试等切换线索，必须按四力分别编码并关联 `evidence_ids`：

| 力量方向 | 规范术语 | 编码识别信号 | 常见误判提醒 |
|---|---|---|---|
| **推动切换** | **Push of the situation（现状推力）** | 现有方案或生活状态中的持续痛点、摩擦、失灵节点与触发改变的事件 | 仅记录客观触发与受挫，不把竞品卖点混写为现状推力 |
| **推动切换** | **Pull of the new solution（新方案拉力）** | 新方案承诺的理想进展、吸引力画面与预期收益 | 区分消费者真实向往与品牌广告词复述 |
| **阻碍切换** | **Anxiety of the new solution（新方案焦虑）** | 对新选项效果、迁移成本、学习门槛、兼容性与试错风险的担忧 | 需落实到具体担忧对象，而非笼统写“担心不好用” |
| **阻碍切换** | **Habit of the present（既有习惯惯性）** | 对现有工具/品牌/流程的熟悉舒适区、已沉淀资产与路径依赖 | 即使痛点明显，强劲习惯仍可阻滞切换行为 |

- **切换判别关系**：行为切换仅在 **`Push + Pull > Anxiety + Habit`** 时具备发生条件。分析需指出当前哪一股力量占优、哪一股阻力卡住临界线，并在 `four_forces.switching_verdict` 给出可验证的破局判断。
- **按证据强度限定结论**：若四力中某一力量在语料中缺失证据，将其 `strength` 标为 `"insufficient"` 并在 `summary` 说明当前语料未覆盖该力，保持结构透明。

## 适用问题与最低证据

适合回答：消费者在什么情境下需要完成什么、为什么种草/犹豫/换牌子、如何判断成功，以及哪些属性或体验通向何种使用后果与价值。

优先数据：带“场景—行动—结果—原因”的深访、开放题、切换访谈、日记、长评或用户故事。仅有短句、品牌口号或脱离使用情境的情绪表达时，止步于待验证的 job / 切换假设。

至少区分：

- 情境与触发；
- 核心功能任务、情感/社会任务与期望结果；
- 切换四力（Push / Pull / Anxiety / Habit）及切换临界判别；
- 属性/做法（A）、功能/心理社会后果（C）与有证据支撑的个人价值（V）；
- 替代方案、阻碍与不成功经验。

## 工作流

1. 从原文抽取情境、触发、行动对象、期望进展、切换犹豫与失败/替代方案，先忠实摘取语境再归纳任务句式。
2. 将「任务」与「解决方案」分离：任务在产品或品牌更替后依然成立；品牌、功能和内容形式是候选解决方案。
3. 编码切换四力（Push / Pull / Anxiety / Habit），核对是否存在推动力强却被焦虑或习惯阻滞的典型案例。
4. 建立 A→C 与 C→V 链条：仅当原文存在真实连接时建链；同一受访者完整陈述标记为 `explicit`（显式链），跨文本拼接标记为 `aggregated_hypothesis`（聚合假设）。**当语料仅支撑到使用后果（C）时，省略 `value` 或置 `null`，输出诚实的双段 `A → C` 链。**
5. 对有追问轨迹的访谈，逐个保留受访者 ladder 再归并概念与直接/间接连接；对现成文本，严格忠于原文深度。
6. 输出情境—任务—结果架构、双段/三段价值链、切换四力对抗判别、阻碍/替代与下一步验证问题。

## 专属 Gate

- job 描述进展或任务本身，区别于产品功能、品牌名或人群画像。
- 每条链条明确标注 `explicit`（同受访者轨迹）或 `aggregated_hypothesis`（跨文本聚合假设）；缺乏个人价值证据时省略 `value` 或置 `null`，不硬编抽象价值词。
- 若启用 `four_forces`，四股力量均须逐项核查（缺证项显式标 `insufficient`），并给出 `Push + Pull` 与 `Anxiety + Habit` 的对抗判别。
- `Value` 仅用于语料真实言明的较高阶期望状态或持久目标，区别于普通功能好处换词。
- 缺少逐层追问轨迹时，报告定名为「消费任务与价值链假设诊断」，不冒称完整 Laddering 研究；缺少重要性/满意度定量调查时，不输出 underserved score 或 ODI 优先级分数。
- 出现频率不直接等同于任务重要性，品牌传播语不冒充消费者任务证据。

## 输出结构与报告表达

一句话核心进展 → 情境与任务地图 → A–C[–V] 价值链与切换四力对抗 → 阻碍与替代 → 证据/反证 → 可验证的产品、体验或沟通假设。

将情境、核心任务、期望结果、`acv_chains`（`value` 可选，支持双段 `A → C` 与三段 `A → C → V`）、可选 `four_forces`（`push / pull / anxiety / habit` 及可选 `switching_verdict`）及阻碍替代写入 `report-spec.json`（`method: "jobs-value-chain"`），运行 `node "<Q>/scripts/quali.mjs" render <run-dir>` 经`单源编译（Single-source render）`一次生成同源 `report.md` 与单文件 `report.html`。主图同步呈现「情境 → 核心任务 → 期望结果」阶梯流、双段/三段价值链（实线＝显式链、虚线＝聚合假设、缺 `value` 时安静标注虚线 `个人价值待验证`）以及可选的「推动切换（Push + Pull）vs 阻碍切换（Anxiety + Habit）」四力对抗平衡带。

## 权威来源

- Moesta, B. & Engle, G. (2020), *Demand-Side Sales 101: Stop Selling and Help Your Customers Make Progress*, Lioncrest Publishing（切换四力源自 Bob Moesta & Chris Spiek, The Rewired Group, *Progress-Making Forces Diagram*）。
- Gutman, J. (1982), *A Means-End Chain Model Based on Consumer Categorization Processes*, Journal of Marketing 46(2), 60–72, DOI `10.1177/002224298204600207`。
- Reynolds, T. J. & Gutman, J. (1988), *Laddering Theory, Method, Analysis, and Interpretation*, Journal of Advertising Research 28(1), 11–31, DOI `10.1080/00218499.1988.12467766`。
- Ulwick, A. (2016), *Jobs to Be Done: Theory to Practice*（ODI 为专有定量优先级流程，本工具箱不输出 ODI 机会分数）。

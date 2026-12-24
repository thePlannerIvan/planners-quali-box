# <img src="assets/planners-quali-box.svg" width="32" height="32" alt="" /> Planners Quali Box

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-2563eb)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org)

**把海量访谈、评论、社媒笔记和开放题，变成有原话可回查、有反例可对质的研究洞察与离线 HTML 报告。**

> [Planner’s Desk](https://demyth.info/skills/) · 作者：阿祖不看 TVC（小红书同名）· [demyth.info](https://demyth.info) · [Lawyif@163.com](mailto:Lawyif@163.com)

---

<p align="center">
  <a href="https://demyth.info/skills/#planners-quali-box" title="点击观看 1080p 有声完整产品演示">
    <img src="https://demyth.info/skills/media/planners-quali-box-preview-v1.webp?v=2" alt="Planners Quali Box 产品交互演示：数百条原话，凝练成洞察" width="100%" />
  </a>
</p>

<p align="center">
  <em>数百条原话，凝练成洞察：匹配经典定性框架，每条结论有据可溯 · <a href="https://demyth.info/skills/#planners-quali-box">观看 1080p 有声完整演示 ↗</a></em>
</p>

<p align="center">
  <img src="assets/showcase/quali-report.png" alt="Planners Quali Box 离线单文件咨询报告实景：核心洞察、原话编号锚点与反证边界" width="100%" />
</p>

<p align="center">
  <em>每条结论绑定原话编号锚点与反证边界，输出断网可双击打开的单文件咨询报告</em>
</p>

## 一句话看懂：它帮你做什么

当你手上有几百条小红书笔记、电商评价、用户访谈记录或问卷开放题时，普通对话很容易“先射箭后画靶”——挑几句好听的原话凑结论，却不告诉你样本有多少、反例在哪里、哪些结论其实没有依据。

**Planners Quali Box** 把定性研究变成一套**先体检、再定法、后取证、可回源**的工作流：

```text
你的原话材料（CSV / TSV / XLSX / JSON / Markdown / TXT）
  → 1. 自动体检数据结构与覆盖盲区（脏导出支持 repaired_from 可复现修复溯源），匹配最合适的主分析方法
  → 2. 暂停向你亮明方案并等你确认（未批准绝不进入正式编码与出图）
  → 3. 规范化编号 + 小样本校准 + 中大语料四段式聚类审计编码（prepack / expand）+ 反向找反例审计
  → 4. 交付：100% 全展开 Markdown + 瑞士纸白渐进折叠单文件离线 HTML（带左侧轻量目录与不可变分析底表）
```

- **8+1 种内置定性路线（8 套经典理论框架 + 1 套通用归纳主题分析），不用自己背术语**：你只需把材料和想解决的业务问题丢给它，它会自动按“问题 × 证据条件”匹配路线（必要时最多叠加辅助视角），且绝不把不同理论揉成糊涂总分：

| 你手头的业务问题 | 它会为你匹配的路线 | 你能拿到的交付重点 |
| --- | --- | --- |
| 消费者到底在说什么，有哪些真实共鸣洞察 | 消费者洞察（Ogilvy 洞察结构） | 事实 / 张力 / 真实动机拆解与原话锚点 |
| 大家对我们和竞品到底有什么情感投射与人格印象 | 情感定位与人格投射（NeedScope） | 需求与情绪象限、品牌人格光谱分布 |
| 品牌主张怎么转化成可落地的传播改变 | 沟通策略转译（GWTB Get-Who-To-By） | 目标受众转变路径、证据与沟通抓手对照 |
| 品类里大家早已习以为常但其实可打破的陈规是什么 | 品类颠覆诊断（TBWA Disruption） | 跨品牌真惯例检验、颠覆切口与证据对照 |
| 不同消费者话语背后潜藏的文化对立与演进趋势 | 文化符号与趋势推演（Lévi-Strauss + RDE + Greimas） | 二元转换、RDE 文化演进与符号学四极空白图谱 |
| 用户在什么情境下找产品、卡在哪个体验环节 | 消费任务与价值链（JTBD / 切换四力 / Value Chain） | 任务场景流、切换四力对抗与双段/三段价值链 |
| 用户把品牌当朋友、工具还是崇拜对象 | 品牌关系质量模型（Fournier 15 形态 + BRQ） | 十五种关系形态卡带、信任裂痕与高风险流失信号 |
| 小圈层或粉丝群体怎么形成暗语、仪式与归属感 | 品牌社群与数字民族志 | 社群角色、黑话词典与内部价值秩序 |
| 通用开放题、客服工单、差评归因或无预设理论框架的探索主题 | 通用归纳主题分析（Inductive Thematic + Gioia） | Gioia 三阶归纳阶梯、频次占比图、内部张力与反证边界（可叠加 CEP 7W 图谱） |

- **每条结论都带原话与反例边界，且可直通定量复算**：报告只写能回到原话编号的观察性结论，HTML 端以瑞士纸白简报流 + 左侧轻量常驻目录 + `渐进折叠（Progressive Disclosure）`呈现核心结论与 1–2 条精选原音（其余原音、反证检索与完整指标表默认折叠，Markdown 100% 全展开），并产出统一 `record_id` 主键的不可变`分析底表（Analysis Dataset）`（`analysis-dataset.jsonl`）供下游 `planners-quanti-box` 无缝承接。

---

## 什么时候选我 vs 选别的 Skill

| 你的当下需求 | 用哪个 Skill | 原因 |
| --- | --- | --- |
| 分析访谈记录、社媒笔记、评论、问卷开放题的语义洞察 | **本 Skill (`planners-quali-box`)** | 证据单位是**文本意义**，保留上下文语境与反例对质 |
| 分析销售表、投放数据、问卷选择题的数值统计 | [`planners-quanti-box`](https://github.com/thePlannerIvan/planners-quanti-box) | 证据单位是**可计算量**；混合问卷应把数值题与开放题拆开各出一份报告 |
| 手上只有少量摘要，想快速和 AI 高强度头脑风暴攻破卡点 | [`sparkling`](https://github.com/thePlannerIvan/sparkling) | `sparkling` 用来高摩擦碰撞新想法，不做全量语料编码审计 |
| 把调研洞见带进商业提案主线或生成逐页 PPT 文案 | [`planners-proposal`](https://github.com/thePlannerIvan/planners-proposal) / [`planners-bypage`](https://github.com/thePlannerIvan/planners-bypage) | 本工具可作为独立研究入口，也可将确认后的洞察交给下游写提案 |

---

## 30 秒上手与安装

### 方式一：通用 Agent 平台（Claude Code / Codex / Antigravity / Cursor，零插件即用）

**安装提示词（直接发给你的 Agent）**：

```text
请帮我安装 planners-quali-box Skill 及它的来源核查底座：使用 npx skills add 依次安装 https://github.com/thePlannerIvan/planners-fact-check 和 https://github.com/thePlannerIvan/planners-quali-box。
```

或自己手动在终端运行以下两条命令（需 Node.js 20+）：

```bash
npx skills add https://github.com/thePlannerIvan/planners-fact-check --skill planners-fact-check -y
npx skills add https://github.com/thePlannerIvan/planners-quali-box --skill planners-quali-box -y
```

### 方式二：DSH（DeepSeek Harness 桌面端）用户

如果你使用 DeepSeek Harness（DSH），可以通过一键安装器 [Planners Form](https://github.com/thePlannerIvan/planners-form) 在设置页勾选 `planners-quali-box`（会连带安装配套的 `planners-fact-check`）；本 Skill 的方案确认直接在对话中完成，不依赖侧栏插件，在任意平台都可开箱产出会话与离线单文件 HTML 报告。

### 装完怎么对 AI 开口？（直接复制）

把材料放进当前工作目录，在对话里直接说：

```text
用 planners-quali-box 检查这份用户访谈与评论汇总：
帮我看这些材料适合用哪种方法，能回答什么、不能回答什么，先等我确认方案再正式分析。
```

---

<details>
<summary>开发者说明：CLI、架构细节、目录结构与测试（普通用户可忽略）</summary>

### 架构与机制细节

- **方案确认（Plan Sign-off）**：阶段 0 完成`数据体检`后暂停并在对话中输出方案清单（数据结构、推荐方法、预期回答边界），获用户明确确认后才进入编码与全量分析。
- **公共模组解析（`scripts/lib/planners-modules.mjs`）**：本 Skill 仅解析并消费 `planners-fact-check`（负责 `source-index/4.0.0` `来源台账（Source Index）`登记与盲区核对），按以下顺序查找（只解析、不自动克隆）：
  1. `$PLANNERS_MODULES_HOME/planners-fact-check`
  2. 祖先目录下的平铺兄弟 `<skills-root>/planners-fact-check` 或 monorepo 分类目录
  3. `$PLANNERS_MODULES_INSTALL_DIR/planners-fact-check` 或 `~/.planners-modules/planners-fact-check`
- **零重型 ML / npm 依赖**：主 CLI（`scripts/quali.mjs`）100% 纯 Node ESM 运行 CSV/TSV/JSON/JSONL 入库（含可选 `repaired_from` `修复溯源（Repaired Lineage）`）与全部 `corpus` 原语（含零外部依赖 `prepack` 2–3gram TF-IDF 粗聚类与 `expand` 100% 无损展开回写不可变 `analysis-dataset.jsonl`）；仅在直接读取 `.xlsx`/`.xls` 多工作表工作簿时调用可选轻量 Python 辅助脚本（`scripts/lib/read_excel.py`，需 `openpyxl` / `xlrd`，缺失时给出单行安装提示）。

```bash
# 检查 planners-fact-check 模组解析是否就绪
node scripts/lib/planners-modules.mjs --check
```

### 目录结构

```text
planners-quali-box/
├── SKILL.md
├── GLOSSARY.md          # 领域词表与术语边界
├── agents/openai.yaml
├── assets/              # 瑞士纸白出版风（Swiss Paper-White Editorial）报告骨架、排版与观察性短题规范（8+1 套结构图由脚本数据驱动直出）
├── contracts/           # 4 份规范化清单与报告规格 JSON Schema
├── evals/               # 合成语料、方法测试夹具、评分标准与统一回归入口（evals/run.mjs）
├── references/          # 8+1 种主方法、分阶段细则（stages.md）、辅助镜头、CLI 配置约定与网络研究规范
└── scripts/             # 主 CLI（quali.mjs）与核心库（lib/）
```

### 回归测试

```bash
node evals/run.mjs
```

</details>

---

## 品牌边界、开源协议与商业合作

- **许可协议**：以 [AGPL-3.0-only](LICENSE) 发布，允许商业使用；若对外提供修改版或网络服务，须按协议公开对应源码。
- **署名与商标**：请保留 [NOTICE](NOTICE) 中的作者与来源信息；Skill 内部来源识别默认不写入最终客户交付物。修改或衍生版本请标注 fork 且不得暗示官方背书，详见 [TRADEMARK.md](TRADEMARK.md)。
- **商业支持**：企业定制研究框架、私有部署或闭源商业授权，请联系 `Lawyif@163.com` 或访问 [demyth.info](https://demyth.info)，详见 [COMMERCIAL.md](COMMERCIAL.md)。

## 相关项目

- [Planners Quanti Box](https://github.com/thePlannerIvan/planners-quanti-box) —— 表格与结构化数据的定量决策分析
- [Planners Fact Check](https://github.com/thePlannerIvan/planners-fact-check) —— 多源研究资料的来源台账与事实核查底座
- [Planners Proposal](https://github.com/thePlannerIvan/planners-proposal) —— 商业提案策略共创与提案主线（Storyline）领域协议
- [Planners Bypage](https://github.com/thePlannerIvan/planners-bypage) —— 逐页 PPT 正文展开、内容示意图与事实核查门禁

## English Summary

Planners Quali Box is an evidence-grounded qualitative research Skill for interviews, social posts, reviews, and open-ended responses. It inspects corpus viability, supports auditable `repaired_from` dirty-export lineage, runs zero-ML four-stage cluster-audited coding into an immutable `analysis-dataset.jsonl` snapshot, recommends one of 8+1 frameworks, waits for explicit user confirmation before coding, runs counter-evidence audits, and delivers a 100%-expanded Markdown report alongside a Swiss paper-white progressive-disclosure single-file HTML report.

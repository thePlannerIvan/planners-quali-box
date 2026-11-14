# Planners Quali Box

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-2563eb)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933)](https://nodejs.org)

**把海量访谈、评论、社媒笔记和开放题，变成有原话可回查、有反例可对质的研究洞察与离线 HTML 报告。**

> 作者：阿祖不看 TVC（小红书同名）· [demyth.info](https://demyth.info) · [Lawyif@163.com](mailto:Lawyif@163.com)

---

## 一句话看懂：它帮你做什么

当你手上有几百条小红书笔记、电商评价、用户访谈记录或问卷开放题时，普通对话很容易“先射箭后画靶”——挑几句好听的原话凑结论，却不告诉你样本有多少、反例在哪里、哪些结论其实没有依据。

**Planners Quali Box** 把定性研究变成一套**先体检、再定法、后取证、可回源**的工作流：

```text
你的原话材料（CSV / XLSX / JSON / Markdown / TXT）
  → 1. 自动体检数据结构与覆盖盲区，推荐主方法与辅助视角
  → 2. 暂停等你确认方案（CP0：未批准不开始正式编码与出图）
  → 3. 规范化编号 + 小样本校准 + 反向找反例审计
  → 交付：可追溯的 Markdown 报告 + 断网可双击打开的单文件 HTML 报告
```

**所属生态位（独立研究入口）**：常作为方案前期的研究底座，把确认后的消费者洞察传给 [Planners Proposal System](https://github.com/thePlannerIvan/Planners-Proposal-System) 或 [Planners Bypage](https://github.com/thePlannerIvan/planners-bypage)；也可完全单独使用，直接交付研究报告。

---

## 8 种内置分析路线，你想解决什么问题？

你不需要提前背专业术语，直接把材料和业务问题丢给它，它会根据**问题 × 数据条件**自动推荐最合适的一条路线（如有需要最多叠加 2 个辅助视角），且不会把不同理论强行揉成糊涂总分：

| 你手头的业务问题 | 它会为你匹配的路线 | 你能拿到的视觉化交付重点 |
| --- | --- | --- |
| 消费者到底在说什么，有哪些真实共鸣洞察 | 消费者洞察（Ogilvy 洞察结构） | 事实 / 张力 / 真实动机拆解与原话锚点 |
| 大家对我们和竞品到底有什么情感投射与人格印象 | 情感定位与人格投射（NeedScope） | 需求与情绪象限、品牌人格光谱分布 |
| 品牌主张怎么转化成可落地的传播改变 | 沟通策略转译（GWTB Get-Who-To-By） | 目标受众转变路径、证据与沟通抓手对照 |
| 品类里大家早已习以为常但其实可打破的陈规是什么 | 品类颠覆诊断（TBWA Disruption） | 行业陈规清单、颠覆切口与证据对照 |
| 不同消费者话语背后潜藏的文化对立与二元张力 | 文化结构与二元张力（Lévi-Strauss） | 文化符号对立轴、神话/日常张力图谱 |
| 用户在什么情境下找产品、卡在哪个体验环节 | 消费任务与价值链（JTBD / Value Chain） | 任务场景流、痛点卡点与替代方案地图 |
| 用户把品牌当朋友、工具还是崇拜对象 | 品牌关系质量模型 | 关系类型、信任裂痕与高风险流失信号 |
| 小圈层或粉丝群体怎么形成暗语、仪式与归属感 | 品牌社群与数字民族志 | 社群角色、黑话词典与内部价值秩序 |

每种方法都有专属视觉样式与报告骨架，报告里只放能回到原话编号（`source_id`）的结论，**明确写出“有多少样本支撑、哪里有相反声音、哪里根本没数据”**。

---

## 运行中途你需要配合什么

1. **只确认一次研究方案（CP0）**：开始正式分析前，它会在对话里向你亮明“材料够不够用、打算用哪套方法、预计能回答什么、绝对不能下什么结论”。只有你说“按这个做”，它才会往下跑。
2. **最终拿到两份成品**：一份干净的 Markdown 研究报告，一份离线单文件 HTML 报告（不依赖外部字体或图表库，发给客户/同事断网也能双击打开）。

---

## 什么时候选我 vs 选别的 Skill

| 你的情况 | 用哪个 Skill | 原因 |
| --- | --- | --- |
| 分析访谈记录、社媒笔记、评论、问卷开放题语义 | **本 Skill (`planners-quali-box`)** | 证据单位是**文本意义**，保留上下文语境与反例对质 |
| 分析销售表、投放数据、问卷选择题数值统计 | [`planners-quanti-box`](https://github.com/thePlannerIvan/planners-quanti-box) | 证据单位是**可计算量**，混合问卷应把量表题与开放题拆开各出一份报告 |
| 手上只有少量摘要，想快速和 AI 高强度头脑风暴攻破卡点 | [`sparkling`](https://github.com/thePlannerIvan/sparkling) | `sparkling` 用来高摩擦碰撞新想法，不做全量语料编码审计 |

---

## 快速开始与安装

### 1. DSH 用户（推荐）

通过 [Planners Form](https://github.com/thePlannerIvan/planners-form) 在 DSH 设置里勾选 `planners-quali-box` 一键安装。

### 2. Codex / Claude Code 用户

```bash
npx skills add https://github.com/thePlannerIvan/planners-quali-box --skill planners-quali-box
```

或克隆到本地 Skill 目录：

```bash
git clone https://github.com/thePlannerIvan/planners-quali-box.git ~/.codex/skills/planners-quali-box
# 或
git clone https://github.com/thePlannerIvan/planners-quali-box.git ~/.claude/skills/planners-quali-box
```

### 3. 直接开始提问

把材料放进当前工作目录，在对话里直接说：

```text
使用 $planners-quali-box 检查这份用户访谈与评论汇总：
帮我看这些材料适合用哪种方法，能回答什么、不能回答什么，先等我确认再正式分析。
```

### 运行时依赖（缺了会自动处理）

- **环境要求**：Node.js 20+。**不依赖 DSH**，可在任意终端 / Agent 运行时使用；CP0 确认直接在对话中完成，不走侧栏审阅插件。
- **自动按需加载的公共模组**（无需预先手工配置，首次运行时若本地没有会自动按版本拉取至 `~/.planners-modules/`）：
  - [`planners-source-index`](https://github.com/thePlannerIvan/planners-source-index) —— 语料来源登记与盲区核对
  - [`planners-report-kit`](https://github.com/thePlannerIvan/planners-report-kit) —— 离线单文件 HTML 报告装配与交付校验

---

<details>
<summary>开发者说明：环境变量、目录结构与自检命令（普通用户可忽略）</summary>

### 公共模组解析顺序与环境变量

适配器（`scripts/lib/planners-modules.mjs`）仅解析并拉取本 Skill 实际消费的 `planners-source-index` 与 `planners-report-kit`，按以下顺序本地优先查找：

1. `$PLANNERS_MODULES_HOME/<模组名>`
2. 本 Skill 的兄弟目录 `<skills-root>/<模组名>`
3. monorepo 目录 `02-skills-library/00-system/<模组名>`
4. 用户级安装根（`$PLANNERS_MODULES_INSTALL_DIR` → `$PLANNERS_MODULES_HOME` → 默认 `~/.planners-modules/<模组名>`）

前三条未命中时自动通过 `git clone --depth 1` 安装到第 4 条的库外用户级目录，校验锚点文件后再重命名就位；若希望离线严格检查（只报错不自动拉取），使用：

```bash
PLANNERS_NO_AUTO_INSTALL=1 node scripts/lib/planners-modules.mjs --check
```

| 环境变量 | 作用 |
| --- | --- |
| `PLANNERS_MODULES_HOME` | 指定已有模组根目录（也兼作默认安装落点） |
| `PLANNERS_MODULES_INSTALL_DIR` | 仅覆盖自动安装落点（优先级高于前者） |
| `PLANNERS_MODULES_REF` | 锁定要安装的 Git tag 或分支（默认安装 HEAD） |
| `PLANNERS_NO_AUTO_INSTALL=1` | 只报缺项并给出手动 `git clone` 命令，不联网安装 |

### 开发与自检

```bash
node scripts/test_evidence_pipeline.mjs
node scripts/test_no_review_surface.mjs   # 校验「CP0 留在对话、禁止调用 planners-review-core」
node scripts/lib/planners-modules-install.test.mjs
```

仓库不包含真实社媒样本或带用户标识的评估数据；运行完整端到端评估请使用脱敏或已授权材料。

### 目录结构

```text
planners-quali-box/
├── SKILL.md
├── agents/openai.yaml
├── assets/              # 报告骨架、样式规范与八种方法的专属视觉模板
├── evals/               # 合成语料、方法测试夹具与评分标准
├── references/          # 8 种主方法、辅助镜头与数字民族志伦理规范
├── scripts/             # 语料准备、证据管线验证与报告渲染
└── stages/              # 00–06 分阶段执行规则
```

</details>

---

## 品牌边界、开源协议与商业合作

- **许可协议**：以 [AGPL-3.0-only](LICENSE) 开源发布，允许商业使用；若对外提供修改版或网络服务，须按协议公开对应源码。
- **署名与商标**：请保留 [NOTICE](NOTICE) 中的作者与来源信息；Skill 内部来源识别默认不写入最终客户交付物。修改或衍生版本请标注 fork 且不得暗示官方背书，详见 [TRADEMARK.md](TRADEMARK.md)。
- **商业支持**：企业定制研究框架、私有部署或闭源商业授权，请联系 `Lawyif@163.com` 或访问 [demyth.info](https://demyth.info)，详见 [COMMERCIAL.md](COMMERCIAL.md)。

## 相关项目

- [Planners Quanti Box](https://github.com/thePlannerIvan/planners-quanti-box) —— 表格与结构化数据的定量决策分析
- [Planners Source Index](https://github.com/thePlannerIvan/planners-source-index) —— 多源研究资料的来源索引与盲区账本
- [Planners Report Kit](https://github.com/thePlannerIvan/planners-report-kit) —— 单文件离线 HTML 报告装配引擎

## English summary

Planners Quali Box is an evidence-grounded qualitative research Skill for interviews, social posts, reviews, and open-ended responses. It inspects corpus viability, recommends one of eight canonical frameworks, waits for explicit user confirmation before coding, runs counter-evidence audits, and delivers Markdown plus an offline single-file HTML report.

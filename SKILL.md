---
name: planners-quali-box
description: |
  面向社媒笔记、评论、搜索词、问卷开放题、NPS 反馈、访谈摘录与品牌/竞品内容的定性分析工具箱。先体检数据结构与证据能力，在对话中提交简洁 CP0 方案并取得确认，再于八套品牌/消费者框架与通用归纳主题分析（8+1 主路线，含多品牌 GWTB 并排对照）中择一主方法，按需加载至多两个辅助镜头，经单源结构化编译交付内容 100% 一致的 Markdown 与出版级离线单文件 HTML 报告。
---

# Planners Quali Box

> 来源：阿祖不看 TVC · [demyth.info](https://demyth.info) · `Lawyif@163.com`。保留 Skill 的来源识别；最终客户交付物的署名按项目约定处理。

术语见 [GLOSSARY.md](GLOSSARY.md)。与 `planners-quanti-box` 的分界以证据单位划分：文本语义、原音语境与开放归纳归本 Skill；可计算指标归定量箱。混合研究由本 Skill 产出带稳定 `record_id` 的 `coded-corpus.jsonl` 与已验证原音证据，再经 `verified_analysis` 交接下游或定量箱消费。

## 目标与判据（OKR）

- **目标（Objective）**：从异质文本材料中诚实匹配问题与证据条件，产出可回溯至原始逻辑记录、带独立来源支持与显式反证的单源双格式定性分析报告。
- **可观察判据（Key Results）**：
  - **CP0 纯对话对齐**：正式分析前在对话中说明数据结构、推荐主方法、方法步骤、预期信息与边界并获真实确认，确认范围以一句话写入报告。
  - **稳定语料与台账**：按原生格式解析逻辑记录，生成带稳定 `record_id` 的 `normalized-corpus.jsonl` 与经 `planners-fact-check` 盖章校验的 `source-index/2.1.0`。
  - **单源同构与硬门禁**：由纯结构化 `report-spec.json` 一次编译出 `report.md` 与含 `<meta name="artifact-version">` 及标准署名水印的离线 `report.html`，运行 `quali.mjs check` 退出码 `0` 并自动登记 `verified_analysis` 交接层。
  - **视觉验收**：运行 `quali.mjs visual-smoke` 退出码 `0`（1440×900 首屏见答案与 ≥3 条短结论、方法专属结构图清晰、390px 零溢出、打印清洁），并在本地浏览器中直接打开 `report.html` 交付。

## 工具（Tools）

`<Q>` 为本 Skill 根目录；唯一深模块 CLI 为 `node "<Q>/scripts/quali.mjs"`（零外部 npm / 重型 ML 依赖），参数细节以各子命令 `--help` 为准：

| 命令 | 用途与输入 | 调用时机（Seam） | 结果消费 |
|---|---|---|---|
| `node "<Q>/scripts/quali.mjs" ingest <corpus-config.json> <out-dir>` | 规范化 CSV/TSV/JSON/JSONL/Excel，生成稳定 `record_id` 语料并批量写入盖章 `source-index.json` | CP0 确认后入库阶段 | 消费 `normalized-corpus.jsonl` 与 `source-index.json`（跳过 `unread`/`excluded` 读盘） |
| `node "<Q>/scripts/quali.mjs" corpus <profile\|sample\|search\|group\|aggregate> ...` | 大语料体检、可复现抽样、正则/转折检索、作者时间线/回复链归组与 `coded-corpus.jsonl` 聚合 | 入库后探索、Stage 2 校准、Stage 3 深读与编码汇总 | 消费带 `record_id` 的 JSON/JSONL 结果，由 `aggregate` 生成合规 `metrics-ledger.json` |
| `node "<Q>/scripts/quali.mjs" render <run-dir>` | 消费 `report-spec.json` + 三本规范账本，同步编译同源 `report.md` 与出版级单文件 `report.html` | Stage 5 报告编译或返修重编 | 产出双格式成稿与方法专属 SVG 结构图（正文仅用短代号，定位符入折叠附录） |
| `node "<Q>/scripts/quali.mjs" check <run-dir>` | 唯一完成门禁：来源等级、逐字回溯、独立说话者、反证、指标复算、双格式数字与主张闭环 | Stage 5 编译后、交付前 | 退出码 `0` 方可交付，并自动写出与登记 `verified_analysis` 交接清单 |
| `node "<Q>/scripts/quali.mjs" visual-smoke <report.html> [out-dir]` | 单次无头 Chromium 检查 1440×900 首屏、方法主图、390px 移动端、打印 PDF 与零控制台错误 | `check` 通过后交付前 | 消费 `report-review.json` 与截图做一次目标目检，异常即修源重编 |

## 执行路线（Playbook）

### 入口分流与中途重入（Mid-stream resumption）

- **从原始材料起步** → 执行步骤 1（最低限度体检与纯对话 CP0 确认），获明确确认后再推进后续步骤。
- **已有规范化语料或 `coded-corpus.jsonl`** → 跳过重复入库，直接从 `corpus` 检索/聚合或步骤 3 续接。
- **已有 `report-spec.json` 需增改，或交付后收到 `open-artifact` 空间批注修改** → 直接回写 `report-spec.json`（或上游证据/主张/指标账本），再重跑 `quali.mjs render` → `check` → `visual-smoke`，保持 MD 与 HTML 绝对同源。

### 四步执行主线

1. **体检与 CP0 对话对齐（[Stage 0](stages/00-route-and-corpus.md)）**：按原生格式抽读异质样本（起始 6–12 条，视冲突按需扩展），区分逻辑记录、说话者身份置信（`verified/inferred/unknown`）与证据角色；按「问题适配 × 证据适配」推荐 1 个主方法（默认 0 个、至多 2 个辅助镜头），在对话中向用户说明方案与不可回答边界并等待真实确认。
   - **完成判据**：用户在对话中明确确认研究范围、主方法与边界（证据不足时提前对齐诚实降级口径）。
2. **入库、校准与语料取证（[Stage 1](stages/01-research-design.md) · [Stage 2](stages/02-calibration.md)）**：运行 `quali.mjs ingest` 生成规范语料与盖章 `source-index.json`；用 `quali.mjs corpus profile/sample/search/group` 完成体检、分层抽样与线索回查；需全量编码时先做异质小样本校准并明确记录单 Agent 边界复判口径，再用 `corpus aggregate` 从 `coded-corpus.jsonl` 确定性生成 `metrics-ledger.json`。
   - **完成判据**：全部逻辑记录具备稳定 `record_id`，覆盖缺口已分离 `read_scope` 与 `gap_scope` 写入台账。
3. **方法专属推理与主张审计（[Stage 3](stages/03-full-analysis.md) · [Stage 4](stages/04-claim-audit.md)）**：按需只加载所选主方法参考（线上场域加读网络研究规范），建立 `evidence-index.json`、`claim-ledger.json` 与 `metrics-ledger.json`；每条正式主张具备至少两条独立说话者/语境支持、显式反证（或反证检索记录）、高/中/低置信度与适用边界。
   - **完成判据**：三本账本引用闭环、强推断词与方法命名均与实际证据强度一致。
4. **单源编译、硬门禁与视觉交付（[Stage 5](stages/05-report-and-review.md) · [Stage 6](stages/06-deliver-and-learn.md)）**：写出纯结构化 `report-spec.json`，依次运行 `quali.mjs render`、`quali.mjs check` 与 `quali.mjs visual-smoke`，对截图做一次目检确认版式与结构图无硬伤后，在本地浏览器中直接打开 `report.html` 交付。
   - **完成判据**：`check` 与 `visual-smoke` 退出码均为 `0`，双格式成稿同源一致且已打开给用户查看。

### 核心证据与出版表达不变量

- **逻辑记录与身份分离**：以原生格式解析后的逻辑记录为唯一计数单位，始终分离 `actor_identity`、`identity_status` 与 `evidence_role`，`summary` 类二次摘要仅作检索线索。
- **读者面洁净**：正文与证据卡仅使用干净短代号（`[E01]`、`[E02]`）与可读角色说明，原始定位符、文件路径与脚本名全部收进默认折叠附录。
- **方法专属结构图**：8+1 套主方法各自编译专属出版级 SVG 结构图，按 `Editorial Monograph Paper` + 单一哑光强调色呈现，且所有运行文件一律写入当次任务输出目录。

## 按需调用（8+1 主方法与参考）

| 场景 / 推荐主方法 | 最低证据条件与诚实降级 | 参考文档 |
|---|---|---|
| **通用归纳主题分析**（开放题、NPS、客服/差评、无预设访谈默认路线） | 逻辑文本记录与背景字段；缺语境深度时降级为表层话题归类 | [references/14-inductive-thematic.md](references/14-inductive-thematic.md) |
| **Ogilvy 消费者洞察**（深层动机、人性真相与文化张力） | 具语境的消费者表达；缺品牌内部承诺时止步 L2/L3 | [references/01-ogilvy.md](references/01-ogilvy.md) |
| **NeedScope 情感定位**（品牌二维六区情感空间与迁移差距） | 品牌对象相关的情感体验表达；社媒诊断标示不确定环且区别于常模 | [references/02-needscope.md](references/02-needscope.md) · [07](references/07-needscope-sources.md) |
| **GWTB 沟通策略**（单品牌四格板或 2–8 品牌并排对照矩阵） | 可核验官方传播与受众证据；缺正文或官方身份时降级为推断/标题层 | [references/03-gwtb.md](references/03-gwtb.md) |
| **TBWA 品类颠覆**（品类惯例、疲劳信号与颠覆 Fine Line） | 跨材料复现的品类惯例与疲劳；证据不足时止于摩擦诊断 | [references/04-tbwa.md](references/04-tbwa.md) |
| **Lévi-Strauss 文化结构**（二元对立、中介转换与趋势假设） | 跨来源复现的两极与中介移动；不足时止于候选对立结构 | [references/05-levistrauss.md](references/05-levistrauss.md) |
| **消费任务与价值链**（JTBD 情境—任务—结果与 A–C–V 链） | 场景、行动、结果与原因；视觉区分显式链与聚合假设，区别于 Laddering | [references/08-jobs-value-chain.md](references/08-jobs-value-chain.md) |
| **品牌关系**（关系演变时间轴与非评分 BRQ 六构面剖面） | 第一人称经历或纵向事件；逐构面定性且无综合总分，缺历史降为信号 | [references/09-brand-relationship.md](references/09-brand-relationship.md) |
| **品牌社群**（成员互链结构与三标志验证） | 成员—成员回复链与互动语境；平铺好评降级为早期信号或共同偏好 | [references/10-brand-community.md](references/10-brand-community.md) |
| 辅助镜头、线上场域伦理与权威来源 | 按需加载至多 2 个辅助镜头；线上语料必读网络研究伦理规范 | [11-auxiliary-lenses.md](references/11-auxiliary-lenses.md) · [12-netnographic-conduct.md](references/12-netnographic-conduct.md) · [13-method-sources.md](references/13-method-sources.md) |
| CLI 契约、报告视觉规范与系统架构 | 详查契约配置、Editorial Monograph 视觉标准与三层职责 | [references/06-script-routing.md](references/06-script-routing.md) · [assets/report-style-guide.md](assets/report-style-guide.md) · [references/00-skill-system-map.md](references/00-skill-system-map.md) |
| 维护本 Skill 后执行全量黑盒回归 | 覆盖 CLI、单源编译、硬门禁、9 套结构图、Chromium 视觉自检与无内嵌审阅缝守卫 | 执行 `node evals/run.mjs`（含 `scripts/test_no_review_surface.mjs`） |

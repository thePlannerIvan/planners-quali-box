---
name: planners-quali-box
description: 定性分析工具箱，面向社媒评论、访谈、开放题与品牌内容：先体检语料并在对话确认分析方案，按 8+1 品牌/归纳方法取证，单源生成一致的 Markdown 与离线 HTML 报告。
---

# Planners Quali Box

> 来源：阿祖不看 TVC · [demyth.info](https://demyth.info) · `Lawyif@163.com`。保留 Skill 的来源识别；最终客户交付物的署名按项目约定处理。

术语见 [GLOSSARY.md](GLOSSARY.md)。本 Skill 以**文本语义与原音语境**为证据单位；可计算指标分析归 `planners-quanti-box`。混合研究由本 Skill 产出带稳定 `record_id` 的`编码语料（coded-corpus）`（`coded-corpus.jsonl`）与已核验原音证据，再经`可继承的分析结果（verified_analysis）`交接下游或定量箱消费。

## 目标与判据（OKR）

- **目标（Objective）**：从异质文本材料中匹配业务问题与证据条件，经`单源编译（Single-source render）`交付可回溯至原始`逻辑记录（Logical Record）`、带`独立来源支持（Independent Source Support）`与显式`反证（Counter-evidence）`的定性分析报告。
- **可观察判据（Key Results）**：
  - **体检先行与纯对话`方案确认（Plan Sign-off）`**：抽读异质样本厘清结构与边界，在对话中对齐主方法与不可回答范围并获真实批准，确认范围以一句话写入报告。
  - **稳定语料与可回溯立证**：按原生格式解析`逻辑记录（Logical Record）`并分离`说话者身份置信（identity_status）`与`证据角色（evidence_role）`，每条正式主张具备独立来源、反证及匹配的证据边界，且不以二次摘要充当立证。
  - **单源一致、门禁放行与视觉交付**：一次编译内容一致的 Markdown 与离线 HTML（含对应`方法专用结构图`与标准署名水印），通过机械门禁、视觉烟测与截图目检，自动登记`可继承的分析结果（verified_analysis）`并在本地浏览器打开交付。

## 工具（Tools）

`<Q>` 为本 Skill 根目录；主 CLI 为 `node "<Q>/scripts/quali.mjs"`（纯 Node ESM，参数权威见各子命令 `--help`）：

| 命令 | 用途与输入 | 调用时机（Seam） | 结果消费 |
|---|---|---|---|
| `node "<Q>/scripts/quali.mjs" ingest <corpus-config.json> <out-dir>` | 规范化 CSV/TSV/JSON/JSONL/Excel，生成带 `record_id` 的语料并写入 `source-index.json` | 步骤 2 入库建台账 | 消费 `normalized-corpus.jsonl` 与 `source-index.json`（自动跳过 `unread`/`excluded` 读盘） |
| `node "<Q>/scripts/quali.mjs" corpus <profile\|sample\|search\|group\|aggregate> ...` | 语料体检、可复现抽样、正则/转折检索、作者时间线/回复链归组与 `coded-corpus.jsonl` 聚合 | 步骤 2–3 校准、深读与编码汇总 | 消费带 `record_id` 的 JSON/JSONL 结果，由 `aggregate` 生成合规 `metrics-ledger.json` |
| `node "<Q>/scripts/quali.mjs" render <run-dir>` | 消费 `report-spec.json` + 三份核心清单，同步编译同源 `report.md` 与离线 `report.html` | 步骤 4 编译或返修重编 | 产出双格式成稿与`方法专用结构图`（正文仅用短代号，定位符入折叠附录） |
| `node "<Q>/scripts/quali.mjs" check <run-dir>` | 统一`门禁（Gate）`：来源等级、逐字回溯、独立来源、反证、指标复算与双格式一致闭环 | 步骤 4 编译后、交付前 | 退出码 `0` 方可交付，并自动登记`可继承的分析结果（verified_analysis）` |
| `node "<Q>/scripts/quali.mjs" visual-smoke <report.html> [out-dir]` | 单次无头 Chromium 验 1440×900 首屏、方法主图、390px 移动端、打印 PDF 与零控制台错误 | 步骤 4 `check` 通过后 | 消费 `report-review.json` 与截图做目检，发现异常即修源重编 |

## 执行路线（Playbook）

### 入口分流与中途重入（Mid-stream resumption）

- **从原始材料起步** → 执行步骤 1（轻量`数据体检`与纯对话`方案确认（Plan Sign-off）`），获明确确认后再推进后续步骤。
- **已有规范化语料或 `coded-corpus.jsonl`** → 跳过重复入库，直接从 `corpus` 检索/聚合或步骤 3 续接。
- **已有 `report-spec.json` 需增改，或交付后收到外部 `open-artifact` `网页批注（Artifact Annotation）`** → 回写 `report-spec.json`（或上游清单），重跑 `render` → `check` → `visual-smoke`，保持 MD 与 HTML 绝对同源。

### 四步执行主线（详规见 [references/stages.md](references/stages.md)）

1. **`数据体检`与`方案确认（Plan Sign-off）`**（阶段 0）：按原生格式抽读异质样本（起始 6–12 条，按需扩展），分离逻辑记录、`identity_status` 与 `evidence_role`；按「问题适配 × 证据适配」推荐 1 个主方法（默认 0 个、至多 2 个辅助镜头），在对话中说明方案与不可回答边界后**暂停等待用户明确确认**再继续。
   - **完成判据**：用户在对话中明确批准研究范围、主方法与边界（证据不足时提前对齐`按证据强度限定结论`口径），写入 `corpus-profile.md`。
2. **入库、校准与语料取证**（阶段 1–2）：按 [references/06-script-routing.md](references/06-script-routing.md) 写 `corpus-config.json` 并运行 `quali.mjs ingest`；用 `corpus profile/sample/search/group` 完成体检、分层抽样与线索回查；需全量编码时先做异质小样本校准并如实记录单 Agent 边界复判口径，再用 `corpus aggregate` 从 `coded-corpus.jsonl` 确定性生成 `metrics-ledger.json`。
   - **完成判据**：全部逻辑记录具备稳定 `record_id`，覆盖缺口已分离 `read_scope` 与 `gap_scope` 写入 `source-index.json`（`source-index/3.0.0`）。
3. **方法专用推理与 9 项逆向审计**（阶段 3–4）：仅加载已确认的主方法参考（线上场域加读 [references/12-netnographic-conduct.md](references/12-netnographic-conduct.md)），建立 `evidence-index.json`、`claim-ledger.json` 与 `metrics-ledger.json`；按 [references/stages.md](references/stages.md) 阶段 4 逐条执行 9 项语义逆向审计（逐字回溯、独立来源、反证或检索留痕、强推断词校准与方法命名一致）。
   - **完成判据**：三份核心清单引用闭环，9 项语义逆向审计全部通过，未达标主张已降信、改写为假设或移除。
4. **`单源编译（Single-source render）`、`门禁（Gate）`与视觉目检交付**（阶段 5–6）：按 [assets/report-style-guide.md](assets/report-style-guide.md) 写出纯结构化 `report-spec.json`（遵循`正文可读性规范`），依次运行 `quali.mjs render` → `check` → `visual-smoke`；对照 `report-review.json` 与截图完成一次视觉核对（1440×900 首屏见一句核心答案与 ≥3 条短结论、`方法专用结构图`无重叠、390px 零溢出、打印清洁），确认无误后在本地浏览器打开 `report.html` 交付。
   - **完成判据**：`check` 与 `visual-smoke` 退出码均为 `0`，截图目检零异常，双格式同源一致且已打开给用户查看。

### 核心证据与出版表达准则

- **逻辑记录与身份分离**：以原生格式解析后的逻辑记录为唯一计数单位，始终分离 `actor_identity`、`identity_status` 与 `evidence_role`；`unverified_summary` 无原件摘要仅作检索线索，正式结论只基于 `source` / `verified_derived` 合格来源。
- **`正文可读性规范`**：正文与证据卡仅保留干净短代号（`[E01]`、`[E02]`）与可读角色说明，技术定位符、文件路径与脚本名全部收进默认折叠附录。
- **`方法专用结构图`与产物洁净**：8+1 套主方法各编专属出版级 SVG 结构图（`Swiss Editorial` 统一瑞士出版风 + 印刷深朱红焦点色），全部运行产物写入当次任务输出目录。

## 按需调用（8+1 主方法与参考）

| 场景 / 推荐主方法 | 最低证据条件与`按证据强度限定结论` | 参考文档 |
|---|---|---|
| **通用归纳主题分析**（开放题、NPS、客服/差评、无预设访谈默认路线） | 逻辑文本记录与背景字段；缺语境深度时限定为表层话题归类 | [references/14-inductive-thematic.md](references/14-inductive-thematic.md) |
| **Ogilvy 消费者洞察**（深层动机、人性真相与文化张力） | 具语境的消费者表达；缺品牌内部承诺时止步 L2/L3 | [references/01-ogilvy.md](references/01-ogilvy.md) |
| **NeedScope 情感定位**（品牌二维六区情感空间与迁移差距） | 品牌对象相关的情感体验表达；社媒诊断标示不确定环且区别于常模 | [references/02-needscope.md](references/02-needscope.md) · [07](references/07-needscope-sources.md) |
| **GWTB 沟通策略**（单品牌四格板或 2–8 品牌并排对照矩阵） | 可核验官方传播与受众证据；缺正文或官方身份时限定为推断/标题层 | [references/03-gwtb.md](references/03-gwtb.md) |
| **TBWA 品类颠覆**（品类惯例、疲劳信号与颠覆 Fine Line） | 跨材料复现的品类惯例与疲劳；证据不足时止于摩擦诊断 | [references/04-tbwa.md](references/04-tbwa.md) |
| **Lévi-Strauss 文化结构**（二元对立、中介转换与趋势假设） | 跨来源复现的两极与中介移动；不足时止于候选对立结构 | [references/05-levistrauss.md](references/05-levistrauss.md) |
| **消费任务与价值链**（JTBD 情境—任务—结果与 A–C–V 链） | 场景、行动、结果与原因；视觉区分显式链与聚合假设，区别于 Laddering | [references/08-jobs-value-chain.md](references/08-jobs-value-chain.md) |
| **品牌关系**（关系演变时间轴与非评分 BRQ 六构面剖面） | 第一人称经历或纵向事件；逐构面定性且无综合总分，缺历史限定为信号 | [references/09-brand-relationship.md](references/09-brand-relationship.md) |
| **品牌社群**（成员互链结构与三标志验证） | 成员—成员回复链与互动语境；平铺好评限定为早期信号或共同偏好 | [references/10-brand-community.md](references/10-brand-community.md) |
| 完整分阶段细则（阶段 0–6） | 查阅早停边界、小样本校准、9 项逆向审计与批注返修细则 | [references/stages.md](references/stages.md) |
| 辅助镜头、线上场域伦理与权威来源 | 按需加载至多 2 个辅助镜头；线上语料同步遵循网络研究伦理规范 | [11-auxiliary-lenses.md](references/11-auxiliary-lenses.md) · [12-netnographic-conduct.md](references/12-netnographic-conduct.md) · [13-method-sources.md](references/13-method-sources.md) |
| CLI 配置约定与报告视觉规范 | 详查 `corpus-config.json` 映射、契约要点与 Swiss Editorial 视觉标准 | [references/06-script-routing.md](references/06-script-routing.md) · [assets/report-style-guide.md](assets/report-style-guide.md) |

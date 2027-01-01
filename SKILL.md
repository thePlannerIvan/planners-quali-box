---
name: planners-quali-box
description: 定性分析工具箱，面向社媒评论、访谈、开放题与品牌内容：先体检语料并在对话确认分析方案，按 8+1 品牌/归纳方法取证，单源生成一致的 Markdown 与离线 HTML 报告。
---

# Planners Quali Box

> 来源：阿祖不看 TVC · [demyth.info](https://demyth.info) · `Lawyif@163.com`。保留 Skill 的来源识别；最终客户交付物的署名按项目约定处理。

术语见 [GLOSSARY.md](GLOSSARY.md)。本 Skill 以**文本语义与原音语境**为证据单位；可计算指标分析归 `planners-quanti-box`。混合研究以统一`记录标识（record_id）`主键的不可变`分析底表（Analysis Dataset）`（`analysis-dataset.jsonl`）与已核验原音证据，经`可继承的分析结果（verified_analysis）`与定量箱及下游双向衔接。

## 目标与判据（OKR）

- **目标（Objective）**：从异质文本材料中匹配业务问题与证据条件，经`单源编译（Single-source render）`交付可回溯至原始`逻辑记录（Logical Record）`、带`独立来源支持（Independent Source Support）`与显式`反证（Counter-evidence）`的定性分析报告。
- **可观察判据（Key Results）**：
  - **体检先行与纯对话`方案确认（Plan Sign-off）`**：抽读异质样本厘清结构与边界，在对话中对齐主方法与不可回答范围并获真实批准，确认范围以一句话写入报告。
  - **溯源入库与可控立证**：按原生格式解析`逻辑记录（Logical Record）`（脏导出经`修复溯源（Repaired Lineage）`保留原始 `source`），分离`说话者身份置信（identity_status）`与`证据角色（evidence_role）`，每条正式主张具备独立来源、反证与匹配证据边界，且不以无原件摘要立证。
  - **瑞士纸白渐进交付与门禁放行**：一次编译全展开 Markdown 与`渐进折叠（Progressive Disclosure）`离线 HTML（含`方法专用结构图`、左侧轻量纸白目录与防遮挡水印），通过机械门禁、无头视觉烟测与截图目检，自动登记`可继承的分析结果（verified_analysis）`并打开交付。

## 工具（Tools）

`<Q>` 为本 Skill 根目录；主 CLI 为 `node "<Q>/scripts/quali.mjs"`（纯 Node ESM，零重型 ML 依赖，完整参数与 Schema 见各子命令 `--help`）：

| 命令 | 用途与输入 | 调用时机（Seam） | 结果消费 |
|---|---|---|---|
| `node "<Q>/scripts/quali.mjs" ingest <corpus-config.json \| --from-quanti-analysis <quanti-dir>> <out-dir>` | 规范化 CSV/TSV/JSON/JSONL/Excel（支持 `repaired_from` `修复溯源（Repaired Lineage）`），或反向承接上游定量`分析底表`并按 `--where` 声明式切片入库，生成稳定 `record_id` 语料与`来源台账（Source Index）` | 步骤 2 入库建台账 | 消费 `normalized-corpus.jsonl` 与 `source-index.json`（自动跳过 `unread`/`excluded`，切片自动锁 `partial` 与盲区） |
| `node "<Q>/scripts/quali.mjs" corpus <profile\|sample\|search\|group\|prepack\|expand\|aggregate> ...` | 语料体检、抽样、检索、归组、`prepack` 预打包粗聚类、`expand` 100% 展开回写不可变`分析底表（Analysis Dataset）`与多维语义聚合 | 步骤 2–3 校准、编码与汇总 | `prepack/expand` 产出 `cluster-audit.md` 与 `analysis-dataset.jsonl`；`aggregate` 确定性生成 `metrics-ledger.json` |
| `node "<Q>/scripts/quali.mjs" render <run-dir>` | 消费 `report-spec.json` 与三份核心清单，同步编译全展开 `report.md` 与瑞士纸白渐进折叠 `report.html` | 步骤 4 编译或返修重编 | 产出双格式成稿、`方法专用结构图`与左侧轻量目录（正文仅留短代号，定位符、全量附表与上游定量指标溯源入折叠区） |
| `node "<Q>/scripts/quali.mjs" check <run-dir>` | 统一`门禁（Gate）`：来源与 `repaired_from` 溯源、底表原始列不可变、逐字回溯、独立来源、反证、绑定指标与 `upstream_metric_refs` 隔离核验、反向全量数字扫描及双格式同源闭环 | 步骤 4 编译后、交付前 | 退出码 `0` 方可交付，并自动登记`可继承的分析结果（verified_analysis）` |
| `node "<Q>/scripts/quali.mjs" visual-smoke <report.html> [out-dir]` | 单次无头 Chromium 验 1440×900 纸白首屏、左侧轻目录、`<details>` 折展、水印零重叠、方法主图、390px 移动端、打印 PDF 与零控制台错误 | 步骤 4 `check` 通过后 | 消费 `report-review.json` 与截图做目检，发现异常即修源重编 |

## 执行路线（Playbook）

### 入口分流与中途重入（Mid-stream resumption）

- **从原始材料起步** → 执行步骤 1（轻量`数据体检`与纯对话`方案确认（Plan Sign-off）`），获真实确认后再推进后续步骤。
- **承接上游 `planners-quanti-box` 已验证分析（`Quanti → Quali` 解释性深挖或往返钻取）** → 先在步骤 1 对齐目标分群与主方法，步骤 2 改以 `quali.mjs ingest --from-quanti-analysis <quanti-dir> <out-dir>`（按需配 `--where` 切片）原样继承 `record_id`、定量衍生列与盲区，成稿引用定量基准数字时声明 `upstream_metric_refs`（契约见 [references/06-script-routing.md](references/06-script-routing.md) 与 [references/stages.md](references/stages.md)）。
- **已有规范化语料或`分析底表（Analysis Dataset）`（`analysis-dataset.jsonl`）** → 跳过重复入库，直接从 `corpus` 检索/编码/聚合或步骤 3 续接。
- **已有 `report-spec.json` 需增改，或交付后收到外部 `planners-annotate` `网页批注（Artifact Annotation）`** → 回写 `report-spec.json`（或上游清单），重跑 `render` → `check` → `visual-smoke`，保持 MD 与 HTML 绝对同源。

### 四步执行主线（详规见 [references/stages.md](references/stages.md)）

1. **`数据体检`与`方案确认（Plan Sign-off）`**（阶段 0）：按原生格式抽读异质样本（起始 6–12 条，按需扩展），识别结构破损与覆盖缺口，分离逻辑记录、`identity_status` 与 `evidence_role`；按「问题适配 × 证据适配」推荐 1 个主方法（默认 0 个、至多 2 个辅助镜头），在对话中亮明方案与不可回答边界后**暂停等待用户明确确认**。
   - **完成判据**：用户明确批准研究范围、主方法与边界（证据不足时提前对齐`按证据强度限定结论`口径），写入 `corpus-profile.md`。
2. **入库、校准与语料编码**（阶段 1–2）：按 [references/06-script-routing.md](references/06-script-routing.md) 写 `corpus-config.json` 并运行 `quali.mjs ingest`（脏导出需清洗时配置 `repaired_from` 锁定未改动原件与 `repair-log.md`）；先做异质小样本编码本校准（同步定义主主题与多维结构化语义列）：`<=300` 条小语料直编，`>300` 条按 [references/stages.md](references/stages.md) 走四段式`聚类审计编码（Cluster-Audited Coding）`（`prepack` → 旗舰 `cluster-audit.md` 纯度审验与分流 → 30–50 行复核 → `expand` 100% 展开回写不可变 `analysis-dataset.jsonl`），再以 `corpus aggregate` 确定性生成 `metrics-ledger.json`。
   - **完成判据**：全部逻辑记录具稳定 `record_id` 且 100% 保留于底表；非全量来源均已分离 `read_scope` 与 `gap_scope` 写入 `source-index.json`（`source-index/4.0.0`）。
3. **方法专用推理与 9 项逆向审计**（阶段 3–4）：仅加载已确认的主方法参考（线上场域加读 [references/12-netnographic-conduct.md](references/12-netnographic-conduct.md)），建立 `evidence-index.json`、`claim-ledger.json` 与 `metrics-ledger.json`；按 [references/stages.md](references/stages.md) 阶段 4 逐条执行 9 项语义逆向审计（逐字回溯、独立来源、反证或检索留痕、强推断与因果动词校准、方法命名一致）。
   - **完成判据**：三份核心清单引用闭环，9 项语义逆向审计全部通过，未达标主张已降信、改写为假设或移除。
4. **`单源编译（Single-source render）`、`门禁（Gate）`与视觉目检交付**（阶段 5–6）：按 [assets/report-style-guide.md](assets/report-style-guide.md) 编写遵循观察性短题纪律与`正文可读性规范`的纯结构化 `report-spec.json`，依次运行 `quali.mjs render` → `check` → `visual-smoke`；目检桌面 1440×900 纸白首屏、左侧轻目录、折展态、方法主图、水印安全边距、390px 移动端与打印 PDF 零异常后，在本地浏览器打开 `report.html` 交付。
   - **完成判据**：`check` 与 `visual-smoke` 退出码均为 `0`，截图目检零缺陷，双格式同源一致且已打开交付。

### 核心证据与出版表达准则

- **逻辑记录、血统与底表不变量**：以原生格式逻辑记录为唯一计数单位，分离 `actor_identity`、`identity_status` 与 `evidence_role`；正式结论仅基于 `source` / `verified_derived`，底表原始列只增不毁且编码展开 100% 还原全部 `record_id`。
- **两档认识论分层**：8+1 主方法区分为`实证诊断型透镜（Diagnostic Lenses）`（忠实还原语料语境，缺证即`按证据强度限定结论`）与`策略激发型透镜（Generative Lenses）`（保留结构张力倒逼锋芒，通过 `claim_nature` 在 MD/HTML 以克制标签显式区分`语料实证`与`激发性假说`）。
- **观察性短题与`渐进折叠（Progressive Disclosure）`**：按 [assets/report-style-guide.md](assets/report-style-guide.md) 保持空间层级、短结论链、3 秒入口与图文不复读，锁定观察性动词（`呈现 / 集中于 / 伴随 / 指向`）并隔离因果说服动词；正文仅用干净短代号（`[E01]`），HTML 主栏内联 1–2 条精选原音，其余佐证、反证检索、完整汇总表与定位符默认折叠，Markdown 保持 100% 全展开。
- **`方法专用结构图`与产物洁净**：8+1 套主方法与可叠加 `cep_map`（`品类入口图谱（CEP 7W Map）`）各编专属瑞士纸白无框 SVG 结构图（单点低饱和深朱红 `#AE3A28` 焦点色），全部运行产物写入当次任务输出目录。

## 按需调用（8+1 主方法与参考）

| 场景 / 推荐主方法 | 档位、最低证据条件与`按证据强度限定结论` | 参考文档 |
|---|---|---|
| **通用归纳主题分析**（开放题、NPS、客服/差评、Gioia 三阶归纳默认路线） | **实证诊断型** · 逻辑文本记录与背景字段；缺语境深度时限定为表层话题归类 | [references/14-inductive-thematic.md](references/14-inductive-thematic.md) |
| **消费任务与价值链**（JTBD 情境—任务—结果、切换四力与 `A→C[→V]` 链） | **实证诊断型** · 场景、行动、结果与原因；缺高阶价值时诚实止步 `A→C`，区别于 Laddering | [references/08-jobs-value-chain.md](references/08-jobs-value-chain.md) |
| **品牌关系**（关系演变时间轴、Fournier 十五形态与非评分 BRQ 六构面） | **实证诊断型** · 第一人称经历或纵向事件；逐构面定性且无综合总分，缺历史限定为信号 | [references/09-brand-relationship.md](references/09-brand-relationship.md) |
| **品牌社群**（成员互链结构与三标志验证） | **实证诊断型** · 成员—成员回复链与互动语境；平铺好评限定为早期信号或共同偏好 | [references/10-brand-community.md](references/10-brand-community.md) |
| **NeedScope 情感定位**（品牌二维六区情感空间与意图—感知差距） | **实证诊断型** · 品牌情感体验表达；无外部 Brief 时免填目标位，标示不确定环且区别于常模 | [references/02-needscope.md](references/02-needscope.md) · [07](references/07-needscope-sources.md) |
| **Ogilvy 消费者洞察**（深层动机、人性真相与文化张力） | **策略激发型** · 具语境消费者表达；保留 L3/L4 张力倒逼，缺品牌承诺时止步 L2/L3 | [references/01-ogilvy.md](references/01-ogilvy.md) |
| **TBWA 品类颠覆**（跨品牌真品类惯例、疲劳信号与颠覆 Fine Line） | **策略激发型** · 跨品牌/跨来源复现的惯例与疲劳；单品牌执行短板限定为运营修复诊断 | [references/04-tbwa.md](references/04-tbwa.md) |
| **GWTB 沟通策略**（单品牌四格板或 2–8 品牌并排对照矩阵） | **策略激发型** · 可核验官方传播与受众证据；缺正文或官方身份时限定为推断/标题层 | [references/03-gwtb.md](references/03-gwtb.md) |
| **文化符号与趋势推演**（`levi-strauss` · 二元转换、RDE 演进与 Greimas 四极） | **策略激发型** · 跨来源复现的两极对立与演进代码；不足时止于候选对立结构 | [references/05-levistrauss.md](references/05-levistrauss.md) |
| 完整分阶段细则与四段式`聚类审计编码` | 查阅早停边界、`<=300` vs `>300` 分流与 30–50 行复核、9 项逆向审计与批注返修 | [references/stages.md](references/stages.md) |
| CEP 7W 辅助镜头、双向跨箱交接、线上伦理与一手文献 | 按需叠加 `cep_map` 7W 图谱、`Quali ⇄ Quanti` 双向`分析底表`交接、网络伦理与学术出处 | [11-auxiliary-lenses.md](references/11-auxiliary-lenses.md) · [12-netnographic-conduct.md](references/12-netnographic-conduct.md) · [13-method-sources.md](references/13-method-sources.md) |
| `repaired_from`、定量反向入箱、底表与视觉规范 | 详查`修复溯源`、`--from-quanti-analysis`/`--where` 与 `upstream_metric_refs` 契约、`prepack/expand` 路由及观察性短题写法 | [references/06-script-routing.md](references/06-script-routing.md) · [assets/report-style-guide.md](assets/report-style-guide.md) |

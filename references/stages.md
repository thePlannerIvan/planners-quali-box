# 定性分析分阶段执行指南

本文档整合从`数据体检`与`方案确认（Plan Sign-off）`到`聚类审计编码（Cluster-Audited Coding）`、`单源编译（Single-source render）`、交付与复盘的完整阶段细则；命令中 `<Q>` 为本 Skill 根目录，CLI 子命令细节、`repaired_from` 配置与底表契约另见 [references/06-script-routing.md](06-script-routing.md)，报告视觉与观察性短题规范见 [assets/report-style-guide.md](../assets/report-style-guide.md)。

---

## 阶段 0：数据体检、路由推荐与方案确认（Plan Sign-off）

### 目标与早停边界

先弄清研究对象、决策用途、材料产生方式、原生格式如何定义`逻辑记录（Logical Record）`及每类材料能证明什么，再提出方法建议并请用户确认。阶段 0 是低成本决策点，一旦足以回答以下五项即写入 `corpus-profile.md`、在对话中提交方案并停下等待真实确认：

- 数据由哪些文件/工作表与逻辑记录构成（含是否存在需经`修复溯源（Repaired Lineage）`清洗的结构破损）；
- 分析单位、`证据角色（evidence_role）`及主要覆盖缺口是什么；
- 哪一个主方法同时满足问题与证据条件；
- 该方法能得到什么、不能得到什么；
- 哪些范围或假设需要用户确认。

确认前保持轻量抽查；无法精确取得记录数时直接报告可验证的文件数、估算口径和未知项，待确认后再执行全量入库、编码与成稿。

### 执行动作

1. **异质抽读**：读取用户问题、原始文件字段与覆盖典型/边界/异常的少量真实文本（通常 6–12 条起步；仅当结构、对象或证据角色冲突会改变路由时再扩样并记录扩样原因）。
2. **原生格式解析逻辑记录**：CSV/TSV 遵守引号与内嵌换行，Excel 按工作表与单元格，JSON 按对象结构，文档按可回查段落或问答轮次；物理行、分页和视觉换行仅作定位。仅在解析器失败、字段错位、多帖拼接重复表头或结构不变量受损时判定为脏导出：制定可复现清洗脚本与 `repair-log.md` 计划，在阶段 1 通过 `repaired_from` 挂链入库，绝不原地覆写脏原件。
3. **盘点分析单位与语料边界**：明确分析单位（笔记、评论、搜索词、账号、品牌、开放题回答、访谈轮次、时间片或文档段落），记录平台/机构、采集方式与日期、覆盖期、有效记录数、去重风险与未知信息。
4. **分离身份与证据职责**：把 `actor_identity`（谁在说）、`identity_status`（`verified` / `inferred` / `unknown`）与 `evidence_role`（在当前问题中能证明什么）分开登记；仅凭语气、昵称或标签推断的身份保持 `inferred` 或 `unknown`。
5. **路由推荐**：同时比较候选方法的问题适配、最低证据条件与推断距离，推荐 **1 个主方法**。默认不加辅助镜头；仅当某个局部问题会改变决策且主方法无法覆盖时增加 1 个（至多 2 个，每个独立改变一项判断或验证动作）。存在多个独立主问题时分别产出独立分析，各自保持清晰的单一方法结构。
6. **对象冲突澄清**：问题对象与材料语义冲突时展示冲突并请用户澄清一次；未获回复前标为工作假设。
7. **对话提交方案并等待确认**：向用户给出明确推荐（含数据结构、推荐主方法及理由、辅助镜头及其作用、方法步骤、预期可得信息、不可回答项与待确认范围），暂停等待真实回复。收到回复后，在 `corpus-profile.md` 与后续 `report-spec.json` 的 `executive.confirmation_scope` 用一句话记录已确认范围；若用户调整目标或方法，更新方案并再次确认。

### 完成标准

- 清楚说明每份语料如何进入样本及缺失内容，记录数来自原生格式解析。
- 事实、工作假设与用户决定严格区分；推断身份与确证身份严格区分。
- 已在对话中完成`方案确认（Plan Sign-off）`并取得用户明确确认。

---

## 阶段 1–2：入库、证据单位、小样本校准与四段式聚类审计编码

### 前置条件

在用户对话确认分析方案后进入本阶段；若承接上游 `planners-quanti-box` 已验证分析开展解释性深挖或往返钻取，在阶段 1 直接改走 `quali.mjs ingest --from-quanti-analysis` 反向入箱；若携带已有规范化语料或`分析底表（Analysis Dataset）`中途重入，核对既有 `normalized-corpus.jsonl`、`analysis-dataset.jsonl`（向后兼容存量 `coded-corpus.jsonl`）与 `source-index.json` 的覆盖与缺口即可续接。

### 阶段 1：研究设计与入库规范化

1. **明确问题与分层**：定义主问题、辅问题、核心概念、排除范围、预期决策，以及覆盖品牌、角色、时间、互动层级与少数信号的抽样分层。
2. **运行入库建台账（含脏导出`修复溯源（Repaired Lineage）`）**：编写最小 `corpus-config.json`（见 [references/06-script-routing.md](06-script-routing.md)），执行 `node "<Q>/scripts/quali.mjs" ingest corpus-config.json WORK_DIR`，生成带稳定 `record_id`（与文件级 `source_id` 分离）的 `normalized-corpus.jsonl` 及经 `planners-fact-check` 校验的`来源台账（Source Index）`（`source-index.json`，契约 `source-index/4.0.0`）。
   - 若原始导出存在结构破损，先运行确定性修复脚本产出工作文件与 `repair-log.md`（记录增删行号、去重块映射与逐行还原规则），并在 `corpus-config.json` 中配置 `repaired_from: { path, script, log, summary }`：未改动原件保持在 `origin` 中作为 `source` 并记录原件 SHA-256，绝不标为 `excluded`。
   - **上游定量反向入箱与声明式切片（`Quanti → Quali` / 往返钻取）**：承接上游 `planners-quanti-box` 运行目录时，改走 `quali.mjs ingest --from-quanti-analysis <quanti-run-dir> WORK_DIR`（支持可重复 `--where` 切片；完整参数、哈希/血统校验与 `exploratory_upstream_segment` 盲区透传规则见 [references/06-script-routing.md](06-script-routing.md) 与 `ingest --help`）。切片自动锁 `partial` 与精确总分母盲区，往返钻取写出全新的不可变 `analysis-dataset.jsonl`，绝不覆写任何前轮快照。
   - 若通过常规 `corpus-config.json` 承接已带 `record_id` 的`分析底表（Analysis Dataset）`，原样继承既有 `record_id` 与全部原始列/上游派生列。
3. **登记盲区与处理可读介质**：覆盖状态非 `full` 的来源在 `blind_spots` 中逐条说明缺口区间、原因与潜在影响；遇到 PDF / 扫描件 / 旧版 Office 等二进制格式时先安装并尝试抽取工具（如 `pypdf`、`poppler`），把所用工具写入 `audit_layer.method`，确认无法抽取后再登记盲区并说明已尝试手段。
4. **锁定证据职责与独立性**：为每条可引用材料分别标注 `actor_identity`、`identity_status` 与明确分配的 `evidence_role`；界定支持、反驳、限制条件及假设降级规则。正式主张默认由至少两条不同发声主体或独立语境的证据共同支撑（同一帖重复评论、转载、模板话术与同一传播链归为单源）。
5. **前置按证据强度限定结论**：材料条件未达方法完整准入标准时，在设计期即锁定降级诊断层级与名称；线上场域按 [references/12-netnographic-conduct.md](12-netnographic-conduct.md) 登记场域、算法选择、伦理与匿名边界。任务/价值链区分个体链与聚合假设；品牌关系用 `corpus group --by actor` 保留事件时间线；品牌社群用 `corpus group --by thread` 保留成员回复链。
6. **按需对齐边界**：仅当两种合理边界会实质改变结论时向用户展示纳入/排除差异并请其选择。

### 阶段 2：小样本校准与四段式`聚类审计编码（Cluster-Audited Coding）`分流

需要对语料执行主题分类、多维语义标注或跨品牌/时期/平台映射框架时执行本阶段（极小样本纯细读可在记录理由后跳过）：

#### A. 异质小样本编码本校准（所有规模必做）

1. 用 `quali.mjs corpus sample` 抽取覆盖典型、高值、低信号、少数、矛盾与边界案例的异质样本。
2. 起草并校准 `codebook.md`：除主主题（`code` 或 `codes[]`）外，按研究问题同步定义并校准可复用于下游定量的**多维结构化语义列**（如 `sentiment`、`brand_stance`、`brand_stance_explicit`、`intent`、`entities`、`models`、`competitors`、`friction_tags`）；每项写清定义、纳入标准、排除标准、混淆对、证据例与反例（重点核对 job vs solution、attribute vs consequence vs value、当前情绪 vs 关系历史、共同偏好 vs 结构化社群、字面表达 vs 隐喻、品牌 cue vs 已验证区别性资产）。
3. 按实际执行条件选择校准模式并在 `calibration.md` 如实记录：
   - **单 Agent 边界复判**：隐藏初判标签，第二遍只对照定义与原文复判易混淆边界，记录改判与仍不确定项（如实称为单 Agent 边界复判）。
   - **多编码者独立编码**：两名以上执行者在彼此不可见时编码同一校准样本再比对分歧，仅此模式称为独立编码并可在适用时报告一致性。
4. 修订定义并重测不稳定边界，直到主要分歧可解释，或将相关分析明确限定为探索性归类；真实多义保留多标签记录。

#### B. 按语料规模路由编码管线（`<=300` 直编 vs `>300` 四段式`聚类审计编码`）

- **小规模语料（`<=300` 条逻辑记录）**：直接按已校准 `codebook.md` 执行全量语义编码，写出不可变 `analysis-dataset.jsonl`（保留全部原始列与稳定 `record_id`）。
- **中大规模语料（`>300` 条逻辑记录）**：执行零重型 ML 依赖的四段式`聚类审计编码（Cluster-Audited Coding）`，杜绝盲目全量拆片消耗上下文或未经审验的自动黑盒贴标：
  1. **Step 1–2（确定性预打包与轻量粗聚类，0 Token）**：运行 `node "<Q>/scripts/quali.mjs" corpus prepack <normalized-corpus.jsonl> --out-dir <prepack-dir>`（有明确实体/型号/竞品词表时附 `--entity-dict`）。工具确定性完成精确文本去重（写出无损 `unit-map.json`）、纯符号/空文本噪音标记（绝不删行）及纯原生 2–3gram TF-IDF 粗聚类，产出按簇排序的 `unique-units.jsonl`、`clusters.json`（含各簇中心代表样本与低相似度边界样本）及 `cluster-audit.md` 审验脚手架。
  2. **Step 3（旗舰模型纯度审验与显式分流）**：旗舰模型审阅 `clusters.json` 各簇 Top 特征词、代表样本与边界样本，在 `cluster-audit.md` 记录纯度 verdict 并逐簇指定编码路线：
     - **`cluster_assign`（高纯度同质簇）**：按簇统一赋码，并对簇内强制执行 **15% 行级抽审**（发现异质样本以 `record_id` 或 `unit_id` 覆盖纠偏，若误判超阈则整簇转入 `fast_batch`）；
     - **`fast_batch`（语义混杂/多义簇）**：按簇排序消费 `unique-units.jsonl` 批喂快模型执行单次多维语义编码；
     - **`sampled`（超大规模语料 `>3,000` 条）**：执行分层抽样编码，在 `source-index.json` 显式标记 `coverage.status = "sampled"` 并分离 `read_scope` 与 `gap_scope`；展开回写时传 `corpus expand --allow-uncoded` 保留 100% 原始行而不删行。
  3. **Step 4（旗舰模型终审与 100% 全行展开不变量）**：所有经 `cluster_assign` 或 `fast_batch` 产出的结果，须由旗舰模型独立抽检 **30–50 条** 跨簇边界、冲突与随机行并在 `calibration.md` / `cluster-audit.md` 记录抽审结论（未达标时回退精细重编或将对应维度降级为探索性归类）。随后运行 `node "<Q>/scripts/quali.mjs" corpus expand <normalized-corpus.jsonl> --unit-map <prepack-dir> --coded <coded...> --out <run-dir>/analysis-dataset.jsonl`，将编码 **100% 无损展开还原回每一条原始 `record_id`**（合并优先级 `record_id > unit_id > cluster_id`），保证行数、主键顺序与原始列零改动、下游定量分母零扭曲。

### 完成标准

- 任一 `record_id` 均可经 `normalized-corpus.jsonl`、`analysis-dataset.jsonl` 与 `source-index.json` 回到原始语境；非全量来源均已分离 `read_scope` / `gap_scope` 并写入 `blind_spots`。
- 校准模式命名与实际执行强度一致；若走`聚类审计编码（Cluster-Audited Coding）`，已完成 `cluster-audit.md` 纯度审验、30–50 行独立复核与 100% 全行展开回写。

---

## 阶段 3–4：方法专用全量分析与主张逆向审计

### 阶段 3：方法专用推理

1. **按需加载参考**：完整读取已确认的唯一主方法参考文档；仅在方案已确认时读取 [references/11-auxiliary-lenses.md](11-auxiliary-lenses.md)；线上场域同步读取 [references/12-netnographic-conduct.md](12-netnographic-conduct.md)。
2. **方法专用处理与多维聚合**：用 `quali.mjs corpus <profile|sample|search|group|aggregate>` 完成大语料检索、分层抽样、时间线/回复链归组与不可变`分析底表（Analysis Dataset）`聚合（支持 `--by`、`--cross` 与 `--dims` 一次输出主主题及多维语义列分布至 `metrics-ledger.json`；向下兼容存量 `coded-corpus.jsonl`），按「一次入库 → 校准与可控编码 → 对高相关、冲突、异常与反证深读」推进。
3. **保留低频高解释力信号**：低频信号升级为核心解释前，核验独立来源、跨语境复现、主问题相关性与竞争解释；证据尚浅时标为假设、次级信号或监测方向。
4. **辅助镜头验效**：每条辅助镜头发现标明所深化的主方法主张；仅保留真正改变解释或验证动作的结果。
5. **形成候选主张**：逐项对照主方法文档的专属 Gate，检查方法命名与实际程序严格相符（例如无追问轨迹称文本重建价值链假设，普通隐喻称隐喻与符号表达分析，导出内容称在线内容定性分析，品牌 cue 称区别性资产候选）。

### 阶段 4：主张与证据逆向审计

将候选解释视为待证伪主张，从主张逆向回到证据、反证与规范语料，建立三份核心清单：

- **`evidence-index.json`**（契约 `contracts/evidence-index.schema.json`）：保持稳定定位器与规范化原文或可机械回查的连续节选；隐私脱敏时填 `redaction_note` 并保留足够连续原文。
- **`claim-ledger.json`**（契约 `contracts/claim-ledger.schema.json`）：`confidence` 取值 `高` / `中` / `低`，具体依据与适用范围写入 `confidence_reason` 与 `boundary`；支持可选 `claim_nature`（`empirical` 语料实证，省略时默认；`generative_hypothesis` 激发性假说，供策略激发型透镜显式标注高阶张力与趋势推演假说）；正式主张配至少两条独立支持证据（天然单源语料显式设 `single_source_downgrade: true` 并降信）。
- **`metrics-ledger.json`**（契约 `contracts/metrics-ledger.schema.json`）：经 `quali.mjs corpus aggregate` 从 `analysis-dataset.jsonl`（向后兼容 `coded-corpus.jsonl`）确定性生成，区分 `kind: "ratio"`（带互斥 `partition_id`）与 `kind: "scalar"`。台账保留完整聚合与交叉表供审计与折叠展示，报告正文仅按需绑定核心指标至 `report-spec.json` 的 `metric_refs` 与结构图槽位，无需把辅助备份指标强行写入正文。

按以下顺序完成语义逆向审计（语义成立由本阶段核查决定，机械校验在阶段 5 统一运行）：

1. 主张是一句可反驳的观察性判断，而非主题名词堆砌。
2. 每条支持与反证通过 `record_id / source_id / dataset_id / locator` 准确回到 `normalized-corpus.jsonl`，节选可在原文中顺序定位。
3. 每条证据的 `evidence_role` 合法支撑该主张，`identity_status` 如实区分 `verified` / `inferred` / `unknown`。
4. 主动检查低互动、被过滤或少数样本中的相反解释，并写入 `counter_ids`（确无反例时详写 `counter_search_note`）。
5. 置信度由覆盖度、独立性、一致性与推断距离综合决定。
6. 正文出现的全部数字均来自 `metrics-ledger.json`（算式与互斥分区可复算）或 `report-spec.json` 的 `upstream_metric_refs` 显式绑定（防 `unregistered_report_number`，契约见 [references/06-script-routing.md](06-script-routing.md)）。
7. 报告中的「用户确认 / 已批准」全部对应真实用户消息；未确认事项标为工作假设。
8. **强推断词与因果动词语义扫描**：核查「多数、主流、最大、最重要、真正、唯一、驱动、导致、决定、证明、已验证、最高优先」等越界措辞：缺全集或因果实验证据时，严格改写为观察性动词与范围限定表达（「在已读样本中呈现 / 集中于 / 伴随 / 指向 / 表现为 / 更常见 / 优先试点 / 待验证假设」）。
9. 方法身份与实际证据强度完全一致；语义审计未通过的主张及时降信、改写为假设或移除。

---

## 阶段 5–6：单源编译、门禁验收与交付复盘

### 阶段 5：编译、门禁与视觉自检

1. **组装纯结构化 `report-spec.json`**：遵循 `contracts/report-spec.schema.json` 与 [assets/report-style-guide.md](../assets/report-style-guide.md) 的观察性短题与`渐进折叠（Progressive Disclosure）`规范：先写结论摘要（1 句短回答、3–5 条单句结论、1–3 条单句建议、整体置信度、一行决策边界与一句话确认范围），再填数据来源、对应主方法的 `method_visual` 字段、可选 `cep_map`（Romaniuk 7W `品类入口图谱（CEP 7W Map）`）、`claim_refs`、正文核心绑定的 `metric_refs`、按需引用的 `upstream_metric_refs`（格式见 [references/06-script-routing.md](06-script-routing.md)）与附录。全字段保持纯文本结构，遵循`正文可读性规范`（正文仅用 `[E01]`、`[E02]` 等干净短代号），正文提炼机制与边界而不与结构图复读。
2. **执行`单源编译（Single-source render）`**：运行 `node "<Q>/scripts/quali.mjs" render <run-dir>`，一次生成内容同源的 `report.md`（100% 全量展开）与瑞士纸白离线单文件 `report.html`（含纸白首屏、桌面左侧轻量常驻目录、对应主方法的`方法专用结构图`、合并主张卡与 `<details>` 渐进折叠区、`<meta name="artifact-version">` 与防遮挡署名水印；`upstream_metric_refs` 溯源表渲染规则见 [references/06-script-routing.md](06-script-routing.md)）。
3. **通过`门禁（Gate）`并登记交接**：运行 `node "<Q>/scripts/quali.mjs" check <run-dir>`（源文件就地存在时推荐加 `--strict-files`），一次性校验来源台账与 `repaired_from` 哈希、底表原始列不可变、非 `unverified_summary` 支撑、逐字回溯、独立来源、反证、指标复算与 `upstream_metric_refs` 隔离核验（反向全扫 `unregistered_report_number`，放行四位分子比例）及双格式确定性重编闭环；退出码 `0` 时自动写出 `verified-analysis.json`（优先挂链 `analysis-dataset.jsonl`）并登记至 `source-index.json` 的`可继承的分析结果（verified_analysis）`（上游全为合格来源时签发 `verified_derived`）。如有报错，修正源清单或 `report-spec.json` 后重跑 `render` → `check`。
4. **单次无头 Chromium 视觉自检**：运行 `node "<Q>/scripts/quali.mjs" visual-smoke <run-dir>/report.html <run-dir>/visual-smoke`，校验 1440×900 纸白首屏（见一句核心答案与 ≥3 条短结论）、左侧轻量纸白目录零遮挡且可点击跳转、`<details>` 默认折叠且点击展开、署名水印与正文/页脚零重叠、方法主图清晰无裁切、390px 移动端目录折叠且零横向溢出、打印 PDF 清洁及零控制台错误；目检生成截图，发现异常即修正源数据再复核。
5. **打开交付与交付后`网页批注（Artifact Annotation）`返修**：全部检查通过后在本地浏览器直接打开 `report.html`。若用户交付后按需通过外部 `planners-annotate`提交网页批注修改，回写 `report-spec.json`（或上游清单）后重新运行 `render` → `check` → `visual-smoke`，保持 Markdown 与 HTML 永久同源。

用户主动请求批注时，在 `planners-annotate` 目录运行 `node scripts/annotate.mjs --entry <报告.html> --json`，按其指引打开副本。缺少组件时提示 `npx skills add thePlannerIvan/planners-annotate` 和 `npx skills add thePlannerIvan/planners-review-core`。分析和静态阅读均无需安装。

### 阶段 6：交付边界与学习沉淀

1. 交付双格式报告、不可变 `analysis-dataset.jsonl`（如有编码）、必要基础清单与未决问题，明确区分正式结论与阶段性诊断。
2. 复盘问题来源层级（语料/收集情境、研究设计、方法知识、执行操作、脚本或报告表达）：单项目口径与偏好留在项目文件内；跨两个独立案例复现的操作经验再评估沉淀，涉及方法定义或理论边界的修改须提供权威文献依据并经用户确认。
3. 运行记录保持简洁（仅记阶段、关键产物、错误与实际修复）；确认的缺陷优先沉淀为回归测试用例。

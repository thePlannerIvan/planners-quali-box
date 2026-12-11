---
status: accepted
date: 2026-12-11
---

# 脏数据修复溯源、双向分析底表快照契约与可控聚类审计编码

## Context

首轮千条级真实社媒评论全量实盘压测（1,501 条含多帖拼接重复表头、错列、跨行换行与整块重复的脏导出语料）与双向混合研究领域复盘暴露出定性分析箱在「数据入箱」「跨箱数据载体」与「中大规模语料编码」三处上游架构缺口：

1. **脏原始导出清洗缺少官方血统位置**：真实业务语料常存在无法被标准分隔符解析器直接读取的脏格式。若直接把清洗脚本产出的中间文件登记为原始 `source` 并把未改动原件标为 `excluded`，既破坏回源审计，也违背 `source-index/3.0.0` 禁止 `excluded` 进入证据链的红线；但若为此增设第四级 `来源等级（Provenance）` 枚举，又会打碎刚收敛的三值血统心智模型。
2. **旧「编码语料（`coded-corpus`）」概念过于单向，阻塞 `Quanti → Quali` 与往返钻取**：原模型把 `coded-corpus.jsonl` 视为定性做完单向喂给定量的副产物，导致两条高价值路径缺失——一是「先定量算互动分层/NPS 分群找异常 → 后交定性深挖 Why」的解释顺序路径（`Quanti → Quali`）；二是「定性编码 → 定量发现异常子群 → 回流定性换框架深挖」的往返钻取路径。同时双箱分别使用 `record_id` 与 `row_id` 造成主键分裂。
3. **纯子代理硬编码在中大规模语料上成本偏高**：对 1,500 条语料直接按 5 片并行派发旗舰语义编码子代理虽准确率高，但在缺乏去重压缩与粗聚类前置分层的情况下，大量重复短评与无信息噪音重复消耗高阶上下文与 Token。

## Decision

1. **通过 `repaired_from` 元数据实现 `修复溯源（Repaired Lineage）`，不新增第四级 `来源等级（Provenance）`**：
   - 保持 `source-index/3.0.0` 的三值 `来源等级（Provenance）`（`source` / `verified_derived` / `unverified_summary`）不变，复用其现有的 `origin` 与 `audit_layer` 分层。
   - 在 `ingest` 配置中新增可选的 `repaired_from: { path, script, log, summary }` 契约：未改动脏原件始终登记在 `origin` 中作为 `source`（保留原件 SHA-256，绝不标为 `excluded`），`audit_layer` 记录可复现清洗脚本路径/哈希与强制产出的 `repair-log.md`（须记录增删行号、去重块映射与逐行可还原规则）。
2. **以双向共享的「每轮不可变 `分析底表（Analysis Dataset）` 快照链」取代单向 `coded-corpus` 定位（不新增第三箱）**：
   - **单文件不可变快照链**：每次运行在各自运行目录产出本轮自包含的宽表快照 `analysis-dataset.jsonl`（对存量 `coded-corpus.jsonl` 保持兼容别名）；下游只读取上一轮快照、只增不毁地追加本轮新列并落盘新快照，绝不原地覆写上游文件，保障每轮 `SHA-256` 审计与 `verified-analysis.json` 验真零破坏。
   - **统一 `record_id` 主键与列只增不毁规则**：与 `planners-quanti-box` 统一使用 `record_id` 作为唯一记录级主键；导入上游 `分析底表` 时必须原样继承既有 `record_id` 与全部原始列及上游派生列。定性校准阶段同步定义并追加主主题 + 多维结构化语义列（`sentiment`、`brand_stance`、`entities`、`competitors`、`friction_tags`、`intent` 等），若下游需对上游定量箱曾产出的轻量 `exploratory` 标签作深度重校准，须写入新列或显式标明归属，绝不静默覆盖抹除前轮记录。
   - **对称支持 `Quanti → Quali` 反向接力（Wave 2 落地代码）**：`ingest` 规划支持 `--from-quanti-analysis <quanti-run-dir>`，原生继承上游定量箱回写的行级分群/分箱/异常列、`verified_derived` 血统与 `blind_spots[]`；若定性仅针对某个定量分群子集切片解码（如仅看 Top 5% 爆文群），强制标 `coverage.status = "partial"` 并自动写入 `gap_scope`；定性终检允许合法引用上游定量 `verified_analysis` 中的分群基准指标而不触发 `unregistered_report_number`。
3. **确立四段式可控 `聚类审计编码（Cluster-Audited Coding）` 管线（零重型 ML 依赖，含全行展开不变量）**：
   - **Step 1（确定性预打包，0 Token）**：新增确定性 `prepack` 预处理——精确文本去重（保留 `record_id` 组映射）、纯符号/无语义噪音过滤，以及可选高置信度实体词典预标记。
   - **Step 2（零重型依赖轻量粗聚类，0 Token）**：对去重后的唯一短文本采用纯原生轻量 2–3gram TF-IDF 粗聚类并抽取各簇代表样本与边界样本，不引入外部向量库或本地 Embedding 重依赖。
   - **Step 3（旗舰模型纯度审验与显式分流）**：旗舰模型直接审阅聚类结果与代表样本并产出 `cluster-audit.md`，随后显式路由：高纯度同质簇走「簇级定标 + 15% 行级抽审」；语义混杂簇走「按簇排序批喂快模型（`flash`）语义编码」；超大规模语料（`>3,000` 条）按分层抽样执行并显式声明 `sampled` 覆盖边界。
   - **Step 4（旗舰模型终审与全行回写不变量）**：所有非旗舰直编行须经旗舰模型执行 30–50 条跨簇边界、冲突与随机行独立复核（未过阈值自动回退精细重编或降级声明边界）；**关键硬不变量：`prepack` 去重仅用于省 Token 编码，落盘回 `分析底表（Analysis Dataset）` 时必须 100% 展开映射回每一条原始 `record_id`，绝不删行扭曲下游定量分母**。

## Considered Options

- **拆出独立前置「数据清洗/底表底座」第三箱（否决）**：违背定性与定量双箱各自独立开源、开箱即用的架构原则；单箱分析平白多绕一道前置箱摩擦过高，且徒增三仓同步维护负担。
- **项目根目录存一份共享底表供两箱原地覆写，或拆分为基础表 + 旁路列分片（否决）**：原地覆写会立刻破坏上一轮 `SHA-256` 验真；基础表加旁路分片使单文件不再自包含、迫使所有下游脚本先做 `record_id` 连接。每轮不可变宽表快照链以极小磁盘冗余换取零连接复杂度与 100% 审计不可变性。
- **在 `source-index/3.0.0` 新增第四级枚举 `repaired_source`（否决）**：清洗修复属于确定性格式还原而非独立证据血统等级；直接复用 `origin` + `audit_layer` 对全库零破坏。
- **引入本地 Embedding 模型或向量库执行聚类，或一律全量直调旗舰子代理（否决）**：前者引入重依赖与环境漂移，后者在中大规模语料上存在显著 Token 浪费；零重依赖 TF-IDF 粗聚类加旗舰模型 `cluster-audit.md` 审验与终审在成本与精度间更可控。

## Consequences

- **分两波实施落地**：
  - **Wave 1（核心契约与现有路径升级，随千条级真实评论实盘验收）**：落地 `repaired_from` 血统与 `repair-log.md` 核验、统一 `analysis-dataset.jsonl` 快照契约（兼容 `coded-corpus.jsonl`）与多维语义列、以及 `corpus prepack` 四段式聚类审计编码与全行展开还原。
  - **Wave 2（反向闭环，配合真实「指标+正文」混合表实盘验收）**：落地 `quali.mjs ingest --from-quanti-analysis`、定量分群切片 `partial` + `gap_scope` 自动登记，以及 `quali.mjs check` 对上游定量 `verified_analysis` 基准指标的合法引证核验。

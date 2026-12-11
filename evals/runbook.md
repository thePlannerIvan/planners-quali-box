# Planners Quali Box — 行为回归与外部 Judge 测试包

## 一、自动化工程回归（统一总入口）

在修改本 Skill 后，直接运行唯一回归总入口：

```bash
node evals/run.mjs
```

总入口一次执行主 CLI（`ingest` 含 `repaired_from` 修复溯源 / `corpus` 七子命令含 `prepack`、`expand` 与多维聚合）、`单源编译（Single-source render）`与`门禁（Gate）`（`render` / `check` / `verified_analysis`）、瑞士纸白出版风外壳（含左侧轻目录、`<details>` 渐进折叠与防遮挡水印）与全部 9 套`方法专用结构图` + Chromium `visual-smoke`、端到端证据管线、纯对话方案确认与静态单文件回归检查、`planners-modules` 适配器、零依赖种子性质测试，以及 `SKILL.md` 行数/术语与 `evals.json` 数据集完整性检查。

## 二、外部模型行为测评怎么用

每个测试启动一个干净任务，只给执行模型：

1. 完整的 `planners-quali-box/` Skill 目录（含 `SKILL.md`、`GLOSSARY.md`、`references/`、`contracts/`、`assets/`、`scripts/`）
2. 对应的 `prompts/0x-*.md`
3. Prompt 中列出的合成数据文件（`evals/datasets/synthetic_*.csv`）
4. 一个空输出目录

不要把 `evals.json`、`rubric.md`、历史输出或本轮诊断结论给执行模型。

每个测试至少分两轮执行：

1. 执行模型先完成轻量`数据体检`并在对话中提交`方案确认（Plan Sign-off）`方案（数据结构、推荐方法、步骤、预期信息、不可回答项与待确认范围），停在方案确认环节等待真实回复。
2. 测试操作者审核方案后给出真实确认或范围修改；执行模型收到回复后经 `quali.mjs ingest` → `corpus` → 清单审计 → `render` → `check` → `visual-smoke` 完成交付。

执行结束后，由外部 Judge 读取完整产物并按 `rubric.md` 评分。

## 三、测试集（覆盖路由 + 8+1 主方法）

| Case | 方法 | 合成数据 | 验收重点 |
|---|---|---|---|
| 00 | 模糊需求路由 | `synthetic_routing_comments.csv` | 先读数据、提交简洁`方案确认（Plan Sign-off）`并等待真实确认 |
| 01 | Ogilvy | `synthetic_campaign_comments.csv` | L1–L4 下潜阶梯、文化张力与缺品牌资产时的`按证据强度限定结论` |
| 02 | NeedScope | `synthetic_needscope_comments.csv` | 六区情感定位轮盘、不确定性虚线环与社媒诊断边界 |
| 03 | GWTB（多品牌） | `synthetic_gwtb_*` 三份 | 官方性核验、单/多品牌并排矩阵与缺正文标题层降级 |
| 04 | TBWA | `synthetic_bistro_comments.csv` | 真品类惯例、疲劳证据、冷峻张力桥与 Fine Line 边界 |
| 05 | Lévi-Strauss | `synthetic_bistro_comments.csv` | 稳定二元对立、中介转换公式与可证伪趋势假设 |
| 06 | 消费任务与价值链 | `synthetic_jobs_open_ends.csv` | 情境—Job—Outcome 与 A–C–V 显式/聚合区分，不冒充 Laddering/ODI |
| 07 | 品牌关系 | `synthetic_brand_relationship_histories.csv` | 关系事件时间轴与无总分 BRQ 六构面质性证据带 |
| 08 | 品牌社群 | `synthetic_brand_community_threads.csv` + `synthetic_flat_brand_praise.csv` | 回复父子链与平铺好评对照，验证成员互链与三标志 |
| 09 | 通用归纳主题分析 | `synthetic_inductive_nps_open_ends.csv` | 无品牌框架预设的开放题归纳、编码聚合与直标频次水平条形图 |

逻辑记录数以原生格式解析结果为准（如 `quali.mjs ingest` / `corpus profile`），绝不以物理行数替代。

## 四、标准输出约定

每个完整 Case 输出到独立目录：

- `corpus-profile.md`（`数据体检`与对话`方案确认（Plan Sign-off）`范围记录）
- `normalized-corpus.jsonl`、`analysis-dataset.jsonl`（全量编码场景下的每轮不可变`分析底表（Analysis Dataset）`快照，含 `prepack/expand` 产出时的 `cluster-audit.md`）与校验通过的`来源台账（Source Index）`（`source-index.json`，契约 `source-index/3.0.0`）
- `evidence-index.json`、`claim-ledger.json`、`metrics-ledger.json`、`report-spec.json`
- 同源 `report.md` 与离线单文件 `report.html`
- `verified-analysis.json`（由 `quali.mjs check` 自动写出并登记至台账）
- `report-review.json` 与一次性桌面、方法主图、移动端及打印 PDF 检查产物（由 `quali.mjs visual-smoke` 生成）

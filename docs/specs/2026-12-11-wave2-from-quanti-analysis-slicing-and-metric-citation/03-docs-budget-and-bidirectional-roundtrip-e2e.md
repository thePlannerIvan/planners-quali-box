# 03: 定性文档对齐（70–90 行红线）与双向 / 三跳往返跨箱 E2E 验收

**What to build:** 按 `planning-before-create-skill` 与 `writing-for-agents` 更新 `planners-quali-box` 文档（保持 `SKILL.md` 严守 70–90 行红线，通过清晰 Context Pointer 挂接 `--from-quanti-analysis`、`--where` 切片与 `upstream_metric_refs` 细则至参考文档），并在库级跨箱端到端套件 `_maintenance/test_data_boxes_e2e.mjs` 中补齐 `Quanti → Quali` 解释顺序闭环与 `Quali → Quanti → Quali` 三跳往返钻取闭环，完成全量门禁与混合数据实盘验收。

**Blocked by:** 01: `ingest --from-quanti-analysis` 反向入箱与声明式 `--where` 切片盲区自动登记, 02: `quanti-metrics.mjs` 显式上游定量基准指标对称引证（`upstream_metric_refs`）

**Status:** done

- [x] `SKILL.md` 严格维持在 70–90 行，恪守 `OKR / Tools / Playbook` 单源无重复分工，更新 `Tools` `ingest` 行与 `Mid-stream resumption` 入口以体现 `Quanti → Quali` 反向接力；`references/06-script-routing.md` 与 `references/stages.md` 补齐 `--from-quanti-analysis`、`--where` 切片盲区、`exploratory_columns` 透传与 `upstream_metric_refs` 完整约定
- [x] `_maintenance/test_data_boxes_e2e.mjs` 新增两套真实跨箱端到端闭环：① `Quanti → Quali`（`normalize` → `compute` 瘦写出合并 → `check --stage final` → `quali ingest --from-quanti-analysis --where` 切片 + `exploratory` 透传 → `render`/`check` 显式 `upstream_metric_refs` → 下游 `fact-check` 核查）；② `Quali → Quanti → Quali` 三跳往返钻取（三轮 `record_id` 100% 稳定且零覆写任何前轮快照）
- [x] 两箱 `evals/run.mjs`、两箱 `lint_skill.py`、`validate_library.py --source-only`、`_maintenance/test_shared_primitives_parity.mjs` 与 `_maintenance/test_data_boxes_e2e.mjs` 全部 0 错误通过
- [x] 用一份代表性「数值指标 + 正文」混合数据跑通一轮端到端 `Quanti → Quali` 实盘验收，确认双份离线 HTML 报告与视觉烟测零缺陷

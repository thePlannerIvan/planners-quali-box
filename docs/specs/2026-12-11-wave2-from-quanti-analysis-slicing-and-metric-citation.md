# Planners Quali Box Wave 2 Spec: `ingest --from-quanti-analysis` 反向入箱、声明式切片盲区继承与上游定量基准指标对称引证

- **Status**: ready-for-agent
- **Related Glossary**: [GLOSSARY.md](../../GLOSSARY.md)
- **Related ADRs**: [ADR-0001](../adr/0001-repaired-lineage-and-cluster-audited-coding.md)

---

## Problem Statement

1. **`Quanti → Quali`（解释顺序型）与往返钻取路径在定性入口处断裂**：商业研究高频出现「先由定量箱对社媒大表或问卷表完成清洗、指标计算与分群/异常分层（如 Top 5% 高藏低赞爆文群、高复购低 NPS 流失群），再由定性箱深挖目标分群为什么表现异常」的场景。目前 `planners-quali-box` 没有原生 `--from-quanti-analysis` 入箱通道，无法直接继承上游定量箱产出的 `分析底表（Analysis Dataset）`、既有 `记录标识（record_id）`、`verified_derived` 血统与 `blind_spots[]`。
2. **人工手切子集容易丢失总分母与切片盲区**：当定性箱仅针对定量分群的某个子集（例如 3,000 篇笔记中的 150 篇 Top 5% 爆文）开展深度框架解码时，若依赖外部脚本临时切分文件再入库，极易丢失原始总分母、把 5% 切片误标为 `full` 覆盖，或遗漏上游定量 `exploratory` 轻量分类标签带来的不确定性风险。
3. **定性报告引用上游定量基准数字会被数字门禁误杀**：在 `Quanti → Quali` 解释性报告中，定性正文必然需要锚定上游定量识别出的分群背景数据（如「定量箱识别的高藏爆文群互动率中位数 8.4%，占全量 5.0%，n=150」）。若缺少与定量引用定性 `evidence_refs` 对称的显式核验机制，这些合法上游定量数字会触发 `unregistered_report_number` 硬报错；而若不加甄别把上游全部几十个数字静默塞进白名单，又会制造数字张冠李戴的审计盲区。

---

## Solution

面向 `planners-quali-box` 交付 Wave 2 能力升级，与 `planners-quanti-box` 的 `compute` 行级回写无缝咬合，构建与 `Quali → Quanti` 完全对称、零洗白、可机检的 **`Quanti → Quali` 与 `Quali ↔ Quanti` 双向研究闭环**：

1. **原生 `ingest --from-quanti-analysis <quanti-run-dir>` 反向入箱**：直接读取上游定量运行目录的 `verified-analysis.json`、`source-index.json` 与 `analysis_dataset` 快照（优先富化快照 `enriched-dataset.jsonl`，回退规范化基表），原样保留上游 `record_id` 与全部数值/分群/衍生列进入 `normalized-corpus.jsonl`，经 `planners-fact-check` `import-analysis` 自动递归继承最差兜底血统等级（绝不把 `unverified_summary` 洗白为 `verified_derived`）与全部上游 `blind_spots[]`。
2. **声明式原生子集切片（`--where col=val1,val2`）与自动盲区登记**：`ingest --from-quanti-analysis` 支持可重复的 `--where` 切片过滤与显式 `--text-field <col>` 文本列指定；只要过滤剔除了任意记录，**自动将覆盖态锁为 `partial`**，精确写出总分母 `read_scope`（如 `viral_tier in [top_5pct] (150/3000)`）与排除部分 `gap_scope`；若过滤或分组依据的定量列落入上游 `exploratory_columns`，自动把该探索性风险写入定性 `blind_spots[]`。
3. **显式上游定量基准指标对称引证（`upstream_metric_refs`）**：在定性 `report-spec.json` 中提供可选的显式 `upstream_metric_refs` 绑定（指定上游定量 `source_id` + `result_id`）；`quali.mjs check` 逐条校验目标 `result_id` 真实存在于已导入上游定量 `verified-analysis.json` 绑定的 `analysis-results.json` 中、哈希未漂移且非 `unverified_summary`，仅将显式绑定的定量结果值放行进入定性正文数字白名单，并在渲染产物（HTML 折叠附录 + Markdown 展开附录）中自动呈现「上游定量基准指标溯源」表。

---

## User Stories

1. As a qualitative researcher decoding why a quantitative segment behaves anomalously, I want to run `quali.mjs ingest --from-quanti-analysis <quanti-run-dir> <output-dir> --text-field <col>` without writing glue scripts, so that I immediately inherit clean records, exact upstream `record_id`s, all quantitative derived columns, and verified provenance.
2. As a qualitative researcher analyzing only a specific quantitative tier (e.g., `viral_tier == top_5pct`, 150 out of 3,000 notes), I want to pass repeatable declarative filters `--where viral_tier=top_5pct` (or multi-value `--where nps_group=detractor,passive`) directly to `ingest`, so that subset selection is reproducible and transparent.
3. As an auditor checking a quantitatively sliced qualitative run, I want `ingest` to automatically lock `coverage.status = "partial"` whenever `--where` excludes any records, populating exact matched/total counts in `read_scope` and excluded counts/criteria in `gap_scope` + `blind_spots[]`, so that a 5% slice can never masquerade as a `full` corpus.
4. As a qualitative researcher filtering or grouping by a quantitative column whose upstream classification failed row-level audit (`exploratory_columns`), I want `ingest` to automatically propagate an explicit `exploratory` blind spot into the qualitative `source-index.json`, so that downstream findings carry transparent epistemic caution.
5. As an auditor defending against provenance laundering, I want `ingest --from-quanti-analysis` to fail loudly if the upstream Quanti run lacks `verified-analysis.json`, has tampered `analysis_dataset` / `analysis_results` SHA-256 hashes, or attempts to upgrade an `unverified_summary`-backed Quanti run into `verified_derived` (always respecting weakest-link provenance ceiling).
6. As a researcher running a `Quali → Quanti → Quali` round-trip drill-down (first qualitative coding → then quantitative segment discovery → then a second qualitative framework on an anomalous subset), I want the second Quali run to preserve original `record_id`s verbatim, keep all prior Quali & Quanti columns accessible in `raw_meta`/metadata for `corpus profile/sample/search/group`, and write a clean new immutable `analysis-dataset.jsonl` without overwriting the first run.
7. As a qualitative researcher drafting an explanatory report grounded in quantitative segment definitions, I want to declare explicit `upstream_metric_refs: [{ source_id, result_id }]` in `report-spec.json`, so that citing verified quantitative segment rates/medians/counts in qualitative prose passes `check` cleanly without falsely failing `unregistered_report_number`.
8. As an auditor preventing cross-box number confusion, I want `quali.mjs check` to whitelist ONLY the exact numeric values belonging to explicitly cited `upstream_metric_refs` (never silently dumping all 80 unrelated upstream quantitative metrics into the prose whitelist), so that accidentally typing the wrong number is still caught.
9. As an auditor verifying cross-box integrity on `upstream_metric_refs`, I want `quali.mjs check` to fail loudly if a cited `source_id` is not an imported quantitative `verified_analysis`, if the `result_id` does not exist in the upstream `analysis-results.json`, if the upstream `analysis-results.json` SHA-256 has drifted since handoff, or if the upstream Quanti analysis carries `provenance: "unverified_summary"` backing an approved formal claim.
10. As a reader inspecting a `Quanti → Quali` qualitative report in HTML or Markdown, I want explicitly cited upstream quantitative benchmark metrics rendered cleanly in the provenance appendix (folded in HTML `<details>`, expanded in single-source Markdown) with `source_id`, `result_id`, and verified values, so that every quantitative anchor in qualitative prose is traceable in one click.
11. As a researcher whose upstream quantitative dataset has no text column (pure numeric table) or whose `--where` filter matches 0 rows, I want `ingest --from-quanti-analysis` to fail fast with a clear actionable error rather than producing an empty or garbage corpus.
12. As a maintainer keeping `SKILL.md` razor-lean, I want `SKILL.md` to remain strictly within **70–90 lines** following `OKR / Tools / Playbook` single-source discipline, updating only the `Tools` `ingest` row and `Mid-stream resumption` entry while putting full `--from-quanti-analysis`, `--where`, and `upstream_metric_refs` details into `--help` and reference docs.

---

## Implementation Decisions

### A. Native `ingest --from-quanti-analysis` & Declarative `--where` Slicing
- Extend `ingest` with narrow optional CLI flags (authoritatively documented in `ingest --help`):
  - `--from-quanti-analysis <quanti-run-dir>` (alias `--quanti-run <dir>`): locates `<dir>/verified-analysis.json` and `<dir>/source-index.json`, resolves the `role: "analysis_dataset"` artifact (and verifies its SHA-256 on disk), verifies upstream provenance ceiling via `source-index/3.0.0`, and imports the upstream analysis entry via `planners-fact-check` `import-analysis` (recursively inheriting all upstream `blind_spots[]`).
  - `--text-field <col>`: specifies which column holds the qualitative text body (falls back automatically to `text` when present; fails loudly if no text column is found or all selected values are blank).
  - `--group-field <col>`, `--actor-field <col>`, `--role <evidence_role>`, `--identity-status <verified|inferred|unknown>`: optional mappings for qualitative corpus fields, automatically preserving any existing qualitative fields when re-entering from a `Quali → Quanti` dataset.
  - `--where <col=val1,val2>` (repeatable; AND across distinct `--where` flags, OR across comma-separated values within one flag): declarative subset filtering applied deterministically over the upstream `analysis_dataset`.
- Slicing & blind-spot invariants:
  - Fail fast if any `--where` column does not exist in the upstream dataset or if the filtered result has `0` records.
  - Preserve every matched record's exact upstream `record_id` verbatim (never re-minting) and carry all quantitative & prior derived columns intact into `raw_meta` (and `group` when `--group-field` is set) so `corpus profile/sample/search/group/prepack` can slice by quantitative segments natively.
  - When `matchedCount < totalCount`: automatically set the imported source entry's coverage to `partial`, compute exact `read_scope` (`"<whereExpr> (<matched>/<total> records)"`) and `gap_scope` (`"<excluded>/<total> records excluded by quantitative slice filter (<whereExpr>)"`), and append the slice blind spot into `source-index.json` `blind_spots[]`.
  - Inspect `exploratory_columns` declared on the upstream `analysis_dataset` artifact: if any `--where` or `--group-field` column (or active derived column) is listed in `exploratory_columns`, automatically append a structured `exploratory_upstream_segment` blind spot into `source-index.json` and surface it in `ingest` JSON output.

### B. Symmetric Upstream Quantitative Metric Citation (`upstream_metric_refs`)
- Create a focused zero-dependency helper module (`quanti-metrics.mjs`, symmetric in responsibility to `planners-quanti-box`'s `quali-evidence.mjs`) responsible for:
  - Loading imported quantitative `verified_analysis` entries from `<run-dir>/source-index.json` (`audit_layer.mode === "verified_analysis"`).
  - Resolving each entry's `analysis_results` artifact (`analysis-results.json`), verifying its SHA-256 hash against `verified-analysis.json` and verifying upstream `source-index.json` provenance ceiling (strictly enforcing `source-index/3.0.0` anti-laundering rules).
  - Resolving each declared `{ source_id, result_id }` entry in `report-spec.json` (`upstream_metric_refs`) to its verified `scalar` or `series` numeric tokens.
- Extend `report-spec.schema.json` (keeping `additionalProperties: false`) with an optional top-level `upstream_metric_refs` array:
  ```json
  "upstream_metric_refs": [
    {
      "source_id": "quanti-xhs-notes-study",
      "result_id": "top_5pct_median_eng_rate",
      "label": "Top 5% 高藏爆文互动率中位数"
    }
  ]
  ```
- Integrate into `check` and `render`:
  - **`check`**: verify every `upstream_metric_refs` entry resolves to an imported quantitative `verified_analysis` entry, passes `analysis-results.json` SHA-256 verification, contains an existing `result_id`, and never relies on `unverified_summary` to back approved formal claims; inject ONLY the numeric tokens of explicitly verified `upstream_metric_refs` into the prose `registeredPool` whitelist (keeping 100% strict blocking of uncited upstream numbers or fabricated numbers).
  - **`render`**: when `upstream_metric_refs` is non-empty, render a clean "上游定量基准指标溯源" table inside the appendix (folded inside `<details>` in HTML, 100% expanded in single-source `report.md`) while preserving byte-exact MD/HTML SHA-256 parity.

### C. `SKILL.md` Budget (70–90 Lines) & Reference Disclosure
- Update `SKILL.md` strictly within the **70–90 line budget** enforced by `evals/run.mjs`:
  - Mention `--from-quanti-analysis` concisely in `Tools` `ingest` row and `Mid-stream resumption` entry (replacing any remaining one-way phrasing).
  - Document full `--from-quanti-analysis`, `--where`, `exploratory_columns` propagation, and `upstream_metric_refs` contracts in `references/06-script-routing.md`, `references/stages.md`, and `ingest --help`.

---

## Testing Decisions

We test **observable external behavior through three existing high-level seams** with zero new test harnesses:

1. **Seam 1 · Unified CLI & Black-Box Regression Runner** (prior art: `test_quali_cli.mjs`, `test_quali_render_and_check.mjs`, `test_quali_hardening.mjs`, `_maintenance/test_data_boxes_e2e.mjs` orchestrated by `evals/run.mjs`):
   - Exercise `ingest --from-quanti-analysis` full-dataset and `--where` sliced runs, verifying: (a) exact upstream `record_id` preservation and derived-column propagation; (b) automatic `coverage: "partial"`, exact `read_scope`/`gap_scope`, and `blind_spots[]` inheritance (including `exploratory_columns` propagation); (c) loud failure on missing `verified-analysis.json`, tampered `analysis_dataset` SHA-256, missing `--text-field`, unknown `--where` column, or 0-row slice.
   - Exercise `render` + `check` with valid and invalid `upstream_metric_refs`, proving: (a) explicitly cited verified quantitative scalar/series values pass `unregistered_report_number` and render cleanly in HTML `<details>` appendix + expanded Markdown; (b) uncited numbers from the same upstream `analysis-results.json` STILL fail `unregistered_report_number`; (c) unknown `result_id`, tampered upstream `analysis-results.json` SHA-256, or `unverified_summary` upstream backing approved claims all fail loudly.
   - Add two end-to-end cross-box flows to `_maintenance/test_data_boxes_e2e.mjs`: (1) `Quanti → Quali` explanatory sequential pipeline with `--where` slice + `upstream_metric_refs` + downstream `fact-check`; (2) `Quali → Quanti → Quali` 3-hop round-trip drill-down preserving original `record_id` across all three runs without overwriting any earlier snapshot.
2. **Seam 2 · Seeded Property Test Seam** (prior art: `test_quali_properties.mjs`):
   - Add a seeded property class over random quantitative datasets and `--where` predicates asserting: exact slice count parity (`matched + excluded === total`), automatic `partial` iff `matched < total`, exact `record_id` subset preservation, and strict `upstream_metric_refs` isolation (uncited numbers always caught).
3. **Seam 3 · Skill Engineering & Library Gate Seam** (prior art: `evals/run.mjs` static docs check, `lint_skill.py`, `validate_library.py`):
   - Verify `SKILL.md` stays strictly 70–90 lines, zero broken links, and zero public-repo hygiene violations.

---

## Out of Scope

- `planners-quanti-box` `compute` thin derived-column merge and `enriched-dataset.jsonl` stamping — specified in the sibling `planners-quanti-box` Wave 2 Spec.
- Arbitrary boolean expression parsers (`OR`/`AND`/parentheses/regex AST) inside `--where` (repeatable `col=val1,val2` covers categorical/tier/flag slicing cleanly and deterministically without parser bloat).
- Modifying `planners-fact-check` `source-index/3.0.0` core schema or visual chart styles (already completed in Wave 1).
- Runtime syncing (`publish_skills.py`) or GitHub pushing (gated on post-implementation real-world `Quanti → Quali` dogfooding and sign-off).

---

## Further Notes

- Together with the sibling `planners-quanti-box` Wave 2 Spec, both boxes achieve full symmetric bidirectional `分析底表（Analysis Dataset）` interoperability (`Quali → Quanti`, `Quanti → Quali`, and `Quali ↔ Quanti` iterative drill-downs) while keeping both public repositories independent and zero-npm-dependency.

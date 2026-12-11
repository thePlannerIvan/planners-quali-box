# Planners Quali Box Wave 1 Spec: 修复溯源、双向分析底表快照、可控聚类审计编码与瑞士纸白渐进折叠简报

- **Status**: ready-for-agent
- **Related Glossary**: [GLOSSARY.md](../../GLOSSARY.md)
- **Related ADRs**: [ADR-0001](../adr/0001-repaired-lineage-and-cluster-audited-coding.md), [ADR-0002](../adr/0002-swiss-editorial-briefing-and-gate-calibration.md)

---

## Problem Statement

1. **脏原始导出缺少合规血统归宿**：商业调研拿到的社媒与评论导出常包含多帖拼接重复表头、错列、跨行换行与整块重复，无法直接入库。现有流程没有为「经确定性脚本修复后再入库」留出官方血统位——要么把清洗中间稿伪装成原始 `source` 并把未改动原件标为 `excluded`（违背 `source-index/3.0.0` 禁止 `excluded` 进证据链的红线），要么缺乏强制留痕的修复日志与原件哈希回溯。
2. **单向 `coded-corpus` 定位限制了多维编码与跨箱复用**：既有概念将定性编码产出狭隘定位于单列主主题与单向下游副产物，缺乏统一跨箱主键与多维结构化语义列约定，难以支撑一次校准编码、同时供定性频次聚合与下游定量统计复用的`分析底表（Analysis Dataset）`。
3. **中大规模语料全量编码成本高且缺乏可控分层机制**：面对上千条含大量短评重复与无信息噪音的真实社媒评论，直接全量拆片派发旗舰语义编码子代理虽然准确，但重复消耗大量上下文与 Token；而纯自动黑盒聚类又容易把语义边界混杂的评论硬塞进同一标签，缺少让模型显式审验纯度并按需分流的可控工序。
4. **定性报告阅读压力大且存在视觉与导航缺陷**：当前 HTML 报告顶部的超大面积纯黑（`#111`）首屏结论板与厚重深色侧栏带来强烈视觉压迫，且固定定位右下角水印与首屏文字发生重叠；正文中主题卡与主张卡内容重复，全量佐证原音、反证检索与数十条指标台账直接平铺展开，掩盖了核心结论。
5. **机械门禁存在过度刚性与正则误伤**：指标门禁强迫 `metrics-ledger.json` 中每一条聚合备份指标都必须在正文中逐字出现，迫使报告把辅助交叉表数字硬塞进正文拉低可读性；同时日期剥离正则会误吞四位分子比例（如 `1019/1501`），触发误报的未登记数字拦截。
6. **写作规范缺少观察性短题纪律**：定性长句标题和铺陈叙述降低了 3 秒扫读效率，但如果直接套用商业提案文案规范的强因果动作化表达，又会把横截面定性语料越界改写为因果归因。

---

## Solution

面向 `planners-quali-box` 交付 Wave 1 结构升级，在不新增外部运行依赖、不削弱四条数据不出错底线的前提下，系统补齐数据入箱、编码提效、门禁校准与出版级阅读体验：

1. **`修复溯源（Repaired Lineage）`**：在 `ingest` 与 `check` 中原生支持可选的 `repaired_from` 声明，保持未改动脏原件为 `来源台账（Source Index）` 中 `origin` 侧的 `source`（附原件 SHA-256，绝不标 `excluded`），在 `audit_layer` 核验可复现修复脚本哈希与强制产出的 `repair-log.md`，不新增第四级 `来源等级（Provenance）`。
2. **双向 `分析底表（Analysis Dataset）` 快照契约**：确立每轮不可变宽表快照 `analysis-dataset.jsonl`（保持对存量 `coded-corpus.jsonl` 的兼容读写），统一跨箱 `记录标识（record_id）` 主键，原生支持主主题加多维已校准结构化语义列（如情绪、品牌立场、实体、竞品、摩擦标签、意图）一次编码、双箱共用，原始列与既有主键只增不毁。
3. **四段式可控 `聚类审计编码（Cluster-Audited Coding）`**：在语料深模块下沉零重型 ML 依赖的 `prepack` 确定性去重降噪 + 2–3gram TF-IDF 粗聚类 + 代表/边界抽样 + `cluster-audit.md` 审验模板与编码展开回写能力，让旗舰模型审验聚类纯度后显式分流，并强制保障编码写回`分析底表（Analysis Dataset）`时 **100% 展开还原到每一条原始 `record_id`**。
4. **瑞士纸白简报流 + 左侧轻量目录跳转 + `渐进折叠（Progressive Disclosure）`**：彻底退役大面积 `#111` 黑底首屏与深色侧栏，修复固定水印遮挡；在桌面端左侧提供纸白常驻轻量目录导航（带滚动高亮细朱红指示条、窄屏自动折叠）；合并重叠的主题/主张信息层，主栏仅内联 1–2 条精选原音，全量原音、反证检索、完整指标表与技术附录收进默认折叠 `<details>`，同时保持同源 Markdown 100% 全量展开。
5. **门禁精度校准与 Agent 文档修剪**：将正向指标缺失校验收束至 `report-spec.json` 的 `metric_refs` 与结构图绑定指标（保留 100% 反向未登记数字全扫），修复四位分子日期正则误吞；按 `OKR / Tools / Playbook` 单源无重复原则与 70–90 行红线精修 `SKILL.md`，将细则下沉至按需参考文档，并内化观察性短题扫读纪律、隔离因果说服动词。

---

## User Stories

1. As a strategy researcher importing a stitched, dirty multi-post TSV/CSV export, I want to declare the untouched raw file, reproducible repair script, and mandatory repair log via `repaired_from` during ingest, so that the raw file stays anchored as `source` with its SHA-256 instead of being excluded or obscured.
2. As an auditor verifying a repaired corpus run, I want the delivery `门禁（Gate）` to block immediately if a `repaired_from` declaration is missing its repair log, points to a non-existent raw file, mismatches the recorded raw SHA-256, or marks the raw origin as `excluded`, so that dirty-data cleaning remains 100% reproducible and auditable.
3. As an analyst preparing a corpus for both qualitative diagnosis and downstream quantitative modeling, I want the canonical output to be an immutable per-run `分析底表（Analysis Dataset）` snapshot carrying `record_id`, untouched origin fields, primary theme, and multi-dimensional calibrated semantic columns, so that I calibrate and code once for reuse across both boxes.
4. As an analyst resuming or checking an existing project created before this upgrade, I want `corpus aggregate`, `render`, and `check` to keep reading legacy `coded-corpus.jsonl` seamlessly alongside `analysis-dataset.jsonl`, so that existing projects do not break.
5. As an analyst facing 500–3,000 noisy social comments, I want a zero-token deterministic `prepack` step that collapses exact duplicate texts, strips pure-symbol noise, and optionally applies high-confidence entity pre-tags while preserving a complete group-to-`record_id` mapping, so that redundant texts stop wasting model tokens.
6. As an analyst scaling beyond a few hundred unique comments without installing external vector databases or ML packages, I want `prepack` to produce lightweight native 2–3gram TF-IDF rough clusters with representative and boundary samples, so that the corpus is organized into inspectable semantic groups deterministically.
7. As a lead qualitative analyst (flagship model), I want to inspect the rough clusters and their representative/boundary samples and record a structured `cluster-audit.md` purity verdict before choosing a coding route, so that cluster quality is verified rather than blindly trusted.
8. As a lead qualitative analyst after auditing cluster purity, I want clear routing paths—high-purity clusters coded at cluster level with mandatory 15% row-level audit, heterogeneous clusters batch-coded in cluster-sorted order by a fast model, or stratified sampling above 3,000 records explicitly marked `sampled`—so that cost and accuracy stay explicitly balanced.
9. As a lead qualitative analyst finalizing coded records produced via clustering or fast-model batching, I want a mandatory 30–50 row independent audit across cluster boundaries, conflicts, and random rows with explicit fallback or exploratory downgrade rules, so that coding accuracy remains controlled and verifiable.
10. As a downstream quantitative modeler consuming the resulting `分析底表（Analysis Dataset）`, I want `prepack` expansion to map coded labels back onto 100% of original `record_id` rows without dropping duplicate-text observations, so that downstream frequency denominators remain exact.
11. As an analyst keeping a full cross-tabulated `metrics-ledger.json` (e.g., 50+ verified aggregates) while writing a concise executive report, I want `missing_metric_token` to forward-check only metrics explicitly bound via `metric_refs` or method diagrams while keeping 100% reverse scanning of every number written in prose, so that I am never forced to dump auxiliary numbers into body copy.
12. As an analyst citing four-digit numerator ratios (such as `1019/1501`) in Chinese qualitative prose, I want the date-stripping regex in the numeric gate to leave 4-digit ratios intact, so that legitimate verified proportions are never falsely flagged as unregistered numbers.
13. As an executive reader opening the offline qualitative HTML report on a desktop browser, I want a crisp Swiss paper-white briefing stream instead of an oppressive giant `#111` black hero slab, so that reading feels calm, editorial, and immediately scannable.
14. As a reader viewing the bottom of the hero or report footer, I want the attribution watermark to maintain clean visual separation and never overlap body text, citations, or callout panels, so that nothing is obscured.
15. As a reader navigating a multi-section qualitative briefing on desktop, I want a restrained sticky paper-white left Table-of-Contents rail with numbered chapter anchors and a crisp active-section vermilion indicator, so that I can jump directly between sections without losing my place.
16. As a reader opening the qualitative HTML report on a 390px mobile viewport, I want the left Table-of-Contents rail to collapse cleanly into a compact top toggle without causing horizontal overflow, so that mobile reading stays effortless.
17. As a reader scanning qualitative themes and claims, I want overlapping theme cards and claim cards consolidated into a single non-redundant narrative flow showing concise observational headlines, key statistical anchors, and 1–2 curated representative verbatims inline, so that the core argument jumps out in 3 seconds.
18. As a thorough reviewer auditing supporting quotes, counter-evidence search traces, the complete metrics ledger table, and technical `record_id`/`locator` mappings, I want those deep materials neatly folded inside native `<details>` blocks in HTML while remaining 100% expanded in the single-source Markdown report, so that human scannability and downstream machine/fact-check completeness both win.
19. As a qualitative report author drafting headlines and takeaways, I want the skill's writing guidance to enforce short scannable headlines and non-repetitive chart/text pairing while strictly locking observational verbs and excluding causal persuasion phrasing, so that readability improves without introducing causal overclaims.
20. As a reader printing the HTML report to PDF, I want clean print styling where the floating navigation rail hides gracefully and essential structure prints cleanly without overlap, so that PDF handoffs look publication-ready.
21. As a maintainer of the skill library running static and behavioral checks, I want `SKILL.md` to stay strictly within 70–90 lines following the `OKR / Tools / Playbook` single-source split with zero retired legacy references, and all retired visual/wording patterns verified absent by regression tests, so that the skill stays lean and drift-free.

---

## Implementation Decisions

### A. `修复溯源（Repaired Lineage）` on `source-index/3.0.0`
- Keep the three-value `来源等级（Provenance）` enum (`source` / `verified_derived` / `unverified_summary`) completely unchanged; never introduce a fourth provenance level.
- Extend the ingest configuration contract and ingest deep module to accept an optional `repaired_from` block per dataset, carrying:
  ```json
  "repaired_from": {
    "path": "relative/path/to/untouched-raw.tsv",
    "script": "relative/path/to/repair_script.py",
    "log": "relative/path/to/repair-log.md",
    "summary": "Brief reproducible transformation summary"
  }
  ```
- When `repaired_from` is supplied:
  - Register the untouched original file in `origin` with `provenance: "source"` and its computed SHA-256 (never mark the raw original `excluded`).
  - Record the repaired working file path, repair script path + SHA-256, repair log path + SHA-256, and transformation summary inside the `audit_layer` metadata of the `source-index.json` entry.
- Update the delivery `门禁（Gate）` module to validate every `repaired_from` entry: fail loudly if the raw file, repair script, or `repair-log.md` is missing (under strict file verification), if recorded hashes drift, or if the raw origin was erroneously marked `excluded` or `unread`.

### B. Bidirectional `分析底表（Analysis Dataset）` Immutable Snapshot Contract
- Adopt `analysis-dataset.jsonl` as the canonical immutable per-run wide-table snapshot emitted by qualitative coding/aggregation, while keeping transparent read-only compatibility for legacy `coded-corpus.jsonl` in `corpus`, `render`, and `check`.
- Enforce the canonical record envelope invariants:
  - `record_id` is the sole cross-box row primary key (never re-minted when inheriting an upstream `分析底表`).
  - Origin columns (`record_id`, `source_id`, `dataset_id`, `locator`, `text`, `context`, `actor_identity`, `identity_status`, `evidence_role`, and original metadata fields) are immutable.
  - Qualitative coding appends calibrated columns (`code`, `codes`, plus project-defined multi-dimensional structured attributes such as `sentiment`, `brand_stance`, `brand_stance_explicit`, `intent`, `models`, `competitors`, `friction_tags`) declared in `codebook.md`.
  - If an upstream dataset already carries a same-named exploratory derived column, qualitative recoding writes to a distinct attributed column or explicit calibrated column name without silently erasing the upstream value.
- Update `corpus aggregate` to consume `analysis-dataset.jsonl` (falling back to `coded-corpus.jsonl`) and smoothly summarize multi-dimensional single-value and array-valued semantic columns alongside theme codes.

### C. Four-Stage `聚类审计编码（Cluster-Audited Coding）` Deep-Module CLI Extension
- Extend the existing `corpus` deep module with a narrow subcommand interface (`prepack` and `expand`, exposing full schema/flags via `--help` rather than bloating `SKILL.md`) with zero external npm or Python ML dependencies:
  - **Deterministic Prepack**: normalize whitespace for dedup hashing, collapse exact-duplicate texts into unique text units while persisting a lossless `unit_id -> record_id[]` map, flag pure-symbol/empty noise units (preserving them in the mapping with explicit noise flags rather than deleting rows), and optionally apply caller-supplied deterministic entity regex/dictionary pre-tags.
  - **Lightweight 2–3gram TF-IDF Rough Clustering**: compute character 2–3gram TF-IDF sparse vectors over unique non-noise texts in pure Node ESM and group them into coarse clusters using a deterministic similarity threshold / bounded cluster-count heuristic, exporting cluster sizes, top distinctive n-grams, representative centroid samples, and low-similarity boundary samples, plus a starter `cluster-audit.md` audit scaffold.
  - **Lossless Expansion Invariant**: provide a deterministic expand/merge step that maps coded unit-level or cluster-level outputs back onto 100% of original `record_id` rows to write the immutable `analysis-dataset.jsonl`, failing loudly if any original `record_id` is missing, duplicated, or altered in origin fields.
- Document the four-stage operational routing rule (small corpus `<=300` direct coding vs `>300` `prepack` → flagship `cluster-audit.md` purity audit → high-purity cluster + 15% row audit / cluster-sorted fast-model batching / `>3,000` stratified `sampled` → 30–50 row flagship boundary & random verification) in the stage playbook reference doc, keeping only a sharp Context Pointer in `SKILL.md`.

### D. Gate Calibration & Regex Bug Fix
- **Unchanged hard integrity rails**: keep 100% enforcement of reverse unregistered-number scanning, verbatim quote traceback (including polarity-preserving bracket/ellipsis guards), anti-`unverified_summary` laundering, independent source support, counter-evidence presence, and byte-exact single-source Markdown/HTML SHA-256 verification.
- **Calibrate `missing_metric_token` forward check**: allow `metrics-ledger.json` to hold the complete set of verified aggregates from `corpus aggregate`; restrict the forward presence check to metrics explicitly referenced in `report-spec.json` (`metric_refs` or bound diagram/summary metric slots), so unreferenced backup aggregates do not force prose bloat while every number actually rendered in prose remains 100% verified against the ledger.
- **Fix 4-digit numerator date regex bug**: tighten the prose date-stripping pattern so valid calendar dates (`YYYY-MM-DD`, `YYYY年M月`, or `YYYY/01`–`YYYY/12` not followed by additional digits) are stripped without ever consuming 4-digit fraction numerators like `1019/1501`.

### E. Swiss Paper-White Briefing Layout, Left Sticky TOC Rail, and Progressive Disclosure
- Retire the `#111` giant dark hero slab and heavy dark slide-out drawer from the HTML shell renderer and stylesheet; standardize on the verified Swiss paper-white editorial palette (adapted from the verified v2 layout & chart prototypes):
  - Paper canvas `#FAFAF8`, card/plate surface `#FFFFFF`, primary ink `#1A1A18`, secondary ink `#4A4A45`, muted ink `#767670`, structural rule `#E2E2DA`, faint grid `#EFEFE9`, sole restrained accent `#AE3A28` (Deep Vermilion).
- Implement a restrained **Sticky Left TOC Rail** on desktop viewports (`>=1120px`) flanking the ~`760px` editorial main column, featuring numbered chapter links, subtle borderless paper-white styling, lightweight IntersectionObserver / scroll-spy highlighting with a `2px` `#AE3A28` left bar on the active chapter, and automatic collapse into a clean top disclosure toggle on narrow/mobile viewports (`390px`) and `display: none` in `@media print`.
- Fix the fixed attribution watermark (`阿祖不看 TVC · demyth.info`) by anchoring it safely in the non-overlapping bottom-right margin / footer safe zone with dedicated bottom padding so it never collides with hero copy, evidence cards, or footers at desktop, mobile, or print sizes.
- Consolidate redundant theme/claim presentation into a tight progressive-disclosure flow:
  - Main flow surfaces concise observational headline, key quantitative/structural anchor, method-specific SVG diagram, and **1–2 curated inline representative verbatims** per claim.
  - Native `<details>` disclosure blocks collapse additional supporting verbatims, full counter-evidence search traces, the complete `metrics-ledger` table, and the technical provenance/locator appendix by default in HTML.
  - Keep single-source `report.md` 100% expanded with zero omission of quotes, counter-evidence, or ledger tables.

### F. Skill Documentation Hygiene (`planning-before-create-skill` & `writing-for-agents`) & Deprecation Sweep
- Update `SKILL.md` strictly inside the **70–90 line budget**, keeping single-source separation across `OKR`, `Tools`, and `Playbook`:
  - Replace one-way `编码语料（coded-corpus）` wording with `分析底表（Analysis Dataset）` aligned to `GLOSSARY.md`.
  - Add `prepack` / `expand` into the existing `corpus` row of `Tools` without duplicating flags (keep flag/schema truth in `--help` and reference docs).
  - Add sharp Context Pointers for dirty-data `repaired_from`, `聚类审计编码`, and observational short-headline writing guidelines (absorbing spatial hierarchy, short conclusions, 3-second entry, and zero text-diagram repetition while strictly locking observational verbs and prohibiting causal persuasion verbs).
- Execute a full **Deprecation Sweep** across `references/`, `assets/`, `render`, and `evals`: remove all instructions praising dark `#111` hero slabs, dark slide-out drawers, or mandatory prose repetition of every auxiliary ledger metric.

---

## Testing Decisions

A good test verifies **observable external behavior through the highest existing black-box seams** rather than asserting brittle internal helper structure or exact CSS strings. Zero new test harnesses are introduced; all verification extends three existing seams:

1. **Seam 1 · Unified CLI & Black-Box Regression Runner** (prior art: existing `quali-cli`, `quali-render-and-check`, `quali-hardening`, and `quali-properties` suites orchestrated by `evals/run.mjs`):
   - Exercise `ingest` + `check` with valid and invalid `repaired_from` configurations (verifying raw origin retains `source` + SHA-256, `audit_layer` binds script & log hashes, and missing logs / `excluded` raw files / tampered hashes fail loudly).
   - Exercise `corpus prepack` → coding → `expand` → `aggregate` on synthetic noisy + duplicate corpora, including a seeded property test asserting the **100% row-expansion invariant** (`record_id` set, row count, and immutable origin columns before and after coding expansion are identical) and backward-compatible consumption of legacy `coded-corpus.jsonl`.
   - Exercise `check` to confirm (a) unused auxiliary metrics in `metrics-ledger.json` no longer trigger false `missing_metric_token` failures while missing `metric_refs` / diagram-bound metrics and unregistered prose numbers still fail loudly, and (b) 4-digit ratios (`1019/1501`) pass without triggering date-regex corruption.
   - Verify single-source parity: HTML contains collapsed `<details>` blocks while Markdown contains 100% expanded evidence and metrics, and tampering either rendered artifact fails `check` via deterministic SHA-256 recomputation.
2. **Seam 2 · Headless Chromium Visual Smoke Seam** (prior art: existing `quali-visuals-and-shell` suite and `quali.mjs visual-smoke` across desktop `1440×900`, mobile `390px`, print, and all 8+1 method diagrams):
   - Assert retired patterns are gone (zero `#111` giant hero slab, zero dark drawer, zero watermark bounding-box intersection with text/footer elements).
   - Assert new visual behaviors in real Chromium layout geometry: sticky paper-white left TOC rail visible and clickable on `1440px` desktop without overlapping the main column, collapsed cleanly on `390px` mobile with zero horizontal overflow, `<details>` blocks collapsed on initial paint and expandable on click, and zero console errors across all 8+1 methods.
   - Re-render the existing 1,501-record real-world test corpus and visually inspect fresh screenshots.
3. **Seam 3 · Skill Engineering & Library Gate Seam** (prior art: static docs checks inside `evals/run.mjs`, `lint_skill.py`, and `validate_library.py`):
   - Assert `SKILL.md` remains 70–90 lines with canonical `GLOSSARY.md` terms, zero broken relative links, zero retired legacy terms, and clean public-repo hygiene.

---

## Out of Scope

- **Wave 2 `Quanti → Quali` Reverse Handoff**: `ingest --from-quanti-analysis`, automatic `partial` + `gap_scope` registration for quantitatively filtered subsets, and legal citation of upstream quantitative `verified_analysis` metrics inside qualitative prose (scheduled for Wave 2 with a real mixed metrics+text dataset).
- Adding a fourth `来源等级（Provenance）` enum or altering `source-index/3.0.0` core schema semantics in `planners-fact-check`.
- Introducing external npm packages, Python ML/embedding libraries, or a separate third data-preparation Skill.
- Re-shooting public showcase screenshots, running runtime skill sync (`publish_skills.py`), or pushing to GitHub (gated on post-implementation visual verification and explicit sign-off).

---

## Further Notes

- Implementation follows the `planning-before-create-skill` upgrade discipline: keep a baseline of the existing rendered 1,501-record qualitative report for direct before/after visual comparison, complete the full `Deprecation Sweep` before running final gates, and inspect real Chromium screenshots before requesting user sign-off.

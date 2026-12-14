#!/usr/bin/env node
/**
 * Black-box seam tests for Ticket #09:
 *  - Editorial Monograph Paper report shell & cross-media taste invariants
 *  - All 9 publication-grade data-driven structural method diagrams (non-interchangeable SVG)
 *  - NeedScope deterministic collision avoidance & numbered-pin legend fallback
 *  - Retirement of legacy assets/methods/*.html & report-data.json
 *  - `quali.mjs visual-smoke` headless Chromium DOM + layout + screenshot contract
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runVisualSmokeBatch } from './lib/visual-smoke-core.mjs';
import { escXml, renderHorizontalBarChartSvg, wrapSvgLines } from './lib/svg-layout.mjs';
import { escHtml, renderMethodSection } from './lib/method-renderers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const CLI = path.join(ROOT, 'scripts', 'quali.mjs');
const SHELL_PATH = path.join(ROOT, 'assets', 'report-shell.html');

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

function runScript(scriptPath, args = []) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
}

function makeBaseRun(baseDir, slug, { dirName = slug, methodVisual, metrics = null, extraMeta = {}, methodName = slug }) {
  const runDir = path.join(baseDir, dirName);
  fs.mkdirSync(runDir, { recursive: true });

  const csvPath = path.join(runDir, 'sample.csv');
  const csvRows = [
    'id,author,role,text',
    'r1,林澈,consumer_spontaneous,"平时通勤只带保温杯和耳机，轻便稳定比花哨功能更重要。"',
    'r2,周明,consumer_spontaneous,"周六去近郊徒步才发现旧包肩带勒肩，但背负稳了又太重。"',
    'r3,陈瑶,consumer_spontaneous,"官方宣传写得像专业极限装备，实际日常场景里根本用不到。"',
    'r4,赵宇,consumer_spontaneous,"我反倒觉得偶尔需要硬壳保护，不能一味做薄做软。"',
  ].join('\n');
  fs.writeFileSync(csvPath, `${csvRows}\n`, 'utf8');

  const cfgPath = path.join(runDir, 'corpus-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [{
      dataset_id: 'sample-src',
      path: 'sample.csv',
      format: 'csv',
      provenance: 'source',
      coverage_status: 'full',
      read_scope: '全部 4 条测试语料',
      text_fields: ['text'],
      locator_fields: ['id'],
      actor_field: 'author',
      evidence_role_field: 'role',
    }],
  }, null, 2));

  const ing = runCli(['ingest', cfgPath, runDir]);
  assert.equal(ing.status, 0, `ingest failed: ${ing.stderr}`);

  const evidenceDoc = {
    schema_version: '2.0',
    entries: [
      {
        evidence_id: 'ev-01',
        handle: 'E01',
        record_id: 'sample-src__r1',
        source_id: 'sample-src',
        dataset_id: 'sample-src',
        locator: 'r1',
        actor_identity: '林澈',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        text: '轻便稳定比花哨功能更重要',
        context: '通勤场景反馈',
      },
      {
        evidence_id: 'ev-02',
        handle: 'E02',
        record_id: 'sample-src__r2',
        source_id: 'sample-src',
        dataset_id: 'sample-src',
        locator: 'r2',
        actor_identity: '周明',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        text: '背负稳了又太重',
        context: '近郊徒步体验',
      },
      {
        evidence_id: 'ev-03',
        handle: 'E03',
        record_id: 'sample-src__r3',
        source_id: 'sample-src',
        dataset_id: 'sample-src',
        locator: 'r3',
        actor_identity: '陈瑶',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        text: '官方宣传写得像专业极限装备，实际日常场景里根本用不到',
        context: '传播错位感知',
      },
      {
        evidence_id: 'ev-04',
        handle: 'E04',
        record_id: 'sample-src__r4',
        source_id: 'sample-src',
        dataset_id: 'sample-src',
        locator: 'r4',
        actor_identity: '赵宇',
        identity_status: 'inferred',
        evidence_role: 'consumer_spontaneous',
        text: '偶尔需要硬壳保护，不能一味做薄做软',
        context: '反证边界样本',
      },
    ],
  };

  const claimsDoc = {
    schema_version: '2.0',
    claims: [
      {
        claim_id: 'claim-01',
        title: '轻便与结构稳定构成日常与近郊的持续拉扯',
        claim: '核心体验矛盾来自轻量化与稳定承托之间的两难取舍，而非单一参数不足。',
        reasoning: '不同发言者在通勤与近郊两种情境中反复提到轻便与稳定的互斥成本。',
        support_ids: ['ev-01', 'ev-02'],
        counter_ids: ['ev-04'],
        confidence: '中',
        confidence_reason: '两名独立发言者跨情境复现，同时存在硬壳保护偏好反证。',
        boundary: '仅限当前 4 条样本的体验诊断，不可外推至专业重装人群。',
        status: 'approved',
      },
    ],
  };

  const metricsDoc = metrics ?? {
    schema_version: '2.0',
    metrics: [
      {
        metric_id: 'm-core',
        kind: 'ratio',
        label: '轻便稳定权衡提及占比',
        numerator: 2,
        denominator: 4,
        percentage: 50,
        ratio: 0.5,
        filter: '提及轻便或稳定权衡',
        generation: '模型编码聚合',
        report_tokens: ['2/4', '50%'],
      },
      {
        metric_id: 'm-comm',
        kind: 'ratio',
        label: '传播过重与日常脱节占比',
        numerator: 1,
        denominator: 4,
        percentage: 25,
        ratio: 0.25,
        filter: '指出官方表达脱离日常',
        generation: '模型编码聚合',
        report_tokens: ['1/4', '25%'],
      },
      {
        metric_id: 'm-protect',
        kind: 'ratio',
        label: '硬壳保护优先边界占比',
        numerator: 1,
        denominator: 4,
        percentage: 25,
        ratio: 0.25,
        filter: '强调硬壳保护不可牺牲',
        generation: '模型编码聚合',
        report_tokens: ['1/4', '25%'],
      },
    ],
  };

  const reportSpec = {
    schema_version: '2.0',
    method: slug,
    meta: {
      title: `测试专论：${methodName}`,
      subtitle: '用于验证出版级结构图与编辑专论纸面体系的规范化报告。',
      method_name: methodName,
      report_type: '定性取证诊断',
      data_scope: '4 条合成语料',
      date_range: '2026-06',
      sample_size: '4 条逻辑记录',
      analysis_date: '2026-12-07',
      ...extraMeta,
    },
    executive: {
      headline: '核心矛盾在于日常轻便与近郊承托的拉扯，而非堆叠极限参数。',
      summary: '在 4 条样本中，轻便稳定权衡占 2/4（50%），传播脱节占 1/4（25%），硬壳保护反例占 1/4（25%）。',
      key_conclusions: [
        '轻便与稳定承托是最集中体验冲突（2/4，50%），直接决定跨场景复购。',
        '极限装备式宣传与日常使用脱节（1/4，25%），造成认知门槛过高。',
        '硬壳防护诉求构成明确边界（1/4，25%），减重方案不可一刀切。',
      ],
      recommendations: [
        '按通勤与近郊两档场景拆分产品叙事与结构配置。',
        '保留轻量硬壳防撞方案作为专项边界验证方向。',
      ],
      overall_confidence: '中',
      overall_confidence_note: '多发言者复现但样本量有限',
      decision_boundary: '仅反映当前 4 条样本，不代表全市场总体比例。',
      confirmation_scope: '已在方案确认（Plan Sign-off）阶段确认按本主方法路线执行诊断。',
    },
    data_sources: [
      {
        source_id: 'sample-src',
        label: '合成体验评论样本',
        provenance: 'source',
        coverage: 'full',
        record_count: 4,
        evidence_role: 'consumer_spontaneous',
        notes: '含反证边界记录',
      },
    ],
    sample_ledger: ['纳入 4 条完整逻辑记录，零空文本。'],
    field_and_role_ledger: ['正文全部为消费者自发体验（consumer_spontaneous），身份置信为 inferred。'],
    method_visual: methodVisual,
    claim_refs: ['claim-01'],
    metric_refs: metricsDoc.metrics.map((m) => m.metric_id),
    appendix: {
      sampling: ['全量 4 条纳入细读。'],
      parameters: ['按对应主方法结构图与反证纪律执行。'],
      limitations: ['小样本仅用于结构验证。'],
      next_steps: ['补充更大规模跨周期评论并开展分层验证。'],
    },
  };

  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(evidenceDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(claimsDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(metricsDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(reportSpec, null, 2));
  return runDir;
}

// ---------------------------------------------------------------------------
// 1. Report shell editorial monograph & cross-media taste invariants
// ---------------------------------------------------------------------------

test('Swiss Paper-White report shell retires #111 dark hero & dark drawer, adds sticky left TOC rail, eliminates web storage, and retires raw assets/methods/*.html', () => {
  const shell = fs.readFileSync(SHELL_PATH, 'utf8');

  // Must remove all border-left decorative accent strips
  assert.doesNotMatch(shell, /border-left\s*:/i, 'report-shell.html must NOT use border-left decorative accent strips');
  // Must remove giant ANSWER FIRST ghost watermark
  assert.doesNotMatch(shell, /ANSWER FIRST/, 'report-shell.html must NOT contain ANSWER FIRST ghost watermark');
  // Must remove heavy drop shadows
  assert.doesNotMatch(shell, /box-shadow\s*:\s*0\s+(?:8|10|12|16|20|24)px/i, 'report-shell.html must NOT contain heavy drop shadows');
  // Must completely eliminate browser web storage
  assert.doesNotMatch(shell, new RegExp(`local${'Storage'}|session${'Storage'}`), 'report-shell.html must NOT use browser web storage');
  // Must retire #111 / #111111 giant black hero slab and dark slide-out drawer
  assert.doesNotMatch(shell, /#111111\b|#111\b/i, 'report-shell.html must retire #111/#111111 in favor of warm ink #1A1A18');
  assert.doesNotMatch(shell, /\.decision-brief\{[^}]*background\s*:\s*(?:var\(--ink\)|#1)/i, '.decision-brief hero must NOT be a dark ink slab');
  assert.doesNotMatch(shell, /\.report-nav\{[^}]*background\s*:\s*(?:var\(--ink\)|#1)/i, '.report-nav TOC rail must NOT be a dark drawer');
  assert.doesNotMatch(shell, /translateX\(-105%\)/, 'heavy slide-out dark drawer transform must be retired');
  // Must carry confirmed Swiss paper-white Mode 1 palette, sticky TOC rail (>=1120px), scroll-spy, artifact-version & method attribute
  assert.match(shell, /#FAFAF8/i, 'report-shell.html must use Swiss paper #FAFAF8');
  assert.match(shell, /#FFFFFF/i, 'report-shell.html must use crisp white plate #FFFFFF');
  assert.match(shell, /#1A1A18/i, 'report-shell.html must use warm primary ink #1A1A18');
  assert.match(shell, /#AE3A28/i, 'report-shell.html must use low-chroma deep vermilion accent #AE3A28');
  assert.match(shell, /min-width:\s*1120px/i, 'report-shell.html must define >=1120px desktop sticky TOC breakpoint');
  assert.match(shell, /min-width:\s*1500px/i, 'report-shell.html fixed watermark breakpoint must be >=1500px for >=228px right gutter clearance');
  assert.doesNotMatch(shell, /min-width:\s*1420px/i, 'report-shell.html must not keep tight 1420px fixed watermark breakpoint');
  assert.match(shell, /<ol id="navList">\{\{TOC_ITEMS\}\}<\/ol>/, 'report-shell.html must carry server-rendered {{TOC_ITEMS}} inside <ol id="navList">');
  assert.match(shell, /position:\s*sticky/i, 'report-shell.html must use sticky left TOC rail on desktop');
  assert.match(shell, /scroll-target-group:\s*auto/i, 'report-shell.html should adopt progressive scroll-target-group scrollspy');
  assert.match(shell, /aria-current/, 'report-shell.html scrollspy must mirror active section with aria-current');
  assert.match(shell, /data-method="\{\{METHOD_SLUG\}\}"/, 'report-shell.html body must bind data-method="{{METHOD_SLUG}}"');
  assert.match(shell, /<meta name="artifact-version" content="\{\{ARTIFACT_VERSION\}\}">/, 'report-shell.html must declare <meta name="artifact-version">');
  // Appendix <details> should be collapsed by default so machine locators never spill into reading flow
  assert.doesNotMatch(shell, /<details\s+open\b/i, 'appendix <details> must start collapsed by default');

  // Legacy assets/methods/*.html & fixtures/report-data.json must be retired
  assert.equal(fs.existsSync(path.join(ROOT, 'assets', 'methods')), false, 'obsolete assets/methods/ raw HTML templates must be retired');
  assert.equal(fs.existsSync(path.join(ROOT, 'evals', 'fixtures', 'report-data.json')), false, 'obsolete evals/fixtures/report-data.json must be retired');

  // test_no_review_surface.mjs must pass with 0 advisories
  const guard = runScript(path.join(ROOT, 'scripts', 'test_no_review_surface.mjs'));
  assert.equal(guard.status, 0, `test_no_review_surface failed:\n${guard.stderr}`);
  assert.match(guard.stdout, /advisory 0\b/, `expected 0 advisories after removing web storage, got:\n${guard.stdout}`);
});

// ---------------------------------------------------------------------------
// 2. All 9 publication-grade non-interchangeable structural method diagrams
// ---------------------------------------------------------------------------

function buildAllNineMethodCases() {
  return [
    {
      slug: 'ogilvy',
      name: 'Ogilvy 消费者洞察',
      expectedDiagrams: ['ogilvy-depth-ladder', 'ogilvy-tension-bridge'],
      extraCheck: (html) => {
        assert.match(html, /证据不足|诚实降级/, 'Ogilvy diagram must visually indicate L4 truncation/insufficient state');
        assert.match(html, /#AE3A28/i, 'Ogilvy must use unified Swiss deep vermilion accent #AE3A28');
      },
      visual: {
        headline: '从参数抱怨下潜至日常角色自洽',
        levels: [
          { level: 'L1', title: '表层观察：轻与稳难以兼得', summary: '用户在通勤与近郊之间反复抱怨肩带与重量取舍。', status: 'supported' },
          { level: 'L2', title: '人性真相：不想为极少发生的极限场景每天负重', summary: '日常高频轻负担胜过低频极限冗余。', status: 'supported' },
          { level: 'L3', title: '文化张力：专业仪式感 vs 日常松弛感', summary: '装备话语仍绑定极限探险，但城市使用者渴望无压力出门。', status: 'conditional' },
          { level: 'L4', title: '品牌 Big IdeaL（证据不足·暂止于 L3）', summary: '缺少品牌内部承诺与长期资产材料，诚实止步于 L3。', status: 'insufficient' },
        ],
        tension: {
          title: '专业硬核人设与轻松日常生活的拉扯',
          old_norm: '专业就必须参数拉满、外形硬核',
          old_norm_evidence: '官方传播仍强调极限场景与硬核性能。',
          new_desire: '轻装出门但关键时刻足够可靠',
          new_desire_evidence: '消费者在通勤与轻徒步间寻找无负担平衡点。',
          unresolved_cost: '为极少发生的极限想象，每天背负不必要的额外重量。',
        },
      },
    },
    {
      slug: 'needscope',
      name: 'NeedScope 情感定位',
      expectedDiagrams: ['needscope-wheel'],
      extraCheck: (html) => {
        // 6 markers (> 5) MUST trigger numbered-pin + aligned side legend fallback (zero crowded wheel labels)
        assert.match(html, /data-label-mode="numbered-legend"/, 'NeedScope with >5 markers must switch to numbered-pin + side legend mode');
        assert.doesNotMatch(html, /<polygon\b[^>]*class="radar/i, 'NeedScope must NEVER be a radar chart');
      },
      visual: {
        headline: '六点竞品群像下的克制实用区定位',
        markers: [
          { label: '目标品牌官方意图', role: 'brand_intent', angle_deg: 205, radius: 0.68, uncertainty_radius: 0.12, space: 'Blue', note: '偏理性掌控与专业克制' },
          { label: '消费者实际体验', role: 'consumer_experience', angle_deg: 248, radius: 0.56, uncertainty_radius: 0.14, space: 'Brown', note: '偏实用安稳、略显保守' },
          { label: '竞品甲·街头潮流', role: 'competitor', angle_deg: 42, radius: 0.72, uncertainty_radius: 0.11, space: 'Yellow', note: '外放轻快与社交表达' },
          { label: '竞品乙·极限硬核', role: 'competitor', angle_deg: 112, radius: 0.78, uncertainty_radius: 0.1, space: 'Red', note: '张扬突破与力量感' },
          { label: '竞品丙·精英秩序', role: 'competitor', angle_deg: 162, radius: 0.62, uncertainty_radius: 0.12, space: 'Purple', note: '坚定克制的地位表达' },
          { label: '目标迁移候选区', role: 'desired', angle_deg: 312, radius: 0.64, uncertainty_radius: 0.15, space: 'Orange', note: '亲和开放的轻日常陪伴' },
        ],
        gap: {
          current_position: 'Blue/Brown 理性克制区',
          desired_position: 'Orange 亲和轻日常区',
          explanation: '当前官方叙事偏冷硬专业，与消费者向往的无门槛陪伴存在象限错位。',
        },
      },
    },
    {
      slug: 'gwtb',
      name: 'GWTB 多品牌策略矩阵',
      expectedDiagrams: ['gwtb-multi-matrix'],
      extraCheck: (html) => {
        assert.match(html, /title_only|仅标题层/, 'Multi-brand GWTB must badge officiality coverage / title-only downgrade');
        assert.match(html, /北径户外/, 'Multi-brand GWTB must render all brands side by side');
      },
      visual: {
        headline: '三品牌沟通策略并排对照矩阵',
        mode: 'multi-brand',
        brands: [
          {
            brand: '星辰轻行',
            officiality_note: '官方认证账号原文',
            official_coverage: 'verified_official',
            confidence: '高',
            get: { statement: '城市高频通勤者', reason: '聚焦工作日减负需求', evidence_ids: ['ev-01'] },
            who: { statement: '厌倦参数堆砌与沉重包具', reason: '强调轻量与实用稳定', evidence_ids: ['ev-02'] },
            to: { statement: '把轻装备纳入每日通勤默认项', reason: '从低频户外转向高频日常', evidence_ids: ['ev-01'] },
            by: { statement: '以真实通勤场景拆解承重结构', reason: '用体验对比替代极限叙事', evidence_ids: ['ev-03'] },
          },
          {
            brand: '北径户外',
            officiality_note: '混合来源·仅传播推断',
            official_coverage: 'inferred_only',
            confidence: '中',
            get: { statement: '周末近郊轻徒步人群', reason: '定位半日短途出行', evidence_ids: ['ev-02'] },
            who: { statement: '担心轻装不耐造或肩背吃力', reason: '关注背负与支撑平衡', evidence_ids: ['ev-02'] },
            to: { statement: '尝试轻量近郊出行方案', reason: '降低初次出发门槛', evidence_ids: ['ev-01'] },
            by: { statement: '强调结构承托与轻量兼顾', reason: '弱化极限参数口径', evidence_ids: ['ev-04'] },
          },
          {
            brand: '岩脊装备',
            officiality_note: '仅标题层降级诊断',
            official_coverage: 'title_only',
            confidence: '低',
            get: { statement: '硬核装备偏好者（标题层推断）', reason: '仅见硬壳防护标题线索', evidence_ids: ['ev-04'] },
            who: { statement: '不愿为减重牺牲防护边界', reason: '存在明确硬壳安全诉求', evidence_ids: ['ev-04'] },
            to: { statement: '在特殊场景维持硬核防护选择', reason: '缺正文无法证实转化路径', evidence_ids: ['ev-03'] },
            by: { statement: '突出专业防护标准（待正文核实）', reason: '仅凭标题不可升格为完整策略', evidence_ids: ['ev-03'] },
          },
        ],
        comparison_summary: [
          { dimension: '场景重心差异', insight: '星辰聚焦日常通勤，北径聚焦周末近郊，岩脊停留在专业防护表达。' },
        ],
        officiality_review: [
          '仅星辰轻行具备已确证官方正文，北径为混合推断，岩脊降级为标题层诊断。',
        ],
      },
    },
    {
      slug: 'tbwa',
      name: 'TBWA 品类颠覆',
      expectedDiagrams: ['tbwa-disruption-bridge'],
      extraCheck: (html) => {
        assert.doesNotMatch(html, /#f2cc22/i, 'TBWA must completely retire saturated #f2cc22 yellow');
        assert.doesNotMatch(html, /\bImpact\b/, 'TBWA must completely retire Impact font');
        assert.match(html, /#AE3A28/i, 'TBWA must use unified Swiss deep vermilion accent #AE3A28');
      },
      visual: {
        headline: '打破「专业等于沉重硬核」的品类惯例',
        disruption_path: {
          convention: '所有户外与机能装备都在比拼极限参数与硬壳外观',
          fatigue: '日常使用者被逼着为一年不到两次的极限场景每天背负冗余重量',
          vision: '让轻装日常也能拥有可靠的结构安全感',
          disruption_action: '用通勤+近郊双态模块替代一味堆料的极限叙事',
          fine_line: '打破极限参数话术与沉重外观，但守住关键承托与耐用防护底线。',
        },
        conventions: [
          { title: '参数越高越专业', layer: '传播惯例', maintained_by: '头部专业品牌与评测体系', fatigue_signal: '用户明确指出日常场景根本用不到极限配置', evidence_ids: ['ev-03'] },
          { title: '稳定必然牺牲轻便', layer: '产品惯例', maintained_by: '传统重装背负结构', fatigue_signal: '轻了不稳、稳了太重成为高频吐槽', evidence_ids: ['ev-02'] },
        ],
      },
    },
    {
      slug: 'levi-strauss',
      name: 'Lévi-Strauss 文化结构',
      expectedDiagrams: ['levi-strauss-topology'],
      visual: {
        headline: '硬核装备主义与轻日常松弛感的结构转换',
        opposition: {
          pole_a: '极限专业与重装防御',
          pole_a_evidence: '强调硬壳保护与极端工况安全冗余。',
          pole_b: '轻装日常与无感随行',
          pole_b_evidence: '追求轻便顺手、不显眼的通勤陪伴。',
          mediator: '模块化轻承托日常装备',
          mediator_status: '早期涌现中介项',
        },
        transformation: {
          formula: 'f_防护(专业) : f_轻盈(日常) :: f_隐性承托(日常) : f_去冗余(专业)',
          explanation: '专业可靠性正从外显的厚重符号，转化为藏在轻便日常里的隐性结构支撑。',
        },
        trend_hypotheses: [
          {
            title: '隐性机能取代外显战术风',
            shift: '消费者不再用笨重外观证明专业，而以日常无感体验衡量品质。',
            trigger: '城市近郊短途出行与工作日通勤高度重叠。',
            observable_signal: '更多讨论同时提及「上班不违和」与「周末能承重」。',
            invalidation: '若极端天气防护成为核心购买触发，硬壳符号仍将占主导。',
            confidence: '中',
          },
        ],
      },
    },
    {
      slug: 'jobs-value-chain',
      name: '消费任务与价值链',
      expectedDiagrams: ['jobs-acv-chain'],
      extraCheck: (html) => {
        assert.match(html, /stroke-dasharray/, 'Jobs A-C-V diagram must visually use dashed links for aggregated_hypothesis chains');
      },
      visual: {
        headline: '跨通勤与近郊的轻装无负担任务链',
        context_trigger: '工作日通勤结束后直接衔接周末半日轻徒步',
        context_evidence: '同一位用户希望不换装备即可覆盖两种节奏。',
        core_job: '在不增加肩背负担的前提下完成全天稳妥收纳',
        job_outcome: '全天轻松无压迫，同时核心物品不晃动受损',
        acv_chains: [
          {
            attribute: '轻量高弹背负结构',
            consequence: '长时间背行不勒肩且减少额外负重',
            value: '随时出发的身体自由感',
            chain_type: 'explicit',
            evidence_ids: ['ev-01', 'ev-02'],
          },
          {
            attribute: '克制日常外观语言',
            consequence: '通勤办公不显突兀、降低搭配负担',
            value: '不张扬的体面与生活掌控感',
            chain_type: 'aggregated_hypothesis',
            evidence_ids: ['ev-03'],
          },
        ],
        barriers_and_alternatives: [
          { kind: 'barrier', label: '软包防护担忧', detail: '部分用户担心减重导致抗挤压能力不足。' },
          { kind: 'alternative', label: '分场景备两只包', detail: '用通勤帆布包与周末硬壳双包切换规避冲突。' },
        ],
      },
    },
    {
      slug: 'brand-relationship',
      name: '品牌关系诊断',
      expectedDiagrams: ['brand-relationship-timeline', 'brand-relationship-brq-band'],
      extraCheck: (html) => {
        assert.doesNotMatch(html, /综合总分\s*[:：]?\s*\d|BRQ\s*总分/i, 'Brand Relationship must strictly NEVER output a composite score');
        assert.doesNotMatch(html, /<polygon\b[^>]*radar/i, 'Brand Relationship must NEVER use a radar chart');
      },
      visual: {
        headline: '实用依赖建立但情感共振仍处早期信号',
        diagnostic_level: 'relationship_signal',
        events: [
          { stage: '初次接触', event: '因通勤减重需求购入基础轻装单品', actor_signal: '实用触发', evidence_ids: ['ev-01'] },
          { stage: '跨场景考验', event: '近郊徒步暴露背负重量与稳定拉扯', actor_signal: '摩擦节点', evidence_ids: ['ev-02'] },
          { stage: '传播疏离', event: '极限硬核广告让日常用户产生距离感', actor_signal: '认知落差', evidence_ids: ['ev-03'] },
        ],
        dimensions: [
          { name: '爱与激情', status: 'insufficient', summary: '语料以功能权衡为主，缺少强烈情感依恋原音。', evidence_ids: ['ev-01'] },
          { name: '自我联结', status: 'mixed', summary: '认同轻装生活节奏，但抗拒极限硬核人设。', counter: '部分用户反而认同硬壳专业保护。', evidence_ids: ['ev-03', 'ev-04'] },
          { name: '行为相互依赖', status: 'supported', summary: '在高频日常与短途出行中形成稳定携带习惯。', evidence_ids: ['ev-01', 'ev-02'] },
          { name: '承诺', status: 'insufficient', summary: '缺少纵向复购与流失抵御记录。', evidence_ids: ['ev-02'] },
          { name: '亲密感', status: 'insufficient', summary: '未见品牌双向互动或深度理解记忆。', evidence_ids: ['ev-03'] },
          { name: '品牌伙伴品质', status: 'mixed', summary: '基础稳定获认可，但重量与宣传落差削弱信任。', counter: '硬壳保护表现仍被视为可靠底线。', evidence_ids: ['ev-02', 'ev-04'] },
        ],
        maintenance_and_fracture: {
          maintenance: '高频通勤里的轻便顺手与基础耐用体验。',
          fracture: '过度极限化的宣传与跨场景负重不适叠加造成的疏离。',
        },
      },
    },
    {
      slug: 'brand-community',
      name: '品牌社群诊断',
      expectedDiagrams: ['brand-community-network', 'brand-community-markers'],
      extraCheck: (html) => {
        // early_signal must keep member-to-member edges dashed so it does not fabricate dense community
        assert.match(html, /stroke-dasharray/, 'Early-signal brand community network must render dashed unverified member links');
      },
      visual: {
        headline: '仅见共同偏好信号，尚未形成稳定成员互助网络',
        maturity_level: 'early_signal',
        maturity_boundary: '缺乏稳定回复父子链与持续成员互助，诚实降级为早期信号。',
        member_group_a: { name: '日常轻装讨论者', relations: '各自评价通勤重量与稳定取舍，极少直接互评。' },
        brand_node: '目标装备品牌',
        member_group_b: { name: '硬壳防护坚持者', relations: '围绕防护底线发表反方意见，与轻装派尚未形成规范化共识。' },
        markers: [
          { name: '共同意识', state: 'signal', summary: '存在对轻装生活方式的模糊共鸣，但未见内外群边界语言。', evidence_ids: ['ev-01'] },
          { name: '仪式与传统', state: 'insufficient', summary: '未观察到重复传承的共享装备清单或固定集会习惯。', evidence_ids: ['ev-02'] },
          { name: '道德责任', state: 'insufficient', summary: '缺少成员自发指导新手或维护口碑的互助证据。', counter: '评论主要面向产品反馈而非帮助同好。', evidence_ids: ['ev-04'] },
        ],
        boundaries_and_roles: [
          '缺回复父子链与纵向互动时间戳，当前不可升级为成熟品牌社群。',
        ],
      },
    },
    {
      slug: 'inductive-thematic',
      name: '通用归纳主题分析',
      expectedDiagrams: ['inductive-frequency-bars'],
      extraCheck: (html) => {
        // Dynamic CJK bar chart must carry registered tokens and direct labels
        assert.match(html, /50%/, 'Inductive thematic bar chart must directly label percentage');
        assert.match(html, /2\/4/, 'Inductive thematic bar chart must directly label fraction/count');
      },
      visual: {
        headline: '三大归纳主题揭示日常减负与防护底线的核心分化',
        diagnostic_level: 'full_thematic',
        codebook_summary: '由 4 条逻辑记录自下而上归并出 3 个互斥主题，完整覆盖全部样本并保留反证边界。',
        frequency_metric_ids: ['m-core', 'm-comm', 'm-protect'],
        themes: [
          {
            theme_id: 'T1',
            name: '轻便与承托的结构权衡',
            definition: '使用者在减重与肩背稳定之间遭遇直接体验拉扯。',
            count: 2,
            denominator: 4,
            percentage: 50,
            metric_id: 'm-core',
            tension: '通勤要轻、近郊要稳，但现有设计常顾此失彼。',
            segment_contrast: '日常通勤更偏轻量，周末近郊对承托更敏感。',
            counter_note: '硬壳防护偏好者接受适度增重换取保护。',
            evidence_ids: ['ev-01', 'ev-02'],
          },
          {
            theme_id: 'T2',
            name: '极限传播与日常脱节',
            definition: '官方话语停留在极限探险，脱离高频使用语境。',
            count: 1,
            denominator: 4,
            percentage: 25,
            metric_id: 'm-comm',
            tension: '高门槛专业形象制造距离感而非安全感。',
            counter_note: '需补充官方账号完整内容验证该感知占比。',
            evidence_ids: ['ev-03'],
          },
          {
            theme_id: 'T3',
            name: '硬壳防护的底线诉求',
            definition: '特定场景下用户拒绝以牺牲抗压保护换取轻薄。',
            count: 1,
            denominator: 4,
            percentage: 25,
            metric_id: 'm-protect',
            tension: '盲目做薄会触碰安全感底线。',
            counter_note: '该诉求仅针对易损物品携带情境。',
            evidence_ids: ['ev-04'],
          },
        ],
      },
    },
  ];
}

function buildUntestedBranchCases() {
  const makeBrand = (brand, officialCoverage, officialNote, confidence) => ({
    brand,
    officiality_note: officialNote,
    official_coverage: officialCoverage,
    confidence,
    get: { statement: `${brand}目标通勤人群`, reason: '围绕高频轻装诉求切入', evidence_ids: ['ev-01'] },
    who: { statement: '苦于轻量与稳定难以兼得', reason: '两难权衡高频复现', evidence_ids: ['ev-02'] },
    to: { statement: '将轻承托方案纳入日常默认选择', reason: '降低跨场景换包成本', evidence_ids: ['ev-01'] },
    by: { statement: '以实测结构背负拆解替代极限参数', reason: '用日常体验建立信任', evidence_ids: ['ev-03'] },
  });

  return [
    {
      id: 'gwtb-single',
      slug: 'gwtb',
      name: 'GWTB 单品牌策略板',
      expectedDiagrams: ['gwtb-single-board'],
      extraCheck: (html) => {
        assert.match(html, /gwtb-quad/, 'Single-brand GWTB must render four-quadrant board');
      },
      visual: {
        headline: '单品牌轻承托通勤策略因果推演板',
        mode: 'single',
        brands: [
          makeBrand('星辰轻行', 'verified_official', '官方认证账号原文', '高'),
        ],
        officiality_review: [
          '目标品牌星辰轻行已完成官方主体核验，可输出完整单品牌策略推演链。',
        ],
      },
    },
    {
      id: 'gwtb-multi-6',
      slug: 'gwtb',
      name: 'GWTB 六品牌策略矩阵',
      expectedDiagrams: ['gwtb-multi-matrix'],
      extraCheck: (html) => {
        assert.match(html, /<th>品牌与官方性<\/th>/, '5-8 brand GWTB must switch to brands-as-rows matrix layout');
      },
      visual: {
        headline: '六品牌跨阵营官方性与策略对照矩阵',
        mode: 'multi-brand',
        brands: [
          makeBrand('星辰轻行', 'verified_official', '官方认证账号原文', '高'),
          makeBrand('北径户外', 'mixed', '官方与消费者混合来源', '中'),
          makeBrand('岩脊装备', 'title_only', '仅标题层降级诊断', '低'),
          makeBrand('云岭轻旅', 'inferred_only', '仅传播内容推断', '中'),
          makeBrand('林岚机能', 'verified_official', '官方产品页原文', '高'),
          makeBrand('霜原探索', 'title_only', '缺正文仅见标题线索', '低'),
        ],
        comparison_summary: [
          { dimension: '阵营分化', insight: '六品牌覆盖确证官方、混合来源、传播推断与标题层降级四档口径。' },
        ],
        officiality_review: [
          '六品牌按横向行表展开并排对照，避免多列挤压导致可读性下降。',
        ],
      },
    },
    {
      id: 'brand-relationship-5-events',
      slug: 'brand-relationship',
      name: '品牌关系五节点纵向时间轴',
      expectedDiagrams: ['brand-relationship-timeline', 'brand-relationship-brq-band'],
      extraCheck: (html) => {
        // 5+ events switch from horizontal stepped timeline to vertical rail at railX=170
        assert.match(html, /cx="170"/, '5+ event brand-relationship must render vertical chronological rail');
      },
      visual: {
        headline: '五阶段跨情境交互揭示实用依赖向边界摩擦演化',
        diagnostic_level: 'relationship_signal',
        events: [
          { stage: '初次种草', event: '被通勤轻量化口碑吸引开始关注品牌', actor_signal: '轻装触发', evidence_ids: ['ev-01'] },
          { stage: '首次购入', event: '购入主力日常包袋用于工作日通勤', actor_signal: '功能验证', evidence_ids: ['ev-01'] },
          { stage: '近郊考验', event: '周末短途徒步暴露肩带勒肩与承重冲突', actor_signal: '体验摩擦', evidence_ids: ['ev-02'] },
          { stage: '传播落差', event: '看到极限探险式官方宣传产生心理疏离', actor_signal: '认知错位', evidence_ids: ['ev-03'] },
          { stage: '边界留存', event: '仍保留通勤使用但对易损场景保留硬壳备选', actor_signal: '条件续留', evidence_ids: ['ev-04'] },
        ],
        dimensions: [
          { name: '爱与激情', status: 'insufficient', summary: '语料以实用权衡为主，缺少强烈情感依恋原音。', evidence_ids: ['ev-01'] },
          { name: '自我联结', status: 'mixed', summary: '认同轻装日常，但排斥极限装备人设。', counter: '部分用户看重硬壳专业感。', evidence_ids: ['ev-03', 'ev-04'] },
          { name: '行为相互依赖', status: 'supported', summary: '高频通勤场景下形成稳定日常依赖。', evidence_ids: ['ev-01', 'ev-02'] },
          { name: '承诺', status: 'insufficient', summary: '缺跨年复购与抵御竞品切换记录。', evidence_ids: ['ev-02'] },
          { name: '亲密感', status: 'insufficient', summary: '未见品牌双向互动记忆。', evidence_ids: ['ev-03'] },
          { name: '品牌伙伴品质', status: 'mixed', summary: '轻便获认可，但承托与宣传落差削弱信任。', counter: '硬壳保护仍被视为可靠底线。', evidence_ids: ['ev-02', 'ev-04'] },
        ],
        maintenance_and_fracture: {
          maintenance: '高频工作日通勤中的轻便顺手体验。',
          fracture: '近郊负重摩擦叠加极限宣传造成的疏离感。',
        },
      },
    },
    {
      id: 'ogilvy-missing-l4',
      slug: 'ogilvy',
      name: 'Ogilvy 缺 L4 诚实降级截断',
      expectedDiagrams: ['ogilvy-depth-ladder', 'ogilvy-tension-bridge'],
      extraCheck: (html) => {
        assert.match(html, /诚实降级 · 证据止步于 L3/, 'Ogilvy with only L1-L3 must render explicit L4 honest truncation marker band');
      },
      visual: {
        headline: '仅达 L3 文化张力时的诚实截断阶梯',
        levels: [
          { level: 'L1', title: '表层观察：通勤要轻、近郊要稳', summary: '消费者在两类高频场景中遭遇直接重量取舍。', status: 'supported' },
          { level: 'L2', title: '人性真相：拒绝为低频极限每天负重', summary: '日常轻负担远高于偶发极限冗余。', status: 'supported' },
          { level: 'L3', title: '文化张力：专业硬核符号 vs 轻日常松弛感', summary: '官方极限叙事与都市轻装诉求出现明显断裂。', status: 'conditional' },
        ],
        tension: {
          title: '极限参数叙事与轻日常松弛感的拉扯',
          old_norm: '专业装备必须外形硬核且参数拉满',
          old_norm_evidence: '官方宣传仍主打极限场景与硬核性能。',
          new_desire: '轻装出门并在关键时刻稳妥可靠',
          new_desire_evidence: '日常通勤与近郊短途更在意无负担平衡。',
          unresolved_cost: '为低频想象背负高频额外重量。',
        },
      },
    },
  ];
}

test('All 9 methods render distinct publication-grade SVG structural diagrams and pass quali check', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-9-diagrams-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const cases = buildAllNineMethodCases();

  const methodDiagramSignatures = new Set();

  for (const tc of cases) {
    const runDir = makeBaseRun(tmp, tc.slug, { methodVisual: tc.visual, methodName: tc.name });
    const renderRes = runCli(['render', runDir]);
    assert.equal(renderRes.status, 0, `[${tc.slug}] render failed:\n${renderRes.stderr}`);

    const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
    assert.match(html, new RegExp(`data-method="${tc.slug}"`), `[${tc.slug}] missing data-method attribute`);
    assert.match(html, /<meta name="artifact-version" content="[a-f0-9]{32}">/, `[${tc.slug}] missing deterministic artifact-version`);
    assert.match(html, /阿祖不看 TVC · demyth\.info/, `[${tc.slug}] missing canonical watermark`);
    const navMatch = html.match(/<ol id="navList">([\s\S]*?)<\/ol>/);
    assert.ok(navMatch && navMatch[1].includes('href="#answer"') && navMatch[1].includes('href="#data"') && navMatch[1].includes('href="#findings"') && navMatch[1].includes('href="#sources"'), `[${tc.slug}] <ol id="navList"> must be server-rendered with static anchor items`);
    assert.doesNotMatch(html, /border-left\s*:/i, `[${tc.slug}] rendered HTML must not contain border-left`);

    for (const diagramId of tc.expectedDiagrams) {
      assert.match(html, new RegExp(`data-diagram="${diagramId}"`), `[${tc.slug}] missing structural diagram ${diagramId}`);
      methodDiagramSignatures.add(diagramId);
    }
    // Must contain at least one structural <svg class="method-svg"
    assert.match(html, /<svg\b[^>]*class="[^"]*method-svg/, `[${tc.slug}] must render a publication-grade inline SVG structural diagram`);

    if (tc.extraCheck) tc.extraCheck(html);

    // Every single one of the 9 methods must pass `quali.mjs check` cleanly (no unregistered bare numbers from SVG!)
    const checkRes = runCli(['check', runDir, '--no-register-handoff']);
    assert.equal(checkRes.status, 0, `[${tc.slug}] quali check failed:\n${checkRes.stdout}\n${checkRes.stderr}`);
  }

  assert.ok(methodDiagramSignatures.size >= 10, `expected >= 10 unique structural diagram signatures across 9 methods, got ${methodDiagramSignatures.size}`);
});

// ---------------------------------------------------------------------------
// 3. `quali.mjs visual-smoke` CLI + headless Chromium smoke test
// ---------------------------------------------------------------------------

test('quali.mjs visual-smoke --help exits 0 and runs real Chromium DOM + 1440x900 + 390px + print verification', (t) => {
  const helpRes = runCli(['visual-smoke', '--help']);
  assert.equal(helpRes.status, 0, `quali visual-smoke --help failed: ${helpRes.stderr}`);
  assert.match(helpRes.stdout, /用法|Usage/i);

  const rootHelp = runCli(['--help']);
  assert.equal(rootHelp.status, 0);
  assert.match(rootHelp.stdout, /visual-smoke/, 'root --help must document visual-smoke subcommand');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-vsmoke-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const runDir = makeBaseRun(tmp, 'tbwa', {
    methodName: 'TBWA 品类颠覆',
    methodVisual: {
      headline: '打破极限参数惯例的冷峻张力桥',
      disruption_path: {
        convention: '装备品牌一律以极限场景证明专业度',
        fatigue: '日常使用者承受多余重量与过高心理门槛',
        vision: '为高频日常提供隐性承托与轻装自由',
        disruption_action: '以通勤加近郊双态系统重构表达',
        fine_line: '打破极限叙事，守住耐用与承托底线。',
      },
      conventions: [
        { title: '重装等于可靠', layer: '品类规则', maintained_by: '传统户外厂商', fatigue_signal: '用户反感日常负重', evidence_ids: ['ev-02', 'ev-03'] },
      ],
    },
  });

  const renderRes = runCli(['render', runDir]);
  assert.equal(renderRes.status, 0, renderRes.stderr);

  const outDir = path.join(tmp, 'smoke-out');
  const smokeRes = runCli(['visual-smoke', path.join(runDir, 'report.html'), outDir]);
  assert.equal(smokeRes.status, 0, `visual-smoke failed:\n${smokeRes.stdout}\n${smokeRes.stderr}`);

  for (const fname of ['report-review.json', 'report-desktop.png', 'report-method-diagram.png', 'report-mobile.png', 'report-print.pdf']) {
    const p = path.join(outDir, fname);
    assert.equal(fs.existsSync(p), true, `missing visual-smoke output: ${fname}`);
    assert.ok(fs.statSync(p).size > 500, `visual-smoke output ${fname} is unexpectedly tiny`);
  }

  const reviewJson = JSON.parse(fs.readFileSync(path.join(outDir, 'report-review.json'), 'utf8'));
  assert.equal(reviewJson.status, 'PASS');
  assert.equal(reviewJson.audit.headline_visible, true);
  assert.ok(reviewJson.audit.visible_short_findings >= 3);
  assert.equal(reviewJson.audit.hero_not_dark_slab, true);
  assert.equal(reviewJson.audit.toc_not_dark_drawer, true);
  assert.equal(reviewJson.audit.toc_rail_visible_desktop, true);
  assert.equal(reviewJson.audit.toc_rail_sticky, true);
  assert.equal(reviewJson.audit.toc_rail_non_overlapping, true);
  assert.equal(reviewJson.audit.toc_active_indicator_valid, true);
  assert.equal(reviewJson.audit.toc_click_updates_active, true);
  assert.equal(reviewJson.audit.details_collapsed_default, true);
  assert.equal(reviewJson.audit.details_expandable, true);
  assert.deepEqual(reviewJson.audit.watermark_overlaps_desktop, []);
  assert.deepEqual(reviewJson.audit.watermark_overlaps_desktop_1120, []);
  assert.deepEqual(reviewJson.audit.watermark_overlaps_mobile, []);
  assert.deepEqual(reviewJson.audit.print.watermark_overlaps, []);
  assert.equal(reviewJson.audit.desktop_1120_toc_visible, true);
  assert.equal(reviewJson.audit.desktop_1120_overflow, false);
  assert.equal(reviewJson.audit.horizontal_overflow, false);
  assert.equal(reviewJson.audit.mobile_nav_closed_default, true);
  assert.equal(reviewJson.audit.mobile_toc_toggle_works, true);
  assert.equal(reviewJson.audit.mobile_horizontal_overflow, false);
  assert.equal(reviewJson.audit.console_errors.length, 0);
  assert.equal(reviewJson.audit.border_left_violations.length, 0);
  assert.equal(reviewJson.audit.artifact_version_present, true);
  assert.deepEqual(reviewJson.audit.duplicate_svg_ids, []);
  for (const d of reviewJson.audit.svg_diagrams) {
    assert.deepEqual(d.clipped_texts, [], `diagram ${d.diagram} unexpectedly had clipped_texts`);
    assert.deepEqual(d.overlapping_texts, [], `diagram ${d.diagram} unexpectedly had overlapping_texts`);
  }
});

test('quali.mjs visual-smoke detects retired dark hero slab, retired dark drawer, and watermark overlap regressions', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-vsmoke-q04-detectors-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const runDir = makeBaseRun(tmp, 'tbwa', {
    methodName: 'TBWA 品类颠覆',
    methodVisual: {
      headline: '退场旧样式与水印压盖负例校验基准',
      disruption_path: {
        convention: '装备品牌一律以极限场景证明专业度',
        fatigue: '日常使用者承受多余重量与过高心理门槛',
        vision: '为高频日常提供隐性承托与轻装自由',
        disruption_action: '以通勤加近郊双态系统重构表达',
        fine_line: '打破极限叙事，守住耐用与承托底线。',
      },
      conventions: [
        { title: '重装等于可靠', layer: '品类规则', maintained_by: '传统户外厂商', fatigue_signal: '用户反感日常负重', evidence_ids: ['ev-02'] },
      ],
    },
  });
  assert.equal(runCli(['render', runDir]).status, 0);
  const baseHtml = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  // 1. Reintroducing #111 dark hero slab MUST FAIL visual-smoke
  const darkHeroPath = path.join(tmp, 'dark-hero.html');
  fs.writeFileSync(
    darkHeroPath,
    baseHtml.replace('</style>', '.decision-brief{background:#111111!important;color:#FFFFFF!important;}</style>'),
    'utf8',
  );
  const darkHeroRes = runCli(['visual-smoke', darkHeroPath, path.join(tmp, 'out-dark-hero'), '--no-pdf']);
  assert.equal(darkHeroRes.status, 1, 'dark #111 hero slab regression must fail visual-smoke');
  const darkHeroReview = JSON.parse(fs.readFileSync(path.join(tmp, 'out-dark-hero', 'report-review.json'), 'utf8'));
  assert.equal(darkHeroReview.audit.hero_not_dark_slab, false);
  assert.ok(darkHeroReview.failures.some((f) => /dark.*hero|black.*hero/i.test(f)), `expected dark hero failure: ${JSON.stringify(darkHeroReview.failures)}`);

  // 2. Reintroducing dark TOC drawer MUST FAIL visual-smoke
  const darkDrawerPath = path.join(tmp, 'dark-drawer.html');
  fs.writeFileSync(
    darkDrawerPath,
    baseHtml.replace('</style>', '.report-nav{background:#111111!important;color:#FAFAF8!important;}</style>'),
    'utf8',
  );
  const darkDrawerRes = runCli(['visual-smoke', darkDrawerPath, path.join(tmp, 'out-dark-drawer'), '--no-pdf']);
  assert.equal(darkDrawerRes.status, 1, 'dark TOC drawer regression must fail visual-smoke');
  const darkDrawerReview = JSON.parse(fs.readFileSync(path.join(tmp, 'out-dark-drawer', 'report-review.json'), 'utf8'));
  assert.equal(darkDrawerReview.audit.toc_not_dark_drawer, false);
  assert.ok(darkDrawerReview.failures.some((f) => /dark.*drawer|dark.*toc/i.test(f)), `expected dark drawer failure: ${JSON.stringify(darkDrawerReview.failures)}`);

  // 3. Watermark intersecting hero/body text MUST FAIL visual-smoke
  const wmOverlapPath = path.join(tmp, 'wm-overlap.html');
  fs.writeFileSync(
    wmOverlapPath,
    baseHtml.replace('</style>', '.watermark{position:fixed!important;left:520px!important;top:240px!important;right:auto!important;bottom:auto!important;}</style>'),
    'utf8',
  );
  const wmOverlapRes = runCli(['visual-smoke', wmOverlapPath, path.join(tmp, 'out-wm-overlap'), '--no-pdf']);
  assert.equal(wmOverlapRes.status, 1, 'overlapping watermark regression must fail visual-smoke');
  const wmOverlapReview = JSON.parse(fs.readFileSync(path.join(tmp, 'out-wm-overlap', 'report-review.json'), 'utf8'));
  assert.ok(wmOverlapReview.audit.watermark_overlaps_desktop.length > 0, 'expected watermark_overlaps_desktop to be non-empty');
  assert.ok(wmOverlapReview.failures.some((f) => /watermark.*overlap/i.test(f)), `expected watermark overlap failure: ${JSON.stringify(wmOverlapReview.failures)}`);
});

test('quali.mjs visual-smoke detects SVG clipped_texts, overlapping_texts, and duplicate_svg_ids', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-vsmoke-detectors-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const runDir = makeBaseRun(tmp, 'tbwa', {
    methodName: 'TBWA 品类颠覆',
    methodVisual: {
      headline: '用于校验 SVG 裁切、压盖与重复 ID 的测试基准',
      disruption_path: {
        convention: '装备品牌一律以极限场景证明专业度',
        fatigue: '日常使用者承受多余重量与过高心理门槛',
        vision: '为高频日常提供隐性承托与轻装自由',
        disruption_action: '以通勤加近郊双态系统重构表达',
        fine_line: '打破极限叙事，守住耐用与承托底线。',
      },
      conventions: [
        { title: '重装等于可靠', layer: '品类规则', maintained_by: '传统户外厂商', fatigue_signal: '用户反感日常负重', evidence_ids: ['ev-02'] },
      ],
    },
  });
  assert.equal(runCli(['render', runDir]).status, 0);
  const baseHtml = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');

  // 1. Clipped SVG text extending outside viewBox -> FAIL with clipped_texts
  const clippedPath = path.join(tmp, 'clipped.html');
  fs.writeFileSync(
    clippedPath,
    baseHtml.replace('</svg>', '<text x="855" y="40" text-anchor="start" font-size="14" fill="#111">越界裁切标签文本内容</text></svg>'),
    'utf8',
  );
  const clippedRes = runCli(['visual-smoke', clippedPath, path.join(tmp, 'out-clipped'), '--no-pdf']);
  assert.equal(clippedRes.status, 1, 'clipped SVG text must fail quali visual-smoke');
  const clippedReview = JSON.parse(fs.readFileSync(path.join(tmp, 'out-clipped', 'report-review.json'), 'utf8'));
  assert.ok(
    clippedReview.audit.svg_diagrams.some((d) => Array.isArray(d.clipped_texts) && d.clipped_texts.length >= 1),
    `expected clipped_texts to be populated, got: ${JSON.stringify(clippedReview.audit.svg_diagrams)}`,
  );
  assert.ok(clippedReview.failures.some((f) => /clipped/i.test(f)), `expected clipped failure: ${JSON.stringify(clippedReview.failures)}`);

  // 2. Overlapping SVG texts inside method-svg -> FAIL with overlapping_texts
  const overlapPath = path.join(tmp, 'overlap.html');
  fs.writeFileSync(
    overlapPath,
    baseHtml.replace(
      '</svg>',
      '<text x="320" y="90" font-size="14" fill="#111">互相压盖的左侧标签</text><text x="330" y="90" font-size="14" fill="#B8321A">压盖文本B</text></svg>',
    ),
    'utf8',
  );
  const overlapRes = runCli(['visual-smoke', overlapPath, path.join(tmp, 'out-overlap'), '--no-pdf']);
  assert.equal(overlapRes.status, 1, 'overlapping SVG text must fail quali visual-smoke');
  const overlapReview = JSON.parse(fs.readFileSync(path.join(tmp, 'out-overlap', 'report-review.json'), 'utf8'));
  assert.ok(
    overlapReview.audit.svg_diagrams.some((d) => Array.isArray(d.overlapping_texts) && d.overlapping_texts.length >= 1),
    `expected overlapping_texts to be populated, got: ${JSON.stringify(overlapReview.audit.svg_diagrams)}`,
  );
  assert.ok(overlapReview.failures.some((f) => /overlap/i.test(f)), `expected overlap failure: ${JSON.stringify(overlapReview.failures)}`);

  // 3. Duplicate SVG <defs> IDs -> FAIL with duplicate_svg_ids
  const dupPath = path.join(tmp, 'dup-id.html');
  fs.writeFileSync(
    dupPath,
    baseHtml.replace(
      '</svg>',
      '<defs><marker id="dup-arrow" viewBox="0 0 10 10"><path d="M0 0 L10 5 L0 10 z"/></marker><marker id="dup-arrow" viewBox="0 0 10 10"><path d="M0 0 L10 5 L0 10 z"/></marker></defs></svg>',
    ),
    'utf8',
  );
  const dupRes = runCli(['visual-smoke', dupPath, path.join(tmp, 'out-dup'), '--no-pdf']);
  assert.equal(dupRes.status, 1, 'duplicate SVG IDs must fail quali visual-smoke');
  const dupReview = JSON.parse(fs.readFileSync(path.join(tmp, 'out-dup', 'report-review.json'), 'utf8'));
  assert.ok(
    Array.isArray(dupReview.audit.duplicate_svg_ids) && dupReview.audit.duplicate_svg_ids.some((d) => d.id === 'dup-arrow' && d.count === 2),
    `expected duplicate_svg_ids to flag dup-arrow, got: ${JSON.stringify(dupReview.audit.duplicate_svg_ids)}`,
  );
  assert.ok(dupReview.failures.some((f) => /duplicate.*svg.*id|dup-arrow/i.test(f)), `expected duplicate ID failure: ${JSON.stringify(dupReview.failures)}`);
});

test('All 9 primary methods + 4 previously untested branches pass headless Chromium visual-smoke cleanly', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-all13-vsmoke-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const allCases = [
    ...buildAllNineMethodCases().map((c) => ({ ...c, id: c.slug })),
    ...buildUntestedBranchCases(),
  ];
  assert.equal(allCases.length, 13, 'expected 9 primary methods + 4 untested branch cases = 13');

  const targets = [];
  for (const tc of allCases) {
    const runDir = makeBaseRun(tmp, tc.slug, {
      dirName: tc.id,
      methodVisual: tc.visual,
      methodName: tc.name,
    });
    const renderRes = runCli(['render', runDir]);
    assert.equal(renderRes.status, 0, `[${tc.id}] render failed:\n${renderRes.stderr}`);

    const htmlPath = path.join(runDir, 'report.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    for (const diagramId of tc.expectedDiagrams) {
      assert.match(html, new RegExp(`data-diagram="${diagramId}"`), `[${tc.id}] missing diagram ${diagramId}`);
    }
    if (tc.extraCheck) tc.extraCheck(html);

    const checkRes = runCli(['check', runDir, '--no-register-handoff']);
    assert.equal(checkRes.status, 0, `[${tc.id}] quali check failed:\n${checkRes.stdout}\n${checkRes.stderr}`);

    targets.push({
      id: tc.id,
      htmlPath,
      outputDir: path.join(runDir, 'visual-smoke'),
      prefix: tc.id,
      skipPdf: true,
      captureScreenshots: false,
    });
  }

  const batchResults = await runVisualSmokeBatch(targets, { skipPdf: true, captureScreenshots: false });
  assert.equal(batchResults.length, 13);

  for (const res of batchResults) {
    assert.equal(res.status, 'PASS', `[${res.id}] visual-smoke failed:\n${res.failures.join('\n')}`);
    assert.deepEqual(res.failures, [], `[${res.id}] unexpected failures`);
    assert.equal(res.audit.hero_not_dark_slab, true, `[${res.id}] hero must not be dark slab`);
    assert.equal(res.audit.toc_not_dark_drawer, true, `[${res.id}] TOC must not be dark drawer`);
    assert.equal(res.audit.toc_rail_visible_desktop, true, `[${res.id}] sticky TOC rail must be visible on desktop`);
    assert.equal(res.audit.toc_rail_non_overlapping, true, `[${res.id}] TOC rail must not overlap main column`);
    assert.deepEqual(res.audit.watermark_overlaps_desktop, [], `[${res.id}] desktop watermark overlaps`);
    assert.deepEqual(res.audit.watermark_overlaps_desktop_1120, [], `[${res.id}] 1120px watermark overlaps`);
    assert.deepEqual(res.audit.watermark_overlaps_mobile, [], `[${res.id}] mobile watermark overlaps`);
    assert.deepEqual(res.audit.print.watermark_overlaps, [], `[${res.id}] print watermark overlaps`);
    assert.equal(res.audit.horizontal_overflow, false, `[${res.id}] desktop overflow`);
    assert.equal(res.audit.desktop_1120_overflow, false, `[${res.id}] 1120px desktop overflow`);
    assert.equal(res.audit.mobile_horizontal_overflow, false, `[${res.id}] mobile overflow`);
    assert.deepEqual(res.audit.console_errors, [], `[${res.id}] console errors`);
    assert.deepEqual(res.audit.page_errors, [], `[${res.id}] page errors`);
    assert.deepEqual(res.audit.duplicate_svg_ids, [], `[${res.id}] duplicate SVG IDs`);
    assert.ok(res.audit.svg_diagrams.length >= 1, `[${res.id}] missing svg.method-svg`);
    for (const d of res.audit.svg_diagrams) {
      assert.deepEqual(d.clipped_texts, [], `[${res.id}] diagram ${d.diagram} clipped_texts`);
      assert.deepEqual(d.overlapping_texts, [], `[${res.id}] diagram ${d.diagram} overlapping_texts`);
    }
  }
});

// ---------------------------------------------------------------------------
// 4. Ticket #09 Vertical Slice 1: Horizontal bar chart true-max & Swiss tokens
// ---------------------------------------------------------------------------

test('Slice 1 (SVG bar chart): highlights true maximum value(s) in #AE3A28 rather than index 0, with zero-radius Swiss bars and Chinese header', () => {
  const svg = renderHorizontalBarChartSvg({
    metrics: [
      { metric_id: 'm1', kind: 'ratio', label: '次要议题', numerator: 2, denominator: 10, report_tokens: ['20%', '2/10'] },
      { metric_id: 'm2', kind: 'ratio', label: '核心高频议题', numerator: 7, denominator: 10, report_tokens: ['70%', '7/10'] },
      { metric_id: 'm3', kind: 'ratio', label: '边界议题', numerator: 1, denominator: 10, report_tokens: ['10%', '1/10'] },
    ],
    ariaLabel: '编码频次分布测试图',
    diagramId: 'inductive-frequency-bars',
  });

  // Extract bar rects in order (excluding any tiny swatch rects if width <= 12)
  const barMatches = [...svg.matchAll(/<rect\b([^>]+)\/>/g)]
    .map((m) => m[1])
    .filter((attrs) => {
      const h = Number((attrs.match(/height="([^"]+)"/) || [])[1] || 0);
      const w = Number((attrs.match(/width="([^"]+)"/) || [])[1] || 0);
      return h >= 14 && w >= 6;
    });
  assert.equal(barMatches.length, 3, `expected 3 data bars, got ${barMatches.length}`);

  const fills = barMatches.map((attrs) => (attrs.match(/fill="([^"]+)"/) || [])[1]);
  assert.equal(fills[0], '#C6C6BE', `index 0 (20%) must be neutral #C6C6BE, got ${fills[0]}`);
  assert.equal(fills[1], '#AE3A28', `index 1 (70% true max) must be deep vermilion #AE3A28, got ${fills[1]}`);
  assert.equal(fills[2], '#C6C6BE', `index 2 (10%) must be neutral #C6C6BE, got ${fills[2]}`);

  // Zero rounded corners on bars, zero English monospace ALL-CAPS header
  for (const attrs of barMatches) {
    assert.doesNotMatch(attrs, /\brx="/, 'Swiss Editorial bars must be 0px sharp (no rx attribute)');
  }
  assert.doesNotMatch(svg, /DIRECT-LABELED CODED FREQUENCY/, 'must eliminate decorative English ALL-CAPS header');
  assert.match(svg, /#EFEFE9/i, 'row dividers must use faint #EFEFE9 hairline');
  assert.match(svg, /#1A1A18/i, 'baseline axis must use crisp ink #1A1A18');

  // Ties at true maximum must BOTH highlight in #AE3A28
  const tieSvg = renderHorizontalBarChartSvg({
    metrics: [
      { metric_id: 't1', kind: 'scalar', label: 'A项', value: 12, unit: '次', report_tokens: ['12次'] },
      { metric_id: 't2', kind: 'scalar', label: 'B项', value: 25, unit: '次', report_tokens: ['25次'] },
      { metric_id: 't3', kind: 'scalar', label: 'C项', value: 25, unit: '次', report_tokens: ['25次'] },
    ],
  });
  const tieFills = [...tieSvg.matchAll(/<rect\b([^>]+)\/>/g)]
    .map((m) => m[1])
    .filter((attrs) => Number((attrs.match(/height="([^"]+)"/) || [])[1] || 0) >= 14)
    .map((attrs) => (attrs.match(/fill="([^"]+)"/) || [])[1]);
  assert.deepEqual(tieFills, ['#C6C6BE', '#AE3A28', '#AE3A28'], 'tied true maxima must both highlight in #AE3A28');
});

// ---------------------------------------------------------------------------
// 5. Ticket #09 Vertical Slice 2: Zero MD English-enum leakage & no duplicate escHtml
// ---------------------------------------------------------------------------

test('Slice 2 (Localization & dedup): MD and HTML share Chinese status/role dictionary with zero raw English enum leakage, and escHtml reuses escXml', () => {
  // No duplicate escHtml implementation in method-renderers.mjs
  assert.equal(escHtml, escXml, 'method-renderers.mjs must reuse escXml from svg-layout.mjs without duplicate escHtml');
  const methodSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'method-renderers.mjs'), 'utf8');
  assert.doesNotMatch(methodSrc, /export function escHtml\b/, 'duplicate escHtml function definition must be deleted from method-renderers.mjs');

  const evidenceById = new Map([
    ['ev-01', { handle: 'E01', evidence_role: 'consumer_spontaneous', actor_identity: '林澈' }],
    ['ev-02', { handle: 'E02', evidence_role: 'consumer_spontaneous', actor_identity: '周明' }],
    ['ev-03', { handle: 'E03', evidence_role: 'consumer_spontaneous', actor_identity: '陈瑶' }],
    ['ev-04', { handle: 'E04', evidence_role: 'consumer_spontaneous', actor_identity: '赵宇' }],
  ]);
  const metricsById = new Map();

  const cases = buildAllNineMethodCases();
  const forbiddenEnums = [
    /\binsufficient\b/,
    /\bconditional\b/,
    /\bsupported\b/,
    /\bbrand_intent\b/,
    /\bconsumer_experience\b/,
    /\bcompetitor\b/,
    /\bdesired\b/,
    /\bmixed\b/,
    /\bearly_signal\b/,
    /\bestablished_community\b/,
    /\bevent_gathering\b/,
    /\bshared_preference\b/,
    /\bsignal\b/,
    /\bestablished\b/,
    /\bverified_official\b/,
    /\binferred_only\b/,
    /\btitle_only\b/,
  ];

  for (const tc of cases) {
    const out = renderMethodSection(tc.slug, tc.visual, { evidenceById, metricsById });
    for (const rx of forbiddenEnums) {
      assert.doesNotMatch(out.md, rx, `[${tc.slug}] report.md leaked raw English enum ${rx} in:\n${out.md}`);
    }
  }

  // Verify specific Chinese localized terms appear in MD
  const ogilvyOut = renderMethodSection('ogilvy', cases.find((c) => c.slug === 'ogilvy').visual, { evidenceById, metricsById });
  assert.match(ogilvyOut.md, /证据已支撑/);
  assert.match(ogilvyOut.md, /条件成立/);
  assert.match(ogilvyOut.md, /证据不足/);

  const needscopeOut = renderMethodSection('needscope', cases.find((c) => c.slug === 'needscope').visual, { evidenceById, metricsById });
  assert.match(needscopeOut.md, /品牌意图/);
  assert.match(needscopeOut.md, /消费体验/);
  assert.match(needscopeOut.md, /竞品参照/);
  assert.match(needscopeOut.md, /目标迁移/);

  const brqOut = renderMethodSection('brand-relationship', cases.find((c) => c.slug === 'brand-relationship').visual, { evidenceById, metricsById });
  assert.match(brqOut.md, /混合张力/);
  assert.match(brqOut.md, /证据已支撑/);
  assert.match(brqOut.md, /证据不足/);

  const commOut = renderMethodSection('brand-community', cases.find((c) => c.slug === 'brand-community').visual, { evidenceById, metricsById });
  assert.match(commOut.md, /早期社群信号/);
  assert.match(commOut.md, /早期信号/);
  assert.match(commOut.md, /证据不足/);
});

// ---------------------------------------------------------------------------
// 6. Ticket #09 Vertical Slice 3: Structural SVG bug reproducers
//    - levi-strauss >3 hypotheses (no silent .slice(0, 3) truncation)
//    - brand-relationship 5+ events vertical rail exact center alignment
//    - NeedScope deterministic unique marker IDs (no hardcoded id="ns-arrow")
// ---------------------------------------------------------------------------

test('Slice 3 (SVG bugs): levi-strauss renders >3 hypotheses without truncation, brand-relationship 5+ rail aligns exactly to node centers, and NeedScope marker IDs are unique & deterministic', () => {
  const emptyDeps = { evidenceById: new Map(), metricsById: new Map() };

  // 3a. levi-strauss with 5 hypotheses -> ALL 5 must appear inside the SVG
  const fiveHypotheses = [1, 2, 3, 4, 5].map((n) => ({
    title: `趋势假设编号${n}·隐性结构迁徙`,
    shift: `从显性参数转向第${n}类隐性日常体验支撑`,
    trigger: `触发条件${n}`,
    observable_signal: `可观测信号${n}`,
    invalidation: `失效边界${n}`,
    confidence: n <= 2 ? '高' : n <= 4 ? '中' : '低',
  }));
  const lsOut = renderMethodSection('levi-strauss', {
    headline: '五条可证伪趋势假设完整拓扑验证',
    opposition: {
      pole_a: '极限硬核装备',
      pole_a_evidence: '专业防撞与冗余参数',
      pole_b: '轻装无感日常',
      pole_b_evidence: '日常通勤轻松零负担',
      mediator: '超长模块化隐性承托与全天候轻量切换系统介质结构枢纽',
      mediator_status: '早期涌现中介项',
    },
    transformation: {
      formula: 'f_防护(专业) : f_轻盈(日常) :: f_隐性承托(日常) : f_去冗余(专业)',
      explanation: '专业可靠性转化为隐性承托。',
    },
    trend_hypotheses: fiveHypotheses,
  }, emptyDeps);

  const lsSvgMatch = lsOut.html.match(/<svg\b[^>]*data-diagram="levi-strauss-topology"[\s\S]*?<\/svg>/);
  assert.ok(lsSvgMatch, 'missing levi-strauss-topology SVG');
  for (const h of fiveHypotheses) {
    assert.ok(
      lsSvgMatch[0].includes(h.title.slice(0, 8)),
      `levi-strauss SVG silently truncated hypothesis "${h.title}"`,
    );
  }

  // 3b. brand-relationship 5+ event vertical rail exact center alignment
  const br5Visual = buildUntestedBranchCases().find((c) => c.id === 'brand-relationship-5-events').visual;
  const brOut = renderMethodSection('brand-relationship', br5Visual, emptyDeps);
  const brSvgMatch = brOut.html.match(/<svg\b[^>]*data-diagram="brand-relationship-timeline"[\s\S]*?<\/svg>/);
  assert.ok(brSvgMatch, 'missing brand-relationship-timeline SVG');
  const brSvg = brSvgMatch[0];

  const nodeCys = [...brSvg.matchAll(/<circle\b[^>]*cx="170"[^>]*cy="([^"]+)"/g)].map((m) => Number(m[1]));
  assert.equal(nodeCys.length, 5, `expected 5 vertical rail circles at cx=170, got ${nodeCys.length}`);
  const railLineMatch = brSvg.match(/<line\b[^>]*x1="170"[^>]*y1="([^"]+)"[^>]*x2="170"[^>]*y2="([^"]+)"/);
  assert.ok(railLineMatch, 'missing vertical rail line at x=170');
  const spineY1 = Number(railLineMatch[1]);
  const spineY2 = Number(railLineMatch[2]);
  assert.equal(spineY1, nodeCys[0], `vertical spine y1 (${spineY1}) must equal first node center cy (${nodeCys[0]})`);
  assert.equal(spineY2, nodeCys[nodeCys.length - 1], `vertical spine y2 (${spineY2}) must equal last node center cy (${nodeCys[nodeCys.length - 1]})`);

  // 3c. NeedScope unique deterministic marker ID (never global id="ns-arrow")
  const nsBase = buildAllNineMethodCases().find((c) => c.slug === 'needscope').visual;
  const nsOut1 = renderMethodSection('needscope', nsBase, emptyDeps);
  const nsOut1Repeat = renderMethodSection('needscope', nsBase, emptyDeps);
  const nsAlt = structuredClone(nsBase);
  nsAlt.markers[0].angle_deg = 215;
  const nsOut2 = renderMethodSection('needscope', nsAlt, emptyDeps);

  assert.doesNotMatch(nsOut1.html, /id="ns-arrow"/, 'NeedScope must NOT hardcode global id="ns-arrow"');
  const id1 = (nsOut1.html.match(/<marker\s+id="([^"]+)"/) || [])[1];
  const id1Repeat = (nsOut1Repeat.html.match(/<marker\s+id="([^"]+)"/) || [])[1];
  const id2 = (nsOut2.html.match(/<marker\s+id="([^"]+)"/) || [])[1];
  assert.ok(id1, 'NeedScope SVG must define a deterministic marker ID');
  assert.equal(id1, id1Repeat, 'NeedScope marker ID must be deterministic for identical input');
  assert.notEqual(id1, id2, 'Distinct NeedScope diagrams must generate distinct marker IDs');
});

// ---------------------------------------------------------------------------
// 7. Ticket #09 Vertical Slice 4: Unified Swiss Editorial Visual System Invariants
// ---------------------------------------------------------------------------

test('Slice 4 (Swiss Paper-White Editorial): shell and all 9 method outputs use confirmed Mode 1 tokens, zero retired #111 dark hero/drawer, aged paper, Songti, 9 muddy colors, rounded cages, pills, or English ALL-CAPS', () => {
  const shell = fs.readFileSync(SHELL_PATH, 'utf8');
  const styleGuide = fs.readFileSync(path.join(ROOT, 'assets', 'report-style-guide.md'), 'utf8');

  // Required calibrated Swiss Paper-White Mode 1 tokens in report-shell.html
  for (const tok of [
    '#FAFAF8', '#FFFFFF', '#F5F5F0',
    '#1A1A18', '#4A4A45', '#767670',
    '#EFEFE9', '#E2E2DA', '#AE3A28',
    '#FAF2F0', '#C6C6BE', '#73736D',
  ]) {
    assert.match(shell, new RegExp(tok, 'i'), `report-shell.html missing calibrated Swiss Mode 1 token ${tok}`);
  }

  // Forbidden legacy tokens, retired #111 dark hero / #B8321A, decorative colored top strips, fonts, rounded cages, pills, and decorative English ALL-CAPS in shell
  const forbiddenShellPatterns = [
    /#111111/i,
    /#B8321A/i,
    /#787872/i,
    /border-top\s*:\s*[23]px\s+solid\s+(?:var\(--accent\)|#AE3A28|#B8321A)/i,
    /#F5F2EB/i,
    /#FDFCF9/i,
    /#171816/i,
    /Songti SC|Noto Serif|STSong/i,
    /#8C3F30|#8A6320|#743949|#2E4A68|#244763|#2B5B5E|#2D5A47|#2F506B|#2F4F66/i,
    /border-radius\s*:\s*(?:999px|14px|16px|12px|10px)/i,
    /EXECUTIVE ANSWER|WHAT TO DO|DATA SOURCES|AUDIT TRAIL · COLLAPSED APPENDIX|Evidence-led qualitative monograph/,
  ];
  for (const rx of forbiddenShellPatterns) {
    assert.doesNotMatch(shell, rx, `report-shell.html must not contain legacy pattern ${rx}`);
  }

  // Style guide must reflect confirmed Swiss Paper-White tokens & zero retired dark hero/drawer descriptions
  assert.match(styleGuide, /#FAFAF8/i);
  assert.match(styleGuide, /#1A1A18/i);
  assert.match(styleGuide, /#AE3A28/i);
  assert.match(styleGuide, /#767670/i);
  assert.match(styleGuide, /#E2E2DA/i);
  assert.match(styleGuide, /#EFEFE9/i);
  assert.doesNotMatch(styleGuide, /#111111|#B8321A|#F5F2EB|#787872|纯黑顶部锚定块|左侧纯黑目录导航|Mode 1/i);

  // Code hygiene: zero retired hex comments in method-renderers.mjs & up-to-date corpus-core.mjs header
  const methodRenderersSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'method-renderers.mjs'), 'utf8');
  assert.doesNotMatch(methodRenderersSrc, /#F6F6F2|#F1F1EC|#FAF1EF/i, 'method-renderers.mjs must not keep retired hex comments');
  const corpusCoreHead = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'corpus-core.mjs'), 'utf8').split('\n').slice(0, 15).join('\n');
  assert.match(corpusCoreHead, /prepack/i, 'corpus-core.mjs header must document prepack');
  assert.match(corpusCoreHead, /expand/i, 'corpus-core.mjs header must document expand');
  assert.match(corpusCoreHead, /analysis-dataset\.jsonl/, 'corpus-core.mjs header must reference analysis-dataset.jsonl');

  // All 9 method HTML/SVG outputs must obey Swiss Editorial purity
  const evidenceById = new Map([
    ['ev-01', { handle: 'E01', evidence_role: 'consumer_spontaneous', actor_identity: '林澈' }],
    ['ev-02', { handle: 'E02', evidence_role: 'consumer_spontaneous', actor_identity: '周明' }],
    ['ev-03', { handle: 'E03', evidence_role: 'consumer_spontaneous', actor_identity: '陈瑶' }],
    ['ev-04', { handle: 'E04', evidence_role: 'consumer_spontaneous', actor_identity: '赵宇' }],
  ]);
  const metricsById = new Map();
  const forbiddenRenderedPatterns = [
    /#787872|#F5F2EB|#FDFCF9|#8C3F30|#8A6320|#743949|#2E4A68|#244763|#2B5B5E|#2D5A47|#2F506B|#2F4F66/i,
    /Songti SC|Noto Serif|STSong/i,
    /\brx="(?:[89]|1[0-4])"/,
    /status-pill/,
    /MARKER DIRECTORY|EXTROVERTED|INTROVERTED|AFFILIATIVE|INDIVIDUALISTIC|STOP · CATEGORY|START · VISION|FRICTION|POLE A ·|POLE B ·|OPPOSITION AXIS|MEDIATOR &amp; TRANSFORMATION|BRAND HUB|NON-SCORED BRQ|CHRONOLOGICAL RELATIONSHIP EVENTS|A-C-V LADDER|DIRECT-LABELED CODED FREQUENCY|MULTI-BRAND GWTB MATRIX|ONE BRAND · ONE STRATEGY|OFFICIALITY &amp; EVIDENCE COVERAGE|FALSIFIABLE HYPOTHESIS|POSITIONING GAP|BOUNDARIES &amp; MEMBER ROLES|MAINTENANCE ·|FRACTURE RISK ·|INDUCTIVE THEMATIC ANALYSIS|OGILVY DEPTH MAP|EMOTIVE POSITIONING SPACE|CONVENTION → FRICTION|STRUCTURAL BINARY|JTBD &amp; MEANS-END|BRAND RELATIONSHIP ·|BRAND COMMUNITY ·/,
  ];

  for (const tc of [...buildAllNineMethodCases(), ...buildUntestedBranchCases()]) {
    const out = renderMethodSection(tc.slug, tc.visual, { evidenceById, metricsById });
    for (const rx of forbiddenRenderedPatterns) {
      assert.doesNotMatch(out.html, rx, `[${tc.id || tc.slug}] rendered HTML/SVG violated Swiss Editorial invariant ${rx}`);
    }

    // Automated guard: ZERO thin decorative colored/structural SVG <rect> strips (width <= 12 or height <= 12)
    // across method structural diagrams (excluding horizontal bar-chart data bars & square geometric markers).
    const svgMatches = [...out.html.matchAll(/<svg\b[^>]*data-diagram="([^"]+)"[^>]*>[\s\S]*?<\/svg>/g)];
    for (const m of svgMatches) {
      const diagramId = m[1];
      if (diagramId === 'inductive-frequency-bars') continue;
      const svgText = m[0];
      const rectMatches = [...svgText.matchAll(/<rect\b([^>]*)\/>/g)];
      for (const rm of rectMatches) {
        const attrs = rm[1];
        const w = Number((attrs.match(/\bwidth="([^"]+)"/) || [])[1]);
        const h = Number((attrs.match(/\bheight="([^"]+)"/) || [])[1]);
        const fill = ((attrs.match(/\bfill="([^"]+)"/) || [])[1] || '').toUpperCase();
        if (!Number.isFinite(w) || !Number.isFinite(h)) continue;
        const isSquareMarker = Math.abs(w - h) <= 1 && w <= 12;
        if (isSquareMarker) continue;
        const isThinStrip = (w <= 12 && h > 12) || (h <= 12 && w > 12);
        assert.equal(
          isThinStrip,
          false,
          `[${tc.id || tc.slug} / ${diagramId}] forbidden thin decorative SVG <rect> strip found (w=${w}, h=${h}, fill=${fill}): ${rm[0]}`,
        );
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 8. Ticket #09 Vertical Slice 5: Long-label & >3-hypotheses Chromium zero-clip stress test
// ---------------------------------------------------------------------------

test('Slice 5 (Chromium stress): long Chinese labels across gwtb, levi-strauss (5 hypotheses), needscope, brand-relationship, and brand-community pass visual-smoke with 0 clips/overlaps', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-stress-vsmoke-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const stressCases = [
    {
      id: 'stress-levi-5',
      slug: 'levi-strauss',
      name: 'Lévi-Strauss 五分支长中介压测',
      visual: {
        headline: '长中介标题与五条趋势假设的完整瑞士无框拓扑校验',
        opposition: {
          pole_a: '极限专业防护与重装结构冗余',
          pole_a_evidence: '强调硬壳防撞、全天候极限参数与专业背负系统。',
          pole_b: '城市轻装日常与无感随行松弛感',
          pole_b_evidence: '通勤与短途出行反复偏好零负担、不突兀的轻巧器物。',
          mediator: '模块化隐性承托与全天候轻量快速切换结构枢纽机制',
          mediator_status: '早期涌现跨场景中介项',
        },
        transformation: {
          formula: 'f_防护(专业) : f_轻盈(日常) :: f_隐性承托(日常) : f_去冗余(专业)',
          explanation: '专业可靠性正从厚重外显符号转为藏于日常器物内的隐性承托。',
        },
        trend_hypotheses: [1, 2, 3, 4, 5].map((n) => ({
          title: `趋势假设 ${n}：隐性轻承托替代外显硬核参数符号`,
          shift: `第 ${n} 条演化路径指向通勤与周末短途边界持续消融。`,
          trigger: `高频混合出行触发第 ${n} 类体验迁移。`,
          observable_signal: `更多原声同时提及轻便稳定与日常不违和。`,
          invalidation: `若硬壳极端防护重新成为主流诉求则该路径失效。`,
          confidence: n <= 2 ? '高' : n <= 4 ? '中' : '低',
        })),
      },
    },
    {
      id: 'stress-gwtb-long',
      slug: 'gwtb',
      name: 'GWTB 超长品牌名与官方性压测',
      visual: {
        headline: '多品牌超长名称与复杂官方性口径折行保护校验',
        mode: 'multi-brand',
        brands: [
          {
            brand: '星辰轻行都市机能实验室旗舰系列',
            officiality_note: '官方认证品牌主账号完整正文与产品页原文交叉核验',
            official_coverage: 'verified_official',
            confidence: '高',
            get: { statement: '高频跨场景都市通勤人群', reason: '强调日常减负与全天候稳定', evidence_ids: ['ev-01'] },
            who: { statement: '拒绝为低频极限场景每天负重', reason: '痛点集中于重量与肩带压迫', evidence_ids: ['ev-02'] },
            to: { statement: '将轻承托结构纳入工作日默认装备', reason: '降低换包切换摩擦', evidence_ids: ['ev-01'] },
            by: { statement: '实测日常背负数据替代极限探险叙事', reason: '提升真实可信度', evidence_ids: ['ev-03'] },
          },
          {
            brand: '北径轻量化近郊探索工坊户外线',
            officiality_note: '仅见社媒标题与评论碎片，诚实降级为标题层推断口径',
            official_coverage: 'title_only',
            confidence: '低',
            get: { statement: '周末轻徒步与短途出行尝试者', reason: '聚焦半日轻装出行场景', evidence_ids: ['ev-02'] },
            who: { statement: '担心轻装结构在易损物品防护上失守', reason: '存在明确防护底线担忧', evidence_ids: ['ev-04'] },
            to: { statement: '在轻便与局部防护之间寻找平衡方案', reason: '避免单一极端取舍', evidence_ids: ['ev-04'] },
            by: { statement: '突出轻量护壳结构（待官方正文核验）', reason: '标题线索不可直接升格', evidence_ids: ['ev-03'] },
          },
        ],
        officiality_review: ['验证长品牌名与长官方性注释在零圆角网格内自动折行零裁切。'],
      },
    },
    {
      id: 'stress-br-long',
      slug: 'brand-relationship',
      name: '品牌关系超长信号标签压测',
      visual: {
        headline: '五阶段超长关系信号标签在垂直时间轴中的折行与对齐校验',
        diagnostic_level: 'relationship_signal',
        events: [
          { stage: '初次触达与口碑种草阶段', event: '因通勤减重与轻便稳定口碑开始关注品牌并加入备选', actor_signal: '高频通勤轻量化触发与轻负担预期建立', evidence_ids: ['ev-01'] },
          { stage: '首次主力购入验证阶段', event: '购入基础轻装单品用于每日上下班随身携带', actor_signal: '日常通勤顺手与重量控制初步验证', evidence_ids: ['ev-01'] },
          { stage: '周末近郊跨场景考验阶段', event: '半日短途徒步暴露肩带勒肩与承重稳定性拉扯', actor_signal: '跨场景承托不足引发持续体验摩擦', evidence_ids: ['ev-02'] },
          { stage: '官方极限传播落差阶段', event: '看到硬核极限装备宣传与自身日常节奏产生明显疏离', actor_signal: '传播语境过重导致身份认同错位', evidence_ids: ['ev-03'] },
          { stage: '条件性留存与边界分化', event: '工作日继续使用但易损物品出行仍保留硬壳备选', actor_signal: '功能依恋尚存但防撞边界形成分流', evidence_ids: ['ev-04'] },
        ],
        dimensions: [
          { name: '爱与激情', status: 'insufficient', summary: '以功能权衡为主，缺少强烈情感依恋原音。', evidence_ids: ['ev-01'] },
          { name: '自我联结', status: 'mixed', summary: '认同轻装节奏但抗拒极限硬核人设。', counter: '部分用户看重硬壳保护感。', evidence_ids: ['ev-03', 'ev-04'] },
          { name: '行为相互依赖', status: 'supported', summary: '高频工作日通勤形成稳定习惯依赖。', evidence_ids: ['ev-01', 'ev-02'] },
          { name: '承诺', status: 'insufficient', summary: '缺少跨周期复购与抗流失记录。', evidence_ids: ['ev-02'] },
          { name: '亲密感', status: 'insufficient', summary: '未见双向互动与深度理解记忆。', evidence_ids: ['ev-03'] },
          { name: '品牌伙伴品质', status: 'mixed', summary: '轻便获认可，但重量与宣传落差削弱信任。', counter: '硬壳保护表现仍被视为底线。', evidence_ids: ['ev-02', 'ev-04'] },
        ],
        maintenance_and_fracture: {
          maintenance: '工作日轻便顺手体验构成基础黏性。',
          fracture: '近郊负重摩擦与极限宣传叠加导致心理疏离。',
        },
      },
    },
    {
      id: 'stress-needscope-long',
      slug: 'needscope',
      name: 'NeedScope 长节点标题压测',
      visual: {
        headline: 'NeedScope 右侧编号目录长标题与坐标注记零碰撞校验',
        markers: [
          { label: '目标品牌现有官方传播意图定位区位', role: 'brand_intent', angle_deg: 205, radius: 0.68, uncertainty_radius: 0.12, space: 'Blue', note: '偏理性专业掌控与克制工具感表达' },
          { label: '目标品牌高频消费者日常实际体验感知', role: 'consumer_experience', angle_deg: 250, radius: 0.56, uncertainty_radius: 0.14, space: 'Brown', note: '偏实用安稳且略有保守沉重感' },
          { label: '目标品牌建议迁移之审美个性探索新位', role: 'desired', angle_deg: 315, radius: 0.65, uncertainty_radius: 0.15, space: 'Orange', note: '亲和开放兼具利落审美体面' },
          { label: '主流竞品甲·街头外放社交表达阵营', role: 'competitor', angle_deg: 42, radius: 0.72, uncertainty_radius: 0.11, space: 'Yellow', note: '强社交外放与高调视觉识别' },
        ],
        gap: {
          current_position: '谨慎实用的工具保守区',
          desired_position: '亲和开放的轻日常审美区',
          explanation: '通过去除极限装备说教，将体验重心拉向轻快利落的日常陪伴。',
        },
      },
    },
  ];

  const targets = [];
  for (const tc of stressCases) {
    const runDir = makeBaseRun(tmp, tc.slug, {
      dirName: tc.id,
      methodVisual: tc.visual,
      methodName: tc.name,
    });
    const renderRes = runCli(['render', runDir]);
    assert.equal(renderRes.status, 0, `[${tc.id}] render failed:\n${renderRes.stderr}`);
    const checkRes = runCli(['check', runDir, '--no-register-handoff']);
    assert.equal(checkRes.status, 0, `[${tc.id}] check failed:\n${checkRes.stdout}\n${checkRes.stderr}`);
    targets.push({
      id: tc.id,
      htmlPath: path.join(runDir, 'report.html'),
      outputDir: path.join(runDir, 'visual-smoke'),
      prefix: tc.id,
      skipPdf: true,
      captureScreenshots: false,
    });
  }

  const results = await runVisualSmokeBatch(targets, { skipPdf: true, captureScreenshots: false });
  for (const res of results) {
    assert.equal(res.status, 'PASS', `[${res.id}] stress visual-smoke failed:\n${res.failures.join('\n')}`);
    assert.deepEqual(res.audit.duplicate_svg_ids, [], `[${res.id}] duplicate SVG IDs`);
    for (const d of res.audit.svg_diagrams) {
      assert.deepEqual(d.clipped_texts, [], `[${res.id}] diagram ${d.diagram} clipped_texts`);
      assert.deepEqual(d.overlapping_texts, [], `[${res.id}] diagram ${d.diagram} overlapping_texts`);
    }
  }
});

// ---------------------------------------------------------------------------
// 9. Ticket Q-04 Progressive Disclosure & Consolidated Theme/Claim Hierarchy
// ---------------------------------------------------------------------------

test('Q-04 Progressive Disclosure: consolidates theme/claim hierarchy, caps inline verbatims at 1–2, folds extra supports/counters/metrics/themes into <details>, while report.md stays 100% expanded with SHA-256 parity', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-q04-disclosure-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const runDir = path.join(tmp, 'run');
  fs.mkdirSync(runDir, { recursive: true });

  const csvRows = [
    'id,author,role,text',
    'r1,林一,consumer_spontaneous,"每天通勤步行两万步脚底依然稳妥不累。"',
    'r2,周二,consumer_spontaneous,"前掌加宽设计对宽脚友好，站立一整天没有压迫感。"',
    'r3,陈三,consumer_spontaneous,"老款网面透气轻便，已经连续回购第二双上班穿。"',
    'r4,赵四,consumer_spontaneous,"足弓承托够扎实，走完周末近郊徒步脚后跟也不酸。"',
    'r5,吴五,consumer_spontaneous,"休闲复古版鞋垫偏薄偏硬，连续逛街半天脚心发疼。"',
    'r6,郑六,consumer_spontaneous,"同款换了新配色后鞋头收窄挤脚，最后只能办理退货。"',
  ].join('\n');
  fs.writeFileSync(path.join(runDir, 'sample.csv'), `${csvRows}\n`, 'utf8');

  const cfgPath = path.join(runDir, 'corpus-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    datasets: [{
      dataset_id: 'shoe-src',
      path: 'sample.csv',
      format: 'csv',
      provenance: 'source',
      coverage_status: 'full',
      read_scope: '全部 6 条合成测试语料',
      text_fields: ['text'],
      locator_fields: ['id'],
      actor_field: 'author',
      evidence_role_field: 'role',
    }],
  }, null, 2));
  assert.equal(runCli(['ingest', cfgPath, runDir]).status, 0);

  const evidenceDoc = {
    schema_version: '2.0',
    entries: [
      { evidence_id: 'ev-01', handle: 'E01', record_id: 'shoe-src__r1', source_id: 'shoe-src', dataset_id: 'shoe-src', locator: 'r1', actor_identity: '林一', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', text: '每天通勤步行两万步脚底依然稳妥不累', context: '通勤体验' },
      { evidence_id: 'ev-02', handle: 'E02', record_id: 'shoe-src__r2', source_id: 'shoe-src', dataset_id: 'shoe-src', locator: 'r2', actor_identity: '周二', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', text: '前掌加宽设计对宽脚友好，站立一整天没有压迫感', context: '宽脚反馈' },
      { evidence_id: 'ev-03', handle: 'E03', record_id: 'shoe-src__r3', source_id: 'shoe-src', dataset_id: 'shoe-src', locator: 'r3', actor_identity: '陈三', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', text: '老款网面透气轻便，已经连续回购第二双上班穿', context: '复购评论' },
      { evidence_id: 'ev-04', handle: 'E04', record_id: 'shoe-src__r4', source_id: 'shoe-src', dataset_id: 'shoe-src', locator: 'r4', actor_identity: '赵四', identity_status: 'inferred', evidence_role: 'consumer_spontaneous', text: '足弓承托够扎实，走完周末近郊徒步脚后跟也不酸', context: '徒步反馈' },
      { evidence_id: 'ev-05', handle: 'E05', record_id: 'shoe-src__r5', source_id: 'shoe-src', dataset_id: 'shoe-src', locator: 'r5', actor_identity: '吴五', identity_status: 'inferred', evidence_role: 'counter_signal', text: '休闲复古版鞋垫偏薄偏硬，连续逛街半天脚心发疼', context: '休闲线反证' },
      { evidence_id: 'ev-06', handle: 'E06', record_id: 'shoe-src__r6', source_id: 'shoe-src', dataset_id: 'shoe-src', locator: 'r6', actor_identity: '郑六', identity_status: 'inferred', evidence_role: 'counter_signal', text: '同款换了新配色后鞋头收窄挤脚，最后只能办理退货', context: '楦型反证' },
    ],
  };

  const claimsDoc = {
    schema_version: '2.0',
    claims: [
      {
        claim_id: 'C01',
        title: '稳定承托与宽前掌构成正向口碑基本盘',
        claim: '在已读样本中，高步数通勤与宽脚适配高度集中于正向脚感表达，但休闲支线存在硬薄鞋垫与楦型收窄分化。',
        reasoning: '四位独立发言者分别从步行承托、宽前掌空间、透气复购与足弓支撑给出正向描述。',
        support_ids: ['ev-01', 'ev-02', 'ev-03', 'ev-04'],
        counter_ids: ['ev-05', 'ev-06'],
        confidence: '高',
        confidence_reason: '四位独立发言者交叉佐证且附两条明确支线反证。',
        boundary: '仅覆盖当前 6 条测试样本，不代表全渠道退货率。',
        status: 'approved',
      },
      {
        claim_id: 'C02',
        title: '休闲支线鞋垫与配色楦型呈现集中摩擦',
        claim: '在已读样本中，负向退货线索集中于休闲款鞋垫偏硬与换色收窄问题。',
        reasoning: '两位独立发言者分别指出鞋垫支撑不足与新配色挤脚引发退货。',
        support_ids: ['ev-05', 'ev-06'],
        counter_ids: [],
        counter_search_note: '已在全量 6 条样本检索「休闲」「配色」「鞋垫」等词，未见对休闲复古款鞋垫的正面反例。',
        confidence: '中',
        confidence_reason: '两位独立发言者指出不同支线摩擦，但未覆盖全部配色批次。',
        boundary: '仅限样本内休闲复古款与新配色提及，不可外推至专业跑鞋线。',
        status: 'approved',
      },
    ],
  };

  const metricsDoc = {
    schema_version: '2.0',
    metrics: [
      {
        metric_id: 'm-t1',
        kind: 'ratio',
        label: 'T1 正向脚感与宽楦承托',
        numerator: 4,
        denominator: 6,
        percentage: 66.7,
        partition_id: 'theme-main',
        filter: '全部 6 条有效评论',
        generation: '模型编码聚合',
        report_tokens: ['4/6', '66.7%'],
      },
      {
        metric_id: 'm-t2',
        kind: 'ratio',
        label: 'T2 休闲支线鞋垫与楦型摩擦',
        numerator: 2,
        denominator: 6,
        percentage: 33.3,
        partition_id: 'theme-main',
        filter: '全部 6 条有效评论',
        generation: '模型编码聚合',
        report_tokens: ['2/6', '33.3%'],
      },
    ],
  };

  const reportSpec = {
    schema_version: '2.0',
    method: 'inductive-thematic',
    meta: {
      title: '渐进折叠与主题合并验证报告',
      subtitle: '验证主栏精选原音、原生折叠披露与全展开 Markdown 同源一致性。',
      method_name: '通用归纳主题分析',
      report_type: '定性主题诊断',
      data_scope: '6 条合成体验评论',
      date_range: '2026-12',
      sample_size: '6 条逻辑记录',
      analysis_date: '2026-12-11',
    },
    executive: {
      headline: '宽前掌与稳承托守住基本盘，但休闲支线鞋垫与配色楦型呈现分化。',
      summary: '在 6 条样本中，正向脚感与宽楦承托占 4/6（66.7%），休闲支线鞋垫与楦型摩擦占 2/6（33.3%）。',
      key_conclusions: [
        '正向脚感与宽楦承托占 4/6（66.7%），集中于高步数通勤与宽脚场景。',
        '休闲支线鞋垫与楦型摩擦占 2/6（33.3%），直接伴随脚心发疼与退货。',
        '正向口碑与支线摩擦在样本中清晰分层，需按产品线分别核验。',
      ],
      recommendations: [
        '在商品说明中区分稳定承托款与休闲复古款的鞋垫及楦型参数。',
      ],
      overall_confidence: '中',
      decision_boundary: '仅限当前 6 条测试样本，不外推总体比例。',
      confirmation_scope: '已确认采用通用归纳主题分析路线。',
    },
    data_sources: [{
      source_id: 'shoe-src',
      label: '合成鞋类体验评论',
      provenance: 'source',
      coverage: 'full',
      record_count: 6,
      evidence_role: 'consumer_spontaneous',
      notes: '含正向与支线反证样本',
    }],
    sample_ledger: ['共纳入 6 条逻辑记录，零空文本。'],
    field_and_role_ledger: ['全部样本保留发言者与语境字段。'],
    method_visual: {
      headline: '两大归纳主题揭示基本盘与支线分化',
      diagnostic_level: 'full_thematic',
      codebook_summary: '全部 6 条记录归并为 2 个互斥主题并关联对应主张。',
      frequency_metric_ids: ['m-t1', 'm-t2'],
      themes: [
        {
          theme_id: 'T1',
          name: '正向脚感与宽楦承托',
          definition: '通勤高步数、宽前掌适配与足弓承托的正向体验。',
          count: 4,
          denominator: 6,
          percentage: 66.7,
          metric_id: 'm-t1',
          tension: '主力款高满意度与休闲支线退货并存。',
          segment_contrast: '高步数通勤与宽脚用户偏向正向复购。',
          counter_note: '休闲款硬鞋垫与收窄配色构成明确边界。',
          evidence_ids: ['ev-01', 'ev-02', 'ev-03', 'ev-04'],
          claim_ids: ['C01'],
        },
        {
          theme_id: 'T2',
          name: '休闲支线鞋垫与楦型摩擦',
          definition: '休闲复古款鞋垫偏硬及换色收窄引发的不适与退货。',
          count: 2,
          denominator: 6,
          percentage: 33.3,
          metric_id: 'm-t2',
          tension: '外观配色吸引力与脚感一致性之间存在落差。',
          counter_note: '未覆盖全部批次与专业跑鞋线。',
          evidence_ids: ['ev-05', 'ev-06'],
          claim_ids: ['C02'],
        },
      ],
    },
    claim_refs: ['C01', 'C02'],
    metric_refs: ['m-t1', 'm-t2'],
    appendix: {
      sampling: ['全量 6 条纳入编码。'],
      parameters: ['采用单标签互斥主题编码。'],
      limitations: ['合成样本仅用于排版与门禁校验。'],
      next_steps: ['在真实大样本上复核各支线分布。'],
    },
  };

  fs.writeFileSync(path.join(runDir, 'evidence-index.json'), JSON.stringify(evidenceDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'claim-ledger.json'), JSON.stringify(claimsDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'metrics-ledger.json'), JSON.stringify(metricsDoc, null, 2));
  fs.writeFileSync(path.join(runDir, 'report-spec.json'), JSON.stringify(reportSpec, null, 2));

  const renderRes = runCli(['render', runDir]);
  assert.equal(renderRes.status, 0, `render failed: ${renderRes.stderr}`);
  const checkRes = runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(checkRes.status, 0, `check failed:\n${checkRes.stdout}\n${checkRes.stderr}`);

  const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
  const md = fs.readFileSync(path.join(runDir, 'report.md'), 'utf8');

  // 1. All <details> start collapsed by default
  assert.doesNotMatch(html, /<details\b[^>]*\bopen\b/i, 'all <details> blocks in HTML must start collapsed');

  // 2. Method section folds duplicate theme cards into <details data-fold="theme-breakdown">
  const methodSecMatch = html.match(/<section\b[^>]*id="method-inductive"[\s\S]*?<\/section>/);
  assert.ok(methodSecMatch, 'missing #method-inductive section');
  const methodSec = methodSecMatch[0];
  assert.match(methodSec, /data-diagram="inductive-frequency-bars"/, 'bar chart SVG must remain visible in #method-inductive');
  assert.match(methodSec, /<details\b[^>]*data-fold="theme-breakdown"/, 'inductive theme breakdown cards must fold inside <details data-fold="theme-breakdown">');
  const methodOutsideDetails = methodSec.replace(/<details\b[\s\S]*?<\/details>/g, '');
  assert.doesNotMatch(methodOutsideDetails, /<article\s+class="finding"/, 'must NOT duplicate top-level theme finding cards outside <details>');

  // 3. Findings section merges theme anchor badge into C01, caps inline quotes at 2, and folds extra supports + counters
  const c01Match = html.match(/<article\b[^>]*data-claim-id="C01"[\s\S]*?<\/article>/);
  assert.ok(c01Match, 'missing C01 finding card');
  const c01Html = c01Match[0];
  assert.match(c01Html, /T1/, 'C01 card should surface its merged theme anchor T1');
  const c01InlineMatch = c01Html.match(/<ul\s+class="evidence evidence--inline">([\s\S]*?)<\/ul>/);
  assert.ok(c01InlineMatch, 'C01 must render curated inline verbatims in ul.evidence--inline');
  const c01InlineItems = [...c01InlineMatch[1].matchAll(/<li\b/g)];
  assert.equal(c01InlineItems.length, 2, `C01 must show exactly 2 curated inline verbatims, got ${c01InlineItems.length}`);
  assert.ok(c01InlineMatch[1].includes('[E01]') && c01InlineMatch[1].includes('[E02]'), 'C01 inline list must contain E01 and E02');
  assert.equal(c01InlineMatch[1].includes('[E03]'), false, 'E03 must be folded out of inline list');

  const c01ExtraMatch = c01Html.match(/<details\b[^>]*data-fold="extra-supports"[\s\S]*?<\/details>/);
  assert.ok(c01ExtraMatch, 'C01 with 4 supports must fold remaining supports into <details data-fold="extra-supports">');
  assert.ok(c01ExtraMatch[0].includes('[E03]') && c01ExtraMatch[0].includes('[E04]'), 'extra-supports fold must hold E03 and E04');

  const c01CounterMatch = c01Html.match(/<details\b[^>]*data-fold="counter-evidence"[\s\S]*?<\/details>/);
  assert.ok(c01CounterMatch, 'C01 counter-evidence must fold into <details data-fold="counter-evidence">');
  assert.ok(c01CounterMatch[0].includes('[E05]') && c01CounterMatch[0].includes('[E06]'), 'counter-evidence fold must hold E05 and E06');

  // C02 with 2 supports & counter_search_note: 2 inline, no extra-supports fold, counter search note folded
  const c02Match = html.match(/<article\b[^>]*data-claim-id="C02"[\s\S]*?<\/article>/);
  assert.ok(c02Match, 'missing C02 finding card');
  const c02Html = c02Match[0];
  assert.doesNotMatch(c02Html, /data-fold="extra-supports"/, 'C02 with <=2 supports must not emit empty extra-supports fold');
  const c02CounterMatch = c02Html.match(/<details\b[^>]*data-fold="counter-evidence"[\s\S]*?<\/details>/);
  assert.ok(c02CounterMatch, 'C02 counter_search_note must fold into <details data-fold="counter-evidence">');
  assert.ok(c02CounterMatch[0].includes('未见对休闲复古款鞋垫的正面反例'));

  // 4. Metrics table folded inside <details data-fold="metrics-ledger"> with canonical 关键指标汇总表 / 指标汇总 headings (zero 账本 / 样本账目 / 来源索引)
  const metricsSecMatch = html.match(/<section\b[^>]*id="metrics"[\s\S]*?<\/section>/);
  assert.ok(metricsSecMatch, 'missing #metrics section');
  assert.match(metricsSecMatch[0], /data-nav-title="指标汇总"/, '#metrics section must use data-nav-title="指标汇总"');
  assert.match(metricsSecMatch[0], /<h2>关键指标汇总表<\/h2>/, '#metrics section must render <h2>关键指标汇总表</h2>');
  assert.match(metricsSecMatch[0], /<summary>展开完整关键指标汇总表<\/summary>/, '#metrics fold summary must render 展开完整关键指标汇总表');
  assert.match(metricsSecMatch[0], /<details\b[^>]*data-fold="metrics-ledger"[\s\S]*?<table[\s\S]*?<\/details>/, 'metrics table must stay folded in <details data-fold="metrics-ledger">');
  assert.match(html, /<h3>样本构成与处理<\/h3>/, 'report.html must render <h3>样本构成与处理</h3>');
  assert.doesNotMatch(html, /账本|样本账目|来源索引/, 'report.html must NOT emit _Avoid_ terms 账本 / 样本账目 / 来源索引');

  // 5. Markdown report.md remains 100% expanded with zero <details> tags and canonical headings
  assert.doesNotMatch(md, /<details/i, 'report.md must NOT contain HTML <details> folding');
  assert.doesNotMatch(md, /账本|样本账目|来源索引/, 'report.md must NOT emit _Avoid_ terms 账本 / 样本账目 / 来源索引');
  for (const token of ['[E01]', '[E02]', '[E03]', '[E04]', '[E05]', '[E06]', '未见对休闲复古款鞋垫的正面反例', '## 关键指标汇总表', '### 样本构成与处理', 'T1 · 正向脚感与宽楦承托', 'T2 · 休闲支线鞋垫与楦型摩擦']) {
    assert.ok(md.includes(token), `report.md must stay 100% expanded and include: ${token}`);
  }

  // 6. Deterministic SHA-256 tamper guard catches direct edits on HTML
  fs.writeFileSync(path.join(runDir, 'report.html'), html.replace('展开其余佐证原音', '手工修改标题'), 'utf8');
  const tamperRes = runCli(['check', runDir, '--no-register-handoff']);
  assert.equal(tamperRes.status, 1, 'tampering folded report.html must fail SHA-256 parity check');
  assert.match(tamperRes.stdout, /report_out_of_sync_with_spec/);
});

// ---------------------------------------------------------------------------
// 10. Ticket #03 (v3.1 Port): Headless Chromium visual-smoke across Cultural Semiotics (RDE + Greimas + claim_nature),
//     JTBD Four Forces + 2-step A→C, Fournier 15-form strip, NeedScope without desired_position, Gioia 3-tier + CEP 7W SVG
// ---------------------------------------------------------------------------

test('v3.1 upgraded methods (Cultural Semiotics RDE + Greimas, JTBD Four Forces + A→C, Fournier forms, NeedScope unbinding, Gioia + CEP 7W SVG) pass Swiss invariants, quali check, and headless Chromium visual-smoke with 0 clips/overlaps', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-v31-vsmoke-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const v31Cases = [
    {
      id: 'v31-semiotics',
      slug: 'levi-strauss',
      name: '文化符号与趋势推演',
      addGenerativeClaim: true,
      methodVisual: {
        headline: '硬核装备主义向轻日常隐性机能的文化符号演进',
        opposition: {
          pole_a: '极限专业与重装防御',
          pole_a_evidence: '以硬壳防护与高强度参数证明专业可靠。',
          pole_b: '轻装日常与无感随行',
          pole_b_evidence: '追求日常通勤不勒肩、不显眼的轻松陪伴。',
          mediator: '隐性承托的轻日常装备',
          mediator_status: '早期涌现中介项',
        },
        transformation: {
          formula: 'f_防护(专业) : f_轻盈(日常) :: f_隐性承托(日常) : f_去冗余(专业)',
          explanation: '专业可靠性正从外显的重装硬壳符号，转化为藏在日常轻装中的隐性结构承托。',
        },
        semiotic_square: {
          s1: '极限专业重装',
          s2: '轻装日常松弛',
          not_s1: '去冗余轻量实用',
          not_s2: '有底线的结构防护',
          white_space_note: '「有底线的结构防护（~S2 → S1）」与「去冗余轻量实用（~S1 → S2）」交汇处形成日常隐性机能空白位。',
        },
        rde_codes: {
          residual: {
            label: '耐用器物与克制工艺观',
            codes: ['结实耐用不娇气', '拒绝浮夸花哨装饰'],
            note: '延续自传统实用装备伦理，在通勤场景中仍具活跃生命力。',
            evidence_ids: ['ev-01', 'ev-04'],
          },
          dominant: {
            label: '极限参数与战术风炫耀',
            codes: ['高海拔极端工况叙事', '外显厚重硬壳与多口袋结构'],
            note: '当前户外机能品类的主流默认传播与设计规范。',
            evidence_ids: ['ev-03'],
          },
          emergent: {
            label: '无感隐性机能与双态切换',
            codes: ['通勤与近郊无缝兼容', '轻量高弹隐性背负承托'],
            note: '在城市近郊轻徒步与高频通勤交界处萌芽的新编码。',
            evidence_ids: ['ev-01', 'ev-02'],
          },
        },
        trend_hypotheses: [
          {
            title: '隐性机能取代外显战术风',
            shift: '消费者不再以厚重外观证明专业，而以全天无负担承托衡量品质。',
            trigger: '工作日通勤与周末近郊短途出行场景高度重叠。',
            observable_signal: '社媒评测开始同时考核「办公不违和」与「负重不勒肩」。',
            invalidation: '若极端天候防护成为主要购买触发，外显硬壳符号仍将占主导。',
            confidence: '中',
          },
          {
            title: '可拆卸轻量防撞模块成为折中解',
            shift: '软包与硬壳不再非此即彼，而以按需加载的局部护甲化解矛盾。',
            trigger: '轻量化产品因压坏贵重物品引发集中差评。',
            observable_signal: '主流轻装备推出独立可拆硬质内胆并成为高频讨论点。',
            invalidation: '若消费者仍习惯按场景购买两只独立背包，则模块化假设失效。',
            confidence: '低',
          },
        ],
      },
      assertHtml: (html) => {
        assert.match(html, /data-diagram="levi-strauss-topology"/);
        assert.match(html, /data-has-semiotic-square="true"/);
        assert.match(html, /data-has-rde="true"/);
        assert.match(html, /data-claim-nature="empirical"/);
        assert.match(html, /data-claim-nature="generative_hypothesis"/);
      },
    },
    {
      id: 'v31-jtbd',
      slug: 'jobs-value-chain',
      name: '消费任务与价值链（含切换四力与双段链）',
      methodVisual: {
        headline: '轻装通勤与近郊承托切换四力与双段/三段价值链',
        context_trigger: '工作日通勤直接衔接周末近郊轻徒步',
        context_evidence: '多位受访者希望不频繁换包即可兼顾两种节奏。',
        core_job: '在减轻肩背负担的同时保护随身核心物品',
        job_outcome: '全天轻松不勒肩且关键场景物品稳妥',
        acv_chains: [
          {
            attribute: '高弹透气减压肩带',
            consequence: '全天通勤与近郊步行不勒肩',
            value: '随时轻装出发的身体自由感',
            chain_type: 'explicit',
            evidence_ids: ['ev-01', 'ev-02'],
          },
          {
            attribute: '局部防撞硬壳内胆缺失',
            consequence: '携带易损物品时缺乏抗挤压安全感',
            value: null,
            chain_type: 'explicit',
            evidence_ids: ['ev-04'],
          },
        ],
        four_forces: {
          push: { summary: '旧包肩带勒肩或硬壳过重造成持续负重痛点。', strength: 'strong', evidence_ids: ['ev-02'] },
          pull: { summary: '轻便且带隐性承托的新一代日常包具提供跨场景吸引力。', strength: 'moderate', evidence_ids: ['ev-01'] },
          anxiety: { summary: '担心极致减重后丧失硬壳抗挤压保护能力。', strength: 'moderate', evidence_ids: ['ev-04'] },
          habit: { summary: '沿用通勤帆布包加周末专业包的分场景既有习惯。', strength: 'weak', evidence_ids: ['ev-03'] },
          switching_verdict: '当新方案补齐可拆防撞内胆消除防护焦虑后，推动力将显著越过切换临界线。',
        },
      },
      assertHtml: (html) => {
        assert.match(html, /data-subdiagram="jobs-four-forces"/);
        assert.match(html, /个人价值待验证/);
      },
    },
    {
      id: 'v31-fournier',
      slug: 'brand-relationship',
      name: '品牌关系（含 Fournier 十五形态卡带）',
      methodVisual: {
        headline: '日常权宜依赖与传播疏离并存的关系形态剖面',
        diagnostic_level: 'relationship_signal',
        events: [
          { stage: '日常采用', event: '因轻便顺手进入高频通勤场景', actor_signal: '实用触发', evidence_ids: ['ev-01'] },
          { stage: '场景受挫', event: '近郊负重暴露肩背勒痛与重量两难', actor_signal: '体验摩擦', evidence_ids: ['ev-02'] },
          { stage: '话语疏离', event: '极限装备式宣传与日常定位脱节', actor_signal: '认知错位', evidence_ids: ['ev-03'] },
        ],
        relationship_types: [
          {
            form: 'Compartmentalized Friendships（场景化之交）',
            cluster: '场景/功能与默认型',
            trajectory: 'stable',
            signal: '严格限定在工作日轻通勤边界内顺手使用，不延伸至重装户外。',
            evidence_ids: ['ev-01'],
          },
          {
            form: 'Marriages of Convenience（权宜婚姻）',
            cluster: '场景/功能与默认型',
            trajectory: 'fragile',
            signal: '虽对负重与硬核宣传不满，但暂未找到兼顾轻与稳的替代品。',
            evidence_ids: ['ev-02', 'ev-03'],
          },
        ],
        dimensions: [
          { name: '爱与激情', status: 'insufficient', summary: '以功能权衡为主，缺高情感依恋证据。', evidence_ids: ['ev-01'] },
          { name: '行为相互依赖', status: 'supported', summary: '通勤场景高频稳定使用。', evidence_ids: ['ev-01', 'ev-02'] },
          { name: '品牌伙伴品质', status: 'mixed', summary: '日常轻便可靠但跨场景承托与宣传存在落差。', counter: '硬壳防护底线仍受部分用户认可。', evidence_ids: ['ev-03', 'ev-04'] },
        ],
        maintenance_and_fracture: {
          maintenance: '工作日通勤中的轻量无感陪伴。',
          fracture: '极限参数话术与跨场景承托失衡导致的疏离。',
        },
      },
      assertHtml: (html) => {
        assert.match(html, /data-diagram="brand-relationship-forms"/);
      },
    },
    {
      id: 'v31-needscope-unbind',
      slug: 'needscope',
      name: 'NeedScope（无 Brief 目标位实证松绑）',
      methodVisual: {
        headline: '无外部 Brief 时忠实呈现品牌意图与消费感知偏移',
        markers: [
          { label: '官方极限意图', role: 'brand_intent', angle_deg: 118, radius: 0.76, uncertainty_radius: 0.11, space: 'Red', note: '主打硬核极限挑战' },
          { label: '消费者日常体验', role: 'consumer_experience', angle_deg: 252, radius: 0.58, uncertainty_radius: 0.14, space: 'Brown', note: '看重轻便稳妥与实用保护' },
          { label: '轻日常竞品', role: 'competitor', angle_deg: 318, radius: 0.64, uncertainty_radius: 0.13, space: 'Orange', note: '亲和无门槛通勤表达' },
        ],
        gap: {
          current_position: '官方意图偏 Red 硬核动感区，消费者体验落在 Brown 实用安稳区',
          desired_position: null,
          explanation: '无外部 Brief 指定迁移目标，仅忠实呈现当前意图与体验的象限错位。',
        },
      },
      assertHtml: (html) => {
        assert.match(html, /data-has-desired="false"/);
        assert.doesNotMatch(html, /marker-end="url\(#ns-arr/);
      },
    },
    {
      id: 'v31-gioia-cep',
      slug: 'inductive-thematic',
      name: '通用归纳主题（Gioia 三阶阶梯 + CEP 7W 图谱）',
      methodVisual: {
        headline: '三大主题沿 Gioia 阶梯收敛至场景适配与安全底线',
        diagnostic_level: 'full_thematic',
        codebook_summary: '由一阶受访者原话归纳二阶主题并收敛至两大聚合维度。',
        frequency_metric_ids: ['m-core', 'm-comm', 'm-protect'],
        themes: [
          {
            theme_id: 'T1',
            name: '轻便与承托的结构权衡',
            definition: '使用者在减重与肩背稳定之间遭遇直接拉扯。',
            first_order_terms: ['轻便稳定比花哨功能更重要', '背负稳了又太重'],
            aggregate_dimension: '跨场景体感平衡',
            count: 2,
            denominator: 4,
            percentage: 50,
            metric_id: 'm-core',
            tension: '通勤要轻、近郊要稳，但现有设计常顾此失彼。',
            segment_contrast: '日常通勤偏轻量，周末近郊偏承托。',
            counter_note: '硬壳防护偏好者接受适度增重换取保护。',
            evidence_ids: ['ev-01', 'ev-02'],
          },
          {
            theme_id: 'T2',
            name: '极限传播与日常脱节',
            definition: '官方话语停留在极限探险，脱离高频使用语境。',
            first_order_terms: ['官方宣传写得像专业极限装备，实际日常场景里根本用不到'],
            aggregate_dimension: '场景话语适配度',
            count: 1,
            denominator: 4,
            percentage: 25,
            metric_id: 'm-comm',
            tension: '高门槛专业形象制造距离感而非安全感。',
            counter_note: '需补充官方账号完整内容验证该感知占比。',
            evidence_ids: ['ev-03'],
          },
          {
            theme_id: 'T3',
            name: '硬壳防护的底线诉求',
            definition: '特定场景下用户拒绝以牺牲抗压保护换取轻薄。',
            first_order_terms: ['偶尔需要硬壳保护，不能一味做薄做软'],
            aggregate_dimension: '关键场景安全底线',
            count: 1,
            denominator: 4,
            percentage: 25,
            metric_id: 'm-protect',
            tension: '盲目做薄会触碰安全感底线。',
            counter_note: '该诉求仅针对易损物品携带情境。',
            evidence_ids: ['ev-04'],
          },
        ],
      },
      cepMap: {
        headline: '日常轻装与近郊出行 7W 品类入口图谱',
        caveat: '定性候选触发场景，非定量心智显著性（Mental Availability / Salience）得分。',
        entries: [
          { w_dimension: 'Why', trigger_moment: '装下保温杯与耳机且长时间背行不勒肩', co_occurring_brands: ['轻日常帆布包'], opportunity_note: '轻稳兼顾为核心触发动机。', evidence_ids: ['ev-01', 'ev-02'] },
          { w_dimension: 'When', trigger_moment: '工作日早晚通勤与周六半日近郊出行', evidence_ids: ['ev-01', 'ev-02'] },
          { w_dimension: 'Where', trigger_moment: '城市地铁通勤与近郊步道', evidence_ids: ['ev-01', 'ev-02'] },
          { w_dimension: 'While', trigger_moment: '短途徒步同时需要保护随身易损物品', evidence_ids: ['ev-02', 'ev-04'] },
          { w_dimension: 'With Whom', trigger_moment: '独行通勤或周末结伴轻徒步', evidence_ids: ['ev-01', 'ev-02'] },
          { w_dimension: 'With What', trigger_moment: '搭配保温杯、耳机与防撞收纳内胆', evidence_ids: ['ev-01', 'ev-04'] },
          { w_dimension: 'hoW feeling', trigger_moment: '面对极限装备宣传产生距离感，渴望轻松自在出门', co_occurring_brands: ['传统硬壳户外品牌'], evidence_ids: ['ev-03'] },
        ],
      },
      assertHtml: (html) => {
        assert.match(html, /class="gioia-ladder"/);
        assert.match(html, /id="auxiliary-cep"/);
        assert.match(html, /href="#auxiliary-cep"/);
        assert.match(html, /data-diagram="cep-7w-map"/);
      },
    },
  ];

  const targets = [];
  for (const tc of v31Cases) {
    const runDir = makeBaseRun(tmp, tc.slug, {
      dirName: tc.id,
      methodVisual: tc.methodVisual,
      methodName: tc.name,
    });
    if (tc.addGenerativeClaim) {
      const claimsPath = path.join(runDir, 'claim-ledger.json');
      const claimsDoc = JSON.parse(fs.readFileSync(claimsPath, 'utf8'));
      claimsDoc.claims[0].claim_nature = 'empirical';
      claimsDoc.claims.push({
        claim_id: 'claim-02',
        title: '隐性承托有望打开通勤与近郊交界的符号空白位',
        claim: '将专业防护内化为无感轻量结构，有望缓解极限宣传与日常负重之间的品类张力。',
        reasoning: '结合符号学四极（~S2 → S1）与 RDE 新兴代码推演，用户排斥的是为低频极限场景每天背负冗余重量。',
        support_ids: ['ev-02', 'ev-03'],
        counter_ids: ['ev-04'],
        confidence: '低',
        confidence_reason: '属于基于结构张力倒逼生成的策略方向假说，需跨季节验证。',
        boundary: '仅作为产品叙事与原型验证的策略假说，不代表已被证实的市场共识。',
        status: 'approved',
        claim_nature: 'generative_hypothesis',
      });
      fs.writeFileSync(claimsPath, JSON.stringify(claimsDoc, null, 2));

      const specPath = path.join(runDir, 'report-spec.json');
      const specDoc = JSON.parse(fs.readFileSync(specPath, 'utf8'));
      specDoc.claim_refs = ['claim-01', 'claim-02'];
      fs.writeFileSync(specPath, JSON.stringify(specDoc, null, 2));
    }
    if (tc.cepMap) {
      const specPath = path.join(runDir, 'report-spec.json');
      const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
      spec.meta.auxiliary_lenses = ['CEP 7W 品类入口图谱'];
      spec.cep_map = tc.cepMap;
      fs.writeFileSync(specPath, JSON.stringify(spec, null, 2));
    }

    const renderRes = runCli(['render', runDir]);
    assert.equal(renderRes.status, 0, `[${tc.id}] render failed:\n${renderRes.stderr}`);
    const htmlPath = path.join(runDir, 'report.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.doesNotMatch(html, /border-left\s*:|status-pill|\brx="(?:[89]|1[0-4])"/i, `[${tc.id}] violated Swiss invariants`);
    tc.assertHtml(html);

    const checkRes = runCli(['check', runDir, '--no-register-handoff']);
    assert.equal(checkRes.status, 0, `[${tc.id}] check failed:\n${checkRes.stdout}\n${checkRes.stderr}`);

    targets.push({
      id: tc.id,
      htmlPath,
      outputDir: path.join(runDir, 'visual-smoke'),
      prefix: tc.id,
      skipPdf: true,
      captureScreenshots: false,
    });
  }

  const results = await runVisualSmokeBatch(targets, { skipPdf: true, captureScreenshots: false });
  assert.equal(results.length, v31Cases.length);
  for (const res of results) {
    assert.equal(res.status, 'PASS', `[${res.id}] visual-smoke failed:\n${res.failures.join('\n')}`);
    assert.equal(res.audit.horizontal_overflow, false, `[${res.id}] desktop overflow`);
    assert.equal(res.audit.mobile_horizontal_overflow, false, `[${res.id}] mobile overflow`);
    assert.equal(res.audit.border_left_violations.length, 0, `[${res.id}] border-left violations`);
    assert.equal(res.audit.console_errors.length, 0, `[${res.id}] console errors`);
    assert.deepEqual(res.audit.duplicate_svg_ids, [], `[${res.id}] duplicate SVG IDs`);
    for (const d of res.audit.svg_diagrams) {
      assert.deepEqual(d.clipped_texts, [], `[${res.id}] diagram ${d.diagram} clipped_texts`);
      assert.deepEqual(d.overlapping_texts, [], `[${res.id}] diagram ${d.diagram} overlapping_texts`);
    }
  }
});

test('Slice 8 (#04): Quali wrapSvgLines & structural diagrams apply semantic CJK balanced line-breaking & Kinsoku Shori', () => {
  // At 98..104px (fontSize=13), old greedy char wrapper split "处理罗永浩危机的三个步骤" into ["处理罗永浩危", "机的三个步骤"] or ["处理罗永浩危机", "的三个步骤"]
  const lines = wrapSvgLines('处理罗永浩危机的三个步骤', 102, 13, 3);
  assert.equal(lines.length, 2, `expected balanced 2-line wrap rather than 3-line choppy split, got ${JSON.stringify(lines)}`);
  assert.equal(lines.join(''), '处理罗永浩危机的三个步骤');
  assert.ok(lines.some((l) => l.includes('危机')), `wrapSvgLines must not split "危机": ${JSON.stringify(lines)}`);
  assert.equal(/^[的了与及，。、；：！？）》」』】]/.test(lines[1]), false, `line 2 must not start with particle or Kinsoku close punct: ${JSON.stringify(lines)}`);

  // Kinsoku opening bracket protection + atomic English/number protection inside SVG bar chart labels
  const barSvg = renderHorizontalBarChartSvg({
    metrics: [
      {
        kind: 'ratio',
        label: '处理罗永浩危机的三个步骤（2026Q1）',
        numerator: 18,
        denominator: 24,
        report_tokens: ['75%', '18/24'],
      },
      {
        kind: 'ratio',
        label: '高声量低转化渠道的预算重分配策略',
        numerator: 6,
        denominator: 24,
        report_tokens: ['25%', '6/24'],
      },
    ],
  });
  assert.equal(barSvg.includes('>处理罗永浩危<'), false, 'bar chart SVG label must not chop "危机"');
  assert.equal(/<tspan[^>]*>[，。、；：）》】」”的了]/.test(barSvg), false, 'bar chart SVG tspan must never start with Kinsoku forbidden char or orphan particle');
});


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

function makeBaseRun(baseDir, slug, { methodVisual, metrics = null, extraMeta = {}, methodName = slug }) {
  const runDir = path.join(baseDir, slug);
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
      provenance: 'primary',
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
      confirmation_scope: '已在对话 CP0 确认按本主方法路线执行诊断。',
    },
    data_sources: [
      {
        source_id: 'sample-src',
        label: '合成体验评论样本',
        provenance: 'primary',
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

test('Editorial Monograph report shell eliminates legacy taste violations, web storage, and retires raw assets/methods/*.html', () => {
  const shell = fs.readFileSync(SHELL_PATH, 'utf8');

  // Must remove all border-left decorative accent strips
  assert.doesNotMatch(shell, /border-left\s*:/i, 'report-shell.html must NOT use border-left decorative accent strips');
  // Must remove giant ANSWER FIRST ghost watermark
  assert.doesNotMatch(shell, /ANSWER FIRST/, 'report-shell.html must NOT contain ANSWER FIRST ghost watermark');
  // Must remove heavy drop shadows
  assert.doesNotMatch(shell, /box-shadow\s*:\s*0\s+(?:8|10|12|16|20|24)px/i, 'report-shell.html must NOT contain heavy drop shadows');
  // Must completely eliminate browser web storage
  assert.doesNotMatch(shell, new RegExp(`local${'Storage'}|session${'Storage'}`), 'report-shell.html must NOT use browser web storage');
  // Must carry Editorial Monograph Paper palette & artifact-version placeholder & method attribute
  assert.match(shell, /#f5f2eb/i, 'report-shell.html must use warm rag paper #F5F2EB');
  assert.match(shell, /#fdfcf9/i, 'report-shell.html must use crisp ivory panel #FDFCF9');
  assert.match(shell, /#171816/i, 'report-shell.html must use deep ink #171816');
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

test('All 9 methods render distinct publication-grade SVG structural diagrams and pass quali check', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'quali-9-diagrams-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const cases = [
    {
      slug: 'ogilvy',
      name: 'Ogilvy 消费者洞察',
      expectedDiagrams: ['ogilvy-depth-ladder', 'ogilvy-tension-bridge'],
      extraCheck: (html) => {
        assert.match(html, /证据不足|诚实降级/, 'Ogilvy diagram must visually indicate L4 truncation/insufficient state');
        assert.match(html, /#8c3f30/i, 'Ogilvy must use muted terracotta ochre accent');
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
        assert.match(html, /#8a6320/i, 'TBWA must use calm muted ochre accent #8A6320');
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

  const methodDiagramSignatures = new Set();

  for (const tc of cases) {
    const runDir = makeBaseRun(tmp, tc.slug, { methodVisual: tc.visual, methodName: tc.name });
    const renderRes = runCli(['render', runDir]);
    assert.equal(renderRes.status, 0, `[${tc.slug}] render failed:\n${renderRes.stderr}`);

    const html = fs.readFileSync(path.join(runDir, 'report.html'), 'utf8');
    assert.match(html, new RegExp(`data-method="${tc.slug}"`), `[${tc.slug}] missing data-method attribute`);
    assert.match(html, /<meta name="artifact-version" content="[a-f0-9]{32}">/, `[${tc.slug}] missing deterministic artifact-version`);
    assert.match(html, /阿祖不看 TVC · demyth\.info/, `[${tc.slug}] missing canonical watermark`);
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
  assert.equal(reviewJson.audit.horizontal_overflow, false);
  assert.equal(reviewJson.audit.mobile_horizontal_overflow, false);
  assert.equal(reviewJson.audit.console_errors.length, 0);
  assert.equal(reviewJson.audit.border_left_violations.length, 0);
  assert.equal(reviewJson.audit.artifact_version_present, true);
});

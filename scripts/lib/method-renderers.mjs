/**
 * Structured 8+1 Swiss Editorial method renderers (Markdown + HTML) for planners-quali-box.
 *
 * Clean internal seam: consumes strictly validated, HTML-free structured `method_visual`
 * data from `report-spec.json` + resolved evidence/claim/metric maps, and outputs
 * paired Markdown and unified Swiss Editorial HTML with genuinely non-interchangeable
 * borderless SVG structural diagrams, shared Chinese status/role localization, and
 * quiet reader handles (never raw record_ids or file paths in main body).
 */
import {
  ACCENT,
  ACCENT_SOFT,
  AXIS_STRONG,
  BAR_CONTRAST,
  BAR_NEUTRAL,
  FONT_DISPLAY,
  FONT_MONO,
  FONT_SANS,
  GRID_HAIRLINE,
  INK,
  INK_MUTED,
  INK_SECONDARY,
  INVERSE_ACCENT,
  INVERSE_ACCENT_SOFT,
  INVERSE_MUTED,
  INVERSE_RULE,
  INVERSE_TEXT,
  RULE_SUBTLE,
  SURFACE,
  SURFACE_SUBTLE,
  escXml,
  estimateTextWidth,
  linesHeight,
  makeDeterministicId,
  renderHorizontalBarChartSvg,
  renderSvgTextLines,
  svgBlock,
  svgRule,
  svgText,
  wrapMethodSvg,
  wrapSvgLines,
} from './svg-layout.mjs';

// Single escape implementation shared across SVG & HTML (zero duplicate escHtml)
export { escXml as escHtml } from './svg-layout.mjs';
const escHtml = escXml;

export function escMdCell(value) {
  return String(value ?? '').replace(/\r?\n+/g, ' ').replaceAll('|', '\\|').trim();
}

// ============================================================================
// Single Shared Chinese Status & Role Localization Dictionary (MD + HTML)
// ============================================================================

export const STATUS_AND_ROLE_ZH = Object.freeze({
  evidence_role: Object.freeze({
    consumer_spontaneous: '消费者自述',
    brand_official: '品牌官方表达',
    commercial_inferred: '商业合作线索',
    community_member: '社群成员互动',
    survey_open_ended: '问卷开放题',
    nps_detractor: 'NPS 贬损反馈',
    counter_signal: '反证边界',
    experience_detail: '体验细节',
    interview_excerpt: '访谈摘录',
    customer_service: '客服/工单反馈',
  }),
  ogilvy_status: Object.freeze({
    supported: '证据已支撑',
    conditional: '条件成立',
    insufficient: '证据不足 · 诚实降级',
  }),
  ogilvy_stratum: Object.freeze({
    L1: Object.freeze({ num: '01', label: 'L1 · 表层观察' }),
    L2: Object.freeze({ num: '02', label: 'L2 · 人性真相' }),
    L3: Object.freeze({ num: '03', label: 'L3 · 文化张力' }),
    L4: Object.freeze({ num: '04', label: 'L4 · 品牌信念' }),
  }),
  needscope_role: Object.freeze({
    brand_intent: '品牌意图',
    consumer_experience: '消费体验',
    competitor: '竞品参照',
    desired: '目标迁移',
  }),
  needscope_space: Object.freeze({
    Yellow: '快乐自由',
    Red: '大胆动感',
    Purple: '自信掌控',
    Blue: '理性胜任',
    Brown: '谨慎关怀',
    Orange: '亲和开放',
  }),
  official_coverage: Object.freeze({
    verified_official: '已确证官方',
    mixed: '混合来源',
    inferred_only: '仅传播推断',
    title_only: '仅标题层降级',
  }),
  jobs_chain_type: Object.freeze({
    explicit: '同受访者显式链',
    aggregated_hypothesis: '跨文本聚合假设',
  }),
  jobs_barrier_kind: Object.freeze({
    barrier: '采纳阻碍',
    alternative: '现有替代方案',
  }),
  relationship_diagnostic: Object.freeze({
    full_relationship: '品牌关系事件线与六构面剖面',
    relationship_signal: '关系信号诊断（缺完整纵向历史）',
  }),
  brq_status: Object.freeze({
    supported: '证据已支撑',
    mixed: '混合张力',
    insufficient: '证据不足',
  }),
  community_maturity: Object.freeze({
    established_community: '已确立品牌社群',
    early_signal: '早期社群信号（诚实降级）',
    event_gathering: '活动型临时聚集',
    shared_preference: '共同偏好群像（非社群）',
  }),
  community_marker_state: Object.freeze({
    established: '已确立',
    signal: '早期信号',
    insufficient: '证据不足',
  }),
  inductive_diagnostic: Object.freeze({
    full_thematic: '完整归纳主题诊断',
    title_or_surface_only: '降级口径：表层话题 / 标题层归类诊断',
  }),
});

export function humanizeEvidenceRole(role) {
  const key = String(role ?? '').trim();
  return STATUS_AND_ROLE_ZH.evidence_role[key] ?? key;
}

export function humanizeOgilvyStatus(status) {
  const key = String(status ?? '').trim();
  return STATUS_AND_ROLE_ZH.ogilvy_status[key] ?? '证据已支撑';
}

export function humanizeNeedscopeRole(role) {
  const key = String(role ?? '').trim();
  return STATUS_AND_ROLE_ZH.needscope_role[key] ?? STATUS_AND_ROLE_ZH.needscope_role.competitor;
}

export function humanizeNeedscopeSpace(space) {
  const key = String(space ?? '').trim();
  return STATUS_AND_ROLE_ZH.needscope_space[key] ?? key;
}

export function humanizeOfficialCoverage(coverage) {
  const key = String(coverage ?? '').trim();
  return STATUS_AND_ROLE_ZH.official_coverage[key] ?? '官方性已标注';
}

export function humanizeJobsChainType(chainType) {
  const key = String(chainType ?? '').trim();
  return STATUS_AND_ROLE_ZH.jobs_chain_type[key] ?? STATUS_AND_ROLE_ZH.jobs_chain_type.aggregated_hypothesis;
}

export function humanizeJobsBarrierKind(kind) {
  const key = String(kind ?? '').trim();
  return STATUS_AND_ROLE_ZH.jobs_barrier_kind[key] ?? key;
}

export function humanizeRelationshipDiagnostic(level) {
  const key = String(level ?? '').trim();
  return STATUS_AND_ROLE_ZH.relationship_diagnostic[key] ?? STATUS_AND_ROLE_ZH.relationship_diagnostic.full_relationship;
}

export function humanizeBrqStatus(status) {
  const key = String(status ?? '').trim();
  return STATUS_AND_ROLE_ZH.brq_status[key] ?? STATUS_AND_ROLE_ZH.brq_status.insufficient;
}

export function humanizeCommunityMaturity(level) {
  const key = String(level ?? '').trim();
  return STATUS_AND_ROLE_ZH.community_maturity[key] ?? STATUS_AND_ROLE_ZH.community_maturity.shared_preference;
}

export function humanizeCommunityMarkerState(state) {
  const key = String(state ?? '').trim();
  return STATUS_AND_ROLE_ZH.community_marker_state[key] ?? STATUS_AND_ROLE_ZH.community_marker_state.insufficient;
}

export function humanizeInductiveDiagnostic(level) {
  const key = String(level ?? '').trim();
  return STATUS_AND_ROLE_ZH.inductive_diagnostic[key] ?? STATUS_AND_ROLE_ZH.inductive_diagnostic.full_thematic;
}

// ============================================================================
// Thin HTML Editorial Primitives (Swiss borderless hierarchy, zero pills)
// ============================================================================

function resolveHandles(evidenceIds, evidenceById) {
  if (!Array.isArray(evidenceIds) || evidenceIds.length === 0) return [];
  return evidenceIds
    .map((id) => evidenceById.get(id))
    .filter(Boolean)
    .map((ev) => ({ handle: ev.handle, role: humanizeEvidenceRole(ev.evidence_role), actor: ev.actor_identity }));
}

function renderHandleBadgesHtml(evidenceIds, evidenceById) {
  const items = resolveHandles(evidenceIds, evidenceById);
  if (!items.length) return '';
  return `<div class="evidence-rail">${items
    .map((h) => `<span class="source-tag">[${escHtml(h.handle)}] ${escHtml(h.role)}</span>`)
    .join('')}</div>`;
}

function renderHandleInlineMd(evidenceIds, evidenceById) {
  const items = resolveHandles(evidenceIds, evidenceById);
  if (!items.length) return '';
  return items.map((h) => `[${h.handle}]`).join(' ');
}

function renderStatusTag(label, tone = 'neutral') {
  const mod = tone && tone !== 'neutral' ? ` status-tag--${tone}` : '';
  return `<span class="status-tag${mod}">${escHtml(label)}</span>`;
}

function renderDiagramFrame({ title, meta = '', metaTone = 'muted', svg, caption = '' }) {
  return `<div class="diagram-frame">
    <div class="diagram-head">
      <h3 class="diagram-title">${escHtml(title)}</h3>
      ${meta ? renderStatusTag(meta, metaTone) : ''}
    </div>
    ${svg}
    ${caption ? `<p class="diagram-caption">${escHtml(caption)}</p>` : ''}
  </div>`;
}

function renderSectionShell({ id, navTitle, kicker, headline, dek = '', body }) {
  return `<section class="section" id="${escHtml(id)}" data-nav-title="${escHtml(navTitle)}" tabindex="-1">
    <p class="eyebrow">${escHtml(kicker)}</p>
    <h2>${escHtml(headline)}</h2>
    ${dek ? `<p class="dek">${escHtml(dek)}</p>` : ''}
    ${body}
  </section>`;
}

function officialCoverageStyle(coverage) {
  const text = humanizeOfficialCoverage(coverage);
  if (coverage === 'verified_official') {
    return { text, tone: 'strong', bg: SURFACE, topStroke: AXIS_STRONG, topWidth: 2, ink: INK, dashed: '' };
  }
  if (coverage === 'mixed') {
    return { text, tone: 'neutral', bg: SURFACE, topStroke: BAR_CONTRAST, topWidth: 1.5, ink: INK_SECONDARY, dashed: '' };
  }
  if (coverage === 'inferred_only' || coverage === 'title_only') {
    return { text, tone: 'accent', bg: SURFACE_SUBTLE, topStroke: ACCENT, topWidth: 1.5, ink: ACCENT, dashed: '4 3' };
  }
  return { text, tone: 'muted', bg: SURFACE, topStroke: RULE_SUBTLE, topWidth: 1.5, ink: INK_SECONDARY, dashed: '' };
}

function brqStatusStyle(status) {
  const label = humanizeBrqStatus(status);
  if (status === 'supported') {
    return { label, tone: 'strong', bg: SURFACE, barColor: AXIS_STRONG, ink: INK, nameInk: INK, dashed: '' };
  }
  if (status === 'mixed') {
    return { label, tone: 'accent', bg: ACCENT_SOFT, barColor: ACCENT, ink: ACCENT, nameInk: INK, dashed: '' };
  }
  return { label, tone: 'muted', bg: SURFACE_SUBTLE, barColor: BAR_NEUTRAL, ink: INK_MUTED, nameInk: INK_SECONDARY, dashed: '4 3' };
}

function communityStateStyle(state) {
  const label = humanizeCommunityMarkerState(state);
  if (state === 'established') return { label, tone: 'strong', dashed: false };
  if (state === 'signal') return { label, tone: 'accent', dashed: false };
  return { label, tone: 'muted', dashed: true };
}

function hasNonEmptyText(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

function forceStrengthStyle(strength) {
  if (strength === 'strong') return { label: '强', tone: 'strong', dashed: '' };
  if (strength === 'moderate') return { label: '中', tone: 'neutral', dashed: '' };
  if (strength === 'weak') return { label: '弱', tone: 'muted', dashed: '' };
  if (strength === 'insufficient') return { label: '证据不足', tone: 'muted', dashed: '4 3' };
  return null;
}

function trajectoryStyle(traj) {
  if (traj === 'deepening') return { label: '深化', tone: 'strong', topStroke: AXIS_STRONG, topWidth: 2, bg: SURFACE, ink: INK, dashed: '' };
  if (traj === 'stable') return { label: '稳态', tone: 'neutral', topStroke: BAR_CONTRAST, topWidth: 1.5, bg: SURFACE, ink: INK_SECONDARY, dashed: '' };
  if (traj === 'fragile') return { label: '脆弱波动', tone: 'accent', topStroke: ACCENT, topWidth: 1.5, bg: ACCENT_SOFT, ink: ACCENT, dashed: '' };
  if (traj === 'fracturing') return { label: '裂变/疏离', tone: 'accent', topStroke: ACCENT, topWidth: 1.5, bg: ACCENT_SOFT, ink: ACCENT, dashed: '4 3' };
  return null;
}

function splitBilingualForm(form) {
  const m = String(form ?? '').trim().match(/^(.+?)[（(]([^）)]+)[）)]$/);
  if (m) return { primary: m[2].trim(), secondary: m[1].trim() };
  return { primary: String(form ?? '').trim(), secondary: '' };
}

function chunkBalanced(items, maxPerRow = 3) {
  const list = Array.isArray(items) ? items : [];
  const n = list.length;
  if (n <= maxPerRow) return n ? [list] : [];
  if (n === 4) return [list.slice(0, 2), list.slice(2)];
  const rows = [];
  let i = 0;
  while (i < n) {
    const rem = n - i;
    if (rem === 4) {
      rows.push(list.slice(i, i + 2), list.slice(i + 2, i + 4));
      break;
    }
    rows.push(list.slice(i, i + maxPerRow));
    i += maxPerRow;
  }
  return rows;
}

// ============================================================================
// 1. OGILVY: Borderless Indented Big-Numeral Depth Ladder + Split Tension Matrix
// ============================================================================

function renderOgilvyLadderSvg(levels) {
  const width = 860;
  const rightX = width - 4;
  const indentStep = 24;
  let curY = 6;

  // Deepest level whose status is NOT insufficient becomes the deep #1A1A18 anchor block
  let anchorIdx = -1;
  for (let i = levels.length - 1; i >= 0; i -= 1) {
    if (levels[i].status !== 'insufficient') {
      anchorIdx = i;
      break;
    }
  }

  const parts = [];

  for (let i = 0; i < levels.length; i += 1) {
    const lv = levels[i];
    const stratum = STATUS_AND_ROLE_ZH.ogilvy_stratum[lv.level] ?? {
      num: String(i + 1).padStart(2, '0'),
      label: lv.level,
    };
    const isInsufficient = lv.status === 'insufficient';
    const isAnchor = i === anchorIdx && !isInsufficient;
    const indent = i * indentStep;
    const blockW = rightX - indent;

    const statusText = isAnchor
      ? `核心锚定 · ${lv.status === 'conditional' ? '条件成立' : '已支撑'}`
      : humanizeOgilvyStatus(lv.status);

    const hasFillBand = isAnchor || isInsufficient;
    const padLeft = hasFillBand ? 20 : 4;
    const padRight = hasFillBand ? 18 : 4;
    const numX = indent + padLeft;
    const contentX = numX + 114;
    const statusRightX = rightX - padRight;
    const statusW = estimateTextWidth(statusText, 11.5) + 18;

    const titleMaxW = Math.max(200, statusRightX - contentX - statusW);
    const sumMaxW = Math.max(260, statusRightX - contentX);
    const titleLines = wrapSvgLines(lv.title, titleMaxW, 15.5, 2);
    const sumLines = wrapSvgLines(lv.summary, sumMaxW, 13, 3);
    const titleH = linesHeight(titleLines, 15.5, 1.36);
    const sumH = linesHeight(sumLines, 13, 1.46);
    const blockH = Math.max(92, 24 + titleH + 8 + sumH + 20);

    const bgParts = [];
    if (isAnchor) {
      bgParts.push(svgBlock({ x: indent, y: curY, width: blockW, height: blockH, fill: INK }));
    } else if (isInsufficient) {
      bgParts.push(svgBlock({ x: indent, y: curY, width: blockW, height: blockH, fill: SURFACE_SUBTLE }));
      bgParts.push(svgRule({ x1: indent, y1: curY, x2: rightX, y2: curY, stroke: BAR_NEUTRAL, width: 1, dashed: '4 4' }));
    } else {
      bgParts.push(
        svgRule({
          x1: indent,
          y1: curY,
          x2: rightX,
          y2: curY,
          stroke: i === 0 ? AXIS_STRONG : RULE_SUBTLE,
          width: i === 0 ? 2 : 1,
        }),
      );
    }

    const numFill = isAnchor ? INVERSE_ACCENT : isInsufficient ? INK_MUTED : INK;
    const roleFill = isAnchor ? INVERSE_ACCENT_SOFT : INK_MUTED;
    const titleFill = isAnchor ? INVERSE_TEXT : isInsufficient ? INK_SECONDARY : INK;
    const sumFill = isAnchor ? INVERSE_MUTED : isInsufficient ? INK_MUTED : INK_SECONDARY;
    const statusFill = isAnchor ? INVERSE_MUTED : isInsufficient ? ACCENT : INK_SECONDARY;

    parts.push(`<g>
      ${bgParts.join('\n      ')}
      ${svgText({ x: numX, y: curY + 42, text: stratum.num, size: 25, weight: '800', fill: numFill, family: FONT_DISPLAY, letterSpacing: '-0.03em' })}
      ${svgText({ x: numX, y: curY + 64, text: stratum.label, size: 11.5, weight: '700', fill: roleFill })}
      ${renderSvgTextLines({ x: contentX, topY: curY + 20, lines: titleLines, fontSize: 15.5, lineHeight: 1.36, fill: titleFill, fontWeight: isInsufficient ? '700' : '800', fontFamily: FONT_DISPLAY })}
      ${renderSvgTextLines({ x: contentX, topY: curY + 20 + titleH + 8, lines: sumLines, fontSize: 13, lineHeight: 1.46, fill: sumFill })}
      ${svgText({ x: statusRightX, y: curY + 36, text: statusText, size: 11.5, weight: '700', fill: statusFill, anchor: 'end' })}
    </g>`);

    curY += blockH + (hasFillBand ? 12 : 8);
  }

  // If stopped before L4, append honest L4 truncation band in SURFACE_SUBTLE (#F5F5F0) with dashed top rule
  const hasL4 = levels.some((l) => l.level === 'L4');
  if (!hasL4) {
    const lastLevel = levels[levels.length - 1]?.level || 'L3';
    const indent = levels.length * indentStep;
    const blockW = rightX - indent;
    const numX = indent + 20;
    const contentX = numX + 114;
    const statusRightX = rightX - 18;
    const statusText = `诚实降级 · 证据止步于 ${lastLevel}`;
    const statusW = estimateTextWidth(statusText, 11.5) + 18;
    const titleLines = wrapSvgLines('暂不越权推演长期品牌信念', Math.max(180, statusRightX - contentX - statusW), 15.5, 2);
    const sumLines = wrapSvgLines(`当前语料尚未覆盖品牌内部承诺与长期资产验证，结论诚实止步于 ${lastLevel}。`, Math.max(240, statusRightX - contentX), 13, 2);
    const titleH = linesHeight(titleLines, 15.5, 1.36);
    const sumH = linesHeight(sumLines, 13, 1.46);
    const blockH = Math.max(88, 22 + titleH + 8 + sumH + 18);

    parts.push(`<g>
      ${svgBlock({ x: indent, y: curY, width: blockW, height: blockH, fill: SURFACE_SUBTLE })}
      ${svgRule({ x1: indent, y1: curY, x2: rightX, y2: curY, stroke: BAR_NEUTRAL, width: 1, dashed: '4 4' })}
      ${svgText({ x: numX, y: curY + 42, text: '04', size: 25, weight: '800', fill: INK_MUTED, family: FONT_DISPLAY, letterSpacing: '-0.03em' })}
      ${svgText({ x: numX, y: curY + 64, text: 'L4 · 品牌内核边界', size: 11.5, weight: '700', fill: INK_MUTED })}
      ${renderSvgTextLines({ x: contentX, topY: curY + 20, lines: titleLines, fontSize: 15.5, lineHeight: 1.36, fill: INK_SECONDARY, fontWeight: '700', fontFamily: FONT_DISPLAY })}
      ${renderSvgTextLines({ x: contentX, topY: curY + 20 + titleH + 8, lines: sumLines, fontSize: 13, lineHeight: 1.46, fill: INK_MUTED })}
      ${svgText({ x: statusRightX, y: curY + 36, text: statusText, size: 11.5, weight: '700', fill: ACCENT, anchor: 'end' })}
    </g>`);
    curY += blockH + 8;
  }

  return wrapMethodSvg({
    diagramId: 'ogilvy-depth-ladder',
    width,
    height: curY + 6,
    ariaLabel: 'Ogilvy L1至L4纵深下潜阶梯图',
    title: 'Ogilvy L1 至 L4 纵深下潜阶梯图',
    body: parts.join('\n    '),
  });
}

function renderOgilvyTensionSvg(tension) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const cx = Math.round(width / 2);
  const stampW = 112;
  const stampH = 28;
  const colW = 340;
  const leftX = padX;
  const rightColX = rightX - colW;
  const topY = 2;

  const oldTitleLines = wrapSvgLines(tension.old_norm, colW - 8, 16, 3);
  const oldEvLines = wrapSvgLines(tension.old_norm_evidence, colW - 8, 12.5, 4);
  const newTitleLines = wrapSvgLines(tension.new_desire, colW - 8, 16, 3);
  const newEvLines = wrapSvgLines(tension.new_desire_evidence, colW - 8, 12.5, 4);

  const oldTitleH = linesHeight(oldTitleLines, 16, 1.36);
  const newTitleH = linesHeight(newTitleLines, 16, 1.36);
  const leftH = 44 + oldTitleH + 12 + linesHeight(oldEvLines, 12.5, 1.48) + 20;
  const rightH = 44 + newTitleH + 12 + linesHeight(newEvLines, 12.5, 1.48) + 20;
  const mainH = Math.max(152, leftH, rightH);
  const bottomMainY = topY + mainH;
  const stampY = topY + Math.round((mainH - stampH) / 2);

  const parts = [
    svgRule({ x1: padX, y1: topY, x2: rightX, y2: topY, stroke: AXIS_STRONG, width: 2 }),
    svgRule({ x1: cx, y1: topY, x2: cx, y2: bottomMainY, stroke: ACCENT, width: 2 }),
    svgBlock({ x: cx - stampW / 2, y: stampY, width: stampW, height: stampH, fill: ACCENT }),
    svgText({ x: cx, y: stampY + 18.5, text: '文化张力带', size: 12, weight: '800', fill: INVERSE_TEXT, anchor: 'middle', letterSpacing: '0.06em' }),

    svgText({ x: leftX, y: topY + 28, text: '旧规范 · 行业默认默契', size: 11.5, weight: '700', fill: INK_MUTED, letterSpacing: '0.04em' }),
    renderSvgTextLines({ x: leftX, topY: topY + 42, lines: oldTitleLines, fontSize: 16, lineHeight: 1.36, fill: INK_SECONDARY, fontWeight: '700', fontFamily: FONT_DISPLAY }),
    renderSvgTextLines({ x: leftX, topY: topY + 42 + oldTitleH + 12, lines: oldEvLines, fontSize: 12.5, lineHeight: 1.48, fill: INK_MUTED }),

    svgText({ x: rightColX, y: topY + 28, text: '新渴望 · 正在涌现', size: 11.5, weight: '800', fill: INK, letterSpacing: '0.04em' }),
    renderSvgTextLines({ x: rightColX, topY: topY + 42, lines: newTitleLines, fontSize: 16, lineHeight: 1.36, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY }),
    renderSvgTextLines({ x: rightColX, topY: topY + 42 + newTitleH + 12, lines: newEvLines, fontSize: 12.5, lineHeight: 1.48, fill: INK_SECONDARY }),
  ];

  let totalH = bottomMainY + 10;
  if (tension.unresolved_cost) {
    const costLines = wrapSvgLines(tension.unresolved_cost, width - 116, 13, 3);
    const costH = Math.max(50, linesHeight(costLines, 13, 1.46) + 26);
    parts.push(
      svgBlock({ x: padX, y: bottomMainY, width: rightX - padX, height: costH, fill: ACCENT_SOFT }),
      svgRule({ x1: padX, y1: bottomMainY, x2: rightX, y2: bottomMainY, stroke: AXIS_STRONG, width: 1 }),
      svgText({ x: padX + 14, y: bottomMainY + 25.5, text: '未解代价', size: 12, weight: '800', fill: ACCENT }),
      renderSvgTextLines({ x: padX + 86, topY: bottomMainY + 14, lines: costLines, fontSize: 13, lineHeight: 1.46, fill: INK, fontWeight: '600' }),
      svgRule({ x1: padX, y1: bottomMainY + costH, x2: rightX, y2: bottomMainY + costH, stroke: RULE_SUBTLE, width: 1 }),
    );
    totalH = bottomMainY + costH + 8;
  } else {
    parts.push(svgRule({ x1: padX, y1: bottomMainY, x2: rightX, y2: bottomMainY, stroke: RULE_SUBTLE, width: 1 }));
  }

  return wrapMethodSvg({
    diagramId: 'ogilvy-tension-bridge',
    width,
    height: totalH,
    ariaLabel: 'Ogilvy 文化张力矩阵图',
    title: 'Ogilvy 文化张力矩阵图',
    body: parts.join('\n    '),
  });
}

// ============================================================================
// 2. NEEDSCOPE: Pure White Polar Field + Geometric Markers + Aligned Directory
// ============================================================================

function boxesOverlap(a, b, pad = 4) {
  return !(
    a.x + a.w + pad < b.x ||
    b.x + b.w + pad < a.x ||
    a.y + a.h + pad < b.y ||
    b.y + b.h + pad < a.y
  );
}

function renderNeedscopeSvg(markers) {
  const width = 900;
  const cx = 212;
  const outerR = 132;
  const plotMaxR = 116;
  const legX = 438;
  const legRight = width - 8;
  const legW = legRight - legX;
  const arrowId = makeDeterministicId('ns-arr', markers);

  const roleStyleMap = {
    consumer_experience: { color: INK, label: humanizeNeedscopeRole('consumer_experience'), isAccent: false },
    brand_intent: { color: INK_SECONDARY, label: humanizeNeedscopeRole('brand_intent'), isAccent: false },
    desired: { color: ACCENT, label: humanizeNeedscopeRole('desired'), isAccent: true },
    competitor: { color: INK_MUTED, label: humanizeNeedscopeRole('competitor'), isAccent: false },
  };

  // Pre-layout right-hand directory first so we know exact total height & vertical center of polar wheel
  let legY = 56;
  const legendEntries = markers.map((m, idx) => {
    const num = idx + 1;
    const rs = roleStyleMap[m.role] ?? roleStyleMap.competitor;
    const roleW = estimateTextWidth(rs.label, 11.5) + 14;
    const titleMaxW = Math.max(120, legW - 36 - roleW);
    const titleLines = wrapSvgLines(m.label, titleMaxW, 13, 2);
    const metaText = `${humanizeNeedscopeSpace(m.space)} · ${m.angle_deg}° / r=${m.radius}${m.note ? ` · ${m.note}` : ''}`;
    const metaLines = wrapSvgLines(metaText, legW - 36, 12, 2);
    const titleH = linesHeight(titleLines, 13, 1.34);
    const metaH = linesHeight(metaLines, 12, 1.38);
    const entryH = Math.max(46, titleH + 5 + metaH + 14);
    const entryY = legY;
    legY += entryH + 10;
    return { m, idx, num, rs, titleLines, metaLines, titleH, entryY, entryH };
  });

  const totalH = Math.max(366, legY + 12);
  const cy = Math.max(180, Math.min(220, Math.round(totalH / 2)));

  const polarToXY = (deg, r) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: Math.round((cx + Math.cos(rad) * r) * 10) / 10,
      y: Math.round((cy + Math.sin(rad) * r) * 10) / 10,
    };
  };

  const plotted = markers.map((m, idx) => {
    const pt = polarToXY(m.angle_deg, Math.min(0.92, Math.max(0.08, m.radius)) * plotMaxR);
    const haloR = Math.min(34, Math.max(16, Math.round((m.uncertainty_radius ?? 0.12) * plotMaxR)));
    const rs = roleStyleMap[m.role] ?? roleStyleMap.competitor;
    return { m, idx, num: idx + 1, x: pt.x, y: pt.y, haloR, rs };
  });

  // Crowding detection for <=5 markers inline callouts vs numbered-legend mode
  let crowded = plotted.length > 5;
  if (!crowded) {
    for (let i = 0; i < plotted.length; i += 1) {
      for (let j = i + 1; j < plotted.length; j += 1) {
        if (Math.hypot(plotted[i].x - plotted[j].x, plotted[i].y - plotted[j].y) < 46) {
          crowded = true;
        }
      }
    }
  }

  // Obstacle boxes for the 4 pole labels so inline callouts NEVER collide with pole labels
  const poleObstacles = [
    { x: cx - 50, y: cy - outerR - 36, w: 100, h: 24 },
    { x: cx - 50, y: cy + outerR + 12, w: 100, h: 26 },
    { x: cx - outerR - 84, y: cy - 14, w: 72, h: 28 },
    { x: cx + outerR + 12, y: cy - 14, w: 72, h: 28 },
  ];

  const placedLabels = [];
  if (!crowded) {
    const pinBoxes = plotted.map((p) => ({ x: p.x - 14, y: p.y - 14, w: 28, h: 28 }));
    const wheelBounds = { minX: 16, maxX: 416, minY: 36, maxY: totalH - 34 };
    const candidateOffsets = [
      { dx: 16, dy: -22 },
      { dx: 16, dy: 4 },
      { dx: -16, dy: -22, left: true },
      { dx: -16, dy: 4, left: true },
      { dx: 0, dy: -34, center: true },
      { dx: 0, dy: 18, center: true },
    ];

    for (const p of plotted) {
      const shortText = `${p.num}. ${p.m.label.length > 8 ? `${p.m.label.slice(0, 7)}…` : p.m.label}`;
      const lw = estimateTextWidth(shortText, 11.5) + 14;
      const lh = 22;
      let chosen = null;

      for (const off of candidateOffsets) {
        const bx = off.left ? p.x + off.dx - lw : off.center ? p.x - lw / 2 : p.x + off.dx;
        const by = p.y + off.dy;
        const box = { x: bx, y: by, w: lw, h: lh };
        const inBounds = box.x >= wheelBounds.minX && box.x + box.w <= wheelBounds.maxX && box.y >= wheelBounds.minY && box.y + box.h <= wheelBounds.maxY;
        const hitsPin = pinBoxes.some((pb) => boxesOverlap(box, pb, 4));
        const hitsPole = poleObstacles.some((po) => boxesOverlap(box, po, 4));
        const hitsLabel = placedLabels.some((pl) => boxesOverlap(box, pl.box, 6));
        if (inBounds && !hitsPin && !hitsPole && !hitsLabel) {
          chosen = { p, shortText, box };
          break;
        }
      }
      if (!chosen) {
        crowded = true;
        break;
      }
      placedLabels.push(chosen);
    }
  }

  const labelMode = crowded ? 'numbered-legend' : 'inline-callout';

  // Unit-vector dashed #AE3A28 migration arrow from experience/intent to desired (ONLY when desired marker exists)
  const desiredPt = plotted.find((p) => p.m.role === 'desired');
  const hasDesiredMarker = Boolean(desiredPt);
  const originPt = plotted.find((p) => p.m.role === 'consumer_experience') ?? plotted.find((p) => p.m.role === 'brand_intent');
  let migrationArrowSvg = '';
  if (desiredPt && originPt && Math.hypot(desiredPt.x - originPt.x, desiredPt.y - originPt.y) > 32) {
    const dx = desiredPt.x - originPt.x;
    const dy = desiredPt.y - originPt.y;
    const dist = Math.hypot(dx, dy);
    const ux = dx / dist;
    const uy = dy / dist;
    const x1 = Math.round((originPt.x + ux * 14) * 10) / 10;
    const y1 = Math.round((originPt.y + uy * 14) * 10) / 10;
    const x2 = Math.round((desiredPt.x - ux * 16) * 10) / 10;
    const y2 = Math.round((desiredPt.y - uy * 16) * 10) / 10;
    migrationArrowSvg = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${ACCENT}" stroke-width="2" stroke-dasharray="4 3" marker-end="url(#${arrowId})"/>`;
  }

  // Subtle 60-degree radial sector guides (GRID_HAIRLINE #EFEFE9) to keep 6-archetype spatial structure visible without rainbow clutter
  const sectorGuides = [30, 90, 150, 210, 270, 330].map((deg) => {
    const p = polarToXY(deg, outerR);
    return svgRule({ x1: cx, y1: cy, x2: p.x, y2: p.y, stroke: GRID_HAIRLINE, width: 1 });
  }).join('\n    ');

  const markersSvg = plotted.map((p) => {
    const halo = `<circle cx="${p.x}" cy="${p.y}" r="${p.haloR}" fill="${p.rs.color}" fill-opacity="0.06" stroke="${p.rs.color}" stroke-opacity="0.34" stroke-dasharray="3 3" stroke-width="1"/>`;
    let shape;
    let numFill = INVERSE_TEXT;
    if (p.m.role === 'desired') {
      const r = 11.5;
      shape = `<polygon points="${p.x},${p.y - r} ${p.x + r},${p.y} ${p.x},${p.y + r} ${p.x - r},${p.y}" fill="${ACCENT}"/>`;
    } else if (p.m.role === 'consumer_experience') {
      shape = `<circle cx="${p.x}" cy="${p.y}" r="10.5" fill="${INK}"/>`;
    } else if (p.m.role === 'brand_intent') {
      shape = svgBlock({ x: p.x - 9.5, y: p.y - 9.5, width: 19, height: 19, fill: INK_SECONDARY });
    } else {
      shape = `<circle cx="${p.x}" cy="${p.y}" r="9.5" fill="${SURFACE}" stroke="${INK_MUTED}" stroke-width="1.8"/>`;
      numFill = INK_SECONDARY;
    }
    return `<g>
      ${halo}
      ${shape}
      ${svgText({ x: p.x, y: p.y + 4, text: String(p.num), size: 10.5, weight: '800', fill: numFill, anchor: 'middle' })}
    </g>`;
  }).join('\n    ');

  const inlineLabelsSvg = labelMode === 'inline-callout'
    ? placedLabels.map(({ p, shortText, box }) => `<g>
        ${svgBlock({ x: box.x, y: box.y, width: box.w, height: box.h, fill: SURFACE, stroke: p.rs.isAccent ? ACCENT : AXIS_STRONG, strokeWidth: 1 })}
        ${svgText({ x: box.x + 7, y: box.y + 15, text: shortText, size: 11.5, weight: '600', fill: p.rs.isAccent ? ACCENT : INK })}
      </g>`).join('\n    ')
    : '';

  const legendItemsSvg = legendEntries.map((e) => {
    const isComp = e.m.role === 'competitor';
    const badgeFill = isComp ? SURFACE : e.rs.color;
    const badgeStroke = isComp ? INK_MUTED : '';
    const numInk = isComp ? INK_SECONDARY : INVERSE_TEXT;
    const titleFill = e.rs.isAccent ? ACCENT : INK;
    const roleFill = e.rs.isAccent ? ACCENT : INK_MUTED;
    return `<g>
      ${svgBlock({ x: legX, y: e.entryY + 2, width: 20, height: 20, fill: badgeFill, stroke: badgeStroke, strokeWidth: 1.2 })}
      ${svgText({ x: legX + 10, y: e.entryY + 16, text: String(e.num), size: 11, weight: '800', fill: numInk, anchor: 'middle' })}
      ${svgText({ x: legRight, y: e.entryY + 14, text: e.rs.label, size: 11.5, weight: e.rs.isAccent ? '700' : '600', fill: roleFill, anchor: 'end' })}
      ${renderSvgTextLines({ x: legX + 32, topY: e.entryY, lines: e.titleLines, fontSize: 13, lineHeight: 1.34, fill: titleFill, fontWeight: e.rs.isAccent || e.m.role === 'consumer_experience' ? '800' : '600', fontFamily: FONT_DISPLAY })}
      ${renderSvgTextLines({ x: legX + 32, topY: e.entryY + e.titleH + 5, lines: e.metaLines, fontSize: 12, lineHeight: 1.38, fill: INK_SECONDARY })}
      ${svgRule({ x1: legX, y1: e.entryY + e.entryH + 2, x2: legRight, y2: e.entryY + e.entryH + 2, stroke: RULE_SUBTLE, width: 1 })}
    </g>`;
  }).join('\n    ');

  const defs = `<marker id="${arrowId}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="${ACCENT}"/>
      </marker>`;

  const body = [
    `<circle cx="${cx}" cy="${cy}" r="${outerR}" fill="${SURFACE}" stroke="${AXIS_STRONG}" stroke-width="1.4"/>`,
    sectorGuides,
    `<circle cx="${cx}" cy="${cy}" r="${Math.round(outerR * 0.66)}" fill="none" stroke="${RULE_SUBTLE}" stroke-width="1"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${Math.round(outerR * 0.33)}" fill="none" stroke="${RULE_SUBTLE}" stroke-width="1"/>`,
    svgRule({ x1: cx - outerR - 12, y1: cy, x2: cx + outerR + 12, y2: cy, stroke: AXIS_STRONG, width: 1 }),
    svgRule({ x1: cx, y1: cy - outerR - 12, x2: cx, y2: cy + outerR + 12, stroke: AXIS_STRONG, width: 1 }),

    svgText({ x: cx, y: cy - outerR - 22, text: '外放 · 活力', size: 11.5, weight: '800', fill: INK, anchor: 'middle' }),
    svgText({ x: cx, y: cy + outerR + 30, text: '内敛 · 克制', size: 11.5, weight: '800', fill: INK, anchor: 'middle' }),
    svgText({ x: cx - outerR - 18, y: cy + 4, text: '群体归属', size: 11.5, weight: '600', fill: INK_SECONDARY, anchor: 'end' }),
    svgText({ x: cx + outerR + 18, y: cy + 4, text: '独立自我', size: 11.5, weight: '600', fill: INK_SECONDARY, anchor: 'start' }),

    migrationArrowSvg,
    markersSvg,
    inlineLabelsSvg,

    svgRule({ x1: legX, y1: 18, x2: legRight, y2: 18, stroke: AXIS_STRONG, width: 1.5 }),
    svgText({
      x: legX,
      y: 39,
      text: hasDesiredMarker
        ? '定位节点说明（◆ 目标迁移 / ● 消费体验 / ■ 品牌意图 / ○ 竞品）'
        : '定位节点说明（● 消费体验 / ■ 品牌意图 / ○ 竞品参照）',
      size: 11.5,
      weight: '700',
      fill: INK_MUTED,
    }),
    legendItemsSvg,
  ].join('\n    ');

  return wrapMethodSvg({
    diagramId: 'needscope-wheel',
    width,
    height: totalH,
    ariaLabel: 'NeedScope 二维情感定位极坐标图',
    title: 'NeedScope 二维情感定位极坐标图',
    attrs: {
      'data-label-mode': labelMode,
      'data-has-desired': hasDesiredMarker ? 'true' : 'false',
    },
    defs,
    body,
  });
}

// ============================================================================
// 3. GWTB: Borderless Architectural Causal Rail (Single) & Coverage Ledger (Multi)
// ============================================================================

function renderGwtbSingleFlowSvg(brand) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const cov = officialCoverageStyle(brand.official_coverage);

  const covW = estimateTextWidth(cov.text, 12) + 18;
  const headerMaxW = Math.max(240, rightX - padX - covW - 12);
  const brandLines = wrapSvgLines(brand.brand, headerMaxW, 16, 2);
  const noteLines = wrapSvgLines(brand.officiality_note, headerMaxW, 12, 2);
  const brandH = linesHeight(brandLines, 16, 1.3);
  const noteH = linesHeight(noteLines, 12, 1.38);
  const headerBottomY = 14 + brandH + 4 + noteH + 14;

  const steps = [
    { num: '01', key: 'GET · 目标受众', text: brand.get.statement },
    { num: '02', key: 'WHO · 真实张力', text: brand.who.statement },
    { num: '03', key: 'TO · 可观察改变', text: brand.to.statement },
    { num: '04', key: 'BY · 说服机制', text: brand.by.statement },
  ];

  const gap = 18;
  const colW = Math.floor((rightX - padX - gap * 3) / 4);
  const topY = headerBottomY;
  const prepared = steps.map((st) => {
    const lines = wrapSvgLines(st.text, colW - 26, 13, 4);
    return { ...st, lines, h: 48 + linesHeight(lines, 13, 1.46) + 18 };
  });
  const boxH = Math.max(118, ...prepared.map((p) => p.h));
  const totalH = topY + boxH + 12;

  const colsSvg = prepared.map((st, idx) => {
    const x = padX + idx * (colW + gap);
    const isFinal = idx === 3;
    const midY = topY + Math.round(boxH / 2);
    const arrow = idx < 3
      ? `<g>
          ${svgRule({ x1: x + colW + 3, y1: midY, x2: x + colW + gap - 4, y2: midY, stroke: BAR_CONTRAST, width: 1.4 })}
          <path d="M${x + colW + gap - 8} ${midY - 4} L${x + colW + gap - 3} ${midY} L${x + colW + gap - 8} ${midY + 4}" fill="none" stroke="${BAR_CONTRAST}" stroke-width="1.4"/>
        </g>`
      : '';
    const bgParts = isFinal
      ? [
          svgBlock({ x, y: topY, width: colW, height: boxH, fill: INK }),
          svgRule({ x1: x, y1: topY, x2: x + colW, y2: topY, stroke: AXIS_STRONG, width: 1 }),
        ]
      : [
          svgBlock({ x, y: topY, width: colW, height: boxH, fill: SURFACE }),
          svgRule({ x1: x, y1: topY, x2: x + colW, y2: topY, stroke: AXIS_STRONG, width: 1.5 }),
          svgRule({ x1: x, y1: topY + boxH, x2: x + colW, y2: topY + boxH, stroke: RULE_SUBTLE, width: 1 }),
        ];

    return `<g>
      ${bgParts.join('\n      ')}
      ${svgText({ x: x + 13, y: topY + 24, text: `${st.num} ${st.key}`, size: 11.5, weight: '700', fill: isFinal ? INVERSE_ACCENT_SOFT : INK_MUTED })}
      ${svgRule({ x1: x + 13, y1: topY + 33, x2: x + colW - 13, y2: topY + 33, stroke: isFinal ? INVERSE_RULE : GRID_HAIRLINE, width: 1 })}
      ${renderSvgTextLines({ x: x + 13, topY: topY + 44, lines: st.lines, fontSize: 13, lineHeight: 1.46, fill: isFinal ? INVERSE_TEXT : INK, fontWeight: isFinal ? '700' : '600' })}
      ${arrow}
    </g>`;
  }).join('\n    ');

  const body = [
    svgRule({ x1: padX, y1: 2, x2: rightX, y2: 2, stroke: AXIS_STRONG, width: 2 }),
    renderSvgTextLines({ x: padX, topY: 12, lines: brandLines, fontSize: 16, lineHeight: 1.3, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY }),
    renderSvgTextLines({ x: padX, topY: 12 + brandH + 4, lines: noteLines, fontSize: 12, lineHeight: 1.38, fill: INK_MUTED }),
    svgText({ x: rightX, y: 27, text: cov.text, size: 12, weight: '700', fill: cov.ink, anchor: 'end' }),
    colsSvg,
  ].join('\n    ');

  return wrapMethodSvg({
    diagramId: 'gwtb-single-board',
    width,
    height: totalH,
    ariaLabel: 'GWTB 单品牌策略因果链图',
    title: 'GWTB 单品牌策略因果链图',
    body,
  });
}

function renderGwtbMultiSchematicSvg(brands) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const cols = Math.min(brands.length, 4);
  const gap = 14;
  const cardW = Math.floor((rightX - padX - gap * (cols - 1)) / cols);
  const rows = [];
  for (let i = 0; i < brands.length; i += cols) {
    rows.push(brands.slice(i, i + cols));
  }

  let curY = 28;
  const parts = [
    svgText({ x: padX, y: 16, text: '图例：实线顶条＝已确证或混合来源 · 虚线顶条＝仅传播推断或标题层降级', size: 11.5, weight: '600', fill: INK_MUTED }),
  ];

  for (const rowBrands of rows) {
    const prepared = rowBrands.map((b) => {
      const cov = officialCoverageStyle(b.official_coverage);
      const nameLines = wrapSvgLines(b.brand, cardW - 24, 14.5, 2);
      const covLineText = `${cov.text}${b.confidence ? ` · 置信度：${b.confidence}` : ''}`;
      const covLines = wrapSvgLines(covLineText, cardW - 24, 11.5, 2);
      const noteLines = wrapSvgLines(b.officiality_note, cardW - 24, 11.5, 3);
      const nameH = linesHeight(nameLines, 14.5, 1.32);
      const covH = linesHeight(covLines, 11.5, 1.34);
      const noteH = linesHeight(noteLines, 11.5, 1.38);
      const h = Math.max(92, 14 + nameH + 6 + covH + 6 + noteH + 14);
      return { b, cov, nameLines, covLines, noteLines, nameH, covH, h };
    });
    const rowH = Math.max(...prepared.map((p) => p.h));

    prepared.forEach((p, colIdx) => {
      const x = padX + colIdx * (cardW + gap);
      parts.push(`<g>
        ${svgBlock({ x, y: curY, width: cardW, height: rowH, fill: p.cov.bg })}
        ${svgRule({ x1: x, y1: curY, x2: x + cardW, y2: curY, stroke: p.cov.topStroke, width: p.cov.topWidth, dashed: p.cov.dashed })}
        ${svgRule({ x1: x, y1: curY + rowH, x2: x + cardW, y2: curY + rowH, stroke: RULE_SUBTLE, width: 1 })}
        ${renderSvgTextLines({ x: x + 12, topY: curY + 12, lines: p.nameLines, fontSize: 14.5, lineHeight: 1.32, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY })}
        ${renderSvgTextLines({ x: x + 12, topY: curY + 12 + p.nameH + 6, lines: p.covLines, fontSize: 11.5, lineHeight: 1.34, fill: p.cov.ink, fontWeight: '700' })}
        ${renderSvgTextLines({ x: x + 12, topY: curY + 12 + p.nameH + 6 + p.covH + 6, lines: p.noteLines, fontSize: 11.5, lineHeight: 1.38, fill: INK_SECONDARY })}
      </g>`);
    });

    curY += rowH + 14;
  }

  return wrapMethodSvg({
    diagramId: 'gwtb-multi-matrix',
    width,
    height: curY + 4,
    ariaLabel: 'GWTB 多品牌官方性与证据覆盖总览图',
    title: 'GWTB 多品牌官方性与证据覆盖总览图',
    body: parts.join('\n    '),
  });
}

// ============================================================================
// 4. TBWA: Borderless Split-Rule Disruption Tension Matrix (Matches quali-sample.png)
// ============================================================================

function renderTbwaBridgeSvg(dp) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const cx = Math.round(width / 2);
  const stampW = 112;
  const stampH = 28;
  const colW = 340;
  const leftX = padX;
  const rightColX = rightX - colW;
  const topY = 2;

  const convTitle = wrapSvgLines(dp.convention, colW - 8, 16, 3);
  const fatLines = wrapSvgLines(dp.fatigue, colW - 8, 12.5, 4);
  const visTitle = wrapSvgLines(dp.vision, colW - 8, 16, 3);
  const actLines = wrapSvgLines(dp.disruption_action, colW - 8, 12.5, 4);

  const convH = linesHeight(convTitle, 16, 1.36);
  const visH = linesHeight(visTitle, 16, 1.36);
  const leftH = 44 + convH + 12 + linesHeight(fatLines, 12.5, 1.48) + 22;
  const rightH = 44 + visH + 12 + linesHeight(actLines, 12.5, 1.48) + 22;
  const mainH = Math.max(166, leftH, rightH);
  const fineY = topY + mainH;
  const stampY = topY + Math.round((mainH - stampH) / 2);

  const fineLines = wrapSvgLines(dp.fine_line, width - 116, 13, 3);
  const fineH = Math.max(52, linesHeight(fineLines, 13, 1.46) + 26);
  const totalH = fineY + fineH + 8;

  const body = [
    svgRule({ x1: padX, y1: topY, x2: rightX, y2: topY, stroke: AXIS_STRONG, width: 2 }),
    svgRule({ x1: cx, y1: topY, x2: cx, y2: fineY, stroke: ACCENT, width: 2 }),
    svgBlock({ x: cx - stampW / 2, y: stampY, width: stampW, height: stampH, fill: ACCENT }),
    svgText({ x: cx, y: stampY + 18.5, text: '张力断裂带', size: 12, weight: '800', fill: INVERSE_TEXT, anchor: 'middle', letterSpacing: '0.06em' }),

    // Left Column: Convention
    svgText({ x: leftX, y: topY + 28, text: '旧惯例 · 行业默认路径', size: 11.5, weight: '700', fill: INK_MUTED, letterSpacing: '0.04em' }),
    renderSvgTextLines({ x: leftX, topY: topY + 42, lines: convTitle, fontSize: 16, lineHeight: 1.36, fill: INK_SECONDARY, fontWeight: '700', fontFamily: FONT_DISPLAY }),
    renderSvgTextLines({ x: leftX, topY: topY + 42 + convH + 12, lines: fatLines, fontSize: 12.5, lineHeight: 1.48, fill: INK_MUTED }),

    // Right Column: Vision & Disruption
    svgText({ x: rightColX, y: topY + 28, text: '新愿景 · 颠覆切口', size: 11.5, weight: '800', fill: INK, letterSpacing: '0.04em' }),
    renderSvgTextLines({ x: rightColX, topY: topY + 42, lines: visTitle, fontSize: 16, lineHeight: 1.36, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY }),
    renderSvgTextLines({ x: rightColX, topY: topY + 42 + visH + 12, lines: actLines, fontSize: 12.5, lineHeight: 1.48, fill: INK_SECONDARY }),

    // Bottom Fine-Line Guardrail Band (ACCENT_SOFT #FAF2F0)
    svgBlock({ x: padX, y: fineY, width: rightX - padX, height: fineH, fill: ACCENT_SOFT }),
    svgRule({ x1: padX, y1: fineY, x2: rightX, y2: fineY, stroke: AXIS_STRONG, width: 1 }),
    svgText({ x: padX + 14, y: fineY + 25.5, text: '失守红线', size: 12, weight: '800', fill: ACCENT }),
    renderSvgTextLines({ x: padX + 86, topY: fineY + 14, lines: fineLines, fontSize: 13, lineHeight: 1.46, fill: INK, fontWeight: '600' }),
    svgRule({ x1: padX, y1: fineY + fineH, x2: rightX, y2: fineY + fineH, stroke: RULE_SUBTLE, width: 1 }),
  ].join('\n    ');

  return wrapMethodSvg({
    diagramId: 'tbwa-disruption-bridge',
    width,
    height: totalH,
    ariaLabel: 'TBWA 惯例拆除与颠覆张力矩阵图',
    title: 'TBWA 惯例拆除与颠覆张力矩阵图',
    body,
  });
}

// ============================================================================
// 5. CULTURAL SEMIOTICS (method: "levi-strauss"):
//    Band 1: Binary Opposition Axis + Mediator & Canonical Transformation
//    Band 2 (optional): Greimas & Floch Semiotic Square (S1, S2, ~S2, ~S1)
//    Band 3 (optional): Raymond Williams RDE Cultural Evolution Band
//    Band 4: ALL Trend Hypotheses (Generative Provocation, zero truncation)
// ============================================================================

function renderLeviStraussSvg(visual, { evidenceById = new Map() } = {}) {
  const opp = visual.opposition;
  const tr = visual.transformation;
  const hypotheses = visual.trend_hypotheses;
  const semioticSquare = visual.semiotic_square ?? null;
  const rdeCodes = visual.rde_codes ?? null;

  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const cx = Math.round(width / 2);
  const poleW = 330;
  const leftX = padX;
  const rightColX = rightX - poleW;
  const topY = 2;

  const poleATitle = wrapSvgLines(opp.pole_a, poleW - 8, 15.5, 2);
  const poleAEv = wrapSvgLines(opp.pole_a_evidence, poleW - 8, 12.5, 3);
  const poleBTitle = wrapSvgLines(opp.pole_b, poleW - 8, 15.5, 2);
  const poleBEv = wrapSvgLines(opp.pole_b_evidence, poleW - 8, 12.5, 3);
  const poleATitleH = linesHeight(poleATitle, 15.5, 1.35);
  const poleBTitleH = linesHeight(poleBTitle, 15.5, 1.35);
  const poleH = Math.max(
    114,
    40 + poleATitleH + 8 + linesHeight(poleAEv, 12.5, 1.45) + 18,
    40 + poleBTitleH + 8 + linesHeight(poleBEv, 12.5, 1.45) + 18,
  );
  const axisY = topY + Math.round(poleH / 2);

  // Central Mediator & Transformation Anchor Block (width-wrapped mediator title!)
  const medY = topY + poleH + 28;
  const medW = 732;
  const medX = Math.round((width - medW) / 2);
  const medHeader = `中介与结构转换 · ${opp.mediator}${opp.mediator_status ? `（${opp.mediator_status}）` : ''}`;
  const medHeaderLines = wrapSvgLines(medHeader, medW - 44, 11.5, 2);
  const formulaLines = wrapSvgLines(tr.formula, medW - 44, 13.5, 3);
  const expLines = wrapSvgLines(tr.explanation, medW - 44, 12.5, 3);
  const medHeaderH = linesHeight(medHeaderLines, 11.5, 1.35);
  const formulaH = linesHeight(formulaLines, 13.5, 1.4);
  const expH = linesHeight(expLines, 12.5, 1.45);
  const medH = 18 + medHeaderH + 8 + formulaH + 8 + expH + 18;
  let spineBottomY = medY + medH;

  // Band 2 (optional): Greimas & Floch Semiotic Square (0px sharp Swiss geometry)
  let squareSvg = '';
  if (semioticSquare) {
    const sqFrameY = spineBottomY + 24;
    const sqInnerX = padX + 14;
    const sqCardW = 248;
    const sqLeftX = 48;
    const sqRightX = width - 48 - sqCardW;
    const sqLeftRight = sqLeftX + sqCardW;
    const sqRightLeft = sqRightX;
    const sqLeftCx = sqLeftX + Math.round(sqCardW / 2);
    const sqRightCx = sqRightX + Math.round(sqCardW / 2);

    const topRowY = sqFrameY + 40;
    const s1Lines = wrapSvgLines(semioticSquare.s1, sqCardW - 28, 13.5, 3);
    const s2Lines = wrapSvgLines(semioticSquare.s2, sqCardW - 28, 13.5, 3);
    const topCardH = Math.max(
      70,
      30 + Math.max(linesHeight(s1Lines, 13.5, 1.38), linesHeight(s2Lines, 13.5, 1.38)) + 14,
    );

    const midGapY = 86;
    const yTopBot = topRowY + topCardH;
    const botRowY = yTopBot + midGapY;
    const midCorridorY = yTopBot + Math.round(midGapY / 2);

    const notS2Lines = wrapSvgLines(semioticSquare.not_s2, sqCardW - 28, 13, 3);
    const notS1Lines = wrapSvgLines(semioticSquare.not_s1, sqCardW - 28, 13, 3);
    const botCardH = Math.max(
      70,
      30 + Math.max(linesHeight(notS2Lines, 13, 1.38), linesHeight(notS1Lines, 13, 1.38)) + 14,
    );

    const topMidY = topRowY + Math.round(topCardH / 2);
    const botMidY = botRowY + Math.round(botCardH / 2);

    let wsSvg = '';
    let sqContentBottom = botRowY + botCardH + 16;
    if (semioticSquare.white_space_note) {
      const wsY = botRowY + botCardH + 16;
      const wsW = rightX - padX - 28;
      const wsLines = wrapSvgLines(`定位空白推演：${semioticSquare.white_space_note}`, wsW - 28, 12.5, 3);
      const wsH = Math.max(44, linesHeight(wsLines, 12.5, 1.44) + 20);
      wsSvg = `<g>
        ${svgBlock({ x: sqInnerX, y: wsY, width: wsW, height: wsH, fill: ACCENT_SOFT })}
        ${svgRule({ x1: sqInnerX, y1: wsY, x2: sqInnerX + wsW, y2: wsY, stroke: ACCENT, width: 1, dashed: '4 3' })}
        ${svgRule({ x1: sqInnerX, y1: wsY + wsH, x2: sqInnerX + wsW, y2: wsY + wsH, stroke: RULE_SUBTLE, width: 1 })}
        ${renderSvgTextLines({ x: sqInnerX + 14, topY: wsY + 10, lines: wsLines, fontSize: 12.5, lineHeight: 1.44, fill: INK, fontWeight: '600' })}
      </g>`;
      sqContentBottom = wsY + wsH + 14;
    }

    const sqFrameH = sqContentBottom - sqFrameY;
    const drawPoleCard = ({ x, y, w, h, tag, lines, fill, topStroke, topWidth, dashed = '', tagFill, textFill, fontSize }) => `<g>
      ${svgBlock({ x, y, width: w, height: h, fill })}
      ${svgRule({ x1: x, y1: y, x2: x + w, y2: y, stroke: topStroke, width: topWidth, dashed })}
      ${svgRule({ x1: x, y1: y + h, x2: x + w, y2: y + h, stroke: RULE_SUBTLE, width: 1 })}
      ${svgText({ x: x + 14, y: y + 20, text: tag, size: 11, weight: '700', fill: tagFill, family: FONT_MONO })}
      ${renderSvgTextLines({ x: x + 14, topY: y + 30, lines, fontSize, lineHeight: 1.38, fill: textFill, fontWeight: '700', fontFamily: FONT_DISPLAY })}
    </g>`;

    squareSvg = `<g data-band="semiotic-square">
      ${svgRule({ x1: cx, y1: spineBottomY, x2: cx, y2: sqFrameY, stroke: ACCENT, width: 1.6 })}
      ${svgBlock({ x: padX, y: sqFrameY, width: rightX - padX, height: sqFrameH, fill: SURFACE })}
      ${svgRule({ x1: padX, y1: sqFrameY, x2: rightX, y2: sqFrameY, stroke: AXIS_STRONG, width: 1.5 })}
      ${svgRule({ x1: padX, y1: sqFrameY + sqFrameH, x2: rightX, y2: sqFrameY + sqFrameH, stroke: RULE_SUBTLE, width: 1 })}
      ${svgText({ x: sqInnerX, y: sqFrameY + 23, text: '符号学四极矩阵 · Greimas 四极逻辑', size: 11.5, weight: '800', fill: ACCENT })}
      ${svgText({ x: rightX - 14, y: sqFrameY + 23, text: '实线＝对立 · 虚线对角＝矛盾 · 点线竖边＝蕴含', size: 11, weight: '600', fill: INK_MUTED, anchor: 'end' })}

      ${svgRule({ x1: sqLeftRight + 5, y1: topMidY, x2: sqRightLeft - 5, y2: topMidY, stroke: ACCENT, width: 1.6 })}
      <path d="M${sqLeftRight + 11} ${topMidY - 4} L${sqLeftRight + 4} ${topMidY} L${sqLeftRight + 11} ${topMidY + 4}" fill="none" stroke="${ACCENT}" stroke-width="1.4"/>
      <path d="M${sqRightLeft - 11} ${topMidY - 4} L${sqRightLeft - 4} ${topMidY} L${sqRightLeft - 11} ${topMidY + 4}" fill="none" stroke="${ACCENT}" stroke-width="1.4"/>
      ${svgBlock({ x: cx - 58, y: topMidY - 12, width: 116, height: 24, fill: ACCENT_SOFT, stroke: ACCENT, strokeWidth: 1 })}
      ${svgText({ x: cx, y: topMidY + 4, text: '对立 S1 ↔ S2', size: 11, weight: '700', fill: ACCENT, anchor: 'middle' })}

      ${svgRule({ x1: sqLeftRight - 4, y1: yTopBot - 4, x2: sqRightLeft + 4, y2: botRowY + 4, stroke: ACCENT, width: 1.3, dashed: '5 4' })}
      ${svgRule({ x1: sqRightLeft + 4, y1: yTopBot - 4, x2: sqLeftRight - 4, y2: botRowY + 4, stroke: ACCENT, width: 1.3, dashed: '5 4' })}
      ${svgBlock({ x: cx - 58, y: midCorridorY - 12, width: 116, height: 24, fill: SURFACE, stroke: ACCENT, strokeWidth: 1, dashed: '4 3' })}
      ${svgText({ x: cx, y: midCorridorY + 4, text: '矛盾否定对角线', size: 11, weight: '700', fill: ACCENT, anchor: 'middle' })}

      ${svgRule({ x1: sqLeftCx, y1: botRowY - 3, x2: sqLeftCx, y2: yTopBot + 6, stroke: BAR_CONTRAST, width: 1.4, dashed: '2 3' })}
      <path d="M${sqLeftCx - 4} ${yTopBot + 11} L${sqLeftCx} ${yTopBot + 4} L${sqLeftCx + 4} ${yTopBot + 11}" fill="none" stroke="${BAR_CONTRAST}" stroke-width="1.4"/>
      ${svgBlock({ x: sqLeftCx - 60, y: midCorridorY - 12, width: 120, height: 24, fill: SURFACE, stroke: RULE_SUBTLE, strokeWidth: 1 })}
      ${svgText({ x: sqLeftCx, y: midCorridorY + 4, text: '蕴含 ~S2 → S1', size: 11, weight: '600', fill: INK_SECONDARY, anchor: 'middle', family: FONT_MONO })}

      ${svgRule({ x1: sqRightCx, y1: botRowY - 3, x2: sqRightCx, y2: yTopBot + 6, stroke: BAR_CONTRAST, width: 1.4, dashed: '2 3' })}
      <path d="M${sqRightCx - 4} ${yTopBot + 11} L${sqRightCx} ${yTopBot + 4} L${sqRightCx + 4} ${yTopBot + 11}" fill="none" stroke="${BAR_CONTRAST}" stroke-width="1.4"/>
      ${svgBlock({ x: sqRightCx - 60, y: midCorridorY - 12, width: 120, height: 24, fill: SURFACE, stroke: RULE_SUBTLE, strokeWidth: 1 })}
      ${svgText({ x: sqRightCx, y: midCorridorY + 4, text: '蕴含 ~S1 → S2', size: 11, weight: '600', fill: INK_SECONDARY, anchor: 'middle', family: FONT_MONO })}

      ${svgRule({ x1: sqLeftRight + 5, y1: botMidY, x2: sqRightLeft - 5, y2: botMidY, stroke: BAR_NEUTRAL, width: 1.2, dashed: '4 4' })}
      ${svgBlock({ x: cx - 64, y: botMidY - 12, width: 128, height: 24, fill: SURFACE_SUBTLE, stroke: RULE_SUBTLE, strokeWidth: 1 })}
      ${svgText({ x: cx, y: botMidY + 4, text: '次对立 ~S2 ↔ ~S1', size: 11, weight: '600', fill: INK_MUTED, anchor: 'middle', family: FONT_MONO })}

      ${drawPoleCard({ x: sqLeftX, y: topRowY, w: sqCardW, h: topCardH, tag: 'S1 · 正项', lines: s1Lines, fill: ACCENT_SOFT, topStroke: ACCENT, topWidth: 2, tagFill: ACCENT, textFill: INK, fontSize: 13.5 })}
      ${drawPoleCard({ x: sqRightX, y: topRowY, w: sqCardW, h: topCardH, tag: 'S2 · 对立项', lines: s2Lines, fill: SURFACE_SUBTLE, topStroke: AXIS_STRONG, topWidth: 1.5, tagFill: INK_SECONDARY, textFill: INK, fontSize: 13.5 })}
      ${drawPoleCard({ x: sqLeftX, y: botRowY, w: sqCardW, h: botCardH, tag: '~S2 · 非对立项', lines: notS2Lines, fill: SURFACE, topStroke: ACCENT, topWidth: 1.5, dashed: '4 3', tagFill: ACCENT, textFill: INK_SECONDARY, fontSize: 13 })}
      ${drawPoleCard({ x: sqRightX, y: botRowY, w: sqCardW, h: botCardH, tag: '~S1 · 非正项', lines: notS1Lines, fill: SURFACE, topStroke: BAR_CONTRAST, topWidth: 1.5, dashed: '4 3', tagFill: INK_MUTED, textFill: INK_SECONDARY, fontSize: 13 })}
      ${wsSvg}
    </g>`;

    spineBottomY = sqFrameY + sqFrameH;
  }

  // Band 3 (optional): Raymond Williams RDE Cultural Evolution Band (0px sharp Swiss geometry)
  let rdeSvg = '';
  if (rdeCodes) {
    const rdeFrameY = spineBottomY + 24;
    const innerX = padX + 14;
    const arrowGap = 26;
    const colW = Math.floor((rightX - padX - 28 - arrowGap * 2) / 3);
    const rdeTopY = rdeFrameY + 40;

    const rdeStages = [
      { key: 'residual', eyebrow: '01 · 残余文化代码', bg: SURFACE_SUBTLE, topStroke: BAR_CONTRAST, topW: 1.5, eyebrowInk: INK_MUTED, codeInk: INK_SECONDARY, handleInk: INK_MUTED },
      { key: 'dominant', eyebrow: '02 · 主导文化代码', bg: SURFACE, topStroke: AXIS_STRONG, topW: 1.5, eyebrowInk: INK, codeInk: INK_SECONDARY, handleInk: INK_SECONDARY },
      { key: 'emergent', eyebrow: '03 · 新兴文化代码', bg: ACCENT_SOFT, topStroke: ACCENT, topW: 2, eyebrowInk: ACCENT, codeInk: INK, handleInk: ACCENT },
    ];

    const preparedRde = rdeStages.map((st) => {
      const data = rdeCodes[st.key];
      const labelLines = wrapSvgLines(data.label, colW - 26, 14, 2);
      const codeLineGroups = (data.codes ?? []).slice(0, 4).map((c) => wrapSvgLines(`· ${c}`, colW - 26, 12, 2));
      const handles = renderHandleInlineMd(data.evidence_ids, evidenceById);

      let innerH = 30 + linesHeight(labelLines, 14, 1.35) + 16;
      for (const grp of codeLineGroups) {
        innerH += linesHeight(grp, 12, 1.42) + 6;
      }
      if (handles) innerH += 24;
      innerH += 12;
      return { st, data, labelLines, codeLineGroups, handles, h: innerH };
    });

    const rdeCardH = Math.max(122, ...preparedRde.map((p) => p.h));
    const rdeMidY = rdeTopY + Math.round(rdeCardH / 2);

    const rdeCardsSvg = preparedRde.map((p, idx) => {
      const x = innerX + idx * (colW + arrowGap);
      const labelTop = rdeTopY + 30;
      const dividerY = labelTop + linesHeight(p.labelLines, 14, 1.35) + 7;
      let yCursor = dividerY + 9;
      const codesSvgParts = [];
      for (const grp of p.codeLineGroups) {
        codesSvgParts.push(renderSvgTextLines({ x: x + 13, topY: yCursor, lines: grp, fontSize: 12, lineHeight: 1.42, fill: p.st.codeInk }));
        yCursor += linesHeight(grp, 12, 1.42) + 6;
      }
      const handleSvg = p.handles
        ? svgText({ x: x + 13, y: rdeTopY + rdeCardH - 12, text: p.handles, size: 11, weight: '600', fill: p.st.handleInk, family: FONT_MONO })
        : '';

      const arrowCol = idx === 1 ? ACCENT : BAR_CONTRAST;
      const arrowSvg = idx < 2
        ? `<g>
            ${svgRule({ x1: x + colW + 4, y1: rdeMidY, x2: x + colW + arrowGap - 5, y2: rdeMidY, stroke: arrowCol, width: 1.5 })}
            <path d="M${x + colW + arrowGap - 10} ${rdeMidY - 4.5} L${x + colW + arrowGap - 3} ${rdeMidY} L${x + colW + arrowGap - 10} ${rdeMidY + 4.5}" fill="none" stroke="${arrowCol}" stroke-width="1.5"/>
          </g>`
        : '';

      return `<g>
        ${svgBlock({ x, y: rdeTopY, width: colW, height: rdeCardH, fill: p.st.bg })}
        ${svgRule({ x1: x, y1: rdeTopY, x2: x + colW, y2: rdeTopY, stroke: p.st.topStroke, width: p.st.topW })}
        ${svgRule({ x1: x, y1: rdeTopY + rdeCardH, x2: x + colW, y2: rdeTopY + rdeCardH, stroke: RULE_SUBTLE, width: 1 })}
        ${svgText({ x: x + 13, y: rdeTopY + 20, text: p.st.eyebrow, size: 11.5, weight: '700', fill: p.st.eyebrowInk })}
        ${renderSvgTextLines({ x: x + 13, topY: labelTop, lines: p.labelLines, fontSize: 14, lineHeight: 1.35, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY })}
        ${svgRule({ x1: x + 13, y1: dividerY, x2: x + colW - 13, y2: dividerY, stroke: GRID_HAIRLINE, width: 1 })}
        ${codesSvgParts.join('\n        ')}
        ${handleSvg}
        ${arrowSvg}
      </g>`;
    }).join('\n      ');

    const rdeFrameH = (rdeTopY + rdeCardH + 16) - rdeFrameY;
    rdeSvg = `<g data-band="rde-codes">
      ${svgRule({ x1: cx, y1: spineBottomY, x2: cx, y2: rdeFrameY, stroke: ACCENT, width: 1.6 })}
      ${svgBlock({ x: padX, y: rdeFrameY, width: rightX - padX, height: rdeFrameH, fill: SURFACE })}
      ${svgRule({ x1: padX, y1: rdeFrameY, x2: rightX, y2: rdeFrameY, stroke: AXIS_STRONG, width: 1.5 })}
      ${svgRule({ x1: padX, y1: rdeFrameY + rdeFrameH, x2: rightX, y2: rdeFrameY + rdeFrameH, stroke: RULE_SUBTLE, width: 1 })}
      ${svgText({ x: innerX, y: rdeFrameY + 23, text: '文化演进三阶代码 · Raymond Williams', size: 11.5, weight: '800', fill: ACCENT })}
      ${svgText({ x: rightX - 14, y: rdeFrameY + 23, text: '残余（活态余韵）→ 主导（当前共识）→ 新兴（边缘萌芽）', size: 11, weight: '600', fill: INK_MUTED, anchor: 'end' })}
      ${rdeCardsSvg}
    </g>`;

    spineBottomY = rdeFrameY + rdeFrameH;
  }

  // Band 4: Render ALL provided trend hypotheses cleanly across balanced rows (ZERO .slice(0, 3) truncation!)
  const hypRows = chunkBalanced(hypotheses, 3);
  const bGap = 16;
  const trunkY = spineBottomY + 18;
  let curY = spineBottomY + 34;
  let seq = 0;

  const branchParts = [];
  hypRows.forEach((rowHyps, rowIdx) => {
    const cols = rowHyps.length;
    const bW = Math.floor((rightX - padX - bGap * (cols - 1)) / cols);
    const prepared = rowHyps.map((h) => {
      seq += 1;
      const tLines = wrapSvgLines(h.title, bW - 22, 13.5, 2);
      const sLines = wrapSvgLines(h.shift, bW - 22, 12, 3);
      const tH = linesHeight(tLines, 13.5, 1.36);
      const sH = linesHeight(sLines, 12, 1.42);
      const boxH = Math.max(106, 36 + tH + 8 + sH + 14);
      return { h, idxNum: seq, tLines, sLines, tH, boxH };
    });
    const rowH = Math.max(...prepared.map((p) => p.boxH));

    prepared.forEach((p, colIdx) => {
      const bx = padX + colIdx * (bW + bGap);
      const bcx = bx + Math.round(bW / 2);
      const isHigh = p.h.confidence === '高';
      const isLow = p.h.confidence === '低';
      const topStroke = isHigh ? ACCENT : isLow ? BAR_NEUTRAL : AXIS_STRONG;
      const topDash = isLow ? '4 3' : '';
      const connector = rowIdx === 0
        ? `<path d="M${cx} ${spineBottomY} L${cx} ${trunkY} L${bcx} ${trunkY} L${bcx} ${curY}" fill="none" stroke="${AXIS_STRONG}" stroke-width="1.2"/>
           ${svgBlock({ x: bcx - 3, y: curY - 3, width: 6, height: 6, fill: ACCENT })}`
        : '';

      branchParts.push(`<g>
        ${connector}
        ${svgBlock({ x: bx, y: curY, width: bW, height: rowH, fill: isLow ? SURFACE_SUBTLE : SURFACE })}
        ${svgRule({ x1: bx, y1: curY, x2: bx + bW, y2: curY, stroke: topStroke, width: isHigh ? 2 : 1.5, dashed: topDash })}
        ${svgRule({ x1: bx, y1: curY + rowH, x2: bx + bW, y2: curY + rowH, stroke: RULE_SUBTLE, width: 1 })}
        ${svgText({ x: bx + 11, y: curY + 21, text: `激发性假说 ${String(p.idxNum).padStart(2, '0')} · 置信度：${p.h.confidence}`, size: 11, weight: '700', fill: isHigh ? ACCENT : INK_MUTED })}
        ${renderSvgTextLines({ x: bx + 11, topY: curY + 32, lines: p.tLines, fontSize: 13.5, lineHeight: 1.36, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY })}
        ${renderSvgTextLines({ x: bx + 11, topY: curY + 32 + p.tH + 8, lines: p.sLines, fontSize: 12, lineHeight: 1.42, fill: INK_SECONDARY })}
      </g>`);
    });

    curY += rowH + 16;
  });

  const body = [
    svgRule({ x1: padX, y1: topY, x2: rightX, y2: topY, stroke: AXIS_STRONG, width: 2 }),

    // Pole A
    svgText({ x: leftX, y: topY + 26, text: '结构一极 · A', size: 11.5, weight: '800', fill: INK }),
    renderSvgTextLines({ x: leftX, topY: topY + 38, lines: poleATitle, fontSize: 15.5, lineHeight: 1.35, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY }),
    renderSvgTextLines({ x: leftX, topY: topY + 38 + poleATitleH + 8, lines: poleAEv, fontSize: 12.5, lineHeight: 1.45, fill: INK_SECONDARY }),

    // Pole B
    svgText({ x: rightColX, y: topY + 26, text: '对立一极 · B', size: 11.5, weight: '700', fill: INK_MUTED }),
    renderSvgTextLines({ x: rightColX, topY: topY + 38, lines: poleBTitle, fontSize: 15.5, lineHeight: 1.35, fill: INK_SECONDARY, fontWeight: '700', fontFamily: FONT_DISPLAY }),
    renderSvgTextLines({ x: rightColX, topY: topY + 38 + poleBTitleH + 8, lines: poleBEv, fontSize: 12.5, lineHeight: 1.45, fill: INK_MUTED }),

    // Binary Opposition Axis & Central Vermilion Diamond
    svgRule({ x1: leftX + poleW + 10, y1: axisY, x2: rightColX - 10, y2: axisY, stroke: AXIS_STRONG, width: 1.5 }),
    svgRule({ x1: leftX + poleW + 10, y1: axisY - 6, x2: leftX + poleW + 10, y2: axisY + 6, stroke: AXIS_STRONG, width: 1.5 }),
    svgRule({ x1: rightColX - 10, y1: axisY - 6, x2: rightColX - 10, y2: axisY + 6, stroke: AXIS_STRONG, width: 1.5 }),
    `<polygon points="${cx},${axisY - 10} ${cx + 10},${axisY} ${cx},${axisY + 10} ${cx - 10},${axisY}" fill="${ACCENT}"/>`,
    svgText({ x: cx, y: axisY - 18, text: '二元对立轴', size: 11.5, weight: '800', fill: ACCENT, anchor: 'middle' }),
    svgRule({ x1: cx, y1: axisY + 10, x2: cx, y2: medY, stroke: ACCENT, width: 1.8 }),

    // Central Mediator Anchor Block (#1A1A18)
    svgBlock({ x: medX, y: medY, width: medW, height: medH, fill: INK }),
    renderSvgTextLines({ x: medX + 22, topY: medY + 14, lines: medHeaderLines, fontSize: 11.5, lineHeight: 1.35, fill: INVERSE_ACCENT, fontWeight: '700' }),
    renderSvgTextLines({ x: medX + 22, topY: medY + 14 + medHeaderH + 8, lines: formulaLines, fontSize: 13.5, lineHeight: 1.4, fill: INVERSE_TEXT, fontWeight: '700', fontFamily: FONT_MONO }),
    renderSvgTextLines({ x: medX + 22, topY: medY + 14 + medHeaderH + 8 + formulaH + 8, lines: expLines, fontSize: 12.5, lineHeight: 1.45, fill: INVERSE_MUTED }),

    squareSvg,
    rdeSvg,
    ...branchParts,
  ].filter(Boolean).join('\n    ');

  const svgTitle = `文化符号与趋势推演拓扑图（二元转换${semioticSquare ? ' · 符号学四极' : ''}${rdeCodes ? ' · RDE 演进' : ''}）`;

  return wrapMethodSvg({
    diagramId: 'levi-strauss-topology',
    width,
    height: curY + 4,
    ariaLabel: svgTitle,
    title: svgTitle,
    attrs: {
      ...(semioticSquare ? { 'data-has-semiotic-square': 'true' } : {}),
      ...(rdeCodes ? { 'data-has-rde': 'true' } : {}),
    },
    body,
  });
}

// ============================================================================
// 6. JOBS & VALUE CHAIN: JTBD 3-Stage Progression + Borderless A-C-V Ladder
// ============================================================================

function renderJobsAcvSvg(visual, evidenceById = new Map()) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const sGap = 20;
  const sW = Math.floor((rightX - padX - sGap * 2) / 3);
  const topY = 4;

  const stages = [
    { tag: '01 触发情境', title: visual.context_trigger, sub: visual.context_evidence, kind: 'subtle' },
    { tag: '02 核心任务', title: visual.core_job, sub: '', kind: 'light' },
    { tag: '03 期望结果', title: visual.job_outcome, sub: '', kind: 'dark' },
  ];

  const stagePrepared = stages.map((s) => {
    const tLines = wrapSvgLines(s.title, sW - 28, 14.5, 3);
    const subLines = s.sub ? wrapSvgLines(s.sub, sW - 28, 12, 2) : [];
    const tH = linesHeight(tLines, 14.5, 1.36);
    const subH = subLines.length ? linesHeight(subLines, 12, 1.4) : 0;
    const h = 38 + tH + (subH ? 8 + subH : 0) + 18;
    return { ...s, tLines, subLines, tH, h };
  });
  const stageH = Math.max(110, ...stagePrepared.map((s) => s.h));

  const stagesSvg = stagePrepared.map((s, idx) => {
    const x = padX + idx * (sW + sGap);
    const midY = topY + Math.round(stageH / 2);
    const isDark = s.kind === 'dark';
    const isSubtle = s.kind === 'subtle';
    const arrow = idx < 2
      ? `<g>
          ${svgRule({ x1: x + sW + 3, y1: midY, x2: x + sW + sGap - 4, y2: midY, stroke: AXIS_STRONG, width: 1.5 })}
          <path d="M${x + sW + sGap - 8} ${midY - 4} L${x + sW + sGap - 3} ${midY} L${x + sW + sGap - 8} ${midY + 4}" fill="none" stroke="${AXIS_STRONG}" stroke-width="1.5"/>
        </g>`
      : '';
    const bgParts = isDark
      ? [
          svgBlock({ x, y: topY, width: sW, height: stageH, fill: INK }),
        ]
      : [
          svgBlock({ x, y: topY, width: sW, height: stageH, fill: isSubtle ? SURFACE_SUBTLE : SURFACE }),
          svgRule({ x1: x, y1: topY, x2: x + sW, y2: topY, stroke: isSubtle ? BAR_CONTRAST : AXIS_STRONG, width: 2 }),
          svgRule({ x1: x, y1: topY + stageH, x2: x + sW, y2: topY + stageH, stroke: RULE_SUBTLE, width: 1 }),
        ];

    return `<g>
      ${bgParts.join('\n      ')}
      ${svgText({ x: x + 16, y: topY + 24, text: s.tag, size: 11.5, weight: '800', fill: isDark ? INVERSE_ACCENT_SOFT : isSubtle ? INK_MUTED : INK })}
      ${renderSvgTextLines({ x: x + 16, topY: topY + 34, lines: s.tLines, fontSize: 14.5, lineHeight: 1.36, fill: isDark ? INVERSE_TEXT : INK, fontWeight: '800', fontFamily: FONT_DISPLAY })}
      ${s.subLines.length ? renderSvgTextLines({ x: x + 16, topY: topY + 34 + s.tH + 8, lines: s.subLines, fontSize: 12, lineHeight: 1.4, fill: isDark ? INVERSE_MUTED : INK_SECONDARY }) : ''}
      ${arrow}
    </g>`;
  }).join('\n    ');

  // Part B: A -> C [-> V] Laddering Chains (honest 2-step A->C when value omitted/null)
  const acvHeaderY = topY + stageH + 34;
  const badgeColW = 94;
  const colGap = 28;
  const nodeW = Math.floor((rightX - padX - badgeColW - colGap * 2 - 14) / 3);
  const colX = [
    padX + badgeColW + 14,
    padX + badgeColW + 14 + nodeW + colGap,
    padX + badgeColW + 14 + (nodeW + colGap) * 2,
  ];

  let curY = acvHeaderY + 18;
  const chainSvgs = visual.acv_chains.map((chain, idx) => {
    const isExplicit = chain.chain_type === 'explicit';
    const hasVal = hasNonEmptyText(chain.value);
    const aLines = wrapSvgLines(chain.attribute, nodeW - 20, 12.5, 3);
    const cLines = wrapSvgLines(chain.consequence, nodeW - 20, 12.5, 3);
    const vLines = hasVal ? wrapSvgLines(chain.value, nodeW - 20, 12.5, 3) : [];
    const rowH = Math.max(
      62,
      linesHeight(aLines, 12.5, 1.42) + 22,
      linesHeight(cLines, 12.5, 1.42) + 22,
      hasVal ? linesHeight(vLines, 12.5, 1.42) + 22 : 58,
    );
    const midY = curY + Math.round(rowH / 2);
    const linkColor = isExplicit ? AXIS_STRONG : INK_MUTED;
    const dash = isExplicit ? '' : '5 4';
    const chainSeq = String(idx + 1).padStart(2, '0');
    const badgeLabel = hasVal
      ? (isExplicit ? '显式链' : '聚合假设')
      : (isExplicit ? '显式 A→C' : '假设 A→C');

    const linkArrow = (x1, x2) => `<g>
      ${svgRule({ x1: x1 + 3, y1: midY, x2: x2 - 4, y2: midY, stroke: linkColor, width: 1.5, dashed: dash })}
      <path d="M${x2 - 8} ${midY - 4} L${x2 - 3} ${midY} L${x2 - 8} ${midY + 4}" fill="none" stroke="${linkColor}" stroke-width="1.4"/>
    </g>`;

    const cellFrame = (x, isValue) => {
      if (isValue && isExplicit) {
        return [
          svgBlock({ x, y: curY, width: nodeW, height: rowH, fill: ACCENT_SOFT }),
          svgRule({ x1, y1: curY, x2: x + nodeW, y2: curY, stroke: ACCENT, width: 2 }).replace('x1=""', `x1="${x}"`),
        ];
      }
      return null;
    };
    void cellFrame;

    const renderNodeBox = (x, isValue) => {
      if (isValue && isExplicit) {
        return [
          svgBlock({ x, y: curY, width: nodeW, height: rowH, fill: ACCENT_SOFT }),
          svgRule({ x1: x, y1: curY, x2: x + nodeW, y2: curY, stroke: ACCENT, width: 2 }),
          svgRule({ x1: x, y1: curY + rowH, x2: x + nodeW, y2: curY + rowH, stroke: RULE_SUBTLE, width: 1 }),
        ].join('\n      ');
      }
      if (!isExplicit) {
        return [
          svgBlock({ x, y: curY, width: nodeW, height: rowH, fill: SURFACE_SUBTLE }),
          svgRule({ x1: x, y1: curY, x2: x + nodeW, y2: curY, stroke: BAR_NEUTRAL, width: 1, dashed: '4 3' }),
          svgRule({ x1: x, y1: curY + rowH, x2: x + nodeW, y2: curY + rowH, stroke: RULE_SUBTLE, width: 1 }),
        ].join('\n      ');
      }
      return [
        svgBlock({ x, y: curY, width: nodeW, height: rowH, fill: SURFACE }),
        svgRule({ x1: x, y1: curY, x2: x + nodeW, y2: curY, stroke: RULE_SUBTLE, width: 1 }),
        svgRule({ x1: x, y1: curY + rowH, x2: x + nodeW, y2: curY + rowH, stroke: RULE_SUBTLE, width: 1 }),
      ].join('\n      ');
    };

    const valueStepSvg = hasVal
      ? `${linkArrow(colX[1] + nodeW, colX[2])}
      ${renderNodeBox(colX[2], true)}
      ${renderSvgTextLines({ x: colX[2] + 10, topY: curY + 11, lines: vLines, fontSize: 12.5, lineHeight: 1.42, fill: isExplicit ? INK : INK_SECONDARY, fontWeight: isExplicit ? '700' : '500' })}`
      : `${svgRule({ x1: colX[1] + nodeW + 3, y1: midY, x2: colX[2] - 3, y2: midY, stroke: BAR_NEUTRAL, width: 1.2, dashed: '4 4' })}
      ${svgBlock({ x: colX[2], y: curY, width: nodeW, height: rowH, fill: SURFACE_SUBTLE })}
      ${svgRule({ x1: colX[2], y1: curY, x2: colX[2] + nodeW, y2: curY, stroke: BAR_NEUTRAL, width: 1, dashed: '4 3' })}
      ${svgRule({ x1: colX[2], y1: curY + rowH, x2: colX[2] + nodeW, y2: curY + rowH, stroke: RULE_SUBTLE, width: 1 })}
      ${svgText({ x: colX[2] + Math.round(nodeW / 2), y: midY - 4, text: '双段链 A → C', size: 11, weight: '700', fill: INK_MUTED, anchor: 'middle', family: FONT_MONO })}
      ${svgText({ x: colX[2] + Math.round(nodeW / 2), y: midY + 14, text: '个人价值待验证', size: 12, weight: '600', fill: INK_MUTED, anchor: 'middle' })}`;

    const block = `<g>
      ${svgBlock({ x: padX, y: curY, width: badgeColW, height: rowH, fill: isExplicit ? SURFACE : SURFACE_SUBTLE })}
      ${svgRule({ x1: padX, y1: curY, x2: padX + badgeColW, y2: curY, stroke: isExplicit ? AXIS_STRONG : BAR_NEUTRAL, width: isExplicit ? 1.5 : 1, dashed: dash })}
      ${svgRule({ x1: padX, y1: curY + rowH, x2: padX + badgeColW, y2: curY + rowH, stroke: RULE_SUBTLE, width: 1 })}
      ${svgText({ x: padX + 10, y: midY - 2, text: `链路 ${chainSeq}`, size: 11.5, weight: '800', fill: isExplicit ? INK : INK_MUTED })}
      ${svgText({ x: padX + 10, y: midY + 15, text: badgeLabel, size: 11.5, weight: '600', fill: isExplicit ? ACCENT : INK_MUTED })}

      ${renderNodeBox(colX[0], false)}
      ${renderSvgTextLines({ x: colX[0] + 10, topY: curY + 11, lines: aLines, fontSize: 12.5, lineHeight: 1.42, fill: INK })}
      ${linkArrow(colX[0] + nodeW, colX[1])}

      ${renderNodeBox(colX[1], false)}
      ${renderSvgTextLines({ x: colX[1] + 10, topY: curY + 11, lines: cLines, fontSize: 12.5, lineHeight: 1.42, fill: INK })}
      ${valueStepSvg}
    </g>`;
    curY += rowH + 12;
    return block;
  }).join('\n    ');

  // Part C (Optional): Moesta & Spiek Four Forces of Progress Tug-of-War Balance Band (0px Swiss geometry)
  let fourForcesSvg = '';
  if (visual.four_forces) {
    const ff = visual.four_forces;
    const dividerY = curY + 10;
    const headerY = dividerY + 24;
    const colLabelY = headerY + 24;
    const cardW = 340;
    const leftX = padX;
    const rightColX = rightX - cardW;
    const axisX = Math.round(width / 2);

    const prepForce = (force, cfg) => {
      const st = forceStrengthStyle(force.strength);
      const handles = renderHandleInlineMd(force.evidence_ids, evidenceById);
      const sumLines = wrapSvgLines(force.summary, cardW - 28, 12.5, 4);
      const sumH = linesHeight(sumLines, 12.5, 1.42);
      const h = Math.max(82, 34 + sumH + (handles ? 24 : 12));
      return { ...cfg, force, st, handles, sumLines, sumH, h };
    };

    const pushCard = prepForce(ff.push, {
      code: '现状推力（Push）',
      fill: SURFACE,
      topStroke: AXIS_STRONG,
      topW: 2,
      labelInk: INK,
    });
    const anxCard = prepForce(ff.anxiety, {
      code: '新方案焦虑（Anxiety）',
      fill: ACCENT_SOFT,
      topStroke: ACCENT,
      topW: 2,
      labelInk: ACCENT,
    });
    const pullCard = prepForce(ff.pull, {
      code: '新方案拉力（Pull）',
      fill: SURFACE,
      topStroke: AXIS_STRONG,
      topW: 1.5,
      labelInk: INK,
    });
    const habitCard = prepForce(ff.habit, {
      code: '既有习惯惯性（Habit）',
      fill: SURFACE_SUBTLE,
      topStroke: BAR_CONTRAST,
      topW: 1.5,
      labelInk: INK_SECONDARY,
    });

    const row1Y = colLabelY + 12;
    const row1H = Math.max(pushCard.h, anxCard.h);
    const rowGap = 36;
    const row2Y = row1Y + row1H + rowGap;
    const row2H = Math.max(pullCard.h, habitCard.h);
    const axisTopY = row1Y + 4;
    const axisBotY = row2Y + row2H - 4;
    const r1MidY = row1Y + Math.round(row1H / 2);
    const r2MidY = row2Y + Math.round(row2H / 2);
    const threshBoxY = row1Y + row1H + Math.round((rowGap - 24) / 2);

    const renderForceCard = (card, x, y, boxH) => {
      const dashed = card.st?.dashed ?? '';
      const stText = card.st ? `强度：${card.st.label}` : '';
      return `<g>
        ${svgBlock({ x, y, width: cardW, height: boxH, fill: card.fill })}
        ${svgRule({ x1: x, y1: y, x2: x + cardW, y2: y, stroke: card.topStroke, width: card.topW, dashed })}
        ${svgRule({ x1: x, y1: y + boxH, x2: x + cardW, y2: y + boxH, stroke: RULE_SUBTLE, width: 1 })}
        ${svgText({ x: x + 14, y: y + 22, text: card.code, size: 11.5, weight: '800', fill: card.labelInk })}
        ${stText ? svgText({ x: x + cardW - 14, y: y + 22, text: stText, size: 11, weight: '700', fill: INK_MUTED, anchor: 'end' }) : ''}
        ${renderSvgTextLines({ x: x + 14, topY: y + 34, lines: card.sumLines, fontSize: 12.5, lineHeight: 1.42, fill: INK })}
        ${card.handles ? svgText({ x: x + 14, y: y + boxH - 10, text: card.handles, size: 11, weight: '600', fill: INK_MUTED, family: FONT_MONO }) : ''}
      </g>`;
    };

    const driveArrow = (y) => `<g>
      ${svgRule({ x1: leftX + cardW + 4, y1: y, x2: axisX - 10, y2: y, stroke: AXIS_STRONG, width: 1.6 })}
      <path d="M${axisX - 16} ${y - 4} L${axisX - 8} ${y} L${axisX - 16} ${y + 4}" fill="none" stroke="${AXIS_STRONG}" stroke-width="1.5"/>
    </g>`;
    const resistArrow = (y) => `<g>
      ${svgRule({ x1: rightColX - 4, y1: y, x2: axisX + 10, y2: y, stroke: ACCENT, width: 1.6 })}
      <path d="M${axisX + 16} ${y - 4} L${axisX + 8} ${y} L${axisX + 16} ${y + 4}" fill="none" stroke="${ACCENT}" stroke-width="1.5"/>
    </g>`;

    let verdictSvg = '';
    curY = row2Y + row2H + 14;
    if (hasNonEmptyText(ff.switching_verdict)) {
      const vLines = wrapSvgLines(`切换临界判别：${ff.switching_verdict}`, rightX - padX - 28, 12.5, 3);
      const vH = Math.max(44, linesHeight(vLines, 12.5, 1.44) + 20);
      verdictSvg = `<g>
        ${svgBlock({ x: padX, y: curY, width: rightX - padX, height: vH, fill: SURFACE_SUBTLE })}
        ${svgRule({ x1: padX, y1: curY, x2: rightX, y2: curY, stroke: AXIS_STRONG, width: 1, dashed: '4 3' })}
        ${svgRule({ x1: padX, y1: curY + vH, x2: rightX, y2: curY + vH, stroke: RULE_SUBTLE, width: 1 })}
        ${renderSvgTextLines({ x: padX + 14, topY: curY + 10, lines: vLines, fontSize: 12.5, lineHeight: 1.44, fill: INK_SECONDARY, fontWeight: '600' })}
      </g>`;
      curY += vH + 10;
    }

    fourForcesSvg = `<g data-subdiagram="jobs-four-forces">
      ${svgRule({ x1: padX, y1: dividerY, x2: rightX, y2: dividerY, stroke: AXIS_STRONG, width: 1.5 })}
      ${svgText({ x: padX, y: headerY, text: '切换四力对抗图（Moesta & Spiek）', size: 12, weight: '800', fill: INK })}
      ${svgText({ x: rightX, y: headerY, text: '切换判别：Push + Pull > Anxiety + Habit', size: 11.5, weight: '700', fill: INK_MUTED, anchor: 'end', family: FONT_MONO })}

      ${svgText({ x: leftX, y: colLabelY, text: '推动切换（现状推力 + 新方案拉力） →', size: 11.5, weight: '700', fill: INK })}
      ${svgText({ x: rightX, y: colLabelY, text: '← 阻碍切换（新方案焦虑 + 既有习惯惯性）', size: 11.5, weight: '700', fill: ACCENT, anchor: 'end' })}

      ${svgRule({ x1: axisX, y1: axisTopY, x2: axisX, y2: axisBotY, stroke: AXIS_STRONG, width: 1.5, dashed: '5 4' })}
      ${svgBlock({ x: axisX - 54, y: threshBoxY, width: 108, height: 24, fill: SURFACE, stroke: AXIS_STRONG, strokeWidth: 1 })}
      ${svgText({ x: axisX, y: threshBoxY + 16, text: '切换临界线', size: 11.5, weight: '700', fill: INK, anchor: 'middle' })}

      ${renderForceCard(pushCard, leftX, row1Y, row1H)}
      ${driveArrow(r1MidY)}
      ${renderForceCard(anxCard, rightColX, row1Y, row1H)}
      ${resistArrow(r1MidY)}

      ${renderForceCard(pullCard, leftX, row2Y, row2H)}
      ${driveArrow(r2MidY)}
      ${renderForceCard(habitCard, rightColX, row2Y, row2H)}
      ${resistArrow(r2MidY)}

      ${verdictSvg}
    </g>`;
  }

  const body = [
    stagesSvg,
    svgRule({ x1: padX, y1: acvHeaderY - 12, x2: rightX, y2: acvHeaderY - 12, stroke: AXIS_STRONG, width: 1.5 }),
    svgText({ x: padX, y: acvHeaderY + 6, text: '链路口径', size: 11.5, weight: '700', fill: INK_MUTED }),
    svgText({ x: colX[0], y: acvHeaderY + 6, text: '属性（A）', size: 11.5, weight: '700', fill: INK }),
    svgText({ x: colX[1], y: acvHeaderY + 6, text: '后果（C）', size: 11.5, weight: '700', fill: INK }),
    svgText({ x: colX[2], y: acvHeaderY + 6, text: '个人价值（V · 可选）', size: 11.5, weight: '800', fill: ACCENT }),
    chainSvgs,
    fourForcesSvg,
  ].filter(Boolean).join('\n    ');

  return wrapMethodSvg({
    diagramId: 'jobs-acv-chain',
    width,
    height: curY + 6,
    ariaLabel: '消费任务流程与 A-C-V 价值链图',
    title: '消费任务流程与 A-C-V 价值链图',
    body,
  });
}

// ============================================================================
// 7. BRAND RELATIONSHIP: Chronological Event Timeline + Non-Scored 6-Facet BRQ Band
// ============================================================================

function renderBrandRelationshipTimelineSvg(events, diagnosticLevel) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const isSignal = diagnosticLevel === 'relationship_signal';
  const cueText = isSignal ? '虚线时间轴＝缺完整纵向轨迹，按当前事件片段诚实呈现' : '实线时间轴＝具备纵向演变事件记录';

  if (events.length <= 4) {
    const cols = Math.max(1, events.length);
    const gap = 16;
    const cardW = Math.floor((rightX - padX - gap * (cols - 1)) / cols);
    const spineY = 44;
    const cardTopY = 68;

    const prepared = events.map((ev) => {
      const stageLines = wrapSvgLines(ev.stage, cardW - 20, 13.5, 2);
      const evLines = wrapSvgLines(ev.event, cardW - 20, 12.5, 4);
      const sigLines = ev.actor_signal ? wrapSvgLines(`信号：${ev.actor_signal}`, cardW - 20, 11.5, 2) : [];
      const stageH = linesHeight(stageLines, 13.5, 1.34);
      const evH = linesHeight(evLines, 12.5, 1.44);
      const sigH = sigLines.length ? linesHeight(sigLines, 11.5, 1.34) : 0;
      const h = 14 + stageH + 8 + evH + (sigH ? 10 + sigH : 0) + 14;
      return { ev, stageLines, evLines, sigLines, stageH, evH, h };
    });
    const maxH = Math.max(114, ...prepared.map((p) => p.h));
    const totalH = cardTopY + maxH + 12;

    const firstCx = padX + Math.round(cardW / 2);
    const lastCx = padX + (cols - 1) * (cardW + gap) + Math.round(cardW / 2);

    const nodesSvg = prepared.map((p, idx) => {
      const x = padX + idx * (cardW + gap);
      const cx = x + Math.round(cardW / 2);
      return `<g>
        ${svgRule({ x1: cx, y1: spineY + 9, x2: cx, y2: cardTopY, stroke: RULE_SUBTLE, width: 1.2 })}
        <circle cx="${cx}" cy="${spineY}" r="9" fill="${INK}"/>
        ${svgText({ x: cx, y: spineY + 3.5, text: String(idx + 1), size: 10.5, weight: '800', fill: INVERSE_TEXT, anchor: 'middle' })}
        ${svgBlock({ x, y: cardTopY, width: cardW, height: maxH, fill: SURFACE })}
        ${svgRule({ x1: x, y1: cardTopY, x2: x + cardW, y2: cardTopY, stroke: AXIS_STRONG, width: 1.5 })}
        ${svgRule({ x1: x, y1: cardTopY + maxH, x2: x + cardW, y2: cardTopY + maxH, stroke: RULE_SUBTLE, width: 1 })}
        ${renderSvgTextLines({ x: x + 10, topY: cardTopY + 12, lines: p.stageLines, fontSize: 13.5, lineHeight: 1.34, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY })}
        ${renderSvgTextLines({ x: x + 10, topY: cardTopY + 12 + p.stageH + 8, lines: p.evLines, fontSize: 12.5, lineHeight: 1.44, fill: INK_SECONDARY })}
        ${p.sigLines.length ? renderSvgTextLines({ x: x + 10, topY: cardTopY + 12 + p.stageH + 8 + p.evH + 10, lines: p.sigLines, fontSize: 11.5, lineHeight: 1.34, fill: INK_MUTED, fontWeight: '600' }) : ''}
      </g>`;
    }).join('\n    ');

    const body = [
      svgText({ x: padX, y: 16, text: cueText, size: 11.5, weight: '600', fill: INK_MUTED }),
      cols > 1 ? svgRule({ x1: firstCx, y1: spineY, x2: lastCx, y2: spineY, stroke: AXIS_STRONG, width: 1.8, dashed: isSignal ? '6 4' : '' }) : '',
      nodesSvg,
    ].join('\n    ');

    return wrapMethodSvg({
      diagramId: 'brand-relationship-timeline',
      width,
      height: totalH,
      ariaLabel: '品牌关系事件时间轴',
      title: '品牌关系事件时间轴',
      body,
    });
  }

  // Vertical chronological rail for 5+ events: compute EVERY node center first so spine y1/y2 align EXACTLY
  const railX = 170;
  const contentX = railX + 24;
  const contentW = rightX - contentX;
  let curY = 30;

  const rowNodes = events.map((ev, idx) => {
    const stageLines = wrapSvgLines(ev.stage, railX - 30, 13, 2);
    const evLines = wrapSvgLines(ev.event, contentW - 24, 13, 3);
    const sigLines = ev.actor_signal ? wrapSvgLines(`信号：${ev.actor_signal}`, contentW - 24, 11.5, 2) : [];
    const stageH = linesHeight(stageLines, 13, 1.34);
    const evH = linesHeight(evLines, 13, 1.44);
    const sigH = sigLines.length ? linesHeight(sigLines, 11.5, 1.34) : 0;
    const rowH = Math.max(58, 12 + evH + (sigH ? 8 + sigH : 0) + 12, stageH + 22);
    const y = curY;
    const midY = y + Math.round(rowH / 2);
    curY += rowH + 10;
    return { ev, idx, stageLines, evLines, sigLines, stageH, evH, y, rowH, midY };
  });

  const spineY1 = rowNodes[0].midY;
  const spineY2 = rowNodes[rowNodes.length - 1].midY;

  const rowsSvg = rowNodes.map((r) => `<g>
      ${renderSvgTextLines({ x: railX - 22, topY: r.midY - Math.round(r.stageH / 2), lines: r.stageLines, fontSize: 13, lineHeight: 1.34, fill: INK, fontWeight: '800', anchor: 'end', fontFamily: FONT_DISPLAY })}
      ${svgRule({ x1: railX + 9, y1: r.midY, x2: contentX, y2: r.midY, stroke: RULE_SUBTLE, width: 1 })}
      <circle cx="${railX}" cy="${r.midY}" r="9" fill="${INK}"/>
      ${svgText({ x: railX, y: r.midY + 3.5, text: String(r.idx + 1), size: 10.5, weight: '800', fill: INVERSE_TEXT, anchor: 'middle' })}
      ${svgBlock({ x: contentX, y: r.y, width: contentW, height: r.rowH, fill: SURFACE })}
      ${svgRule({ x1: contentX, y1: r.y, x2: rightX, y2: r.y, stroke: r.idx === 0 ? RULE_SUBTLE : GRID_HAIRLINE, width: 1 })}
      ${svgRule({ x1: contentX, y1: r.y + r.rowH, x2: rightX, y2: r.y + r.rowH, stroke: RULE_SUBTLE, width: 1 })}
      ${renderSvgTextLines({ x: contentX + 12, topY: r.y + 11, lines: r.evLines, fontSize: 13, lineHeight: 1.44, fill: INK })}
      ${r.sigLines.length ? renderSvgTextLines({ x: contentX + 12, topY: r.y + 11 + r.evH + 8, lines: r.sigLines, fontSize: 11.5, lineHeight: 1.34, fill: INK_MUTED, fontWeight: '600' }) : ''}
    </g>`).join('\n    ');

  const body = [
    svgText({ x: padX, y: 16, text: cueText, size: 11.5, weight: '600', fill: INK_MUTED }),
    svgRule({ x1: railX, y1: spineY1, x2: railX, y2: spineY2, stroke: AXIS_STRONG, width: 1.8, dashed: isSignal ? '6 4' : '' }),
    rowsSvg,
  ].join('\n    ');

  return wrapMethodSvg({
    diagramId: 'brand-relationship-timeline',
    width,
    height: curY + 4,
    ariaLabel: '品牌关系事件时间轴',
    title: '品牌关系事件时间轴',
    body,
  });
}

function renderFournierFormsStripSvg(relationshipTypes, evidenceById) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const gap = 14;
  const count = relationshipTypes.length;
  const cols = count === 4 ? 2 : Math.min(3, Math.max(1, count));
  const cardW = Math.floor((rightX - padX - gap * (cols - 1)) / cols);

  const prepared = relationshipTypes.map((item) => {
    const traj = trajectoryStyle(item.trajectory);
    const trajText = traj ? `趋势：${traj.label}` : '';
    const trajW = trajText ? estimateTextWidth(trajText, 11) + 14 : 0;
    const clusterMaxW = Math.max(80, cardW - 24 - (trajW ? trajW + 8 : 0));
    const clusterLines = item.cluster ? wrapSvgLines(item.cluster, clusterMaxW, 11, 1) : [];
    const { primary, secondary } = splitBilingualForm(item.form);
    const priLines = wrapSvgLines(primary, cardW - 24, 14.5, 2);
    const secLines = secondary ? wrapSvgLines(secondary, cardW - 24, 11.5, 2) : [];
    const sigLines = wrapSvgLines(item.signal, cardW - 24, 12, 3);
    const handles = renderHandleInlineMd(item.evidence_ids, evidenceById);
    const priH = linesHeight(priLines, 14.5, 1.32);
    const secH = secLines.length ? linesHeight(secLines, 11.5, 1.34) + 3 : 0;
    const sigH = linesHeight(sigLines, 12, 1.42);
    const hasTopMeta = Boolean(item.cluster || traj);
    const titleTopOff = hasTopMeta ? 34 : 14;
    const h = Math.max(114, titleTopOff + priH + secH + 14 + sigH + (handles ? 24 : 14));
    return { item, traj, trajText, clusterLines, priLines, secLines, sigLines, handles, priH, secH, titleTopOff, h };
  });

  let curY = 28;
  const cardsSvg = [];
  for (let rowStart = 0; rowStart < prepared.length; rowStart += cols) {
    const row = prepared.slice(rowStart, rowStart + cols);
    const rowH = Math.max(...row.map((r) => r.h));
    row.forEach((r, cIdx) => {
      const x = padX + cIdx * (cardW + gap);
      const y = curY;
      const topStroke = r.traj ? r.traj.topStroke : AXIS_STRONG;
      const topWidth = r.traj ? r.traj.topWidth : 1.5;
      const bg = r.traj ? r.traj.bg : SURFACE;
      const dashed = r.traj?.dashed ?? '';
      const secTopY = y + r.titleTopOff + r.priH + 3;
      const dividerY = y + r.titleTopOff + r.priH + r.secH + 6;
      const sigTopY = dividerY + 8;

      cardsSvg.push(`<g>
        ${svgBlock({ x, y, width: cardW, height: rowH, fill: bg })}
        ${svgRule({ x1: x, y1: y, x2: x + cardW, y2: y, stroke: topStroke, width: topWidth, dashed })}
        ${svgRule({ x1: x, y1: y + rowH, x2: x + cardW, y2: y + rowH, stroke: RULE_SUBTLE, width: 1 })}
        ${r.clusterLines.length ? svgText({ x: x + 12, y: y + 20, text: r.clusterLines[0], size: 11, weight: '700', fill: INK_MUTED }) : ''}
        ${r.trajText ? svgText({ x: x + cardW - 12, y: y + 20, text: r.trajText, size: 11, weight: '700', fill: r.traj.ink, anchor: 'end' }) : ''}
        ${renderSvgTextLines({ x: x + 12, topY: y + r.titleTopOff, lines: r.priLines, fontSize: 14.5, lineHeight: 1.32, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY })}
        ${r.secLines.length ? renderSvgTextLines({ x: x + 12, topY: secTopY, lines: r.secLines, fontSize: 11.5, lineHeight: 1.34, fill: INK_MUTED, fontFamily: FONT_MONO }) : ''}
        ${svgRule({ x1: x + 12, y1: dividerY, x2: x + cardW - 12, y2: dividerY, stroke: GRID_HAIRLINE, width: 1 })}
        ${renderSvgTextLines({ x: x + 12, topY: sigTopY, lines: r.sigLines, fontSize: 12, lineHeight: 1.42, fill: INK_SECONDARY })}
        ${r.handles ? svgText({ x: x + 12, y: y + rowH - 10, text: r.handles, size: 11, weight: '600', fill: ACCENT, family: FONT_MONO }) : ''}
      </g>`);
    });
    curY += rowH + 14;
  }

  const body = [
    svgText({ x: padX, y: 16, text: '依据 Fournier (1998) 十五种关系形态定性归类 · 同一语料可并存多种形态 · 严禁折算忠诚度总分', size: 11.5, weight: '600', fill: INK_MUTED }),
    ...cardsSvg,
  ].join('\n    ');

  return wrapMethodSvg({
    diagramId: 'brand-relationship-forms',
    width,
    height: curY + 4,
    ariaLabel: 'Fournier 消费者—品牌关系形态卡带',
    title: 'Fournier 消费者—品牌关系形态卡带（定性归类 · 无总分）',
    body,
  });
}

function renderBrqEvidenceBandSvg(dimensions) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const count = Math.max(1, dimensions.length);
  const gap = 10;
  const cellW = Math.floor((rightX - padX - gap * (count - 1)) / count);
  const topY = 8;

  const prepared = dimensions.map((d) => {
    const st = brqStatusStyle(d.status);
    const nameLines = wrapSvgLines(d.name, cellW - 16, 13, 2);
    const nameH = linesHeight(nameLines, 13, 1.32);
    return { d, st, nameLines, h: Math.max(82, 42 + nameH + 14) };
  });
  const cellH = Math.max(...prepared.map((p) => p.h));
  const totalH = topY + cellH + 34;

  const cellsSvg = prepared.map((p, idx) => {
    const x = padX + idx * (cellW + gap);
    return `<g>
      ${svgBlock({ x, y: topY, width: cellW, height: cellH, fill: p.st.bg, stroke: p.st.barColor, strokeWidth: 1, dashed: p.st.dashed })}
      ${svgText({ x: x + cellW / 2, y: topY + 26, text: p.st.label, size: 11.5, weight: '800', fill: p.st.ink, anchor: 'middle' })}
      ${renderSvgTextLines({ x: x + cellW / 2, topY: topY + 40, lines: p.nameLines, fontSize: 13, lineHeight: 1.32, fill: p.st.nameInk, fontWeight: '700', anchor: 'middle', fontFamily: FONT_DISPLAY })}
    </g>`;
  }).join('\n    ');

  const body = [
    cellsSvg,
    svgText({ x: padX, y: totalH - 10, text: '图例：实黑细框＝证据已支撑 · 深朱红底框＝混合张力 · 虚线浅灰＝证据不足（逐构面独立定性，绝不合成总分或雷达图）', size: 11.5, weight: '500', fill: INK_MUTED }),
  ].join('\n    ');

  return wrapMethodSvg({
    diagramId: 'brand-relationship-brq-band',
    width,
    height: totalH,
    ariaLabel: 'BRQ 六构面非评分质性证据带',
    title: 'BRQ 六构面非评分质性证据带（无总分、非雷达图）',
    body,
  });
}

// ============================================================================
// 8. BRAND COMMUNITY: Borderless Member-Brand-Member Network SVG
// ============================================================================

function renderBrandCommunityNetworkSvg(visual) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const isEstablished = visual.maturity_level === 'established_community';
  const memberEdgeDash = isEstablished ? '' : '5 4';
  const memberEdgeColor = isEstablished ? ACCENT : INK_MUTED;

  const panelW = 250;
  const leftX = padX;
  const rightPanelX = rightX - panelW;
  const boxY = 8;

  const aNameLines = wrapSvgLines(visual.member_group_a.name, panelW - 24, 14, 2);
  const bNameLines = wrapSvgLines(visual.member_group_b.name, panelW - 24, 14, 2);
  const nameBandH = Math.max(linesHeight(aNameLines, 14, 1.32), linesHeight(bNameLines, 14, 1.32));
  const nodesTopOffset = 14 + nameBandH + 26;

  const aLines = wrapSvgLines(visual.member_group_a.relations, panelW - 24, 12, 3);
  const bLines = wrapSvgLines(visual.member_group_b.relations, panelW - 24, 12, 3);
  const relTopY = boxY + nodesTopOffset + 66;
  const relH = Math.max(linesHeight(aLines, 12, 1.4), linesHeight(bLines, 12, 1.4));
  const boxH = Math.max(198, relTopY - boxY + relH + 16);

  const leftNodes = [
    { x: leftX + 76, y: boxY + nodesTopOffset, t: 'M1' },
    { x: leftX + 174, y: boxY + nodesTopOffset - 6, t: 'M2' },
    { x: leftX + 126, y: boxY + nodesTopOffset + 44, t: 'M3' },
  ];
  const rightNodes = [
    { x: rightPanelX + 76, y: boxY + nodesTopOffset - 6, t: 'M4' },
    { x: rightPanelX + 174, y: boxY + nodesTopOffset, t: 'M5' },
    { x: rightPanelX + 124, y: boxY + nodesTopOffset + 44, t: 'M6' },
  ];

  const brandCx = Math.round(width / 2);
  const brandCy = boxY + Math.round(boxH * 0.44);
  const brandTokens = String(visual.brand_node || '').trim().split(/\s+/);
  const brandNameLines = brandTokens.length === 2 && estimateTextWidth(brandTokens[0], 13) <= 104 && estimateTextWidth(brandTokens[1], 13) <= 104
    ? brandTokens
    : wrapSvgLines(visual.brand_node, 108, 13, 2);

  const bridgeLabel = isEstablished ? '成员—成员直接互链（已证实）' : '成员—成员互链薄弱（虚线 · 待证实）';
  const bridgeBoxW = estimateTextWidth(bridgeLabel, 11.5) + 24;
  const boundY = boxY + boxH + 26;
  const boundLines = wrapSvgLines(visual.maturity_boundary, width - 122, 12.5, 3);
  const boundH = Math.max(48, linesHeight(boundLines, 12.5, 1.44) + 22);
  const totalH = boundY + boundH + 10;

  const drawCluster = (x, nameLines, nodes, relLines) => `<g>
      ${svgBlock({ x, y: boxY, width: panelW, height: boxH, fill: SURFACE })}
      ${svgRule({ x1: x, y1: boxY, x2: x + panelW, y2: boxY, stroke: AXIS_STRONG, width: 1.5 })}
      ${svgRule({ x1: x, y1: boxY + boxH, x2: x + panelW, y2: boxY + boxH, stroke: RULE_SUBTLE, width: 1 })}
      ${renderSvgTextLines({ x: x + 12, topY: boxY + 12, lines: nameLines, fontSize: 14, lineHeight: 1.32, fill: INK, fontWeight: '800', fontFamily: FONT_DISPLAY })}
      ${svgRule({ x1: nodes[0].x, y1: nodes[0].y, x2: nodes[1].x, y2: nodes[1].y, stroke: memberEdgeColor, width: 1.5, dashed: memberEdgeDash })}
      ${svgRule({ x1: nodes[1].x, y1: nodes[1].y, x2: nodes[2].x, y2: nodes[2].y, stroke: memberEdgeColor, width: 1.5, dashed: memberEdgeDash })}
      ${svgRule({ x1: nodes[0].x, y1: nodes[0].y, x2: nodes[2].x, y2: nodes[2].y, stroke: memberEdgeColor, width: 1.5, dashed: memberEdgeDash })}
      ${nodes.map((n) => `<circle cx="${n.x}" cy="${n.y}" r="13.5" fill="${SURFACE}" stroke="${isEstablished ? AXIS_STRONG : INK_MUTED}" stroke-width="1.4"/>${svgText({ x: n.x, y: n.y + 4, text: n.t, size: 11, weight: '700', fill: INK, anchor: 'middle' })}`).join('')}
      ${renderSvgTextLines({ x: x + 12, topY: relTopY, lines: relLines, fontSize: 12, lineHeight: 1.4, fill: INK_SECONDARY })}
    </g>`;

  const body = [
    drawCluster(leftX, aNameLines, leftNodes, aLines),
    drawCluster(rightPanelX, bNameLines, rightNodes, bLines),

    // Consumer <-> Brand links
    svgRule({ x1: leftX + panelW, y1: brandCy, x2: brandCx - 64, y2: brandCy, stroke: AXIS_STRONG, width: 1.5 }),
    svgRule({ x1: brandCx + 64, y1: brandCy, x2: rightPanelX, y2: brandCy, stroke: AXIS_STRONG, width: 1.5 }),
    svgText({ x: Math.round((leftX + panelW + brandCx - 64) / 2), y: brandCy - 8, text: '成员 ↔ 品牌', size: 11, weight: '600', fill: INK_MUTED, anchor: 'middle' }),
    svgText({ x: Math.round((brandCx + 64 + rightPanelX) / 2), y: brandCy - 8, text: '品牌 ↔ 成员', size: 11, weight: '600', fill: INK_MUTED, anchor: 'middle' }),

    // Central Brand Hub (#1A1A18 circle with vermilion accent ring when established)
    `<circle cx="${brandCx}" cy="${brandCy}" r="60" fill="${INK}" stroke="${isEstablished ? ACCENT : AXIS_STRONG}" stroke-width="${isEstablished ? '2.5' : '1.5'}"/>`,
    svgText({ x: brandCx, y: brandCy - 18, text: '品牌枢纽', size: 11, weight: '700', fill: INVERSE_ACCENT_SOFT, anchor: 'middle' }),
    renderSvgTextLines({ x: brandCx, topY: brandCy - 4, lines: brandNameLines, fontSize: 13, lineHeight: 1.34, fill: INVERSE_TEXT, fontWeight: '800', anchor: 'middle', fontFamily: FONT_DISPLAY }),

    // Member-to-Member direct cross-cluster bridge arc
    `<path d="M ${leftX + panelW} ${boxY + boxH - 18} Q ${brandCx} ${boxY + boxH + 18} ${rightPanelX} ${boxY + boxH - 18}" fill="none" stroke="${memberEdgeColor}" stroke-width="1.8"${memberEdgeDash ? ` stroke-dasharray="${memberEdgeDash}"` : ''}/>`,
    svgBlock({ x: brandCx - Math.round(bridgeBoxW / 2), y: boxY + boxH - 12, width: bridgeBoxW, height: 24, fill: SURFACE, stroke: memberEdgeColor, strokeWidth: 1, dashed: memberEdgeDash }),
    svgText({ x: brandCx, y: boxY + boxH + 4, text: bridgeLabel, size: 11.5, weight: '700', fill: isEstablished ? ACCENT : INK_MUTED, anchor: 'middle' }),

    // Maturity Boundary Strip
    svgBlock({ x: padX, y: boundY, width: rightX - padX, height: boundH, fill: isEstablished ? SURFACE : SURFACE_SUBTLE }),
    svgRule({ x1: padX, y1: boundY, x2: rightX, y2: boundY, stroke: isEstablished ? AXIS_STRONG : BAR_NEUTRAL, width: 1, dashed: isEstablished ? '' : '4 4' }),
    svgText({ x: padX + 14, y: boundY + 22, text: '成熟度边界', size: 11.5, weight: '800', fill: isEstablished ? INK : ACCENT }),
    renderSvgTextLines({ x: padX + 94, topY: boundY + 11, lines: boundLines, fontSize: 12.5, lineHeight: 1.44, fill: INK_SECONDARY, fontWeight: '600' }),
    svgRule({ x1: padX, y1: boundY + boundH, x2: rightX, y2: boundY + boundH, stroke: RULE_SUBTLE, width: 1 }),
  ].join('\n    ');

  return wrapMethodSvg({
    diagramId: 'brand-community-network',
    width,
    height: totalH,
    ariaLabel: '品牌社群成员—品牌—成员关系网络结构图',
    title: '品牌社群成员—品牌—成员关系网络结构图',
    attrs: { 'data-maturity': visual.maturity_level },
    body,
  });
}

// ============================================================================
// MAIN DISPATCHER: ALL 8+1 METHODS (MD + HTML SINGLE-SOURCE PARITY)
// ============================================================================

export function renderMethodSection(method, visual, { evidenceById, metricsById }) {
  switch (method) {
    case 'inductive-thematic': {
      const freqIds = Array.isArray(visual.frequency_metric_ids) && visual.frequency_metric_ids.length
        ? visual.frequency_metric_ids
        : visual.themes.map((t) => t.metric_id).filter(Boolean);
      let freqMetrics = freqIds.map((id) => metricsById.get(id)).filter(Boolean);
      if (freqMetrics.length === 0) {
        freqMetrics = visual.themes
          .filter((t) => t.count !== undefined && t.denominator !== undefined)
          .map((t) => ({
            metric_id: t.theme_id,
            kind: 'ratio',
            label: `${t.theme_id} ${t.name}`,
            numerator: t.count,
            denominator: t.denominator,
            filter: t.definition,
            report_tokens: [
              `${t.count}/${t.denominator}`,
              ...(t.percentage !== undefined ? [`${t.percentage}%`] : []),
            ],
          }));
      }

      const diagLabel = humanizeInductiveDiagnostic(visual.diagnostic_level);

      const mdLines = [
        `## 主题结构与张力分析：${visual.headline}`,
        '',
        `- **诊断层级**：${diagLabel}`,
        `- **编码本说明**：${visual.codebook_summary}`,
        '',
      ];
      if (freqMetrics.length) {
        mdLines.push('| 主题 | 指标口径 | 报告展示 |');
        mdLines.push('|---|---|---|');
        for (const m of freqMetrics) {
          mdLines.push(`| ${escMdCell(m.label)} | ${escMdCell(m.filter)} | ${escMdCell((m.report_tokens ?? []).join(' / '))} |`);
        }
        mdLines.push('');
      }
      for (const theme of visual.themes) {
        const handles = renderHandleInlineMd(theme.evidence_ids, evidenceById);
        const freqSuffix = theme.count !== undefined && theme.denominator !== undefined
          ? `（${theme.count}/${theme.denominator}${theme.percentage !== undefined ? `，${theme.percentage}%` : ''}）`
          : '';
        mdLines.push(`### ${theme.theme_id} · ${theme.name}${freqSuffix}`);
        if (Array.isArray(theme.first_order_terms) && theme.first_order_terms.length) {
          mdLines.push(`- **一阶受访者原话概念**：${theme.first_order_terms.map((t) => `「${t}」`).join('；')}`);
        }
        mdLines.push(`- **主题定义**：${theme.definition}`);
        if (hasNonEmptyText(theme.aggregate_dimension)) {
          mdLines.push(`- **聚合维度**：${theme.aggregate_dimension}`);
        }
        mdLines.push(`- **内部张力**：${theme.tension}`);
        if (theme.segment_contrast) mdLines.push(`- **分群对比**：${theme.segment_contrast}`);
        mdLines.push(`- **反证与边界**：${theme.counter_note}`);
        if (handles) mdLines.push(`- **关联证据**：${handles}`);
        mdLines.push('');
      }

      const barSvg = renderHorizontalBarChartSvg({
        metrics: freqMetrics,
        accentColor: ACCENT,
        ariaLabel: '归纳主题编码频次分布图',
        diagramId: 'inductive-frequency-bars',
      });

      const themeCardsHtml = visual.themes.map((theme) => {
        const freqTag = theme.count !== undefined && theme.denominator !== undefined
          ? renderStatusTag(`${theme.count}/${theme.denominator}${theme.percentage !== undefined ? ` · ${theme.percentage}%` : ''}`, 'accent')
          : '';
        const hasFirstOrder = Array.isArray(theme.first_order_terms) && theme.first_order_terms.length > 0;
        const hasAggDim = hasNonEmptyText(theme.aggregate_dimension);
        const aggTag = hasAggDim ? renderStatusTag(`聚合维度：${theme.aggregate_dimension}`, 'strong') : '';
        const gioiaHtml = (hasFirstOrder || hasAggDim)
          ? `<div class="gioia-ladder">
              ${hasFirstOrder ? `<div class="gioia-tier"><span class="gioia-tag">一阶受访者原话概念</span><div class="gioia-terms">${theme.first_order_terms.map((t) => `<span class="gioia-term">「${escHtml(t)}」</span>`).join('')}</div></div>` : ''}
              <div class="gioia-tier"><span class="gioia-tag">二阶研究者抽象主题</span><span class="gioia-val">${escHtml(theme.name)}</span></div>
              ${hasAggDim ? `<div class="gioia-tier"><span class="gioia-tag">三阶聚合结构维度</span><span class="gioia-val gioia-val--accent">${escHtml(theme.aggregate_dimension)}</span></div>` : ''}
            </div>`
          : '';
        return `<article class="data-card">
          <div class="finding-head"><span class="eyebrow">${escHtml(theme.theme_id)}</span><div class="finding-anchors">${freqTag}${aggTag}</div></div>
          <h3>${escHtml(theme.name)}</h3>
          ${gioiaHtml}
          <p class="card-copy">${escHtml(theme.definition)}</p>
          <p class="meta-line"><b>内部张力：</b>${escHtml(theme.tension)}</p>
          ${theme.segment_contrast ? `<p class="meta-line"><b>分群对比：</b>${escHtml(theme.segment_contrast)}</p>` : ''}
          <div class="counter"><b>反证与边界：</b>${escHtml(theme.counter_note)}</div>
          ${renderHandleBadgesHtml(theme.evidence_ids, evidenceById)}
        </article>`;
      }).join('\n');

      const themeFoldHtml = themeCardsHtml
        ? `<details class="fold fold--panel" data-fold="theme-breakdown">
            <summary>展开编码主题定义、张力与边界明细</summary>
            <div class="theme-fold-grid">${themeCardsHtml}</div>
          </details>`
        : '';

      const html = renderSectionShell({
        id: 'method-inductive',
        navTitle: '主题结构与张力',
        kicker: `通用归纳主题分析 · ${diagLabel}`,
        headline: visual.headline,
        dek: visual.codebook_summary,
        body: `${barSvg ? renderDiagramFrame({
          title: '编码主题频次分布',
          meta: diagLabel,
          metaTone: 'muted',
          svg: barSvg,
          caption: '低饱和深朱红单点锁定最高频核心主题，数值直接源自已校验指标汇总表；各主题明细默认折叠，与下方核心主张卡片合并呈阅。',
        }) : ''}${themeFoldHtml}`,
      });

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'gwtb': {
      const isMulti = visual.mode === 'multi-brand';
      const mdLines = [
        `## GWTB 策略分析：${visual.headline}`,
        '',
        `- **分析模式**：${isMulti ? `多品牌并排对照（${visual.brands.length} 个品牌）` : '单品牌四格策略板'}`,
        '',
      ];

      if (isMulti) {
        mdLines.push('| 品牌 | 官方性覆盖 | 说明 | GET（受众） | WHO（真实张力） | TO（可观察改变） | BY（说服机制） |');
        mdLines.push('|---|---|---|---|---|---|---|');
        for (const b of visual.brands) {
          const gH = renderHandleInlineMd(b.get.evidence_ids, evidenceById);
          const wH = renderHandleInlineMd(b.who.evidence_ids, evidenceById);
          const tH = renderHandleInlineMd(b.to.evidence_ids, evidenceById);
          const byH = renderHandleInlineMd(b.by.evidence_ids, evidenceById);
          mdLines.push(
            `| ${escMdCell(b.brand)} | ${escMdCell(humanizeOfficialCoverage(b.official_coverage))} | ${escMdCell(b.officiality_note)} | ${escMdCell(`${b.get.statement} ${gH}`)} | ${escMdCell(`${b.who.statement} ${wH}`)} | ${escMdCell(`${b.to.statement} ${tH}`)} | ${escMdCell(`${b.by.statement} ${byH}`)} |`,
          );
        }
        mdLines.push('');
        for (const b of visual.brands) {
          const covLabel = humanizeOfficialCoverage(b.official_coverage);
          mdLines.push(`### ${b.brand}（${covLabel} · ${b.officiality_note}${b.confidence ? ` · 置信度：${b.confidence}` : ''}）`);
          mdLines.push(`- **GET**：${b.get.statement} —— ${b.get.reason} ${renderHandleInlineMd(b.get.evidence_ids, evidenceById)}`);
          mdLines.push(`- **WHO**：${b.who.statement} —— ${b.who.reason} ${renderHandleInlineMd(b.who.evidence_ids, evidenceById)}`);
          mdLines.push(`- **TO**：${b.to.statement} —— ${b.to.reason} ${renderHandleInlineMd(b.to.evidence_ids, evidenceById)}`);
          mdLines.push(`- **BY**：${b.by.statement} —— ${b.by.reason} ${renderHandleInlineMd(b.by.evidence_ids, evidenceById)}`);
          mdLines.push('');
        }
        if (Array.isArray(visual.comparison_summary) && visual.comparison_summary.length) {
          mdLines.push('### 跨品牌策略差异与空白');
          for (const item of visual.comparison_summary) {
            mdLines.push(`- **${item.dimension}**：${item.insight}`);
          }
          mdLines.push('');
        }
      } else {
        const b = visual.brands[0];
        const covLabel = humanizeOfficialCoverage(b.official_coverage);
        mdLines.push(`### ${b.brand}（${covLabel} · ${b.officiality_note}）`);
        mdLines.push(`- **GET**：${b.get.statement} —— ${b.get.reason} ${renderHandleInlineMd(b.get.evidence_ids, evidenceById)}`);
        mdLines.push(`- **WHO**：${b.who.statement} —— ${b.who.reason} ${renderHandleInlineMd(b.who.evidence_ids, evidenceById)}`);
        mdLines.push(`- **TO**：${b.to.statement} —— ${b.to.reason} ${renderHandleInlineMd(b.to.evidence_ids, evidenceById)}`);
        mdLines.push(`- **BY**：${b.by.statement} —— ${b.by.reason} ${renderHandleInlineMd(b.by.evidence_ids, evidenceById)}`);
        mdLines.push('');
      }

      mdLines.push('### 官方性校准说明');
      for (const note of visual.officiality_review) mdLines.push(`- ${note}`);

      let boardHtml;
      if (isMulti) {
        const schematicSvg = renderGwtbMultiSchematicSvg(visual.brands);
        let matrixHtml;
        if (visual.brands.length <= 4) {
          const headers = visual.brands.map((b) => {
            const cov = officialCoverageStyle(b.official_coverage);
            return `<th><b>${escHtml(b.brand)}</b><br>${renderStatusTag(cov.text, cov.tone)}<br><small class="cell-sub">${escHtml(b.officiality_note)}${b.confidence ? ` · 置信度 ${escHtml(b.confidence)}` : ''}</small></th>`;
          }).join('');
          const dimRows = [
            ['GET · 受众', 'get'],
            ['WHO · 张力', 'who'],
            ['TO · 改变', 'to'],
            ['BY · 机制', 'by'],
          ].map(([dimLabel, key]) => `<tr>
            <td>${dimLabel}</td>
            ${visual.brands.map((b) => `<td><b>${escHtml(b[key].statement)}</b><p class="cell-reason">${escHtml(b[key].reason)}</p>${renderHandleBadgesHtml(b[key].evidence_ids, evidenceById)}</td>`).join('')}
          </tr>`).join('\n');
          matrixHtml = `<div class="table-wrap"><table class="matrix-table"><thead><tr><th>策略维度</th>${headers}</tr></thead><tbody>${dimRows}</tbody></table></div>`;
        } else {
          const rowsHtml = visual.brands.map((b) => {
            const cov = officialCoverageStyle(b.official_coverage);
            return `<tr>
              <td><b>${escHtml(b.brand)}</b><br>${renderStatusTag(cov.text, cov.tone)}<br><small class="cell-sub">${escHtml(b.officiality_note)}${b.confidence ? ` · 置信度 ${escHtml(b.confidence)}` : ''}</small></td>
              <td><b>${escHtml(b.get.statement)}</b><p class="cell-reason">${escHtml(b.get.reason)}</p>${renderHandleBadgesHtml(b.get.evidence_ids, evidenceById)}</td>
              <td><b>${escHtml(b.who.statement)}</b><p class="cell-reason">${escHtml(b.who.reason)}</p>${renderHandleBadgesHtml(b.who.evidence_ids, evidenceById)}</td>
              <td><b>${escHtml(b.to.statement)}</b><p class="cell-reason">${escHtml(b.to.reason)}</p>${renderHandleBadgesHtml(b.to.evidence_ids, evidenceById)}</td>
              <td><b>${escHtml(b.by.statement)}</b><p class="cell-reason">${escHtml(b.by.reason)}</p>${renderHandleBadgesHtml(b.by.evidence_ids, evidenceById)}</td>
            </tr>`;
          }).join('\n');
          matrixHtml = `<div class="table-wrap"><table class="matrix-table"><thead><tr><th>品牌与官方性</th><th>GET 受众</th><th>WHO 张力</th><th>TO 改变</th><th>BY 机制</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
        }

        const compHtml = Array.isArray(visual.comparison_summary) && visual.comparison_summary.length
          ? `<div class="data-card data-card--spaced"><h3>跨品牌策略差异与空白</h3><ul>${visual.comparison_summary
            .map((c) => `<li><b>${escHtml(c.dimension)}：</b>${escHtml(c.insight)}</li>`)
            .join('')}</ul></div>`
          : '';

        boardHtml = `${renderDiagramFrame({
          title: '多品牌官方性覆盖与可比性总览',
          meta: `多品牌并排对照 · ${visual.brands.length} 个品牌`,
          metaTone: 'strong',
          svg: schematicSvg,
        })}${matrixHtml}${compHtml}`;
      } else {
        const b = visual.brands[0];
        const flowSvg = renderGwtbSingleFlowSvg(b);
        const cov = officialCoverageStyle(b.official_coverage);
        const cell = (num, key, sub, obj) => `<article class="gwtb-cell">
          <div class="gwtb-cell-head"><span class="gwtb-key">${num} · ${key}</span><span class="source-tag">${sub}</span></div>
          <h3>${escHtml(obj.statement)}</h3>
          <p>${escHtml(obj.reason)}</p>
          ${renderHandleBadgesHtml(obj.evidence_ids, evidenceById)}
        </article>`;
        boardHtml = `${renderDiagramFrame({
          title: 'GET → WHO → TO → BY 策略推演链',
          meta: cov.text,
          metaTone: cov.tone,
          svg: flowSvg,
        })}<div class="gwtb-quad">${cell('01', 'GET', '受众', b.get)}${cell('02', 'WHO', '真实张力', b.who)}${cell('03', 'TO', '可观察改变', b.to)}${cell('04', 'BY', '说服机制', b.by)}</div>`;
      }

      const html = renderSectionShell({
        id: 'method-gwtb',
        navTitle: isMulti ? 'GWTB 多品牌矩阵' : 'GWTB 策略板',
        kicker: isMulti ? `GWTB 多品牌并排对照（${visual.brands.length} 个品牌）` : 'GWTB 单品牌策略板',
        headline: visual.headline,
        body: `${boardHtml}<div class="data-card data-card--spaced">
          <h3>官方性校准说明</h3>
          <ul>${visual.officiality_review.map((n) => `<li>${escHtml(n)}</li>`).join('')}</ul>
        </div>`,
      });

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'ogilvy': {
      const mdLines = [
        `## Ogilvy 下潜路径与文化张力：${visual.headline}`,
        '',
        ...visual.levels.map((lv) => `- **${lv.level} · ${lv.title}**${lv.status ? `（${humanizeOgilvyStatus(lv.status)}）` : ''}：${lv.summary}`),
        '',
        `### 文化张力：${visual.tension.title}`,
        `- **旧规范**：${visual.tension.old_norm} —— ${visual.tension.old_norm_evidence}`,
        `- **新渴望**：${visual.tension.new_desire} —— ${visual.tension.new_desire_evidence}`,
        ...(visual.tension.unresolved_cost ? [`- **未解代价**：${visual.tension.unresolved_cost}`] : []),
      ];

      const ladderSvg = renderOgilvyLadderSvg(visual.levels);
      const tensionSvg = renderOgilvyTensionSvg(visual.tension);

      const html = renderSectionShell({
        id: 'method-ogilvy',
        navTitle: 'Ogilvy 下潜路径',
        kicker: '奥美纵深洞察阶梯 · L1 → L4',
        headline: visual.headline,
        body: `${renderDiagramFrame({
          title: 'L1 → L4 纵深下潜阶梯',
          meta: '逐层推进 · 缺证即止',
          metaTone: 'strong',
          svg: ladderSvg,
          caption: '深墨锚定块标识当前最高已证推理层级；浅灰虚线顶带标识未达证据门槛的诚实降级边界。',
        })}${renderDiagramFrame({
          title: `文化张力矩阵：${visual.tension.title}`,
          meta: '旧规范 ⟷ 新渴望',
          metaTone: 'muted',
          svg: tensionSvg,
        })}`,
      });

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'needscope': {
      const hasDesiredGap = hasNonEmptyText(visual.gap.desired_position);
      const hasDesiredMarker = visual.markers.some((m) => m.role === 'desired');
      const gapHeadingMd = hasDesiredGap
        ? `### 定位差距：${visual.gap.current_position} → ${visual.gap.desired_position}`
        : `### 实证定位现状与意图—感知差距：${visual.gap.current_position}（无外部 Brief 目标位）`;
      const mdLines = [
        `## NeedScope 情感定位空间：${visual.headline}`,
        '',
        '| 序号 | 对象 | 角色 | 情感区位 | 角度 | 半径 | 说明 |',
        '|---|---|---|---|---|---|---|',
        ...visual.markers.map((m, idx) => `| ${idx + 1} | ${escMdCell(m.label)} | ${escMdCell(humanizeNeedscopeRole(m.role))} | ${escMdCell(humanizeNeedscopeSpace(m.space))} | ${m.angle_deg}° | ${m.radius} | ${escMdCell(m.note || '')} |`),
        '',
        gapHeadingMd,
        visual.gap.explanation,
      ];

      const wheelSvg = renderNeedscopeSvg(visual.markers);
      const wheelCaption = hasDesiredMarker
        ? '基于社会化语料的定性相对定位，仅表达象限关系与不确定范围，不等同于正式抽样常模测量。'
        : '当前未提供外部 Brief 目标位，仅绘制品牌自述、消费者实际体验与竞品实证落点及不确定性虚线环，不预设迁移目标箭头。';
      const gapCardHtml = hasDesiredGap
        ? `<div class="data-card">
            <p class="eyebrow">定位迁移差距</p>
            <h3>${escHtml(visual.gap.current_position)} → ${escHtml(visual.gap.desired_position)}</h3>
            <p class="card-copy">${escHtml(visual.gap.explanation)}</p>
          </div>`
        : `<div class="data-card">
            <div class="finding-head">
              <span class="eyebrow">实证定位现状 · 意图—感知差距</span>
              ${renderStatusTag('无外部 Brief 目标位 · 仅绘实证落点', 'muted')}
            </div>
            <h3>${escHtml(visual.gap.current_position)}</h3>
            <p class="card-copy">${escHtml(visual.gap.explanation)}</p>
          </div>`;

      const html = renderSectionShell({
        id: 'method-needscope',
        navTitle: '情感定位空间',
        kicker: 'NeedScope 情感定位空间 · 二维极坐标',
        headline: visual.headline,
        body: `${renderDiagramFrame({
          title: '二维情感定位极坐标图',
          meta: '虚线环＝社媒诊断不确定性区间',
          metaTone: 'accent',
          svg: wheelSvg,
          caption: wheelCaption,
        })}${gapCardHtml}`,
      });

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'tbwa': {
      const dp = visual.disruption_path;
      const mdLines = [
        `## TBWA 品类颠覆路径：${visual.headline}`,
        '',
        `- **旧惯例（停止沿用）**：${dp.convention} —— ${dp.fatigue}`,
        `- **新愿景与颠覆切口**：${dp.vision} —— ${dp.disruption_action}`,
        `- **失守红线（改什么 / 守什么）**：${dp.fine_line}`,
        '',
        '### 被当作理所当然的品类规则',
        ...visual.conventions.map((c) => `- **${c.title}**（${c.layer} · 维持方：${c.maintained_by}）：${c.fatigue_signal} ${renderHandleInlineMd(c.evidence_ids, evidenceById)}`),
      ];

      const bridgeSvg = renderTbwaBridgeSvg(dp);

      const html = renderSectionShell({
        id: 'method-tbwa',
        navTitle: '品类颠覆路径',
        kicker: 'TBWA 品类颠覆张力矩阵',
        headline: visual.headline,
        body: `${renderDiagramFrame({
          title: '旧惯例与新愿景颠覆张力矩阵',
          meta: '旧惯例 ⟷ 新愿景',
          metaTone: 'accent',
          svg: bridgeSvg,
        })}<div class="method-grid-2">
          ${visual.conventions.map((c) => `<article class="data-card">
            <p class="eyebrow">${escHtml(c.layer)} · 维持方：${escHtml(c.maintained_by)}</p>
            <h3>${escHtml(c.title)}</h3>
            <p class="card-copy">${escHtml(c.fatigue_signal)}</p>
            ${renderHandleBadgesHtml(c.evidence_ids, evidenceById)}
          </article>`).join('')}
        </div>`,
      });

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'levi-strauss': {
      const opp = visual.opposition;
      const tr = visual.transformation;
      const sq = visual.semiotic_square ?? null;
      const rde = visual.rde_codes ?? null;

      const mdLines = [
        `## 文化符号与趋势推演（Lévi-Strauss）：${visual.headline}`,
        '',
        `- **A 极**：${opp.pole_a} —— ${opp.pole_a_evidence}`,
        `- **B 极**：${opp.pole_b} —— ${opp.pole_b_evidence}`,
        `- **中介项**：${opp.mediator}${opp.mediator_status ? `（${opp.mediator_status}）` : ''}`,
        `- **转换表达**：${tr.formula} —— ${tr.explanation}`,
      ];

      if (sq) {
        mdLines.push(
          '',
          '### Greimas / Floch 符号学四极矩阵',
          `- **S1（正项）**：${sq.s1}`,
          `- **S2（对立项，对立轴 S1 ↔ S2）**：${sq.s2}`,
          `- **~S2（非对立项，矛盾 S2 ↔ ~S2 · 蕴含 ~S2 → S1）**：${sq.not_s2}`,
          `- **~S1（非正项，矛盾 S1 ↔ ~S1 · 蕴含 ~S1 → S2）**：${sq.not_s1}`,
          ...(sq.white_space_note ? [`- **定位空白推演**：${sq.white_space_note}`] : []),
        );
      }

      if (rde) {
        mdLines.push('', '### Raymond Williams RDE 文化演进代码');
        for (const [key, cn] of [
          ['residual', '残余文化代码（Residual）'],
          ['dominant', '主导文化代码（Dominant）'],
          ['emergent', '新兴文化代码（Emergent）'],
        ]) {
          const item = rde[key];
          const handles = renderHandleInlineMd(item.evidence_ids, evidenceById);
          mdLines.push(
            `- **${cn} · ${item.label}**：${item.codes.join('、')}${item.note ? `（${item.note}）` : ''}${handles ? ` ${handles}` : ''}`,
          );
        }
      }

      mdLines.push(
        '',
        '### 可证伪趋势假设（激发性假说）',
        ...visual.trend_hypotheses.map((h) => `- **${h.title}**（激发性假说 · 置信度：${h.confidence}）：${h.shift}｜触发：${h.trigger}｜观测信号：${h.observable_signal}｜失效条件：${h.invalidation}`),
      );

      const topoSvg = renderLeviStraussSvg(visual, { evidenceById });
      const metaParts = ['二元转换'];
      if (sq) metaParts.push('符号学四极');
      if (rde) metaParts.push('RDE 演进');

      const rdeCardsHtml = rde
        ? `<div class="method-grid-3">${[
            ['residual', '01 · 残余文化代码'],
            ['dominant', '02 · 主导文化代码'],
            ['emergent', '03 · 新兴文化代码'],
          ].map(([key, eyebrow]) => {
            const item = rde[key];
            return `<article class="data-card${key === 'emergent' ? ' data-card--accent' : ''}">
              <div class="finding-head"><span class="eyebrow">${eyebrow}</span></div>
              <h3>${escHtml(item.label)}</h3>
              <ul>${item.codes.map((c) => `<li>${escHtml(c)}</li>`).join('')}</ul>
              ${item.note ? `<p class="meta-line">${escHtml(item.note)}</p>` : ''}
              ${renderHandleBadgesHtml(item.evidence_ids, evidenceById)}
            </article>`;
          }).join('')}</div>`
        : '';

      const html = renderSectionShell({
        id: 'method-levi-strauss',
        navTitle: '文化符号推演',
        kicker: '文化符号与趋势推演 · 策略激发型透镜',
        headline: visual.headline,
        body: `${renderDiagramFrame({
          title: '文化符号与趋势推演拓扑图',
          meta: metaParts.join(' · '),
          metaTone: 'strong',
          svg: topoSvg,
          caption: '结构转换、符号学四极空白与趋势分支均属于可证伪的策略激发性假说，须结合触发条件与失效边界持续监测验证。',
        })}${rdeCardsHtml}<div class="method-grid-2">
          ${visual.trend_hypotheses.map((h, idx) => `<article class="data-card">
            <div class="finding-head"><span class="eyebrow">可证伪假设 ${String(idx + 1).padStart(2, '0')} · 激发性假说</span>${renderStatusTag(`置信度：${h.confidence}`, h.confidence === '高' ? 'accent' : 'muted')}</div>
            <h3>${escHtml(h.title)}</h3>
            <p class="card-copy">${escHtml(h.shift)}</p>
            <p class="meta-line"><b>触发条件：</b>${escHtml(h.trigger)}</p>
            <p class="meta-line"><b>观测信号：</b>${escHtml(h.observable_signal)}</p>
            <div class="counter"><b>失效条件：</b>${escHtml(h.invalidation)}</div>
          </article>`).join('')}
        </div>`,
      });

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'jobs-value-chain': {
      const mdLines = [
        `## 消费任务与价值链：${visual.headline}`,
        '',
        `- **情境与触发**：${visual.context_trigger} —— ${visual.context_evidence}`,
        `- **核心任务**：${visual.core_job} —— 期望结果：${visual.job_outcome}`,
        '',
        '### A → C → V 价值链',
        ...visual.acv_chains.map((c, idx) => {
          const chainStr = hasNonEmptyText(c.value)
            ? `${c.attribute} → ${c.consequence} → ${c.value}`
            : `${c.attribute} → ${c.consequence}（个人价值待验证）`;
          const handles = renderHandleInlineMd(c.evidence_ids, evidenceById);
          return `- **链 ${idx + 1}**（${humanizeJobsChainType(c.chain_type)}）：${chainStr}${handles ? ` ${handles}` : ''}`;
        }),
      ];
      if (visual.four_forces) {
        const ff = visual.four_forces;
        const fmtForceMd = (title, obj) => {
          const st = forceStrengthStyle(obj.strength);
          const handles = renderHandleInlineMd(obj.evidence_ids, evidenceById);
          return `- **${title}**${st ? `（强度：${st.label}）` : ''}：${obj.summary}${handles ? ` ${handles}` : ''}`;
        };
        mdLines.push('', '### 切换四力对抗（Push + Pull > Anxiety + Habit）');
        mdLines.push(fmtForceMd('现状推力（Push）', ff.push));
        mdLines.push(fmtForceMd('新方案拉力（Pull）', ff.pull));
        mdLines.push(fmtForceMd('新方案焦虑（Anxiety）', ff.anxiety));
        mdLines.push(fmtForceMd('既有习惯惯性（Habit）', ff.habit));
        if (hasNonEmptyText(ff.switching_verdict)) {
          mdLines.push(`- **切换临界判别（切换临界线）**：${ff.switching_verdict}`);
        }
      }
      if (Array.isArray(visual.barriers_and_alternatives) && visual.barriers_and_alternatives.length) {
        mdLines.push('', '### 阻碍与替代方案');
        for (const b of visual.barriers_and_alternatives) {
          mdLines.push(`- **${humanizeJobsBarrierKind(b.kind)} · ${b.label}**：${b.detail}`);
        }
      }

      const acvSvg = renderJobsAcvSvg(visual, evidenceById);
      const chainNotesHtml = visual.acv_chains.map((c, idx) => {
        const badges = renderHandleBadgesHtml(c.evidence_ids, evidenceById);
        if (!badges) return '';
        const chainLabel = humanizeJobsChainType(c.chain_type);
        const hasVal = hasNonEmptyText(c.value);
        return `<div class="data-card${c.chain_type === 'explicit' ? '' : ' data-card--dashed'}">
          <div class="finding-head"><span class="eyebrow">价值链 ${String(idx + 1).padStart(2, '0')}</span><div class="finding-anchors">${renderStatusTag(chainLabel, c.chain_type === 'explicit' ? 'strong' : 'muted')}${!hasVal ? renderStatusTag('A → C 止步', 'muted') : ''}</div></div>
          <p class="card-copy"><b>${escHtml(c.attribute)}</b> → ${escHtml(c.consequence)}${hasVal ? ` → <b>${escHtml(c.value)}</b>` : ` → ${renderStatusTag('个人价值待验证', 'muted')}`}</p>
          ${badges}
        </div>`;
      }).filter(Boolean).join('');

      let fourForcesCardsHtml = '';
      if (visual.four_forces) {
        const ff = visual.four_forces;
        const renderForceRow = (label, obj) => {
          const st = forceStrengthStyle(obj.strength);
          return `<li><b>${escHtml(label)}</b>${st ? ` ${renderStatusTag(`强度：${st.label}`, st.tone)}` : ''}：${escHtml(obj.summary)}${renderHandleBadgesHtml(obj.evidence_ids, evidenceById)}</li>`;
        };
        fourForcesCardsHtml = `<div class="method-grid-2">
          <article class="data-card">
            <p class="eyebrow">推动切换（现状推力 + 新方案拉力）</p>
            <ul>${renderForceRow('现状推力（Push）', ff.push)}${renderForceRow('新方案拉力（Pull）', ff.pull)}</ul>
          </article>
          <article class="data-card data-card--accent">
            <p class="eyebrow">阻碍切换（新方案焦虑 + 既有习惯惯性）</p>
            <ul>${renderForceRow('新方案焦虑（Anxiety）', ff.anxiety)}${renderForceRow('既有习惯惯性（Habit）', ff.habit)}</ul>
          </article>
        </div>${hasNonEmptyText(ff.switching_verdict) ? `<div class="data-card data-card--spaced"><p class="eyebrow">切换临界判别</p><p class="card-copy">${escHtml(ff.switching_verdict)}</p></div>` : ''}`;
      }

      const barriersHtml = Array.isArray(visual.barriers_and_alternatives) && visual.barriers_and_alternatives.length
        ? `<div class="method-grid-2">${visual.barriers_and_alternatives.map((b) => `<article class="data-card">
            <p class="eyebrow">${escHtml(humanizeJobsBarrierKind(b.kind))}</p>
            <h3>${escHtml(b.label)}</h3>
            <p class="card-copy">${escHtml(b.detail)}</p>
          </article>`).join('')}</div>`
        : '';

      const html = renderSectionShell({
        id: 'method-jobs',
        navTitle: '任务与价值链',
        kicker: `消费任务（JTBD）与 A–C–V 价值链${visual.four_forces ? ' · 切换四力' : ''}`,
        headline: visual.headline,
        body: `${renderDiagramFrame({
          title: `情境 → 核心任务 → 期望结果、A–C–V 阶梯链${visual.four_forces ? '与切换四力对抗图' : ''}`,
          meta: '实线＝显式链 · 虚线＝聚合假设/待验证',
          metaTone: 'strong',
          svg: acvSvg,
          caption: '严格区分同受访者显式链与跨文本聚合假设；语料仅达使用后果时诚实止步于 A → C，绝不代受访者补写抽象价值观，亦不冒充逐层追问阶梯访谈或量化评分。',
        })}${chainNotesHtml ? `<div class="${visual.acv_chains.length === 3 ? 'method-grid-3' : 'method-grid-2'}">${chainNotesHtml}</div>` : ''}${fourForcesCardsHtml}${barriersHtml}`,
      });

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'brand-relationship': {
      const levelText = humanizeRelationshipDiagnostic(visual.diagnostic_level);
      const hasForms = Array.isArray(visual.relationship_types) && visual.relationship_types.length > 0;
      const mdLines = [
        `## 品牌关系诊断：${visual.headline}`,
        '',
        `- **诊断层级**：${levelText}（无综合总分）`,
        '',
        '### 关系事件线',
        ...visual.events.map((e) => `- **${e.stage}**：${e.event}${e.actor_signal ? `（${e.actor_signal}）` : ''} ${renderHandleInlineMd(e.evidence_ids, evidenceById)}`),
        '',
      ];
      if (hasForms) {
        mdLines.push('### Fournier 关系形态识别（十五种形态谱系 · 定性归类）');
        for (const rt of visual.relationship_types) {
          const traj = trajectoryStyle(rt.trajectory);
          const metaParts = [rt.cluster, traj ? `演变趋势：${traj.label}` : null].filter(Boolean);
          const handles = renderHandleInlineMd(rt.evidence_ids, evidenceById);
          mdLines.push(`- **${rt.form}**${metaParts.length ? `（${metaParts.join(' · ')}）` : ''}：${rt.signal}${handles ? ` ${handles}` : ''}`);
        }
        mdLines.push('');
      }
      mdLines.push(
        '### BRQ 六构面证据剖面（逐项呈现，绝不合成总分）',
        ...visual.dimensions.map((d) => `- **${d.name}**（${humanizeBrqStatus(d.status)}）：${d.summary}${d.counter ? `｜反证：${d.counter}` : ''} ${renderHandleInlineMd(d.evidence_ids, evidenceById)}`),
        '',
        `- **维持机制**：${visual.maintenance_and_fracture.maintenance}`,
        `- **破裂风险**：${visual.maintenance_and_fracture.fracture}`,
      );

      const timelineSvg = renderBrandRelationshipTimelineSvg(visual.events, visual.diagnostic_level);
      const formsSvg = hasForms ? renderFournierFormsStripSvg(visual.relationship_types, evidenceById) : '';
      const brqBandSvg = renderBrqEvidenceBandSvg(visual.dimensions);

      const formsSectionHtml = hasForms
        ? `${renderDiagramFrame({
            title: 'Fournier 关系形态卡带',
            meta: '十五种形态谱系 · 非总分',
            metaTone: 'strong',
            svg: formsSvg,
            caption: '依据 Fournier (1998) Table 1 十五种消费者—品牌关系形态归类，同一语料可并存多种关系形态，严禁换算为综合忠诚度得分。',
          })}<div class="table-wrap">
            <table>
              <thead><tr><th>关系形态</th><th>诊断簇</th><th>演变趋势</th><th>语料信号</th><th>证据</th></tr></thead>
              <tbody>${visual.relationship_types.map((rt) => {
                const traj = trajectoryStyle(rt.trajectory);
                const handles = renderHandleInlineMd(rt.evidence_ids, evidenceById);
                return `<tr>
                  <td><b>${escHtml(rt.form)}</b></td>
                  <td>${escHtml(rt.cluster || '—')}</td>
                  <td>${traj ? renderStatusTag(traj.label, traj.tone) : '—'}</td>
                  <td>${escHtml(rt.signal)}</td>
                  <td><code>${escHtml(handles || '—')}</code></td>
                </tr>`;
              }).join('')}</tbody>
            </table>
          </div>`
        : '';

      const html = renderSectionShell({
        id: 'method-relationship',
        navTitle: '品牌关系剖面',
        kicker: `品牌关系诊断 · ${levelText}`,
        headline: visual.headline,
        body: `${renderDiagramFrame({
          title: '关系演变事件时间轴',
          meta: levelText,
          metaTone: 'muted',
          svg: timelineSvg,
        })}${formsSectionHtml}${renderDiagramFrame({
          title: 'BRQ 六构面质性证据带（非评分）',
          meta: '逐项定性 · 无综合总分',
          metaTone: 'strong',
          svg: brqBandSvg,
        })}<div class="method-grid-3">
          ${visual.dimensions.map((d) => {
            const st = brqStatusStyle(d.status);
            return `<article class="data-card${d.status === 'insufficient' ? ' data-card--dashed' : ''}">
              <div class="finding-head">${renderStatusTag(st.label, st.tone)}</div>
              <h3>${escHtml(d.name)}</h3>
              <p class="card-copy">${escHtml(d.summary)}</p>
              ${d.counter ? `<div class="counter"><b>反证：</b>${escHtml(d.counter)}</div>` : ''}
              ${renderHandleBadgesHtml(d.evidence_ids, evidenceById)}
            </article>`;
          }).join('')}
        </div>
        <div class="method-grid-2">
          <article class="data-card"><p class="eyebrow">关系维持机制</p><p class="card-copy">${escHtml(visual.maintenance_and_fracture.maintenance)}</p></article>
          <article class="data-card data-card--accent"><p class="eyebrow">关系破裂风险</p><p class="card-copy">${escHtml(visual.maintenance_and_fracture.fracture)}</p></article>
        </div>`,
      });

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'brand-community': {
      const matText = humanizeCommunityMaturity(visual.maturity_level);
      const mdLines = [
        `## 品牌社群结构诊断：${visual.headline}`,
        '',
        `- **社群成熟度判定**：${matText} —— ${visual.maturity_boundary}`,
        `- **成员组 A（${visual.member_group_a.name}）**：${visual.member_group_a.relations}`,
        `- **品牌节点**：${visual.brand_node}`,
        `- **成员组 B（${visual.member_group_b.name}）**：${visual.member_group_b.relations}`,
        '',
        '### 社群三标志证据板',
        ...visual.markers.map((m) => `- **${m.name}**（${humanizeCommunityMarkerState(m.state)}）：${m.summary}${m.counter ? `｜反证：${m.counter}` : ''} ${renderHandleInlineMd(m.evidence_ids, evidenceById)}`),
        '',
        '### 内外边界与成员角色',
        ...visual.boundaries_and_roles.map((b) => `- ${b}`),
      ];

      const networkSvg = renderBrandCommunityNetworkSvg(visual);

      const html = renderSectionShell({
        id: 'method-community',
        navTitle: '社群结构与三标志',
        kicker: `品牌社群结构诊断 · ${matText}`,
        headline: visual.headline,
        body: `${renderDiagramFrame({
          title: '成员—品牌—成员关系网络结构',
          meta: matText,
          metaTone: visual.maturity_level === 'established_community' ? 'strong' : 'accent',
          svg: networkSvg,
        })}<div class="method-grid-3" data-diagram="brand-community-markers">
          ${visual.markers.map((m) => {
            const st = communityStateStyle(m.state);
            return `<article class="data-card${st.dashed ? ' data-card--dashed' : ''}">
              <div class="finding-head">${renderStatusTag(st.label, st.tone)}</div>
              <h3>${escHtml(m.name)}</h3>
              <p class="card-copy">${escHtml(m.summary)}</p>
              ${m.counter ? `<div class="counter"><b>反证：</b>${escHtml(m.counter)}</div>` : ''}
              ${renderHandleBadgesHtml(m.evidence_ids, evidenceById)}
            </article>`;
          }).join('')}
        </div>
        <div class="data-card data-card--spaced">
          <p class="eyebrow">边界与成员角色</p>
          <h3>内外边界与成员角色</h3>
          <ul>${visual.boundaries_and_roles.map((b) => `<li>${escHtml(b)}</li>`).join('')}</ul>
        </div>`,
      });

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    default:
      throw new Error(`Unsupported method: ${method}`);
  }
}

// ============================================================================
// AUXILIARY LENS BLOCK: Romaniuk (2023) 7W Category Entry Points (CEP) Map
// Usable with ANY of the 8+1 primary methods (MD table + borderless Swiss SVG + grid)
// ============================================================================

const CEP_7W_ORDER = [
  { key: 'Why', code: 'Why', shortCn: '动机目标', cn: '动机/目标' },
  { key: 'When', code: 'When', shortCn: '时间节点', cn: '时间/节点' },
  { key: 'Where', code: 'Where', shortCn: '地点环境', cn: '地点/环境' },
  { key: 'While', code: 'While', shortCn: '伴随活动', cn: '伴随活动' },
  { key: 'With/For Whom', code: 'With/For Whom', shortCn: '在场对象', cn: '在场或购买对象' },
  { key: 'With What', code: 'With What', shortCn: '搭配品类', cn: '搭配/互补品类' },
  { key: 'hoW feeling', code: 'hoW feeling', shortCn: '当下情绪', cn: '当下情绪状态' },
];

const DEFAULT_CEP_CAVEAT = '定性候选触发场景，仅记录文本中浮现的品类入口线索与品牌共现，不代表定量心智显著性（Mental Availability / Salience）得分。';

function normalizeCepDimension(dim) {
  if (dim === 'With Whom') return 'With/For Whom';
  return dim;
}

function renderCepMapSvg(grouped, evidenceById) {
  const width = 860;
  const padX = 4;
  const rightX = width - 4;
  const bandGap = 8;
  const cellW = Math.floor((rightX - padX - bandGap * (CEP_7W_ORDER.length - 1)) / CEP_7W_ORDER.length);
  const totalBandW = cellW * CEP_7W_ORDER.length + bandGap * (CEP_7W_ORDER.length - 1);
  const startX = Math.round((width - totalBandW) / 2);
  const bandTopY = 6;
  const bandH = 60;

  const ribbonParts = CEP_7W_ORDER.map((dim, idx) => {
    const items = grouped.get(dim.key) ?? [];
    const active = items.length > 0;
    const x = startX + idx * (cellW + bandGap);
    const cx = x + Math.round(cellW / 2);
    return `<g>
      ${svgBlock({ x, y: bandTopY, width: cellW, height: bandH, fill: active ? ACCENT_SOFT : SURFACE_SUBTLE })}
      ${svgRule({ x1: x, y1: bandTopY, x2: x + cellW, y2: bandTopY, stroke: active ? ACCENT : BAR_NEUTRAL, width: active ? 2 : 1, dashed: active ? '' : '4 3' })}
      ${svgRule({ x1: x, y1: bandTopY + bandH, x2: x + cellW, y2: bandTopY + bandH, stroke: RULE_SUBTLE, width: 1 })}
      ${svgText({ x: cx, y: bandTopY + 19, text: dim.code, size: 10.5, weight: '700', fill: active ? ACCENT : INK_MUTED, anchor: 'middle', family: FONT_MONO })}
      ${svgText({ x: cx, y: bandTopY + 37, text: dim.shortCn, size: 11.5, weight: '700', fill: active ? INK : INK_MUTED, anchor: 'middle' })}
      ${svgText({ x: cx, y: bandTopY + 53, text: active ? '已见信号' : '未见信号', size: 10.5, weight: '600', fill: active ? ACCENT : INK_MUTED, anchor: 'middle' })}
    </g>`;
  });

  const tableTopY = bandTopY + bandH + 16;
  const colSplitX = padX + 168;
  const colRightX = colSplitX + 14;
  const colRightW = rightX - colRightX - 10;

  let curY = tableTopY + 28;
  const activeDims = CEP_7W_ORDER.filter((dim) => (grouped.get(dim.key) ?? []).length > 0);
  const rowParts = activeDims.map((dim, rowIdx) => {
    const items = grouped.get(dim.key) ?? [];
    const preparedEntries = items.map((entry) => {
      const trigLines = wrapSvgLines(entry.trigger_moment, colRightW, 12.5, 2);
      const trigH = linesHeight(trigLines, 12.5, 1.4);
      const metaTokens = [];
      if (Array.isArray(entry.co_occurring_brands) && entry.co_occurring_brands.length) {
        metaTokens.push(`共现：${entry.co_occurring_brands.join('、')}`);
      }
      const handles = renderHandleInlineMd(entry.evidence_ids, evidenceById);
      if (handles) metaTokens.push(`证据：${handles}`);
      const metaLines = metaTokens.length ? wrapSvgLines(metaTokens.join(' · '), colRightW, 11.5, 2) : [];
      const metaH = metaLines.length ? linesHeight(metaLines, 11.5, 1.36) + 4 : 0;
      return { trigLines, trigH, metaLines, metaH, h: trigH + metaH };
    });

    const contentH = preparedEntries.reduce((acc, item, idx) => acc + item.h + (idx > 0 ? 10 : 0), 0);
    const rowH = Math.max(58, contentH + 22);
    const rowY = curY;

    let entryY = rowY + 11;
    const entriesSvg = preparedEntries.map((pe) => {
      const block = [
        renderSvgTextLines({ x: colRightX, topY: entryY, lines: pe.trigLines, fontSize: 12.5, lineHeight: 1.4, fill: INK, fontWeight: '600' }),
        pe.metaLines.length
          ? renderSvgTextLines({ x: colRightX, topY: entryY + pe.trigH + 4, lines: pe.metaLines, fontSize: 11.5, lineHeight: 1.36, fill: INK_MUTED })
          : '',
      ].filter(Boolean).join('\n      ');
      entryY += pe.h + 10;
      return block;
    }).join('\n      ');

    const isLast = rowIdx === activeDims.length - 1;
    const part = `<g>
      ${svgBlock({ x: padX, y: rowY, width: rightX - padX, height: rowH, fill: SURFACE })}
      ${svgRule({ x1: colSplitX, y1: rowY, x2: colSplitX, y2: rowY + rowH, stroke: GRID_HAIRLINE, width: 1 })}
      ${svgRule({ x1: padX, y1: rowY + rowH, x2: rightX, y2: rowY + rowH, stroke: isLast ? RULE_SUBTLE : GRID_HAIRLINE, width: 1 })}
      ${svgText({ x: padX + 10, y: rowY + 24, text: dim.code, size: 11.5, weight: '800', fill: ACCENT, family: FONT_MONO })}
      ${svgText({ x: padX + 10, y: rowY + 43, text: dim.cn, size: 12, weight: '700', fill: INK_SECONDARY })}
      ${entriesSvg}
    </g>`;

    curY += rowH;
    return part;
  });

  const body = [
    ...ribbonParts,
    svgRule({ x1: padX, y1: tableTopY, x2: rightX, y2: tableTopY, stroke: AXIS_STRONG, width: 1.5 }),
    svgText({ x: padX + 10, y: tableTopY + 19, text: '触发维度（7W）', size: 11.5, weight: '700', fill: INK_MUTED }),
    svgText({ x: colRightX, y: tableTopY + 19, text: '候选触发场景、共现品牌与证据锚点', size: 11.5, weight: '700', fill: INK }),
    svgRule({ x1: padX, y1: tableTopY + 28, x2: rightX, y2: tableTopY + 28, stroke: RULE_SUBTLE, width: 1 }),
    ...rowParts,
  ].join('\n    ');

  return wrapMethodSvg({
    diagramId: 'cep-7w-map',
    width,
    height: curY + 6,
    ariaLabel: 'Romaniuk 7W 品类入口触发场景图谱',
    title: 'Romaniuk 7W 品类入口触发场景图谱（定性候选线索）',
    body,
  });
}

export function renderCepMapSection(cepMap, { evidenceById }) {
  if (!cepMap || !Array.isArray(cepMap.entries) || cepMap.entries.length === 0) {
    return { md: '', html: '' };
  }

  const caveat = hasNonEmptyText(cepMap.caveat) ? cepMap.caveat : DEFAULT_CEP_CAVEAT;
  const grouped = new Map(CEP_7W_ORDER.map((d) => [d.key, []]));
  for (const entry of cepMap.entries) {
    const normKey = normalizeCepDimension(entry.w_dimension);
    if (!grouped.has(normKey)) grouped.set(normKey, []);
    grouped.get(normKey).push(entry);
  }

  const mdLines = [
    `## 辅助镜头 · 7W 品类入口图谱（CEP）：${cepMap.headline}`,
    '',
    `> **定性边界声明（Ehrenberg-Bass）**：${caveat}`,
    '',
    '| 7W 维度 | 候选触发场景 | 共现品牌 | 机会与张力注记 | 证据代号 |',
    '|---|---|---|---|---|',
  ];

  for (const dim of CEP_7W_ORDER) {
    const items = grouped.get(dim.key) ?? [];
    for (const entry of items) {
      const brandsStr = Array.isArray(entry.co_occurring_brands) && entry.co_occurring_brands.length
        ? entry.co_occurring_brands.join('、')
        : '—';
      const oppStr = hasNonEmptyText(entry.opportunity_note) ? entry.opportunity_note : '—';
      const handles = renderHandleInlineMd(entry.evidence_ids, evidenceById);
      mdLines.push(
        `| ${escMdCell(`${dim.code} · ${dim.cn}`)} | ${escMdCell(entry.trigger_moment)} | ${escMdCell(brandsStr)} | ${escMdCell(oppStr)} | ${escMdCell(handles)} |`,
      );
    }
  }

  const cepSvg = renderCepMapSvg(grouped, evidenceById);

  const cardsHtml = CEP_7W_ORDER
    .filter((dim) => (grouped.get(dim.key) ?? []).length > 0)
    .map((dim) => {
      const items = grouped.get(dim.key);
      const entriesHtml = items.map((entry) => {
        const brandsHtml = Array.isArray(entry.co_occurring_brands) && entry.co_occurring_brands.length
          ? `<div class="cep-brands"><span>共现品牌：</span>${entry.co_occurring_brands.map((b) => `<span class="source-tag">${escHtml(b)}</span>`).join('')}</div>`
          : '';
        const oppHtml = hasNonEmptyText(entry.opportunity_note)
          ? `<p class="cep-note">${escHtml(entry.opportunity_note)}</p>`
          : '';
        return `<div class="cep-entry">
          <p class="cep-trigger">${escHtml(entry.trigger_moment)}</p>
          ${oppHtml}
          ${brandsHtml}
          ${renderHandleBadgesHtml(entry.evidence_ids, evidenceById)}
        </div>`;
      }).join('\n');

      return `<article class="cep-card">
        <div class="cep-card-head">
          <span class="cep-w-code">${escHtml(dim.code)}</span>
          <span class="cep-w-label">${escHtml(dim.cn)}</span>
        </div>
        ${entriesHtml}
      </article>`;
    })
    .join('\n');

  const html = renderSectionShell({
    id: 'auxiliary-cep',
    navTitle: '7W 品类入口图谱',
    kicker: '辅助镜头 · Romaniuk 7W 品类入口图谱（CEP）',
    headline: cepMap.headline,
    body: `${renderDiagramFrame({
      title: '7W 品类入口触发场景与品牌共现图谱',
      meta: '定性候选入口 · 非心智显著性得分',
      metaTone: 'accent',
      svg: cepSvg,
      caption: caveat,
    })}<div class="cep-grid" data-diagram="cep-7w-matrix">${cardsHtml}</div>
    <p class="cep-caveat"><b>定性边界声明（Ehrenberg-Bass）：</b>${escHtml(caveat)}</p>`,
  });

  return { md: mdLines.join('\n').trimEnd(), html };
}

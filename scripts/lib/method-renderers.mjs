/**
 * Structured 8+1 publication-grade method renderers (Markdown + HTML) for planners-quali-box.
 *
 * Clean internal seam: consumes strictly validated, HTML-free structured `method_visual`
 * data from `report-spec.json` + resolved evidence/claim/metric maps, and outputs
 * paired Markdown and Editorial Monograph HTML with genuinely non-interchangeable
 * data-driven SVG structural diagrams and quiet reader handles (never raw record_ids
 * or file paths in main body).
 */
import {
  FONT_MONO,
  FONT_SANS,
  FONT_SERIF,
  INK,
  INK_SOFT,
  LINE,
  LINE_STRONG,
  MUTED,
  PANEL,
  TINT,
  escXml,
  estimateTextWidth,
  getMethodPalette,
  linesHeight,
  renderHorizontalBarChartSvg,
  renderSvgTextLines,
  wrapSvgLines,
} from './svg-layout.mjs';

export function escHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function escMdCell(value) {
  return String(value ?? '').replace(/\r?\n+/g, ' ').replaceAll('|', '\\|').trim();
}

const ROLE_DISPLAY_MAP = {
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
};

export function humanizeEvidenceRole(role) {
  const key = String(role ?? '').trim();
  return ROLE_DISPLAY_MAP[key] ?? key;
}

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

function officialCoverageBadge(coverage) {
  if (coverage === 'verified_official') return { text: '已确证官方', cls: 'status-pill--accent', fill: '#E9EFF4', stroke: '#244763', ink: '#244763', dashed: false };
  if (coverage === 'mixed') return { text: '混合来源', cls: '', fill: '#F2EFE7', stroke: '#656861', ink: '#3A3D38', dashed: false };
  if (coverage === 'inferred_only') return { text: '仅传播推断', cls: 'status-pill--warn', fill: '#FAF5EA', stroke: '#8A5E18', ink: '#8A5E18', dashed: true };
  if (coverage === 'title_only') return { text: '仅标题层降级', cls: 'status-pill--muted', fill: '#F5F2EB', stroke: '#8F3B32', ink: '#8F3B32', dashed: true };
  return { text: '官方性已标注', cls: '', fill: '#F2EFE7', stroke: '#B9B4A6', ink: '#3A3D38', dashed: false };
}

function brqStatusMeta(status) {
  if (status === 'supported') return { label: '已支撑', fill: '#743949', soft: '#F4EAEB', ink: '#FDFCF9', stroke: '#743949', dashed: false, cls: 'status-pill--accent' };
  if (status === 'mixed') return { label: '混合张力', fill: '#8A5E18', soft: '#FAF5EA', ink: '#FDFCF9', stroke: '#8A5E18', dashed: false, cls: 'status-pill--warn' };
  return { label: '证据不足', fill: '#FDFCF9', soft: '#F5F2EB', ink: '#656861', stroke: '#9A968C', dashed: true, cls: 'status-pill--muted' };
}

function communityStateMeta(state) {
  if (state === 'established') return { label: '已确立', cls: 'status-pill--accent' };
  if (state === 'signal') return { label: '早期信号', cls: 'status-pill--warn' };
  return { label: '证据不足', cls: 'status-pill--muted' };
}

function maturityLabel(level) {
  if (level === 'established_community') return '已确立品牌社群';
  if (level === 'early_signal') return '早期社群信号（诚实降级）';
  if (level === 'event_gathering') return '活动型临时聚集';
  return '共同偏好群像（非社群）';
}

// ============================================================================
// 1. OGILVY: L1 -> L4 Vertical Depth-Diving Ladder SVG + Cultural Tension Bridge
// ============================================================================

function renderOgilvyLadderSvg(levels) {
  const pal = getMethodPalette('ogilvy');
  const width = 860;
  const spineX = 48;
  const cardX = 96;
  const cardW = width - cardX - 20;
  const padTop = 20;
  const gapY = 16;

  const stratumMeta = {
    L1: { role: 'SURFACE OBSERVATION · 表层观察', bg: '#F4F1EA', stroke: LINE_STRONG, titleInk: INK, bodyInk: INK_SOFT, badgeBg: '#E6E1D6', badgeInk: INK },
    L2: { role: 'HUMAN TRUTH · 人性真相', bg: '#EFE7DC', stroke: '#C6B4A3', titleInk: INK, bodyInk: INK_SOFT, badgeBg: '#DECAC0', badgeInk: '#5D261C' },
    L3: { role: 'CULTURAL TENSION · 文化张力', bg: '#F4E7E2', stroke: '#B68478', titleInk: INK, bodyInk: INK_SOFT, badgeBg: '#8C3F30', badgeInk: '#FDFCF9' },
    L4: { role: 'BRAND BIG IDEAL · 品牌信念', bg: '#261D1B', stroke: '#261D1B', titleInk: '#FDFCF9', bodyInk: '#E7DDD7', badgeBg: '#8C3F30', badgeInk: '#FDFCF9' },
  };

  let curY = padTop;
  const nodes = [];

  for (let i = 0; i < levels.length; i += 1) {
    const lv = levels[i];
    const isInsufficient = lv.status === 'insufficient';
    const isConditional = lv.status === 'conditional';
    const baseStyle = stratumMeta[lv.level] ?? stratumMeta.L1;
    const style = isInsufficient
      ? {
          role: `${baseStyle.role}`,
          bg: '#FAF8F4',
          stroke: '#9B8E88',
          titleInk: '#656861',
          bodyInk: '#656861',
          badgeBg: '#EFECE4',
          badgeInk: '#656861',
        }
      : baseStyle;

    const titleLines = wrapSvgLines(lv.title, cardW - 190, 15.5, 2);
    const sumLines = wrapSvgLines(lv.summary, cardW - 40, 13, 3);
    const titleH = linesHeight(titleLines, 15.5, 1.35);
    const sumH = linesHeight(sumLines, 13, 1.48);
    const boxH = Math.max(82, 34 + titleH + 8 + sumH + 14);
    const midY = curY + Math.round(boxH / 2);

    const statusText = isInsufficient ? '证据不足 · 诚实降级' : isConditional ? '条件成立' : '证据已支撑';
    const statusPillW = estimateTextWidth(statusText, 11.5) + 18;
    const statusPillX = cardX + cardW - statusPillW - 16;

    nodes.push({ lv, style, isInsufficient, isConditional, y: curY, h: boxH, midY, titleLines, sumLines, titleH, statusText, statusPillW, statusPillX });
    curY += boxH + gapY;
  }

  // If only 3 levels exist (stopped before L4), append an honest visual truncation marker band
  const hasL4 = levels.some((l) => l.level === 'L4');
  let truncSvg = '';
  if (!hasL4) {
    const tY = curY;
    const tH = 54;
    truncSvg = `<g>
      <line x1="${spineX}" y1="${nodes[nodes.length - 1].midY + 18}" x2="${spineX}" y2="${tY + 18}" stroke="#9B8E88" stroke-width="1.5" stroke-dasharray="4 4"/>
      <circle cx="${spineX}" cy="${tY + 27}" r="12" fill="#FAF8F4" stroke="#9B8E88" stroke-width="1.5" stroke-dasharray="3 3"/>
      <text x="${spineX}" y="${tY + 31}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" text-anchor="middle">L4</text>
      <rect x="${cardX}" y="${tY}" width="${cardW}" height="${tH}" rx="10" fill="#FAF8F4" stroke="#9B8E88" stroke-width="1.2" stroke-dasharray="6 4"/>
      <text x="${cardX + 18}" y="${tY + 22}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}">诚实降级 · 证据止步于 ${escXml(levels[levels.length - 1]?.level || 'L3')}</text>
      <text x="${cardX + 18}" y="${tY + 41}" font-family='${FONT_SANS}' font-size="12.5" fill="${MUTED}">当前语料尚未覆盖品牌内部承诺与长期资产验证，故不越权推演 L4 Brand Big IdeaL。</text>
    </g>`;
    curY += tH + 14;
  }

  const spineConnectors = nodes.slice(0, -1).map((n, idx) => {
    const next = nodes[idx + 1];
    const y1 = n.midY + 18;
    const y2 = next.midY - 22;
    const dashed = next.isInsufficient ? ' stroke-dasharray="4 4"' : '';
    const strokeCol = next.isInsufficient ? '#9B8E88' : pal.accent;
    return `<g>
      <line x1="${spineX}" y1="${y1}" x2="${spineX}" y2="${y2}" stroke="${strokeCol}" stroke-width="1.8"${dashed}/>
      <path d="M${spineX - 5} ${y2 - 5} L${spineX} ${y2 + 2} L${spineX + 5} ${y2 - 5}" fill="none" stroke="${strokeCol}" stroke-width="1.6"/>
    </g>`;
  }).join('\n    ');

  const cardsSvg = nodes.map((n) => {
    const dashAttr = n.isInsufficient ? ' stroke-dasharray="6 4"' : '';
    const nodeFill = n.isInsufficient ? '#FAF8F4' : (n.lv.level === 'L4' ? pal.accent : n.style.badgeBg);
    const nodeStroke = n.isInsufficient ? '#9B8E88' : pal.accent;
    const nodeTextInk = n.isInsufficient ? MUTED : (n.lv.level === 'L4' ? '#FDFCF9' : n.style.badgeInk);
    const pillStroke = n.isInsufficient ? '#8F3B32' : (n.isConditional ? '#8A5E18' : (n.lv.level === 'L4' ? '#D5BA82' : pal.accent));
    const pillInk = n.isInsufficient ? '#8F3B32' : (n.isConditional ? '#8A5E18' : (n.lv.level === 'L4' ? '#F5F2EB' : pal.accent));

    return `<g>
      <circle cx="${spineX}" cy="${n.midY}" r="18" fill="${nodeFill}" stroke="${nodeStroke}" stroke-width="1.6"${dashAttr}/>
      <text x="${spineX}" y="${n.midY + 4.5}" font-family='${FONT_MONO}' font-size="12.5" font-weight="700" fill="${nodeTextInk}" text-anchor="middle">${escXml(n.lv.level)}</text>
      <line x1="${spineX + 18}" y1="${n.midY}" x2="${cardX}" y2="${n.midY}" stroke="${nodeStroke}" stroke-width="1.2"${dashAttr}/>
      <rect x="${cardX}" y="${n.y}" width="${cardW}" height="${n.h}" rx="11" fill="${n.style.bg}" stroke="${n.style.stroke}" stroke-width="1.2"${dashAttr}/>
      <text x="${cardX + 18}" y="${n.y + 21}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${n.lv.level === 'L4' && !n.isInsufficient ? '#E2B4A6' : (n.isInsufficient ? MUTED : pal.accent)}" letter-spacing="0.06em">${escXml(n.style.role)}</text>
      <rect x="${n.statusPillX}" y="${n.y + 9}" width="${n.statusPillW}" height="22" rx="11" fill="${n.lv.level === 'L4' && !n.isInsufficient ? 'rgba(255,255,255,0.08)' : PANEL}" stroke="${pillStroke}" stroke-width="1"${dashAttr}/>
      <text x="${n.statusPillX + n.statusPillW / 2}" y="${n.y + 24}" font-family='${FONT_MONO}' font-size="11.5" font-weight="600" fill="${pillInk}" text-anchor="middle">${escXml(n.statusText)}</text>
      ${renderSvgTextLines({ x: cardX + 18, topY: n.y + 34, lines: n.titleLines, fontSize: 15.5, lineHeight: 1.35, fill: n.style.titleInk, fontWeight: '700', fontFamily: FONT_SERIF })}
      ${renderSvgTextLines({ x: cardX + 18, topY: n.y + 34 + n.titleH + 7, lines: n.sumLines, fontSize: 13, lineHeight: 1.46, fill: n.style.bodyInk })}
    </g>`;
  }).join('\n    ');

  const totalH = curY + 8;
  return `<svg class="method-svg" data-diagram="ogilvy-depth-ladder" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="Ogilvy L1至L4纵深下潜阶梯图">
    <title>Ogilvy L1 至 L4 纵深下潜阶梯图</title>
    ${spineConnectors}
    ${cardsSvg}
    ${truncSvg}
  </svg>`;
}

function renderOgilvyTensionSvg(tension) {
  const pal = getMethodPalette('ogilvy');
  const width = 860;
  const sideW = 310;
  const centerW = 160;
  const leftX = 16;
  const centerX = leftX + sideW + 24;
  const rightX = centerX + centerW + 24;
  const topY = 18;

  const oldTitleLines = wrapSvgLines(tension.old_norm, sideW - 32, 15, 2);
  const oldEvLines = wrapSvgLines(tension.old_norm_evidence, sideW - 32, 12.5, 4);
  const newTitleLines = wrapSvgLines(tension.new_desire, sideW - 32, 15, 2);
  const newEvLines = wrapSvgLines(tension.new_desire_evidence, sideW - 32, 12.5, 4);
  const nexusLines = wrapSvgLines(tension.title, centerW - 20, 13, 4);

  const leftH = 38 + linesHeight(oldTitleLines, 15, 1.35) + 8 + linesHeight(oldEvLines, 12.5, 1.46) + 18;
  const rightH = 38 + linesHeight(newTitleLines, 15, 1.35) + 8 + linesHeight(newEvLines, 12.5, 1.46) + 18;
  const centerH = 38 + linesHeight(nexusLines, 13, 1.4) + 22;
  const boxH = Math.max(132, leftH, rightH, centerH);
  const midY = topY + Math.round(boxH / 2);

  let costSvg = '';
  let totalH = topY + boxH + 16;
  if (tension.unresolved_cost) {
    const costLines = wrapSvgLines(`未解代价：${tension.unresolved_cost}`, width - 64, 13, 2);
    const costH = linesHeight(costLines, 13, 1.45) + 22;
    const costY = topY + boxH + 16;
    costSvg = `<g>
      <rect x="${leftX}" y="${costY}" width="${width - 32}" height="${costH}" rx="10" fill="${pal.soft}" stroke="${pal.accent}" stroke-width="1" stroke-dasharray="5 4"/>
      ${renderSvgTextLines({ x: leftX + 16, topY: costY + 11, lines: costLines, fontSize: 13, lineHeight: 1.45, fill: pal.dark, fontWeight: '600' })}
    </g>`;
    totalH = costY + costH + 14;
  }

  return `<svg class="method-svg" data-diagram="ogilvy-tension-bridge" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="Ogilvy 文化张力桥图">
    <title>Ogilvy 文化张力桥图</title>
    <rect x="${leftX}" y="${topY}" width="${sideW}" height="${boxH}" rx="12" fill="${TINT}" stroke="${LINE_STRONG}" stroke-width="1.2"/>
    <text x="${leftX + 16}" y="${topY + 24}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" letter-spacing="0.06em">OLD NORM · 旧规范</text>
    ${renderSvgTextLines({ x: leftX + 16, topY: topY + 36, lines: oldTitleLines, fontSize: 15, lineHeight: 1.35, fill: INK, fontWeight: '700', fontFamily: FONT_SERIF })}
    ${renderSvgTextLines({ x: leftX + 16, topY: topY + 36 + linesHeight(oldTitleLines, 15, 1.35) + 8, lines: oldEvLines, fontSize: 12.5, lineHeight: 1.46, fill: INK_SOFT })}

    <line x1="${leftX + sideW}" y1="${midY}" x2="${centerX - 3}" y2="${midY}" stroke="${pal.accent}" stroke-width="1.8"/>
    <path d="M${centerX - 9} ${midY - 5} L${centerX - 1} ${midY} L${centerX - 9} ${midY + 5}" fill="none" stroke="${pal.accent}" stroke-width="1.6"/>
    <line x1="${centerX + centerW + 3}" y1="${midY}" x2="${rightX}" y2="${midY}" stroke="${pal.accent}" stroke-width="1.8"/>
    <path d="M${centerX + centerW + 9} ${midY - 5} L${centerX + centerW + 1} ${midY} L${centerX + centerW + 9} ${midY + 5}" fill="none" stroke="${pal.accent}" stroke-width="1.6"/>

    <rect x="${centerX}" y="${topY + 12}" width="${centerW}" height="${boxH - 24}" rx="12" fill="${pal.accent}"/>
    <text x="${centerX + centerW / 2}" y="${topY + 36}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="#F2D9CE" text-anchor="middle" letter-spacing="0.08em">TENSION</text>
    ${renderSvgTextLines({ x: centerX + centerW / 2, topY: topY + 48, lines: nexusLines, fontSize: 13, lineHeight: 1.42, fill: '#FDFCF9', fontWeight: '600', anchor: 'middle' })}

    <rect x="${rightX}" y="${topY}" width="${sideW}" height="${boxH}" rx="12" fill="${PANEL}" stroke="${pal.accent}" stroke-width="1.4"/>
    <text x="${rightX + 16}" y="${topY + 24}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}" letter-spacing="0.06em">NEW DESIRE · 新渴望</text>
    ${renderSvgTextLines({ x: rightX + 16, topY: topY + 36, lines: newTitleLines, fontSize: 15, lineHeight: 1.35, fill: INK, fontWeight: '700', fontFamily: FONT_SERIF })}
    ${renderSvgTextLines({ x: rightX + 16, topY: topY + 36 + linesHeight(newTitleLines, 15, 1.35) + 8, lines: newEvLines, fontSize: 12.5, lineHeight: 1.46, fill: INK_SOFT })}

    ${costSvg}
  </svg>`;
}

// ============================================================================
// 2. NEEDSCOPE: 6-Sector Polar Emotion Wheel SVG + Deterministic Collision Guard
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
  const cx = 278;
  const cy = 286;
  const outerR = 204;
  const plotMaxR = 186;

  // Muted matte NeedScope 6 archetype washes (never neon!)
  const sectors = [
    { key: 'Yellow', cn: '快乐自由', startDeg: 0, endDeg: 60, fill: '#DCC678' },
    { key: 'Red', cn: '大胆动感', startDeg: 60, endDeg: 120, fill: '#C8766A' },
    { key: 'Purple', cn: '自信掌控', startDeg: 120, endDeg: 180, fill: '#947FA8' },
    { key: 'Blue', cn: '理性胜任', startDeg: 180, endDeg: 240, fill: '#6D92B0' },
    { key: 'Brown', cn: '谨慎关怀', startDeg: 240, endDeg: 300, fill: '#A28876' },
    { key: 'Orange', cn: '亲和开放', startDeg: 300, endDeg: 360, fill: '#D29A6D' },
  ];

  const roleStyles = {
    brand_intent: { fill: '#171816', label: '品牌意图' },
    consumer_experience: { fill: '#8C3F30', label: '消费者体验' },
    competitor: { fill: '#2E4A68', label: '竞品参照' },
    desired: { fill: '#2D5A47', label: '目标迁移区' },
  };

  const polarToXY = (deg, r) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: Math.round((cx + Math.cos(rad) * r) * 10) / 10,
      y: Math.round((cy + Math.sin(rad) * r) * 10) / 10,
    };
  };

  // Compute deterministic polar positions first so sector labels avoid all pins & axes
  const plotted = markers.map((m, idx) => {
    const pt = polarToXY(m.angle_deg, Math.min(0.94, Math.max(0.06, m.radius)) * plotMaxR);
    const haloR = Math.max(18, Math.round((m.uncertainty_radius ?? 0.12) * plotMaxR));
    const role = roleStyles[m.role] ?? roleStyles.competitor;
    return { m, idx, num: idx + 1, x: pt.x, y: pt.y, haloR, role };
  });

  // For each 60-deg sector, pick a label slot away from horizontal/vertical axes AND farthest from markers
  const sectorPaths = sectors.map((s) => {
    const p1 = polarToXY(s.startDeg, outerR);
    const p2 = polarToXY(s.endDeg, outerR);
    const candidateAngles = [s.startDeg + 15, (s.startDeg + s.endDeg) / 2, s.endDeg - 15]
      .filter((deg) => Math.abs((deg % 90) - 0) > 8 && Math.abs((deg % 90) - 90) > 8);
    const candidateRadii = [outerR * 0.85, outerR * 0.50];
    let bestPt = polarToXY(candidateAngles[0] ?? (s.startDeg + 18), outerR * 0.85);
    let bestScore = -1;
    for (const deg of candidateAngles) {
      for (const rad of candidateRadii) {
        const pt = polarToXY(deg, rad);
        const minMarkerDist = plotted.length
          ? Math.min(...plotted.map((p) => Math.hypot(pt.x - p.x, pt.y - p.y)))
          : 999;
        const axisClearance = Math.min(Math.abs(pt.x - cx), Math.abs(pt.y - cy));
        const ringBonus = rad > outerR * 0.7 ? 14 : 0;
        const score = Math.min(minMarkerDist, 90) + Math.min(axisClearance, 44) * 0.6 + ringBonus;
        if (score > bestScore) {
          bestScore = score;
          bestPt = pt;
        }
      }
    }
    return `<g>
      <path d="M${cx} ${cy} L${p1.x} ${p1.y} A${outerR} ${outerR} 0 0 1 ${p2.x} ${p2.y} Z" fill="${s.fill}" fill-opacity="0.22" stroke="${PANEL}" stroke-width="1.2"/>
      <text x="${bestPt.x}" y="${bestPt.y - 4}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${INK_SOFT}" fill-opacity="0.76" text-anchor="middle">${s.key}</text>
      <text x="${bestPt.x}" y="${bestPt.y + 11}" font-family='${FONT_SANS}' font-size="11.5" fill="${MUTED}" fill-opacity="0.90" text-anchor="middle">${s.cn}</text>
    </g>`;
  }).join('\n    ');

  // Check pairwise crowding & deterministic inline label placement when <= 5 markers
  let crowded = plotted.length > 5;
  if (!crowded) {
    for (let i = 0; i < plotted.length; i += 1) {
      for (let j = i + 1; j < plotted.length; j += 1) {
        const d = Math.hypot(plotted[i].x - plotted[j].x, plotted[i].y - plotted[j].y);
        if (d < 52) crowded = true;
      }
    }
  }

  const placedLabels = [];
  if (!crowded) {
    const pinBoxes = plotted.map((p) => ({ x: p.x - 14, y: p.y - 14, w: 28, h: 28 }));
    const wheelBounds = { minX: 40, maxX: 520, minY: 42, maxY: 532 };
    const candidateOffsets = [
      { dx: 16, dy: -22 },
      { dx: 16, dy: 4 },
      { dx: -16, dy: -22, left: true },
      { dx: -16, dy: 4, left: true },
      { dx: 0, dy: -32, center: true },
      { dx: 0, dy: 18, center: true },
      { dx: 24, dy: -10 },
      { dx: -24, dy: -10, left: true },
    ];

    for (const p of plotted) {
      const shortText = `${p.num}. ${p.m.label.length > 10 ? `${p.m.label.slice(0, 9)}…` : p.m.label}`;
      const lw = estimateTextWidth(shortText, 12) + 14;
      const lh = 22;
      let chosen = null;

      for (const off of candidateOffsets) {
        const bx = off.left ? p.x + off.dx - lw : off.center ? p.x - lw / 2 : p.x + off.dx;
        const by = p.y + off.dy;
        const box = { x: bx, y: by, w: lw, h: lh };
        const inBounds = box.x >= wheelBounds.minX && box.x + box.w <= wheelBounds.maxX && box.y >= wheelBounds.minY && box.y + box.h <= wheelBounds.maxY;
        const hitsPin = pinBoxes.some((pb) => boxesOverlap(box, pb, 2));
        const hitsLabel = placedLabels.some((pl) => boxesOverlap(box, pl.box, 4));
        if (inBounds && !hitsPin && !hitsLabel) {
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

  // Optional dashed migration arrow from brand_intent / consumer_experience to desired
  const desiredPt = plotted.find((p) => p.m.role === 'desired');
  const originPt = plotted.find((p) => p.m.role === 'consumer_experience') ?? plotted.find((p) => p.m.role === 'brand_intent');
  let migrationArrowSvg = '';
  if (desiredPt && originPt && Math.hypot(desiredPt.x - originPt.x, desiredPt.y - originPt.y) > 36) {
    const dx = desiredPt.x - originPt.x;
    const dy = desiredPt.y - originPt.y;
    const dist = Math.hypot(dx, dy);
    const ux = dx / dist;
    const uy = dy / dist;
    const x1 = Math.round((originPt.x + ux * 15) * 10) / 10;
    const y1 = Math.round((originPt.y + uy * 15) * 10) / 10;
    const x2 = Math.round((desiredPt.x - ux * 16) * 10) / 10;
    const y2 = Math.round((desiredPt.y - uy * 16) * 10) / 10;
    migrationArrowSvg = `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#2D5A47" stroke-width="1.6" stroke-dasharray="5 4" marker-end="url(#ns-arrow)"/>`;
  }

  const markersSvg = plotted.map((p) => {
    const shape = p.m.role === 'competitor'
      ? `<rect x="${p.x - 10}" y="${p.y - 10}" width="20" height="20" rx="4" fill="${p.role.fill}" stroke="${PANEL}" stroke-width="2"/>`
      : p.m.role === 'desired'
        ? `<circle cx="${p.x}" cy="${p.y}" r="11" fill="${PANEL}" stroke="${p.role.fill}" stroke-width="2.4"/>`
        : `<circle cx="${p.x}" cy="${p.y}" r="11" fill="${p.role.fill}" stroke="${PANEL}" stroke-width="2"/>`;
    const numInk = p.m.role === 'desired' ? p.role.fill : '#FDFCF9';
    return `<g>
      <circle cx="${p.x}" cy="${p.y}" r="${p.haloR}" fill="${p.role.fill}" fill-opacity="0.11" stroke="${p.role.fill}" stroke-opacity="0.55" stroke-dasharray="4 3" stroke-width="1.2"/>
      ${shape}
      <text x="${p.x}" y="${p.y + 4}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${numInk}" text-anchor="middle">${p.num}</text>
    </g>`;
  }).join('\n    ');

  const inlineLabelsSvg = labelMode === 'inline-callout'
    ? placedLabels.map(({ p, shortText, box }) => `<g>
        <rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="5" fill="${PANEL}" fill-opacity="0.94" stroke="${p.role.fill}" stroke-width="1"/>
        <text x="${box.x + 7}" y="${box.y + 15}" font-family='${FONT_SANS}' font-size="12" font-weight="600" fill="${INK}">${escXml(shortText)}</text>
      </g>`).join('\n    ')
    : '';

  // Right-side aligned structured legend panel (always rendered; authoritative when >5 or close points)
  const legX = 552;
  const legW = width - legX - 18;
  let legY = 24;
  const legendItemsSvg = [];

  // Role legend header row
  const roleKeys = [
    ['brand_intent', '● 品牌意图'],
    ['consumer_experience', '● 消费体验'],
    ['competitor', '■ 竞品参照'],
    ['desired', '◎ 目标迁移'],
  ];
  legendItemsSvg.push(`<text x="${legX}" y="${legY + 12}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" letter-spacing="0.06em">MARKER DIRECTORY · ${labelMode === 'numbered-legend' ? '编号图例模式（防重叠）' : '坐标与角色索引'}</text>`);
  legY += 24;

  // Compact 2x2 role legend strip
  roleKeys.forEach(([rk, label], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const rx = legX + col * 162;
    const ry = legY + row * 20;
    legendItemsSvg.push(`<text x="${rx}" y="${ry + 12}" font-family='${FONT_SANS}' font-size="11.5" font-weight="600" fill="${roleStyles[rk].fill}">${label}</text>`);
  });
  legY += 46;
  legendItemsSvg.push(`<line x1="${legX}" y1="${legY}" x2="${legX + legW}" y2="${legY}" stroke="${LINE}" stroke-width="1"/>`);
  legY += 12;

  for (const p of plotted) {
    const titleStr = `${p.m.label}`;
    const metaStr = `${p.role.label} · ${p.m.space} · ${p.m.angle_deg}° / r=${p.m.radius}`;
    const noteLines = p.m.note ? wrapSvgLines(p.m.note, legW - 44, 12, 2) : [];
    const itemH = 38 + (noteLines.length ? linesHeight(noteLines, 12, 1.38) + 4 : 0);
    const badgeShape = p.m.role === 'competitor'
      ? `<rect x="${legX + 2}" y="${legY + 3}" width="20" height="20" rx="4" fill="${p.role.fill}"/>`
      : `<circle cx="${legX + 12}" cy="${legY + 13}" r="10.5" fill="${p.m.role === 'desired' ? PANEL : p.role.fill}" stroke="${p.role.fill}" stroke-width="${p.m.role === 'desired' ? '2' : '1'}"/>`;

    legendItemsSvg.push(`<g>
      ${badgeShape}
      <text x="${legX + 12}" y="${legY + 17}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${p.m.role === 'desired' ? p.role.fill : '#FDFCF9'}" text-anchor="middle">${p.num}</text>
      <text x="${legX + 32}" y="${legY + 15}" font-family='${FONT_SANS}' font-size="13" font-weight="700" fill="${INK}">${escXml(titleStr)}</text>
      <text x="${legX + 32}" y="${legY + 31}" font-family='${FONT_MONO}' font-size="11.5" fill="${MUTED}">${escXml(metaStr)}</text>
      ${noteLines.length ? renderSvgTextLines({ x: legX + 32, topY: legY + 36, lines: noteLines, fontSize: 12, lineHeight: 1.38, fill: INK_SOFT }) : ''}
      <line x1="${legX}" y1="${legY + itemH + 6}" x2="${legX + legW}" y2="${legY + itemH + 6}" stroke="#ECE8DD" stroke-width="1"/>
    </g>`);
    legY += itemH + 14;
  }

  const totalH = Math.max(576, legY + 18);

  return `<svg class="method-svg" data-diagram="needscope-wheel" data-label-mode="${labelMode}" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="NeedScope 六区二维情感定位轮盘图">
    <title>NeedScope 六区二维情感定位轮盘图</title>
    <defs>
      <marker id="ns-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="#2D5A47"/>
      </marker>
    </defs>
    ${sectorPaths}
    <circle cx="${cx}" cy="${cy}" r="${Math.round(outerR * 0.34)}" fill="none" stroke="${LINE_STRONG}" stroke-width="0.9" stroke-dasharray="3 3"/>
    <circle cx="${cx}" cy="${cy}" r="${Math.round(outerR * 0.67)}" fill="none" stroke="${LINE_STRONG}" stroke-width="0.9" stroke-dasharray="3 3"/>
    <circle cx="${cx}" cy="${cy}" r="${outerR}" fill="none" stroke="${INK_SOFT}" stroke-width="1.3"/>
    <line x1="${cx - outerR - 14}" y1="${cy}" x2="${cx + outerR + 14}" y2="${cy}" stroke="${INK_SOFT}" stroke-width="1.1"/>
    <line x1="${cx}" y1="${cy - outerR - 14}" x2="${cx}" y2="${cy + outerR + 14}" stroke="${INK_SOFT}" stroke-width="1.1"/>

    <text x="${cx}" y="${cy - outerR - 30}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${INK}" text-anchor="middle" letter-spacing="0.06em">EXTROVERTED · 外放</text>
    <text x="${cx}" y="${cy + outerR + 38}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${INK}" text-anchor="middle" letter-spacing="0.06em">INTROVERTED · 内敛</text>
    <text x="18" y="${cy}" transform="rotate(-90 18 ${cy})" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${INK}" text-anchor="middle" letter-spacing="0.06em">AFFILIATIVE · 亲和</text>
    <text x="${cx + outerR + 40}" y="${cy}" transform="rotate(90 ${cx + outerR + 40} ${cy})" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${INK}" text-anchor="middle" letter-spacing="0.06em">INDIVIDUALISTIC · 个体</text>

    ${migrationArrowSvg}
    ${markersSvg}
    ${inlineLabelsSvg}

    <line x1="${legX - 18}" y1="20" x2="${legX - 18}" y2="${totalH - 20}" stroke="${LINE}" stroke-width="1"/>
    ${legendItemsSvg.join('\n    ')}
  </svg>`;
}

// ============================================================================
// 3. GWTB: Single-Brand Causal Board SVG OR Multi-Brand Officiality Schematic SVG
// ============================================================================

function renderGwtbSingleFlowSvg(brand) {
  const pal = getMethodPalette('gwtb');
  const width = 860;
  const cov = officialCoverageBadge(brand.official_coverage);
  const steps = [
    { key: 'GET', sub: '目标受众', text: brand.get.statement },
    { key: 'WHO', sub: '真实张力', text: brand.who.statement },
    { key: 'TO', sub: '可观察改变', text: brand.to.statement },
    { key: 'BY', sub: '说服机制', text: brand.by.statement },
  ];

  const colW = 190;
  const gap = 22;
  const startX = 16;
  const topY = 48;
  const prepared = steps.map((st) => {
    const lines = wrapSvgLines(st.text, colW - 24, 13, 3);
    return { ...st, lines, h: 48 + linesHeight(lines, 13, 1.44) + 14 };
  });
  const boxH = Math.max(108, ...prepared.map((p) => p.h));
  const totalH = topY + boxH + 18;
  const covW = estimateTextWidth(cov.text, 11.5) + 20;

  const boxesSvg = prepared.map((st, idx) => {
    const x = startX + idx * (colW + gap);
    const isFinal = idx === 3;
    const arrow = idx < 3
      ? `<g>
          <line x1="${x + colW + 2}" y1="${topY + boxH / 2}" x2="${x + colW + gap - 4}" y2="${topY + boxH / 2}" stroke="${pal.accent}" stroke-width="1.6"/>
          <path d="M${x + colW + gap - 9} ${topY + boxH / 2 - 4.5} L${x + colW + gap - 2} ${topY + boxH / 2} L${x + colW + gap - 9} ${topY + boxH / 2 + 4.5}" fill="none" stroke="${pal.accent}" stroke-width="1.5"/>
        </g>`
      : '';
    return `<g>
      <rect x="${x}" y="${topY}" width="${colW}" height="${boxH}" rx="11" fill="${isFinal ? pal.accent : PANEL}" stroke="${isFinal ? pal.accent : LINE_STRONG}" stroke-width="1.2"/>
      <text x="${x + 14}" y="${topY + 23}" font-family='${FONT_MONO}' font-size="12" font-weight="700" fill="${isFinal ? '#C8D8E6' : pal.accent}" letter-spacing="0.08em">${st.key}</text>
      <text x="${x + 54}" y="${topY + 23}" font-family='${FONT_SANS}' font-size="11.5" fill="${isFinal ? '#E5EEF5' : MUTED}">${st.sub}</text>
      <line x1="${x + 14}" y1="${topY + 32}" x2="${x + colW - 14}" y2="${topY + 32}" stroke="${isFinal ? 'rgba(255,255,255,0.2)' : LINE}" stroke-width="1"/>
      ${renderSvgTextLines({ x: x + 14, topY: topY + 42, lines: st.lines, fontSize: 13, lineHeight: 1.44, fill: isFinal ? '#FDFCF9' : INK, fontWeight: '600' })}
      ${arrow}
    </g>`;
  }).join('\n    ');

  return `<svg class="method-svg" data-diagram="gwtb-single-board" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="GWTB 单品牌策略因果链图">
    <title>GWTB 单品牌策略因果链图</title>
    <text x="16" y="24" font-family='${FONT_SERIF}' font-size="16" font-weight="700" fill="${INK}">${escXml(brand.brand)}</text>
    <text x="${16 + estimateTextWidth(brand.brand, 16) + 14}" y="24" font-family='${FONT_SANS}' font-size="12" fill="${MUTED}">${escXml(brand.officiality_note)}</text>
    <rect x="${width - covW - 16}" y="8" width="${covW}" height="24" rx="12" fill="${cov.fill}" stroke="${cov.stroke}" stroke-width="1"${cov.dashed ? ' stroke-dasharray="4 3"' : ''}/>
    <text x="${width - covW / 2 - 16}" y="24" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${cov.ink}" text-anchor="middle">${escXml(cov.text)}</text>
    ${boxesSvg}
  </svg>`;
}

function renderGwtbMultiSchematicSvg(brands) {
  const width = 860;
  const count = brands.length;
  const cols = Math.min(count, 4);
  const gap = 14;
  const padX = 16;
  const cardW = Math.floor((width - padX * 2 - gap * (cols - 1)) / cols);
  const rows = Math.ceil(count / cols);
  const rowH = 92;
  const totalH = 38 + rows * rowH + (rows - 1) * 12 + 12;

  const cards = brands.map((b, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = padX + col * (cardW + gap);
    const y = 34 + row * (rowH + 12);
    const cov = officialCoverageBadge(b.official_coverage);
    const noteLines = wrapSvgLines(b.officiality_note, cardW - 24, 11.5, 2);
    const confStr = b.confidence ? `置信度：${b.confidence}` : '';

    return `<g>
      <rect x="${x}" y="${y}" width="${cardW}" height="${rowH}" rx="10" fill="${cov.fill}" stroke="${cov.stroke}" stroke-width="1.2"${cov.dashed ? ' stroke-dasharray="5 4"' : ''}/>
      <text x="${x + 12}" y="${y + 22}" font-family='${FONT_SERIF}' font-size="14.5" font-weight="700" fill="${INK}">${escXml(b.brand)}</text>
      <text x="${x + 12}" y="${y + 40}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${cov.ink}">${escXml(cov.text)}${confStr ? ` · ${escXml(confStr)}` : ''}</text>
      ${renderSvgTextLines({ x: x + 12, topY: y + 48, lines: noteLines, fontSize: 11.5, lineHeight: 1.38, fill: INK_SOFT })}
    </g>`;
  }).join('\n    ');

  return `<svg class="method-svg" data-diagram="gwtb-multi-matrix" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="GWTB 多品牌官方性与证据覆盖总览图">
    <title>GWTB 多品牌官方性与证据覆盖总览图</title>
    <text x="${padX}" y="20" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" letter-spacing="0.06em">OFFICIALITY &amp; EVIDENCE COVERAGE ACROSS ${count} BRANDS（实线=确证/混合 · 虚线=推断或标题层降级）</text>
    ${cards}
  </svg>`;
}

// ============================================================================
// 4. TBWA: Calm Editorial Convention -> Disruption Tension Bridge SVG
//    (ZERO #f2cc22 bright yellow, ZERO Impact font!)
// ============================================================================

function renderTbwaBridgeSvg(dp) {
  const pal = getMethodPalette('tbwa');
  const width = 860;
  const padX = 16;
  const colW = 342;
  const midW = 144;
  const leftX = padX;
  const midX = leftX + colW;
  const rightX = midX + midW;
  const topY = 18;

  const convTitle = wrapSvgLines(dp.convention, colW - 34, 15.5, 3);
  const fatLines = wrapSvgLines(dp.fatigue, colW - 34, 13, 4);
  const visTitle = wrapSvgLines(dp.vision, colW - 34, 15.5, 3);
  const actLines = wrapSvgLines(dp.disruption_action, colW - 34, 13, 4);

  const leftH = 44 + linesHeight(convTitle, 15.5, 1.36) + 12 + linesHeight(fatLines, 13, 1.48) + 20;
  const rightH = 44 + linesHeight(visTitle, 15.5, 1.36) + 12 + linesHeight(actLines, 13, 1.48) + 20;
  const mainH = Math.max(170, leftH, rightH);
  const midY = topY + Math.round(mainH / 2);

  const fineLines = wrapSvgLines(`改什么 / 守什么（FINE LINE）：${dp.fine_line}`, width - 64, 13, 3);
  const fineY = topY + mainH + 16;
  const fineH = linesHeight(fineLines, 13, 1.46) + 22;
  const totalH = fineY + fineH + 14;

  return `<svg class="method-svg" data-diagram="tbwa-disruption-bridge" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="TBWA 惯例拆除与颠覆张力桥图">
    <title>TBWA 惯例拆除与颠覆张力桥图</title>
    <rect x="${leftX}" y="${topY}" width="${colW}" height="${mainH}" rx="12" fill="${TINT}" stroke="${LINE_STRONG}" stroke-width="1.2"/>
    <text x="${leftX + 18}" y="${topY + 26}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" letter-spacing="0.08em">STOP · CATEGORY CONVENTION</text>
    ${renderSvgTextLines({ x: leftX + 18, topY: topY + 38, lines: convTitle, fontSize: 15.5, lineHeight: 1.36, fill: INK, fontWeight: '700', fontFamily: FONT_SERIF })}
    <line x1="${leftX + 18}" y1="${topY + 38 + linesHeight(convTitle, 15.5, 1.36) + 6}" x2="${leftX + colW - 18}" y2="${topY + 38 + linesHeight(convTitle, 15.5, 1.36) + 6}" stroke="${LINE}" stroke-width="1"/>
    ${renderSvgTextLines({ x: leftX + 18, topY: topY + 38 + linesHeight(convTitle, 15.5, 1.36) + 13, lines: fatLines, fontSize: 13, lineHeight: 1.48, fill: INK_SOFT })}

    <line x1="${midX + midW / 2}" y1="${topY + 12}" x2="${midX + midW / 2}" y2="${topY + mainH - 12}" stroke="${pal.accent}" stroke-width="1.4" stroke-dasharray="5 4"/>
    <line x1="${midX + 12}" y1="${midY}" x2="${rightX - 16}" y2="${midY}" stroke="${pal.accent}" stroke-width="2"/>
    <path d="M${rightX - 24} ${midY - 6} L${rightX - 13} ${midY} L${rightX - 24} ${midY + 6}" fill="none" stroke="${pal.accent}" stroke-width="2"/>
    <rect x="${midX + 20}" y="${midY - 40}" width="${midW - 40}" height="24" rx="12" fill="${pal.soft}" stroke="${pal.accent}" stroke-width="1"/>
    <text x="${midX + midW / 2}" y="${midY - 24}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}" text-anchor="middle">FRICTION</text>
    <rect x="${midX + 20}" y="${midY + 16}" width="${midW - 40}" height="24" rx="12" fill="${PANEL}" stroke="${pal.accent}" stroke-width="1"/>
    <text x="${midX + midW / 2}" y="${midY + 32}" font-family='${FONT_SANS}' font-size="11.5" font-weight="700" fill="${pal.accent}" text-anchor="middle">打破惯例</text>

    <rect x="${rightX}" y="${topY}" width="${colW}" height="${mainH}" rx="12" fill="${pal.dark}" stroke="${pal.dark}" stroke-width="1.2"/>
    <text x="${rightX + 18}" y="${topY + 26}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="#D5BA82" letter-spacing="0.08em">START · VISION &amp; DISRUPTION</text>
    ${renderSvgTextLines({ x: rightX + 18, topY: topY + 38, lines: visTitle, fontSize: 15.5, lineHeight: 1.36, fill: '#FDFCF9', fontWeight: '700', fontFamily: FONT_SERIF })}
    <line x1="${rightX + 18}" y1="${topY + 38 + linesHeight(visTitle, 15.5, 1.36) + 6}" x2="${rightX + colW - 18}" y2="${topY + 38 + linesHeight(visTitle, 15.5, 1.36) + 6}" stroke="rgba(255,255,255,0.18)" stroke-width="1"/>
    ${renderSvgTextLines({ x: rightX + 18, topY: topY + 38 + linesHeight(visTitle, 15.5, 1.36) + 13, lines: actLines, fontSize: 13, lineHeight: 1.48, fill: '#E8E4DA' })}

    <rect x="${leftX}" y="${fineY}" width="${width - padX * 2}" height="${fineH}" rx="10" fill="${pal.soft}" stroke="${pal.accent}" stroke-width="1.2" stroke-dasharray="6 4"/>
    ${renderSvgTextLines({ x: leftX + 16, topY: fineY + 11, lines: fineLines, fontSize: 13, lineHeight: 1.46, fill: INK, fontWeight: '600' })}
  </svg>`;
}

// ============================================================================
// 5. LEVI-STRAUSS: Binary Opposition Axis + Mediating Transformation Topology
// ============================================================================

function renderLeviStraussSvg(opp, tr, hypotheses) {
  const pal = getMethodPalette('levi-strauss');
  const width = 860;
  const padX = 16;
  const poleW = 310;
  const leftX = padX;
  const rightX = width - padX - poleW;
  const topY = 18;

  const poleATitle = wrapSvgLines(opp.pole_a, poleW - 32, 15, 2);
  const poleAEv = wrapSvgLines(opp.pole_a_evidence, poleW - 32, 12.5, 3);
  const poleBTitle = wrapSvgLines(opp.pole_b, poleW - 32, 15, 2);
  const poleBEv = wrapSvgLines(opp.pole_b_evidence, poleW - 32, 12.5, 3);
  const poleH = Math.max(
    112,
    40 + linesHeight(poleATitle, 15, 1.35) + 8 + linesHeight(poleAEv, 12.5, 1.45) + 16,
    40 + linesHeight(poleBTitle, 15, 1.35) + 8 + linesHeight(poleBEv, 12.5, 1.45) + 16,
  );
  const axisY = topY + Math.round(poleH / 2);
  const cx = width / 2;

  // Central Mediator & Transformation plaque
  const medY = topY + poleH + 34;
  const medW = 580;
  const medX = Math.round((width - medW) / 2);
  const medTitle = `${opp.mediator}${opp.mediator_status ? ` · ${opp.mediator_status}` : ''}`;
  const formulaLines = wrapSvgLines(tr.formula, medW - 36, 13, 2);
  const expLines = wrapSvgLines(tr.explanation, medW - 36, 12.5, 3);
  const medH = 44 + linesHeight(formulaLines, 13, 1.38) + 8 + linesHeight(expLines, 12.5, 1.45) + 16;

  // Branching trend hypotheses (up to 3 per row)
  const branchTopY = medY + medH + 36;
  const shown = hypotheses.slice(0, 3);
  const bCols = shown.length;
  const bGap = 16;
  const bW = Math.floor((width - padX * 2 - bGap * (bCols - 1)) / bCols);

  const preparedBranches = shown.map((h) => {
    const tLines = wrapSvgLines(h.title, bW - 28, 13.5, 2);
    const sLines = wrapSvgLines(h.shift, bW - 28, 12, 3);
    const hBox = 38 + linesHeight(tLines, 13.5, 1.36) + 6 + linesHeight(sLines, 12, 1.42) + 14;
    return { h, tLines, sLines, hBox };
  });
  const branchH = Math.max(106, ...preparedBranches.map((b) => b.hBox));
  const trunkY = medY + medH + 18;

  const branchSvgs = preparedBranches.map((b, idx) => {
    const bx = padX + idx * (bW + bGap);
    const bcx = bx + Math.round(bW / 2);
    return `<g>
      <path d="M${cx} ${medY + medH} L${cx} ${trunkY} L${bcx} ${trunkY} L${bcx} ${branchTopY}" fill="none" stroke="${pal.accent}" stroke-width="1.4"/>
      <circle cx="${bcx}" cy="${branchTopY}" r="3.5" fill="${pal.accent}"/>
      <rect x="${bx}" y="${branchTopY}" width="${bW}" height="${branchH}" rx="10" fill="${PANEL}" stroke="${LINE_STRONG}" stroke-width="1.2"/>
      <text x="${bx + 14}" y="${branchTopY + 21}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}">HYPOTHESIS · 置信度 ${escXml(b.h.confidence)}</text>
      ${renderSvgTextLines({ x: bx + 14, topY: branchTopY + 32, lines: b.tLines, fontSize: 13.5, lineHeight: 1.36, fill: INK, fontWeight: '700', fontFamily: FONT_SERIF })}
      ${renderSvgTextLines({ x: bx + 14, topY: branchTopY + 32 + linesHeight(b.tLines, 13.5, 1.36) + 6, lines: b.sLines, fontSize: 12, lineHeight: 1.42, fill: INK_SOFT })}
    </g>`;
  }).join('\n    ');

  const totalH = branchTopY + branchH + 18;

  return `<svg class="method-svg" data-diagram="levi-strauss-topology" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="Lévi-Strauss 二元对立与中介转换拓扑图">
    <title>Lévi-Strauss 二元对立与中介转换拓扑图</title>
    <rect x="${leftX}" y="${topY}" width="${poleW}" height="${poleH}" rx="12" fill="${pal.soft}" stroke="${pal.accent}" stroke-width="1.3"/>
    <text x="${leftX + 16}" y="${topY + 24}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}" letter-spacing="0.06em">POLE A · 结构一极</text>
    ${renderSvgTextLines({ x: leftX + 16, topY: topY + 36, lines: poleATitle, fontSize: 15, lineHeight: 1.35, fill: INK, fontWeight: '700', fontFamily: FONT_SERIF })}
    ${renderSvgTextLines({ x: leftX + 16, topY: topY + 36 + linesHeight(poleATitle, 15, 1.35) + 8, lines: poleAEv, fontSize: 12.5, lineHeight: 1.45, fill: INK_SOFT })}

    <rect x="${rightX}" y="${topY}" width="${poleW}" height="${poleH}" rx="12" fill="${TINT}" stroke="${LINE_STRONG}" stroke-width="1.3"/>
    <text x="${rightX + 16}" y="${topY + 24}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" letter-spacing="0.06em">POLE B · 对立一极</text>
    ${renderSvgTextLines({ x: rightX + 16, topY: topY + 36, lines: poleBTitle, fontSize: 15, lineHeight: 1.35, fill: INK, fontWeight: '700', fontFamily: FONT_SERIF })}
    ${renderSvgTextLines({ x: rightX + 16, topY: topY + 36 + linesHeight(poleBTitle, 15, 1.35) + 8, lines: poleBEv, fontSize: 12.5, lineHeight: 1.45, fill: INK_SOFT })}

    <line x1="${leftX + poleW + 6}" y1="${axisY}" x2="${rightX - 6}" y2="${axisY}" stroke="${pal.accent}" stroke-width="1.8"/>
    <path d="M${leftX + poleW + 13} ${axisY - 5} L${leftX + poleW + 5} ${axisY} L${leftX + poleW + 13} ${axisY + 5}" fill="none" stroke="${pal.accent}" stroke-width="1.6"/>
    <path d="M${rightX - 13} ${axisY - 5} L${rightX - 5} ${axisY} L${rightX - 13} ${axisY + 5}" fill="none" stroke="${pal.accent}" stroke-width="1.6"/>
    <polygon points="${cx},${axisY - 12} ${cx + 12},${axisY} ${cx},${axisY + 12} ${cx - 12},${axisY}" fill="${pal.accent}"/>
    <text x="${cx}" y="${axisY - 20}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}" text-anchor="middle">OPPOSITION AXIS</text>
    <line x1="${cx}" y1="${axisY + 12}" x2="${cx}" y2="${medY}" stroke="${pal.accent}" stroke-width="1.6"/>

    <rect x="${medX}" y="${medY}" width="${medW}" height="${medH}" rx="12" fill="${pal.dark}"/>
    <text x="${medX + 18}" y="${medY + 23}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="#B5D4D6" letter-spacing="0.06em">MEDIATOR &amp; TRANSFORMATION · ${escXml(medTitle)}</text>
    ${renderSvgTextLines({ x: medX + 18, topY: medY + 34, lines: formulaLines, fontSize: 13, lineHeight: 1.38, fill: '#FDFCF9', fontWeight: '700', fontFamily: FONT_MONO })}
    ${renderSvgTextLines({ x: medX + 18, topY: medY + 34 + linesHeight(formulaLines, 13, 1.38) + 8, lines: expLines, fontSize: 12.5, lineHeight: 1.45, fill: '#DBE7E8' })}

    ${branchSvgs}
  </svg>`;
}

// ============================================================================
// 6. JOBS & VALUE CHAIN: Situation -> Job -> Outcome + A-C-V Laddering Chain SVG
// ============================================================================

function renderJobsAcvSvg(visual) {
  const pal = getMethodPalette('jobs-value-chain');
  const width = 860;
  const padX = 16;

  // Part A: Top 3-step Situation -> Core Job -> Desired Outcome flow
  const sGap = 24;
  const sW = Math.floor((width - padX * 2 - sGap * 2) / 3);
  const topY = 18;
  const stages = [
    { tag: '01 SITUATION · 触发情境', title: visual.context_trigger, sub: visual.context_evidence, bg: TINT, stroke: LINE_STRONG, dark: false },
    { tag: '02 CORE JOB · 核心任务', title: visual.core_job, sub: '', bg: pal.soft, stroke: pal.accent, dark: false },
    { tag: '03 OUTCOME · 期望结果', title: visual.job_outcome, sub: '', bg: pal.dark, stroke: pal.dark, dark: true },
  ];

  const stagePrepared = stages.map((s) => {
    const tLines = wrapSvgLines(s.title, sW - 28, 14, 3);
    const subLines = s.sub ? wrapSvgLines(s.sub, sW - 28, 12, 2) : [];
    const h = 38 + linesHeight(tLines, 14, 1.38) + (subLines.length ? 6 + linesHeight(subLines, 12, 1.4) : 0) + 16;
    return { ...s, tLines, subLines, h };
  });
  const stageH = Math.max(106, ...stagePrepared.map((s) => s.h));

  const stagesSvg = stagePrepared.map((s, idx) => {
    const x = padX + idx * (sW + sGap);
    const midY = topY + Math.round(stageH / 2);
    const arrow = idx < 2
      ? `<g>
          <line x1="${x + sW + 2}" y1="${midY}" x2="${x + sW + sGap - 4}" y2="${midY}" stroke="${pal.accent}" stroke-width="1.8"/>
          <path d="M${x + sW + sGap - 9} ${midY - 5} L${x + sW + sGap - 2} ${midY} L${x + sW + sGap - 9} ${midY + 5}" fill="none" stroke="${pal.accent}" stroke-width="1.6"/>
        </g>`
      : '';
    return `<g>
      <rect x="${x}" y="${topY}" width="${sW}" height="${stageH}" rx="11" fill="${s.bg}" stroke="${s.stroke}" stroke-width="1.2"/>
      <text x="${x + 14}" y="${topY + 22}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${s.dark ? '#B6D9C9' : pal.accent}" letter-spacing="0.05em">${s.tag}</text>
      ${renderSvgTextLines({ x: x + 14, topY: topY + 34, lines: s.tLines, fontSize: 14, lineHeight: 1.38, fill: s.dark ? '#FDFCF9' : INK, fontWeight: '700', fontFamily: FONT_SERIF })}
      ${s.subLines.length ? renderSvgTextLines({ x: x + 14, topY: topY + 34 + linesHeight(s.tLines, 14, 1.38) + 6, lines: s.subLines, fontSize: 12, lineHeight: 1.4, fill: s.dark ? '#DCECE4' : INK_SOFT }) : ''}
      ${arrow}
    </g>`;
  }).join('\n    ');

  // Part B: A -> C -> V Laddering Chains (solid explicit vs dashed aggregated_hypothesis)
  const acvHeaderY = topY + stageH + 34;
  const badgeColW = 92;
  const colGap = 30;
  const nodeW = Math.floor((width - padX * 2 - badgeColW - colGap * 2 - 12) / 3);
  const colX = [
    padX + badgeColW + 12,
    padX + badgeColW + 12 + nodeW + colGap,
    padX + badgeColW + 12 + (nodeW + colGap) * 2,
  ];

  let curY = acvHeaderY + 26;
  const chainSvgs = visual.acv_chains.map((chain, idx) => {
    const isExplicit = chain.chain_type === 'explicit';
    const aLines = wrapSvgLines(chain.attribute, nodeW - 22, 12.5, 3);
    const cLines = wrapSvgLines(chain.consequence, nodeW - 22, 12.5, 3);
    const vLines = wrapSvgLines(chain.value, nodeW - 22, 12.5, 3);
    const rowH = Math.max(
      62,
      linesHeight(aLines, 12.5, 1.42) + 22,
      linesHeight(cLines, 12.5, 1.42) + 22,
      linesHeight(vLines, 12.5, 1.42) + 22,
    );
    const midY = curY + Math.round(rowH / 2);
    const stroke = isExplicit ? pal.accent : '#7A867F';
    const dashAttr = isExplicit ? '' : ' stroke-dasharray="5 4"';
    const badgeFill = isExplicit ? pal.soft : '#F5F2EB';
    const badgeLabel = isExplicit ? '显式链' : '聚合假设';

    const linkArrow = (x1, x2) => `<g>
      <line x1="${x1 + 2}" y1="${midY}" x2="${x2 - 4}" y2="${midY}" stroke="${stroke}" stroke-width="1.6"${dashAttr}/>
      <path d="M${x2 - 9} ${midY - 4.5} L${x2 - 2} ${midY} L${x2 - 9} ${midY + 4.5}" fill="none" stroke="${stroke}" stroke-width="1.5"/>
    </g>`;

    const block = `<g>
      <rect x="${padX}" y="${midY - 22}" width="${badgeColW}" height="44" rx="8" fill="${badgeFill}" stroke="${stroke}" stroke-width="1.1"${dashAttr}/>
      <text x="${padX + badgeColW / 2}" y="${midY - 4}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${stroke}" text-anchor="middle">CHAIN ${idx + 1}</text>
      <text x="${padX + badgeColW / 2}" y="${midY + 13}" font-family='${FONT_SANS}' font-size="11.5" font-weight="600" fill="${stroke}" text-anchor="middle">${badgeLabel}</text>

      <rect x="${colX[0]}" y="${curY}" width="${nodeW}" height="${rowH}" rx="9" fill="${PANEL}" stroke="${stroke}" stroke-width="1.1"${dashAttr}/>
      ${renderSvgTextLines({ x: colX[0] + 11, topY: curY + 11, lines: aLines, fontSize: 12.5, lineHeight: 1.42, fill: INK })}
      ${linkArrow(colX[0] + nodeW, colX[1])}

      <rect x="${colX[1]}" y="${curY}" width="${nodeW}" height="${rowH}" rx="9" fill="${PANEL}" stroke="${stroke}" stroke-width="1.1"${dashAttr}/>
      ${renderSvgTextLines({ x: colX[1] + 11, topY: curY + 11, lines: cLines, fontSize: 12.5, lineHeight: 1.42, fill: INK })}
      ${linkArrow(colX[1] + nodeW, colX[2])}

      <rect x="${colX[2]}" y="${curY}" width="${nodeW}" height="${rowH}" rx="9" fill="${isExplicit ? pal.soft : '#FAF8F4'}" stroke="${stroke}" stroke-width="1.2"${dashAttr}/>
      ${renderSvgTextLines({ x: colX[2] + 11, topY: curY + 11, lines: vLines, fontSize: 12.5, lineHeight: 1.42, fill: isExplicit ? pal.dark : INK_SOFT, fontWeight: '600' })}
    </g>`;
    curY += rowH + 14;
    return block;
  }).join('\n    ');

  const totalH = curY + 6;
  return `<svg class="method-svg" data-diagram="jobs-acv-chain" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="消费任务流程与 A-C-V 价值链图">
    <title>消费任务流程与 A-C-V 价值链图</title>
    ${stagesSvg}
    <line x1="${padX}" y1="${acvHeaderY - 12}" x2="${width - padX}" y2="${acvHeaderY - 12}" stroke="${LINE}" stroke-width="1"/>
    <text x="${padX}" y="${acvHeaderY + 8}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}">A-C-V LADDER</text>
    <text x="${colX[0] + 4}" y="${acvHeaderY + 8}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}">A · ATTRIBUTE 属性</text>
    <text x="${colX[1] + 4}" y="${acvHeaderY + 8}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}">C · CONSEQUENCE 后果</text>
    <text x="${colX[2] + 4}" y="${acvHeaderY + 8}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}">V · VALUE 底层价值</text>
    ${chainSvgs}
  </svg>`;
}

// ============================================================================
// 7. BRAND RELATIONSHIP: Chronological Event Timeline SVG + Non-Scored 6-Facet BRQ Band
// ============================================================================

function renderBrandRelationshipTimelineSvg(events, diagnosticLevel) {
  const pal = getMethodPalette('brand-relationship');
  const width = 860;
  const padX = 18;
  const isSignal = diagnosticLevel === 'relationship_signal';

  if (events.length <= 4) {
    // Horizontal stepped chronological timeline
    const cols = Math.max(1, events.length);
    const gap = 16;
    const cardW = Math.floor((width - padX * 2 - gap * (cols - 1)) / cols);
    const spineY = 54;
    const cardTopY = 78;

    const prepared = events.map((ev) => {
      const stageLines = wrapSvgLines(ev.stage, cardW - 24, 13, 2);
      const evLines = wrapSvgLines(ev.event, cardW - 24, 12.5, 4);
      const h = 24 + linesHeight(stageLines, 13, 1.35) + 8 + linesHeight(evLines, 12.5, 1.44) + (ev.actor_signal ? 24 : 12);
      return { ev, stageLines, evLines, h };
    });
    const maxH = Math.max(114, ...prepared.map((p) => p.h));
    const totalH = cardTopY + maxH + 16;

    const firstCx = padX + Math.round(cardW / 2);
    const lastCx = padX + (cols - 1) * (cardW + gap) + Math.round(cardW / 2);

    const nodesSvg = prepared.map((p, idx) => {
      const x = padX + idx * (cardW + gap);
      const cx = x + Math.round(cardW / 2);
      return `<g>
        <line x1="${cx}" y1="${spineY + 9}" x2="${cx}" y2="${cardTopY}" stroke="${pal.accent}" stroke-width="1.3"/>
        <circle cx="${cx}" cy="${spineY}" r="9" fill="${pal.accent}" stroke="${PANEL}" stroke-width="2"/>
        <text x="${cx}" y="${spineY + 3.5}" font-family='${FONT_MONO}' font-size="11" font-weight="700" fill="#FDFCF9" text-anchor="middle">${idx + 1}</text>
        <rect x="${x}" y="${cardTopY}" width="${cardW}" height="${maxH}" rx="10" fill="${PANEL}" stroke="${LINE_STRONG}" stroke-width="1.1"/>
        ${renderSvgTextLines({ x: x + 12, topY: cardTopY + 12, lines: p.stageLines, fontSize: 13, lineHeight: 1.35, fill: pal.accent, fontWeight: '700', fontFamily: FONT_SERIF })}
        ${renderSvgTextLines({ x: x + 12, topY: cardTopY + 12 + linesHeight(p.stageLines, 13, 1.35) + 8, lines: p.evLines, fontSize: 12.5, lineHeight: 1.44, fill: INK })}
        ${p.ev.actor_signal ? `<text x="${x + 12}" y="${cardTopY + maxH - 12}" font-family='${FONT_MONO}' font-size="11.5" fill="${MUTED}">信号：${escXml(p.ev.actor_signal)}</text>` : ''}
      </g>`;
    }).join('\n    ');

    return `<svg class="method-svg" data-diagram="brand-relationship-timeline" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="品牌关系事件时间轴">
      <title>品牌关系事件时间轴</title>
      <text x="${padX}" y="22" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" letter-spacing="0.06em">CHRONOLOGICAL RELATIONSHIP EVENTS${isSignal ? ' · 虚线=缺完整纵向轨迹' : ''}</text>
      <line x1="${firstCx}" y1="${spineY}" x2="${lastCx}" y2="${spineY}" stroke="${pal.accent}" stroke-width="2"${isSignal ? ' stroke-dasharray="6 4"' : ''}/>
      ${nodesSvg}
    </svg>`;
  }

  // Vertical chronological rail for 5+ events
  const railX = 170;
  let curY = 44;
  const rowsSvg = events.map((ev, idx) => {
    const stageLines = wrapSvgLines(ev.stage, 136, 13, 2);
    const evLines = wrapSvgLines(ev.event, width - railX - 54, 13, 3);
    const rowH = Math.max(56, linesHeight(evLines, 13, 1.44) + (ev.actor_signal ? 30 : 18));
    const midY = curY + Math.round(rowH / 2);
    const item = `<g>
      ${renderSvgTextLines({ x: railX - 24, topY: curY + 12, lines: stageLines, fontSize: 13, lineHeight: 1.35, fill: pal.accent, fontWeight: '700', anchor: 'end', fontFamily: FONT_SERIF })}
      <circle cx="${railX}" cy="${midY}" r="9" fill="${pal.accent}" stroke="${PANEL}" stroke-width="2"/>
      <text x="${railX}" y="${midY + 3.5}" font-family='${FONT_MONO}' font-size="11" font-weight="700" fill="#FDFCF9" text-anchor="middle">${idx + 1}</text>
      <rect x="${railX + 24}" y="${curY}" width="${width - railX - 42}" height="${rowH}" rx="10" fill="${PANEL}" stroke="${LINE_STRONG}" stroke-width="1.1"/>
      ${renderSvgTextLines({ x: railX + 38, topY: curY + 11, lines: evLines, fontSize: 13, lineHeight: 1.44, fill: INK })}
      ${ev.actor_signal ? `<text x="${railX + 38}" y="${curY + rowH - 10}" font-family='${FONT_MONO}' font-size="11.5" fill="${MUTED}">信号：${escXml(ev.actor_signal)}</text>` : ''}
    </g>`;
    curY += rowH + 12;
    return item;
  }).join('\n    ');

  const totalH = curY + 8;
  return `<svg class="method-svg" data-diagram="brand-relationship-timeline" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="品牌关系事件时间轴">
    <title>品牌关系事件时间轴</title>
    <text x="${padX}" y="22" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" letter-spacing="0.06em">CHRONOLOGICAL RELATIONSHIP EVENTS${isSignal ? ' · 虚线=缺完整纵向轨迹' : ''}</text>
    <line x1="${railX}" y1="54" x2="${railX}" y2="${curY - 20}" stroke="${pal.accent}" stroke-width="2"${isSignal ? ' stroke-dasharray="6 4"' : ''}/>
    ${rowsSvg}
  </svg>`;
}

function renderBrqEvidenceBandSvg(dimensions) {
  const width = 860;
  const padX = 16;
  const count = Math.max(1, dimensions.length);
  const gap = 10;
  const cellW = Math.floor((width - padX * 2 - gap * (count - 1)) / count);
  const topY = 38;
  const cellH = 82;
  const totalH = topY + cellH + 34;

  const cellsSvg = dimensions.map((d, idx) => {
    const x = padX + idx * (cellW + gap);
    const st = brqStatusMeta(d.status);
    const nameLines = wrapSvgLines(d.name, cellW - 14, 12.5, 2);
    return `<g>
      <rect x="${x}" y="${topY}" width="${cellW}" height="${cellH}" rx="10" fill="${st.soft}" stroke="${st.stroke}" stroke-width="1.3"${st.dashed ? ' stroke-dasharray="5 4"' : ''}/>
      <rect x="${x + 10}" y="${topY + 10}" width="${cellW - 20}" height="22" rx="11" fill="${st.fill}" stroke="${st.stroke}" stroke-width="1"${st.dashed ? ' stroke-dasharray="3 3"' : ''}/>
      <text x="${x + cellW / 2}" y="${topY + 25}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${st.ink}" text-anchor="middle">${escXml(st.label)}</text>
      ${renderSvgTextLines({ x: x + cellW / 2, topY: topY + 41, lines: nameLines, fontSize: 12.5, lineHeight: 1.32, fill: INK, fontWeight: '700', anchor: 'middle', fontFamily: FONT_SERIF })}
    </g>`;
  }).join('\n    ');

  return `<svg class="method-svg" data-diagram="brand-relationship-brq-band" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="BRQ 六构面非评分质性证据带">
    <title>BRQ 六构面非评分质性证据带（无总分、非雷达图）</title>
    <text x="${padX}" y="22" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" letter-spacing="0.06em">NON-SCORED BRQ QUALITATIVE EVIDENCE BAND（逐构面独立定性 · 严禁合成总分或雷达图）</text>
    ${cellsSvg}
    <text x="${padX}" y="${totalH - 10}" font-family='${FONT_SANS}' font-size="11.5" fill="${MUTED}">图例：实色框 = 证据已支撑 · 琥珀框 = 正反并存/混合张力 · 虚线框 = 当前语料缺失/不足</text>
  </svg>`;
}

// ============================================================================
// 8. BRAND COMMUNITY: Member-to-Member Network Diagram SVG + 3 Markers Triad
// ============================================================================

function renderBrandCommunityNetworkSvg(visual) {
  const pal = getMethodPalette('brand-community');
  const width = 860;
  const isEstablished = visual.maturity_level === 'established_community';
  const memberEdgeDash = isEstablished ? '' : ' stroke-dasharray="5 4"';
  const memberEdgeColor = isEstablished ? pal.accent : '#8E99A2';

  const aLines = wrapSvgLines(visual.member_group_a.relations, 210, 12, 3);
  const bLines = wrapSvgLines(visual.member_group_b.relations, 210, 12, 3);
  const boundLines = wrapSvgLines(`成熟度边界：${visual.maturity_boundary}`, width - 68, 12.5, 2);

  const boxY = 46;
  const boxH = 196;
  const boundY = boxY + boxH + 18;
  const boundH = linesHeight(boundLines, 12.5, 1.44) + 20;
  const totalH = boundY + boundH + 14;

  // Left cluster member nodes (Member-to-Member triangle)
  const leftNodes = [
    { x: 94, y: 102, t: 'M1' },
    { x: 186, y: 94, t: 'M2' },
    { x: 142, y: 152, t: 'M3' },
  ];
  // Right cluster member nodes
  const rightNodes = [
    { x: 674, y: 94, t: 'M4' },
    { x: 766, y: 102, t: 'M5' },
    { x: 718, y: 152, t: 'M6' },
  ];
  const brandCx = 430;
  const brandCy = 132;
  const brandTokens = String(visual.brand_node || '').trim().split(/\s+/);
  const brandNameLines = brandTokens.length === 2 && estimateTextWidth(brandTokens[0], 13.5) <= 110 && estimateTextWidth(brandTokens[1], 13.5) <= 110
    ? brandTokens
    : wrapSvgLines(visual.brand_node, 118, 13.5, 2);

  return `<svg class="method-svg" data-diagram="brand-community-network" data-maturity="${escXml(visual.maturity_level)}" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="品牌社群成员—品牌—成员关系网络结构图">
    <title>品牌社群成员—品牌—成员关系网络结构图</title>
    <text x="16" y="24" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${MUTED}" letter-spacing="0.06em">MEMBER ↔ BRAND ↔ MEMBER STRUCTURAL NETWORK</text>

    <!-- Left Member Group A panel -->
    <rect x="16" y="${boxY}" width="246" height="${boxH}" rx="12" fill="${PANEL}" stroke="${LINE_STRONG}" stroke-width="1.2"/>
    <text x="30" y="${boxY + 22}" font-family='${FONT_SERIF}' font-size="14" font-weight="700" fill="${INK}">${escXml(visual.member_group_a.name)}</text>
    <line x1="${leftNodes[0].x}" y1="${leftNodes[0].y}" x2="${leftNodes[1].x}" y2="${leftNodes[1].y}" stroke="${memberEdgeColor}" stroke-width="1.5"${memberEdgeDash}/>
    <line x1="${leftNodes[1].x}" y1="${leftNodes[1].y}" x2="${leftNodes[2].x}" y2="${leftNodes[2].y}" stroke="${memberEdgeColor}" stroke-width="1.5"${memberEdgeDash}/>
    <line x1="${leftNodes[0].x}" y1="${leftNodes[0].y}" x2="${leftNodes[2].x}" y2="${leftNodes[2].y}" stroke="${memberEdgeColor}" stroke-width="1.5"${memberEdgeDash}/>
    ${leftNodes.map((n) => `<circle cx="${n.x}" cy="${n.y}" r="14" fill="${pal.soft}" stroke="${pal.accent}" stroke-width="1.3"/><text x="${n.x}" y="${n.y + 4}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}" text-anchor="middle">${n.t}</text>`).join('')}
    ${renderSvgTextLines({ x: 30, topY: boxY + 128, lines: aLines, fontSize: 12, lineHeight: 1.4, fill: INK_SOFT })}

    <!-- Right Member Group B panel -->
    <rect x="598" y="${boxY}" width="246" height="${boxH}" rx="12" fill="${PANEL}" stroke="${LINE_STRONG}" stroke-width="1.2"/>
    <text x="612" y="${boxY + 22}" font-family='${FONT_SERIF}' font-size="14" font-weight="700" fill="${INK}">${escXml(visual.member_group_b.name)}</text>
    <line x1="${rightNodes[0].x}" y1="${rightNodes[0].y}" x2="${rightNodes[1].x}" y2="${rightNodes[1].y}" stroke="${memberEdgeColor}" stroke-width="1.5"${memberEdgeDash}/>
    <line x1="${rightNodes[1].x}" y1="${rightNodes[1].y}" x2="${rightNodes[2].x}" y2="${rightNodes[2].y}" stroke="${memberEdgeColor}" stroke-width="1.5"${memberEdgeDash}/>
    <line x1="${rightNodes[0].x}" y1="${rightNodes[0].y}" x2="${rightNodes[2].x}" y2="${rightNodes[2].y}" stroke="${memberEdgeColor}" stroke-width="1.5"${memberEdgeDash}/>
    ${rightNodes.map((n) => `<circle cx="${n.x}" cy="${n.y}" r="14" fill="${pal.soft}" stroke="${pal.accent}" stroke-width="1.3"/><text x="${n.x}" y="${n.y + 4}" font-family='${FONT_MONO}' font-size="11.5" font-weight="700" fill="${pal.accent}" text-anchor="middle">${n.t}</text>`).join('')}
    ${renderSvgTextLines({ x: 612, topY: boxY + 128, lines: bLines, fontSize: 12, lineHeight: 1.4, fill: INK_SOFT })}

    <!-- Consumer <-> Brand links -->
    <line x1="262" y1="${brandCy}" x2="${brandCx - 66}" y2="${brandCy}" stroke="${pal.accent}" stroke-width="1.6"/>
    <line x1="${brandCx + 66}" y1="${brandCy}" x2="598" y2="${brandCy}" stroke="${pal.accent}" stroke-width="1.6"/>
    <text x="312" y="${brandCy - 8}" font-family='${FONT_MONO}' font-size="11.5" fill="${MUTED}" text-anchor="middle">C ↔ B</text>
    <text x="548" y="${brandCy - 8}" font-family='${FONT_MONO}' font-size="11.5" fill="${MUTED}" text-anchor="middle">B ↔ C</text>

    <!-- Central Brand Hub -->
    <circle cx="${brandCx}" cy="${brandCy}" r="62" fill="${pal.accent}" stroke="${pal.dark}" stroke-width="1.5"/>
    <text x="${brandCx}" y="${brandCy - 20}" font-family='${FONT_MONO}' font-size="11.5" font-weight="600" fill="#C4D7E5" text-anchor="middle">BRAND HUB</text>
    ${renderSvgTextLines({ x: brandCx, topY: brandCy - 6, lines: brandNameLines, fontSize: 13.5, lineHeight: 1.35, fill: '#FDFCF9', fontWeight: '700', anchor: 'middle', fontFamily: FONT_SERIF })}

    <!-- Member-to-Member direct cross-cluster bridge arc -->
    <path d="M 262 ${boxY + boxH - 18} Q ${brandCx} ${boxY + boxH + 14} 598 ${boxY + boxH - 18}" fill="none" stroke="${memberEdgeColor}" stroke-width="1.8"${memberEdgeDash}/>
    <rect x="${brandCx - 110}" y="${boxY + boxH - 22}" width="220" height="24" rx="12" fill="${PANEL}" stroke="${memberEdgeColor}" stroke-width="1"${memberEdgeDash}/>
    <text x="${brandCx}" y="${boxY + boxH - 6}" font-family='${FONT_SANS}' font-size="11.5" font-weight="600" fill="${isEstablished ? pal.accent : MUTED}" text-anchor="middle">${isEstablished ? '成员—成员直接互链（已证实）' : '成员—成员互链薄弱（虚线·待证实）'}</text>

    <!-- Maturity Boundary Strip -->
    <rect x="16" y="${boundY}" width="${width - 32}" height="${boundH}" rx="10" fill="${TINT}" stroke="${LINE_STRONG}" stroke-width="1" stroke-dasharray="5 4"/>
    ${renderSvgTextLines({ x: 30, topY: boundY + 10, lines: boundLines, fontSize: 12.5, lineHeight: 1.44, fill: INK_SOFT, fontWeight: '600' })}
  </svg>`;
}

// ============================================================================
// MAIN DISPATCHER: ALL 8+1 METHODS (MD + HTML SINGLE-SOURCE PARITY)
// ============================================================================

export function renderMethodSection(method, visual, { evidenceById, metricsById }) {
  const pal = getMethodPalette(method);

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

      const diagLabel = visual.diagnostic_level === 'title_or_surface_only'
        ? '降级口径：表层话题 / 标题层归类诊断'
        : '完整归纳主题诊断';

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
        mdLines.push(`- **主题定义**：${theme.definition}`);
        mdLines.push(`- **内部张力**：${theme.tension}`);
        if (theme.segment_contrast) mdLines.push(`- **分群对比**：${theme.segment_contrast}`);
        mdLines.push(`- **反证与边界**：${theme.counter_note}`);
        if (handles) mdLines.push(`- **关联证据**：${handles}`);
        mdLines.push('');
      }

      const barSvg = renderHorizontalBarChartSvg({
        metrics: freqMetrics,
        accentColor: pal.accent,
        ariaLabel: '归纳主题编码频次分布图',
        diagramId: 'inductive-frequency-bars',
      });

      const themeCardsHtml = visual.themes.map((theme) => {
        const freqBadge = theme.count !== undefined && theme.denominator !== undefined
          ? `<span class="status-pill status-pill--accent">${escHtml(`${theme.count}/${theme.denominator}`)}${theme.percentage !== undefined ? ` · ${escHtml(`${theme.percentage}%`)}` : ''}</span>`
          : '';
        return `<article class="finding">
          <div class="finding-head"><span class="eyebrow">${escHtml(theme.theme_id)}</span>${freqBadge}</div>
          <h3>${escHtml(theme.name)}</h3>
          <p class="reasoning">${escHtml(theme.definition)}</p>
          <p><b>内部张力：</b>${escHtml(theme.tension)}</p>
          ${theme.segment_contrast ? `<p><b>分群对比：</b>${escHtml(theme.segment_contrast)}</p>` : ''}
          <div class="counter"><b>反证与边界：</b>${escHtml(theme.counter_note)}</div>
          ${renderHandleBadgesHtml(theme.evidence_ids, evidenceById)}
        </article>`;
      }).join('\n');

      const html = `<section class="section" id="method-inductive" data-nav-title="主题结构与张力">
        <p class="eyebrow">INDUCTIVE THEMATIC ANALYSIS · ${escHtml(diagLabel)}</p>
        <h2>${escHtml(visual.headline)}</h2>
        <p class="dek">${escHtml(visual.codebook_summary)}</p>
        ${barSvg ? `<div class="diagram-frame"><div class="diagram-head"><h3 class="diagram-title">编码主题频次分布</h3><span class="status-pill">${escHtml(diagLabel)}</span></div>${barSvg}<p class="diagram-caption">单点哑光主色标示最高频核心主题，数值直接源自已校验指标账本。</p></div>` : ''}
        ${themeCardsHtml}
      </section>`;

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
        mdLines.push('| 品牌 | 证据覆盖与官方性 | GET（受众） | WHO（真实张力） | TO（可观察改变） | BY（说服机制） |');
        mdLines.push('|---|---|---|---|---|---|');
        for (const b of visual.brands) {
          const gH = renderHandleInlineMd(b.get.evidence_ids, evidenceById);
          const wH = renderHandleInlineMd(b.who.evidence_ids, evidenceById);
          const tH = renderHandleInlineMd(b.to.evidence_ids, evidenceById);
          const byH = renderHandleInlineMd(b.by.evidence_ids, evidenceById);
          mdLines.push(
            `| ${escMdCell(b.brand)} | ${escMdCell(b.officiality_note)} | ${escMdCell(`${b.get.statement} ${gH}`)} | ${escMdCell(`${b.who.statement} ${wH}`)} | ${escMdCell(`${b.to.statement} ${tH}`)} | ${escMdCell(`${b.by.statement} ${byH}`)} |`,
          );
        }
        mdLines.push('');
        for (const b of visual.brands) {
          mdLines.push(`### ${b.brand}（${b.officiality_note}${b.confidence ? ` · 置信度：${b.confidence}` : ''}）`);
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
        mdLines.push(`### ${b.brand}（${b.officiality_note}）`);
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
          // Side-by-side brand columns (scannable architectural matrix for 2-4 brands)
          const headers = visual.brands.map((b) => {
            const cov = officialCoverageBadge(b.official_coverage);
            return `<th><b>${escHtml(b.brand)}</b><br><span class="status-pill ${cov.cls}" style="margin-top:4px">${escHtml(cov.text)}</span><br><small style="font-weight:400;color:var(--muted)">${escHtml(b.officiality_note)}${b.confidence ? ` · 置信度 ${escHtml(b.confidence)}` : ''}</small></th>`;
          }).join('');
          const dimRows = [
            ['GET · 受众', 'get'],
            ['WHO · 张力', 'who'],
            ['TO · 改变', 'to'],
            ['BY · 机制', 'by'],
          ].map(([dimLabel, key]) => `<tr>
            <td>${dimLabel}</td>
            ${visual.brands.map((b) => `<td><b>${escHtml(b[key].statement)}</b><p style="margin:6px 0 0;color:var(--ink-soft)">${escHtml(b[key].reason)}</p>${renderHandleBadgesHtml(b[key].evidence_ids, evidenceById)}</td>`).join('')}
          </tr>`).join('\n');
          matrixHtml = `<div class="table-wrap"><table class="matrix-table"><thead><tr><th>策略维度</th>${headers}</tr></thead><tbody>${dimRows}</tbody></table></div>`;
        } else {
          // 5-8 brands: brands as rows so columns stay spacious and readable
          const rowsHtml = visual.brands.map((b) => {
            const cov = officialCoverageBadge(b.official_coverage);
            return `<tr>
              <td><b>${escHtml(b.brand)}</b><br><span class="status-pill ${cov.cls}" style="margin-top:4px">${escHtml(cov.text)}</span><br><small>${escHtml(b.officiality_note)}${b.confidence ? ` · 置信度 ${escHtml(b.confidence)}` : ''}</small></td>
              <td><b>${escHtml(b.get.statement)}</b><p style="margin:6px 0 0">${escHtml(b.get.reason)}</p>${renderHandleBadgesHtml(b.get.evidence_ids, evidenceById)}</td>
              <td><b>${escHtml(b.who.statement)}</b><p style="margin:6px 0 0">${escHtml(b.who.reason)}</p>${renderHandleBadgesHtml(b.who.evidence_ids, evidenceById)}</td>
              <td><b>${escHtml(b.to.statement)}</b><p style="margin:6px 0 0">${escHtml(b.to.reason)}</p>${renderHandleBadgesHtml(b.to.evidence_ids, evidenceById)}</td>
              <td><b>${escHtml(b.by.statement)}</b><p style="margin:6px 0 0">${escHtml(b.by.reason)}</p>${renderHandleBadgesHtml(b.by.evidence_ids, evidenceById)}</td>
            </tr>`;
          }).join('\n');
          matrixHtml = `<div class="table-wrap"><table class="matrix-table"><thead><tr><th>品牌与官方性</th><th>GET 受众</th><th>WHO 张力</th><th>TO 改变</th><th>BY 机制</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
        }

        const compHtml = Array.isArray(visual.comparison_summary) && visual.comparison_summary.length
          ? `<div class="data-card" style="margin-top:16px"><h3>跨品牌策略差异与空白</h3><ul>${visual.comparison_summary
            .map((c) => `<li><b>${escHtml(c.dimension)}：</b>${escHtml(c.insight)}</li>`)
            .join('')}</ul></div>`
          : '';

        boardHtml = `<div class="diagram-frame"><div class="diagram-head"><h3 class="diagram-title">多品牌官方性覆盖与可比性总览</h3><span class="status-pill status-pill--accent">${visual.brands.length} 个品牌并排对照</span></div>${schematicSvg}</div>${matrixHtml}${compHtml}`;
      } else {
        const b = visual.brands[0];
        const flowSvg = renderGwtbSingleFlowSvg(b);
        const cov = officialCoverageBadge(b.official_coverage);
        const cell = (num, key, sub, obj) => `<article class="gwtb-cell">
          <div class="gwtb-cell-head"><span class="gwtb-key">${num} · ${key}</span><span class="source-tag">${sub}</span></div>
          <h3>${escHtml(obj.statement)}</h3>
          <p>${escHtml(obj.reason)}</p>
          ${renderHandleBadgesHtml(obj.evidence_ids, evidenceById)}
        </article>`;
        boardHtml = `<div class="diagram-frame"><div class="diagram-head"><h3 class="diagram-title">GET → WHO → TO → BY 策略推演链</h3><span class="status-pill ${cov.cls}">${escHtml(cov.text)}</span></div>${flowSvg}</div>
          <div class="gwtb-quad">${cell('01', 'GET', '受众', b.get)}${cell('02', 'WHO', '真实张力', b.who)}${cell('03', 'TO', '可观察改变', b.to)}${cell('04', 'BY', '说服机制', b.by)}</div>`;
      }

      const html = `<section class="section" id="method-gwtb" data-nav-title="${isMulti ? 'GWTB 多品牌矩阵' : 'GWTB 策略板'}">
        <p class="eyebrow">${isMulti ? `MULTI-BRAND GWTB MATRIX · ${visual.brands.length} BRANDS` : 'ONE BRAND · ONE STRATEGY'}</p>
        <h2>${escHtml(visual.headline)}</h2>
        ${boardHtml}
        <div class="data-card" style="margin-top:16px">
          <h3>官方性校准说明</h3>
          <ul>${visual.officiality_review.map((n) => `<li>${escHtml(n)}</li>`).join('')}</ul>
        </div>
      </section>`;

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'ogilvy': {
      const mdLines = [
        `## Ogilvy 下潜路径与文化张力：${visual.headline}`,
        '',
        ...visual.levels.map((lv) => `- **${lv.level} · ${lv.title}**${lv.status ? `（${lv.status}）` : ''}：${lv.summary}`),
        '',
        `### 文化张力：${visual.tension.title}`,
        `- **旧规范**：${visual.tension.old_norm} —— ${visual.tension.old_norm_evidence}`,
        `- **新渴望**：${visual.tension.new_desire} —— ${visual.tension.new_desire_evidence}`,
        ...(visual.tension.unresolved_cost ? [`- **未解代价**：${visual.tension.unresolved_cost}`] : []),
      ];

      const ladderSvg = renderOgilvyLadderSvg(visual.levels);
      const tensionSvg = renderOgilvyTensionSvg(visual.tension);

      const html = `<section class="section" id="method-ogilvy" data-nav-title="Ogilvy 下潜路径">
        <p class="eyebrow">OGILVY DEPTH MAP · L1 → L4</p>
        <h2>${escHtml(visual.headline)}</h2>
        <div class="diagram-frame">
          <div class="diagram-head">
            <h3 class="diagram-title">L1 → L4 纵深下潜阶梯</h3>
            <span class="status-pill status-pill--accent">逐层推进 · 缺证即止</span>
          </div>
          ${ladderSvg}
          <p class="diagram-caption">色阶由浅入深表征推理层级；虚线框表示当前语料未达该层证据门槛，执行诚实降级。</p>
        </div>
        <div class="diagram-frame">
          <div class="diagram-head">
            <h3 class="diagram-title">文化张力桥：${escHtml(visual.tension.title)}</h3>
            <span class="status-pill">旧规范 ⟷ 新渴望</span>
          </div>
          ${tensionSvg}
        </div>
      </section>`;

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'needscope': {
      const mdLines = [
        `## NeedScope 情感定位空间：${visual.headline}`,
        '',
        '| 序号 | 对象 | 角色 | 空间 | 角度 | 半径 | 说明 |',
        '|---|---|---|---|---|---|---|',
        ...visual.markers.map((m, idx) => `| ${idx + 1} | ${escMdCell(m.label)} | ${escMdCell(m.role)} | ${escMdCell(m.space)} | ${m.angle_deg}° | ${m.radius} | ${escMdCell(m.note || '')} |`),
        '',
        `### 定位差距：${visual.gap.current_position} → ${visual.gap.desired_position}`,
        visual.gap.explanation,
      ];

      const wheelSvg = renderNeedscopeSvg(visual.markers);

      const html = `<section class="section" id="method-needscope" data-nav-title="情感定位轮盘">
        <p class="eyebrow">EMOTIVE POSITIONING SPACE · 6 ARCHETYPE SECTORS</p>
        <h2>${escHtml(visual.headline)}</h2>
        <div class="diagram-frame">
          <div class="diagram-head">
            <h3 class="diagram-title">二维六区情感定位轮盘</h3>
            <span class="status-pill status-pill--accent">虚线环 = 社媒诊断不确定性区间</span>
          </div>
          ${wheelSvg}
          <p class="diagram-caption">基于社会化语料的定性相对定位，仅表达象限关系与不确定范围，不等同于正式抽样常模测量。</p>
        </div>
        <div class="data-card">
          <p class="eyebrow">POSITIONING GAP</p>
          <h3>${escHtml(visual.gap.current_position)} → ${escHtml(visual.gap.desired_position)}</h3>
          <p style="margin:6px 0 0;color:var(--ink-soft)">${escHtml(visual.gap.explanation)}</p>
        </div>
      </section>`;

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'tbwa': {
      const dp = visual.disruption_path;
      const mdLines = [
        `## TBWA 品类颠覆路径：${visual.headline}`,
        '',
        `- **STOP（品类惯例）**：${dp.convention} —— ${dp.fatigue}`,
        `- **START（愿景与颠覆动作）**：${dp.vision} —— ${dp.disruption_action}`,
        `- **FINE LINE（改什么 / 守什么）**：${dp.fine_line}`,
        '',
        '### 被当作理所当然的品类规则',
        ...visual.conventions.map((c) => `- **${c.title}**（${c.layer} · 维持方：${c.maintained_by}）：${c.fatigue_signal} ${renderHandleInlineMd(c.evidence_ids, evidenceById)}`),
      ];

      const bridgeSvg = renderTbwaBridgeSvg(dp);

      const html = `<section class="section" id="method-tbwa" data-nav-title="品类颠覆路径">
        <p class="eyebrow">CONVENTION → FRICTION → VISION → DISRUPTION</p>
        <h2>${escHtml(visual.headline)}</h2>
        <div class="diagram-frame">
          <div class="diagram-head">
            <h3 class="diagram-title">惯例拆除与颠覆张力桥</h3>
            <span class="status-pill status-pill--accent">STOP 惯例 → START 愿景</span>
          </div>
          ${bridgeSvg}
        </div>
        <div class="method-grid-2">
          ${visual.conventions.map((c) => `<article class="data-card">
            <p class="eyebrow">${escHtml(c.layer)} · 维持方：${escHtml(c.maintained_by)}</p>
            <h3>${escHtml(c.title)}</h3>
            <p style="margin:6px 0 0;color:var(--ink-soft)">${escHtml(c.fatigue_signal)}</p>
            ${renderHandleBadgesHtml(c.evidence_ids, evidenceById)}
          </article>`).join('')}
        </div>
      </section>`;

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'levi-strauss': {
      const opp = visual.opposition;
      const tr = visual.transformation;
      const mdLines = [
        `## Lévi-Strauss 结构二元与转换推演：${visual.headline}`,
        '',
        `- **A 极**：${opp.pole_a} —— ${opp.pole_a_evidence}`,
        `- **B 极**：${opp.pole_b} —— ${opp.pole_b_evidence}`,
        `- **中介项**：${opp.mediator}${opp.mediator_status ? `（${opp.mediator_status}）` : ''}`,
        `- **转换表达**：${tr.formula} —— ${tr.explanation}`,
        '',
        '### 可证伪趋势假设',
        ...visual.trend_hypotheses.map((h) => `- **${h.title}**（置信度：${h.confidence}）：${h.shift}｜触发：${h.trigger}｜观测信号：${h.observable_signal}｜失效条件：${h.invalidation}`),
      ];

      const topoSvg = renderLeviStraussSvg(opp, tr, visual.trend_hypotheses);

      const html = `<section class="section" id="method-levi-strauss" data-nav-title="结构转换图谱">
        <p class="eyebrow">STRUCTURAL BINARY &amp; MEDIATING TRANSFORMATION</p>
        <h2>${escHtml(visual.headline)}</h2>
        <div class="diagram-frame">
          <div class="diagram-head">
            <h3 class="diagram-title">二元对立轴、中介转换与趋势分支拓扑</h3>
            <span class="status-pill status-pill--accent">结构推演 · 可证伪假设</span>
          </div>
          ${topoSvg}
        </div>
        <div class="method-grid-2">
          ${visual.trend_hypotheses.map((h) => `<article class="data-card">
            <div class="finding-head"><span class="eyebrow">FALSIFIABLE HYPOTHESIS</span><span class="status-pill">置信度：${escHtml(h.confidence)}</span></div>
            <h3>${escHtml(h.title)}</h3>
            <p style="margin:6px 0">${escHtml(h.shift)}</p>
            <p style="margin:5px 0;font-size:13.5px;color:var(--ink-soft)"><b>触发条件：</b>${escHtml(h.trigger)}</p>
            <p style="margin:5px 0;font-size:13.5px;color:var(--ink-soft)"><b>观测信号：</b>${escHtml(h.observable_signal)}</p>
            <div class="counter"><b>失效条件：</b>${escHtml(h.invalidation)}</div>
          </article>`).join('')}
        </div>
      </section>`;

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'jobs-value-chain': {
      const mdLines = [
        `## 消费任务与价值链：${visual.headline}`,
        '',
        `- **情境与触发**：${visual.context_trigger} —— ${visual.context_evidence}`,
        `- **核心任务（Core Job）**：${visual.core_job} —— 期望结果：${visual.job_outcome}`,
        '',
        '### A → C → V 价值链',
        ...visual.acv_chains.map((c, idx) => `- **链 ${idx + 1}**（${c.chain_type === 'explicit' ? '同受访者显式链' : '跨文本聚合假设'}）：${c.attribute} → ${c.consequence} → ${c.value} ${renderHandleInlineMd(c.evidence_ids, evidenceById)}`),
      ];
      if (Array.isArray(visual.barriers_and_alternatives) && visual.barriers_and_alternatives.length) {
        mdLines.push('', '### 阻碍与替代方案');
        for (const b of visual.barriers_and_alternatives) {
          mdLines.push(`- **${b.kind === 'barrier' ? '阻碍' : '替代'} · ${b.label}**：${b.detail}`);
        }
      }

      const acvSvg = renderJobsAcvSvg(visual);
      const chainNotesHtml = visual.acv_chains.map((c, idx) => {
        const badges = renderHandleBadgesHtml(c.evidence_ids, evidenceById);
        if (!badges) return '';
        return `<div class="data-card">
          <div class="finding-head"><span class="eyebrow">CHAIN ${idx + 1}</span><span class="status-pill ${c.chain_type === 'explicit' ? 'status-pill--accent' : 'status-pill--muted'}">${c.chain_type === 'explicit' ? '同受访者显式链' : '跨文本聚合假设'}</span></div>
          <p style="margin:6px 0 0;font-size:14px"><b>${escHtml(c.attribute)}</b> → ${escHtml(c.consequence)} → <b>${escHtml(c.value)}</b></p>
          ${badges}
        </div>`;
      }).filter(Boolean).join('');

      const barriersHtml = Array.isArray(visual.barriers_and_alternatives) && visual.barriers_and_alternatives.length
        ? `<div class="method-grid-2">${visual.barriers_and_alternatives.map((b) => `<article class="data-card">
            <p class="eyebrow">${b.kind === 'barrier' ? 'BARRIER · 采纳阻碍' : 'ALTERNATIVE · 现有替代方案'}</p>
            <h3>${escHtml(b.label)}</h3>
            <p style="margin:6px 0 0;color:var(--ink-soft)">${escHtml(b.detail)}</p>
          </article>`).join('')}</div>`
        : '';

      const html = `<section class="section" id="method-jobs" data-nav-title="任务与价值链">
        <p class="eyebrow">JTBD &amp; MEANS-END A–C–V CHAIN</p>
        <h2>${escHtml(visual.headline)}</h2>
        <div class="diagram-frame">
          <div class="diagram-head">
            <h3 class="diagram-title">情境 → 核心任务 → 期望结果与 A–C–V 阶梯链</h3>
            <span class="status-pill status-pill--accent">实线=显式链 · 虚线=聚合假设</span>
          </div>
          ${acvSvg}
          <p class="diagram-caption">严格区分同受访者完整陈述链与跨文本聚合推断链，不冒充逐层追问 Laddering 或 ODI 量化评分。</p>
        </div>
        ${chainNotesHtml ? `<div class="${visual.acv_chains.length === 3 ? 'method-grid-3' : 'method-grid-2'}">${chainNotesHtml}</div>` : ''}
        ${barriersHtml}
      </section>`;

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'brand-relationship': {
      const levelText = visual.diagnostic_level === 'relationship_signal' ? '关系信号诊断（缺完整纵向历史）' : '品牌关系事件线与六构面剖面';
      const mdLines = [
        `## 品牌关系诊断：${visual.headline}`,
        '',
        `- **诊断层级**：${levelText}（无综合总分）`,
        '',
        '### 关系事件线',
        ...visual.events.map((e) => `- **${e.stage}**：${e.event}${e.actor_signal ? `（${e.actor_signal}）` : ''} ${renderHandleInlineMd(e.evidence_ids, evidenceById)}`),
        '',
        '### BRQ 六构面证据剖面（逐项呈现，绝不合成总分）',
        ...visual.dimensions.map((d) => `- **${d.name}**（${d.status}）：${d.summary}${d.counter ? `｜反证：${d.counter}` : ''} ${renderHandleInlineMd(d.evidence_ids, evidenceById)}`),
        '',
        `- **维持机制**：${visual.maintenance_and_fracture.maintenance}`,
        `- **破裂风险**：${visual.maintenance_and_fracture.fracture}`,
      ];

      const timelineSvg = renderBrandRelationshipTimelineSvg(visual.events, visual.diagnostic_level);
      const brqBandSvg = renderBrqEvidenceBandSvg(visual.dimensions);

      const html = `<section class="section" id="method-relationship" data-nav-title="品牌关系剖面">
        <p class="eyebrow">BRAND RELATIONSHIP · ${escHtml(levelText)}</p>
        <h2>${escHtml(visual.headline)}</h2>
        <div class="diagram-frame">
          <div class="diagram-head">
            <h3 class="diagram-title">关系演变事件时间轴</h3>
            <span class="status-pill">${escHtml(levelText)}</span>
          </div>
          ${timelineSvg}
        </div>
        <div class="diagram-frame">
          <div class="diagram-head">
            <h3 class="diagram-title">BRQ 六构面质性证据带（非评分）</h3>
            <span class="status-pill status-pill--accent">逐项定性 · 无综合总分</span>
          </div>
          ${brqBandSvg}
        </div>
        <div class="method-grid-3">
          ${visual.dimensions.map((d) => {
            const st = brqStatusMeta(d.status);
            return `<article class="data-card"${d.status === 'insufficient' ? ' style="border-style:dashed"' : ''}>
              <div class="finding-head"><span class="status-pill ${st.cls}">${escHtml(st.label)}</span></div>
              <h3>${escHtml(d.name)}</h3>
              <p style="margin:6px 0 0;font-size:13.5px;color:var(--ink-soft)">${escHtml(d.summary)}</p>
              ${d.counter ? `<div class="counter"><b>反证：</b>${escHtml(d.counter)}</div>` : ''}
              ${renderHandleBadgesHtml(d.evidence_ids, evidenceById)}
            </article>`;
          }).join('')}
        </div>
        <div class="method-grid-2">
          <article class="data-card"><p class="eyebrow">MAINTENANCE · 关系维持机制</p><p style="margin:8px 0 0">${escHtml(visual.maintenance_and_fracture.maintenance)}</p></article>
          <article class="data-card"><p class="eyebrow">FRACTURE RISK · 关系破裂风险</p><p style="margin:8px 0 0">${escHtml(visual.maintenance_and_fracture.fracture)}</p></article>
        </div>
      </section>`;

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    case 'brand-community': {
      const mdLines = [
        `## 品牌社群结构诊断：${visual.headline}`,
        '',
        `- **社群成熟度判定**：${visual.maturity_level} —— ${visual.maturity_boundary}`,
        `- **成员组 A（${visual.member_group_a.name}）**：${visual.member_group_a.relations}`,
        `- **品牌节点**：${visual.brand_node}`,
        `- **成员组 B（${visual.member_group_b.name}）**：${visual.member_group_b.relations}`,
        '',
        '### 社群三标志证据板',
        ...visual.markers.map((m) => `- **${m.name}**（${m.state}）：${m.summary}${m.counter ? `｜反证：${m.counter}` : ''} ${renderHandleInlineMd(m.evidence_ids, evidenceById)}`),
        '',
        '### 内外边界与成员角色',
        ...visual.boundaries_and_roles.map((b) => `- ${b}`),
      ];

      const networkSvg = renderBrandCommunityNetworkSvg(visual);

      const html = `<section class="section" id="method-community" data-nav-title="社群结构与三标志">
        <p class="eyebrow">BRAND COMMUNITY · ${escHtml(maturityLabel(visual.maturity_level))}</p>
        <h2>${escHtml(visual.headline)}</h2>
        <div class="diagram-frame">
          <div class="diagram-head">
            <h3 class="diagram-title">成员—品牌—成员关系网络结构</h3>
            <span class="status-pill status-pill--accent">${escHtml(maturityLabel(visual.maturity_level))}</span>
          </div>
          ${networkSvg}
        </div>
        <div class="method-grid-3" data-diagram="brand-community-markers">
          ${visual.markers.map((m) => {
            const st = communityStateMeta(m.state);
            return `<article class="data-card"${m.state === 'insufficient' ? ' style="border-style:dashed"' : ''}>
              <div class="finding-head"><span class="status-pill ${st.cls}">${escHtml(st.label)}</span></div>
              <h3>${escHtml(m.name)}</h3>
              <p style="margin:6px 0 0;font-size:13.5px;color:var(--ink-soft)">${escHtml(m.summary)}</p>
              ${m.counter ? `<div class="counter"><b>反证：</b>${escHtml(m.counter)}</div>` : ''}
              ${renderHandleBadgesHtml(m.evidence_ids, evidenceById)}
            </article>`;
          }).join('')}
        </div>
        <div class="data-card" style="margin-top:16px">
          <p class="eyebrow">BOUNDARIES &amp; MEMBER ROLES</p>
          <h3>内外边界与成员角色</h3>
          <ul>${visual.boundaries_and_roles.map((b) => `<li>${escHtml(b)}</li>`).join('')}</ul>
        </div>
      </section>`;

      return { md: mdLines.join('\n').trimEnd(), html };
    }

    default:
      throw new Error(`Unsupported method: ${method}`);
  }
}

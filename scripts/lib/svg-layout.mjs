/**
 * Deterministic CJK-aware SVG typography, unified Swiss Editorial design tokens,
 * thin SVG architectural primitives, deterministic IDs, and direct-labeled
 * horizontal frequency bar chart for planners-quali-box.
 */
import crypto from 'node:crypto';

export const FONT_SANS = 'Inter,"SF Pro Text","PingFang SC","Noto Sans CJK SC","Hiragino Sans GB",system-ui,-apple-system,sans-serif';
export const FONT_DISPLAY = 'Inter,"SF Pro Display","PingFang SC","Noto Sans CJK SC","Hiragino Sans GB",system-ui,-apple-system,sans-serif';
export const FONT_MONO = 'ui-monospace,SFMono-Regular,Menlo,monospace';

// Calibrated Swiss Editorial Token Contract (shared across planners-quali-box & planners-quanti-box)
export const PAPER = '#FAFAF8';
export const SURFACE = '#FFFFFF';
export const SURFACE_SUBTLE = '#F6F6F2';
export const INK = '#111111';
export const INK_SECONDARY = '#4A4A45';
export const INK_MUTED = '#686862';
export const GRID_HAIRLINE = '#F1F1EC';
export const RULE_SUBTLE = '#E8E8E2';
export const AXIS_STRONG = '#111111';
export const ACCENT = '#B8321A';
export const ACCENT_SOFT = '#FAF1EF';
export const BAR_NEUTRAL = '#C9C9C3';
export const BAR_CONTRAST = '#73736D';

// Dark architectural anchor block inverse tokens (high contrast on #111111)
export const INVERSE_TEXT = '#FFFFFF';
export const INVERSE_MUTED = '#D4D4CE';
export const INVERSE_ACCENT = '#E87A64';
export const INVERSE_ACCENT_SOFT = '#E6B3A8';
export const INVERSE_RULE = 'rgba(255,255,255,0.16)';

// Semantic aliases aligned to unified Swiss Editorial tokens
export const PANEL = SURFACE;
export const TINT = SURFACE_SUBTLE;
export const INK_SOFT = INK_SECONDARY;
export const MUTED = INK_MUTED;
export const LINE = RULE_SUBTLE;
export const LINE_STRONG = AXIS_STRONG;

export const SWISS_PALETTE = Object.freeze({
  paper: PAPER,
  surface: SURFACE,
  surfaceSubtle: SURFACE_SUBTLE,
  ink: INK,
  inkSecondary: INK_SECONDARY,
  inkMuted: INK_MUTED,
  gridHairline: GRID_HAIRLINE,
  ruleSubtle: RULE_SUBTLE,
  axisStrong: AXIS_STRONG,
  accent: ACCENT,
  accentSoft: ACCENT_SOFT,
  barNeutral: BAR_NEUTRAL,
  barContrast: BAR_CONTRAST,
  dark: INK,
  soft: ACCENT_SOFT,
});

export function escXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Deterministic short SVG element ID (prevents cross-SVG `<defs>` ID collisions
 * while keeping rendered HTML 100% byte-deterministic for SHA-256 parity checks).
 */
export function makeDeterministicId(prefix, seed) {
  const safePrefix = String(prefix || 'svg').replace(/[^A-Za-z0-9_-]+/g, '-');
  const hash = crypto
    .createHash('sha256')
    .update(typeof seed === 'string' ? seed : JSON.stringify(seed ?? ''))
    .digest('hex')
    .slice(0, 10);
  return `${safePrefix}-${hash}`;
}

// ============================================================================
// Thin Swiss Editorial SVG Architectural Primitives (0px sharp geometry)
// ============================================================================

export function svgRule({
  x1,
  y1,
  x2,
  y2,
  stroke = RULE_SUBTLE,
  width = 1,
  dashed = '',
}) {
  const dashAttr = dashed ? ` stroke-dasharray="${dashed}"` : '';
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${width}"${dashAttr}/>`;
}

export function svgBlock({
  x,
  y,
  width,
  height,
  fill = SURFACE,
  stroke = '',
  strokeWidth = 1,
  dashed = '',
}) {
  const strokeAttr = stroke ? ` stroke="${stroke}" stroke-width="${strokeWidth}"` : '';
  const dashAttr = dashed ? ` stroke-dasharray="${dashed}"` : '';
  return `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}"${strokeAttr}${dashAttr}/>`;
}

export function svgText({
  x,
  y,
  text,
  size = 12,
  weight = '400',
  fill = INK,
  anchor = 'start',
  family = FONT_SANS,
  letterSpacing = null,
  transform = null,
  opacity = null,
}) {
  const attrs = [
    `x="${x}"`,
    `y="${y}"`,
    `font-family='${family}'`,
    `font-size="${size}"`,
    `font-weight="${weight}"`,
    `fill="${fill}"`,
  ];
  if (anchor && anchor !== 'start') attrs.push(`text-anchor="${anchor}"`);
  if (letterSpacing) attrs.push(`letter-spacing="${letterSpacing}"`);
  if (transform) attrs.push(`transform="${transform}"`);
  if (opacity !== null && opacity !== undefined) attrs.push(`fill-opacity="${opacity}"`);
  return `<text ${attrs.join(' ')}>${escXml(text)}</text>`;
}

export function wrapMethodSvg({
  diagramId,
  width,
  height,
  ariaLabel,
  title = ariaLabel,
  attrs = {},
  defs = '',
  body = '',
}) {
  const extraAttrs = Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => ` ${k}="${escXml(v)}"`)
    .join('');
  const defsBlock = defs ? `\n    <defs>${defs}</defs>` : '';
  return `<svg class="method-svg" data-diagram="${escXml(diagramId)}"${extraAttrs} viewBox="0 0 ${width} ${height}" role="img" aria-label="${escXml(ariaLabel)}">
    <title>${escXml(title)}</title>${defsBlock}
    ${body}
  </svg>`;
}

// ============================================================================
// Deterministic CJK-Aware Text Measurement & Wrapping
// ============================================================================

function isFullWidthCode(code) {
  return (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xffef) ||
    (code >= 0x3000 && code <= 0x303f) ||
    code === 0x2014 ||
    code === 0x201c ||
    code === 0x201d
  );
}

export function measureCharUnits(ch) {
  const code = ch.charCodeAt(0);
  if (isFullWidthCode(code)) return 1.08; // PingFang SC +8~10% safety calibration
  if (code >= 65 && code <= 90) return 0.68;
  if ((code >= 97 && code <= 122) || (code >= 48 && code <= 57)) return 0.58;
  if (' .,:;!|/\'()-·'.includes(ch)) return 0.34;
  return 0.64;
}

export function estimateTextWidth(text, fontSize = 13) {
  let units = 0;
  for (const ch of String(text ?? '')) {
    units += measureCharUnits(ch);
  }
  return Math.ceil(units * fontSize);
}

const NO_LINE_START_RE = /^[，。、；：！？）》」』】…,.!?;:)\]}]/;

/**
 * CJK-aware line wrapper with deterministic width budget, kinsoku-lite punctuation
 * guard (no orphan leading punctuation), and clean ellipsis truncation.
 */
export function wrapSvgLines(text, maxWidthPx, fontSize = 13, maxLines = 3) {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];

  const lines = [];
  let current = '';
  let currentW = 0;
  const chars = [...cleaned];

  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const chW = measureCharUnits(ch) * fontSize;
    if (current && currentW + chW > maxWidthPx) {
      if (NO_LINE_START_RE.test(ch)) {
        current += ch;
        lines.push(current.trimEnd());
        current = '';
        currentW = 0;
      } else {
        const lastSpace = current.lastIndexOf(' ');
        const isAsciiChar = ch.charCodeAt(0) < 128 && ch !== ' ';
        if (isAsciiChar && lastSpace > 0 && current.length - lastSpace <= 16) {
          const head = current.slice(0, lastSpace).trimEnd();
          const tail = current.slice(lastSpace + 1);
          lines.push(head);
          current = tail + ch;
          currentW = estimateTextWidth(current, fontSize);
        } else {
          lines.push(current.trimEnd());
          current = ch === ' ' ? '' : ch;
          currentW = ch === ' ' ? 0 : chW;
        }
      }
      if (lines.length === maxLines) {
        if (current.trim() || i < chars.length - 1) {
          let last = lines[maxLines - 1];
          while (last.length > 1 && estimateTextWidth(`${last}…`, fontSize) > maxWidthPx) {
            last = last.slice(0, -1);
          }
          lines[maxLines - 1] = `${last.trimEnd()}…`;
        }
        return lines;
      }
    } else {
      current += ch;
      currentW += chW;
    }
  }

  if (current.trim()) {
    lines.push(current.trimEnd());
  }
  return lines.length ? lines.slice(0, maxLines) : [''];
}

export function renderSvgTextLines({
  x,
  topY,
  lines,
  fontSize = 13,
  lineHeight = 1.46,
  fill = INK,
  fontWeight = '400',
  anchor = 'start',
  fontFamily = FONT_SANS,
  letterSpacing = null,
}) {
  const safeLines = Array.isArray(lines) && lines.length ? lines : [''];
  const step = Math.round(fontSize * lineHeight * 10) / 10;
  const baseY = Math.round((topY + fontSize * 0.88) * 10) / 10;
  const lsAttr = letterSpacing ? ` letter-spacing="${letterSpacing}"` : '';
  const tspans = safeLines
    .map((line, idx) => {
      const y = Math.round((baseY + idx * step) * 10) / 10;
      return `<tspan x="${x}" y="${y}">${escXml(line)}</tspan>`;
    })
    .join('');
  return `<text font-family='${fontFamily}' font-size="${fontSize}" font-weight="${fontWeight}" fill="${fill}" text-anchor="${anchor}"${lsAttr}>${tspans}</text>`;
}

export function linesHeight(lines, fontSize = 13, lineHeight = 1.46) {
  const count = Math.max(1, (lines ?? []).length);
  return Math.ceil((count - 1) * fontSize * lineHeight + fontSize * 1.15);
}

/**
 * Swiss Editorial direct-labeled horizontal SVG bar chart.
 * Strictly renders numbers already present in metrics-ledger.json (`report_tokens` or exact ratios),
 * highlighting the true maximum value(s) in deep print vermilion `#B8321A`.
 */
export function renderHorizontalBarChartSvg({
  metrics,
  accentColor = ACCENT,
  ariaLabel = '编码主题频次分布图',
  diagramId = 'inductive-frequency-bars',
}) {
  if (!Array.isArray(metrics) || metrics.length === 0) return '';

  const width = 860;
  const padX = 10;
  const headerY = 18;
  const ruleY = 28;
  const padTop = 36;
  const padBottom = 16;
  const labelFontSize = 12.5;
  const valFontSize = 12.5;

  const prepared = metrics.map((m) => {
    const isRatio = m.kind !== 'scalar' && Number(m.denominator) > 0;
    const pct = isRatio ? Math.round((m.numerator / m.denominator) * 1000) / 10 : Number(m.value) || 0;
    const pctStr = Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
    const directLabel = Array.isArray(m.report_tokens) && m.report_tokens.length
      ? m.report_tokens.join(' · ')
      : isRatio
        ? `${pctStr} · ${m.numerator}/${m.denominator}`
        : `${m.value}${m.unit ?? ''}`;
    const labelLines = wrapSvgLines(m.label, 210, labelFontSize, 2);
    const labelW = Math.max(...labelLines.map((l) => estimateTextWidth(l, labelFontSize)));
    const valW = estimateTextWidth(directLabel, valFontSize);
    return { m, isRatio, pct, directLabel, labelLines, labelW, valW };
  });

  const leftColW = Math.min(226, Math.max(146, Math.max(...prepared.map((p) => p.labelW)) + 18));
  const rightColW = Math.min(248, Math.max(120, Math.max(...prepared.map((p) => p.valW)) + 22));
  const barX = padX + leftColW;
  const barMaxW = Math.max(240, width - barX - rightColW - padX);
  const rawMax = Math.max(...prepared.map((p) => Math.max(p.pct, 0)));
  const maxVal = Math.max(1, rawMax);
  const allRatio = prepared.every((p) => p.isRatio);
  const scaleMax = allRatio ? (maxVal > 60 ? 100 : Math.max(50, Math.ceil(maxVal / 10) * 10)) : maxVal;

  let curY = padTop;
  const rowSvgs = [];

  prepared.forEach((item, idx) => {
    const isMax = rawMax > 0 && Math.abs(item.pct - rawMax) < 1e-9;
    const isTwoLine = item.labelLines.length > 1;
    const rowH = isTwoLine ? 52 : 42;
    const barH = 18;
    const barY = curY + Math.round((rowH - barH) / 2);
    const barW = Math.max(6, Math.round((Math.max(0, item.pct) / scaleMax) * barMaxW));
    const fill = isMax ? accentColor : BAR_NEUTRAL;

    const labelTopY = isTwoLine ? curY + 7 : curY + 13;
    const labelSvg = renderSvgTextLines({
      x: barX - 14,
      topY: labelTopY,
      lines: item.labelLines,
      fontSize: labelFontSize,
      lineHeight: 1.32,
      fill: isMax ? INK : INK_SECONDARY,
      fontWeight: isMax ? '700' : '500',
      anchor: 'end',
    });

    const valY = barY + 13.5;
    const sepY = curY + rowH;

    rowSvgs.push(`<g>
      ${labelSvg}
      ${svgBlock({ x: barX, y: barY, width: barW, height: barH, fill })}
      ${svgText({
        x: barX + barW + 10,
        y: valY,
        text: item.directLabel,
        size: valFontSize,
        weight: isMax ? '800' : '600',
        fill: isMax ? accentColor : INK_SECONDARY,
        family: FONT_SANS,
      })}
      ${idx < prepared.length - 1 ? svgRule({ x1: padX, y1: sepY, x2: width - padX, y2: sepY, stroke: GRID_HAIRLINE, width: 1 }) : ''}
    </g>`);

    curY += rowH;
  });

  const totalH = curY + padBottom;
  const body = [
    svgText({ x: barX - 14, y: headerY, text: '主题编码', size: 11.5, weight: '700', fill: INK_MUTED, anchor: 'end' }),
    svgText({ x: barX, y: headerY, text: '频次与占比', size: 11.5, weight: '700', fill: INK }),
    svgText({ x: width - padX, y: headerY, text: '■ 深朱红：最高频核心主题', size: 11.5, weight: '700', fill: accentColor, anchor: 'end' }),
    svgRule({ x1: padX, y1: ruleY, x2: width - padX, y2: ruleY, stroke: AXIS_STRONG, width: 1.5 }),
    svgRule({ x1: barX, y1: ruleY, x2: barX, y2: curY, stroke: AXIS_STRONG, width: 1.5 }),
    ...rowSvgs,
    svgRule({ x1: padX, y1: curY, x2: width - padX, y2: curY, stroke: RULE_SUBTLE, width: 1 }),
  ].join('\n    ');

  return wrapMethodSvg({
    diagramId,
    width,
    height: totalH,
    ariaLabel,
    body,
  });
}

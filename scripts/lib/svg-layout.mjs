/**
 * Deterministic CJK-aware SVG typography, adaptive layout geometry,
 * method monochrome+single-matte-accent palette, and shared FT/Economist
 * direct-labeled horizontal frequency bar chart for planners-quali-box.
 */

export const FONT_SANS = '"PingFang SC","Noto Sans CJK SC","Hiragino Sans GB",system-ui,sans-serif';
export const FONT_SERIF = '"Songti SC","Noto Serif CJK SC","STSong",Georgia,serif';
export const FONT_MONO = 'ui-monospace,SFMono-Regular,Menlo,monospace';

export const PAPER = '#F5F2EB';
export const PANEL = '#FDFCF9';
export const TINT = '#F2EFE7';
export const INK = '#171816';
export const INK_SOFT = '#3A3D38';
export const MUTED = '#656861';
export const LINE = '#D6D2C7';
export const LINE_STRONG = '#B9B4A6';

export const METHOD_PALETTE = {
  ogilvy: { accent: '#8C3F30', soft: '#F6ECE8', dark: '#5D261C' },
  needscope: { accent: '#2E4A68', soft: '#EAEFF4', dark: '#1E3348' },
  gwtb: { accent: '#244763', soft: '#E9EFF4', dark: '#173146' },
  tbwa: { accent: '#8A6320', soft: '#F4EEE1', dark: '#1B1C19' },
  'levi-strauss': { accent: '#2B5B5E', soft: '#E8F0F0', dark: '#1C3F42' },
  'jobs-value-chain': { accent: '#2D5A47', soft: '#E9F1ED', dark: '#1C3C2F' },
  'brand-relationship': { accent: '#743949', soft: '#F4EAEB', dark: '#4D232F' },
  'brand-community': { accent: '#2F506B', soft: '#EAF0F5', dark: '#1E364A' },
  'inductive-thematic': { accent: '#2F4F66', soft: '#EAEFF3', dark: '#1F3647' },
};

export function getMethodPalette(method) {
  return METHOD_PALETTE[method] ?? METHOD_PALETTE['inductive-thematic'];
}

export function escXml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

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
      // Never start the next line with closing/mid punctuation (kinsoku-lite)
      if (NO_LINE_START_RE.test(ch)) {
        current += ch;
        lines.push(current.trimEnd());
        current = '';
        currentW = 0;
      } else {
        // Avoid breaking inside an ASCII word if we can split at the last space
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
 * Shared FT/Economist-grade direct-labeled horizontal SVG bar chart.
 * Strictly renders numbers already present in metrics-ledger.json (`report_tokens` or exact ratios).
 */
export function renderHorizontalBarChartSvg({
  metrics,
  accentColor = '#2F4F66',
  ariaLabel = '编码主题频次分布图',
  diagramId = 'inductive-frequency-bars',
}) {
  if (!Array.isArray(metrics) || metrics.length === 0) return '';

  const width = 860;
  const padX = 18;
  const padTop = 26;
  const padBottom = 18;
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

  const leftColW = Math.min(224, Math.max(146, Math.max(...prepared.map((p) => p.labelW)) + 18));
  const rightColW = Math.min(240, Math.max(114, Math.max(...prepared.map((p) => p.valW)) + 20));
  const barX = padX + leftColW;
  const barMaxW = Math.max(240, width - barX - rightColW - padX);
  const maxVal = Math.max(
    1,
    ...prepared.map((p) => (p.isRatio ? Math.max(p.pct, 0) : Math.max(p.pct, 0))),
  );
  // Keep ratio scale sensible (cap domain cleanly at max(maxVal, 60) or 100 so bars stay proportionate)
  const allRatio = prepared.every((p) => p.isRatio);
  const scaleMax = allRatio ? (maxVal > 60 ? 100 : Math.max(50, Math.ceil(maxVal / 10) * 10)) : maxVal;

  let curY = padTop;
  const rowSvgs = [];

  prepared.forEach((item, idx) => {
    const isTwoLine = item.labelLines.length > 1;
    const rowH = isTwoLine ? 52 : 40;
    const barH = 20;
    const barY = curY + Math.round((rowH - barH) / 2);
    const barW = Math.max(6, Math.round((Math.max(0, item.pct) / scaleMax) * barMaxW));
    const fill = idx === 0 ? accentColor : '#7B8286';

    const labelTopY = isTwoLine ? curY + 7 : curY + 12;
    const labelSvg = renderSvgTextLines({
      x: barX - 12,
      topY: labelTopY,
      lines: item.labelLines,
      fontSize: labelFontSize,
      lineHeight: 1.32,
      fill: idx === 0 ? INK : INK_SOFT,
      fontWeight: idx === 0 ? '600' : '400',
      anchor: 'end',
    });

    const valY = barY + 14.5;
    const sepY = curY + rowH;

    rowSvgs.push(`<g>
      ${labelSvg}
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="3" fill="${fill}"/>
      <text x="${barX + barW + 10}" y="${valY}" font-family='${FONT_MONO}' font-size="${valFontSize}" font-weight="${idx === 0 ? '700' : '600'}" fill="${idx === 0 ? INK : INK_SOFT}">${escXml(item.directLabel)}</text>
      ${idx < prepared.length - 1 ? `<line x1="${padX}" y1="${sepY}" x2="${width - padX}" y2="${sepY}" stroke="#ECE8DD" stroke-width="1"/>` : ''}
    </g>`);

    curY += rowH;
  });

  const totalH = curY + padBottom;
  const headerSvg = `<text x="${barX}" y="14" font-family='${FONT_MONO}' font-size="11.5" font-weight="600" fill="${MUTED}" letter-spacing="0.06em">DIRECT-LABELED CODED FREQUENCY</text>`;
  const axisLine = `<line x1="${barX}" y1="${padTop - 2}" x2="${barX}" y2="${curY}" stroke="${LINE_STRONG}" stroke-width="1.2"/>`;

  return `<svg class="method-svg" data-diagram="${escXml(diagramId)}" viewBox="0 0 ${width} ${totalH}" role="img" aria-label="${escXml(ariaLabel)}">
    <title>${escXml(ariaLabel)}</title>
    ${headerSvg}
    ${axisLine}
    ${rowSvgs.join('\n    ')}
  </svg>`;
}

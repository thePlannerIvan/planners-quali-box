/**
 * ADR-0019 Sibling Sync Pair [report-assembly]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/report-assembly.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/report-assembly.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 *
 * Local single-file HTML report assembly and offline contract validation.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const CANONICAL_WATERMARK = '阿祖不看 TVC · demyth.info';

export const EXTERNAL_DEPENDENCY_RULES = [
  [/<script[^>]+src\s*=/i, 'external_script', '报告里有外部脚本'],
  [/<link[^>]+rel\s*=\s*["']?stylesheet/i, 'external_stylesheet', '报告里有外部样式表'],
  [/@import\s+(?:url\()?["']?https?:/i, 'css_import', 'CSS 里有外部 @import'],
  [/url\(\s*["']?https?:/i, 'css_url', 'CSS 里有外部 url()'],
  [/<iframe[^>]+src\s*=\s*["']?https?:/i, 'external_iframe', '报告里有外部 iframe'],
];

const UNRESOLVED_PLACEHOLDER_RE = /\{\{[A-Z0-9_]+\}\}/g;
const TEMPLATE_SLOT_RE = /\{\{([A-Z0-9_]+)\}\}/g;

function countRegexMatches(text, re) {
  const counts = new Map();
  for (const m of String(text ?? '').matchAll(re)) {
    counts.set(m[0], (counts.get(m[0]) ?? 0) + 1);
  }
  return counts;
}

function appendFallbackWatermark(html, mark) {
  const tag = `<div class="personal-watermark" aria-label="作者水印" style="position:fixed;right:16px;bottom:12px;z-index:80;font:700 10px/1 ui-monospace,monospace;opacity:.6;pointer-events:none">${mark}</div>`;
  const bodyCloseIdx = html.lastIndexOf('</body>');
  return bodyCloseIdx >= 0
    ? `${html.slice(0, bodyCloseIdx)}${tag}\n${html.slice(bodyCloseIdx)}`
    : `${html}\n${tag}\n`;
}

/**
 * Inject the canonical watermark into {{WATERMARK}} slots or append a fixed fallback badge.
 */
export function injectWatermark(html, watermark = CANONICAL_WATERMARK) {
  const mark = String(watermark ?? '').trim();
  if (!mark) return html;
  if (html.includes('{{WATERMARK}}')) {
    return html.replaceAll('{{WATERMARK}}', () => mark);
  }
  if (!html.includes(mark)) {
    return appendFallbackWatermark(html, mark);
  }
  return html;
}

/**
 * Assemble a self-contained HTML report in a SINGLE pass over `frameHtml` so user-supplied
 * content/placeholder values containing `{{WATERMARK}}` or `{{FOO}}` are NEVER re-substituted
 * or mistaken for unresolved template slots, and `placeholders.WATERMARK` can NEVER blank out
 * or override the report watermark.
 */
export function assembleReport({
  frameHtml,
  styleCss = '',
  contentHtml = '',
  placeholders = {},
  watermark = CANONICAL_WATERMARK,
  allowExternal = false,
  outPath = null,
}) {
  const normalizedWatermark = String(watermark ?? CANONICAL_WATERMARK).trim();
  const slotMap = new Map();
  for (const [key, value] of Object.entries(placeholders ?? {})) {
    if (key === 'WATERMARK') continue;
    slotMap.set(key, String(value ?? ''));
  }
  slotMap.set('REPORT_STYLE', String(styleCss ?? ''));
  slotMap.set('REPORT_CONTENT', String(contentHtml ?? ''));
  slotMap.set('WATERMARK', normalizedWatermark);

  const frame = String(frameHtml ?? '');
  const unresolvedSet = new Set();
  let watermarkReplacedInFrame = false;
  let html = frame.replace(TEMPLATE_SLOT_RE, (full, key) => {
    if (!slotMap.has(key)) {
      unresolvedSet.add(full);
      return full;
    }
    if (key === 'WATERMARK') watermarkReplacedInFrame = true;
    return slotMap.get(key);
  });

  if (normalizedWatermark && !watermarkReplacedInFrame && !html.includes(normalizedWatermark)) {
    html = appendFallbackWatermark(html, normalizedWatermark);
  }

  const externals = EXTERNAL_DEPENDENCY_RULES
    .filter(([pattern]) => pattern.test(html))
    .map(([, code, message]) => ({ code, message }));
  if (externals.length && !allowExternal) {
    return {
      valid: false,
      error: 'external_dependency',
      externals,
      written: false,
      html,
    };
  }

  const unresolved = [...unresolvedSet];
  if (unresolved.length) {
    return {
      valid: false,
      error: 'unresolved_placeholders',
      unresolved,
      written: false,
      html,
    };
  }

  let resolvedOut = null;
  if (outPath) {
    resolvedOut = resolve(outPath);
    mkdirSync(dirname(resolvedOut), { recursive: true });
    writeFileSync(resolvedOut, html, 'utf8');
  }

  return {
    valid: true,
    out: resolvedOut,
    bytes: Buffer.byteLength(html),
    watermark: normalizedWatermark,
    written: Boolean(resolvedOut),
    html,
  };
}

/**
 * Validate the offline single-file HTML report contract (dependencies, placeholders, watermark, print CSS, markers).
 */
export function validateReportHtml(html, {
  watermark = CANONICAL_WATERMARK,
  requires = [],
  path = null,
  allowedPlaceholderCounts = null,
} = {}) {
  const source = String(html ?? '');
  const errors = [];
  const warnings = [];
  const err = (code, message) => errors.push({ code, message });
  const warn = (code, message) => warnings.push({ code, message });

  for (const [pattern, code, message] of EXTERNAL_DEPENDENCY_RULES) {
    if (pattern.test(source)) err(code, message);
  }

  const actualCounts = countRegexMatches(source, UNRESOLVED_PLACEHOLDER_RE);
  const unresolved = [];
  for (const [token, count] of actualCounts) {
    const allowed = allowedPlaceholderCounts instanceof Map ? (allowedPlaceholderCounts.get(token) ?? 0) : 0;
    if (count > allowed) unresolved.push(token);
  }
  if (unresolved.length) {
    err('unresolved_placeholders', `还有未解析的占位符：${unresolved.join(' ')}`);
  }

  const mark = String(watermark ?? '').trim();
  const hasWatermark = mark ? source.includes(mark) : false;
  if (!hasWatermark) {
    err('missing_watermark', `报告里没有署名水印（应包含「${mark || '（未配置）'}」）`);
  }

  if (!/@media\s+print/i.test(source)) {
    err('missing_print_style', '报告没有打印样式（@media print）');
  }

  for (const marker of requires ?? []) {
    if (!source.includes(marker)) {
      err('missing_required_marker', `报告缺少必需标记：${marker}`);
    }
  }

  if (source.length < 800) {
    warn('suspiciously_small', `报告只有 ${source.length} 字节，可能是空壳`);
  }

  const valid = errors.length === 0;
  return {
    valid,
    errors,
    warnings,
    checked: {
      ...(path ? { path } : {}),
      bytes: Buffer.byteLength(source),
      watermark: hasWatermark,
      requires: (requires ?? []).length,
    },
  };
}

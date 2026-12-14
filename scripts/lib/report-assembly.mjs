/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/report-assembly.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [report-assembly]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/report-assembly.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/report-assembly.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * Local single-file HTML report assembly, raw-HTML injection guard, and offline contract validation.
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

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

export function isWellFormedHtmlDocument(html) {
  const source = String(html ?? '');
  if (!source.trim() || source.includes('\0')) return false;
  return /<html[\s>]/i.test(source) && /<\/body>/i.test(source) && /<\/html>\s*$/i.test(source);
}

/**
 * Assert that a written report file on disk exists, has byte size > 0, and satisfies
 * minimal format structure (`html` closing tags or non-blank `markdown`).
 */
export function assertWrittenReportArtifact(filePath, format = 'html') {
  if (!filePath) {
    throw new Error(`Missing target path for ${format} report artifact`);
  }
  const resolved = resolve(filePath);
  if (!existsSync(resolved)) {
    throw new Error(`Rendered ${format} artifact does not exist on disk: ${resolved}`);
  }
  const st = statSync(resolved);
  if (!st.isFile()) {
    throw new Error(`Rendered ${format} artifact path is not a regular file: ${resolved}`);
  }
  if (st.size <= 0) {
    throw new Error(`Rendered ${format} artifact is empty (0 bytes): ${resolved}`);
  }
  const raw = readFileSync(resolved, 'utf8');
  if (raw.includes('\0')) {
    throw new Error(`Rendered ${format} artifact is unparseable (contains null bytes): ${resolved}`);
  }
  const normalizedFormat = String(format ?? '').toLowerCase();
  if (normalizedFormat === 'html') {
    if (!isWellFormedHtmlDocument(raw)) {
      throw new Error(`Rendered HTML artifact is malformed or missing closing </body></html> tags: ${resolved}`);
    }
  } else if (normalizedFormat === 'markdown' || normalizedFormat === 'md') {
    if (!raw.trim()) {
      throw new Error(`Rendered Markdown artifact is blank (whitespace-only): ${resolved}`);
    }
  } else {
    throw new Error(`Unsupported report artifact format: ${format}`);
  }
  return { path: resolved, bytes: st.size };
}

/**
 * Atomically write and verify a report artifact (`html` or `markdown`), guaranteeing
 * that an empty/1-byte/malformed output never overwrites a pre-existing good file.
 */
export function writeVerifiedReportArtifact(filePath, content, format = 'html') {
  const resolved = resolve(filePath);
  const dir = dirname(resolved);
  mkdirSync(dir, { recursive: true });
  const tmpPath = join(dir, `.${basename(resolved)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  let renamed = false;
  try {
    writeFileSync(tmpPath, String(content ?? ''), 'utf8');
    assertWrittenReportArtifact(tmpPath, format);
    renameSync(tmpPath, resolved);
    renamed = true;
    return assertWrittenReportArtifact(resolved, format);
  } finally {
    if (!renamed && existsSync(tmpPath)) {
      try { unlinkSync(tmpPath); } catch { /* ignore cleanup error */ }
    }
  }
}

/**
 * Stage, verify, and atomically commit a paired HTML + optional Markdown report together
 * so a failure in either artifact never partially overwrites the other on disk.
 */
export function writeVerifiedReportPair({ htmlPath, htmlContent, mdPath = null, mdContent = null }) {
  const staged = [];
  try {
    const stageOne = (targetPath, content, format) => {
      const resolved = resolve(targetPath);
      const dir = dirname(resolved);
      mkdirSync(dir, { recursive: true });
      const tmpPath = join(dir, `.${basename(resolved)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
      writeFileSync(tmpPath, String(content ?? ''), 'utf8');
      assertWrittenReportArtifact(tmpPath, format);
      staged.push({ tmpPath, resolved, format, renamed: false });
    };
    stageOne(htmlPath, htmlContent, 'html');
    if (mdPath) {
      stageOne(mdPath, mdContent, 'markdown');
    }
    for (const item of staged) {
      renameSync(item.tmpPath, item.resolved);
      item.renamed = true;
    }
    const htmlReceipt = assertWrittenReportArtifact(staged[0].resolved, 'html');
    const mdReceipt = staged[1] ? assertWrittenReportArtifact(staged[1].resolved, 'markdown') : null;
    return { html: htmlReceipt, markdown: mdReceipt };
  } finally {
    for (const item of staged) {
      if (!item.renamed && existsSync(item.tmpPath)) {
        try { unlinkSync(item.tmpPath); } catch { /* ignore cleanup error */ }
      }
    }
  }
}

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
    if (!isWellFormedHtmlDocument(html)) {
      return {
        valid: false,
        error: 'malformed_html_structure',
        written: false,
        html,
      };
    }
    resolvedOut = writeVerifiedReportArtifact(outPath, html, 'html').path;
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

  if (!isWellFormedHtmlDocument(source)) {
    err('malformed_html_structure', '报告为空或缺少闭合文档结构（需包含 <html>…</body></html>）');
  }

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

/**
 * Detect raw HTML/SVG tags embedded in structured JSON text fields (e.g. `<div>`, `<p>`, `<script>`, `<br/>`, `</span>`).
 * Plain mathematical/arrow/placeholder prose (`n < 50`, `A < B`, `对比 <BrandA> 与 <BrandB>`) is never flagged.
 */
const KNOWN_HTML_TAGS = [
  'a', 'abbr', 'address', 'applet', 'area', 'article', 'aside', 'audio',
  'b', 'base', 'bdi', 'bdo', 'blink', 'blockquote', 'body', 'br', 'button',
  'canvas', 'caption', 'center', 'circle', 'cite', 'code', 'col', 'colgroup',
  'data', 'datalist', 'dd', 'defs', 'del', 'details', 'dfn', 'dialog', 'div', 'dl', 'dt',
  'ellipse', 'em', 'embed',
  'fieldset', 'figcaption', 'figure', 'font', 'footer', 'foreignobject', 'form', 'frame', 'frameset',
  'g', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup', 'hr', 'html',
  'i', 'iframe', 'img', 'input', 'ins',
  'kbd',
  'label', 'legend', 'li', 'line', 'lineargradient', 'link',
  'main', 'map', 'mark', 'marquee', 'math', 'menu', 'meta', 'meter',
  'nav', 'noscript',
  'object', 'ol', 'optgroup', 'option', 'output',
  'p', 'param', 'path', 'picture', 'polygon', 'polyline', 'pre', 'progress',
  'q',
  'radialgradient', 'rect', 'rp', 'rt', 'ruby',
  's', 'samp', 'script', 'search', 'section', 'select', 'slot', 'small', 'source', 'span', 'stop', 'strong', 'style', 'sub', 'summary', 'sup', 'svg',
  'table', 'tbody', 'td', 'template', 'text', 'textarea', 'tfoot', 'th', 'thead', 'time', 'title', 'tr', 'track', 'tspan',
  'u', 'ul', 'use',
  'var', 'video',
  'wbr',
].join('|');

const RAW_HTML_TAG_RE = new RegExp(
  `<\\/?(?:${KNOWN_HTML_TAGS})(?=[\\s/>])[^<>]*>|<!--[\\s\\S]*?-->`,
  'i',
);

export function findRawHtmlInObject(node, at = '$', hits = []) {
  if (typeof node === 'string') {
    const match = node.match(RAW_HTML_TAG_RE);
    if (match) {
      hits.push({ path: at, tag: match[0].slice(0, 60) });
    }
    return hits;
  }
  if (Array.isArray(node)) {
    node.forEach((item, idx) => findRawHtmlInObject(item, `${at}[${idx}]`, hits));
    return hits;
  }
  if (node && typeof node === 'object') {
    for (const [key, val] of Object.entries(node)) {
      findRawHtmlInObject(val, `${at}.${key}`, hits);
    }
  }
  return hits;
}

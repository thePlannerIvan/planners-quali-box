/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/delimited-parser.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [delimited-parser]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/delimited-parser.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/delimited-parser.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * RFC-4180 分隔文本（CSV / TSV）零依赖解析内核。
 *
 * 纪律：
 * - 支持引号内嵌换行（LF / CRLF / CR）、双引号转义（""）与首列 UTF-8 BOM；
 * - 仅在字段起始位置进入引号状态，避免字段中段寸号（如 15" MacBook Pro）破坏解析；
 * - 遇到未闭合引号立即报错阻断，绝不静默吞并后续逻辑记录。
 */

export function tokenizeDelimited(text, delimiter = ',', { onUnclosedQuote = null } = {}) {
  const physicalLines = text.length === 0 ? 0 : text.split(/\r\n|\n|\r/).length;
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let atFieldStart = true;
  let quoteStartRow = 1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && atFieldStart) {
      quoted = true;
      atFieldStart = false;
      quoteStartRow = rows.length + 1;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
      atFieldStart = true;
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      atFieldStart = true;
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      atFieldStart = true;
    } else {
      cell += ch;
      atFieldStart = false;
    }
  }

  if (quoted) {
    if (typeof onUnclosedQuote === 'function') {
      onUnclosedQuote(quoteStartRow);
    }
    throw new Error(`Malformed delimited input: unclosed quoted field (starting at logical row ${quoteStartRow}).`);
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return { rows, physicalLines };
}

export function parseDelimitedRaw(text, delimiter = ',') {
  const { rows } = tokenizeDelimited(text, delimiter);
  while (rows.length && rows.at(-1).every((v) => v === '')) rows.pop();
  return rows;
}

export function buildUniqueHeaders(rawHeaders, { emptyPrefix = 'column_', separator = '__' } = {}) {
  const seen = new Map();
  return rawHeaders.map((cell, i) => {
    const stripped = i === 0 ? String(cell ?? '').replace(/^\uFEFF/, '') : String(cell ?? '');
    const base = stripped.trim() || `${emptyPrefix}${i + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base}${separator}${count}`;
  });
}

export function parseDelimitedTable(text, delimiter = ',', options = {}) {
  const rawRows = parseDelimitedRaw(text, delimiter);
  if (!rawRows.length) return [];
  let headerRow = 1;
  if (options.headerRow !== undefined && options.headerRow !== null && options.headerRow !== 'auto') {
    const num = Number(options.headerRow);
    if (!Number.isInteger(num) || num < 1) {
      throw new Error(`Requested header_row ${options.headerRow} must be a 1-based integer >= 1 (top row is 1).`);
    }
    headerRow = num;
  }
  const headerIdx = headerRow - 1;
  if (headerIdx < 0 || headerIdx >= rawRows.length) {
    throw new Error(`Requested 1-based header_row ${headerRow} out of range for delimited file (${rawRows.length} rows).`);
  }
  const headers = buildUniqueHeaders(rawRows[headerIdx]);
  return rawRows
    .slice(headerIdx + 1)
    .filter((values) => values.some((v) => String(v ?? '').trim() !== ''))
    .map((values) => Object.fromEntries(headers.map((h, i) => [h, values[i] ?? ''])));
}

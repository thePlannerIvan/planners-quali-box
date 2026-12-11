/**
 * ADR-0019 Sibling Sync Pair [json-hash]:
 *   - 00-system/planners-fact-check/scripts/lib/json-hash.mjs
 *   - 01-data-analysis/planners-quali-box/scripts/lib/json-hash.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/json-hash.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 *
 * 规范化 JSON（键排序、忽略 undefined 值、无空白）与分块 SHA-256 共享原语。
 */
import { createHash } from 'node:crypto';
import { closeSync, openSync, readSync } from 'node:fs';

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .filter((k) => value[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export const sha256 = (bufOrStr) => createHash('sha256').update(bufOrStr).digest('hex');

export function sha256File(filePath) {
  const hash = createHash('sha256');
  const buf = Buffer.allocUnsafe(65536);
  const fd = openSync(filePath, 'r');
  try {
    while (true) {
      const n = readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      hash.update(n === buf.length ? buf : buf.subarray(0, n));
    }
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}

export const computeIndexSha256 = (doc) => sha256(canonical({ ...doc, index_sha256: null }));

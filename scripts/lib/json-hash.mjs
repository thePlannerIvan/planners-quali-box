/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/json-hash.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [json-hash]:
 *   - 00-system/planners-fact-check/scripts/lib/json-hash.mjs
 *   - 01-data-analysis/planners-quali-box/scripts/lib/json-hash.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/json-hash.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * 规范化 JSON（键排序、忽略 undefined、无空白）、分块/流式 SHA-256 与 8KB 二进制文件头探针共享原语。
 */
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, openSync, readSync } from 'node:fs';
import { extname } from 'node:path';

/**
 * 规范化 JSON：键排序、无空白，用于可复算的 index_sha256 与 surface_sha256。
 */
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

/**
 * 流式 SHA-256（基于 fs.createReadStream），避免一次性把大文件读入内存。
 */
export function sha256FileStream(filePath) {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', rejectPromise);
    stream.on('end', () => resolvePromise(hash.digest('hex')));
  });
}

/**
 * 同步分块 SHA-256（64KB 缓冲循环），用于需要同步签名的场景。
 */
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

export const BINARY_EXTS = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tiff', '.ico',
  '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', '.rtf',
  '.zip', '.gz', '.tar', '.rar', '.7z', '.mp4', '.mov', '.mkv', '.avi', '.mp3', '.wav', '.m4a',
]);

/**
 * 仅读取文件头部前 8KB（默认 8192 字节）探测 NUL 字节，绝不整文件读盘。
 */
export function looksBinaryHeader(filePath, maxBytes = 8192) {
  if (BINARY_EXTS.has(extname(filePath).toLowerCase())) return true;
  const buf = Buffer.allocUnsafe(maxBytes);
  const fd = openSync(filePath, 'r');
  let bytesRead = 0;
  try {
    bytesRead = readSync(fd, buf, 0, maxBytes, 0);
  } finally {
    closeSync(fd);
  }
  return buf.subarray(0, bytesRead).includes(0);
}

export const isBlank = (v) => typeof v !== 'string' || v.trim() === '';
export const computeIndexSha256 = (doc) => sha256(canonical({ ...doc, index_sha256: null }));
export const computeSurfaceSha256 = (doc) => sha256(canonical({ ...doc, surface_sha256: null }));

export function isMarkdownPath(filePath) {
  const ext = extname(String(filePath || '')).toLowerCase();
  return ext === '.md' || ext === '.markdown';
}

/**
 * 标准纯净文档哈希口径：全库统一按文件原始字节计算 SHA-256（不再做历史锚点剥离）。
 */
export function hashArtifactBuffer(_filePath, rawBytes) {
  return sha256(rawBytes);
}

export function hashArtifactFile(filePath) {
  return sha256FileStream(filePath);
}

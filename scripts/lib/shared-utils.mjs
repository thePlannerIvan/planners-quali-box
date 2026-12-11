/**
 * planners-quali-box 跨模块共享基础工具（零外部依赖）。
 *
 * 统一由 ingest-core / quanti-ingest / quanti-metrics / check-core 复用，消除重复拷贝：
 * - 来源 ID、路径 Containment、嵌套路径读取与覆盖态判定；
 * - 商业数值解析（parseNumericValue）；
 * - planners-fact-check ledger 调用封装（runFactCheckLedger）；
 * - 统一千分位剥离与行内数字标记提取（stripThousands / INLINE_NUMBER_TOKEN_RE / addNumericTokensFromString）。
 */
import path from 'node:path';
import { cliFail } from './cli-args.mjs';
import { invokeFactCheck } from './fact-check-client.mjs';

export const SAFE_SOURCE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function isValidSourceId(id) {
  return typeof id === 'string' && SAFE_SOURCE_ID_RE.test(id) && !id.includes('..');
}

export function isSkippedCoverage(status) {
  return status === 'unread' || status === 'excluded';
}

export function cleanOptionalStr(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s === '' ? null : s;
}

export function isSubpath(childPath, parentPath) {
  const rel = path.relative(parentPath, childPath);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function getByPath(record, key) {
  if (!key || !record || typeof record !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(record, key)) return record[key];
  return String(key).split('.').reduce((value, part) => (
    value !== null && value !== undefined && typeof value === 'object' ? value[part] : undefined
  ), record);
}

export function hasColumnPath(record, key) {
  if (!key || !record || typeof record !== 'object') return false;
  if (Object.prototype.hasOwnProperty.call(record, key)) return true;
  const parts = String(key).split('.');
  let cur = record;
  for (let i = 0; i < parts.length; i += 1) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return false;
    if (!Object.prototype.hasOwnProperty.call(cur, parts[i])) return false;
    cur = cur[parts[i]];
  }
  return true;
}

export function parseNumericValue(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const text = String(raw).trim().replace(/[,，\s]/g, '');
  if (!text) return null;
  const magMatch = text.match(/^([+-]?\d+(?:\.\d+)?)(亿|万|千|w|k)$/i);
  if (magMatch) {
    const base = Number.parseFloat(magMatch[1]);
    const unit = magMatch[2].toLowerCase();
    const mult = unit === '亿' ? 1e8 : (unit === '万' || unit === 'w') ? 1e4 : (unit === '千' || unit === 'k') ? 1e3 : 1;
    const val = base * mult;
    return Number.isFinite(val) ? val : null;
  }
  if (/^[+-]?\d+(?:\.\d+)?$/.test(text)) {
    const val = Number.parseFloat(text);
    return Number.isFinite(val) ? val : null;
  }
  return null;
}

export async function runFactCheckLedger(factCheckCli, args, { input = undefined } = {}) {
  const res = await invokeFactCheck(['ledger', ...args], {
    cliPath: factCheckCli,
    stdin: input,
  });
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    cliFail(`planners-fact-check ledger ${args[0]} 失败：${detail}`, 1);
  }
  return res.stdout;
}

/**
 * 仅剥离 ASCII 千分位逗号（如 1,501 / 1,234,567.5），绝不误删中文全角逗号 `，`。
 */
export function stripThousands(s) {
  return String(s).replace(/(?<=\d),(?=\d{3}(?:,\d{3})*(?!\d))/g, '');
}

/**
 * 严格词边界的行内数字/比例/百分比标记正则：避免 `user5000` 或 `SKU8888` 泄漏白名单。
 */
export const INLINE_NUMBER_TOKEN_RE = /(?<![A-Za-z_\d.])(?:\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?[%％]?)(?![A-Za-z_\d.])/g;

export function addNumericTokensFromString(str, outSet) {
  const s = stripThousands(String(str ?? ''));
  for (const m of s.matchAll(INLINE_NUMBER_TOKEN_RE)) {
    const cleaned = m[0].replace('％', '%').replace(/\s+/g, '');
    outSet.add(cleaned);
    if (cleaned.endsWith('%')) outSet.add(cleaned.slice(0, -1));
    if (cleaned.includes('/')) {
      for (const p of cleaned.split('/')) outSet.add(p);
    }
  }
}

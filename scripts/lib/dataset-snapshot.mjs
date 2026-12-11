/**
 * 不可变分析底表（Analysis Dataset: `analysis-dataset.jsonl`）快照契约模块（零外部依赖）。
 *
 * 职责：
 * - 优先解析 `analysis-dataset.jsonl`，同时对存量 `coded-corpus.jsonl` 保持透明只读向后兼容；
 * - 强制校验跨箱唯一主键 `record_id` 及全部不可变原始列（含 `raw_meta` 既有字段）零篡改；
 * - 识别并透传单值/数组型多维语义属性列；
 * - 生成不可变宽表快照并阻断原地覆写输入文件。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isBlank } from './cli-args.mjs';

export const CANONICAL_DATASET_FILENAME = 'analysis-dataset.jsonl';
export const LEGACY_DATASET_FILENAME = 'coded-corpus.jsonl';

export const IMMUTABLE_ORIGIN_SCALAR_FIELDS = Object.freeze([
  'source_id',
  'dataset_id',
  'locator',
  'actor_identity',
  'identity_status',
  'evidence_role',
  'parent_id',
  'thread_id',
  'timestamp',
  'engagement',
  'group',
  'text',
  'context',
]);

export const IMMUTABLE_ORIGIN_FIELDS = Object.freeze([
  'record_id',
  ...IMMUTABLE_ORIGIN_SCALAR_FIELDS,
  'raw_meta',
]);

export const IMMUTABLE_ORIGIN_FIELD_SET = new Set(IMMUTABLE_ORIGIN_FIELDS);

function safeRealpath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function isExistingFile(p) {
  return Boolean(p) && fs.existsSync(p) && fs.statSync(p).isFile();
}

export function inferDatasetKind(filePath) {
  const base = path.basename(String(filePath ?? '')).toLowerCase();
  if (base === LEGACY_DATASET_FILENAME || base.startsWith('coded-')) {
    return 'coded-corpus';
  }
  return 'analysis-dataset';
}

export function inferDatasetArtifactRole(kind) {
  return kind === 'coded-corpus' ? 'coded_corpus' : 'analysis_dataset';
}

/**
 * 在运行目录或显式路径中按优先级解析分析底表：
 *   1. explicitPath（若显式传入）
 *   2. <runDir>/analysis-dataset.jsonl
 *   3. <runDir>/work/03_analysis/analysis-dataset.jsonl
 *   4. <runDir>/coded-corpus.jsonl
 *   5. <runDir>/work/03_analysis/coded-corpus.jsonl
 */
export function resolveAnalysisDatasetPath(runDir, { explicitPath = null } = {}) {
  if (explicitPath) {
    const abs = path.resolve(explicitPath);
    if (!isExistingFile(abs)) return null;
    const kind = inferDatasetKind(abs);
    return { path: abs, kind, artifactRole: inferDatasetArtifactRole(kind) };
  }
  if (!runDir) return null;
  const absDir = path.resolve(runDir);
  const candidates = [
    { path: path.join(absDir, CANONICAL_DATASET_FILENAME), kind: 'analysis-dataset' },
    { path: path.join(absDir, 'work', '03_analysis', CANONICAL_DATASET_FILENAME), kind: 'analysis-dataset' },
    { path: path.join(absDir, LEGACY_DATASET_FILENAME), kind: 'coded-corpus' },
    { path: path.join(absDir, 'work', '03_analysis', LEGACY_DATASET_FILENAME), kind: 'coded-corpus' },
  ];
  for (const c of candidates) {
    if (isExistingFile(c.path)) {
      return { path: c.path, kind: c.kind, artifactRole: inferDatasetArtifactRole(c.kind) };
    }
  }
  return null;
}

export function resolveNormalizedCorpusPath(baseDir, { explicitPath = null } = {}) {
  if (explicitPath) {
    const abs = path.resolve(explicitPath);
    return isExistingFile(abs) ? abs : null;
  }
  if (!baseDir) return null;
  const absDir = path.resolve(baseDir);
  const candidates = [
    path.join(absDir, 'normalized-corpus.jsonl'),
    path.join(absDir, 'work', '01_design', 'normalized-corpus.jsonl'),
    path.join(absDir, '..', '01_design', 'normalized-corpus.jsonl'),
    path.join(absDir, '..', 'normalized-corpus.jsonl'),
  ];
  return candidates.find(isExistingFile) ?? null;
}

export function parseJsonlSnapshot(filePath) {
  const abs = path.resolve(filePath);
  if (!isExistingFile(abs)) {
    return {
      abs,
      sha256: null,
      records: [],
      errors: [{ code: 'analysis_dataset_missing', message: `找不到分析底表文件：${abs}` }],
    };
  }
  const buf = fs.readFileSync(abs);
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const lines = buf.toString('utf8').split(/\r\n|\n|\r/);
  const records = [];
  const errors = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = (i === 0 ? lines[i].replace(/^\uFEFF/, '') : lines[i]).trim();
    if (!line) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (err) {
      errors.push({
        code: 'analysis_dataset_parse_error',
        message: `${path.basename(abs)} 第 ${i + 1} 行不是合法 JSON：${err.message}`,
      });
      continue;
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      errors.push({
        code: 'analysis_dataset_parse_error',
        message: `${path.basename(abs)} 第 ${i + 1} 行必须是 JSON 对象`,
      });
      continue;
    }
    if (obj.record_id !== undefined && obj.record_id !== null) {
      obj.record_id = String(obj.record_id).trim();
    }
    records.push(obj);
  }

  return { abs, sha256, records, errors };
}

export function deepEqualValues(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqualValues(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === 'object') {
    const keysA = Object.keys(a);
    const keysB = Object.keys(b);
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
      if (!deepEqualValues(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

export function summarizeSemanticColumns(records) {
  const stats = new Map();
  for (const row of records ?? []) {
    if (!row || typeof row !== 'object') continue;
    for (const [key, val] of Object.entries(row)) {
      if (IMMUTABLE_ORIGIN_FIELD_SET.has(key)) continue;
      let info = stats.get(key);
      if (!info) {
        info = { name: key, sawArray: false, sawObject: false, non_empty: 0 };
        stats.set(key, info);
      }
      if (Array.isArray(val)) {
        info.sawArray = true;
        if (val.some((item) => item !== undefined && item !== null && String(item).trim() !== '')) {
          info.non_empty += 1;
        }
      } else if (val !== undefined && val !== null) {
        if (typeof val === 'object') {
          info.sawObject = true;
          info.non_empty += 1;
        } else if (typeof val === 'boolean' || typeof val === 'number' || String(val).trim() !== '') {
          info.non_empty += 1;
        }
      }
    }
  }
  return [...stats.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((info) => ({
      name: info.name,
      kind: info.sawArray ? 'multi' : (info.sawObject ? 'object' : 'single'),
      non_empty: info.non_empty,
    }));
}

/**
 * 校验单条记录携带的不可变原始列（含 raw_meta 既有字段）与 normalized-corpus.jsonl 完全一致。
 */
export function validateRecordOriginColumns(row, corpusRec, { label = CANONICAL_DATASET_FILENAME } = {}) {
  const errors = [];
  const rid = corpusRec?.record_id ?? row?.record_id ?? '?';
  for (const field of IMMUTABLE_ORIGIN_SCALAR_FIELDS) {
    if (row[field] === undefined) continue;
    const expected = corpusRec[field] ?? null;
    const actual = row[field] ?? null;
    if (!deepEqualValues(actual, expected)) {
      errors.push({
        code: 'analysis_dataset_origin_mutated',
        message: `${label} 记录 ${rid} 的不可变原始列 ${field} 与 normalized-corpus.jsonl 不一致（禁止篡改原始列）`,
      });
    }
  }
  if (row.raw_meta !== undefined) {
    if (corpusRec.raw_meta && typeof corpusRec.raw_meta === 'object' && !Array.isArray(corpusRec.raw_meta)) {
      if (!row.raw_meta || typeof row.raw_meta !== 'object' || Array.isArray(row.raw_meta)) {
        errors.push({
          code: 'analysis_dataset_origin_mutated',
          message: `${label} 记录 ${rid} 的不可变原始列 raw_meta 必须为对象且保留全部原始字段`,
        });
      } else {
        for (const [mk, mv] of Object.entries(corpusRec.raw_meta)) {
          if (!Object.prototype.hasOwnProperty.call(row.raw_meta, mk) || !deepEqualValues(row.raw_meta[mk], mv)) {
            errors.push({
              code: 'analysis_dataset_origin_mutated',
              message: `${label} 记录 ${rid} 的不可变原始列 raw_meta.${mk} 与 normalized-corpus.jsonl 不一致（禁止篡改原始元数据）`,
            });
          }
        }
      }
    }
  }
  return errors;
}

/**
 * 校验分析底表快照：
 * 1. 每行必须含非空且全局唯一的 record_id；
 * 2. 提供 corpusById 时，每条 record_id 必须存在于 normalized-corpus.jsonl；
 * 3. 若底表携带任何不可变原始列（含 raw_meta 内既有字段），必须与 normalized-corpus.jsonl 完全一致，禁止静默篡改。
 */
export function validateDatasetSnapshot(records, corpusById = null, {
  label = CANONICAL_DATASET_FILENAME,
  requireFullCoverage = false,
} = {}) {
  const errors = [];
  const seenIds = new Set();
  const duplicateIds = [];
  const unknownIds = [];

  for (let i = 0; i < records.length; i += 1) {
    const row = records[i];
    const rid = typeof row?.record_id === 'string' ? row.record_id.trim() : '';
    if (!rid) {
      errors.push({
        code: 'analysis_dataset_missing_record_id',
        message: `${label} 第 ${i + 1} 行缺少非空 record_id`,
      });
      continue;
    }
    if (seenIds.has(rid)) {
      duplicateIds.push(rid);
      continue;
    }
    seenIds.add(rid);

    if (corpusById) {
      const corpusRec = corpusById.get(rid);
      if (!corpusRec) {
        unknownIds.push(rid);
        continue;
      }
      errors.push(...validateRecordOriginColumns(row, corpusRec, { label }));
    }
  }

  if (duplicateIds.length > 0) {
    errors.push({
      code: 'analysis_dataset_duplicate_record_id',
      message: `${label} 存在重复的 record_id：${[...new Set(duplicateIds)].slice(0, 10).join(', ')}`,
    });
  }
  if (unknownIds.length > 0) {
    errors.push({
      code: 'analysis_dataset_unknown_record_id',
      message: `${label} 中存在 ${unknownIds.length} 条未在 normalized-corpus.jsonl 登记的 record_id：${unknownIds.slice(0, 10).join(', ')}`,
    });
  }
  if (requireFullCoverage && corpusById) {
    const missing = [];
    for (const rid of corpusById.keys()) {
      if (!seenIds.has(rid)) missing.push(rid);
    }
    if (missing.length > 0) {
      errors.push({
        code: 'analysis_dataset_missing_corpus_record',
        message: `${label} 遗漏了 ${missing.length} 条原始语料 record_id（禁止删行破坏分母）：${missing.slice(0, 10).join(', ')}`,
      });
    }
  }

  return {
    errors,
    semanticColumns: summarizeSemanticColumns(records),
    rowCount: records.length,
  };
}

/**
 * 将编码行与 normalized-corpus 原始列无损合并为规范不可变宽表快照行：
 * 原始列按规范顺序在前，全部单值/数组型多维语义属性列原样追加在后。
 */
export function mergeImmutableSnapshotRows(datasetRecords, corpusById) {
  return datasetRecords.map((row) => {
    const rid = String(row.record_id).trim();
    const corpusRec = corpusById.get(rid);
    const out = {};
    if (corpusRec) {
      for (const field of IMMUTABLE_ORIGIN_FIELDS) {
        if (field === 'raw_meta') {
          const baseMeta = corpusRec.raw_meta && typeof corpusRec.raw_meta === 'object'
            ? structuredClone(corpusRec.raw_meta)
            : {};
          if (row.raw_meta && typeof row.raw_meta === 'object' && !Array.isArray(row.raw_meta)) {
            for (const [k, v] of Object.entries(row.raw_meta)) {
              if (!Object.prototype.hasOwnProperty.call(baseMeta, k)) {
                baseMeta[k] = structuredClone(v);
              }
            }
          }
          out.raw_meta = baseMeta;
        } else if (field === 'record_id') {
          out.record_id = rid;
        } else {
          out[field] = corpusRec[field] !== undefined ? corpusRec[field] : null;
        }
      }
    } else {
      out.record_id = rid;
    }

    for (const [k, v] of Object.entries(row)) {
      if (IMMUTABLE_ORIGIN_FIELD_SET.has(k)) continue;
      out[k] = v;
    }
    return out;
  });
}

export function writeImmutableDatasetSnapshot(outPath, rows, { forbiddenPaths = [] } = {}) {
  const absOut = path.resolve(outPath);
  const realOut = safeRealpath(absOut);
  for (const forbidden of forbiddenPaths) {
    if (!forbidden) continue;
    const realForbidden = safeRealpath(path.resolve(forbidden));
    if (realOut === realForbidden || absOut === path.resolve(forbidden)) {
      return {
        ok: false,
        error: `拒绝原地覆写不可变输入快照（${absOut}）；每轮分析底表必须写出为独立新快照文件`,
      };
    }
  }
  fs.mkdirSync(path.dirname(absOut), { recursive: true });
  const body = rows.length > 0 ? `${rows.map((r) => JSON.stringify(r)).join('\n')}\n` : '';
  fs.writeFileSync(absOut, body, 'utf8');
  const sha256 = crypto.createHash('sha256').update(Buffer.from(body, 'utf8')).digest('hex');
  return {
    ok: true,
    path: absOut,
    sha256,
    row_count: rows.length,
  };
}

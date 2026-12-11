/**
 * planners-quali-box 零重型 ML 依赖聚类审计编码模块（corpus-prepack）。
 *
 * 实现 ADR-0001 四段式可控聚类审计编码（Cluster-Audited Coding）的两端确定性原语：
 * - `corpus prepack`：
 *     1. 确定性空白规范化精确去重 + 无损 `unit_id -> record_id[]` 映射；
 *     2. 显式标记纯符号/空文本噪音（绝不删除任何记录）；
 *     3. 可选确定性实体词典/正则预标（--entity-dict）；
 *     4. 纯 Node ESM 2–3gram TF-IDF 粗聚类（导出规模、特征词、中心代表样本、低相似度边界样本与 cluster-audit.md 脚手架）。
 * - `corpus expand`：
 *     将簇级（cluster_id）/ 单元级（unit_id）/ 记录级（record_id）编码结果无损展开写回不可变
 *     `analysis-dataset.jsonl` 快照，保障 100% 原始 `record_id` 零丢失、零重复、原始列不可变且绝不静默覆盖上游派生列。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cliFail, intFlag, isBlank, parseStrictArgs, strFlag } from './cli-args.mjs';
import {
  deepEqualValues,
  IMMUTABLE_ORIGIN_FIELD_SET,
  IMMUTABLE_ORIGIN_FIELDS,
  parseJsonlSnapshot,
  summarizeSemanticColumns,
  validateDatasetSnapshot,
  validateRecordOriginColumns,
  writeImmutableDatasetSnapshot,
} from './dataset-snapshot.mjs';

export const PREPACK_HELP = `用法：
  node quali.mjs corpus prepack <normalized-corpus.jsonl|analysis-dataset.jsonl> --out-dir <dir> [选项]
  node quali.mjs corpus prepack <normalized-corpus.jsonl|analysis-dataset.jsonl> <out-dir> [选项]

面向中大规模文本语料执行零外部依赖、0 Token 确定性预打包与 2–3gram TF-IDF 粗聚类，产出：
  - unit-map.json        无损 unit_id -> record_id[] 与 cluster_id -> unit_id[] 映射（100% 覆盖原始记录）
  - unique-units.jsonl   按簇排序的唯一文本单元（含噪音标记与可选词典预标，可直接供 fast_batch 批编）
  - clusters.json        各簇规模、Top 特征 2–3gram、中心代表样本与低相似度边界样本
  - cluster-audit.md     供旗舰模型填报纯度判定与分流路由（cluster_assign / fast_batch / sampled）的审验脚手架

选项：
  --out-dir <dir>             输出目录（别名 --out；也可作为第二个位置参数传入）
  --entity-dict <path.json>   可选：确定性实体词典/正则预标 JSON（别名 --dict），支持三种格式：
                                1) 扁平映射：{ "BrandA": ["品牌A", "/\\\\bbranda\\\\b/i"] }（写入 entities）
                                2) 多字段对象：{ "fields": { "entities": {...}, "models": [{ "tag": "...", "terms": [...], "regex": "..." }] } }
                                3) 规则数组：{ "rules": [{ "field": "entities", "tag": "...", "terms": [...], "regex": "...", "flags": "iu" }] }
  --threshold <float>         粗聚类余弦相似度种子阈值（0.01–0.95，默认 0.14）
  --max-clusters <n>          粗聚类最大核心簇数上限（正整数，默认 24）
  --min-cluster-size <n>      成为核心簇的最小单元/记录规模（正整数，默认 2）
  --sample-per-cluster <n>    每个簇导出的中心代表样本数（正整数，默认 5）
  --boundary-per-cluster <n>  每个簇导出的低相似度边界样本数（正整数，默认 3）
  --top-terms <n>             每个簇导出的 Top 特征 2–3gram 数（正整数，默认 8）

确定性保证：按规范顺序（频次降序 → 文本长度降序 → unit_id 升序）执行确定性聚簇，零随机漂移，重复运行产出字节级一致。
`;

export const EXPAND_HELP = `用法：
  node quali.mjs corpus expand <normalized-corpus.jsonl|upstream-analysis-dataset.jsonl> --unit-map <unit-map.json|prepack-dir> --coded <coded.jsonl|json> --out <analysis-dataset.jsonl> [选项]

将聚类审计编码产出的簇级（cluster_id）、单元级（unit_id）或记录级（record_id）编码结果
100% 无损展开写回不可变 analysis-dataset.jsonl 快照：
  - 保留全部原始 record_id（按原语料顺序）、全部不可变原始列及上游底表既有多维属性；
  - 合并优先级：record_id 覆盖 > unit_id 编码 > cluster_id 簇级编码；
  - 缺失任意原始 record_id、主键重复、未知 ID、篡改原始列、原地覆写输入文件或与上游派生列同名冲突时默认硬拦截。

选项：
  --unit-map <path>           prepack 产出的 unit-map.json 路径或 prepack 输出目录（必填）
  --coded <path>              编码结果文件（JSONL 或 JSON 数组，可重复传入多个分片；至少传一次）
  --out <path>                输出不可变 analysis-dataset.jsonl 快照路径（必填，禁止原地覆写输入文件）
  --noise-code <label>        可选：为未显式编码的噪音单元自动填充主标签（并附加 is_noise / noise_reason）
  --include-pre-tags          可选：将 prepack 的词典预标列补全写入底表（不覆盖 --coded 或上游已有列）
  --conflict-prefix <prefix>  可选：当 --coded 语义列与上游输入底表既有非原始派生列重名且值不同时，
                              保留上游列不动并将新列写入 <prefix><列名>（如 calibrated_）；不传则直接报错阻断
  --allow-uncoded             可选：用于 >3,000 抽样路线（sampled）保留 100% 原始行，将未编码行写出为未编码（绝不删行）
  --uncoded-code <label>      可选：配合 --allow-uncoded 为未编码行填充默认标签（默认 null）
  --keep-prepack-meta         可选：在输出行中附加 prepack_unit_id / prepack_cluster_id 溯源列
`;

// ---------------------------------------------------------------------------
// Shared normalization, hashing, noise classification, and strict IO helpers
// ---------------------------------------------------------------------------

export function normalizeDedupText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\p{Cf}+/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function classifyTextNoise(rawText) {
  const normalized = normalizeDedupText(rawText);
  if (normalized.length === 0) {
    return { isNoise: true, reason: 'empty', normalized };
  }
  if (!/[\p{L}\p{N}]/u.test(normalized)) {
    return { isNoise: true, reason: 'pure_symbol', normalized };
  }
  return { isNoise: false, reason: null, normalized };
}

function cmpStr(a, b) {
  return a < b ? -1 : (a > b ? 1 : 0);
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

function roundRatio(num, den, digits = 4) {
  if (!den) return 0;
  const factor = 10 ** digits;
  return Math.round((num / den) * factor) / factor;
}

function roundFloat(num, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(num * factor) / factor;
}

function floatFlag(flags, key, defaultVal, { min = undefined, max = undefined } = {}) {
  const raw = strFlag(flags, key);
  if (raw === undefined) return defaultVal;
  const num = Number(raw.trim());
  if (!Number.isFinite(num)) {
    cliFail(`选项 ${key} 需要数值，收到 ${JSON.stringify(raw)}`);
  }
  if (min !== undefined && num < min) cliFail(`选项 ${key} 必须 >= ${min}（收到 ${num}）`);
  if (max !== undefined && num > max) cliFail(`选项 ${key} 必须 <= ${max}（收到 ${num}）`);
  return num;
}

function loadCorpusStrict(filePath) {
  const parsed = parseJsonlSnapshot(filePath);
  if (parsed.errors.length > 0) {
    cliFail(parsed.errors[0].message, 1);
  }
  const val = validateDatasetSnapshot(parsed.records, null, {
    label: path.basename(parsed.abs),
  });
  if (val.errors.length > 0) {
    cliFail(val.errors[0].message, 1);
  }
  return { abs: parsed.abs, sha256: parsed.sha256, records: parsed.records };
}

function writeJsonFile(filePath, data) {
  const abs = path.resolve(filePath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return abs;
}

function writeJsonlFile(filePath, rows) {
  const abs = path.resolve(filePath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const body = rows.length > 0 ? `${rows.map((r) => JSON.stringify(r)).join('\n')}\n` : '';
  fs.writeFileSync(abs, body, 'utf8');
  return abs;
}

// ---------------------------------------------------------------------------
// Deterministic entity dictionary / regex pre-tagging
// ---------------------------------------------------------------------------

function parseRegexLiteral(str, label) {
  const m = /^\/(.+)\/([a-z]*)$/.exec(str);
  if (!m) return null;
  const [, source, rawFlags] = m;
  const cleanFlags = rawFlags.replace(/[gy]/g, '');
  const flags = cleanFlags.includes('u') ? cleanFlags : `${cleanFlags}u`;
  try {
    return new RegExp(source, flags);
  } catch (err) {
    cliFail(`entity-dict 规则 "${label}" 的正则表达式无效 (${str})：${err.message}`, 1);
  }
}

function compileRuleEntry(field, tag, spec) {
  const cleanField = String(field ?? '').trim();
  const cleanTag = String(tag ?? '').trim();
  if (!cleanField || !cleanTag) {
    cliFail('entity-dict 规则缺少非空 field 或 tag', 1);
  }
  if (IMMUTABLE_ORIGIN_FIELD_SET.has(cleanField)) {
    cliFail(`entity-dict 的预标字段名 "${cleanField}" 不得与不可变原始列重名`, 1);
  }

  const terms = [];
  const regexes = [];
  let caseSensitive = false;

  const pushPatternItem = (item) => {
    if (typeof item !== 'string' || item.trim() === '') {
      cliFail(`entity-dict 规则 "${cleanField}.${cleanTag}" 包含空或非字符串匹配项`, 1);
    }
    const rx = parseRegexLiteral(item, `${cleanField}.${cleanTag}`);
    if (rx) {
      regexes.push(rx);
    } else {
      terms.push(item);
    }
  };

  if (typeof spec === 'string') {
    pushPatternItem(spec);
  } else if (Array.isArray(spec)) {
    if (spec.length === 0) {
      cliFail(`entity-dict 规则 "${cleanField}.${cleanTag}" 的匹配项数组不能为空`, 1);
    }
    for (const item of spec) pushPatternItem(item);
  } else if (spec && typeof spec === 'object') {
    caseSensitive = Boolean(spec.case_sensitive);
    const rawTerms = spec.terms !== undefined
      ? (Array.isArray(spec.terms) ? spec.terms : [spec.terms])
      : [];
    for (const t of rawTerms) pushPatternItem(t);

    const rawRegexList = spec.regex !== undefined
      ? (Array.isArray(spec.regex) ? spec.regex : [spec.regex])
      : (spec.patterns !== undefined ? (Array.isArray(spec.patterns) ? spec.patterns : [spec.patterns]) : []);
    const baseFlags = typeof spec.flags === 'string'
      ? spec.flags.replace(/[gy]/g, '')
      : (caseSensitive ? 'u' : 'iu');
    const finalFlags = baseFlags.includes('u') ? baseFlags : `${baseFlags}u`;
    for (const pat of rawRegexList) {
      if (typeof pat !== 'string' || pat.trim() === '') {
        cliFail(`entity-dict 规则 "${cleanField}.${cleanTag}" 包含空正则模式`, 1);
      }
      try {
        regexes.push(new RegExp(pat, finalFlags));
      } catch (err) {
        cliFail(`entity-dict 规则 "${cleanField}.${cleanTag}" 的正则表达式无效 (${pat})：${err.message}`, 1);
      }
    }
  } else {
    cliFail(`entity-dict 规则 "${cleanField}.${cleanTag}" 格式无效`, 1);
  }

  if (terms.length === 0 && regexes.length === 0) {
    cliFail(`entity-dict 规则 "${cleanField}.${cleanTag}" 至少需要一个 terms 或 regex 匹配项`, 1);
  }

  const normalizedTerms = terms.map((t) => {
    const nfkc = t.normalize('NFKC');
    return caseSensitive ? nfkc : nfkc.toLowerCase();
  });

  return {
    field: cleanField,
    tag: cleanTag,
    caseSensitive,
    normalizedTerms,
    regexes,
  };
}

function loadEntityDict(dictPath) {
  const abs = path.resolve(dictPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    cliFail(`找不到 --entity-dict 文件：${abs}`, 1);
  }
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (err) {
    cliFail(`--entity-dict JSON 解析失败 (${abs})：${err.message}`, 1);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    cliFail(`--entity-dict 顶层必须是 JSON 对象：${abs}`, 1);
  }

  const compiled = [];
  if (Array.isArray(raw.rules)) {
    for (const rule of raw.rules) {
      if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
        cliFail('--entity-dict 的 rules[] 元素必须为对象', 1);
      }
      compiled.push(compileRuleEntry(rule.field ?? 'entities', rule.tag, rule));
    }
  } else if (raw.fields && typeof raw.fields === 'object' && !Array.isArray(raw.fields)) {
    for (const [field, def] of Object.entries(raw.fields)) {
      if (Array.isArray(def)) {
        for (const item of def) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) {
            cliFail(`--entity-dict fields.${field} 数组元素必须为对象`, 1);
          }
          compiled.push(compileRuleEntry(field, item.tag, item));
        }
      } else if (def && typeof def === 'object') {
        for (const [tag, spec] of Object.entries(def)) {
          compiled.push(compileRuleEntry(field, tag, spec));
        }
      } else {
        cliFail(`--entity-dict fields.${field} 必须为对象或规则数组`, 1);
      }
    }
  } else {
    for (const [tag, spec] of Object.entries(raw)) {
      compiled.push(compileRuleEntry('entities', tag, spec));
    }
  }

  return { abs, rules: compiled };
}

function applyEntityDict(rawText, rules) {
  if (!rules || rules.length === 0) return {};
  const nfkc = String(rawText ?? '').normalize('NFKC');
  const lowered = nfkc.toLowerCase();
  const hitsByField = new Map();

  for (const rule of rules) {
    const haystack = rule.caseSensitive ? nfkc : lowered;
    let matched = false;
    for (const term of rule.normalizedTerms) {
      if (haystack.includes(term)) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      for (const rx of rule.regexes) {
        rx.lastIndex = 0;
        if (rx.test(nfkc)) {
          matched = true;
          break;
        }
      }
    }
    if (matched) {
      let set = hitsByField.get(rule.field);
      if (!set) {
        set = new Set();
        hitsByField.set(rule.field, set);
      }
      set.add(rule.tag);
    }
  }

  const out = {};
  for (const field of [...hitsByField.keys()].sort(cmpStr)) {
    out[field] = [...hitsByField.get(field)].sort(cmpStr);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Pure-Node 2–3gram TF-IDF rough clustering (zero external ML dependencies)
// ---------------------------------------------------------------------------

const MAX_VOCAB_SIZE = 8192;
const KMEANS_MAX_ITERS = 10;
const CENTROID_MERGE_SIM = 0.78;

function extractCharNgramCounts(normalizedText) {
  const cleaned = String(normalizedText ?? '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  const counts = new Map();
  if (!cleaned) return counts;

  const segments = cleaned.split(/\s+/);
  for (const seg of segments) {
    const chars = Array.from(seg);
    const n = chars.length;
    if (n >= 2) {
      for (let i = 0; i <= n - 2; i += 1) {
        const g2 = `${chars[i]}${chars[i + 1]}`;
        counts.set(g2, (counts.get(g2) ?? 0) + 1);
      }
    }
    if (n >= 3) {
      for (let i = 0; i <= n - 3; i += 1) {
        const g3 = `${chars[i]}${chars[i + 1]}${chars[i + 2]}`;
        counts.set(g3, (counts.get(g3) ?? 0) + 1);
      }
    }
  }

  // Fallback to 1-char segments for ultra-short non-noise strings (e.g. "好" or "A")
  if (counts.size === 0) {
    for (const seg of segments) {
      if (seg) counts.set(seg, (counts.get(seg) ?? 0) + 1);
    }
  }
  return counts;
}

function buildTfidfModel(nonNoiseUnits) {
  const N = nonNoiseUnits.length;
  const docNgrams = new Array(N);
  const dfMap = new Map();

  for (let i = 0; i < N; i += 1) {
    const grams = extractCharNgramCounts(nonNoiseUnits[i].normalized_text);
    docNgrams[i] = grams;
    for (const term of grams.keys()) {
      dfMap.set(term, (dfMap.get(term) ?? 0) + 1);
    }
  }

  // Keep shared terms (df >= 2) for clean cosine structure; if N <= 2 keep df >= 1
  const minDf = N >= 3 ? 2 : 1;
  const vocabEntries = [];
  for (const [term, df] of dfMap.entries()) {
    if (df >= minDf) vocabEntries.push({ term, df });
  }
  // If corpus has zero shared n-grams at all, fall back to df >= 1
  if (vocabEntries.length === 0) {
    for (const [term, df] of dfMap.entries()) {
      vocabEntries.push({ term, df });
    }
  }
  vocabEntries.sort((a, b) => b.df - a.df || cmpStr(a.term, b.term));
  if (vocabEntries.length > MAX_VOCAB_SIZE) {
    vocabEntries.length = MAX_VOCAB_SIZE;
  }

  const V = vocabEntries.length;
  const vocabTerms = new Array(V);
  const vocabId = new Map();
  const idf = new Float32Array(V);
  for (let t = 0; t < V; t += 1) {
    vocabTerms[t] = vocabEntries[t].term;
    vocabId.set(vocabEntries[t].term, t);
    idf[t] = Math.log((N + 1) / (vocabEntries[t].df + 1)) + 1;
  }

  const vectors = new Array(N);
  for (let i = 0; i < N; i += 1) {
    const grams = docNgrams[i];
    const ids = [];
    const vals = [];
    let normSq = 0;
    for (const [term, tf] of grams.entries()) {
      const tid = vocabId.get(term);
      if (tid === undefined) continue;
      const w = (1 + Math.log(tf)) * idf[tid];
      ids.push(tid);
      vals.push(w);
      normSq += w * w;
    }
    if (ids.length === 0 || normSq <= 0) {
      vectors[i] = { idx: new Int32Array(0), val: new Float32Array(0) };
    } else {
      const invNorm = 1 / Math.sqrt(normSq);
      const idxArr = new Int32Array(ids.length);
      const valArr = new Float32Array(vals.length);
      for (let j = 0; j < ids.length; j += 1) {
        idxArr[j] = ids[j];
        valArr[j] = vals[j] * invNorm;
      }
      vectors[i] = { idx: idxArr, val: valArr };
    }
  }

  return { V, vocabTerms, idf, vectors, docNgrams };
}

function buildDenseCentroid(memberIndices, vectors, V) {
  const centroid = new Float32Array(V);
  for (let m = 0; m < memberIndices.length; m += 1) {
    const vec = vectors[memberIndices[m]];
    const { idx, val } = vec;
    for (let j = 0; j < idx.length; j += 1) {
      centroid[idx[j]] += val[j];
    }
  }
  let normSq = 0;
  for (let t = 0; t < V; t += 1) {
    const v = centroid[t];
    if (v !== 0) normSq += v * v;
  }
  if (normSq > 0) {
    const invNorm = 1 / Math.sqrt(normSq);
    for (let t = 0; t < V; t += 1) {
      if (centroid[t] !== 0) centroid[t] *= invNorm;
    }
  }
  return centroid;
}

function dotSparseDense(vec, dense) {
  const { idx, val } = vec;
  let sum = 0;
  for (let j = 0; j < idx.length; j += 1) {
    sum += val[j] * dense[idx[j]];
  }
  return sum;
}

function dotDenseDense(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const av = a[i];
    if (av !== 0) sum += av * b[i];
  }
  return sum;
}

function computeTopTerms(memberIndices, centroid, model, topTermsLimit) {
  const { V, vocabTerms, vectors, docNgrams } = model;
  const clusterDf = new Int32Array(V);
  let hasVocabHits = false;
  for (let m = 0; m < memberIndices.length; m += 1) {
    const { idx } = vectors[memberIndices[m]];
    for (let j = 0; j < idx.length; j += 1) {
      clusterDf[idx[j]] += 1;
      hasVocabHits = true;
    }
  }

  if (hasVocabHits && centroid) {
    const scored = [];
    for (let t = 0; t < V; t += 1) {
      const w = centroid[t];
      if (w <= 0) continue;
      const df = clusterDf[t];
      if (df <= 0) continue;
      const score = w * Math.log2(1 + df);
      scored.push({ term: vocabTerms[t], score, df });
    }
    scored.sort((a, b) => b.score - a.score || b.df - a.df || cmpStr(a.term, b.term));
    return scored.slice(0, topTermsLimit).map((item) => ({
      term: item.term,
      score: roundFloat(item.score, 4),
    }));
  }

  // Fallback for zero-shared-vocab residual units: extract raw 2–3gram frequencies directly
  const rawCounts = new Map();
  for (const m of memberIndices) {
    for (const [term, tf] of docNgrams[m].entries()) {
      rawCounts.set(term, (rawCounts.get(term) ?? 0) + tf);
    }
  }
  return [...rawCounts.entries()]
    .sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
    .slice(0, topTermsLimit)
    .map(([term, count]) => ({ term, score: count }));
}

function summarizePreTagsForCluster(memberIndices, nonNoiseUnits) {
  const countsByField = new Map();
  for (const idx of memberIndices) {
    const u = nonNoiseUnits[idx];
    const recCount = u.record_ids.length;
    for (const [field, tags] of Object.entries(u.pre_tags ?? {})) {
      let fieldMap = countsByField.get(field);
      if (!fieldMap) {
        fieldMap = new Map();
        countsByField.set(field, fieldMap);
      }
      for (const tag of tags) {
        fieldMap.set(tag, (fieldMap.get(tag) ?? 0) + recCount);
      }
    }
  }
  const out = {};
  for (const field of [...countsByField.keys()].sort(cmpStr)) {
    const entries = [...countsByField.get(field).entries()]
      .sort((a, b) => b[1] - a[1] || cmpStr(a[0], b[0]))
      .slice(0, 8);
    out[field] = entries.map(([tag, records]) => ({ tag, records }));
  }
  return out;
}

function clusterNonNoiseUnits(nonNoiseUnits, {
  threshold,
  maxClusters,
  minClusterSize,
  samplePerCluster,
  boundaryPerCluster,
  topTermsLimit,
  totalRecords,
  nonNoiseRecords,
}) {
  const N = nonNoiseUnits.length;
  if (N === 0) return [];

  const model = buildTfidfModel(nonNoiseUnits);
  const { V, vectors } = model;

  if (N === 1) {
    const u = nonNoiseUnits[0];
    const centroid = V > 0 ? buildDenseCentroid([0], vectors, V) : null;
    u.cluster_id = 'C01';
    u.centroid_similarity = 1;
    u.is_representative = true;
    u.is_boundary = false;
    const preTagSummary = summarizePreTagsForCluster([0], nonNoiseUnits);
    return [{
      cluster_id: 'C01',
      is_residual: false,
      unit_count: 1,
      record_count: u.record_ids.length,
      record_share: roundRatio(u.record_ids.length, totalRecords),
      non_noise_share: roundRatio(u.record_ids.length, nonNoiseRecords),
      mean_similarity: 1,
      min_similarity: 1,
      top_terms: computeTopTerms([0], centroid, model, topTermsLimit),
      ...(Object.keys(preTagSummary).length > 0 ? { pre_tag_summary: preTagSummary } : {}),
      suggested_route_hint: totalRecords > 3000 ? 'review_for_sampled' : 'review_for_cluster_assign',
      representative_samples: [{
        unit_id: u.unit_id,
        count: u.record_ids.length,
        similarity: 1,
        text: u.text,
        sample_record_ids: u.record_ids.slice(0, 5),
        ...(Object.keys(u.pre_tags).length > 0 ? { pre_tags: u.pre_tags } : {}),
      }],
      boundary_samples: [],
      unit_ids: [u.unit_id],
    }];
  }

  // Stage 1: Deterministic inverted-index greedy leader seeding
  const order = Array.from({ length: N }, (_, i) => i).sort((a, b) => {
    const ua = nonNoiseUnits[a];
    const ub = nonNoiseUnits[b];
    return (ub.record_ids.length - ua.record_ids.length)
      || (ub.normalized_text.length - ua.normalized_text.length)
      || cmpStr(ua.unit_id, ub.unit_id);
  });

  const maxLeaders = Math.max(maxClusters * 4, 128);
  const leaders = []; // { sumMap: Map<tid, float>, normSq: float, unitIndices: number[], recordCount: number, seedUnitId: string }
  const termToLeaders = Array.from({ length: V }, () => []);
  const accumDots = new Float32Array(maxLeaders);
  const touchedFlag = new Uint8Array(maxLeaders);
  const touchedList = [];

  for (let pos = 0; pos < N; pos += 1) {
    const docIdx = order[pos];
    const vec = vectors[docIdx];
    const { idx, val } = vec;
    if (idx.length === 0) continue;

    touchedList.length = 0;
    for (let j = 0; j < idx.length; j += 1) {
      const tid = idx[j];
      const w = val[j];
      const posting = termToLeaders[tid];
      for (let p = 0; p < posting.length; p += 1) {
        const lid = posting[p];
        if (touchedFlag[lid] === 0) {
          touchedFlag[lid] = 1;
          touchedList.push(lid);
        }
        accumDots[lid] += w * (leaders[lid].sumMap.get(tid) ?? 0);
      }
    }

    let bestLid = -1;
    let bestSim = -1;
    for (let t = 0; t < touchedList.length; t += 1) {
      const lid = touchedList[t];
      const leader = leaders[lid];
      const sim = leader.normSq > 0 ? accumDots[lid] / Math.sqrt(leader.normSq) : 0;
      accumDots[lid] = 0;
      touchedFlag[lid] = 0;
      if (sim > bestSim + 1e-12 || (Math.abs(sim - bestSim) <= 1e-12 && (bestLid === -1 || lid < bestLid))) {
        bestSim = sim;
        bestLid = lid;
      }
    }

    if (bestLid !== -1 && bestSim >= threshold) {
      const leader = leaders[bestLid];
      leader.unitIndices.push(docIdx);
      leader.recordCount += nonNoiseUnits[docIdx].record_ids.length;
      for (let j = 0; j < idx.length; j += 1) {
        const tid = idx[j];
        const w = val[j];
        const prev = leader.sumMap.get(tid) ?? 0;
        if (prev === 0 && leader.sumMap.size < 256) {
          termToLeaders[tid].push(bestLid);
        }
        const next = prev + w;
        leader.sumMap.set(tid, next);
        leader.normSq += next * next - prev * prev;
      }
    } else if (leaders.length < maxLeaders) {
      const newLid = leaders.length;
      const sumMap = new Map();
      let normSq = 0;
      for (let j = 0; j < idx.length; j += 1) {
        const tid = idx[j];
        const w = val[j];
        sumMap.set(tid, w);
        normSq += w * w;
        termToLeaders[tid].push(newLid);
      }
      leaders.push({
        sumMap,
        normSq,
        unitIndices: [docIdx],
        recordCount: nonNoiseUnits[docIdx].record_ids.length,
        seedUnitId: nonNoiseUnits[docIdx].unit_id,
      });
    }
  }

  // Stage 2: Select top-K dense leaders as initial Spherical K-Means centroids
  leaders.sort((a, b) => (b.recordCount - a.recordCount)
    || (b.unitIndices.length - a.unitIndices.length)
    || cmpStr(a.seedUnitId, b.seedUnitId));

  let selectedLeaders = leaders.filter((l) => l.unitIndices.length >= minClusterSize || l.recordCount >= minClusterSize);
  if (selectedLeaders.length === 0) {
    selectedLeaders = leaders;
  }
  selectedLeaders = selectedLeaders.slice(0, maxClusters);

  // Stage 3: Deterministic Spherical K-Means refinement
  let centroids = selectedLeaders.map((l) => buildDenseCentroid(l.unitIndices, vectors, V));
  const minAssignSim = Math.min(0.05, threshold * 0.5);
  const assign = new Int32Array(N).fill(-2);
  const sims = new Float32Array(N);

  if (centroids.length > 0 && V > 0) {
    for (let iter = 0; iter < KMEANS_MAX_ITERS; iter += 1) {
      let changed = 0;
      const K = centroids.length;
      for (let i = 0; i < N; i += 1) {
        const vec = vectors[i];
        if (vec.idx.length === 0) {
          if (assign[i] !== -1) changed += 1;
          assign[i] = -1;
          sims[i] = 0;
          continue;
        }
        let bestC = -1;
        let bestSim = -1;
        for (let c = 0; c < K; c += 1) {
          const s = dotSparseDense(vec, centroids[c]);
          if (s > bestSim + 1e-12) {
            bestSim = s;
            bestC = c;
          }
        }
        const target = bestSim >= minAssignSim ? bestC : -1;
        if (assign[i] !== target) changed += 1;
        assign[i] = target;
        sims[i] = target >= 0 ? bestSim : Math.max(0, bestSim);
      }

      if (changed === 0 && iter > 0) break;

      const buckets = Array.from({ length: K }, () => []);
      for (let i = 0; i < N; i += 1) {
        if (assign[i] >= 0) buckets[assign[i]].push(i);
      }
      const nextCentroids = [];
      const remap = new Int32Array(K).fill(-1);
      for (let c = 0; c < K; c += 1) {
        if (buckets[c].length === 0) continue;
        remap[c] = nextCentroids.length;
        nextCentroids.push(buildDenseCentroid(buckets[c], vectors, V));
      }
      if (nextCentroids.length !== K) {
        for (let i = 0; i < N; i += 1) {
          if (assign[i] >= 0) assign[i] = remap[assign[i]];
        }
      }
      centroids = nextCentroids;
      if (centroids.length === 0) break;
    }

    // One-pass merge of near-identical centroids (cosine >= CENTROID_MERGE_SIM)
    if (centroids.length >= 2) {
      const K = centroids.length;
      const memberLists = Array.from({ length: K }, () => []);
      for (let i = 0; i < N; i += 1) {
        if (assign[i] >= 0) memberLists[assign[i]].push(i);
      }
      const parent = Array.from({ length: K }, (_, i) => i);
      const find = (x) => {
        let r = x;
        while (parent[r] !== r) r = parent[r];
        return r;
      };
      let mergedAny = false;
      for (let a = 0; a < K; a += 1) {
        if (memberLists[a].length === 0) continue;
        for (let b = a + 1; b < K; b += 1) {
          if (memberLists[b].length === 0) continue;
          const ra = find(a);
          const rb = find(b);
          if (ra === rb) continue;
          if (dotDenseDense(centroids[a], centroids[b]) >= CENTROID_MERGE_SIM) {
            if (memberLists[ra].length >= memberLists[rb].length) parent[rb] = ra;
            else parent[ra] = rb;
            mergedAny = true;
          }
        }
      }
      if (mergedAny) {
        const mergedGroups = new Map();
        for (let c = 0; c < K; c += 1) {
          if (memberLists[c].length === 0) continue;
          const root = find(c);
          let arr = mergedGroups.get(root);
          if (!arr) {
            arr = [];
            mergedGroups.set(root, arr);
          }
          arr.push(...memberLists[c]);
        }
        const finalCentroids = [];
        for (const members of mergedGroups.values()) {
          const cid = finalCentroids.length;
          const cen = buildDenseCentroid(members, vectors, V);
          finalCentroids.push(cen);
          for (const idx of members) {
            assign[idx] = cid;
            sims[idx] = dotSparseDense(vectors[idx], cen);
          }
        }
        centroids = finalCentroids;
      }
    }
  } else {
    assign.fill(-1);
  }

  // Group into core clusters + optional residual cluster
  const coreBuckets = Array.from({ length: centroids.length }, () => []);
  const residualIndices = [];
  for (let i = 0; i < N; i += 1) {
    if (assign[i] >= 0) coreBuckets[assign[i]].push(i);
    else residualIndices.push(i);
  }

  const rawCore = [];
  for (let c = 0; c < coreBuckets.length; c += 1) {
    const members = coreBuckets[c];
    if (members.length === 0) continue;
    const recordCount = members.reduce((acc, idx) => acc + nonNoiseUnits[idx].record_ids.length, 0);
    const firstUnitId = members.reduce(
      (best, idx) => (cmpStr(nonNoiseUnits[idx].unit_id, best) < 0 ? nonNoiseUnits[idx].unit_id : best),
      nonNoiseUnits[members[0]].unit_id,
    );
    rawCore.push({
      members,
      centroid: centroids[c],
      recordCount,
      firstUnitId,
      isResidual: false,
    });
  }

  rawCore.sort((a, b) => (b.recordCount - a.recordCount)
    || (b.members.length - a.members.length)
    || cmpStr(a.firstUnitId, b.firstUnitId));

  const clusterPad = Math.max(2, String(rawCore.length).length);
  const finalizedGroups = rawCore.map((g, i) => ({
    ...g,
    clusterId: `C${String(i + 1).padStart(clusterPad, '0')}`,
  }));

  if (residualIndices.length > 0) {
    const resCentroid = V > 0 ? buildDenseCentroid(residualIndices, vectors, V) : null;
    for (const idx of residualIndices) {
      sims[idx] = resCentroid && vectors[idx].idx.length > 0
        ? dotSparseDense(vectors[idx], resCentroid)
        : 0;
    }
    finalizedGroups.push({
      clusterId: 'C_RESIDUAL',
      members: residualIndices,
      centroid: resCentroid,
      recordCount: residualIndices.reduce((acc, idx) => acc + nonNoiseUnits[idx].record_ids.length, 0),
      isResidual: true,
    });
  }

  // Export structured cluster metadata + representative & boundary samples
  const clusterSummaries = [];
  for (const grp of finalizedGroups) {
    const members = grp.members;
    let simSum = 0;
    let minSim = Infinity;
    for (const idx of members) {
      const s = Math.max(0, Math.min(1, sims[idx]));
      nonNoiseUnits[idx].cluster_id = grp.clusterId;
      nonNoiseUnits[idx].centroid_similarity = roundFloat(s, 4);
      nonNoiseUnits[idx].is_representative = false;
      nonNoiseUnits[idx].is_boundary = false;
      simSum += s;
      if (s < minSim) minSim = s;
    }
    const meanSim = roundFloat(simSum / members.length, 4);
    const minSimRounded = roundFloat(Number.isFinite(minSim) ? minSim : 0, 4);

    // Representative samples: highest similarity to centroid (tie-break: count desc, unit_id asc)
    const byRepOrder = members.slice().sort((a, b) => (sims[b] - sims[a])
      || (nonNoiseUnits[b].record_ids.length - nonNoiseUnits[a].record_ids.length)
      || cmpStr(nonNoiseUnits[a].unit_id, nonNoiseUnits[b].unit_id));

    // Reserve at least 1 lowest-similarity unit for boundary_samples whenever member count >= 2
    const maxReps = members.length >= 2
      ? Math.min(samplePerCluster, members.length - 1)
      : 1;
    const repIndices = byRepOrder.slice(0, maxReps);
    const repSet = new Set(repIndices);
    for (const idx of repIndices) nonNoiseUnits[idx].is_representative = true;

    // Boundary samples: lowest similarity to centroid excluding representatives
    let boundaryIndices = [];
    if (members.length >= 2) {
      const byBoundaryOrder = members
        .filter((idx) => !repSet.has(idx))
        .sort((a, b) => (sims[a] - sims[b])
          || (nonNoiseUnits[a].record_ids.length - nonNoiseUnits[b].record_ids.length)
          || cmpStr(nonNoiseUnits[a].unit_id, nonNoiseUnits[b].unit_id));
      boundaryIndices = byBoundaryOrder.slice(0, boundaryPerCluster);
      for (const idx of boundaryIndices) nonNoiseUnits[idx].is_boundary = true;
    }

    const toSampleObj = (idx) => {
      const u = nonNoiseUnits[idx];
      return {
        unit_id: u.unit_id,
        count: u.record_ids.length,
        similarity: u.centroid_similarity,
        text: u.text,
        sample_record_ids: u.record_ids.slice(0, 5),
        ...(Object.keys(u.pre_tags).length > 0 ? { pre_tags: u.pre_tags } : {}),
      };
    };

    const preTagSummary = summarizePreTagsForCluster(members, nonNoiseUnits);
    const suggestedRouteHint = totalRecords > 3000
      ? 'review_for_sampled'
      : (grp.isResidual
        ? 'review_for_fast_batch'
        : (meanSim >= 0.42 && minSimRounded >= 0.20 ? 'review_for_cluster_assign' : 'review_for_fast_batch'));

    clusterSummaries.push({
      cluster_id: grp.clusterId,
      is_residual: grp.isResidual,
      unit_count: members.length,
      record_count: grp.recordCount,
      record_share: roundRatio(grp.recordCount, totalRecords),
      non_noise_share: roundRatio(grp.recordCount, nonNoiseRecords),
      mean_similarity: meanSim,
      min_similarity: minSimRounded,
      top_terms: computeTopTerms(members, grp.centroid, model, topTermsLimit),
      ...(Object.keys(preTagSummary).length > 0 ? { pre_tag_summary: preTagSummary } : {}),
      suggested_route_hint: suggestedRouteHint,
      representative_samples: repIndices.map(toSampleObj),
      boundary_samples: boundaryIndices.map(toSampleObj),
      unit_ids: byRepOrder.map((idx) => nonNoiseUnits[idx].unit_id),
    });
  }

  return clusterSummaries;
}

// ---------------------------------------------------------------------------
// cluster-audit.md flagship audit scaffold generator
// ---------------------------------------------------------------------------

function escapeMdCell(text, maxLen = 140) {
  const oneLine = String(text ?? '').replace(/\s+/g, ' ').trim();
  const clipped = oneLine.length > maxLen ? `${oneLine.slice(0, maxLen - 1)}…` : oneLine;
  return clipped.replace(/\|/g, '\\|');
}

function formatPct(num, den) {
  if (!den) return '0%';
  const pct = Math.round((num / den) * 1000) / 10;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

function renderClusterAuditMarkdown(clustersDoc) {
  const { summary, noise_summary: noiseSummary, clusters, parameters } = clustersDoc;
  const lines = [];
  lines.push('# 聚类纯度审验与编码分流脚手架（cluster-audit.md）');
  lines.push('');
  lines.push('> 本文件由 `quali.mjs corpus prepack` 零 Token 确定性生成，供旗舰模型执行**聚类纯度审验**与**显式分流决策**。');
  lines.push('> 严禁跳过纯度审验直接按粗聚类硬贴标签；编码完成后须经 `quali.mjs corpus expand` **100% 无损展开写回全部原始 `record_id`**（绝不删行）。');
  lines.push('');
  lines.push('## 1. 语料压缩与噪音概览');
  lines.push('');
  lines.push('| 指标 | 数值 | 说明 |');
  lines.push('|---|---:|---|');
  lines.push(`| 原始逻辑记录总数 | ${summary.total_records} | 展开回写 \`analysis-dataset.jsonl\` 必须 100% 保持此行数 |`);
  lines.push(`| 精确去重后唯一单元 | ${summary.unique_units} | 折叠精确重复 ${summary.exact_duplicate_records} 条（压缩率 ${formatPct(summary.exact_duplicate_records, summary.total_records)}） |`);
  lines.push(`| 显式标记噪音单元 / 记录 | ${summary.noise_units} / ${summary.noise_records} | 纯符号或空文本，保留于 \`unit-map.json\` 绝不删除 |`);
  lines.push(`| 参与粗聚类有效单元 / 记录 | ${summary.non_noise_units} / ${summary.non_noise_records} | 2–3gram TF-IDF 粗聚类（threshold=${parameters.threshold}, max_clusters=${parameters.max_clusters}） |`);
  lines.push(`| 产出粗聚类簇数 | ${summary.clusters_count} | 推荐规模档位：\`${summary.recommended_scale_tier}\` |`);
  if (summary.pre_tagged_units > 0) {
    lines.push(`| 词典预标命中单元数 | ${summary.pre_tagged_units} | 来自 \`--entity-dict\` 确定性预标 |`);
  }
  lines.push('');
  lines.push('## 2. 分流路由判据（旗舰模型填写）');
  lines.push('');
  lines.push('- `cluster_assign`（高纯度同质簇）：中心样本与边界样本语义高度一致 → 簇级统一赋码 + **强制 15% 行级抽审**（抽审纠偏写入 `record_id` 级覆盖）。');
  lines.push('- `fast_batch`（语义混杂/长尾/残余簇）：存在多主题混杂或边界样本飘移 → 按 `unique-units.jsonl` 簇序批喂快模型逐单元语义编码。');
  lines.push('- `sampled`（超大规模语料 `>3,000` 条）：按分层抽样编码，显式声明 `sampled` 覆盖边界，并用 `expand --allow-uncoded` 保留 100% 原始行。');
  lines.push('- **终审放行门槛**：所有非旗舰直编行须经旗舰模型独立复核 30–50 条跨簇边界、冲突与随机行；未达标簇回退精细重编或降级声明。');
  lines.push('');
  lines.push('## 3. 分簇审验决策总表（待填报）');
  lines.push('');
  lines.push('| Cluster ID | 唯一单元 | 覆盖记录 (占比) | Mean / Min Sim | Top 2–3gram 特征词 | 纯度判定 (`high`/`mixed`/`low`) | 分流路由 (`cluster_assign`/`fast_batch`/`sampled`) | 暂定主编码 / 备注 |');
  lines.push('|---|---:|---:|---:|---|---|---|---|');

  if (clusters.length === 0) {
    lines.push('| (无有效文本簇) | 0 | 0 (0%) | — | — | — | — | 语料仅含噪音单元 |');
  } else {
    for (const c of clusters) {
      const termsStr = c.top_terms.slice(0, 5).map((t) => `\`${t.term}\``).join('、') || '—';
      const tag = c.is_residual ? `${c.cluster_id} (残余)` : c.cluster_id;
      lines.push(`| ${tag} | ${c.unit_count} | ${c.record_count} (${formatPct(c.record_count, summary.total_records)}) | ${c.mean_similarity.toFixed(2)} / ${c.min_similarity.toFixed(2)} | ${escapeMdCell(termsStr, 90)} | _TODO_ | _TODO_ (提示: \`${c.suggested_route_hint}\`) | _TODO_ |`);
    }
  }
  if (summary.noise_units > 0) {
    lines.push(`| NOISE (噪音保留) | ${summary.noise_units} | ${summary.noise_records} (${formatPct(summary.noise_records, summary.total_records)}) | — | empty / pure_symbol | high (规则噪音) | 显式赋噪音码或 \`--noise-code\` | _TODO_ |`);
  }
  lines.push('');

  lines.push('## 4. 各簇代表样本与边界样本抽检卡');
  lines.push('');
  for (const c of clusters) {
    const termsStr = c.top_terms.map((t) => `${t.term} (${t.score})`).join(', ') || '无';
    lines.push(`### ${c.cluster_id}${c.is_residual ? '（低相似度残余簇，建议 fast_batch）' : ''}`);
    lines.push('');
    lines.push(`- **规模**：${c.unit_count} 个唯一单元 / ${c.record_count} 条原始记录（占全量 ${formatPct(c.record_count, summary.total_records)}，占有效文本 ${formatPct(c.record_count, summary.non_noise_records)}）`);
    lines.push(`- **簇内相似度**：mean = \`${c.mean_similarity.toFixed(4)}\`，min = \`${c.min_similarity.toFixed(4)}\``);
    lines.push(`- **特征 2–3gram**：${termsStr}`);
    if (c.pre_tag_summary && Object.keys(c.pre_tag_summary).length > 0) {
      const ptParts = Object.entries(c.pre_tag_summary).map(
        ([field, items]) => `${field}: ${items.map((x) => `${x.tag}(${x.records})`).join(', ')}`,
      );
      lines.push(`- **词典预标分布**：${ptParts.join('；')}`);
    }
    lines.push('');
    lines.push('**中心代表样本（Representative Centroid Samples）**');
    lines.push('');
    for (const s of c.representative_samples) {
      lines.push(`- \`${s.unit_id}\` (n=${s.count}, sim=${s.similarity.toFixed(3)}): ${escapeMdCell(s.text, 180)}`);
    }
    lines.push('');
    lines.push('**低相似度边界样本（Boundary Samples）**');
    lines.push('');
    if (c.boundary_samples.length === 0) {
      lines.push('- （单单元簇，无独立边界样本）');
    } else {
      for (const s of c.boundary_samples) {
        lines.push(`- \`${s.unit_id}\` (n=${s.count}, sim=${s.similarity.toFixed(3)}): ${escapeMdCell(s.text, 180)}`);
      }
    }
    lines.push('');
    lines.push('**旗舰审验填报区**');
    lines.push('- Purity verdict: `[ ] high` / `[ ] mixed` / `[ ] low`');
    lines.push('- Route decision: `[ ] cluster_assign` / `[ ] fast_batch` / `[ ] sampled`');
    lines.push('- Cluster-level code & multi-dim labels (仅 `cluster_assign` 填写): ');
    lines.push('- Audit notes & boundary confusions: ');
    lines.push('');
  }

  lines.push('## 5. 噪音单元留痕（绝不删行）');
  lines.push('');
  if (noiseSummary.total_noise_units === 0) {
    lines.push('- 本语料未检出纯符号或空文本噪音单元。');
  } else {
    for (const [reason, info] of Object.entries(noiseSummary.by_reason)) {
      lines.push(`- \`${reason}\`：${info.units} 个唯一单元 / ${info.records} 条原始记录（示例单元：${info.sample_unit_ids.join(', ')}）`);
    }
    lines.push('- 执行 `corpus expand` 时请通过 `cluster_id: "NOISE"` 编码条目或 `--noise-code <label>` 显式赋码，确保 100% 原始 `record_id` 完整进入 `analysis-dataset.jsonl`。');
  }
  lines.push('');
  return `${lines.join('\n')}`;
}

// ---------------------------------------------------------------------------
// 1. corpus prepack
// ---------------------------------------------------------------------------

export async function cmdPrepack(argv) {
  const parsed = parseStrictArgs(argv, {
    values: [
      '--out-dir',
      '--entity-dict',
      '--threshold',
      '--max-clusters',
      '--min-cluster-size',
      '--sample-per-cluster',
      '--boundary-per-cluster',
      '--top-terms',
    ],
    aliases: {
      '--out': '--out-dir',
      '--dict': '--entity-dict',
    },
  });
  if (parsed.help) return { code: 0, stdout: PREPACK_HELP.trimEnd() };

  const corpusPath = parsed.positionals[0];
  const outDirArg = strFlag(parsed.flags, '--out-dir') ?? parsed.positionals[1];
  if (!corpusPath || !outDirArg) {
    cliFail('用法：node quali.mjs corpus prepack <normalized-corpus.jsonl> --out-dir <dir> [--entity-dict dict.json]');
  }

  const threshold = floatFlag(parsed.flags, '--threshold', 0.14, { min: 0.01, max: 0.95 });
  const maxClusters = intFlag(parsed.flags, '--max-clusters', 24, { min: 1, max: 200 });
  const minClusterSize = intFlag(parsed.flags, '--min-cluster-size', 2, { min: 1, max: 100 });
  const samplePerCluster = intFlag(parsed.flags, '--sample-per-cluster', 5, { min: 1, max: 50 });
  const boundaryPerCluster = intFlag(parsed.flags, '--boundary-per-cluster', 3, { min: 1, max: 50 });
  const topTermsLimit = intFlag(parsed.flags, '--top-terms', 8, { min: 1, max: 30 });
  const entityDictArg = strFlag(parsed.flags, '--entity-dict') ?? null;

  const t0 = Date.now();
  const { abs: absCorpus, sha256: corpusSha256, records } = loadCorpusStrict(corpusPath);
  if (records.length === 0) {
    cliFail(`${path.basename(absCorpus)} 为空，无法执行 corpus prepack`, 1);
  }

  const entityDict = entityDictArg ? loadEntityDict(entityDictArg) : null;

  // Step 1: Deterministic exact dedup + noise classification + optional entity pre-tags
  const unitByNorm = new Map();
  const unitsOrdered = [];
  for (const rec of records) {
    const rawText = String(rec.text ?? '');
    const { isNoise, reason, normalized } = classifyTextNoise(rawText);
    const dedupKey = `${isNoise ? 'N' : 'T'}\0${normalized}`;
    let entry = unitByNorm.get(dedupKey);
    if (!entry) {
      entry = {
        unit_id: '',
        text: rawText,
        normalized_text: normalized,
        text_sha256: sha256Text(normalized),
        is_noise: isNoise,
        noise_reason: reason,
        record_ids: [],
        pre_tags: entityDict ? applyEntityDict(rawText, entityDict.rules) : {},
        cluster_id: isNoise ? 'NOISE' : 'C01',
        centroid_similarity: 0,
        is_representative: false,
        is_boundary: false,
      };
      unitByNorm.set(dedupKey, entry);
      unitsOrdered.push(entry);
    }
    entry.record_ids.push(rec.record_id);
  }

  const padWidth = Math.max(4, String(unitsOrdered.length).length);
  for (let i = 0; i < unitsOrdered.length; i += 1) {
    unitsOrdered[i].unit_id = `U${String(i + 1).padStart(padWidth, '0')}`;
  }

  const noiseUnits = unitsOrdered.filter((u) => u.is_noise);
  const nonNoiseUnits = unitsOrdered.filter((u) => !u.is_noise);
  const noiseRecords = noiseUnits.reduce((acc, u) => acc + u.record_ids.length, 0);
  const nonNoiseRecords = nonNoiseUnits.reduce((acc, u) => acc + u.record_ids.length, 0);
  const exactDuplicateRecords = records.length - unitsOrdered.length;
  const preTaggedUnits = unitsOrdered.filter((u) => Object.keys(u.pre_tags).length > 0).length;

  // Step 2: Pure-Node 2–3gram TF-IDF rough clustering on unique non-noise units
  const clusterSummaries = clusterNonNoiseUnits(nonNoiseUnits, {
    threshold,
    maxClusters,
    minClusterSize,
    samplePerCluster,
    boundaryPerCluster,
    topTermsLimit,
    totalRecords: records.length,
    nonNoiseRecords,
  });

  const noiseByReason = {};
  for (const u of noiseUnits) {
    const key = u.noise_reason || 'noise';
    if (!noiseByReason[key]) noiseByReason[key] = { units: 0, records: 0, sample_unit_ids: [] };
    noiseByReason[key].units += 1;
    noiseByReason[key].records += u.record_ids.length;
    if (noiseByReason[key].sample_unit_ids.length < 5) {
      noiseByReason[key].sample_unit_ids.push(u.unit_id);
    }
  }

  const absOutDir = path.resolve(outDirArg);
  if (fs.existsSync(absOutDir) && !fs.statSync(absOutDir).isDirectory()) {
    cliFail(`--out-dir 必须是目录路径，但已存在同名文件：${absOutDir}`, 1);
  }
  fs.mkdirSync(absOutDir, { recursive: true });

  // Cluster-sorted ordering for unique-units.jsonl (core clusters -> C_RESIDUAL -> NOISE)
  const clusterRank = new Map();
  clusterSummaries.forEach((c, idx) => clusterRank.set(c.cluster_id, idx));
  clusterRank.set('NOISE', clusterSummaries.length + 1);

  const clusterSortedUnits = unitsOrdered.slice().sort((a, b) => {
    const ra = clusterRank.get(a.cluster_id) ?? 999999;
    const rb = clusterRank.get(b.cluster_id) ?? 999999;
    if (ra !== rb) return ra - rb;
    if (a.centroid_similarity !== b.centroid_similarity) return b.centroid_similarity - a.centroid_similarity;
    if (a.record_ids.length !== b.record_ids.length) return b.record_ids.length - a.record_ids.length;
    return cmpStr(a.unit_id, b.unit_id);
  });

  const unitToRecordIds = {};
  const clusterToUnitIds = {};
  for (const u of unitsOrdered) {
    unitToRecordIds[u.unit_id] = u.record_ids;
  }
  for (const c of clusterSummaries) {
    clusterToUnitIds[c.cluster_id] = c.unit_ids;
  }
  if (noiseUnits.length > 0) {
    clusterToUnitIds.NOISE = noiseUnits.map((u) => u.unit_id);
  }

  const recommendedScaleTier = records.length <= 300
    ? 'direct_small'
    : (records.length <= 3000 ? 'cluster_audited' : 'stratified_sampled');

  const unitMapDoc = {
    schema_version: '1.0',
    corpus_path: absCorpus,
    corpus_sha256: corpusSha256,
    total_records: records.length,
    unique_units: unitsOrdered.length,
    exact_duplicate_records: exactDuplicateRecords,
    dedup_ratio: roundRatio(exactDuplicateRecords, records.length),
    noise_units: noiseUnits.length,
    noise_records: noiseRecords,
    non_noise_units: nonNoiseUnits.length,
    non_noise_records: nonNoiseRecords,
    clusters_count: clusterSummaries.length,
    record_id_order: records.map((r) => r.record_id),
    units: unitsOrdered.map((u) => ({
      unit_id: u.unit_id,
      cluster_id: u.cluster_id,
      is_noise: u.is_noise,
      noise_reason: u.noise_reason,
      text_sha256: u.text_sha256,
      normalized_text: u.normalized_text,
      text_preview: u.text.replace(/\s+/g, ' ').trim().slice(0, 120),
      count: u.record_ids.length,
      record_ids: u.record_ids,
      ...(Object.keys(u.pre_tags).length > 0 ? { pre_tags: u.pre_tags } : {}),
    })),
    unit_to_record_ids: unitToRecordIds,
    cluster_to_unit_ids: clusterToUnitIds,
  };

  const uniqueUnitsRows = clusterSortedUnits.map((u) => ({
    unit_id: u.unit_id,
    cluster_id: u.cluster_id,
    is_noise: u.is_noise,
    noise_reason: u.noise_reason,
    count: u.record_ids.length,
    centroid_similarity: u.centroid_similarity,
    is_representative: u.is_representative,
    is_boundary: u.is_boundary,
    text: u.text,
    record_ids: u.record_ids,
    ...(Object.keys(u.pre_tags).length > 0 ? { pre_tags: u.pre_tags } : {}),
  }));

  const clustersDoc = {
    schema_version: '1.0',
    corpus_path: absCorpus,
    corpus_sha256: corpusSha256,
    parameters: {
      threshold,
      max_clusters: maxClusters,
      min_cluster_size: minClusterSize,
      sample_per_cluster: samplePerCluster,
      boundary_per_cluster: boundaryPerCluster,
      top_terms: topTermsLimit,
    },
    summary: {
      total_records: records.length,
      unique_units: unitsOrdered.length,
      exact_duplicate_records: exactDuplicateRecords,
      dedup_ratio: roundRatio(exactDuplicateRecords, records.length),
      noise_units: noiseUnits.length,
      noise_records: noiseRecords,
      non_noise_units: nonNoiseUnits.length,
      non_noise_records: nonNoiseRecords,
      clusters_count: clusterSummaries.length,
      pre_tagged_units: preTaggedUnits,
      recommended_scale_tier: recommendedScaleTier,
    },
    noise_summary: {
      total_noise_units: noiseUnits.length,
      total_noise_records: noiseRecords,
      by_reason: noiseByReason,
    },
    clusters: clusterSummaries,
  };

  const unitMapPath = writeJsonFile(path.join(absOutDir, 'unit-map.json'), unitMapDoc);
  const uniqueUnitsPath = writeJsonlFile(path.join(absOutDir, 'unique-units.jsonl'), uniqueUnitsRows);
  const clustersPath = writeJsonFile(path.join(absOutDir, 'clusters.json'), clustersDoc);
  const auditMdPath = path.join(absOutDir, 'cluster-audit.md');
  fs.writeFileSync(auditMdPath, renderClusterAuditMarkdown(clustersDoc), 'utf8');

  return {
    code: 0,
    stdout: JSON.stringify({
      ok: true,
      command: 'corpus prepack',
      corpus_path: absCorpus,
      out_dir: absOutDir,
      artifacts: {
        unit_map: unitMapPath,
        unique_units: uniqueUnitsPath,
        clusters: clustersPath,
        cluster_audit: auditMdPath,
      },
      total_records: records.length,
      unique_units: unitsOrdered.length,
      exact_duplicate_records: exactDuplicateRecords,
      dedup_ratio: roundRatio(exactDuplicateRecords, records.length),
      noise_units: noiseUnits.length,
      noise_records: noiseRecords,
      non_noise_units: nonNoiseUnits.length,
      non_noise_records: nonNoiseRecords,
      clusters_count: clusterSummaries.length,
      pre_tagged_units: preTaggedUnits,
      recommended_scale_tier: recommendedScaleTier,
      elapsed_ms: Date.now() - t0,
    }, null, 2),
  };
}

// ---------------------------------------------------------------------------
// 2. corpus expand (lossless 100% row-expansion into immutable analysis-dataset.jsonl)
// ---------------------------------------------------------------------------

const PREPACK_SCAFFOLD_KEYS = new Set([
  'unit_id',
  'cluster_id',
  'record_ids',
  'normalized_text',
  'text_sha256',
  'text_preview',
  'count',
  'centroid_similarity',
  'is_representative',
  'is_boundary',
  'sample_record_ids',
  'pre_tags',
]);

function resolveUnitMapFile(unitMapArg) {
  const abs = path.resolve(unitMapArg);
  if (!fs.existsSync(abs)) {
    cliFail(`找不到 --unit-map 路径：${abs}`, 1);
  }
  if (fs.statSync(abs).isDirectory()) {
    const candidate = path.join(abs, 'unit-map.json');
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) {
      cliFail(`prepack 目录中未找到 unit-map.json：${abs}`, 1);
    }
    return candidate;
  }
  return abs;
}

function loadAndValidateUnitMap(unitMapArg, corpusById) {
  const absUnitMap = resolveUnitMapFile(unitMapArg);
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(absUnitMap, 'utf8'));
  } catch (err) {
    cliFail(`unit-map.json 解析失败 (${absUnitMap})：${err.message}`, 1);
  }
  if (!doc || typeof doc !== 'object' || !Array.isArray(doc.units)) {
    cliFail(`unit-map.json 格式无效（缺少 units 数组）：${absUnitMap}`, 1);
  }

  const unitById = new Map();
  const unitByRecordId = new Map();
  const validClusterIds = new Set();
  const hasMapDict = doc.unit_to_record_ids && typeof doc.unit_to_record_ids === 'object' && !Array.isArray(doc.unit_to_record_ids);

  for (let i = 0; i < doc.units.length; i += 1) {
    const u = doc.units[i];
    if (!u || typeof u !== 'object') {
      cliFail(`unit-map.json 第 ${i + 1} 个单元格式无效`, 1);
    }
    const uid = typeof u.unit_id === 'string' ? u.unit_id.trim() : '';
    if (!uid) cliFail(`unit-map.json 第 ${i + 1} 个单元缺少 unit_id`, 1);
    if (unitById.has(uid)) cliFail(`unit-map.json 存在重复 unit_id：${uid}`, 1);

    const recIds = Array.isArray(u.record_ids)
      ? u.record_ids.map((id) => String(id).trim()).filter(Boolean)
      : (hasMapDict && Array.isArray(doc.unit_to_record_ids[uid])
        ? doc.unit_to_record_ids[uid].map((id) => String(id).trim()).filter(Boolean)
        : null);
    if (!recIds || recIds.length === 0) {
      cliFail(`unit-map.json 单元 ${uid} 缺少非空 record_ids 列表`, 1);
    }
    if (hasMapDict && Array.isArray(doc.unit_to_record_ids[uid])) {
      const dictIds = doc.unit_to_record_ids[uid].map((id) => String(id).trim());
      if (!deepEqualValues(recIds, dictIds)) {
        cliFail(`unit-map.json 单元 ${uid} 的 units[].record_ids 与 unit_to_record_ids 不一致`, 1);
      }
    }

    const clusterId = typeof u.cluster_id === 'string' && u.cluster_id.trim()
      ? u.cluster_id.trim()
      : (u.is_noise ? 'NOISE' : '');
    if (clusterId) validClusterIds.add(clusterId);

    const normalizedUnit = {
      unit_id: uid,
      cluster_id: clusterId,
      is_noise: Boolean(u.is_noise),
      noise_reason: u.noise_reason ?? null,
      normalized_text: typeof u.normalized_text === 'string' ? u.normalized_text : null,
      record_ids: recIds,
      pre_tags: u.pre_tags && typeof u.pre_tags === 'object' && !Array.isArray(u.pre_tags) ? u.pre_tags : {},
    };
    unitById.set(uid, normalizedUnit);

    for (const rid of recIds) {
      if (!corpusById.has(rid)) {
        cliFail(`unit-map.json 单元 ${uid} 引用了不存在于输入语料的未知 record_id：${rid}`, 1);
      }
      if (unitByRecordId.has(rid)) {
        cliFail(`unit-map.json 存在重复映射的 record_id：${rid}（已在 ${unitByRecordId.get(rid).unit_id} 与 ${uid} 重复出现）`, 1);
      }
      unitByRecordId.set(rid, normalizedUnit);
    }
  }

  const missingInMap = [];
  for (const rid of corpusById.keys()) {
    if (!unitByRecordId.has(rid)) missingInMap.push(rid);
  }
  if (missingInMap.length > 0) {
    cliFail(
      `unit-map.json 与输入语料不一致，遗漏了 ${missingInMap.length} 条原始 record_id（示例：${missingInMap.slice(0, 10).join(', ')}）`,
      1,
    );
  }
  if (hasMapDict) {
    const dictKeys = Object.keys(doc.unit_to_record_ids);
    if (dictKeys.length !== unitById.size || dictKeys.some((k) => !unitById.has(k))) {
      cliFail(`unit-map.json 的 unit_to_record_ids 键集合与 units[] 不一致`, 1);
    }
  }

  return { absUnitMap, unitById, unitByRecordId, validClusterIds };
}

function loadCodedEntries(filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    cliFail(`找不到编码文件：${abs}`, 1);
  }
  const raw = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!raw) return { abs, entries: [] };

  const ext = path.extname(abs).toLowerCase();
  if (ext === '.json' || raw.startsWith('[')) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      cliFail(`编码 JSON 文件解析失败 (${abs})：${err.message}`, 1);
    }
    let arr;
    if (Array.isArray(parsed)) arr = parsed;
    else if (parsed && typeof parsed === 'object') {
      arr = parsed.rows ?? parsed.units ?? parsed.clusters ?? parsed.entries ?? null;
    }
    if (!Array.isArray(arr)) {
      cliFail(`编码 JSON 文件必须是数组或含 rows/units/clusters/entries 数组的对象：${abs}`, 1);
    }
    return { abs, entries: arr.map((row, idx) => ({ row, loc: `${path.basename(abs)}[${idx}]` })) };
  }

  const lines = raw.split(/\r\n|\n|\r/);
  const entries = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (err) {
      cliFail(`编码 JSONL 解析失败 (${abs}:${i + 1})：${err.message}`, 1);
    }
    entries.push({ row: obj, loc: `${path.basename(abs)}:${i + 1}` });
  }
  return { abs, entries };
}

function verifyRecordOriginUnmutated(row, corpusRec, loc) {
  const errs = validateRecordOriginColumns(row, corpusRec, { label: loc });
  if (errs.length > 0) {
    cliFail(errs[0].message, 1);
  }
}

function extractCodedPayload(row, { granularity, unit = null, loc }) {
  const attrs = {};
  for (const [k, v] of Object.entries(row)) {
    if (IMMUTABLE_ORIGIN_FIELD_SET.has(k)) continue;
    if (PREPACK_SCAFFOLD_KEYS.has(k)) continue;
    // Strip default non-noise scaffolding copied verbatim from unique-units.jsonl
    if (granularity === 'unit' && unit && !unit.is_noise) {
      if (k === 'is_noise' && v === false) continue;
      if (k === 'noise_reason' && (v === null || v === undefined)) continue;
    }
    attrs[k] = v;
  }
  if (Object.keys(attrs).length === 0) {
    cliFail(`${loc} 编码条目缺少有效语义属性列（如 code / codes / sentiment）`, 1);
  }
  return attrs;
}

function isNonEmptyUpstreamValue(val) {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string') return val.trim() !== '';
  if (Array.isArray(val)) return val.length > 0;
  return true;
}

export async function cmdExpand(argv) {
  const parsed = parseStrictArgs(argv, {
    booleans: ['--include-pre-tags', '--allow-uncoded', '--keep-prepack-meta'],
    values: ['--unit-map', '--out', '--noise-code', '--conflict-prefix', '--uncoded-code'],
    multiValues: ['--coded'],
  });
  if (parsed.help) return { code: 0, stdout: EXPAND_HELP.trimEnd() };

  const corpusPath = parsed.positionals[0];
  const unitMapArg = strFlag(parsed.flags, '--unit-map');
  const outPath = strFlag(parsed.flags, '--out');
  const codedPaths = parsed.flags['--coded'] ?? [];
  if (!corpusPath || !unitMapArg || !outPath || codedPaths.length === 0) {
    cliFail('用法：node quali.mjs corpus expand <normalized-corpus.jsonl> --unit-map <unit-map.json|prepack-dir> --coded <coded.jsonl> --out <analysis-dataset.jsonl>');
  }

  const noiseCode = strFlag(parsed.flags, '--noise-code') ?? null;
  const includePreTags = Boolean(parsed.flags['--include-pre-tags']);
  const allowUncoded = Boolean(parsed.flags['--allow-uncoded']);
  const uncodedCode = strFlag(parsed.flags, '--uncoded-code');
  const keepPrepackMeta = Boolean(parsed.flags['--keep-prepack-meta']);
  const conflictPrefix = strFlag(parsed.flags, '--conflict-prefix') ?? null;
  if (conflictPrefix !== null && conflictPrefix.trim() === '') {
    cliFail('--conflict-prefix 不能为空字符串');
  }

  const { abs: absCorpus, records: corpusRecords } = loadCorpusStrict(corpusPath);
  if (corpusRecords.length === 0) {
    cliFail(`${path.basename(absCorpus)} 为空，无法执行 corpus expand`, 1);
  }
  const corpusById = new Map(corpusRecords.map((r) => [r.record_id, r]));

  const { absUnitMap, unitById, unitByRecordId, validClusterIds } = loadAndValidateUnitMap(unitMapArg, corpusById);

  const clusterCoded = new Map();
  const unitCoded = new Map();
  const recordCoded = new Map();
  const absCodedPaths = [];

  for (const cp of codedPaths) {
    const { abs, entries } = loadCodedEntries(cp);
    absCodedPaths.push(abs);
    for (const { row, loc } of entries) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) {
        cliFail(`${loc} 编码条目必须是 JSON 对象`, 1);
      }
      const rid = !isBlank(row.record_id) ? String(row.record_id).trim() : null;
      const uid = !isBlank(row.unit_id) ? String(row.unit_id).trim() : null;
      const cid = !isBlank(row.cluster_id) ? String(row.cluster_id).trim() : null;

      if (rid) {
        const corpusRec = corpusById.get(rid);
        if (!corpusRec) {
          cliFail(`${loc} 引用了不存在于输入语料的未知 record_id：${rid}`, 1);
        }
        if (recordCoded.has(rid)) {
          cliFail(`${loc} 存在重复的 record_id 编码条目：${rid}`, 1);
        }
        verifyRecordOriginUnmutated(row, corpusRec, loc);
        recordCoded.set(rid, extractCodedPayload(row, { granularity: 'record', loc }));
      } else if (uid) {
        const unit = unitById.get(uid);
        if (!unit) {
          cliFail(`${loc} 引用了不存在于 unit-map.json 的未知 unit_id：${uid}`, 1);
        }
        if (unitCoded.has(uid)) {
          cliFail(`${loc} 存在重复的 unit_id 编码条目：${uid}`, 1);
        }
        if (cid && unit.cluster_id && cid !== unit.cluster_id) {
          cliFail(`${loc} 单元 ${uid} 的 cluster_id="${cid}" 与 unit-map.json 中的 "${unit.cluster_id}" 不一致`, 1);
        }
        for (const field of IMMUTABLE_ORIGIN_FIELDS) {
          if (field === 'text') {
            if (row.text !== undefined && unit.normalized_text !== null) {
              if (normalizeDedupText(row.text) !== unit.normalized_text) {
                cliFail(`${loc} 单元 ${uid} 的文本内容与原始语料不一致（禁止篡改原始列 text）`, 1);
              }
            }
          } else if (row[field] !== undefined) {
            cliFail(`${loc} unit_id 级编码行禁止携带或改写不可变原始列 ${field}`, 1);
          }
        }
        unitCoded.set(uid, extractCodedPayload(row, { granularity: 'unit', unit, loc }));
      } else if (cid) {
        if (!validClusterIds.has(cid)) {
          cliFail(`${loc} 引用了不存在于 unit-map.json 的未知 cluster_id：${cid}`, 1);
        }
        if (clusterCoded.has(cid)) {
          cliFail(`${loc} 存在重复的 cluster_id 编码条目：${cid}`, 1);
        }
        for (const field of IMMUTABLE_ORIGIN_FIELDS) {
          if (row[field] !== undefined) {
            cliFail(`${loc} cluster_id 级编码行禁止携带或改写不可变原始列 ${field}`, 1);
          }
        }
        clusterCoded.set(cid, extractCodedPayload(row, { granularity: 'cluster', loc }));
      } else {
        cliFail(`${loc} 编码条目缺少 record_id / unit_id / cluster_id 主键`, 1);
      }
    }
  }

  const byGranularity = {
    record_override: 0,
    unit_level: 0,
    cluster_level: 0,
    noise_default: 0,
    uncoded_preserved: 0,
  };
  const uncoveredRecordIds = [];
  const pendingRows = [];
  const collidingColumns = new Set();

  for (const corpusRec of corpusRecords) {
    const rid = corpusRec.record_id;
    const unit = unitByRecordId.get(rid);
    const cAttrs = unit.cluster_id ? (clusterCoded.get(unit.cluster_id) ?? null) : null;
    const uAttrs = unitCoded.get(unit.unit_id) ?? null;
    const rAttrs = recordCoded.get(rid) ?? null;

    let mergedCoded = null;
    if (rAttrs || uAttrs || cAttrs) {
      mergedCoded = {
        ...(cAttrs ?? {}),
        ...(uAttrs ?? {}),
        ...(rAttrs ?? {}),
      };
      if (rAttrs) byGranularity.record_override += 1;
      else if (uAttrs) byGranularity.unit_level += 1;
      else byGranularity.cluster_level += 1;

      if (unit.is_noise) {
        if (mergedCoded.is_noise === undefined) mergedCoded.is_noise = true;
        if (mergedCoded.noise_reason === undefined) mergedCoded.noise_reason = unit.noise_reason;
      }
    } else if (unit.is_noise && noiseCode !== null) {
      mergedCoded = {
        code: noiseCode,
        is_noise: true,
        noise_reason: unit.noise_reason,
      };
      byGranularity.noise_default += 1;
    } else if (allowUncoded) {
      mergedCoded = {
        code: uncodedCode !== undefined ? uncodedCode : null,
      };
      if (unit.is_noise) {
        mergedCoded.is_noise = true;
        mergedCoded.noise_reason = unit.noise_reason;
      }
      byGranularity.uncoded_preserved += 1;
    } else {
      uncoveredRecordIds.push(rid);
      continue;
    }

    if (includePreTags && unit.pre_tags) {
      for (const [field, tags] of Object.entries(unit.pre_tags)) {
        if (mergedCoded[field] === undefined && !Object.prototype.hasOwnProperty.call(corpusRec, field)) {
          mergedCoded[field] = structuredClone(tags);
        }
      }
    }

    if (keepPrepackMeta) {
      if (mergedCoded.prepack_unit_id === undefined) mergedCoded.prepack_unit_id = unit.unit_id;
      if (mergedCoded.prepack_cluster_id === undefined) mergedCoded.prepack_cluster_id = unit.cluster_id;
    }

    // Detect upstream derived column collisions before assembling rows so --conflict-prefix renames consistently across all rows
    for (const [k, newVal] of Object.entries(mergedCoded)) {
      if (IMMUTABLE_ORIGIN_FIELD_SET.has(k)) continue;
      if (Object.prototype.hasOwnProperty.call(corpusRec, k) && isNonEmptyUpstreamValue(corpusRec[k])) {
        if (!deepEqualValues(corpusRec[k], newVal)) {
          if (!conflictPrefix) {
            cliFail(
              `编码列 "${k}" 与上游底表记录 ${rid} 既有派生列冲突（禁止静默覆盖上游值）；请改用独立校准列名或传入 --conflict-prefix <前缀>（如 calibrated_）保留上游列`,
              1,
            );
          }
          collidingColumns.add(k);
        }
      }
    }

    pendingRows.push({ corpusRec, mergedCoded });
  }

  if (uncoveredRecordIds.length > 0) {
    cliFail(
      `遗漏了 ${uncoveredRecordIds.length} 条原始 record_id 未获得编码覆盖（禁止删行破坏分母；示例：${uncoveredRecordIds.slice(0, 10).join(', ')}）。请补全编码、传 --noise-code 处理噪音，或对抽样路线使用 --allow-uncoded`,
      1,
    );
  }

  const conflictRenames = new Map();
  const outputRows = [];
  for (const { corpusRec, mergedCoded } of pendingRows) {
    const rid = corpusRec.record_id;
    // Assemble immutable snapshot row: origin columns -> existing upstream derived columns -> new coded columns
    const outRow = {};
    for (const field of IMMUTABLE_ORIGIN_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(corpusRec, field)) {
        outRow[field] = structuredClone(corpusRec[field]);
      }
    }
    const upstreamDerivedKeys = new Set();
    for (const [k, v] of Object.entries(corpusRec)) {
      if (IMMUTABLE_ORIGIN_FIELD_SET.has(k)) continue;
      upstreamDerivedKeys.add(k);
      outRow[k] = structuredClone(v);
    }

    for (const [k, newVal] of Object.entries(mergedCoded)) {
      if (IMMUTABLE_ORIGIN_FIELD_SET.has(k)) continue;
      if (collidingColumns.has(k)) {
        const targetKey = `${conflictPrefix}${k}`;
        if (IMMUTABLE_ORIGIN_FIELD_SET.has(targetKey)) {
          cliFail(`--conflict-prefix 生成的目标列名 "${targetKey}" 与不可变原始列重名`, 1);
        }
        if (upstreamDerivedKeys.has(targetKey) && isNonEmptyUpstreamValue(corpusRec[targetKey]) && !deepEqualValues(corpusRec[targetKey], newVal)) {
          cliFail(`--conflict-prefix 生成的目标列名 "${targetKey}" 同样与上游底表记录 ${rid} 既有派生列冲突`, 1);
        }
        outRow[targetKey] = structuredClone(newVal);
        const stat = conflictRenames.get(k) ?? { original: k, written_as: targetKey, rows_affected: 0 };
        stat.rows_affected += 1;
        conflictRenames.set(k, stat);
        continue;
      }
      outRow[k] = structuredClone(newVal);
    }

    outputRows.push(outRow);
  }

  // Final defense-in-depth invariant verification reusing dataset-snapshot.mjs
  const snapCheck = validateDatasetSnapshot(outputRows, corpusById, {
    label: path.basename(path.resolve(outPath)),
    requireFullCoverage: true,
  });
  if (snapCheck.errors.length > 0) {
    cliFail(snapCheck.errors.slice(0, 5).map((e) => e.message).join('\n'), 1);
  }

  const writeRes = writeImmutableDatasetSnapshot(outPath, outputRows, {
    forbiddenPaths: [absCorpus, absUnitMap, ...absCodedPaths],
  });
  if (!writeRes.ok) {
    cliFail(writeRes.error, 1);
  }

  return {
    code: 0,
    stdout: JSON.stringify({
      ok: true,
      command: 'corpus expand',
      corpus_path: absCorpus,
      unit_map_path: absUnitMap,
      coded_paths: absCodedPaths,
      out_path: writeRes.path,
      out_sha256: writeRes.sha256,
      total_corpus_records: corpusRecords.length,
      expanded_records: writeRes.row_count,
      coverage_ratio: roundRatio(writeRes.row_count, corpusRecords.length),
      by_granularity: byGranularity,
      semantic_columns: summarizeSemanticColumns(outputRows),
      ...(conflictRenames.size > 0 ? { renamed_conflict_columns: [...conflictRenames.values()] } : {}),
    }, null, 2),
  };
}

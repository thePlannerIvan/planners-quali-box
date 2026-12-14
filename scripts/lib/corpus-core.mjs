/**
 * planners-quali-box 原生零重型 ML 语料工具箱（corpus-core）。
 *
 * 100% 面向 normalized-corpus.jsonl / analysis-dataset.jsonl 运行，零外部 npm / ML 依赖，全程保留 record_id：
 * - profile    语料体检（逻辑记录分布、时间跨度、分组构成、说话者集中度、精确/近似重复与模板刷屏检测）
 * - sample     确定性带种子抽样（stratified / extremes / tail / boundary / random）
 * - search     原文检索（关键词 / 正则 / 否定 / 转折张力 / 元数据过滤）
 * - group      语料归组（--by actor 说话者时间线；--by thread 回复父子链与成员互动深度）
 * - prepack    聚类审计预处理（精确去重映射、噪音标记、可选词典预标与 2–3gram TF-IDF 粗聚类）
 * - expand     无损编码展开回写（将簇/单元/记录级编码还原为不可变 analysis-dataset.jsonl 快照）
 * - aggregate  分析底表聚合（优先消费 analysis-dataset.jsonl 并兼容存量 coded-corpus.jsonl，校验 record_id 与不可变原始列，输出多维频次/交叉表/互斥分区与 metrics-ledger.json）
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cliFail, intFlag, isBlank, parseStrictArgs, strFlag } from './cli-args.mjs';
import {
  inferDatasetKind,
  mergeImmutableSnapshotRows,
  resolveAnalysisDatasetPath,
  resolveNormalizedCorpusPath,
  validateDatasetSnapshot,
  writeImmutableDatasetSnapshot,
} from './dataset-snapshot.mjs';
import {
  cmdExpand,
  cmdPrepack,
  EXPAND_HELP,
  PREPACK_HELP,
} from './corpus-prepack.mjs';

export const CORPUS_HELP = `用法：
  node quali.mjs corpus <子命令> [参数]
  node quali.mjs corpus <子命令> --help

子命令：
  profile    语料体检（逻辑记录分布、时间跨度、分组/角色构成、说话者集中度、精确/近似重复与模板刷屏检测）
  sample     可复现抽样（stratified / extremes / tail / boundary / random，保留完整 record_id 与上下文）
  search     原文检索（关键词、正则、否定、内置中英文转折/张力模式与元数据过滤，输出 record_id 与命中片段）
  group      语料归组（--by actor 按说话者时间线归组；--by thread 重建回复父子链与成员互动深度）
  prepack    零重型依赖聚类审计预处理（精确去重与无损 unit_id->record_id[] 映射、纯符号/空文本噪音标记、可选词典预标、2–3gram TF-IDF 粗聚类与 cluster-audit.md 脚手架）
  expand     无损编码展开回写（将簇级/单元级/记录级编码 100% 还原至不可变 analysis-dataset.jsonl 快照，保留全部原始列与上游属性并阻断静默覆盖）
  aggregate  分析底表聚合（优先消费不可变 analysis-dataset.jsonl，向后兼容 coded-corpus.jsonl；强校验 record_id 与不可变原始列，汇总单值/数组型多维语义列、交叉表与互斥分区并写入 metrics-ledger.json）
`;

export const CORPUS_SUBCOMMAND_HELP = {
  profile: `用法：
  node quali.mjs corpus profile <normalized-corpus.jsonl> [选项]

选项：
  --out <profile.json>        将体检 JSON 写入指定文件（stdout 输出摘要回执）
  --top <n>                   高频说话者与重复组展示上限（默认 10）
  --burst-threshold <n>       模板/近似重复刷屏告警最小条数阈值（默认 3）
`,
  sample: `用法：
  node quali.mjs corpus sample <normalized-corpus.jsonl> --strategy <stratified|extremes|tail|boundary|random> --n <k> [选项]

选项：
  --strategy <mode>           抽样策略：stratified | extremes | tail | boundary | random
  --n <k>                     目标抽样条数（正整数）
  --by <field>                分层字段（默认 group，支持 dataset_id / source_id / evidence_role / raw_meta.xxx）
  --seed <int>                确定性随机种子（默认 42）
  --out <sample.jsonl>        输出 JSONL 文件路径（每行保留完整原始记录与 record_id）
`,
  search: `用法：
  node quali.mjs corpus search <normalized-corpus.jsonl> [选项]

选项：
  --query <text>              关键词子串检索（可重复传入，按 OR 匹配）
  --regex <pattern>           正则表达式检索
  --contrastive               启用内置中英文转折与张力模式（但是/然而/虽然…但/本来…结果/以前…现在/可是/反而/却/however/instead…）
  --negation                  启用内置否定与质疑模式（不是/并非/不如/未必/not/never…）
  --exclude <text>            排除包含指定词的记录（可重复传入）
  --dataset <id>              按 dataset_id 过滤
  --source <id>               按 source_id 过滤
  --group <val>               按 group 过滤
  --role <role>               按 evidence_role 过滤
  --actor <name>              按 actor_identity 过滤
  --in-context                同时匹配 context 字段
  --case-sensitive            区分大小写
  --limit <n>                 最大返回条数（默认 50；0 表示不截断）
  --out <results.json>        将检索结果写入 JSON 文件
`,
  group: `用法：
  node quali.mjs corpus group <normalized-corpus.jsonl> --by <actor|thread> [选项]

选项：
  --by <actor|thread>         归组方式：actor（按说话者时间线）或 thread（按回复父子链与上下文）
  --min-size <n>              最小归组记录数（默认 1）
  --include-unknown           按 actor 归组时是否包含 unknown 匿名说话者（默认跳过并单独计数）
  --limit <n>                 最大返回组数（默认 50；0 表示不截断）
  --out <groups.json>         将归组结果写入 JSON 文件
`,
  aggregate: `用法：
  node quali.mjs corpus aggregate <analysis-dataset.jsonl|coded-corpus.jsonl|run-dir> [--corpus <normalized-corpus.jsonl>] [选项]

优先消费不可变分析底表 analysis-dataset.jsonl（传入 <run-dir> 时自动按 analysis-dataset.jsonl > coded-corpus.jsonl 解析），
向后透明兼容存量 coded-corpus.jsonl；强制校验全部 record_id 与不可变原始列零篡改，支持单值与数组型多维语义属性列聚合及宽表快照落盘。

选项：
  --corpus <path>             规范化语料 normalized-corpus.jsonl 路径（传入 <run-dir> 或同目录存在时可自动发现；用于强校验 record_id、不可变原始列与回查元数据）
  --by <field>                主聚合字段名（默认 code；支持单值标量/布尔或数组型多标签列）
  --cross <field>             可选：交叉分组字段（支持单值及数组型多维语义列；优先取底表字段，否则自动回查 normalized-corpus 的 group/dataset_id/evidence_role/raw_meta.xxx）
  --dims <c1,c2,...>          可选：同步汇总的附加多维语义列（逗号分隔或重复传参，支持单值与数组型列；若传 --out 则一并写入 metrics-ledger.json）
  --partition <id>            可选：主聚合字段的互斥分区 ID（仅当单标签且分类之和 === 分母时允许写入，多标签或不等时硬拦截）
  --include-uncoded           统计时将空编码记录归入 (uncoded) 桶并纳入分母
  --filter <desc>             可选：自定义指标分母筛选说明
  --max-ids <n>               每个指标与交叉单元格保留的 sample_record_ids 上限（默认 50）
  --out <metrics-ledger.json> 输出或增量更新 metrics-ledger.json
  --out-dataset <path>        可选：合并不可变原始列与全部多维语义属性列，写出新的不可变 analysis-dataset.jsonl 快照（禁止原地覆写输入文件）
`,
  prepack: PREPACK_HELP,
  expand: EXPAND_HELP,
};

// ---------------------------------------------------------------------------
// 公共语料加载与基础工具
// ---------------------------------------------------------------------------

export function loadJsonl(filePath, { requireRecordId = true } = {}) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    cliFail(`找不到语料文件：${abs}`, 1);
  }
  const content = fs.readFileSync(abs, 'utf8');
  const lines = content.split(/\r\n|\n|\r/);
  const records = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = (i === 0 ? lines[i].replace(/^\uFEFF/, '') : lines[i]).trim();
    if (!line) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (err) {
      cliFail(`JSONL 解析失败 (${abs}:${i + 1})：${err.message}`, 1);
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      cliFail(`JSONL 第 ${i + 1} 行不是对象：${abs}`, 1);
    }
    if (obj.record_id !== undefined && obj.record_id !== null) {
      obj.record_id = String(obj.record_id).trim();
    }
    if (requireRecordId && isBlank(obj.record_id)) {
      cliFail(`语料第 ${i + 1} 行缺少 record_id：${abs}`, 1);
    }
    records.push(obj);
  }
  return { abs, records };
}

export function getFieldValue(record, fieldPath) {
  if (!record || !fieldPath) return undefined;
  if (Object.prototype.hasOwnProperty.call(record, fieldPath)) return record[fieldPath];
  const parts = String(fieldPath).split('.');
  let cur = record;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[part];
  }
  if (cur !== undefined) return cur;
  if (record.raw_meta && typeof record.raw_meta === 'object') {
    if (Object.prototype.hasOwnProperty.call(record.raw_meta, fieldPath)) return record.raw_meta[fieldPath];
    let rawCur = record.raw_meta;
    for (const part of parts) {
      if (rawCur === null || rawCur === undefined || typeof rawCur !== 'object') return undefined;
      rawCur = rawCur[part];
    }
    return rawCur;
  }
  return undefined;
}

export function parseTimestampMs(raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : (raw > 1e9 ? raw * 1000 : null);
  }
  const s = String(raw).trim();
  if (!s) return null;
  if (/^\d{10}$/.test(s)) return Number(s) * 1000;
  if (/^\d{13}$/.test(s)) return Number(s);
  const normalized = s
    .replace(/^(\d{4})[./年](\d{1,2})[./月](\d{1,2})日?/, (_, y, m, d) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`)
    .replace(' ', 'T');
  const parsed = Date.parse(normalized);
  if (Number.isFinite(parsed)) return parsed;
  const fallback = Date.parse(s);
  return Number.isFinite(fallback) ? fallback : null;
}

function roundRatio(num, den, digits = 4) {
  if (!den) return 0;
  const factor = 10 ** digits;
  return Math.round((num / den) * factor) / factor;
}

function percentile(sortedNums, p) {
  if (sortedNums.length === 0) return 0;
  const idx = (sortedNums.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedNums[lo];
  return Math.round((sortedNums[lo] + (sortedNums[hi] - sortedNums[lo]) * (idx - lo)) * 10) / 10;
}

function writeJsonFile(outPath, data) {
  const abs = path.resolve(outPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return abs;
}

// ---------------------------------------------------------------------------
// 共享正则模式（转折/张力 & 否定/质疑）与确定性 Mulberry32 PRNG
// ---------------------------------------------------------------------------

export const CONTRASTIVE_RE = /(?:但是|然而|虽然.{0,30}?但|本来.{0,30}?结果|以前.{0,30}?现在|原本.{0,30}?现在|可是|反而|却|不过|只是|尽管.{0,30}?还是|嘴上.{0,20}?其实|表面.{0,20}?实际|\binstead\b|\bhowever\b|\bused to\b.{0,40}?\bnow\b|\bbut actually\b|\bon the other hand\b|\byet\b)/giu;

export const NEGATION_RE = /(?:不是|并非|并不|没觉得|不如|不再|别买|不要|不会再|未必|不一定|谈不上|算不上|根本不|完全不|从不|不再相信|后悔|踩雷|劝退|失望|\bnot\b|\bnever\b|\bno longer\b|\bdon't\b|\bdoesn't\b|\bwon't\b|\bisn't\b|\bhardly\b|\bregret\b|\bdisappointed\b)/giu;

function mulberry32(seed) {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededShuffle(items, rng) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ---------------------------------------------------------------------------
// 文本规范化 + 纯 Node 模板骨架与 16-Hash MinHash LSH 近似重复检测
// ---------------------------------------------------------------------------

function normalizeExactText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTemplateSkeleton(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, 'U')
    .replace(/@[\p{L}\p{N}_-]+/gu, 'A')
    .replace(/#[^#\s]{1,30}#/g, 'T')
    .replace(/\d+(?:\.\d+)?/g, 'N')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();
}

function fnv1a32(str, start, len) {
  let h = 0x811c9dc5;
  for (let i = 0; i < len; i += 1) {
    h ^= str.charCodeAt(start + i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const MINHASH_SEEDS = new Uint32Array([
  0x243f6a88, 0x85a308d3, 0x13198a2e, 0x03707344,
  0xa4093822, 0x299f31d0, 0x082efa98, 0xec4e6c89,
  0x452821e6, 0x38d01377, 0xbe5466cf, 0x34e90c6c,
  0xc0ac29b7, 0xc97c50dd, 0x3f84d5b5, 0xb5470917,
]);

function extractShingleHashes(skeleton) {
  const n = skeleton.length;
  // Consistent 3-char shingles across all lengths eliminate the k=3/k=4 similarity cliff at length 13 <-> 14.
  const k = 3;
  if (n < k) return null;
  const set = new Set();
  for (let i = 0; i <= n - k; i += 1) {
    set.add(fnv1a32(skeleton, i, k));
  }
  return set;
}

function computeMinHash(shingles) {
  const sig = new Uint32Array(16);
  sig.fill(0xffffffff);
  for (const h of shingles) {
    for (let s = 0; s < 16; s += 1) {
      let x = (h ^ MINHASH_SEEDS[s]) >>> 0;
      x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
      x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0;
      x = (x ^ (x >>> 16)) >>> 0;
      if (x < sig[s]) sig[s] = x;
    }
  }
  return sig;
}

function jaccardSimilarity(setA, setB) {
  const [small, large] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
  if (small.size === 0) return 0;
  // 长度剪枝：若最大可能 Jaccard 仍低于 0.70 则直接返回
  if (small.size / large.size < 0.70) return 0;
  let inter = 0;
  for (const h of small) {
    if (large.has(h)) inter += 1;
  }
  const union = small.size + large.size - inter;
  return union === 0 ? 0 : inter / union;
}

function detectDuplicatesAndBursts(records, { topLimit, burstThreshold }) {
  const exactMap = new Map();
  const skeletonMap = new Map();

  for (const rec of records) {
    const rawText = String(rec.text ?? '').trim();
    if (!rawText) continue;

    const exactKey = normalizeExactText(rawText);
    if (!exactKey) continue;
    let exGroup = exactMap.get(exactKey);
    if (!exGroup) {
      exGroup = { preview: rawText.slice(0, 100), count: 0, actors: new Set(), sample_record_ids: [] };
      exactMap.set(exactKey, exGroup);
    }
    exGroup.count += 1;
    if (rec.actor_identity) exGroup.actors.add(rec.actor_identity);
    if (exGroup.sample_record_ids.length < 10) exGroup.sample_record_ids.push(rec.record_id);

    const skel = normalizeTemplateSkeleton(rawText);
    if (skel.length >= 6) {
      let skGroup = skeletonMap.get(skel);
      if (!skGroup) {
        skGroup = {
          skeleton: skel,
          preview: rawText.slice(0, 100),
          count: 0,
          exactKeys: new Set(),
          actors: new Set(),
          sample_record_ids: [],
        };
        skeletonMap.set(skel, skGroup);
      }
      skGroup.count += 1;
      skGroup.exactKeys.add(exactKey);
      if (rec.actor_identity) skGroup.actors.add(rec.actor_identity);
      if (skGroup.sample_record_ids.length < 10) skGroup.sample_record_ids.push(rec.record_id);
    }
  }

  let exactDuplicateGroups = 0;
  let exactDuplicateCount = 0;
  const exactGroupsList = [];
  for (const g of exactMap.values()) {
    if (g.count >= 2) {
      exactDuplicateGroups += 1;
      exactDuplicateCount += g.count - 1;
      exactGroupsList.push(g);
    }
  }
  exactGroupsList.sort((a, b) => b.count - a.count);

  // 对唯一骨架运行 4-Band × 4-Hash MinHash LSH 聚类，检测非完全模板的近似重复
  const skList = [...skeletonMap.values()];
  const candidateIdx = [];
  const shinglesArr = new Array(skList.length);
  const bands = [new Map(), new Map(), new Map(), new Map()];

  for (let i = 0; i < skList.length; i += 1) {
    const sk = skList[i].skeleton;
    if (sk.length < 8) continue;
    const shingles = extractShingleHashes(sk);
    if (!shingles || shingles.size < 4) continue;
    shinglesArr[i] = shingles;
    candidateIdx.push(i);
    const sig = computeMinHash(shingles);
    for (let b = 0; b < 4; b += 1) {
      const off = b * 4;
      const bKey = `${sig[off]}_${sig[off + 1]}_${sig[off + 2]}_${sig[off + 3]}`;
      let bucket = bands[b].get(bKey);
      if (!bucket) {
        bucket = [];
        bands[b].set(bKey, bucket);
      }
      bucket.push(i);
    }
  }

  const parent = new Int32Array(skList.length);
  for (let i = 0; i < skList.length; i += 1) parent[i] = i;
  const find = (x) => {
    let r = x;
    while (parent[r] !== r) r = parent[r];
    let cur = x;
    while (parent[cur] !== r) {
      const next = parent[cur];
      parent[cur] = r;
      cur = next;
    }
    return r;
  };
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let b = 0; b < 4; b += 1) {
    for (const bucket of bands[b].values()) {
      if (bucket.length < 2) continue;
      // 线性上限防极端大桶退化
      const limit = Math.min(bucket.length, 64);
      for (let i = 0; i < limit; i += 1) {
        const idxA = bucket[i];
        const setA = shinglesArr[idxA];
        for (let j = i + 1; j < limit; j += 1) {
          const idxB = bucket[j];
          if (find(idxA) === find(idxB)) continue;
          if (jaccardSimilarity(setA, shinglesArr[idxB]) >= 0.70) {
            unite(idxA, idxB);
          }
        }
      }
    }
  }

  // 收集由 >= 2 个不同骨架合并成的近似重复簇
  const lshClusters = new Map();
  for (const idx of candidateIdx) {
    const root = find(idx);
    let cluster = lshClusters.get(root);
    if (!cluster) {
      cluster = [];
      lshClusters.set(root, cluster);
    }
    cluster.push(idx);
  }

  const nearDuplicateClusters = [];
  const mergedSkeletonIndices = new Set();
  for (const indices of lshClusters.values()) {
    if (indices.length < 2) continue;
    let totalCount = 0;
    const actors = new Set();
    const sampleIds = [];
    let bestRep = skList[indices[0]];
    for (const idx of indices) {
      mergedSkeletonIndices.add(idx);
      const item = skList[idx];
      totalCount += item.count;
      if (item.count > bestRep.count) bestRep = item;
      for (const a of item.actors) actors.add(a);
      for (const id of item.sample_record_ids) {
        if (sampleIds.length < 10) sampleIds.push(id);
      }
    }
    nearDuplicateClusters.push({
      kind: 'near_duplicate',
      variant_count: indices.length,
      count: totalCount,
      unique_actors: actors.size,
      representative_text: bestRep.preview,
      sample_record_ids: sampleIds,
    });
  }
  nearDuplicateClusters.sort((a, b) => b.count - a.count);

  // 汇总模板/重复刷屏告警（exact + variable-slot template + fuzzy near-duplicate，均满足 >= burstThreshold）
  const bursts = [];
  for (let i = 0; i < skList.length; i += 1) {
    if (mergedSkeletonIndices.has(i)) continue;
    const item = skList[i];
    if (item.count < burstThreshold) continue;
    bursts.push({
      kind: item.exactKeys.size > 1 ? 'template' : 'exact',
      variant_count: item.exactKeys.size,
      count: item.count,
      unique_actors: item.actors.size,
      representative_text: item.preview,
      sample_record_ids: item.sample_record_ids,
    });
  }
  for (const nc of nearDuplicateClusters) {
    if (nc.count >= burstThreshold) bursts.push(nc);
  }
  bursts.sort((a, b) => b.count - a.count);

  return {
    exact_duplicate_groups: exactDuplicateGroups,
    exact_duplicate_count: exactDuplicateCount,
    top_exact_duplicates: exactGroupsList.slice(0, topLimit).map((g) => ({
      count: g.count,
      unique_actors: g.actors.size,
      representative_text: g.preview,
      sample_record_ids: g.sample_record_ids,
    })),
    near_duplicate_clusters: nearDuplicateClusters.slice(0, topLimit),
    template_bursts: bursts.slice(0, topLimit).map((b, idx) => ({
      cluster_id: `burst-${idx + 1}`,
      ...b,
    })),
  };
}

function buildBreakdown(records, extractor, total) {
  const counts = new Map();
  for (const rec of records) {
    const raw = extractor(rec);
    const key = isBlank(raw) ? '(none)' : String(raw);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([key, count]) => ({ key, count, share: roundRatio(count, total) }));
}

// ---------------------------------------------------------------------------
// 1. corpus profile
// ---------------------------------------------------------------------------

async function cmdProfile(argv) {
  const parsed = parseStrictArgs(argv, {
    values: ['--out', '--top', '--burst-threshold'],
  });
  if (parsed.help) return { code: 0, stdout: CORPUS_SUBCOMMAND_HELP.profile.trimEnd() };
  const corpusPath = parsed.positionals[0];
  if (!corpusPath) {
    cliFail('用法：node quali.mjs corpus profile <normalized-corpus.jsonl> [--out profile.json] [--top 10] [--burst-threshold 3]');
  }
  const topLimit = intFlag(parsed.flags, '--top', 10, { min: 1 });
  const burstThreshold = intFlag(parsed.flags, '--burst-threshold', 3, { min: 2 });
  const outPath = strFlag(parsed.flags, '--out');

  const { abs, records } = loadJsonl(corpusPath);
  const total = records.length;
  let emptyTextCount = 0;
  const lengths = new Array(total);
  let lenSum = 0;

  let earliestMs = null;
  let latestMs = null;
  let tsParsed = 0;
  let tsMissing = 0;
  let tsFailed = 0;

  const actorMap = new Map();
  let unknownActorRecords = 0;

  for (let i = 0; i < total; i += 1) {
    const rec = records[i];
    const text = String(rec.text ?? '').trim();
    const len = text.length;
    if (len === 0) emptyTextCount += 1;
    lengths[i] = len;
    lenSum += len;

    if (isBlank(rec.timestamp)) {
      tsMissing += 1;
    } else {
      const ms = parseTimestampMs(rec.timestamp);
      if (ms === null) {
        tsFailed += 1;
      } else {
        tsParsed += 1;
        if (earliestMs === null || ms < earliestMs) earliestMs = ms;
        if (latestMs === null || ms > latestMs) latestMs = ms;
      }
    }

    const actor = isBlank(rec.actor_identity) ? 'unknown' : String(rec.actor_identity).trim();
    if (actor.toLowerCase() === 'unknown') {
      unknownActorRecords += 1;
    } else {
      let info = actorMap.get(actor);
      if (!info) {
        info = { actor_identity: actor, count: 0, sample_record_ids: [] };
        actorMap.set(actor, info);
      }
      info.count += 1;
      if (info.sample_record_ids.length < 5) info.sample_record_ids.push(rec.record_id);
    }
  }

  lengths.sort((a, b) => a - b);
  const sortedActors = [...actorMap.values()].sort(
    (a, b) => b.count - a.count || a.actor_identity.localeCompare(b.actor_identity),
  );
  const topActors = sortedActors.slice(0, topLimit).map((a) => ({
    actor_identity: a.actor_identity,
    count: a.count,
    share: roundRatio(a.count, total),
    sample_record_ids: a.sample_record_ids,
  }));
  const sumTop = (k) => sortedActors.slice(0, k).reduce((acc, item) => acc + item.count, 0);

  const duplicates = detectDuplicatesAndBursts(records, { topLimit, burstThreshold });

  const profile = {
    ok: true,
    command: 'corpus profile',
    corpus_path: abs,
    total_records: total,
    non_empty_records: total - emptyTextCount,
    empty_text_count: emptyTextCount,
    text_length: {
      min: total ? lengths[0] : 0,
      p25: percentile(lengths, 0.25),
      median: percentile(lengths, 0.50),
      p90: percentile(lengths, 0.90),
      p95: percentile(lengths, 0.95),
      max: total ? lengths[total - 1] : 0,
      mean: total ? Math.round((lenSum / total) * 10) / 10 : 0,
    },
    time_span: {
      earliest: earliestMs !== null ? new Date(earliestMs).toISOString() : null,
      latest: latestMs !== null ? new Date(latestMs).toISOString() : null,
      parsed_count: tsParsed,
      missing_count: tsMissing,
      parse_failed_count: tsFailed,
    },
    breakdowns: {
      by_dataset: buildBreakdown(records, (r) => r.dataset_id, total),
      by_source: buildBreakdown(records, (r) => r.source_id, total),
      by_group: buildBreakdown(records, (r) => r.group, total),
      by_evidence_role: buildBreakdown(records, (r) => r.evidence_role, total),
      by_identity_status: buildBreakdown(records, (r) => r.identity_status, total),
    },
    actor_concentration: {
      unique_named_actors: actorMap.size,
      unknown_actor_records: unknownActorRecords,
      top1_share: roundRatio(sumTop(1), total),
      top5_share: roundRatio(sumTop(5), total),
      top10_share: roundRatio(sumTop(10), total),
      top_actors: topActors,
    },
    duplicates,
  };

  if (outPath) {
    const written = writeJsonFile(outPath, profile);
    return {
      code: 0,
      stdout: JSON.stringify({
        ok: true,
        command: 'corpus profile',
        out_path: written,
        total_records: total,
        empty_text_count: emptyTextCount,
        exact_duplicate_count: duplicates.exact_duplicate_count,
        template_bursts: duplicates.template_bursts.length,
        near_duplicate_clusters: duplicates.near_duplicate_clusters.length,
      }, null, 2),
    };
  }
  return { code: 0, stdout: JSON.stringify(profile, null, 2) };
}

// ---------------------------------------------------------------------------
// 2. corpus sample
// ---------------------------------------------------------------------------

const VALID_SAMPLE_STRATEGIES = new Set(['stratified', 'extremes', 'tail', 'boundary', 'random']);

function resolveStratumField(records, explicitBy) {
  if (explicitBy) return explicitBy;
  if (records.some((r) => !isBlank(r.group))) return 'group';
  if (new Set(records.map((r) => r.dataset_id)).size > 1) return 'dataset_id';
  return 'evidence_role';
}

function sampleStratified(records, n, byField, rng) {
  const strata = new Map();
  for (const rec of records) {
    const raw = getFieldValue(rec, byField);
    const key = isBlank(raw) ? '(none)' : String(raw);
    let bucket = strata.get(key);
    if (!bucket) {
      bucket = [];
      strata.set(key, bucket);
    }
    bucket.push(rec);
  }
  const keys = [...strata.keys()].sort();
  if (keys.length === 0) return { picked: [], strataCounts: {} };

  const shuffledBuckets = new Map();
  for (const k of keys) {
    shuffledBuckets.set(k, seededShuffle(strata.get(k), rng));
  }

  const targetN = Math.min(n, records.length);
  const quotas = new Map();

  if (targetN < keys.length) {
    const pickedKeys = seededShuffle(keys, rng).slice(0, targetN);
    for (const k of pickedKeys) quotas.set(k, 1);
  } else {
    // 每非空层保底 1 条，避免少数群体被大样本淹没，剩余按比例最大余数分配
    for (const k of keys) quotas.set(k, 1);
    let remaining = targetN - keys.length;
    if (remaining > 0) {
      const capacityLeft = keys.reduce((acc, k) => acc + Math.max(0, strata.get(k).length - 1), 0);
      const exactExtras = keys.map((k) => {
        const cap = Math.max(0, strata.get(k).length - 1);
        const exact = capacityLeft > 0 ? (remaining * cap) / capacityLeft : 0;
        const floor = Math.min(cap, Math.floor(exact));
        return { key: k, cap, floor, frac: exact - floor };
      });
      for (const item of exactExtras) {
        quotas.set(item.key, quotas.get(item.key) + item.floor);
        remaining -= item.floor;
      }
      exactExtras.sort((a, b) => b.frac - a.frac || a.key.localeCompare(b.key));
      let guard = 0;
      while (remaining > 0 && guard < keys.length * 4) {
        let progressed = false;
        for (const item of exactExtras) {
          if (remaining <= 0) break;
          const cur = quotas.get(item.key);
          if (cur < strata.get(item.key).length) {
            quotas.set(item.key, cur + 1);
            remaining -= 1;
            progressed = true;
          }
        }
        if (!progressed) break;
        guard += 1;
      }
    }
  }

  const picked = [];
  const strataCounts = {};
  for (const k of keys) {
    const q = quotas.get(k) ?? 0;
    if (q <= 0) continue;
    const take = shuffledBuckets.get(k).slice(0, q);
    picked.push(...take);
    strataCounts[k] = take.length;
  }
  return { picked, strataCounts };
}

function sampleExtremes(records, n, rng) {
  const targetN = Math.min(n, records.length);
  const nonEmpty = records.filter((r) => String(r.text ?? '').trim().length > 0);
  const pool = nonEmpty.length > 0 ? nonEmpty : records;
  const hasEngagement = pool.some((r) => typeof r.engagement === 'number' && Number.isFinite(r.engagement));

  const ranked = pool.map((rec) => ({
    rec,
    metric: hasEngagement
      ? (typeof rec.engagement === 'number' && Number.isFinite(rec.engagement) ? rec.engagement : -Infinity)
      : String(rec.text ?? '').trim().length,
    tie: rng(),
  }));

  const validMetric = ranked.filter((x) => Number.isFinite(x.metric));
  const desc = validMetric.slice().sort((a, b) => b.metric - a.metric || a.tie - b.tie);
  const asc = validMetric.slice().sort((a, b) => a.metric - b.metric || a.tie - b.tie);

  const topQuota = Math.ceil(targetN / 2);
  const bottomQuota = targetN - topQuota;
  const picked = [];
  const seen = new Set();

  for (const item of desc) {
    if (picked.length >= topQuota) break;
    if (seen.has(item.rec.record_id)) continue;
    seen.add(item.rec.record_id);
    picked.push(item.rec);
  }
  for (const item of asc) {
    if (picked.length >= topQuota + bottomQuota) break;
    if (seen.has(item.rec.record_id)) continue;
    seen.add(item.rec.record_id);
    picked.push(item.rec);
  }
  if (picked.length < targetN) {
    for (const rec of seededShuffle(records, rng)) {
      if (picked.length >= targetN) break;
      if (seen.has(rec.record_id)) continue;
      seen.add(rec.record_id);
      picked.push(rec);
    }
  }
  return picked;
}

function sampleTail(records, n, rng) {
  const targetN = Math.min(n, records.length);
  const textFreq = new Map();
  const actorFreq = new Map();
  const groupFreq = new Map();
  for (const rec of records) {
    const tKey = normalizeExactText(rec.text);
    textFreq.set(tKey, (textFreq.get(tKey) ?? 0) + 1);
    const aKey = isBlank(rec.actor_identity) ? 'unknown' : String(rec.actor_identity).trim();
    actorFreq.set(aKey, (actorFreq.get(aKey) ?? 0) + 1);
    const gKey = isBlank(rec.group) ? '(none)' : String(rec.group);
    groupFreq.set(gKey, (groupFreq.get(gKey) ?? 0) + 1);
  }

  const engValues = records
    .map((r) => r.engagement)
    .filter((v) => typeof v === 'number' && Number.isFinite(v))
    .sort((a, b) => a - b);
  const engP25 = engValues.length ? percentile(engValues, 0.25) : null;
  const engMax = engValues.length ? engValues[engValues.length - 1] : 1;

  const scored = records.map((rec) => {
    const trimmed = String(rec.text ?? '').trim();
    const tKey = normalizeExactText(trimmed);
    const tCount = textFreq.get(tKey) ?? 1;
    const aKey = isBlank(rec.actor_identity) ? 'unknown' : String(rec.actor_identity).trim();
    const aCount = actorFreq.get(aKey) ?? 1;
    const gKey = isBlank(rec.group) ? '(none)' : String(rec.group);
    const gCount = groupFreq.get(gKey) ?? 1;

    let score = 0;
    if (trimmed.length === 0) score -= 10;
    if (tCount === 1) score += 3;
    else score -= Math.min(4, Math.log2(tCount));
    if (aCount === 1) score += 2;
    else score -= Math.min(2, Math.log2(aCount));
    score += 2 / Math.sqrt(gCount);
    if (typeof rec.engagement === 'number' && Number.isFinite(rec.engagement)) {
      if (engP25 !== null && rec.engagement <= engP25) score += 2.5;
      if (engMax > 0) score -= 2.5 * (rec.engagement / engMax);
    }
    // 加小幅可复现扰动，保证同分区长尾池可按 seed 抽样
    score += rng() * 0.6;
    return { rec, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, targetN).map((x) => x.rec);
}

function sampleBoundary(records, n, rng) {
  const targetN = Math.min(n, records.length);
  const buckets = {
    contrastive: [],
    negation: [],
    extremeLength: [],
    edgeTime: [],
  };

  const nonEmpty = records.filter((r) => String(r.text ?? '').trim().length > 0);
  const lengths = nonEmpty.map((r) => String(r.text).trim().length).sort((a, b) => a - b);
  const shortCut = lengths.length ? percentile(lengths, 0.10) : 0;
  const longCut = lengths.length ? percentile(lengths, 0.90) : Infinity;

  const timed = records
    .map((r) => ({ rec: r, ms: parseTimestampMs(r.timestamp) }))
    .filter((x) => x.ms !== null)
    .sort((a, b) => a.ms - b.ms);
  const edgeTimeIds = new Set();
  if (timed.length >= 2) {
    const edgeSpan = Math.max(1, Math.ceil(timed.length * 0.1));
    for (const item of timed.slice(0, edgeSpan)) edgeTimeIds.add(item.rec.record_id);
    for (const item of timed.slice(-edgeSpan)) edgeTimeIds.add(item.rec.record_id);
  }

  for (const rec of records) {
    const txt = String(rec.text ?? '').trim();
    if (!txt) continue;
    CONTRASTIVE_RE.lastIndex = 0;
    NEGATION_RE.lastIndex = 0;
    if (CONTRASTIVE_RE.test(txt)) buckets.contrastive.push(rec);
    if (NEGATION_RE.test(txt)) buckets.negation.push(rec);
    if (txt.length <= shortCut || txt.length >= longCut) buckets.extremeLength.push(rec);
    if (edgeTimeIds.has(rec.record_id)) buckets.edgeTime.push(rec);
  }

  const orderedPools = [
    seededShuffle(buckets.contrastive, rng),
    seededShuffle(buckets.negation, rng),
    seededShuffle(buckets.extremeLength, rng),
    seededShuffle(buckets.edgeTime, rng),
  ];

  const picked = [];
  const seen = new Set();
  const cursors = [0, 0, 0, 0];

  // 轮转从四类边界池抽取，确保转折、否定、极端长度与时间边界均衡进入样本
  let active = true;
  while (picked.length < targetN && active) {
    active = false;
    for (let p = 0; p < orderedPools.length && picked.length < targetN; p += 1) {
      const pool = orderedPools[p];
      while (cursors[p] < pool.length) {
        const candidate = pool[cursors[p]];
        cursors[p] += 1;
        if (!seen.has(candidate.record_id)) {
          seen.add(candidate.record_id);
          picked.push(candidate);
          active = true;
          break;
        }
      }
    }
  }

  if (picked.length < targetN) {
    for (const rec of seededShuffle(records, rng)) {
      if (picked.length >= targetN) break;
      if (seen.has(rec.record_id)) continue;
      seen.add(rec.record_id);
      picked.push(rec);
    }
  }
  return picked;
}

async function cmdSample(argv) {
  const parsed = parseStrictArgs(argv, {
    values: ['--strategy', '--n', '--by', '--seed', '--out'],
  });
  if (parsed.help) return { code: 0, stdout: CORPUS_SUBCOMMAND_HELP.sample.trimEnd() };

  const corpusPath = parsed.positionals[0];
  const strategy = strFlag(parsed.flags, '--strategy');
  const n = intFlag(parsed.flags, '--n', undefined, { min: 1 });
  if (!corpusPath || !strategy || n === undefined) {
    cliFail('用法：node quali.mjs corpus sample <normalized-corpus.jsonl> --strategy <stratified|extremes|tail|boundary|random> --n <k> [--by <field>] [--seed <int>] [--out sample.jsonl]');
  }
  if (!VALID_SAMPLE_STRATEGIES.has(strategy)) {
    cliFail(`非法 --strategy "${strategy}"；支持：${[...VALID_SAMPLE_STRATEGIES].join(' | ')}`);
  }

  const seed = intFlag(parsed.flags, '--seed', 42);
  const explicitBy = strFlag(parsed.flags, '--by');
  const outPath = strFlag(parsed.flags, '--out');

  const { abs, records } = loadJsonl(corpusPath);
  const rng = mulberry32(seed);

  let picked = [];
  let strataField = null;
  let strataCounts = null;

  if (strategy === 'random') {
    picked = seededShuffle(records, rng).slice(0, Math.min(n, records.length));
  } else if (strategy === 'stratified') {
    strataField = resolveStratumField(records, explicitBy);
    const res = sampleStratified(records, n, strataField, rng);
    picked = res.picked;
    strataCounts = res.strataCounts;
  } else if (strategy === 'extremes') {
    picked = sampleExtremes(records, n, rng);
  } else if (strategy === 'tail') {
    picked = sampleTail(records, n, rng);
  } else if (strategy === 'boundary') {
    picked = sampleBoundary(records, n, rng);
  }

  if (outPath) {
    const absOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    const body = picked.length > 0 ? `${picked.map((r) => JSON.stringify(r)).join('\n')}\n` : '';
    fs.writeFileSync(absOut, body, 'utf8');
    return {
      code: 0,
      stdout: JSON.stringify({
        ok: true,
        command: 'corpus sample',
        corpus_path: abs,
        out_path: absOut,
        strategy,
        seed,
        ...(strataField ? { by: strataField, strata_counts: strataCounts } : {}),
        total_records: records.length,
        requested_n: n,
        returned_n: picked.length,
        record_ids: picked.map((r) => r.record_id),
      }, null, 2),
    };
  }

  return {
    code: 0,
    stdout: JSON.stringify({
      ok: true,
      command: 'corpus sample',
      corpus_path: abs,
      strategy,
      seed,
      ...(strataField ? { by: strataField, strata_counts: strataCounts } : {}),
      total_records: records.length,
      requested_n: n,
      returned_n: picked.length,
      records: picked,
    }, null, 2),
  };
}

// ---------------------------------------------------------------------------
// 3. corpus search
// ---------------------------------------------------------------------------

function extractSnippet(text, start, end, radius = 40) {
  const lo = Math.max(0, start - radius);
  const hi = Math.min(text.length, end + radius);
  const prefix = lo > 0 ? '…' : '';
  const suffix = hi < text.length ? '…' : '';
  return `${prefix}${text.slice(lo, hi).replace(/\s+/g, ' ').trim()}${suffix}`;
}

function ensureGlobalRegex(regex) {
  return regex.global ? regex : new RegExp(regex.source, `${regex.flags}g`);
}

function collectRegexMatches(haystack, regex, snippets, terms) {
  regex.lastIndex = 0;
  let matched = false;
  let m;
  let guard = 0;
  while ((m = regex.exec(haystack)) !== null && guard < 20) {
    matched = true;
    const hit = m[0];
    if (hit.length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    terms.add(hit);
    snippets.add(extractSnippet(haystack, m.index, m.index + hit.length));
    guard += 1;
  }
  regex.lastIndex = 0;
  return matched;
}

async function cmdSearch(argv) {
  const parsed = parseStrictArgs(argv, {
    booleans: ['--contrastive', '--negation', '--in-context', '--case-sensitive'],
    values: ['--regex', '--dataset', '--source', '--group', '--role', '--actor', '--limit', '--out'],
    multiValues: ['--query', '--exclude'],
  });
  if (parsed.help) return { code: 0, stdout: CORPUS_SUBCOMMAND_HELP.search.trimEnd() };

  const corpusPath = parsed.positionals[0];
  if (!corpusPath) {
    cliFail('用法：node quali.mjs corpus search <normalized-corpus.jsonl> [--query <text>] [--regex <pattern>] [--contrastive] [--negation] [--dataset <id>] [--role <role>] [--limit <n>]');
  }

  const queries = parsed.flags['--query'] ?? [];
  const excludes = parsed.flags['--exclude'] ?? [];
  const regexRaw = strFlag(parsed.flags, '--regex');
  const contrastive = Boolean(parsed.flags['--contrastive']);
  const negation = Boolean(parsed.flags['--negation']);
  const inContext = Boolean(parsed.flags['--in-context']);
  const caseSensitive = Boolean(parsed.flags['--case-sensitive']);
  const datasetFilter = strFlag(parsed.flags, '--dataset');
  const sourceFilter = strFlag(parsed.flags, '--source');
  const groupFilter = strFlag(parsed.flags, '--group');
  const roleFilter = strFlag(parsed.flags, '--role');
  const actorFilter = strFlag(parsed.flags, '--actor');
  const limit = intFlag(parsed.flags, '--limit', 50, { min: 0 });
  const outPath = strFlag(parsed.flags, '--out');

  let userRegex = null;
  if (regexRaw !== undefined) {
    try {
      userRegex = new RegExp(regexRaw, caseSensitive ? 'gu' : 'giu');
    } catch (err) {
      cliFail(`--regex 正则表达式语法无效 (${regexRaw})：${err.message}`);
    }
  }

  const preparedExcludes = excludes
    .map((ex) => (caseSensitive ? ex : ex.toLowerCase()))
    .filter(Boolean);
  const preparedQueries = queries
    .map((q) => ({ needle: caseSensitive ? q : q.toLowerCase(), length: q.length }))
    .filter((q) => q.needle.length > 0);
  const contrastiveRegex = contrastive ? ensureGlobalRegex(CONTRASTIVE_RE) : null;
  const negationRegex = negation ? ensureGlobalRegex(NEGATION_RE) : null;

  const { abs, records } = loadJsonl(corpusPath);
  const matches = [];

  for (const rec of records) {
    if (datasetFilter && rec.dataset_id !== datasetFilter) continue;
    if (sourceFilter && rec.source_id !== sourceFilter) continue;
    if (groupFilter && String(rec.group ?? '') !== groupFilter) continue;
    if (roleFilter && rec.evidence_role !== roleFilter) continue;
    if (actorFilter && rec.actor_identity !== actorFilter) continue;

    const text = String(rec.text ?? '');
    const context = String(rec.context ?? '');
    const haystack = inContext && context ? `${text}\n${context}` : text;
    const cmpHaystack = caseSensitive ? haystack : haystack.toLowerCase();

    if (preparedExcludes.length > 0) {
      const excluded = preparedExcludes.some((needle) => cmpHaystack.includes(needle));
      if (excluded) continue;
    }

    const snippets = new Set();
    const terms = new Set();

    if (queries.length > 0) {
      let queryHit = false;
      for (const q of preparedQueries) {
        const pos = cmpHaystack.indexOf(q.needle);
        if (pos >= 0) {
          queryHit = true;
          terms.add(haystack.slice(pos, pos + q.length));
          snippets.add(extractSnippet(haystack, pos, pos + q.length));
        }
      }
      if (!queryHit) continue;
    }

    if (userRegex) {
      if (!collectRegexMatches(haystack, userRegex, snippets, terms)) continue;
    }
    if (contrastiveRegex) {
      if (!collectRegexMatches(haystack, contrastiveRegex, snippets, terms)) continue;
    }
    if (negationRegex) {
      if (!collectRegexMatches(haystack, negationRegex, snippets, terms)) continue;
    }

    if (snippets.size === 0 && text.trim()) {
      snippets.add(text.trim().slice(0, 120));
    }

    matches.push({
      record_id: rec.record_id,
      source_id: rec.source_id ?? rec.dataset_id ?? null,
      dataset_id: rec.dataset_id ?? null,
      locator: rec.locator ?? null,
      actor_identity: rec.actor_identity ?? 'unknown',
      identity_status: rec.identity_status ?? 'unknown',
      evidence_role: rec.evidence_role ?? 'unassigned',
      group: rec.group ?? null,
      timestamp: rec.timestamp ?? null,
      engagement: rec.engagement ?? null,
      context,
      text,
      matched_terms: [...terms],
      matched_snippets: [...snippets],
    });
  }

  const totalMatches = matches.length;
  const sliced = limit > 0 ? matches.slice(0, limit) : matches;
  const payload = {
    ok: true,
    command: 'corpus search',
    corpus_path: abs,
    total_records: records.length,
    total_matches: totalMatches,
    returned: sliced.length,
    filters: {
      ...(queries.length ? { query: queries } : {}),
      ...(regexRaw !== undefined ? { regex: regexRaw } : {}),
      ...(contrastive ? { contrastive: true } : {}),
      ...(negation ? { negation: true } : {}),
      ...(excludes.length ? { exclude: excludes } : {}),
      ...(datasetFilter ? { dataset: datasetFilter } : {}),
      ...(sourceFilter ? { source: sourceFilter } : {}),
      ...(groupFilter ? { group: groupFilter } : {}),
      ...(roleFilter ? { role: roleFilter } : {}),
      ...(actorFilter ? { actor: actorFilter } : {}),
    },
    matches: sliced,
  };

  if (outPath) {
    const written = writeJsonFile(outPath, payload);
    return {
      code: 0,
      stdout: JSON.stringify({
        ok: true,
        command: 'corpus search',
        out_path: written,
        total_records: records.length,
        total_matches: totalMatches,
        returned: sliced.length,
      }, null, 2),
    };
  }
  return { code: 0, stdout: JSON.stringify(payload, null, 2) };
}

// ---------------------------------------------------------------------------
// 4. corpus group (--by actor | --by thread)
// ---------------------------------------------------------------------------

function sortChronologically(items) {
  return items.slice().sort((a, b) => {
    if (a.ms !== null && b.ms !== null && a.ms !== b.ms) return a.ms - b.ms;
    if (a.ms !== null && b.ms === null) return -1;
    if (a.ms === null && b.ms !== null) return 1;
    return a.idx - b.idx;
  });
}

function groupByActor(records, { minSize, includeUnknown, limit }) {
  const buckets = new Map();
  let skippedUnknown = 0;

  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    const actor = isBlank(rec.actor_identity) ? 'unknown' : String(rec.actor_identity).trim();
    if (!includeUnknown && actor.toLowerCase() === 'unknown') {
      skippedUnknown += 1;
      continue;
    }
    let list = buckets.get(actor);
    if (!list) {
      list = [];
      buckets.set(actor, list);
    }
    list.push({ rec, idx: i, ms: parseTimestampMs(rec.timestamp) });
  }

  const allGroups = [];
  let multiEventActors = 0;

  for (const [actor, entries] of buckets.entries()) {
    if (entries.length >= 2) multiEventActors += 1;
    if (entries.length < minSize) continue;
    const ordered = sortChronologically(entries);
    const validMs = ordered.map((e) => e.ms).filter((m) => m !== null);
    const earliest = validMs.length ? new Date(validMs[0]).toISOString() : null;
    const latest = validMs.length ? new Date(validMs[validMs.length - 1]).toISOString() : null;
    const durationDays = validMs.length >= 2
      ? Math.round(((validMs[validMs.length - 1] - validMs[0]) / 86400000) * 10) / 10
      : 0;

    allGroups.push({
      actor_identity: actor,
      identity_status_values: [...new Set(ordered.map((e) => e.rec.identity_status ?? 'unknown'))],
      event_count: ordered.length,
      time_span: { earliest, latest, duration_days: durationDays },
      datasets: [...new Set(ordered.map((e) => e.rec.dataset_id).filter(Boolean))],
      groups: [...new Set(ordered.map((e) => e.rec.group).filter(Boolean))],
      evidence_roles: [...new Set(ordered.map((e) => e.rec.evidence_role).filter(Boolean))],
      record_ids: ordered.map((e) => e.rec.record_id),
      timeline: ordered.map((e) => ({
        record_id: e.rec.record_id,
        source_id: e.rec.source_id ?? e.rec.dataset_id ?? null,
        timestamp: e.rec.timestamp ?? null,
        evidence_role: e.rec.evidence_role ?? 'unassigned',
        group: e.rec.group ?? null,
        engagement: e.rec.engagement ?? null,
        context: e.rec.context ?? '',
        text: e.rec.text ?? '',
      })),
    });
  }

  allGroups.sort((a, b) => b.event_count - a.event_count
    || b.time_span.duration_days - a.time_span.duration_days
    || a.actor_identity.localeCompare(b.actor_identity));

  const sliced = limit > 0 ? allGroups.slice(0, limit) : allGroups;
  return {
    total_named_actors: buckets.size,
    multi_event_actors: multiEventActors,
    skipped_unknown_records: skippedUnknown,
    matched_groups: allGroups.length,
    returned: sliced.length,
    groups: sliced,
  };
}

function groupByThread(records, { minSize, limit }) {
  const byRecordId = new Map();
  const byDatasetLocator = new Map();
  const byLocatorGlobal = new Map();

  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    byRecordId.set(rec.record_id, rec);
    if (!isBlank(rec.locator)) {
      const dsKey = `${rec.dataset_id ?? ''}\0${rec.locator}`;
      if (!byDatasetLocator.has(dsKey)) byDatasetLocator.set(dsKey, rec);
      if (!byLocatorGlobal.has(rec.locator)) byLocatorGlobal.set(rec.locator, rec);
    }
  }

  const resolveParent = (rec) => {
    const pid = isBlank(rec.parent_id) ? null : String(rec.parent_id).trim();
    if (!pid) return null;
    if (byRecordId.has(pid)) return byRecordId.get(pid);
    const dsKey = `${rec.dataset_id ?? ''}\0${pid}`;
    if (byDatasetLocator.has(dsKey)) return byDatasetLocator.get(dsKey);
    if (byLocatorGlobal.has(pid)) return byLocatorGlobal.get(pid);
    return null;
  };

  // 先标记哪些记录有子回复，以便无 thread_id/parent_id 的根贴被正确归入同一线程
  const hasChildren = new Set();
  for (const rec of records) {
    const parentRec = resolveParent(rec);
    if (parentRec) hasChildren.add(parentRec.record_id);
  }

  const threadsMap = new Map();
  let unthreadedRecords = 0;

  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    // 沿父链追踪深度与根节点（带环检测）
    let depth = 0;
    let cur = rec;
    let rootRec = null;
    let topMissingParentId = null;
    const visited = new Set([rec.record_id]);

    while (!isBlank(cur.parent_id)) {
      const pRec = resolveParent(cur);
      if (!pRec) {
        depth += 1;
        topMissingParentId = String(cur.parent_id).trim();
        break;
      }
      if (visited.has(pRec.record_id)) break;
      visited.add(pRec.record_id);
      depth += 1;
      cur = pRec;
      rootRec = pRec;
    }
    if (!rootRec && hasChildren.has(rec.record_id)) {
      rootRec = rec;
    }

    const explicitThread = !isBlank(rec.thread_id)
      ? String(rec.thread_id).trim()
      : (!isBlank(rootRec?.thread_id) ? String(rootRec.thread_id).trim() : null);

    let key = null;
    let basis = null;
    if (depth > 0 || hasChildren.has(rec.record_id)) {
      key = explicitThread ?? rootRec?.record_id ?? `parent:${topMissingParentId}`;
      basis = 'reply_chain';
    } else if (explicitThread) {
      key = explicitThread;
      basis = 'thread_id';
    } else if (!isBlank(rec.context)) {
      key = `context:${String(rec.context).trim()}`;
      basis = 'context_fallback';
    } else {
      unthreadedRecords += 1;
      continue;
    }

    let bucket = threadsMap.get(key);
    if (!bucket) {
      bucket = { key, basis, items: [] };
      threadsMap.set(key, bucket);
    }
    if (basis === 'reply_chain') bucket.basis = 'reply_chain';
    else if (basis === 'thread_id' && bucket.basis === 'context_fallback') bucket.basis = 'thread_id';

    bucket.items.push({
      rec,
      idx: i,
      ms: parseTimestampMs(rec.timestamp),
      depth,
      parentRec: resolveParent(rec),
    });
  }

  const allThreads = [];
  for (const bucket of threadsMap.values()) {
    if (bucket.items.length < minSize) continue;
    const ordered = bucket.items.slice().sort((a, b) => {
      if (a.depth !== b.depth) return a.depth - b.depth;
      if (a.ms !== null && b.ms !== null && a.ms !== b.ms) return a.ms - b.ms;
      return a.idx - b.idx;
    });

    const rootItem = ordered.find((item) => item.depth === 0 && isBlank(item.rec.parent_id)) ?? null;
    const rootRecordId = rootItem ? rootItem.rec.record_id : null;
    const rootActorRaw = rootItem ? String(rootItem.rec.actor_identity ?? '').trim() : '';
    const rootActor = rootActorRaw && rootActorRaw.toLowerCase() !== 'unknown' ? rootActorRaw : null;

    const participants = new Set();
    let maxDepth = 0;
    let crossActorReplies = 0;
    let memberToMemberReplies = 0;

    for (const item of ordered) {
      if (item.depth > maxDepth) maxDepth = item.depth;
      const actor = String(item.rec.actor_identity ?? '').trim();
      const isNamedActor = actor && actor.toLowerCase() !== 'unknown';
      if (isNamedActor) participants.add(actor);

      if (item.parentRec) {
        const pActor = String(item.parentRec.actor_identity ?? '').trim();
        const isNamedParent = pActor && pActor.toLowerCase() !== 'unknown';
        if (isNamedActor && isNamedParent && actor !== pActor) {
          crossActorReplies += 1;
          if (rootActor) {
            if (actor !== rootActor && pActor !== rootActor) memberToMemberReplies += 1;
          } else if (item.depth >= 2) {
            memberToMemberReplies += 1;
          }
        }
      }
    }

    allThreads.push({
      thread_id: bucket.key,
      grouping_basis: bucket.basis,
      root_record_id: rootRecordId,
      root_actor: rootActor,
      message_count: ordered.length,
      unique_participants: participants.size,
      participants: [...participants],
      max_depth: maxDepth,
      cross_actor_replies: crossActorReplies,
      member_to_member_replies: memberToMemberReplies,
      has_member_to_member: memberToMemberReplies > 0,
      record_ids: ordered.map((item) => item.rec.record_id),
      messages: ordered.map((item) => ({
        record_id: item.rec.record_id,
        source_id: item.rec.source_id ?? item.rec.dataset_id ?? null,
        parent_id: item.rec.parent_id ?? null,
        depth: item.depth,
        actor_identity: item.rec.actor_identity ?? 'unknown',
        timestamp: item.rec.timestamp ?? null,
        evidence_role: item.rec.evidence_role ?? 'unassigned',
        context: item.rec.context ?? '',
        text: item.rec.text ?? '',
      })),
    });
  }

  allThreads.sort((a, b) => b.member_to_member_replies - a.member_to_member_replies
    || b.max_depth - a.max_depth
    || b.message_count - a.message_count
    || b.unique_participants - a.unique_participants
    || a.thread_id.localeCompare(b.thread_id));

  const sliced = limit > 0 ? allThreads.slice(0, limit) : allThreads;
  return {
    total_threads: threadsMap.size,
    threads_with_member_to_member: allThreads.filter((t) => t.has_member_to_member).length,
    unthreaded_records: unthreadedRecords,
    matched_threads: allThreads.length,
    returned: sliced.length,
    threads: sliced,
  };
}

async function cmdGroup(argv) {
  const parsed = parseStrictArgs(argv, {
    booleans: ['--include-unknown'],
    values: ['--by', '--min-size', '--limit', '--out'],
  });
  if (parsed.help) return { code: 0, stdout: CORPUS_SUBCOMMAND_HELP.group.trimEnd() };

  const corpusPath = parsed.positionals[0];
  const by = strFlag(parsed.flags, '--by');
  if (!corpusPath || !by) {
    cliFail('用法：node quali.mjs corpus group <normalized-corpus.jsonl> --by <actor|thread> [--min-size <n>] [--limit <n>] [--out groups.json]');
  }
  if (by !== 'actor' && by !== 'thread') {
    cliFail(`非法 --by "${by}"；仅支持 actor | thread`);
  }

  const minSize = intFlag(parsed.flags, '--min-size', 1, { min: 1 });
  const limit = intFlag(parsed.flags, '--limit', 50, { min: 0 });
  const includeUnknown = Boolean(parsed.flags['--include-unknown']);
  const outPath = strFlag(parsed.flags, '--out');

  const { abs, records } = loadJsonl(corpusPath);
  const body = by === 'actor'
    ? groupByActor(records, { minSize, includeUnknown, limit })
    : groupByThread(records, { minSize, limit });

  const payload = {
    ok: true,
    command: 'corpus group',
    corpus_path: abs,
    by,
    min_size: minSize,
    total_records: records.length,
    ...body,
  };

  if (outPath) {
    const written = writeJsonFile(outPath, payload);
    return {
      code: 0,
      stdout: JSON.stringify({
        ok: true,
        command: 'corpus group',
        by,
        out_path: written,
        total_records: records.length,
        returned: body.returned,
      }, null, 2),
    };
  }
  return { code: 0, stdout: JSON.stringify(payload, null, 2) };
}

// ---------------------------------------------------------------------------
// 5. corpus aggregate (coded-corpus.jsonl × normalized-corpus.jsonl -> metrics-ledger.json)
// ---------------------------------------------------------------------------

function slugToken(value) {
  const cleaned = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'item';
}

function deterministicSlugKey(value) {
  const raw = String(value ?? '');
  const slug = slugToken(raw);
  const hash = crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 8);
  return `${slug}-${hash}`;
}

function formatPercentage(numerator, denominator) {
  if (!denominator) return { value: 0, ratio: 0, display: '0%' };
  const ratio = Number((numerator / denominator).toFixed(6));
  const pct = Math.round((numerator / denominator) * 1000) / 10;
  const display = Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
  return { value: pct, ratio, display };
}

function extractLabels(rawValue) {
  if (rawValue === undefined || rawValue === null) return { labels: [], isArray: false };
  if (Array.isArray(rawValue)) {
    const uniq = [];
    const seen = new Set();
    for (const item of rawValue) {
      if (item === undefined || item === null || typeof item === 'object') continue;
      const s = String(item).trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      uniq.push(s);
    }
    return { labels: uniq, isArray: true };
  }
  if (typeof rawValue === 'object') return { labels: [], isArray: false };
  const s = String(rawValue).trim();
  return { labels: s ? [s] : [], isArray: false };
}

function summarizeFieldDistribution(records, corpusById, fieldName, { includeUncoded, maxIds }) {
  let sawArrayField = false;
  let maxLabelsPerRecord = 0;
  let uncodedCount = 0;
  const validItems = [];

  for (const row of records) {
    const rid = String(row.record_id).trim();
    const rawVal = getFieldValue(row, fieldName);
    const { labels, isArray } = extractLabels(rawVal);
    if (isArray) sawArrayField = true;
    if (labels.length === 0) {
      uncodedCount += 1;
      if (includeUncoded) {
        validItems.push({ row, recordId: rid, corpusRec: corpusById.get(rid), labels: ['(uncoded)'] });
        if (maxLabelsPerRecord < 1) maxLabelsPerRecord = 1;
      }
      continue;
    }
    if (labels.length > maxLabelsPerRecord) maxLabelsPerRecord = labels.length;
    validItems.push({ row, recordId: rid, corpusRec: corpusById.get(rid), labels });
  }

  const denominator = validItems.length;
  const isMultiLabel = sawArrayField || maxLabelsPerRecord > 1;
  const categoryMap = new Map();
  for (const item of validItems) {
    for (const label of item.labels) {
      let bucket = categoryMap.get(label);
      if (!bucket) {
        bucket = { label, count: 0, sample_record_ids: [] };
        categoryMap.set(label, bucket);
      }
      bucket.count += 1;
      if (bucket.sample_record_ids.length < maxIds) bucket.sample_record_ids.push(item.recordId);
    }
  }

  const categories = [...categoryMap.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .map((bucket) => {
      const pct = formatPercentage(bucket.count, denominator);
      return {
        label: bucket.label,
        count: bucket.count,
        denominator,
        ratio: pct.ratio,
        percentage: pct.value,
        percentage_display: pct.display,
        sample_record_ids: bucket.sample_record_ids,
      };
    });

  return {
    field: fieldName,
    is_multi_label: isMultiLabel,
    denominator,
    uncoded_records: uncodedCount,
    validItems,
    categories,
    labelSum: categories.reduce((acc, c) => acc + c.count, 0),
  };
}

async function cmdAggregate(argv) {
  const parsed = parseStrictArgs(argv, {
    booleans: ['--include-uncoded'],
    values: ['--corpus', '--by', '--cross', '--partition', '--filter', '--max-ids', '--out', '--out-dataset'],
    multiValues: ['--dims'],
  });
  if (parsed.help) return { code: 0, stdout: CORPUS_SUBCOMMAND_HELP.aggregate.trimEnd() };

  const targetArg = parsed.positionals[0];
  const explicitCorpusPath = strFlag(parsed.flags, '--corpus');
  if (!targetArg) {
    cliFail('用法：node quali.mjs corpus aggregate <analysis-dataset.jsonl|coded-corpus.jsonl|run-dir> [--corpus <normalized-corpus.jsonl>] [--by <field>] [--cross <field>] [--dims <c1,c2>] [--partition <id>] [--out metrics-ledger.json] [--out-dataset analysis-dataset.jsonl]');
  }

  const absTarget = path.resolve(targetArg);
  if (!fs.existsSync(absTarget)) {
    cliFail(`找不到分析底表或运行目录：${absTarget}`, 1);
  }
  const targetIsDir = fs.statSync(absTarget).isDirectory();
  let codedPath;
  let datasetKind;
  if (targetIsDir) {
    const resolved = resolveAnalysisDatasetPath(absTarget);
    if (!resolved) {
      cliFail(`运行目录中未找到 analysis-dataset.jsonl 或 coded-corpus.jsonl：${absTarget}`, 1);
    }
    codedPath = resolved.path;
    datasetKind = resolved.kind;
  } else {
    codedPath = absTarget;
    datasetKind = inferDatasetKind(absTarget);
  }

  const corpusBaseDir = targetIsDir ? absTarget : path.dirname(absTarget);
  const corpusPath = explicitCorpusPath
    ? path.resolve(explicitCorpusPath)
    : resolveNormalizedCorpusPath(corpusBaseDir);
  if (!corpusPath) {
    cliFail('用法：node quali.mjs corpus aggregate <analysis-dataset.jsonl|coded-corpus.jsonl|run-dir> --corpus <normalized-corpus.jsonl>（未在同目录自动发现 normalized-corpus.jsonl，请显式传入 --corpus）');
  }

  const byField = strFlag(parsed.flags, '--by') ?? 'code';
  const crossField = strFlag(parsed.flags, '--cross') ?? null;
  const partitionId = strFlag(parsed.flags, '--partition') ?? null;
  const includeUncoded = Boolean(parsed.flags['--include-uncoded']);
  const customFilter = strFlag(parsed.flags, '--filter') ?? null;
  const maxIds = intFlag(parsed.flags, '--max-ids', 50, { min: 1 });
  const outPath = strFlag(parsed.flags, '--out') ?? null;
  const outDatasetPath = strFlag(parsed.flags, '--out-dataset') ?? null;
  const rawDims = parsed.flags['--dims'] ?? [];
  const extraDims = [...new Set(
    rawDims
      .flatMap((v) => String(v).split(','))
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s !== byField),
  )];

  const { abs: absCorpus, records: corpusRecords } = loadJsonl(corpusPath);
  const { abs: absCoded, records: codedRecords } = loadJsonl(codedPath);

  const corpusById = new Map();
  for (const rec of corpusRecords) {
    const rid = String(rec.record_id).trim();
    corpusById.set(rid, rec);
  }

  if (codedRecords.length === 0) {
    cliFail(`${path.basename(absCoded)} 为空，无法聚合`, 1);
  }

  // 强校验：每条 record_id 必须存在于 normalized-corpus.jsonl 且不重复，且携带的任何不可变原始列必须零篡改
  const snapValidation = validateDatasetSnapshot(codedRecords, corpusById, {
    label: path.basename(absCoded),
  });
  if (snapValidation.errors.length > 0) {
    cliFail(snapValidation.errors.slice(0, 5).map((e) => e.message).join('\n'), 1);
  }

  const primaryDist = summarizeFieldDistribution(codedRecords, corpusById, byField, { includeUncoded, maxIds });
  const {
    is_multi_label: isMultiLabel,
    denominator,
    uncoded_records: uncodedCount,
    validItems,
    categories,
    labelSum,
  } = primaryDist;
  if (denominator === 0) {
    cliFail(`${path.basename(absCoded)} 在字段 "${byField}" 下没有有效编码记录（uncoded=${uncodedCount}）`, 1);
  }

  if (partitionId) {
    if (isMultiLabel || labelSum !== denominator) {
      cliFail(
        `字段 "${byField}" 为多标签或非互斥分类（分类计数之和=${labelSum}，分母=${denominator}），禁止写入互斥分区 partition_id="${partitionId}"`,
        1,
      );
    }
  }

  // 交叉表统计（优先从分析底表取 crossField，支持单值与数组型多维语义列，缺失时自动回查 normalized-corpus.jsonl）
  let crossTab = null;
  if (crossField) {
    const rowBuckets = new Map();
    const colOrder = categories.map((c) => c.label);

    for (const item of validItems) {
      let rawCross = getFieldValue(item.row, crossField);
      let crossLabels = extractLabels(rawCross).labels;
      if (crossLabels.length === 0) {
        rawCross = getFieldValue(item.corpusRec, crossField);
        crossLabels = extractLabels(rawCross).labels;
      }
      const rowKeysForItem = crossLabels.length > 0 ? crossLabels : ['(none)'];
      for (const rowKey of rowKeysForItem) {
        let rBucket = rowBuckets.get(rowKey);
        if (!rBucket) {
          rBucket = { total: 0, byLabel: new Map() };
          rowBuckets.set(rowKey, rBucket);
        }
        rBucket.total += 1;
        for (const label of item.labels) {
          let cell = rBucket.byLabel.get(label);
          if (!cell) {
            cell = { count: 0, sample_record_ids: [] };
            rBucket.byLabel.set(label, cell);
          }
          cell.count += 1;
          if (cell.sample_record_ids.length < maxIds) cell.sample_record_ids.push(item.recordId);
        }
      }
    }

    const rowKeys = [...rowBuckets.keys()].sort();
    const cells = {};
    for (const rk of rowKeys) {
      const rBucket = rowBuckets.get(rk);
      const countsObj = {};
      for (const col of colOrder) {
        const cell = rBucket.byLabel.get(col) ?? { count: 0, sample_record_ids: [] };
        const pct = formatPercentage(cell.count, rBucket.total);
        countsObj[col] = {
          count: cell.count,
          denominator: rBucket.total,
          ratio: pct.ratio,
          percentage: pct.value,
          percentage_display: pct.display,
          sample_record_ids: cell.sample_record_ids,
        };
      }
      cells[rk] = { total: rBucket.total, counts: countsObj };
    }
    crossTab = {
      field: crossField,
      rows: rowKeys,
      cols: colOrder,
      cells,
    };
  }

  // 附加多维语义属性列汇总（--dims）
  const dimensionsOutput = {};
  const extraDimSummaries = [];
  for (const dimField of extraDims) {
    const dimDist = summarizeFieldDistribution(codedRecords, corpusById, dimField, { includeUncoded, maxIds });
    dimensionsOutput[dimField] = {
      is_multi_label: dimDist.is_multi_label,
      denominator: dimDist.denominator,
      uncoded_records: dimDist.uncoded_records,
      categories: dimDist.categories,
    };
    extraDimSummaries.push(dimDist);
  }

  // 组装兼容 metrics-ledger.json 的指标数组
  const prefix = slugToken(partitionId || byField);
  const filterDesc = customFilter || `${path.basename(absCoded)} (field=${byField}, ${includeUncoded ? 'all records incl. uncoded' : 'coded records'})`;
  const generationDesc = `quali corpus aggregate --by ${byField}${crossField ? ` --cross ${crossField}` : ''}${partitionId ? ` --partition ${partitionId}` : ''}`;

  const usedMetricIds = new Set();
  const makeMetricId = (parts) => {
    const base = parts.map(slugToken).join('--');
    let candidate = base;
    let seq = 2;
    while (usedMetricIds.has(candidate)) {
      candidate = `${base}-${seq}`;
      seq += 1;
    }
    usedMetricIds.add(candidate);
    return candidate;
  };

  const generatedMetrics = [];
  for (const cat of categories) {
    generatedMetrics.push({
      metric_id: makeMetricId([prefix, cat.label]),
      label: cat.label,
      numerator: cat.count,
      denominator: cat.denominator,
      ratio: cat.ratio,
      percentage: cat.percentage,
      filter: filterDesc,
      generation: generationDesc,
      report_tokens: [`${cat.count}/${cat.denominator}`, cat.percentage_display],
      ...(partitionId ? { partition_id: partitionId } : {}),
      sample_record_ids: cat.sample_record_ids,
    });
  }

  if (crossTab) {
    const crossFieldKey = deterministicSlugKey(crossField);
    for (const rk of crossTab.rows) {
      const rowData = crossTab.cells[rk];
      const rkKey = deterministicSlugKey(rk);
      const crossPartId = partitionId ? `${partitionId}__${crossFieldKey}__${rkKey}` : null;
      for (const col of crossTab.cols) {
        const cell = rowData.counts[col];
        if (!crossPartId && cell.count === 0) continue;
        generatedMetrics.push({
          metric_id: makeMetricId([prefix, crossField, rkKey, col]),
          label: `${rk} × ${col}`,
          numerator: cell.count,
          denominator: cell.denominator,
          ratio: cell.ratio,
          percentage: cell.percentage,
          filter: `${filterDesc}; ${crossField}=${rk}`,
          generation: generationDesc,
          report_tokens: [`${cell.count}/${cell.denominator}`, cell.percentage_display],
          ...(crossPartId ? { partition_id: crossPartId } : {}),
          sample_record_ids: cell.sample_record_ids,
        });
      }
    }
  }

  for (const dimDist of extraDimSummaries) {
    if (dimDist.denominator === 0) continue;
    const dimFilterDesc = customFilter || `${path.basename(absCoded)} (field=${dimDist.field}, ${includeUncoded ? 'all records incl. uncoded' : 'coded records'})`;
    const dimGenDesc = `quali corpus aggregate --by ${byField} --dims ${dimDist.field}`;
    for (const cat of dimDist.categories) {
      generatedMetrics.push({
        metric_id: makeMetricId([dimDist.field, cat.label]),
        label: `${dimDist.field}: ${cat.label}`,
        numerator: cat.count,
        denominator: cat.denominator,
        ratio: cat.ratio,
        percentage: cat.percentage,
        filter: dimFilterDesc,
        generation: dimGenDesc,
        report_tokens: [`${cat.count}/${cat.denominator}`, cat.percentage_display],
        sample_record_ids: cat.sample_record_ids,
      });
    }
  }

  // 可选：写出不可变 analysis-dataset.jsonl 宽表快照（先校验禁原地覆写，再落盘 metrics-ledger）
  let emittedDataset = null;
  if (outDatasetPath) {
    const mergedRows = mergeImmutableSnapshotRows(codedRecords, corpusById);
    const writeRes = writeImmutableDatasetSnapshot(outDatasetPath, mergedRows, {
      forbiddenPaths: [absCoded, absCorpus],
    });
    if (!writeRes.ok) {
      cliFail(writeRes.error, 1);
    }
    emittedDataset = writeRes;
  }

  let writtenLedgerPath = null;
  if (outPath) {
    const absOut = path.resolve(outPath);
    let existingDoc = { schema_version: '2.0', metrics: [] };
    if (fs.existsSync(absOut)) {
      try {
        const parsedExisting = JSON.parse(fs.readFileSync(absOut, 'utf8'));
        if (Array.isArray(parsedExisting)) {
          existingDoc = { schema_version: '2.0', metrics: parsedExisting };
        } else if (parsedExisting && typeof parsedExisting === 'object') {
          existingDoc = {
            schema_version: parsedExisting.schema_version || '2.0',
            ...parsedExisting,
            metrics: Array.isArray(parsedExisting.metrics) ? parsedExisting.metrics : [],
          };
        }
      } catch (err) {
        cliFail(`既有 metrics-ledger.json 不是合法 JSON (${absOut})：${err.message}`, 1);
      }
    }
    const incomingIds = new Set(generatedMetrics.map((m) => m.metric_id));
    const incomingPartitions = new Set(generatedMetrics.map((m) => m.partition_id).filter(Boolean));
    const kept = existingDoc.metrics.filter(
      (m) => !incomingIds.has(m?.metric_id) && !(m?.partition_id && incomingPartitions.has(m.partition_id)),
    );
    const mergedDoc = {
      ...existingDoc,
      metrics: [...kept, ...generatedMetrics],
    };
    writtenLedgerPath = writeJsonFile(absOut, mergedDoc);
  }

  return {
    code: 0,
    stdout: JSON.stringify({
      ok: true,
      command: 'corpus aggregate',
      dataset_path: absCoded,
      dataset_kind: datasetKind,
      coded_path: absCoded,
      corpus_path: absCorpus,
      by: byField,
      is_multi_label: isMultiLabel,
      total_coded_file_records: codedRecords.length,
      uncoded_records: uncodedCount,
      denominator,
      ...(partitionId ? { partition_id: partitionId, partition_sum: labelSum } : {}),
      semantic_columns: snapValidation.semanticColumns,
      categories,
      ...(crossTab ? { cross_tab: crossTab } : {}),
      ...(extraDims.length > 0 ? { dimensions: dimensionsOutput } : {}),
      generated_metrics_count: generatedMetrics.length,
      ...(writtenLedgerPath ? { out_path: writtenLedgerPath } : {}),
      ...(emittedDataset ? { out_dataset_path: emittedDataset.path, out_dataset_sha256: emittedDataset.sha256 } : {}),
    }, null, 2),
  };
}

export async function runCorpusCommand(argv) {
  const [sub, ...rest] = argv;
  if (!sub || sub === '--help' || sub === '-h' || sub === 'help') {
    return { code: 0, stdout: CORPUS_HELP.trimEnd() };
  }
  if (!CORPUS_SUBCOMMAND_HELP[sub]) {
    cliFail(`未知 corpus 子命令：${sub}\n\n${CORPUS_HELP.trimEnd()}`);
  }
  if (sub === 'profile') return cmdProfile(rest);
  if (sub === 'sample') return cmdSample(rest);
  if (sub === 'search') return cmdSearch(rest);
  if (sub === 'group') return cmdGroup(rest);
  if (sub === 'prepack') return cmdPrepack(rest);
  if (sub === 'expand') return cmdExpand(rest);
  if (sub === 'aggregate') return cmdAggregate(rest);
  cliFail(`未知 corpus 子命令：${sub}`);
}

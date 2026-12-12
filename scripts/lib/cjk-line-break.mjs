/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/cjk-line-break.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [cjk-line-break]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/cjk-line-break.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/cjk-line-break.mjs
 *   - 03-design-delivery/planners-board/scripts/slot_src/cjk-line-break.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * Zero-dependency CJK semantic balanced line-breaking & Kinsoku Shori primitive.
 *
 * Combines Node built-in `Intl.Segmenter('zh-CN', { granularity: 'word' })`
 * (with deterministic compound/heuristic fallback), atomic protection for Latin/numbers/percentages
 * and short quoted/parenthetical tags, CJK punctuation Kinsoku Shori (no forbidden leading/trailing
 * punctuation), clitic particle attachment (`的/了/着/过`), and dynamic-programming balanced line widths.
 */

const NO_LINE_START_CHARS = new Set([
  ...'，。、；：？！）》】」』”’〉》〕］｝％%‰…—·～,.!?;:)]}',
]);

const NO_LINE_END_CHARS = new Set([
  ...'（《【「『“‘〈〔［｛([{$¥￥£€',
]);

const ENCLITIC_PARTICLES = new Set([...'的地得了着过']);
const DANGLING_LINE_START_RE = /^[的了着过与及]/;
const DANGLING_SINGLE_PREFIX = new Set([...'与及和或在从向对把被给由按高低新旧纯非总净泛超跨']);
const CJK_NOUN_SUFFIXES = new Set([...'率度量额值数比组间店端侧线层群类型期季年月日倍价费品度']);
const MAJOR_BREAK_AFTER_RE = /[，、；：。？！,;:?!·/|—]\s*$/;
const CJK_CHAR_RE = /[\u2E80-\u9FFF\uF900-\uFAFF]/;

// High-frequency analytics/business compounds that ICU word segmentation sometimes splits (e.g. 高声+量 -> 高+声量, 复+购+率 -> 复购率)
const DOMAIN_COMPOUNDS = Object.freeze([
  '置信区间', '显著性', '中位数', '旗舰店', '直播间', '小程序', '重分配', '对照组', '实验组',
  '转化率', '复购率', '点击率', '留存率', '渗透率', '暴露率', '增长率', '利润率', '退货率', '流失率',
  '贡献度', '集中度', '净推荐值', '客单价', '总营收', '毛利率', '市占率', '完播率', '互动率',
  '声量', '私域', '公域', '达人', '素人', '种草', '拔草', '加购', '复购', '痛点', '爽点',
  '心智', '破圈', '归因', '分群', '品牌', '品类', '渠道', '场景', '人群', '用户', '样本',
  '口径', '基准', '均值', '方差', '分布', '趋势', '策略', '步骤', '危机', '预算', '规模',
  '效率', '质量', '体验', '口碑', '舆情', '认知', '惯例', '张力', '堆叠', '而非', '字长',
].sort((a, b) => b.length - a.length));

let cachedSegmenter = undefined;
function getZhWordSegmenter() {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  try {
    cachedSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
      ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
      : null;
  } catch {
    cachedSegmenter = null;
  }
  return cachedSegmenter;
}

function isFullWidthCodePoint(code) {
  return (
    (code >= 0x2e80 && code <= 0x9fff)
    || (code >= 0xf900 && code <= 0xfaff)
    || (code >= 0xff00 && code <= 0xffef)
    || (code >= 0x3000 && code <= 0x303f)
    || code === 0x2014
    || code === 0x201c
    || code === 0x201d
  );
}

export function defaultCharUnits(ch) {
  const code = ch.charCodeAt(0);
  if (isFullWidthCodePoint(code)) return 1.06;
  if (code >= 65 && code <= 90) return 0.68;
  if ((code >= 97 && code <= 122) || (code >= 48 && code <= 57)) return 0.58;
  if (' .,:;!|/\'()-·'.includes(ch)) return 0.34;
  return 0.62;
}

export function estimateCjkTextWidth(text, fontSize = 13) {
  let units = 0;
  for (const ch of String(text ?? '')) {
    units += defaultCharUnits(ch);
  }
  return units * fontSize;
}

// Atomic spans: short quoted/bracketed tags (<=6 inner chars), stat notations (p=0.0001, R²=0.84), numbers+units (+33.2%, 1,250万元, 3.5 倍), ASCII identifiers (WaveRider-28, A→C)
const ATOMIC_SPAN_RE = /（[^（）\s]{1,8}）|\([^()\s]{1,8}\)|「[^「」\s]{1,6}」|“[^“”\s]{1,6}”|【[^【】\s]{1,6}】|[pPqQrRα]\s*(?:²|\^2)?\s*(?:<=|>=|[=<>≤≥])\s*[-+]?\d+(?:\.\d+)?%?|[+-]?\d[\d,.]*(?:\s?(?:%|％|pp|万元|亿元|万|亿|元|倍|篇|条|次|人|个|Q[1-4]|年|月|日))?(?![A-Za-z0-9])|[A-Za-z0-9]+(?:[._:/→+-][A-Za-z0-9]+)*/g;

function fallbackSegmentCjkSlice(slice) {
  const chars = [...slice];
  const out = [];
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (!CJK_CHAR_RE.test(ch)) {
      out.push(ch);
      i += 1;
      continue;
    }
    if (ENCLITIC_PARTICLES.has(ch) || DANGLING_SINGLE_PREFIX.has(ch)) {
      out.push(ch);
      i += 1;
      continue;
    }
    // Pair adjacent pure CJK characters unless the second is a structural particle/conjunction
    if (
      i + 1 < chars.length
      && CJK_CHAR_RE.test(chars[i + 1])
      && !ENCLITIC_PARTICLES.has(chars[i + 1])
      && !'与及和或'.includes(chars[i + 1])
    ) {
      out.push(ch + chars[i + 1]);
      i += 2;
    } else {
      out.push(ch);
      i += 1;
    }
  }
  return out;
}

function segmentPlainSlice(slice, segmenter) {
  const out = [];
  let idx = 0;
  while (idx < slice.length) {
    let matched = null;
    for (const dw of DOMAIN_COMPOUNDS) {
      if (slice.startsWith(dw, idx)) {
        matched = dw;
        break;
      }
    }
    if (matched) {
      out.push(matched);
      idx += matched.length;
      continue;
    }
    let nextHit = slice.length;
    for (const dw of DOMAIN_COMPOUNDS) {
      const pos = slice.indexOf(dw, idx + 1);
      if (pos !== -1 && pos < nextHit) nextHit = pos;
    }
    const sub = slice.slice(idx, nextHit);
    if (segmenter) {
      for (const item of segmenter.segment(sub)) {
        out.push(item.segment);
      }
    } else {
      out.push(...fallbackSegmentCjkSlice(sub));
    }
    idx = nextHit;
  }
  return out;
}

export function tokenizeCjkSemantic(text, { useSegmenter = true } = {}) {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const segmenter = useSegmenter ? getZhWordSegmenter() : null;
  const spans = [];
  let cursor = 0;
  for (const m of cleaned.matchAll(ATOMIC_SPAN_RE)) {
    if (m.index > cursor) {
      spans.push({ text: cleaned.slice(cursor, m.index), atomic: false });
    }
    spans.push({ text: m[0], atomic: true });
    cursor = m.index + m[0].length;
  }
  if (cursor < cleaned.length) {
    spans.push({ text: cleaned.slice(cursor), atomic: false });
  }

  const rawWords = [];
  for (const sp of spans) {
    if (sp.atomic) {
      rawWords.push(sp.text);
    } else {
      rawWords.push(...segmentPlainSlice(sp.text, segmenter));
    }
  }

  // Merge spaces, Kinsoku NO_LINE_END (forward), Kinsoku NO_LINE_START (backward), enclitics, quantifiers, and single-char CJK suffixes
  const merged = [];
  for (let i = 0; i < rawWords.length; i += 1) {
    let tok = rawWords[i];
    if (!tok) continue;
    if (tok === ' ') {
      if (merged.length > 0 && !merged[merged.length - 1].endsWith(' ')) {
        merged[merged.length - 1] += ' ';
      }
      continue;
    }

    // Forward-attach opening brackets / quotes / currency symbols (NO_LINE_END)
    while ([...tok].every((c) => NO_LINE_END_CHARS.has(c)) && i + 1 < rawWords.length) {
      const next = rawWords[i + 1];
      i += 1;
      if (next === ' ') continue;
      tok += next;
    }

    if (merged.length > 0) {
      const prev = merged[merged.length - 1];
      const prevNoSpace = prev.trimEnd();
      const prevHadSpace = prev.endsWith(' ');
      const prevLastChar = [...prevNoSpace].at(-1) ?? '';
      const tokChars = [...tok];
      const firstCh = tokChars[0];

      const isAllNoStart = tokChars.every((c) => NO_LINE_START_CHARS.has(c));
      const isLeadingClosePunct = NO_LINE_START_CHARS.has(firstCh) && tokChars.length === 1;
      const isEnclitic = !prevHadSpace
        && tokChars.length === 1
        && ENCLITIC_PARTICLES.has(firstCh)
        && !NO_LINE_START_CHARS.has(prevLastChar);
      const isQuantifier = !prevHadSpace
        && /^[一二三四五六七八九十百千万两几多半\d]+$/.test(prevNoSpace)
        && /^[个条项种套步层类档次位名家篇张轮阶段群组]$/.test(tok);
      const isNounSuffix = !prevHadSpace
        && /^[\u4e00-\u9fff]{1,2}$/.test(prevNoSpace)
        && tokChars.length === 1
        && CJK_NOUN_SUFFIXES.has(firstCh)
        && !DANGLING_SINGLE_PREFIX.has(prevNoSpace)
        && !ENCLITIC_PARTICLES.has(prevNoSpace);

      if (isAllNoStart || isLeadingClosePunct || isEnclitic || isQuantifier || isNounSuffix) {
        merged[merged.length - 1] = prevNoSpace + tok;
        continue;
      }
    }

    merged.push(tok);
  }

  // Final pass: if the very last token consists solely of NO_LINE_END chars (e.g. stray trailing "("), merge back
  if (merged.length >= 2 && [...merged.at(-1).trim()].every((c) => NO_LINE_END_CHARS.has(c))) {
    const tail = merged.pop();
    merged[merged.length - 1] = merged[merged.length - 1].trimEnd() + tail;
  }

  return merged;
}

function splitOversizedToken(token, maxWidthPx, fontSize, measure) {
  if (measure(token.trimEnd(), fontSize) <= maxWidthPx) return [token];
  const trailingSpace = token.endsWith(' ') ? ' ' : '';
  const chars = [...token.trimEnd()];
  const pieces = [];
  let cur = '';
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const next = cur + ch;
    if (cur && measure(next, fontSize) > maxWidthPx) {
      if (NO_LINE_START_CHARS.has(ch)) {
        cur = next;
        pieces.push(cur);
        cur = '';
        continue;
      }
      if (NO_LINE_END_CHARS.has([...cur].at(-1)) && [...cur].length > 1) {
        const carry = [...cur].at(-1);
        pieces.push([...cur].slice(0, -1).join(''));
        cur = carry + ch;
        continue;
      }
      pieces.push(cur);
      cur = ch;
    } else {
      cur = next;
    }
  }
  if (cur) pieces.push(cur + trailingSpace);
  else if (trailingSpace && pieces.length) pieces[pieces.length - 1] += trailingSpace;
  return pieces;
}

export function truncateCjkWithKinsoku(text, maxWidthPx, fontSize = 13, {
  measureText = estimateCjkTextWidth,
  ellipsis = '…',
} = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) return '';
  if (measureText(raw, fontSize) <= maxWidthPx) return raw;

  const chars = [...raw];
  let out = '';
  for (const ch of chars) {
    const cand = out + ch;
    if (measureText(`${cand.trimEnd()}${ellipsis}`, fontSize) > maxWidthPx) break;
    out = cand;
  }
  let trimmed = out.trimEnd();
  // Never leave an opening bracket/quote dangling right before ellipsis (`（…` -> `…`)
  // or chop halfway through a short parenthetical/quoted tag (`对比（2026…` -> `对比…`)
  const unclosedShortTagRe = /[（(「『“【《][^）)」』”】》]{0,8}$/;
  if (unclosedShortTagRe.test(trimmed)) {
    const stripped = trimmed.replace(unclosedShortTagRe, '').trimEnd();
    if ([...stripped].length >= 2) {
      trimmed = stripped;
    }
  }
  while ([...trimmed].length > 1 && NO_LINE_END_CHARS.has([...trimmed].at(-1))) {
    trimmed = [...trimmed].slice(0, -1).join('').trimEnd();
  }
  if (!trimmed && chars.length > 0) {
    return `${chars[0]}${ellipsis}`;
  }
  return `${trimmed}${ellipsis}`;
}

function visibleContentCharCount(line) {
  let count = 0;
  for (const ch of line) {
    if (!NO_LINE_START_CHARS.has(ch) && !NO_LINE_END_CHARS.has(ch) && ch !== ' ' && ch !== '…') {
      count += 1;
    }
  }
  return count;
}

function wrapSingleParagraph(rawParagraph, maxWidthPx, {
  fontSize,
  maxLines,
  measure,
  ellipsis,
  useSegmenter,
}) {
  const cleaned = String(rawParagraph ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];
  if (maxLines <= 1) {
    return [truncateCjkWithKinsoku(cleaned, maxWidthPx, fontSize, { measureText: measure, ellipsis })];
  }
  if (measure(cleaned, fontSize) <= maxWidthPx) {
    return [cleaned];
  }

  const baseTokens = tokenizeCjkSemantic(cleaned, { useSegmenter });
  const tokens = baseTokens.flatMap((t) => splitOversizedToken(t, maxWidthPx, fontSize, measure));
  const n = tokens.length;
  if (n <= 1) {
    return [truncateCjkWithKinsoku(cleaned, maxWidthPx, fontSize, { measureText: measure, ellipsis })];
  }

  // Precompute slice strings and widths for token ranges [i, j)
  const sliceText = Array.from({ length: n }, () => Array(n + 1).fill(''));
  const sliceWidth = Array.from({ length: n }, () => Array(n + 1).fill(0));
  for (let i = 0; i < n; i += 1) {
    let acc = '';
    for (let j = i + 1; j <= n; j += 1) {
      acc += tokens[j - 1];
      const lineStr = acc.trim();
      sliceText[i][j] = lineStr;
      sliceWidth[i][j] = measure(lineStr, fontSize);
    }
  }

  const transitionPenalty = (i, j, isLastLine) => {
    const lineStr = sliceText[i][j];
    let pen = 0;
    if (i > 0 && DANGLING_LINE_START_RE.test(lineStr)) {
      pen += 18;
    }
    if (i > 0 && NO_LINE_START_CHARS.has([...lineStr][0])) {
      pen += 80;
    }
    if (!isLastLine) {
      const lastTok = tokens[j - 1].trim();
      if ([...lastTok].length === 1 && DANGLING_SINGLE_PREFIX.has(lastTok)) {
        pen += 12;
      }
      if (NO_LINE_END_CHARS.has([...lineStr].at(-1))) {
        pen += 80;
      }
      if (MAJOR_BREAK_AFTER_RE.test(tokens[j - 1])) {
        pen -= 5;
      }
    } else if (visibleContentCharCount(lineStr) <= 1) {
      // Orphan single-character last line penalty
      pen += 36;
    }
    return pen;
  };

  // Search minimum feasible line count L in [2..maxLines] where all tokens [0..n) fit within maxWidthPx
  const totalWidth = sliceWidth[0][n];
  for (let targetLines = 2; targetLines <= maxLines; targetLines += 1) {
    const idealW = totalWidth / targetLines;
    // dp[k][j] = best cost to form k lines covering tokens [0..j)
    const dp = Array.from({ length: targetLines + 1 }, () => Array(n + 1).fill(Infinity));
    const prevIdx = Array.from({ length: targetLines + 1 }, () => Array(n + 1).fill(-1));
    dp[0][0] = 0;

    for (let k = 1; k <= targetLines; k += 1) {
      const isLast = k === targetLines;
      const jMin = k;
      const jMax = isLast ? n : n - (targetLines - k);
      for (let j = isLast ? n : jMin; j <= jMax; j += 1) {
        for (let i = k - 1; i < j; i += 1) {
          if (!Number.isFinite(dp[k - 1][i])) continue;
          const w = sliceWidth[i][j];
          if (w > maxWidthPx && j > i + 1) continue;
          const diffNorm = (w - idealW) / Math.max(1, fontSize);
          const overflowPen = w > maxWidthPx ? ((w - maxWidthPx) / Math.max(1, fontSize)) * 200 : 0;
          const cost = dp[k - 1][i] + diffNorm * diffNorm + overflowPen + transitionPenalty(i, j, isLast);
          if (cost < dp[k][j]) {
            dp[k][j] = cost;
            prevIdx[k][j] = i;
          }
        }
      }
    }

    if (Number.isFinite(dp[targetLines][n]) && dp[targetLines][n] < 1e6) {
      const result = [];
      let cur = n;
      for (let k = targetLines; k >= 1; k -= 1) {
        const p = prevIdx[k][cur];
        result.unshift(sliceText[p][cur]);
        cur = p;
      }
      // Verify no line strictly overflowed when multi-token
      if (result.every((line) => measure(line, fontSize) <= maxWidthPx + 1e-6) || targetLines === maxLines) {
        if (result.every((line) => measure(line, fontSize) <= maxWidthPx + 1e-6)) {
          return result;
        }
      }
    }
  }

  // Overflow path: text exceeds maxLines * maxWidthPx -> optimize lines 1..(maxLines-1) cleanly, truncate line maxLines with ellipsis
  const prefixLines = maxLines - 1;
  const targetPrefixW = maxWidthPx * 0.88;
  const dp = Array.from({ length: prefixLines + 1 }, () => Array(n + 1).fill(Infinity));
  const prevIdx = Array.from({ length: prefixLines + 1 }, () => Array(n + 1).fill(-1));
  dp[0][0] = 0;

  for (let k = 1; k <= prefixLines; k += 1) {
    for (let j = k; j < n; j += 1) {
      for (let i = k - 1; i < j; i += 1) {
        if (!Number.isFinite(dp[k - 1][i])) continue;
        const w = sliceWidth[i][j];
        if (w > maxWidthPx && j > i + 1) continue;
        const slackNorm = (targetPrefixW - w) / Math.max(1, fontSize);
        const cost = dp[k - 1][i] + slackNorm * slackNorm + transitionPenalty(i, j, false);
        if (cost < dp[k][j]) {
          dp[k][j] = cost;
          prevIdx[k][j] = i;
        }
      }
    }
  }

  let bestSplit = -1;
  let bestScore = Infinity;
  for (let j = prefixLines; j < n; j += 1) {
    if (!Number.isFinite(dp[prefixLines][j])) continue;
    // Prefer consuming more text cleanly on prefix lines without leaving a 1-char stub before truncation
    const remPenalty = (n - j) * 0.35 + (DANGLING_LINE_START_RE.test(sliceText[j][n]) ? 18 : 0);
    const score = dp[prefixLines][j] + remPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestSplit = j;
    }
  }

  if (bestSplit > 0) {
    const lines = [];
    let cur = bestSplit;
    for (let k = prefixLines; k >= 1; k -= 1) {
      const p = prevIdx[k][cur];
      lines.unshift(sliceText[p][cur]);
      cur = p;
    }
    const tailRaw = sliceText[bestSplit][n];
    lines.push(truncateCjkWithKinsoku(tailRaw, maxWidthPx, fontSize, { measureText: measure, ellipsis }));
    return lines;
  }

  // Ultimate single-token-per-line fallback
  return [truncateCjkWithKinsoku(cleaned, maxWidthPx, fontSize, { measureText: measure, ellipsis })];
}

/**
 * Wrap Chinese/mixed text into balanced semantic lines obeying Kinsoku Shori.
 *
 * @param {string} text
 * @param {number} maxWidthPx
 * @param {object} [options]
 * @param {number} [options.fontSize=13]
 * @param {number} [options.maxLines=3]
 * @param {(str: string, fontSize: number) => number} [options.measureText]
 * @param {string} [options.ellipsis='…']
 * @param {boolean} [options.useSegmenter=true]
 * @returns {string[]}
 */
export function wrapBalancedCjkLines(text, maxWidthPx, {
  fontSize = 13,
  maxLines = 3,
  measureText = estimateCjkTextWidth,
  ellipsis = '…',
  useSegmenter = true,
} = {}) {
  const raw = String(text ?? '');
  const safeMaxLines = Math.max(1, Math.floor(Number(maxLines) || 1));
  const safeMaxW = Math.max(fontSize, Number(maxWidthPx) || 200);
  const measure = typeof measureText === 'function' ? measureText : estimateCjkTextWidth;

  if (!raw.trim()) return [''];

  const paragraphs = raw
    .split(/\r?\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  if (paragraphs.length <= 1) {
    return wrapSingleParagraph(paragraphs[0] ?? '', safeMaxW, {
      fontSize,
      maxLines: safeMaxLines,
      measure,
      ellipsis,
      useSegmenter,
    });
  }

  const out = [];
  for (let pIdx = 0; pIdx < paragraphs.length; pIdx += 1) {
    const remainingBudget = safeMaxLines - out.length;
    if (remainingBudget <= 0) break;
    const isLastPara = pIdx === paragraphs.length - 1;
    const paraBudget = isLastPara ? remainingBudget : Math.max(1, remainingBudget - (paragraphs.length - 1 - pIdx));
    if (remainingBudget === 1 && !isLastPara) {
      const mergedRest = paragraphs.slice(pIdx).join(' ');
      out.push(truncateCjkWithKinsoku(mergedRest, safeMaxW, fontSize, { measureText: measure, ellipsis }));
      break;
    }
    const wrapped = wrapSingleParagraph(paragraphs[pIdx], safeMaxW, {
      fontSize,
      maxLines: paraBudget,
      measure,
      ellipsis,
      useSegmenter,
    });
    out.push(...wrapped);
  }
  return out.length ? out.slice(0, safeMaxLines) : [''];
}

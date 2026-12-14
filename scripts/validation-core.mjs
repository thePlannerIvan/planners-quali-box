/**
 * Shared qualitative evidence, claim, corpus-traceability, and metrics validation core.
 * Consumed by `scripts/lib/check-core.mjs` (`quali.mjs check`) and CLI tests.
 */
import fs from 'node:fs';

export function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function evidenceEntries(value) {
  if (Array.isArray(value)) return value;
  return value?.entries;
}

export function claimEntries(value) {
  if (Array.isArray(value)) return value;
  return value?.claims;
}

export function comparableText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const WORD_CHAR_RE = /[\p{L}\p{N}]/u;
const ASCII_LETTER_RE = /^[a-z]$/;
const ASCII_DIGIT_RE = /^[0-9]$/;
const BRACKET_TOKEN_GLOBAL_RE = /\[[^\]]*\]|【[^】]*】/g;
const QUOTE_PART_RE = /(\.{3,}|…+|\[[^\]]*\]|【[^】]*】)/g;
const ANONYMOUS_ACTORS = new Set(['unknown', '匿名', '匿名用户', 'anonymous', 'n/a', '-', 'none', '未知']);
const LAZY_COUNTER_NOTES = new Set(['无', '没有', '暂无', '未找到', '无反证', 'none', 'n/a', 'na', '-', 'null']);

export const APPROVED_REDACTION_LABELS = new Set([
  '已脱敏',
  '隐私已隐藏',
  '隐私已脱敏',
  '脱敏',
  '用户名',
  '用户昵称',
  '昵称',
  '人名',
  '姓名',
  '品牌名',
  '公司名',
  '门店名',
  '店铺名',
  '地名',
  '地址',
  '联系方式',
  '手机号',
  '电话',
  '微信号',
  '邮箱',
  '订单号',
  '账号',
  'ID已隐去',
  '价格已隐去',
  '金额已隐去',
  '已隐去',
  '已省略',
  'REDACTED',
]);

export function isApprovedRedactionToken(token) {
  const raw = String(token ?? '').normalize('NFKC');
  let inner = null;
  if (raw.startsWith('[') && raw.endsWith(']')) {
    inner = raw.slice(1, -1);
  } else if (raw.startsWith('【') && raw.endsWith('】')) {
    inner = raw.slice(1, -1);
  }
  if (!inner) return false;
  return APPROVED_REDACTION_LABELS.has(inner) || inner.toUpperCase() === 'REDACTED';
}

export function isShortQuoteRisk(text) {
  const withoutRedaction = String(text ?? '')
    .normalize('NFKC')
    .replace(/\[[^\]]*\]|【[^】]*】|\.{3,}|…+/g, ' ');
  const compact = comparableText(withoutRedaction).replace(/\s+/g, '');
  if (!compact) return true;
  if (CJK_RE.test(compact)) return compact.length < 4;
  return compact.length < 8;
}

export function hasBracketRedaction(text, sourceRawText = null) {
  const raw = String(text ?? '').normalize('NFKC');
  const matches = raw.match(BRACKET_TOKEN_GLOBAL_RE);
  if (!matches || matches.length === 0) return false;
  if (typeof sourceRawText !== 'string') return true;
  const normSource = sourceRawText.normalize('NFKC').toLocaleLowerCase('en-US');
  return matches.some((token) => !normSource.includes(token.toLocaleLowerCase('en-US')));
}

function buildSourceIndex(rawSource) {
  const raw = String(rawSource ?? '').normalize('NFKC');
  const rawLower = raw.toLocaleLowerCase('en-US');
  const compChars = [];
  const compRawPos = [];
  let sawSep = false;
  for (let i = 0; i < rawLower.length; ) {
    const cp = rawLower.codePointAt(i);
    const step = cp > 0xffff ? 2 : 1;
    const ch = rawLower.slice(i, i + step);
    if (WORD_CHAR_RE.test(ch)) {
      if (compChars.length > 0 && sawSep) {
        compChars.push(' ');
        compRawPos.push(-1);
      }
      for (let u = 0; u < step; u += 1) {
        compChars.push(rawLower[i + u]);
        compRawPos.push(i + u);
      }
      sawSep = false;
    } else {
      sawSep = true;
    }
    i += step;
  }
  return {
    raw,
    rawLower,
    compStr: compChars.join(''),
    compRawPos,
  };
}

function hasValidWordBoundary(compStr, pos, seg) {
  const first = seg[0];
  const last = seg[seg.length - 1];
  if (pos > 0) {
    const prev = compStr[pos - 1];
    if (ASCII_LETTER_RE.test(first) && ASCII_LETTER_RE.test(prev)) return false;
    if (ASCII_DIGIT_RE.test(first) && ASCII_DIGIT_RE.test(prev)) return false;
  }
  const endPos = pos + seg.length;
  if (endPos < compStr.length) {
    const next = compStr[endPos];
    if (ASCII_LETTER_RE.test(last) && ASCII_LETTER_RE.test(next)) return false;
    if (ASCII_DIGIT_RE.test(last) && ASCII_DIGIT_RE.test(next)) return false;
  }
  return true;
}

function findNextTextMatch(srcIdx, seg, fromRawIdx) {
  if (!seg || !srcIdx.compStr) return null;
  let startComp = -1;
  for (let k = 0; k < srcIdx.compRawPos.length; k += 1) {
    if (srcIdx.compRawPos[k] >= fromRawIdx) {
      startComp = k;
      break;
    }
  }
  if (startComp < 0) return null;
  let searchPos = startComp;
  while (searchPos <= srcIdx.compStr.length - seg.length) {
    const found = srcIdx.compStr.indexOf(seg, searchPos);
    if (found < 0) return null;
    if (hasValidWordBoundary(srcIdx.compStr, found, seg)) {
      const rawStart = srcIdx.compRawPos[found];
      const rawEnd = srcIdx.compRawPos[found + seg.length - 1] + 1;
      return { rawStart, rawEnd, nextSearchRaw: rawStart + 1 };
    }
    searchPos = found + 1;
  }
  return null;
}

function skipNonWordSeparators(rawLower, fromIdx) {
  let i = fromIdx;
  while (i < rawLower.length) {
    const cp = rawLower.codePointAt(i);
    const step = cp > 0xffff ? 2 : 1;
    const ch = rawLower.slice(i, i + step);
    if (WORD_CHAR_RE.test(ch) || ch === '[' || ch === ']' || ch === '【' || ch === '】') {
      return i;
    }
    i += step;
  }
  return i;
}

function matchContiguousChunk(srcIdx, pieces, minRawCursor) {
  if (!pieces.length) return null;
  const first = pieces[0];
  let searchRaw = minRawCursor;

  while (searchRaw < srcIdx.rawLower.length) {
    let headStart = -1;
    let headEnd = -1;
    let nextTry = -1;

    if (first.kind === 'text') {
      const m = findNextTextMatch(srcIdx, first.seg, searchRaw);
      if (!m) return null;
      headStart = m.rawStart;
      headEnd = m.rawEnd;
      nextTry = m.nextSearchRaw;
    } else {
      const idx = srcIdx.rawLower.indexOf(first.rawLower, searchRaw);
      if (idx < 0) return null;
      headStart = idx;
      headEnd = idx + first.rawLower.length;
      nextTry = idx + 1;
    }

    let curRaw = headEnd;
    let ok = true;
    for (let p = 1; p < pieces.length; p += 1) {
      const piece = pieces[p];
      const nextPos = skipNonWordSeparators(srcIdx.rawLower, curRaw);
      if (piece.kind === 'bracket') {
        if (!srcIdx.rawLower.startsWith(piece.rawLower, nextPos)) {
          ok = false;
          break;
        }
        curRaw = nextPos + piece.rawLower.length;
      } else {
        const m = findNextTextMatch(srcIdx, piece.seg, nextPos);
        if (!m || m.rawStart !== nextPos) {
          ok = false;
          break;
        }
        curRaw = m.rawEnd;
      }
    }

    if (ok) {
      return { rawStart: headStart, rawEnd: curRaw };
    }
    searchRaw = nextTry;
  }
  return null;
}

function evaluateTokenSequence(srcIdx, tokens) {
  const chunks = [];
  let currentPieces = [];
  let pendingRedactionGap = false;
  let usedRedaction = false;
  let hasAnyLiteral = false;

  for (const tok of tokens) {
    if (tok.kind === 'gap') {
      if (currentPieces.length > 0) {
        chunks.push({ pieces: currentPieces, precededByRedaction: pendingRedactionGap });
        currentPieces = [];
        pendingRedactionGap = false;
      }
      if (tok.isRedaction) {
        usedRedaction = true;
        pendingRedactionGap = true;
      }
    } else {
      currentPieces.push(tok);
      hasAnyLiteral = true;
    }
  }
  if (currentPieces.length > 0) {
    chunks.push({ pieces: currentPieces, precededByRedaction: pendingRedactionGap });
  }
  if (!hasAnyLiteral || chunks.length === 0) {
    return { traceable: false, usedRedaction };
  }

  let cursor = 0;
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    const minStart = (i > 0 && chunk.precededByRedaction) ? cursor + 1 : cursor;
    const matched = matchContiguousChunk(srcIdx, chunk.pieces, minStart);
    if (!matched) {
      return { traceable: false, usedRedaction };
    }
    cursor = matched.rawEnd;
  }
  return { traceable: true, usedRedaction };
}

function traceQuoteAgainstSource(quoteText, sourceRawText) {
  const normQuote = String(quoteText ?? '').normalize('NFKC');
  const srcIdx = buildSourceIndex(sourceRawText);
  if (!srcIdx.rawLower.trim() || !normQuote.trim()) {
    return { traceable: false, usedRedaction: false, unapprovedTokens: [] };
  }

  const rawParts = normQuote.split(QUOTE_PART_RE).filter((part) => part !== '');
  const unapprovedTokens = [];
  const primaryTokens = [];
  const fallbackTokens = [];
  let hasAmbiguousApproved = false;

  for (const part of rawParts) {
    if (/^(?:\.{3,}|…+)$/.test(part)) {
      primaryTokens.push({ kind: 'gap', isRedaction: false });
      fallbackTokens.push({ kind: 'gap', isRedaction: false });
      continue;
    }
    if (/^(?:\[[^\]]*\]|【[^】]*】)$/.test(part)) {
      const partLower = part.toLocaleLowerCase('en-US');
      const inSource = srcIdx.rawLower.includes(partLower);
      const approved = isApprovedRedactionToken(part);
      if (!inSource && !approved) {
        unapprovedTokens.push(part);
        continue;
      }
      if (!inSource && approved) {
        primaryTokens.push({ kind: 'gap', isRedaction: true, token: part });
        fallbackTokens.push({ kind: 'gap', isRedaction: true, token: part });
      } else if (inSource && !approved) {
        primaryTokens.push({ kind: 'bracket', rawLower: partLower, token: part });
        fallbackTokens.push({ kind: 'bracket', rawLower: partLower, token: part });
      } else {
        // Exists in source AND is in redaction whitelist: prefer verbatim literal match, fallback to redaction
        hasAmbiguousApproved = true;
        primaryTokens.push({ kind: 'bracket', rawLower: partLower, token: part });
        fallbackTokens.push({ kind: 'gap', isRedaction: true, token: part });
      }
      continue;
    }
    const seg = comparableText(part);
    if (seg.length > 0) {
      primaryTokens.push({ kind: 'text', seg });
      fallbackTokens.push({ kind: 'text', seg });
    }
  }

  if (unapprovedTokens.length > 0) {
    return { traceable: false, usedRedaction: false, unapprovedTokens };
  }

  const primaryRes = evaluateTokenSequence(srcIdx, primaryTokens);
  if (primaryRes.traceable) {
    return { ...primaryRes, unapprovedTokens: [] };
  }
  if (hasAmbiguousApproved) {
    const fallbackRes = evaluateTokenSequence(srcIdx, fallbackTokens);
    return { ...fallbackRes, unapprovedTokens: [] };
  }
  return { ...primaryRes, unapprovedTokens: [] };
}

export function validateEvidenceAgainstCorpus(evidence, corpus) {
  const entries = evidenceEntries(evidence) ?? [];
  const errors = [];
  const warnings = [];
  const corpusById = new Map();

  for (const [index, record] of corpus.entries()) {
    const primaryId = typeof record?.record_id === 'string' && record.record_id.trim()
      ? record.record_id.trim()
      : (typeof record?.source_id === 'string' && record.source_id.trim() ? record.source_id.trim() : '');
    if (!primaryId) {
      errors.push({ code: 'corpus_missing_record_id', message: `corpus[${index}] 缺少 record_id` });
      continue;
    }
    if (corpusById.has(primaryId)) {
      errors.push({ code: 'corpus_duplicate_record_id', message: `normalized-corpus.jsonl 存在重复 record_id：${primaryId}` });
    }
    corpusById.set(primaryId, record);
  }

  for (const [index, item] of entries.entries()) {
    const at = `evidence[${index}](${item?.evidence_id ?? 'unknown'})`;
    const recordKey = typeof item?.record_id === 'string' ? item.record_id.trim() : '';
    const source = corpusById.get(recordKey);
    if (!source) {
      errors.push({
        code: 'evidence_record_not_found',
        message: `${at} record_id 在 normalized-corpus.jsonl 中不存在：${recordKey}`,
      });
      continue;
    }
    if (source.source_id && item.source_id && item.source_id !== source.source_id) {
      errors.push({
        code: 'evidence_source_id_mismatch',
        message: `${at} source_id (${item.source_id}) 与语料 (${source.source_id}) 不一致`,
      });
    }
    if (item.dataset_id !== source.dataset_id) {
      errors.push({
        code: 'evidence_dataset_mismatch',
        message: `${at} dataset_id (${item.dataset_id}) 与规范化语料 (${source.dataset_id}) 不一致`,
      });
    }
    if (item.locator !== source.locator) {
      errors.push({
        code: 'evidence_locator_mismatch',
        message: `${at} locator (${item.locator}) 与规范化语料 (${source.locator}) 不一致`,
      });
    }

    const trace = traceQuoteAgainstSource(item.text, source.text);
    if (trace.unapprovedTokens.length > 0) {
      errors.push({
        code: 'unapproved_redaction_token',
        message: `${at} 引文包含原语料不存在且不在脱敏白名单内的方括号内容：${trace.unapprovedTokens.join('、')}；请删除引号内自由解释/编造内容，或改用标准脱敏占位词（如 [已脱敏]/[人名]/[品牌名]/[手机号]）并附 redaction_note`,
      });
    } else if (trace.usedRedaction && (typeof item.redaction_note !== 'string' || !item.redaction_note.trim())) {
      errors.push({
        code: 'redaction_note_required',
        message: `${at} 使用了方括号脱敏标记但缺少非空 redaction_note 声明`,
      });
    }

    if (!trace.traceable) {
      if (trace.unapprovedTokens.length === 0) {
        errors.push({
          code: 'quote_not_traceable',
          message: `${at} text 无法按顺序逐字回溯至 normalized-corpus.jsonl（record_id=${recordKey}）；须使用原文连续片段并在隐私脱敏时附 redaction_note`,
        });
      }
    } else if (isShortQuoteRisk(item.text)) {
      warnings.push({
        code: 'short_quote_truncation_risk',
        message: `${at} 原音节选过短（少于 4 个汉字或 8 个英文字符），存在断章取义风险：「${item.text}」`,
      });
    }
  }

  return {
    corpusById,
    errors,
    warnings,
    failures: errors.map((e) => e.message),
  };
}

function resolveThreadAndContext(ev, corpusById) {
  const recKey = typeof ev?.record_id === 'string' ? ev.record_id.trim() : '';
  const corpusRec = corpusById?.get(recKey);
  const th = ev.thread_id ?? corpusRec?.thread_id ?? null;
  const threadId = th && String(th).trim() ? String(th).trim() : null;
  const ctx = String(ev.context || corpusRec?.context || '').trim();
  const datasetId = String(ev.dataset_id || ev.source_id || '').trim();
  return { datasetId, threadId, context: ctx };
}

function isContextuallyIndependent(evA, evB, corpusById) {
  const a = resolveThreadAndContext(evA, corpusById);
  const b = resolveThreadAndContext(evB, corpusById);
  if (a.datasetId && b.datasetId && a.datasetId !== b.datasetId) return true;
  if (a.threadId && b.threadId) return a.threadId !== b.threadId;
  if (a.context && b.context && a.context !== b.context) return true;
  return false;
}

function checkIndependentSupport(supportEntries, corpusById, at) {
  const namedActors = new Set();
  const namedEntries = [];
  const anonEntries = [];

  for (const ev of supportEntries) {
    const actorNorm = String(ev.actor_identity ?? '').trim().toLowerCase();
    const isAnon = !actorNorm || ANONYMOUS_ACTORS.has(actorNorm);
    if (isAnon) anonEntries.push(ev);
    else {
      namedActors.add(actorNorm);
      namedEntries.push(ev);
    }
  }

  if (namedActors.size >= 2) return null;

  if (anonEntries.length === 0) {
    return {
      code: 'insufficient_independent_sources',
      message: `${at} approved 主张的全部 support_ids 来自同一说话者 (${[...namedActors][0]})；严禁同作者重复发言冒充双独立证据（单源语料请改状态为 hypothesis/downgraded 或显式声明 single_source_downgrade=true 且 confidence="低"）`,
    };
  }

  if (namedActors.size === 0) {
    for (let i = 0; i < anonEntries.length; i += 1) {
      for (let j = i + 1; j < anonEntries.length; j += 1) {
        if (isContextuallyIndependent(anonEntries[i], anonEntries[j], corpusById)) return null;
      }
    }
    return {
      code: 'insufficient_independent_sources',
      message: `${at} approved 主张的支持证据均为匿名说话者且属于同一对话链或同一语境，无法证实至少 2 个独立来源/上下文`,
    };
  }

  // namedActors.size === 1 && anonEntries.length >= 1:
  // At least one anonymous entry must be provably independent (distinct dataset_id, distinct thread_id, or distinct non-empty context) from ALL named-actor entries
  const hasIndependentAnon = anonEntries.some((anon) =>
    namedEntries.every((named) => isContextuallyIndependent(anon, named, corpusById)),
  );
  if (!hasIndependentAnon) {
    return {
      code: 'insufficient_independent_sources',
      message: `${at} approved 主张仅有 1 位具名说话者且其余匿名证据来自同一数据集、无独立对话链且语境相同，无法排除同一发声源`,
    };
  }
  return null;
}

export function validateEvidenceAndClaims(evidence, ledger, { corpusById = null, sourceById = null } = {}) {
  const entries = evidenceEntries(evidence);
  const claims = claimEntries(ledger);
  const errors = [];
  const warnings = [];
  const identityStatuses = new Set(['verified', 'inferred', 'unknown']);
  const confidenceLevels = new Set(['高', '中', '低']);
  const validStatuses = new Set(['approved', 'hypothesis', 'downgraded', 'rejected']);
  const validClaimNatures = new Set(['empirical', 'generative_hypothesis']);

  if (!Array.isArray(entries) || !entries.length) {
    errors.push({ code: 'evidence_empty', message: 'evidence-index.json 必须包含非空 entries 数组' });
  }
  if (!Array.isArray(claims) || !claims.length) {
    errors.push({ code: 'claims_empty', message: 'claim-ledger.json 必须包含非空 claims 数组' });
  }

  const evidenceById = new Map();
  const handleSet = new Set();

  for (const [index, item] of (entries ?? []).entries()) {
    const at = `evidence[${index}]`;
    for (const key of ['evidence_id', 'record_id', 'source_id', 'dataset_id', 'locator', 'actor_identity', 'identity_status', 'evidence_role', 'handle', 'text']) {
      if (typeof item?.[key] !== 'string' || !item[key].trim()) {
        errors.push({ code: 'evidence_missing_field', message: `${at} 缺少必填字符串字段 ${key}` });
      }
    }
    if (typeof item?.evidence_role === 'string' && item.evidence_role.trim().toLowerCase() === 'unassigned') {
      errors.push({
        code: 'unassigned_evidence_role',
        message: `${at}(${item.evidence_id ?? '?'}) evidence_role 不得为 "unassigned"`,
      });
    }
    if (item?.identity_status && !identityStatuses.has(item.identity_status)) {
      errors.push({
        code: 'invalid_identity_status',
        message: `${at} identity_status 必须是 verified / inferred / unknown`,
      });
    }
    if (item?.evidence_id) {
      if (evidenceById.has(item.evidence_id)) {
        errors.push({ code: 'duplicate_evidence_id', message: `${at} 重复 evidence_id：${item.evidence_id}` });
      }
      evidenceById.set(item.evidence_id, item);
    }
    if (item?.handle) {
      if (handleSet.has(item.handle)) {
        errors.push({ code: 'duplicate_evidence_handle', message: `${at} 重复 handle：${item.handle}` });
      }
      handleSet.add(item.handle);
    }
    if (sourceById && item?.source_id) {
      const src = sourceById.get(item.source_id);
      if (!src) {
        errors.push({
          code: 'unknown_source_id',
          message: `${at}(${item.evidence_id}) source_id 在 source-index.json 中不存在：${item.source_id}`,
        });
      } else if (src.coverage?.status === 'unread' || src.coverage?.status === 'excluded') {
        errors.push({
          code: 'evidence_from_skipped_source',
          message: `${at}(${item.evidence_id}) 引用了 ${src.coverage.status} 来源：${item.source_id}`,
        });
      }
    }
  }

  const claimIds = new Set();
  for (const [index, claim] of (claims ?? []).entries()) {
    const at = `claim[${index}](${claim?.claim_id ?? '?'})`;
    for (const key of ['claim_id', 'claim', 'confidence', 'confidence_reason', 'boundary', 'status']) {
      if (typeof claim?.[key] !== 'string' || !claim[key].trim()) {
        errors.push({ code: 'claim_missing_field', message: `${at} 缺少必填字段 ${key}` });
      }
    }
    if (claim?.confidence && !confidenceLevels.has(claim.confidence)) {
      errors.push({ code: 'invalid_confidence', message: `${at} confidence 必须是 高、中 或 低` });
    }
    if (claim?.status && !validStatuses.has(claim.status)) {
      errors.push({ code: 'invalid_claim_status', message: `${at} status 必须是 approved / hypothesis / downgraded / rejected` });
    }
    if (claim?.claim_nature !== undefined && !validClaimNatures.has(claim.claim_nature)) {
      errors.push({ code: 'invalid_claim_nature', message: `${at} claim_nature 必须是 empirical 或 generative_hypothesis` });
    }
    if (claim?.claim_id) {
      if (claimIds.has(claim.claim_id)) {
        errors.push({ code: 'duplicate_claim_id', message: `${at} 重复 claim_id：${claim.claim_id}` });
      }
      claimIds.add(claim.claim_id);
    }

    for (const key of ['support_ids', 'counter_ids']) {
      if (!Array.isArray(claim?.[key])) {
        errors.push({ code: 'claim_ids_not_array', message: `${at} ${key} 必须是数组` });
        continue;
      }
      for (const id of claim[key]) {
        if (!evidenceById.has(id)) {
          errors.push({ code: 'unknown_evidence_ref', message: `${at} ${key} 引用了不存在的 evidence_id：${id}` });
        }
      }
    }

    const supportIds = Array.isArray(claim?.support_ids) ? claim.support_ids : [];
    const counterIds = Array.isArray(claim?.counter_ids) ? claim.counter_ids : [];
    if (new Set(supportIds).size !== supportIds.length) {
      errors.push({ code: 'duplicate_support_id', message: `${at} support_ids 含重复条目` });
    }
    if (new Set(counterIds).size !== counterIds.length) {
      errors.push({ code: 'duplicate_counter_id', message: `${at} counter_ids 含重复条目` });
    }
    const overlap = supportIds.filter((id) => counterIds.includes(id));
    if (overlap.length > 0) {
      errors.push({ code: 'support_counter_overlap', message: `${at} 同一 evidence_id 不能同时出现在支持与反证中：${overlap.join(', ')}` });
    }

    if (claim?.status === 'approved') {
      const supportEntries = supportIds.map((id) => evidenceById.get(id)).filter(Boolean);

      // 1. Hard-block provenance: "unverified_summary" backing an approved claim
      if (sourceById) {
        for (const ev of supportEntries) {
          const src = sourceById.get(ev.source_id);
          if (src?.provenance === 'unverified_summary') {
            errors.push({
              code: 'summary_source_backing_approved_claim',
              message: `${at} 为 approved 主张，但支持证据 ${ev.evidence_id} 来自 provenance="${src.provenance}" 来源 (${ev.source_id})；无原件摘要禁止作为正式结论依据`,
            });
          }
        }
      }

      // 2. Explicit counter-evidence OR documented counter_search_note
      if (counterIds.length === 0) {
        const note = typeof claim.counter_search_note === 'string' ? claim.counter_search_note.trim() : '';
        if (!note || note.length < 8 || LAZY_COUNTER_NOTES.has(note.toLowerCase())) {
          errors.push({
            code: 'counter_evidence_required',
            message: `${at} 为 approved 主张但 counter_ids 为空且缺少有效的 counter_search_note（须说明检索范围、关键词与未发现反证的原因）`,
          });
        }
      }

      // 3. Independent source/actor check (or explicit single_source_downgrade with confidence === '低')
      if (claim.single_source_downgrade === true) {
        if (supportIds.length < 1) {
          errors.push({ code: 'insufficient_support', message: `${at} 至少需要 1 条 support_ids` });
        }
        if (claim.confidence !== '低') {
          errors.push({
            code: 'single_source_downgrade_requires_low_confidence',
            message: `${at} 启用了 single_source_downgrade=true，confidence 必须显式降为 "低"（当前为 "${claim.confidence}"）`,
          });
        }
      } else {
        if (supportIds.length < 2) {
          errors.push({
            code: 'insufficient_independent_sources',
            message: `${at} approved 主张至少需要 2 条独立 support_ids（或声明 single_source_downgrade=true 且 confidence="低"）`,
          });
        } else if (supportEntries.length === supportIds.length) {
          const distinctRecords = new Set(supportEntries.map((ev) => String(ev.record_id ?? '').trim()));
          if (distinctRecords.size < 2) {
            errors.push({
              code: 'same_record_support',
              message: `${at} approved 主张的全部 support_ids 来自同一条逻辑记录 (${[...distinctRecords][0]})，不得以同条拆段冒充双独立证据`,
            });
          } else {
            const indepErr = checkIndependentSupport(supportEntries, corpusById, at);
            if (indepErr) errors.push(indepErr);
          }
        }
      }
    }
  }

  return {
    entries: entries ?? [],
    claims: claims ?? [],
    evidenceById,
    errors,
    warnings,
    failures: errors.map((e) => e.message),
  };
}

const CALENDAR_DATE_RE = new RegExp(
  [
    // Full 3-part calendar dates with consistent separator: YYYY-M-D, YYYY/M/D, YYYY.M.D
    '(?<!\\d)(?<!\\d,)(?:19|20)\\d{2}([-/.])(?:0?[1-9]|1[0-2])\\1(?:0?[1-9]|[12]\\d|3[01])(?![\\d/%％]|,\\d|\\.\\d)',
    // Chinese calendar dates: YYYY年, YYYY年M月, YYYY年M月D日/号
    '(?<!\\d)(?<!\\d,)(?:19|20)\\d{2}\\s*年(?:\\s*(?:0?[1-9]|1[0-2])\\s*月(?:\\s*(?:0?[1-9]|[12]\\d|3[01])\\s*[日号])?)?',
    // 2-part hyphenated year-month: YYYY-01..YYYY-12 (allows range hyphen to another 19xx/20xx year)
    '(?<!\\d)(?<!\\d,)(?:19|20)\\d{2}-(?:0[1-9]|1[0-2])(?![\\d/%％]|-(?!\\s*(?:19|20)\\d{2})|,\\d|\\.\\d)',
    // 2-part slash year-month: YYYY/01..YYYY/12 (strictly 2-digit month; never eats 4-digit ratios like 1019/1501 or 2001/12000)
    '(?<!\\d)(?<!\\d,)(?:19|20)\\d{2}\\/(?:0[1-9]|1[0-2])(?![\\d/%％]|,\\d|\\.\\d)',
    // 2-part dotted year-month: YYYY.01..YYYY.12 (strictly 2-digit month; never eats decimals like 1999.5 or 1999.05 元)
    '(?<!\\d)(?<!\\d,)(?:19|20)\\d{2}\\.(?:0[1-9]|1[0-2])(?![\\d/%％.]|,\\d|\\s*(?:元|万|亿|倍|[%％]))',
  ].join('|'),
  'g',
);

export function stripCalendarDates(text) {
  return String(text ?? '').replace(CALENDAR_DATE_RE, ' ');
}

function parseScalarNumberTokens(token) {
  const scrubbed = stripCalendarDates(token).replace(/[,，]/g, '');
  const values = [];
  for (const m of scrubbed.matchAll(/(?<![A-Za-z_\d.])([+-]?\d+(?:\.\d+)?)(亿|万|千|(?:w|k)(?![A-Za-z]))?(?![\d.])/gi)) {
    // Only keep leading +/- if not immediately attached to a preceding digit/range separator
    let numStr = m[1];
    if ((numStr.startsWith('+') || numStr.startsWith('-')) && m.index > 0 && /[\d]/.test(scrubbed[m.index - 1])) {
      numStr = numStr.slice(1);
    }
    const base = Number.parseFloat(numStr);
    if (!Number.isFinite(base)) continue;
    const unit = (m[2] ?? '').toLowerCase();
    const mult = unit === '亿' ? 1e8 : (unit === '万' || unit === 'w') ? 1e4 : (unit === '千' || unit === 'k') ? 1e3 : 1;
    values.push(base * mult);
  }
  return values;
}

export function validateMetrics(value) {
  const metrics = Array.isArray(value) ? value : value?.metrics;
  const errors = [];
  const warnings = [];
  if (!Array.isArray(metrics)) {
    errors.push({ code: 'metrics_not_array', message: 'metrics-ledger.json 必须包含 metrics 数组' });
    return { metrics: [], errors, warnings, failures: errors.map((e) => e.message) };
  }

  const ids = new Set();
  const partitions = new Map();

  for (const [index, metric] of metrics.entries()) {
    const at = `metric[${index}](${metric?.metric_id ?? '?'})`;
    const kind = metric?.kind ?? (metric?.value !== undefined && metric?.numerator === undefined ? 'scalar' : 'ratio');

    for (const key of ['metric_id', 'label', 'filter', 'generation']) {
      if (typeof metric?.[key] !== 'string' || !metric[key].trim()) {
        errors.push({ code: 'metric_missing_field', message: `${at} 缺少必填字段 ${key}` });
      }
    }
    if (!Array.isArray(metric?.report_tokens) || !metric.report_tokens.length || metric.report_tokens.some((token) => typeof token !== 'string' || !token.trim())) {
      errors.push({ code: 'metric_tokens_required', message: `${at} report_tokens 必须是非空字符串数组` });
    }
    if (metric?.metric_id) {
      if (ids.has(metric.metric_id)) {
        errors.push({ code: 'duplicate_metric_id', message: `${at} 重复 metric_id：${metric.metric_id}` });
      }
      ids.add(metric.metric_id);
    }

    if (kind === 'scalar') {
      if (typeof metric?.value !== 'number' || !Number.isFinite(metric.value)) {
        errors.push({ code: 'metric_scalar_value_invalid', message: `${at} scalar 指标必须提供有限数值 value` });
      }
      if (typeof metric?.unit !== 'string' || !metric.unit.trim()) {
        errors.push({ code: 'metric_scalar_unit_required', message: `${at} scalar 指标必须提供非空 unit` });
      }
      if (typeof metric?.denominator_note !== 'string' || !metric.denominator_note.trim()) {
        errors.push({ code: 'metric_scalar_denominator_note_required', message: `${at} scalar 指标必须提供非空 denominator_note` });
      }
      if (typeof metric?.value === 'number' && Number.isFinite(metric.value) && Array.isArray(metric?.report_tokens)) {
        const tol = Math.max(1e-9, Math.abs(metric.value) * 0.005);
        for (const tok of metric.report_tokens) {
          for (const parsedVal of parseScalarNumberTokens(tok)) {
            if (Math.abs(parsedVal - metric.value) > tol) {
              errors.push({
                code: 'metric_scalar_mismatch',
                message: `${at} scalar 展示字面 "${tok}" 解析值 ${parsedVal} 与指标汇总表 value=${metric.value} 不一致`,
              });
            }
          }
        }
      }
    } else if (kind === 'ratio') {
      for (const key of ['numerator', 'denominator']) {
        if (typeof metric?.[key] !== 'number' || !Number.isFinite(metric[key])) {
          errors.push({ code: 'metric_ratio_invalid', message: `${at} ${key} 必须是有限数值` });
        }
      }
      if (typeof metric?.numerator === 'number' && typeof metric?.denominator === 'number'
        && Number.isFinite(metric.numerator) && Number.isFinite(metric.denominator)) {
        if (metric.denominator <= 0) {
          errors.push({ code: 'metric_denominator_non_positive', message: `${at} denominator 必须大于 0` });
        } else if (metric.numerator < -1e-9 || metric.numerator > metric.denominator + Math.max(1e-9, Math.abs(metric.denominator) * 1e-9)) {
          errors.push({ code: 'metric_numerator_out_of_range', message: `${at} numerator (${metric.numerator}) 必须位于 0 与 denominator (${metric.denominator}) 之间` });
        } else {
          const exactRatio = metric.numerator / metric.denominator;
          const exactPct = exactRatio * 100;
          if (metric.percentage === undefined || metric.percentage === null) {
            errors.push({
              code: 'metric_percentage_required',
              message: `${at} ratio 指标必须显式物化 percentage 字段（期望 ${exactPct.toFixed(1)}），供下游 fact-check surface 原生核验`,
            });
          } else if (typeof metric.percentage !== 'number' || !Number.isFinite(metric.percentage) || Math.abs(metric.percentage - exactPct) > 0.15 + 1e-9) {
            errors.push({
              code: 'metric_percentage_mismatch',
              message: `${at} percentage=${metric.percentage} 与 ${metric.numerator}/${metric.denominator} 精确值 ${exactPct.toFixed(2)}% 偏差超过 0.15%`,
            });
          }
          if (metric.ratio !== undefined && metric.ratio !== null) {
            if (typeof metric.ratio !== 'number' || !Number.isFinite(metric.ratio) || Math.abs(metric.ratio - exactRatio) > 0.0015 + 1e-9) {
              errors.push({
                code: 'metric_ratio_mismatch',
                message: `${at} ratio=${metric.ratio} 与 ${metric.numerator}/${metric.denominator} 精确值 ${exactRatio.toFixed(6)} 偏差超过 0.0015`,
              });
            }
          }
          for (const tok of metric.report_tokens ?? []) {
            const pctMatches = [...String(tok).matchAll(/(\d+(?:\.\d+)?)\s*[%％]/g)];
            for (const pm of pctMatches) {
              const tokPct = Number.parseFloat(pm[1]);
              if (Number.isFinite(tokPct) && Math.abs(tokPct - exactPct) > 0.15 + 1e-9) {
                errors.push({
                  code: 'metric_percentage_mismatch',
                  message: `${at} report_tokens "${tok}" 百分比 ${tokPct}% 与 ${metric.numerator}/${metric.denominator} (${exactPct.toFixed(2)}%) 不一致`,
                });
              }
            }
            const scrubbedTok = stripCalendarDates(tok).replace(/[,，]/g, '');
            for (const fracMatch of scrubbedTok.matchAll(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g)) {
              const fn = Number.parseFloat(fracMatch[1]);
              const fd = Number.parseFloat(fracMatch[2]);
              if (Math.abs(fn - metric.numerator) > 1e-9 || Math.abs(fd - metric.denominator) > 1e-9) {
                errors.push({
                  code: 'metric_fraction_mismatch',
                  message: `${at} report_tokens "${tok}" 与指标汇总表 ${metric.numerator}/${metric.denominator} 不一致`,
                });
              }
            }
          }
        }
      }
      if (metric?.partition_id) {
        const list = partitions.get(metric.partition_id) ?? [];
        list.push(metric);
        partitions.set(metric.partition_id, list);
      }
    } else {
      errors.push({ code: 'metric_invalid_kind', message: `${at} 非法 kind "${kind}"；仅支持 ratio | scalar` });
    }
  }

  for (const [partitionId, group] of partitions) {
    const denominator = group[0].denominator;
    const denomTol = Math.max(1e-9, Math.abs(denominator) * 1e-9);
    const sameDenominator = group.every((item) => Math.abs(item.denominator - denominator) <= denomTol);
    if (!sameDenominator) {
      errors.push({ code: 'partition_denominator_mismatch', message: `partition ${partitionId} 使用了不一致的 denominator` });
    } else {
      const total = group.reduce((sum, item) => sum + item.numerator, 0);
      if (Math.abs(total - denominator) > denomTol) {
        errors.push({
          code: 'partition_sum_mismatch',
          message: `partition ${partitionId} 分子合计 ${total}，期望等于分母 ${denominator}；分类必须互斥或移除 partition_id`,
        });
      }
    }
  }

  return {
    metrics,
    errors,
    warnings,
    failures: errors.map((e) => e.message),
  };
}

export function hasPlaceholders(text) {
  return /\{\{[^}]+\}\}|PLACEHOLDER|<!--\s*METHOD_MODULE\s*-->/.test(String(text ?? ''));
}

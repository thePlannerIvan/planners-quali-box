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
const BRACKET_REDACTION_GLOBAL_RE = /\[[^\]]+\]|【(?:已脱敏|隐私|脱敏|省略|隐去)[^】]*】/g;
const ANONYMOUS_ACTORS = new Set(['unknown', '匿名', '匿名用户', 'anonymous', 'n/a', '-', 'none', '未知']);
const LAZY_COUNTER_NOTES = new Set(['无', '没有', '暂无', '未找到', '无反证', 'none', 'n/a', 'na', '-', 'null']);

export function isShortQuoteRisk(text) {
  const withoutRedaction = String(text ?? '')
    .normalize('NFKC')
    .replace(/\[[^\]]*\]|【[^】]*】|\.{3,}|…+/g, ' ');
  const compact = comparableText(withoutRedaction).replace(/\s+/g, '');
  if (!compact) return true;
  if (CJK_RE.test(compact)) return compact.length < 4;
  return compact.length < 8;
}

function excerptSegments(value, splitBracketTokens = true) {
  const splitter = splitBracketTokens
    ? /(?:\.{3,}|…+|\[[^\]]*\]|【(?:已脱敏|隐私|脱敏|省略|隐去)[^】]*】)/
    : /(?:\.{3,}|…+)/;
  return String(value ?? '')
    .normalize('NFKC')
    .split(splitter)
    .map(comparableText)
    .filter((part) => (CJK_RE.test(part) ? part.length >= 2 : part.length >= 4));
}

export function hasBracketRedaction(text, sourceRawText = null) {
  const raw = String(text ?? '');
  const matches = raw.match(BRACKET_REDACTION_GLOBAL_RE);
  if (!matches || matches.length === 0) return false;
  if (typeof sourceRawText !== 'string') return true;
  const normSource = sourceRawText.normalize('NFKC');
  return matches.some((token) => !normSource.includes(token.normalize('NFKC')));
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
    const recordKey = item?.record_id;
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

    const introducedRedaction = hasBracketRedaction(item.text, source.text);
    if (introducedRedaction && (typeof item.redaction_note !== 'string' || !item.redaction_note.trim())) {
      errors.push({
        code: 'redaction_note_required',
        message: `${at} 使用了方括号脱敏标记但缺少非空 redaction_note 声明`,
      });
    }

    const sourceText = comparableText(source.text);
    const evidenceText = comparableText(item.text);
    let traceable = false;
    if (sourceText && evidenceText && !introducedRedaction && sourceText.includes(evidenceText)) {
      traceable = true;
    } else if (sourceText) {
      const segments = excerptSegments(item.text, introducedRedaction);
      let cursor = 0;
      traceable = segments.length > 0;
      for (const segment of segments) {
        const found = sourceText.indexOf(segment, cursor);
        if (found < 0) {
          traceable = false;
          break;
        }
        cursor = found + segment.length;
      }
    }

    if (!traceable) {
      errors.push({
        code: 'quote_not_traceable',
        message: `${at} text 无法按顺序逐字回溯至 normalized-corpus.jsonl（record_id=${recordKey}）；须使用原文连续片段并在隐私脱敏时附 redaction_note`,
      });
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
  const corpusRec = corpusById?.get(ev.record_id);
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

      // 1. Hard-block provenance: "summary" backing an approved claim
      if (sourceById) {
        for (const ev of supportEntries) {
          const src = sourceById.get(ev.source_id);
          if (src?.provenance === 'summary') {
            errors.push({
              code: 'summary_source_backing_approved_claim',
              message: `${at} 为 approved 主张，但支持证据 ${ev.evidence_id} 来自 provenance="summary" 来源 (${ev.source_id})；二次摘要禁止作为正式结论依据`,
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
          const distinctRecords = new Set(supportEntries.map((ev) => ev.record_id));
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

function parseScalarNumberToken(token) {
  const s = String(token ?? '').replace(/[,，\s]/g, '');
  const m = s.match(/([+-]?\d+(?:\.\d+)?)(亿|万|千|w|k)?/i);
  if (!m) return null;
  const base = Number.parseFloat(m[1]);
  if (!Number.isFinite(base)) return null;
  const unit = (m[2] ?? '').toLowerCase();
  const mult = unit === '亿' ? 1e8 : (unit === '万' || unit === 'w') ? 1e4 : (unit === '千' || unit === 'k') ? 1e3 : 1;
  return base * mult;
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
        for (const tok of metric.report_tokens) {
          const parsedVal = parseScalarNumberToken(tok);
          if (parsedVal !== null) {
            const tol = Math.max(0.05, Math.abs(metric.value) * 0.005);
            if (Math.abs(parsedVal - metric.value) > tol) {
              errors.push({
                code: 'metric_scalar_mismatch',
                message: `${at} scalar 展示字面 "${tok}" 解析值 ${parsedVal} 与账本 value=${metric.value} 不一致`,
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
        } else if (metric.numerator < 0 || metric.numerator > metric.denominator) {
          errors.push({ code: 'metric_numerator_out_of_range', message: `${at} numerator (${metric.numerator}) 必须位于 0 与 denominator (${metric.denominator}) 之间` });
        } else {
          const exactPct = (metric.numerator / metric.denominator) * 100;
          if (metric.percentage !== undefined) {
            if (typeof metric.percentage !== 'number' || !Number.isFinite(metric.percentage) || Math.abs(metric.percentage - exactPct) > 0.15) {
              errors.push({
                code: 'metric_percentage_mismatch',
                message: `${at} percentage=${metric.percentage} 与 ${metric.numerator}/${metric.denominator} 精确值 ${exactPct.toFixed(2)}% 偏差超过 0.15%`,
              });
            }
          }
          for (const tok of metric.report_tokens ?? []) {
            const pctMatches = [...String(tok).matchAll(/(\d+(?:\.\d+)?)\s*[%％]/g)];
            for (const pm of pctMatches) {
              const tokPct = Number.parseFloat(pm[1]);
              if (Number.isFinite(tokPct) && Math.abs(tokPct - exactPct) > 0.15) {
                errors.push({
                  code: 'metric_percentage_mismatch',
                  message: `${at} report_tokens "${tok}" 百分比 ${tokPct}% 与 ${metric.numerator}/${metric.denominator} (${exactPct.toFixed(2)}%) 不一致`,
                });
              }
            }
            const scrubbedTok = String(tok).replace(/[,，]/g, '').replace(/\d{4}\/\d{1,2}\/\d{1,2}/g, ' ');
            for (const fracMatch of scrubbedTok.matchAll(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g)) {
              const fn = Number.parseFloat(fracMatch[1]);
              const fd = Number.parseFloat(fracMatch[2]);
              if (Math.abs(fn - metric.numerator) > 1e-9 || Math.abs(fd - metric.denominator) > 1e-9) {
                errors.push({
                  code: 'metric_fraction_mismatch',
                  message: `${at} report_tokens "${tok}" 与账本 ${metric.numerator}/${metric.denominator} 不一致`,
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
    const denominators = new Set(group.map((item) => item.denominator));
    if (denominators.size !== 1) {
      errors.push({ code: 'partition_denominator_mismatch', message: `partition ${partitionId} 使用了不一致的 denominator` });
    } else {
      const denominator = group[0].denominator;
      const total = group.reduce((sum, item) => sum + item.numerator, 0);
      if (total !== denominator) {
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

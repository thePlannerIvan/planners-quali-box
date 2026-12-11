/**
 * 跨箱上游定量基准指标解析、SHA-256 完整性校验与来源血统防洗白模块（Quanti verified_analysis -> Quali）。
 *
 * 与 planners-quanti-box/scripts/lib/quali-evidence.mjs 严格对称：
 * - 唯一真源：`<runDir>/source-index.json` 中以 `audit_layer.mode === "verified_analysis"` 导入的
 *   定量分析条目及其绑定的 `analysis_results` (`analysis-results.json`)；
 * - 严格按需解析 `report-spec.json` 的 `upstream_metric_refs: [{ source_id, result_id, label? }]`；
 * - 绝不将同文件未显式引用的其余结果值泄漏进定性正文数字白名单。
 */
import fs from 'node:fs';
import path from 'node:path';
import { isBlank } from './cli-args.mjs';
import { computeIndexSha256, sha256File } from './json-hash.mjs';
import { CURRENT_SOURCE_INDEX_VERSION, normalizeProvenance } from './provenance.mjs';
import { addNumericTokensFromString, isSkippedCoverage, isSubpath } from './shared-utils.mjs';

const ALLOWED_FORMAL_PROVENANCE = new Set(['source', 'verified_derived']);
const SHA256_RE = /^[a-f0-9]{64}$/;

function isSafeRelativePath(relPath) {
  if (typeof relPath !== 'string' || relPath.trim() === '') return false;
  if (relPath.includes('\0')) return false;
  if (path.isAbsolute(relPath)) return false;
  return true;
}

function resolveSourceIndexPath(runDirOrIndexPath) {
  if (isBlank(runDirOrIndexPath)) return null;
  const resolved = path.resolve(String(runDirOrIndexPath));
  if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
    const direct = path.join(resolved, 'source-index.json');
    if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;
    const nested = path.join(resolved, 'work', '01_design', 'source-index.json');
    if (fs.existsSync(nested) && fs.statSync(nested).isFile()) return nested;
    return direct;
  }
  return resolved;
}

function normalizeArtifactEntry(item) {
  if (typeof item === 'string') {
    return { path: item, sha256: null, role: null };
  }
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    return {
      path: typeof item.path === 'string' ? item.path : null,
      sha256: typeof item.sha256 === 'string' ? item.sha256 : null,
      role: typeof item.role === 'string' ? item.role : null,
    };
  }
  return null;
}

function findAnalysisResultsArtifact(artifacts) {
  if (!Array.isArray(artifacts)) return null;
  const normalized = artifacts.map(normalizeArtifactEntry).filter(Boolean);
  return (
    normalized.find((art) => art.role === 'analysis_results')
    ?? normalized.find((art) => art.path && path.basename(art.path) === 'analysis-results.json')
    ?? null
  );
}

function lookupResultEntry(resultsDoc, resultId) {
  if (!resultsDoc || typeof resultsDoc !== 'object') return null;
  const results = resultsDoc.results;
  if (results && typeof results === 'object' && !Array.isArray(results)) {
    if (Object.prototype.hasOwnProperty.call(results, resultId)) {
      return results[resultId];
    }
  }
  return null;
}

function loadVerifiedPlanMeta(absResultsPath, resultsDoc) {
  const planSha = resultsDoc?.input?.plan_sha256;
  if (typeof planSha !== 'string' || !SHA256_RE.test(planSha)) return null;
  const resultsDir = path.dirname(absResultsPath);
  const planPath = path.join(resultsDir, 'plan.json');
  if (!fs.existsSync(planPath) || !fs.statSync(planPath).isFile()) return null;
  try {
    const realDir = fs.realpathSync(resultsDir);
    const realPlan = fs.realpathSync(planPath);
    if (!isSubpath(realPlan, realDir)) return null;
    if (sha256File(realPlan) !== planSha) return null;
    const planDoc = JSON.parse(fs.readFileSync(realPlan, 'utf8'));
    const contractsById = new Map();
    for (const c of planDoc?.metric_contracts ?? []) {
      if (c?.contract_id) contractsById.set(c.contract_id, c);
    }
    return {
      primary_method: typeof planDoc?.primary_method === 'string' ? planDoc.primary_method : null,
      contractsById,
    };
  } catch {
    return null;
  }
}

function formatCleanNumber(n, digits = null) {
  const cleaned = Number(n.toPrecision(12));
  if (Object.is(cleaned, -0)) return '0';
  if (Number.isInteger(digits) && digits >= 0 && digits <= 6) {
    return cleaned.toFixed(digits);
  }
  return String(cleaned);
}

const PERCENT_UNIT_RE = /^(?:%|％|percent|percentage|pct|百分比)$/i;
const PP_UNIT_RE = /^(?:pp|pct_pt|percentage_point|percentage_points|百分点)$/i;
const FRACTION_UNIT_RE = /^(?:ratio_0_1|fraction|proportion|share_0_1|rate_0_1)$/i;
const PERCENT_FORMAT_RE = /^(?:percent|percentage|pct|pp|ratio_0_1)$/i;

function isPercentUnit(unit) {
  if (typeof unit !== 'string') return false;
  return PERCENT_UNIT_RE.test(unit.trim());
}

function classifyPercentMode(num, { unit = null, inputScale = null, format = null } = {}) {
  const unitTrim = typeof unit === 'string' ? unit.trim() : '';
  const fmtTrim = typeof format === 'string' ? format.trim().toLowerCase() : '';
  const abs = Math.abs(Number(num.toPrecision(12)));

  if (inputScale === 'fraction' || fmtTrim === 'ratio_0_1' || FRACTION_UNIT_RE.test(unitTrim)) {
    return 'fraction_to_pct';
  }
  if (inputScale === 'percent' || PP_UNIT_RE.test(unitTrim) || fmtTrim === 'pp') {
    return 'already_pct';
  }
  if (PERCENT_UNIT_RE.test(unitTrim) || PERCENT_FORMAT_RE.test(fmtTrim)) {
    if (abs <= 1 && (!Number.isInteger(abs) || abs === 0)) {
      return 'fraction_to_pct';
    }
    return 'already_pct';
  }
  return 'none';
}

function formatScalarNumericDisplay(num, { unit = null, inputScale = null, format = null, digits = null } = {}) {
  const pctMode = classifyPercentMode(num, { unit, inputScale, format });
  if (pctMode === 'fraction_to_pct') {
    const pct = Number((num * 100).toPrecision(12));
    const useDigits = Number.isInteger(digits) ? digits : 1;
    return `${formatCleanNumber(pct, useDigits)}%`;
  }
  const formatted = formatCleanNumber(num, digits);
  if (isPercentUnit(unit) || (pctMode === 'already_pct' && isBlank(unit))) return `${formatted}%`;
  if (!isBlank(unit)) return `${formatted} ${String(unit).trim()}`;
  return formatted;
}

function addNumericTokens(num, outSet, { unit = null, inputScale = null, format = null, digits = null } = {}) {
  if (typeof num !== 'number' || !Number.isFinite(num)) return;
  const abs = Math.abs(Number(num.toPrecision(12)));
  const exact = String(abs);
  outSet.add(exact);

  if (Number.isInteger(digits) && digits >= 0 && digits <= 6) {
    outSet.add(abs.toFixed(digits));
  }

  if (!Number.isInteger(abs)) {
    if (abs >= 1) {
      outSet.add(abs.toFixed(1));
      outSet.add(String(Number(abs.toFixed(1))));
      outSet.add(abs.toFixed(2));
      outSet.add(String(Number(abs.toFixed(2))));
    } else if (abs > 0) {
      const f2 = abs.toFixed(2);
      if (Number(f2) > 0) outSet.add(f2);
      const f3 = abs.toFixed(3);
      if (Number(f3) > 0) outSet.add(f3);
    }
  }

  const addPctVariants = (pctVal) => {
    const cleanPct = Math.abs(Number(pctVal.toPrecision(12)));
    const exactPct = String(cleanPct);
    outSet.add(`${exactPct}%`);
    if (Number.isInteger(cleanPct)) {
      outSet.add(`${cleanPct}.0%`);
    } else {
      outSet.add(`${cleanPct.toFixed(1)}%`);
      const trimmed1 = String(Number(cleanPct.toFixed(1)));
      outSet.add(`${trimmed1}%`);
      outSet.add(`${cleanPct.toFixed(2)}%`);
      const trimmed2 = String(Number(cleanPct.toFixed(2)));
      outSet.add(`${trimmed2}%`);
    }
    if (Number.isInteger(digits) && digits >= 0 && digits <= 6) {
      outSet.add(`${cleanPct.toFixed(digits)}%`);
    }
  };

  const pctMode = classifyPercentMode(abs, { unit, inputScale, format });
  if (pctMode === 'fraction_to_pct') {
    addPctVariants(abs * 100);
  } else if (pctMode === 'already_pct') {
    addPctVariants(abs);
  }
}

function collectSeriesNumericTokens(node, outSet, meta) {
  if (typeof node === 'number' && Number.isFinite(node)) {
    addNumericTokens(node, outSet, meta);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectSeriesNumericTokens(item, outSet, meta);
    return;
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'highlight' || k === 'label' || k === 'name' || k === 'group' || k === 'category' || k === 'series') {
        continue;
      }
      const fieldMeta = (k === 'n' || k === 'count' || k === 'sample_size')
        ? { unit: 'count', inputScale: null, digits: null }
        : meta;
      collectSeriesNumericTokens(v, outSet, fieldMeta);
    }
  }
}

function formatSeriesSummary(items, meta) {
  const MAX_ITEMS = 5;
  const formatted = items.slice(0, MAX_ITEMS).map((item) => {
    if (typeof item === 'number') {
      return formatScalarNumericDisplay(item, meta);
    }
    if (item && typeof item === 'object') {
      const label = item.label ?? item.name ?? item.group ?? item.category ?? item.x ?? null;
      const parts = [];
      if (typeof item.value === 'number') {
        parts.push(formatScalarNumericDisplay(item.value, meta));
      } else if (typeof item.y === 'number') {
        parts.push(formatScalarNumericDisplay(item.y, meta));
      } else {
        for (const [k, v] of Object.entries(item)) {
          if (typeof v === 'number') parts.push(`${k}=${formatCleanNumber(v)}`);
        }
      }
      if (typeof item.n === 'number') parts.push(`n=${formatCleanNumber(item.n)}`);
      if (typeof item.ci_low === 'number' && typeof item.ci_high === 'number') {
        parts.push(`[${formatScalarNumericDisplay(item.ci_low, meta)}, ${formatScalarNumericDisplay(item.ci_high, meta)}]`);
      } else if (typeof item.low === 'number' && typeof item.high === 'number') {
        parts.push(`[${formatScalarNumericDisplay(item.low, meta)}, ${formatScalarNumericDisplay(item.high, meta)}]`);
      }
      const body = parts.join(' ');
      return label !== null ? `${label}: ${body || JSON.stringify(item)}` : (body || JSON.stringify(item));
    }
    return String(item);
  });
  if (items.length > MAX_ITEMS) {
    formatted.push(`…（共 ${items.length} 项）`);
  }
  return formatted.join('；');
}

function extractResultMetadataAndTokens(entry, { planMeta, sourceAuditMethod }) {
  const traceObj = (entry.computation_trace && typeof entry.computation_trace === 'object' && !Array.isArray(entry.computation_trace))
    ? entry.computation_trace
    : null;
  const traceStr = typeof entry.computation_trace === 'string' && entry.computation_trace.trim()
    ? entry.computation_trace.trim()
    : null;
  const contract = (planMeta && entry.contract_id) ? (planMeta.contractsById.get(entry.contract_id) ?? null) : null;

  const unit = !isBlank(traceObj?.unit)
    ? String(traceObj.unit).trim()
    : (!isBlank(contract?.unit) ? String(contract.unit).trim() : null);
  const inputScale = (traceObj?.input_scale === 'fraction' || traceObj?.input_scale === 'percent')
    ? traceObj.input_scale
    : null;
  const format = !isBlank(traceObj?.format) ? String(traceObj.format).trim() : null;
  const digits = Number.isInteger(traceObj?.digits) ? traceObj.digits : null;
  const method = !isBlank(traceObj?.method)
    ? String(traceObj.method).trim()
    : (traceStr ?? planMeta?.primary_method ?? (!isBlank(sourceAuditMethod) ? String(sourceAuditMethod).trim() : null));
  const nVal = typeof traceObj?.n === 'number' && Number.isFinite(traceObj.n)
    ? traceObj.n
    : (typeof traceObj?.sample_size === 'number' && Number.isFinite(traceObj.sample_size) ? traceObj.sample_size : null);

  const meta = { unit, inputScale, format, digits };
  const tokens = new Set();

  let ciDisplay = null;
  let ciBounds = null;
  if (Array.isArray(traceObj?.ci) && traceObj.ci.length === 2
    && typeof traceObj.ci[0] === 'number' && Number.isFinite(traceObj.ci[0])
    && typeof traceObj.ci[1] === 'number' && Number.isFinite(traceObj.ci[1])) {
    ciBounds = [traceObj.ci[0], traceObj.ci[1]];
  } else if (typeof traceObj?.ci_low === 'number' && Number.isFinite(traceObj.ci_low)
    && typeof traceObj?.ci_high === 'number' && Number.isFinite(traceObj.ci_high)) {
    ciBounds = [traceObj.ci_low, traceObj.ci_high];
  } else if (typeof traceObj?.ci === 'string' && traceObj.ci.trim()) {
    ciDisplay = traceObj.ci.trim();
    addNumericTokensFromString(ciDisplay, tokens);
  }

  let ciLevelLabel = 'CI';
  if (typeof traceObj?.ci_level === 'number' && Number.isFinite(traceObj.ci_level)) {
    const pctLevel = traceObj.ci_level > 0 && traceObj.ci_level <= 1
      ? Number((traceObj.ci_level * 100).toPrecision(12))
      : Number(traceObj.ci_level.toPrecision(12));
    ciLevelLabel = `${pctLevel}% CI`;
    tokens.add(`${pctLevel}%`);
    tokens.add(String(pctLevel));
  }
  if (ciBounds) {
    const loStr = formatScalarNumericDisplay(ciBounds[0], meta);
    const hiStr = formatScalarNumericDisplay(ciBounds[1], meta);
    ciDisplay = `${ciLevelLabel} [${loStr}, ${hiStr}]`;
    addNumericTokens(ciBounds[0], tokens, meta);
    addNumericTokens(ciBounds[1], tokens, meta);
  }
  if (nVal !== null) {
    addNumericTokens(nVal, tokens, { unit: 'count', inputScale: null, digits: null });
  }

  let displayValue;
  if (entry.kind === 'scalar') {
    if (typeof entry.value === 'number') {
      if (!Number.isFinite(entry.value)) return { valid: false, reason: 'scalar value 非有限数值' };
      displayValue = formatScalarNumericDisplay(entry.value, meta);
      addNumericTokens(entry.value, tokens, meta);
    } else if (typeof entry.value === 'string') {
      if (isBlank(entry.value)) return { valid: false, reason: 'scalar string value 为空' };
      displayValue = entry.value.trim();
      addNumericTokensFromString(displayValue, tokens);
    } else if (typeof entry.value === 'boolean') {
      displayValue = String(entry.value);
    } else {
      return { valid: false, reason: `scalar value 类型无效：${typeof entry.value}` };
    }
  } else if (entry.kind === 'series') {
    if (!Array.isArray(entry.value) || entry.value.length === 0) {
      return { valid: false, reason: 'series value 必须为非空数组' };
    }
    displayValue = formatSeriesSummary(entry.value, meta);
    collectSeriesNumericTokens(entry.value, tokens, meta);
  } else {
    return { valid: false, reason: `不支持的 result.kind：${JSON.stringify(entry.kind)}` };
  }

  const detailParts = [];
  if (!isBlank(entry.contract_id)) detailParts.push(`口径：${entry.contract_id}`);
  if (unit) detailParts.push(`单位：${unit}`);
  if (nVal !== null) detailParts.push(`n=${formatCleanNumber(nVal)}`);
  if (ciDisplay) detailParts.push(ciDisplay);
  if (method) detailParts.push(`方法：${method}`);

  return {
    valid: true,
    kind: entry.kind,
    contract_id: entry.contract_id ?? null,
    raw_value: entry.value,
    display_value: displayValue,
    unit,
    ci_display: ciDisplay,
    method,
    n: nVal,
    meta_summary: detailParts.join(' · ') || '-',
    registered_tokens: [...tokens],
  };
}

function inspectUpstreamLineage(siDir, src, siContractVersion) {
  const violations = [];
  const integrityErrors = [];
  const hashMismatches = [];

  const normProv = normalizeProvenance(src.provenance, {
    isVerifiedAnalysis: true,
    contractVersion: siContractVersion ?? CURRENT_SOURCE_INDEX_VERSION,
  });
  if (normProv.value === 'unverified_summary' || !ALLOWED_FORMAL_PROVENANCE.has(normProv.value)) {
    violations.push(`source_id=${src.source_id} provenance=${JSON.stringify(src.provenance ?? null)}`);
  }

  const upProvRaw = src.audit_layer?.upstream_provenance;
  const upProvList = Array.isArray(upProvRaw)
    ? upProvRaw
    : (typeof upProvRaw === 'string' ? [upProvRaw] : []);
  for (const p of upProvList) {
    const norm = normalizeProvenance(p, {
      isVerifiedAnalysis: false,
      contractVersion: siContractVersion ?? CURRENT_SOURCE_INDEX_VERSION,
    });
    if (norm.value === 'unverified_summary' || !ALLOWED_FORMAL_PROVENANCE.has(norm.value)) {
      violations.push(`source_id=${src.source_id} upstream_provenance=${JSON.stringify(p)}`);
    }
  }

  const upRef = src.audit_layer?.upstream_source_index;
  if (upRef) {
    const walkQueue = [];
    const ledgerCache = new Map();
    const visitedBranches = new Set();
    const firstPath = typeof upRef === 'string' ? upRef : upRef.path;
    const firstSha = (upRef && typeof upRef === 'object') ? upRef.index_sha256 : null;
    const firstDerived = Array.isArray(src.audit_layer?.derived_from_sources)
      ? src.audit_layer.derived_from_sources
      : [];
    walkQueue.push({ baseDir: siDir, relPath: firstPath, expectedSha: firstSha, sourceIds: firstDerived, depth: 0 });

    while (walkQueue.length > 0) {
      const { baseDir, relPath, expectedSha, sourceIds, depth, sameLedgerRealPath } = walkQueue.shift();
      if (depth > 16) {
        integrityErrors.push(`source_id=${src.source_id} upstream_source_index 嵌套过深或存在循环`);
        break;
      }

      let realUp = sameLedgerRealPath ?? null;
      if (!realUp) {
        if (!isSafeRelativePath(relPath)) {
          integrityErrors.push(`source_id=${src.source_id} upstream_source_index 路径非法：${JSON.stringify(relPath)}`);
          continue;
        }
        const absUp = path.resolve(baseDir, relPath);
        if (!fs.existsSync(absUp) || !fs.statSync(absUp).isFile()) {
          integrityErrors.push(`source_id=${src.source_id} 上游 source-index.json 不存在：${relPath}`);
          continue;
        }
        try {
          realUp = fs.realpathSync(absUp);
        } catch (err) {
          integrityErrors.push(`source_id=${src.source_id} 无法解析上游 source-index.json：${err.message}`);
          continue;
        }
      }

      let cached = ledgerCache.get(realUp);
      if (!cached) {
        let upDoc;
        try {
          upDoc = JSON.parse(fs.readFileSync(realUp, 'utf8'));
        } catch (err) {
          integrityErrors.push(`source_id=${src.source_id} 上游 source-index.json 不是合法 JSON：${err.message}`);
          ledgerCache.set(realUp, { ok: false });
          continue;
        }
        const upById = new Map((upDoc?.sources ?? []).filter((s) => s?.source_id).map((s) => [s.source_id, s]));
        const upVersion = upDoc?.contract_version ?? CURRENT_SOURCE_INDEX_VERSION;
        cached = { ok: true, doc: upDoc, upById, upVersion, computedSha: null };
        ledgerCache.set(realUp, cached);
      }
      if (!cached.ok) continue;

      if (expectedSha) {
        if (cached.computedSha === null) {
          cached.computedSha = computeIndexSha256(cached.doc);
        }
        if (cached.doc.index_sha256 !== expectedSha || cached.computedSha !== expectedSha) {
          hashMismatches.push(`source_id=${src.source_id} 上游 source-index.json 哈希与锁定值不一致：${relPath}`);
          continue;
        }
      }

      const { upById, upVersion } = cached;
      if (!Array.isArray(sourceIds) || sourceIds.length === 0) {
        integrityErrors.push(`source_id=${src.source_id} 声明了上游血统但 derived_from_sources 为空`);
        continue;
      }
      for (const upId of sourceIds) {
        const branchKey = `${realUp}\0${upId}`;
        if (visitedBranches.has(branchKey)) continue;
        visitedBranches.add(branchKey);

        const upSrc = upById.get(upId);
        if (!upSrc) {
          integrityErrors.push(`source_id=${src.source_id} derived_from_sources 引用不存在的上游来源：${upId}`);
          continue;
        }
        if (isSkippedCoverage(upSrc.coverage?.status)) {
          violations.push(`source_id=${src.source_id} 上游来源 ${upId} 覆盖态为 ${upSrc.coverage.status}`);
          continue;
        }
        const upIsVa = upSrc.audit_layer?.mode === 'verified_analysis';
        const normUp = normalizeProvenance(upSrc.provenance, {
          isVerifiedAnalysis: upIsVa,
          contractVersion: upVersion,
        });
        if (normUp.value === 'unverified_summary' || !ALLOWED_FORMAL_PROVENANCE.has(normUp.value)) {
          violations.push(`source_id=${src.source_id} 上游来源 ${upId} provenance=${JSON.stringify(upSrc.provenance ?? null)}`);
        }
        const nestedUpProv = upSrc.audit_layer?.upstream_provenance;
        const nestedList = Array.isArray(nestedUpProv)
          ? nestedUpProv
          : (typeof nestedUpProv === 'string' ? [nestedUpProv] : []);
        for (const np of nestedList) {
          const normNp = normalizeProvenance(np, { contractVersion: upVersion });
          if (normNp.value === 'unverified_summary' || !ALLOWED_FORMAL_PROVENANCE.has(normNp.value)) {
            violations.push(`source_id=${src.source_id} 上游来源 ${upId} upstream_provenance=${JSON.stringify(np)}`);
          }
        }
        if (upIsVa) {
          const nextDerived = Array.isArray(upSrc.audit_layer?.derived_from_sources)
            ? upSrc.audit_layer.derived_from_sources
            : [];
          if (upSrc.audit_layer?.upstream_source_index) {
            const nextRef = upSrc.audit_layer.upstream_source_index;
            walkQueue.push({
              baseDir: path.dirname(realUp),
              relPath: typeof nextRef === 'string' ? nextRef : nextRef.path,
              expectedSha: (nextRef && typeof nextRef === 'object') ? nextRef.index_sha256 : null,
              sourceIds: nextDerived,
              depth: depth + 1,
            });
          } else if (nextDerived.length > 0) {
            walkQueue.push({
              sameLedgerRealPath: realUp,
              baseDir: path.dirname(realUp),
              relPath: path.basename(realUp),
              expectedSha: null,
              sourceIds: nextDerived,
              depth: depth + 1,
            });
          }
        }
      }
    }
  }

  return {
    normalizedProvenance: normProv.value,
    violations,
    integrityErrors,
    hashMismatches,
  };
}

function loadAndVerifyQuantiSource(siDir, src, siContractVersion) {
  const errors = [];
  const pushErr = (code, message) => errors.push({ code, message });

  if (isSkippedCoverage(src?.coverage?.status)) {
    pushErr(
      'upstream_metric_unknown_source',
      `upstream_metric_refs 引用的 source_id="${src.source_id}" 覆盖态为 ${src.coverage.status}，不可作为指标来源`,
    );
    return { ok: false, errors };
  }

  if (src?.audit_layer?.mode !== 'verified_analysis') {
    pushErr(
      'upstream_metric_not_quanti',
      `upstream_metric_refs 引用的 source_id="${src.source_id}" 不是已导入的 verified_analysis 定量分析条目（mode=${JSON.stringify(src?.audit_layer?.mode ?? null)}）`,
    );
    return { ok: false, errors };
  }

  const resultsArt = findAnalysisResultsArtifact(src.audit_layer.analysis_artifacts);
  if (!resultsArt || isBlank(resultsArt.path)) {
    pushErr(
      'upstream_metric_not_quanti',
      `verified_analysis 条目 "${src.source_id}" 未绑定定量分析结果产物（role="analysis_results" / analysis-results.json）`,
    );
    return { ok: false, errors };
  }

  if (!isSafeRelativePath(resultsArt.path)) {
    pushErr(
      'upstream_metric_integrity_error',
      `verified_analysis 条目 "${src.source_id}" 的 analysis_results 路径非法（仅允许安全相对路径）：${JSON.stringify(resultsArt.path)}`,
    );
    return { ok: false, errors };
  }

  const absResults = path.resolve(siDir, resultsArt.path);
  if (!fs.existsSync(absResults) || !fs.statSync(absResults).isFile()) {
    pushErr(
      'upstream_metric_integrity_error',
      `verified_analysis 条目 "${src.source_id}" 绑定的 analysis-results.json 不存在：${resultsArt.path}`,
    );
    return { ok: false, errors };
  }

  let realResults;
  try {
    realResults = fs.realpathSync(absResults);
  } catch (err) {
    pushErr(
      'upstream_metric_integrity_error',
      `无法解析 "${src.source_id}" 绑定的 analysis-results.json：${err.message}`,
    );
    return { ok: false, errors };
  }

  const actualResultsSha = sha256File(realResults);
  let hasAnyShaPin = false;

  if (!isBlank(resultsArt.sha256)) {
    hasAnyShaPin = true;
    if (resultsArt.sha256 !== actualResultsSha) {
      pushErr(
        'upstream_metric_hash_mismatch',
        `上游定量 "${src.source_id}" 的 analysis-results.json 磁盘 SHA-256 (${actualResultsSha}) 与来源台账锁定值 (${resultsArt.sha256}) 不一致`,
      );
      return { ok: false, errors };
    }
  }

  // Also cross-verify verified-analysis.json manifest when bound on audit_layer.path
  if (!isBlank(src.audit_layer.path)) {
    if (!isSafeRelativePath(src.audit_layer.path)) {
      pushErr(
        'upstream_metric_integrity_error',
        `verified_analysis 条目 "${src.source_id}" 的清单路径非法：${JSON.stringify(src.audit_layer.path)}`,
      );
      return { ok: false, errors };
    }
    const absManifest = path.resolve(siDir, src.audit_layer.path);
    if (!fs.existsSync(absManifest) || !fs.statSync(absManifest).isFile()) {
      pushErr(
        'upstream_metric_integrity_error',
        `verified_analysis 条目 "${src.source_id}" 绑定的清单文件不存在：${src.audit_layer.path}`,
      );
      return { ok: false, errors };
    }
    const realManifest = fs.realpathSync(absManifest);
    if (!isBlank(src.audit_layer.sha256) && sha256File(realManifest) !== src.audit_layer.sha256) {
      pushErr(
        'upstream_metric_hash_mismatch',
        `上游定量 "${src.source_id}" 的 verified-analysis.json 清单哈希与台账锁定值不一致`,
      );
      return { ok: false, errors };
    }
    let manifestDoc;
    try {
      manifestDoc = JSON.parse(fs.readFileSync(realManifest, 'utf8'));
    } catch (err) {
      pushErr(
        'upstream_metric_integrity_error',
        `上游定量 "${src.source_id}" 的 verified-analysis.json 不是合法 JSON：${err.message}`,
      );
      return { ok: false, errors };
    }
    const manifestArt = findAnalysisResultsArtifact(manifestDoc?.analysis_artifacts);
    if (manifestArt) {
      if (!isSafeRelativePath(manifestArt.path)) {
        pushErr(
          'upstream_metric_integrity_error',
          `上游清单 verified-analysis.json (${src.source_id}) 的 analysis_results 路径非法：${JSON.stringify(manifestArt.path)}`,
        );
        return { ok: false, errors };
      }
      const manifestDir = path.dirname(realManifest);
      const absManifestArt = path.resolve(manifestDir, manifestArt.path);
      if (!fs.existsSync(absManifestArt) || !fs.statSync(absManifestArt).isFile()) {
        pushErr(
          'upstream_metric_integrity_error',
          `上游清单 verified-analysis.json (${src.source_id}) 绑定的 analysis-results.json 不存在：${manifestArt.path}`,
        );
        return { ok: false, errors };
      }
      const realManifestDir = fs.realpathSync(manifestDir);
      const realManifestArt = fs.realpathSync(absManifestArt);
      if (!isSubpath(realManifestArt, realManifestDir)) {
        pushErr(
          'upstream_metric_integrity_error',
          `上游清单 verified-analysis.json (${src.source_id}) 的 analysis_results 路径越界逃逸上游目录：${manifestArt.path}`,
        );
        return { ok: false, errors };
      }
      if (realManifestArt !== realResults) {
        pushErr(
          'upstream_metric_integrity_error',
          `来源台账与 verified-analysis.json (${src.source_id}) 指向了不同的 analysis-results.json 文件`,
        );
        return { ok: false, errors };
      }
      if (!isBlank(manifestArt.sha256)) {
        hasAnyShaPin = true;
        if (manifestArt.sha256 !== actualResultsSha) {
          pushErr(
            'upstream_metric_hash_mismatch',
            `上游定量 "${src.source_id}" 的 analysis-results.json 磁盘 SHA-256 与 verified-analysis.json 清单锁定值不一致`,
          );
          return { ok: false, errors };
        }
      }
    }
  }

  if (!hasAnyShaPin) {
    pushErr(
      'upstream_metric_hash_mismatch',
      `上游定量 "${src.source_id}" 绑定的 analysis-results.json 缺少 SHA-256 哈希锁定，拒绝未签名指标引用`,
    );
    return { ok: false, errors };
  }

  // Provenance anti-laundering check (source-index/3.0.0)
  const lineage = inspectUpstreamLineage(siDir, src, siContractVersion);
  for (const m of lineage.hashMismatches) pushErr('upstream_metric_hash_mismatch', m);
  for (const m of lineage.integrityErrors) pushErr('upstream_metric_integrity_error', m);
  for (const v of lineage.violations) {
    pushErr(
      'upstream_metric_unverified_summary',
      `禁止引用 provenance="unverified_summary" 或含未核实/跳过上游血统的定量分析指标（防跨箱洗白）：${v}`,
    );
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  let resultsDoc;
  try {
    resultsDoc = JSON.parse(fs.readFileSync(realResults, 'utf8'));
  } catch (err) {
    pushErr(
      'upstream_metric_integrity_error',
      `上游定量 "${src.source_id}" 的 analysis-results.json 不是合法 JSON：${err.message}`,
    );
    return { ok: false, errors };
  }

  if (!resultsDoc || typeof resultsDoc !== 'object' || !resultsDoc.results || typeof resultsDoc.results !== 'object' || Array.isArray(resultsDoc.results)) {
    pushErr(
      'upstream_metric_integrity_error',
      `上游定量 "${src.source_id}" 的 analysis-results.json 缺少合法 results 集合`,
    );
    return { ok: false, errors };
  }

  const planMeta = loadVerifiedPlanMeta(realResults, resultsDoc);

  return {
    ok: true,
    errors: [],
    source_id: src.source_id,
    provenance: lineage.normalizedProvenance,
    audit_method: src.audit_layer.method ?? null,
    results_path: realResults,
    results_sha256: actualResultsSha,
    resultsDoc,
    planMeta,
  };
}

/**
 * 解析并校验 `report-spec.json` 中显式声明的所有 `upstream_metric_refs`。
 *
 * @param {string|null} runDirOrSourceIndexPath 运行目录或 `source-index.json` 路径
 * @param {object|null} spec `report-spec.json` 对象
 * @returns {{
 *   citedCount: number,
 *   resolved: Array<object>,
 *   registeredTokens: Set<string>,
 *   errors: Array<{code: string, message: string}>,
 * }}
 */
export function resolveUpstreamMetricRefs(runDirOrSourceIndexPath, spec) {
  const refs = Array.isArray(spec?.upstream_metric_refs) ? spec.upstream_metric_refs : [];
  if (refs.length === 0) {
    return {
      citedCount: 0,
      resolved: [],
      registeredTokens: new Set(),
      errors: [],
    };
  }

  const errors = [];
  const resolved = [];
  const registeredTokens = new Set();
  const addErr = (code, message) => errors.push({ code, message });

  const siPath = resolveSourceIndexPath(runDirOrSourceIndexPath);
  if (!siPath || !fs.existsSync(siPath) || !fs.statSync(siPath).isFile()) {
    addErr(
      'upstream_metric_source_index_missing',
      'report-spec.json 声明了 upstream_metric_refs，但缺少有效的 source-index.json',
    );
    return { citedCount: refs.length, resolved, registeredTokens, errors };
  }

  let siDoc;
  try {
    siDoc = JSON.parse(fs.readFileSync(siPath, 'utf8'));
  } catch (err) {
    addErr(
      'upstream_metric_source_index_missing',
      `source-index.json 解析失败，无法核验 upstream_metric_refs：${err.message}`,
    );
    return { citedCount: refs.length, resolved, registeredTokens, errors };
  }

  const siDir = path.dirname(siPath);
  const siContractVersion = siDoc?.contract_version ?? CURRENT_SOURCE_INDEX_VERSION;
  const sourceById = new Map();
  for (const s of siDoc?.sources ?? []) {
    if (s?.source_id) sourceById.set(s.source_id, s);
  }

  const sourceCache = new Map();
  const seenRefKeys = new Set();

  for (const [idx, ref] of refs.entries()) {
    const at = `upstream_metric_refs[${idx}]`;
    const sourceId = typeof ref?.source_id === 'string' ? ref.source_id.trim() : '';
    const resultId = typeof ref?.result_id === 'string' ? ref.result_id.trim() : '';
    const label = typeof ref?.label === 'string' && ref.label.trim() ? ref.label.trim() : resultId;

    if (!sourceId || !resultId) {
      addErr('upstream_metric_integrity_error', `${at} 缺少非空 source_id 或 result_id`);
      continue;
    }

    const refKey = `${sourceId}::${resultId}`;
    if (seenRefKeys.has(refKey)) {
      addErr('upstream_metric_duplicate_ref', `${at} 重复引用了同一上游指标：${sourceId} -> ${resultId}`);
      continue;
    }
    seenRefKeys.add(refKey);

    let verifiedSrc = sourceCache.get(sourceId);
    if (!verifiedSrc) {
      const src = sourceById.get(sourceId);
      if (!src) {
        verifiedSrc = {
          ok: false,
          errors: [{
            code: 'upstream_metric_unknown_source',
            message: `${at} 引用的 source_id="${sourceId}" 在 source-index.json 中不存在`,
          }],
        };
      } else {
        verifiedSrc = loadAndVerifyQuantiSource(siDir, src, siContractVersion);
      }
      sourceCache.set(sourceId, verifiedSrc);
    }

    if (!verifiedSrc.ok) {
      for (const e of verifiedSrc.errors) {
        if (!errors.some((x) => x.code === e.code && x.message === e.message)) {
          errors.push(e);
        }
      }
      continue;
    }

    const entry = lookupResultEntry(verifiedSrc.resultsDoc, resultId);
    if (!entry || typeof entry !== 'object') {
      addErr(
        'upstream_metric_not_found',
        `${at} 引用的 result_id="${resultId}" 在上游定量 "${sourceId}" 的 analysis-results.json 中不存在`,
      );
      continue;
    }

    const extracted = extractResultMetadataAndTokens(entry, {
      planMeta: verifiedSrc.planMeta,
      sourceAuditMethod: verifiedSrc.audit_method,
    });
    if (!extracted.valid) {
      addErr(
        'upstream_metric_invalid_value',
        `${at} (${sourceId} -> ${resultId}) 值无效：${extracted.reason}`,
      );
      continue;
    }

    for (const tok of extracted.registered_tokens) {
      registeredTokens.add(tok);
    }

    resolved.push({
      source_id: sourceId,
      result_id: resultId,
      label,
      provenance: verifiedSrc.provenance,
      results_sha256: verifiedSrc.results_sha256,
      kind: extracted.kind,
      contract_id: extracted.contract_id,
      raw_value: extracted.raw_value,
      display_value: extracted.display_value,
      unit: extracted.unit,
      ci_display: extracted.ci_display,
      method: extracted.method,
      n: extracted.n,
      meta_summary: extracted.meta_summary,
      registered_tokens: extracted.registered_tokens,
    });
  }

  return {
    citedCount: refs.length,
    resolved,
    registeredTokens,
    errors,
  };
}

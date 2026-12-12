/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/provenance.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [provenance]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/provenance.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/provenance.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * source-index/3.0.0 血统式来源等级（Provenance）共享原语。
 * 与 planners-fact-check/scripts/lib/source-index-core.mjs 保持严格一致：
 * - 写入仅允许三值新枚举：source | verified_derived | unverified_summary
 * - 读取兼容 source-index/2.1.0（primary|secondary|press -> source，summary -> unverified_summary）；
 *   在 source-index/3.0.0（及任意非 2.1.0 契约）下严格拒收旧枚举（value: null, deprecated: true）
 * - 最差兜底上限（weakest-link）：任一上游为 unverified_summary 即降为 unverified_summary，绝不混源洗白
 */

export const CURRENT_SOURCE_INDEX_VERSION = 'source-index/3.0.0';
export const VALID_PROVENANCES = new Set(['source', 'verified_derived', 'unverified_summary']);
export const VALID_RAW_PROVENANCES = new Set(['source', 'unverified_summary']);

export const LEGACY_PROVENANCE_MAP = Object.freeze({
  primary: 'source',
  secondary: 'source',
  press: 'source',
  summary: 'unverified_summary',
});

export const PROVENANCE_RANK = Object.freeze({
  source: 3,
  verified_derived: 2,
  unverified_summary: 1,
});

export function normalizeProvenance(prov, { isVerifiedAnalysis = false, contractVersion = null } = {}) {
  if (typeof prov !== 'string') return { value: null, deprecated: false };
  if (VALID_PROVENANCES.has(prov)) return { value: prov, deprecated: false };
  if (Object.prototype.hasOwnProperty.call(LEGACY_PROVENANCE_MAP, prov)) {
    if (contractVersion !== null && contractVersion !== undefined && contractVersion !== 'source-index/2.1.0') {
      return { value: null, deprecated: true };
    }
    const mapped = LEGACY_PROVENANCE_MAP[prov];
    if (isVerifiedAnalysis && mapped === 'source') {
      return { value: 'verified_derived', deprecated: true };
    }
    return { value: mapped, deprecated: true };
  }
  return { value: null, deprecated: false };
}

/**
 * 血统式最差兜底上限（weakest-link）：
 * - 任一上游为 unverified_summary（含旧枚举 summary）→ 一律返回 unverified_summary（绝不混源洗白）；
 * - 全部上游为合法 source / verified_derived → 派生分析最高签发 verified_derived（永不冒充原始 source）；
 * - 空列表或含非法值 → null。
 */
export function computeProvenanceCeiling(provenances, { contractVersion = null } = {}) {
  let hasValid = false;
  for (const raw of provenances || []) {
    const { value } = normalizeProvenance(raw, { contractVersion });
    if (!value) return null;
    hasValid = true;
    if (value === 'unverified_summary') return 'unverified_summary';
  }
  return hasValid ? 'verified_derived' : null;
}

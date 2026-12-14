/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/repaired-lineage.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [repaired-lineage]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/repaired-lineage.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/repaired-lineage.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * 修复溯源（Repaired Lineage）契约模块（零外部依赖，适配 source-index/4.0.0）。
 *
 * 在不新增第四级来源等级（Provenance）、不污染 planners-fact-check 薄内核的前提下：
 * - 将未改动脏原件锁定在 origin（provenance: "source" + 原件 SHA-256，绝不标为 excluded/unread）；
 * - 在 audit_layer.artifacts[] 挂链可复现修复工作文件、修复脚本与强制非空（non_empty: true）的 repair-log.md；
 * - 在开放 meta（meta.repaired_from 与 meta.anchors[]）记录修复摘要与锚点（严禁往 audit_layer.anchor_marks 塞入 JSON）；
 * - 由分析箱自持三角色完整性、防原地篡改与防另行标为 excluded/unread 校验。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cliFail } from './cli-args.mjs';

export const REPAIR_ARTIFACT_ROLES = Object.freeze({
  WORKING_FILE: 'repaired_working_file',
  SCRIPT: 'repair_script',
  LOG: 'repair_log',
});

export const REPAIR_ANCHOR_KINDS = Object.freeze({
  WORKING_FILE: 'repaired-working-file',
  SCRIPT: 'repair-script',
  LOG: 'repair-log',
});

export const REPAIRED_METHOD_MARKER = 'repaired_from:';
const SHA256_RE = /^[a-f0-9]{64}$/;
const REPAIR_ROLE_SET = new Set(Object.values(REPAIR_ARTIFACT_ROLES));
const REPAIR_ANCHOR_SET = new Set(Object.values(REPAIR_ANCHOR_KINDS));

function isBlank(v) {
  return v === null || v === undefined || String(v).trim() === '';
}

export function sha256FileSync(absPath) {
  const hash = crypto.createHash('sha256');
  const buf = Buffer.allocUnsafe(65536);
  const fd = fs.openSync(absPath, 'r');
  try {
    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      hash.update(n === buf.length ? buf : buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

export function safeRealpath(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

export function toPosixRelative(fromDir, toAbs) {
  const rel = path.relative(safeRealpath(fromDir), safeRealpath(toAbs)).split(path.sep).join('/');
  return rel || '.';
}

function resolveRegularFileOrFail(configDir, relPath, label, sourceId) {
  if (isBlank(relPath)) {
    cliFail(`数据集 ${sourceId} 的 repaired_from 缺少必填 ${label}`, 1);
  }
  const abs = path.resolve(configDir, String(relPath).trim());
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    cliFail(`数据集 ${sourceId} 的 repaired_from ${label} 文件不存在：${abs}`, 1);
  }
  return safeRealpath(abs);
}

/**
 * 在 ingest / normalize 写盘前完整校验数据集的 repaired_from 声明并计算原件/工作件/脚本/日志 SHA-256。
 */
export function resolveRepairedFromSpec(dataset, {
  sourceId,
  configDir,
  absWorkingPath,
  coverageStatus,
  rawProvenance,
}) {
  const rf = dataset?.repaired_from;
  if (rf === undefined || rf === null) return null;

  if (typeof rf !== 'object' || Array.isArray(rf)) {
    cliFail(`数据集 ${sourceId} 的 repaired_from 必须是包含 { path, script, log, summary } 的对象`, 1);
  }
  if (coverageStatus === 'excluded' || coverageStatus === 'unread') {
    cliFail(
      `数据集 ${sourceId} 声明了 repaired_from，严禁将未改动原件标为 coverage_status="${coverageStatus}"；请保持 full/partial/sampled 并将未改动原件锁定为 origin`,
      1,
    );
  }
  if (rawProvenance !== 'source') {
    cliFail(
      `数据集 ${sourceId} 声明了 repaired_from，未改动原件的 provenance 必须为 "source"（当前为 "${rawProvenance ?? ''}"；不新增第四级来源等级）`,
      1,
    );
  }
  if (isBlank(rf.summary)) {
    cliFail(`数据集 ${sourceId} 的 repaired_from 缺少非空转换摘要 summary`, 1);
  }

  const absRawPath = resolveRegularFileOrFail(configDir, rf.path, '未改动原件 path', sourceId);
  const absScriptPath = resolveRegularFileOrFail(configDir, rf.script, '修复脚本 script', sourceId);
  const absLogPath = resolveRegularFileOrFail(configDir, rf.log, '修复日志 log (repair-log.md)', sourceId);

  if (!fs.existsSync(absWorkingPath) || !fs.statSync(absWorkingPath).isFile()) {
    cliFail(`数据集 ${sourceId} 的修复工作文件不存在：${absWorkingPath}`, 1);
  }
  const realWorkingPath = safeRealpath(absWorkingPath);
  if (absRawPath === realWorkingPath) {
    cliFail(
      `数据集 ${sourceId} 的 repaired_from.path 与 dataset.path 指向同一文件（禁止原地改原件）；请保留未改动原件并输出独立修复工作文件`,
      1,
    );
  }
  const logText = fs.readFileSync(absLogPath, 'utf8');
  if (!logText.trim()) {
    cliFail(`数据集 ${sourceId} 的 repaired_from.log（修复日志）不能为空文件：${absLogPath}`, 1);
  }

  return {
    source_id: sourceId,
    rawPath: absRawPath,
    rawSha256: sha256FileSync(absRawPath),
    workingPath: realWorkingPath,
    workingSha256: sha256FileSync(realWorkingPath),
    scriptPath: absScriptPath,
    scriptSha256: sha256FileSync(absScriptPath),
    logPath: absLogPath,
    logSha256: sha256FileSync(absLogPath),
    summary: String(rf.summary).trim(),
  };
}

export function formatRepairedAuditMethod(baseAuditMethod, summary) {
  return `${baseAuditMethod} | ${REPAIRED_METHOD_MARKER} ${summary}`;
}

export function buildRepairedAuditArtifacts(repairedInfo, outputDir) {
  return [
    {
      role: REPAIR_ARTIFACT_ROLES.WORKING_FILE,
      path: toPosixRelative(outputDir, repairedInfo.workingPath),
      sha256: repairedInfo.workingSha256,
    },
    {
      role: REPAIR_ARTIFACT_ROLES.SCRIPT,
      path: toPosixRelative(outputDir, repairedInfo.scriptPath),
      sha256: repairedInfo.scriptSha256,
    },
    {
      role: REPAIR_ARTIFACT_ROLES.LOG,
      path: toPosixRelative(outputDir, repairedInfo.logPath),
      sha256: repairedInfo.logSha256,
      non_empty: true,
    },
  ];
}

export function buildRepairedAnchors(repairedInfo, baseDir) {
  return [
    {
      kind: REPAIR_ANCHOR_KINDS.WORKING_FILE,
      value: toPosixRelative(baseDir, repairedInfo.workingPath),
      note: repairedInfo.summary,
    },
    {
      kind: REPAIR_ANCHOR_KINDS.SCRIPT,
      value: toPosixRelative(baseDir, repairedInfo.scriptPath),
    },
    {
      kind: REPAIR_ANCHOR_KINDS.LOG,
      value: toPosixRelative(baseDir, repairedInfo.logPath),
    },
  ];
}

export function buildRepairedMeta(repairedInfo, baseDir) {
  return {
    summary: repairedInfo.summary,
    working_file: toPosixRelative(baseDir, repairedInfo.workingPath),
    script: toPosixRelative(baseDir, repairedInfo.scriptPath),
    log: toPosixRelative(baseDir, repairedInfo.logPath),
  };
}

export function hasRepairedLineageSignal(source) {
  if (!source || typeof source !== 'object') return false;
  if (source.audit_layer?.mode === 'verified_analysis') return false;
  if (
    Array.isArray(source.audit_layer?.artifacts)
    && source.audit_layer.artifacts.some(
      (a) => a && typeof a === 'object' && REPAIR_ROLE_SET.has(a.role),
    )
  ) {
    return true;
  }
  if (typeof source.audit_layer?.method === 'string' && /repaired_from\s*:/i.test(source.audit_layer.method)) {
    return true;
  }
  if (source.meta && typeof source.meta === 'object' && !Array.isArray(source.meta)) {
    if (source.meta.repaired_from && typeof source.meta.repaired_from === 'object') {
      return true;
    }
    if (
      Array.isArray(source.meta.anchors)
      && source.meta.anchors.some((a) => a && typeof a === 'object' && REPAIR_ANCHOR_SET.has(a.kind))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * 门禁校验：验证 source-index/4.0.0 中所有带修复溯源（repaired_from）来源的完整性：
 * - 未改动原件必须保持 provenance="source"、非 excluded/unread、磁盘存在且与 origin.sha256 / derived_from_sha256 一致；
 * - audit_layer.artifacts[] 必须包含修复工作文件、修复脚本、非空 repair-log.md 及精确 SHA-256 与转换摘要；
 * - 禁止原地修改原件，并禁止将同一未改动脏原件另行登记为 excluded/unread。
 */
export function validateRepairedLineageInSourceIndex(sourceIndexDoc, sourceIndexPath) {
  const errors = [];
  const repairedSources = [];
  if (!sourceIndexDoc || !Array.isArray(sourceIndexDoc.sources) || !sourceIndexPath) {
    return { errors, repairedSources };
  }

  const indexDir = path.dirname(safeRealpath(path.resolve(sourceIndexPath)));
  const sourceRoot = safeRealpath(path.resolve(indexDir, sourceIndexDoc.source_root || '.'));
  const rawPathToSourceId = new Map();

  const verifyArtifact = ({
    artifacts,
    role,
    label,
    missingCode,
    hashCode,
    where,
    requireNonEmpty = false,
    emptyCode = null,
  }) => {
    const art = artifacts.find((a) => a && typeof a === 'object' && a.role === role);
    if (!art || isBlank(art.path)) {
      errors.push({ code: missingCode, message: `${where} audit_layer.artifacts 缺少必填 ${label} (${role})` });
      return null;
    }
    const absArt = path.resolve(indexDir, art.path);
    if (!fs.existsSync(absArt) || !fs.statSync(absArt).isFile()) {
      errors.push({ code: missingCode, message: `${where} ${label} 文件不存在：${art.path}` });
      return null;
    }
    if (requireNonEmpty && emptyCode) {
      const content = fs.readFileSync(absArt, 'utf8');
      if (!content.trim()) {
        errors.push({ code: emptyCode, message: `${where} ${label} 不能为空文件：${art.path}` });
      }
    }
    if (!SHA256_RE.test(String(art.sha256 ?? ''))) {
      errors.push({ code: hashCode, message: `${where} ${label} 缺少合法 64 位 SHA-256：${art.path}` });
      return { art, absArt, diskSha: null };
    }
    const diskSha = sha256FileSync(absArt);
    if (diskSha !== art.sha256) {
      errors.push({
        code: hashCode,
        message: `${where} ${label} 哈希漂移：${art.path}（记录 ${art.sha256.slice(0, 12)}…，磁盘 ${diskSha.slice(0, 12)}…）`,
      });
    }
    return { art, absArt, diskSha };
  };

  for (const s of sourceIndexDoc.sources) {
    if (!hasRepairedLineageSignal(s)) continue;
    repairedSources.push(s.source_id);
    const where = `repaired_from(${s.source_id})`;
    const covStatus = s.coverage?.status;

    if (covStatus === 'excluded' || covStatus === 'unread') {
      errors.push({
        code: 'repaired_origin_skipped_coverage',
        message: `${where} 严禁将未改动脏原件标为 coverage.status="${covStatus}"；必须保持 full/partial/sampled 并将原件锁定为 provenance="source"`,
      });
    }
    if (s.provenance !== 'source') {
      errors.push({
        code: 'repaired_origin_invalid_provenance',
        message: `${where} 未改动原件 provenance 必须为 "source"（当前为 ${JSON.stringify(s.provenance)}；不新增第四级来源等级）`,
      });
    }

    let absRaw = null;
    if (isBlank(s.origin?.path)) {
      errors.push({ code: 'repaired_origin_missing', message: `${where} 缺少未改动原件 origin.path` });
    } else {
      absRaw = path.resolve(sourceRoot, s.origin.path);
      rawPathToSourceId.set(safeRealpath(absRaw), s.source_id);
      if (!fs.existsSync(absRaw) || !fs.statSync(absRaw).isFile()) {
        errors.push({ code: 'repaired_origin_missing', message: `${where} 未改动原始文件不存在：${s.origin.path}` });
      } else if (covStatus !== 'excluded' && covStatus !== 'unread') {
        const originSha = s.origin?.sha256;
        if (!SHA256_RE.test(String(originSha ?? ''))) {
          errors.push({ code: 'repaired_origin_hash_mismatch', message: `${where} 未改动原件缺少合法 origin.sha256` });
        } else {
          const diskRawSha = sha256FileSync(absRaw);
          if (diskRawSha !== originSha) {
            errors.push({
              code: 'repaired_origin_hash_mismatch',
              message: `${where} 未改动原始文件哈希漂移：${s.origin.path}（记录 ${originSha.slice(0, 12)}…，磁盘 ${diskRawSha.slice(0, 12)}…）`,
            });
          }
          if (s.audit_layer?.derived_from_sha256 !== originSha) {
            errors.push({
              code: 'repaired_origin_hash_mismatch',
              message: `${where} audit_layer.derived_from_sha256 未绑定至未改动原件 origin.sha256`,
            });
          }
        }
      }
    }

    const hasMethodSummary = typeof s.audit_layer?.method === 'string' && /repaired_from:\s*\S+/i.test(s.audit_layer.method);
    const hasMetaSummary = typeof s.meta?.repaired_from?.summary === 'string' && !isBlank(s.meta.repaired_from.summary);
    if (!hasMethodSummary && !hasMetaSummary) {
      errors.push({
        code: 'repaired_summary_missing',
        message: `${where} audit_layer.method 与 meta.repaired_from.summary 均缺少非空 repaired_from 转换摘要`,
      });
    }

    const artifacts = Array.isArray(s.audit_layer?.artifacts) ? s.audit_layer.artifacts : [];
    const workingRes = verifyArtifact({
      artifacts,
      role: REPAIR_ARTIFACT_ROLES.WORKING_FILE,
      label: '修复工作文件',
      missingCode: 'repaired_working_file_missing',
      hashCode: 'repaired_working_file_hash_mismatch',
      where,
    });
    if (workingRes) {
      if (absRaw && safeRealpath(workingRes.absArt) === safeRealpath(absRaw)) {
        errors.push({
          code: 'repaired_origin_in_place_mutation',
          message: `${where} 修复工作文件与未改动原件指向同一文件（禁止原地改原件）`,
        });
      }
      if (s.audit_layer?.snapshot_sha256 && workingRes.art.sha256 && s.audit_layer.snapshot_sha256 !== workingRes.art.sha256) {
        errors.push({
          code: 'repaired_working_file_hash_mismatch',
          message: `${where} audit_layer.snapshot_sha256 与 repaired_working_file 哈希不一致`,
        });
      }
    }

    verifyArtifact({
      artifacts,
      role: REPAIR_ARTIFACT_ROLES.SCRIPT,
      label: '修复脚本',
      missingCode: 'repaired_script_missing',
      hashCode: 'repaired_script_hash_mismatch',
      where,
    });

    verifyArtifact({
      artifacts,
      role: REPAIR_ARTIFACT_ROLES.LOG,
      label: '修复日志 (repair-log.md)',
      missingCode: 'repaired_log_missing',
      hashCode: 'repaired_log_hash_mismatch',
      where,
      requireNonEmpty: true,
      emptyCode: 'repaired_log_empty',
    });
  }

  // 防绕过：禁止把已通过 repaired_from 登记的脏原件另行添加一条 excluded / unread 来源条目
  if (rawPathToSourceId.size > 0) {
    for (const other of sourceIndexDoc.sources) {
      const status = other?.coverage?.status;
      if (status !== 'excluded' && status !== 'unread') continue;
      if (isBlank(other?.origin?.path)) continue;
      const absOther = safeRealpath(path.resolve(sourceRoot, other.origin.path));
      const matchedId = rawPathToSourceId.get(absOther);
      if (matchedId && matchedId !== other.source_id) {
        errors.push({
          code: 'repaired_origin_marked_excluded',
          message: `来源 ${other.source_id} 将修复溯源来源 ${matchedId} 的未改动脏原件 (${other.origin.path}) 错误标为 "${status}"；脏原件应仅保留在 ${matchedId}.origin (provenance="source")，严禁另行标为 excluded/unread`,
        });
      }
    }
  }

  return { errors, repairedSources };
}

export const validateRepairedLineage = validateRepairedLineageInSourceIndex;

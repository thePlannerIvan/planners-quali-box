/**
 * planners-quali-box 上游定量分析反向入箱深模块（quanti-ingest，零外部依赖）。
 *
 * 职责：
 * - 消费上游 planners-quanti-box 运行目录的 verified-analysis.json、source-index.json 与 analysis_dataset 快照；
 * - 强制校验磁盘路径安全（realpathSync 防路径穿越/软链逃逸）与 SHA-256 哈希防篡改；
 * - 原样保留上游 record_id 与全部数值/分群/衍生/既有定性列进入 normalized-corpus.jsonl（raw_meta）；
 * - 经 planners-fact-check ledger import-analysis 递归继承最差兜底血统等级与全部上游 blind_spots[]。
 */
import fs from 'node:fs';
import path from 'node:path';
import { cliFail, isBlank, strFlag } from './cli-args.mjs';
import { invokeFactCheck, resolveFactCheckCli } from './fact-check-client.mjs';
import { sha256, sha256File } from './json-hash.mjs';
import {
  CURRENT_SOURCE_INDEX_VERSION,
  PROVENANCE_RANK,
  computeProvenanceCeiling,
  normalizeProvenance,
} from './provenance.mjs';
import { safeRealpath, toPosixRelative } from './repaired-lineage.mjs';
import {
  cleanOptionalStr,
  getByPath,
  hasColumnPath,
  isSkippedCoverage,
  isSubpath,
  isValidSourceId,
  parseNumericValue,
  runFactCheckLedger,
} from './shared-utils.mjs';

const SHA256_RE = /^[a-f0-9]{64}$/;
const VALID_IDENTITY_STATUS = new Set(['verified', 'inferred', 'unknown']);
const VALID_QUANTI_IMPORT_PROVENANCE = new Set(['verified_derived', 'unverified_summary']);
const NUMERIC_LITERAL_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

function collectUpstreamProvenances(startIndexPath, startSourceIds) {
  const collected = [];
  const visitedBranches = new Set();

  const walk = (indexPath, sourceIds, depth) => {
    if (depth > 16) cliFail(`上游 source-index.json 血统递归超过深度上限：${indexPath}`, 1);
    const absIdx = path.resolve(indexPath);
    if (!fs.existsSync(absIdx) || !fs.statSync(absIdx).isFile()) {
      cliFail(`上游 source-index.json 不存在：${absIdx}`, 1);
    }
    const realIdx = fs.realpathSync(absIdx);
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(realIdx, 'utf8'));
    } catch (err) {
      cliFail(`上游 source-index.json 解析失败 (${absIdx})：${err.message}`, 1);
    }
    if (doc?.contract_version !== CURRENT_SOURCE_INDEX_VERSION) {
      cliFail(
        `unsupported_contract_version: 上游 source-index.json 契约版本为 ${JSON.stringify(doc?.contract_version ?? null)}，仅支持 ${CURRENT_SOURCE_INDEX_VERSION}`,
        1,
      );
    }
    const contractVersion = doc.contract_version;
    const byId = new Map((doc.sources ?? []).map((s) => [s.source_id, s]));
    const idxDir = path.dirname(realIdx);

    for (const sid of sourceIds ?? []) {
      const branchKey = `${realIdx}\0${sid}`;
      if (visitedBranches.has(branchKey)) continue;
      visitedBranches.add(branchKey);

      const src = byId.get(sid);
      if (!src) {
        cliFail(`上游 verified-analysis.json 的 derived_from_sources 引用了不存在的来源：${sid}`, 1);
      }
      if (isSkippedCoverage(src.coverage?.status)) {
        cliFail(`上游 derived_from_sources 包含 ${src.coverage.status} 来源（${sid}），严禁导入`, 1);
      }
      const isVa = src.audit_layer?.mode === 'verified_analysis';
      const normProv = normalizeProvenance(src.provenance, {
        isVerifiedAnalysis: isVa,
        contractVersion,
      });
      if (!normProv.value) {
        cliFail(
          `上游来源 ${sid} 在 ${contractVersion} 下声明了非法或已废弃的 provenance=${JSON.stringify(src.provenance ?? null)}`,
          1,
        );
      }
      collected.push(normProv.value);

      const upProvRaw = src.audit_layer?.upstream_provenance;
      const upProvList = Array.isArray(upProvRaw)
        ? upProvRaw
        : (typeof upProvRaw === 'string' ? [upProvRaw] : []);
      for (const p of upProvList) {
        const normUp = normalizeProvenance(p, { isVerifiedAnalysis: false, contractVersion });
        if (!normUp.value) {
          cliFail(
            `上游来源 ${sid} 在 ${contractVersion} 下包含非法或已废弃的 upstream_provenance=${JSON.stringify(p)}`,
            1,
          );
        }
        collected.push(normUp.value);
      }

      if (isVa) {
        const upRef = src.audit_layer.upstream_source_index;
        const nextIds = Array.isArray(src.audit_layer.derived_from_sources) ? src.audit_layer.derived_from_sources : [];
        if (upRef !== undefined && upRef !== null) {
          const upPath = typeof upRef === 'string' ? upRef : upRef?.path;
          if (isBlank(upPath)) {
            cliFail(`上游来源 ${sid} 的 upstream_source_index 缺少有效路径`, 1);
          }
          const nextAbs = path.resolve(idxDir, upPath);
          if (!fs.existsSync(nextAbs) || !fs.statSync(nextAbs).isFile()) {
            cliFail(`上游来源 ${sid} 引用的嵌套 upstream_source_index 文件不存在：${upPath}`, 1);
          }
          if (nextIds.length === 0) {
            cliFail(`上游来源 ${sid} 声明了 upstream_source_index 但 derived_from_sources 为空`, 1);
          }
          walk(nextAbs, nextIds, depth + 1);
        } else if (nextIds.length > 0) {
          walk(realIdx, nextIds, depth + 1);
        }
      }
    }
  };

  walk(startIndexPath, startSourceIds, 0);
  return collected;
}

export function parseWhereClause(raw) {
  const s = String(raw ?? '');
  const eqIdx = s.indexOf('=');
  if (eqIdx <= 0) {
    cliFail(`非法 --where 表达式 ${JSON.stringify(s)}；格式必须为 <列名>=<值1[,值2,...]>`, 2);
  }
  const column = s.slice(0, eqIdx).trim();
  const rhs = s.slice(eqIdx + 1);
  if (!column) {
    cliFail(`非法 --where 表达式 ${JSON.stringify(s)}：缺少非空列名`, 2);
  }
  const seen = new Set();
  const values = [];
  for (const part of rhs.split(',')) {
    const v = part.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    values.push(v);
  }
  if (values.length === 0) {
    cliFail(`非法 --where 表达式 ${JSON.stringify(s)}：至少需要一个非空匹配值`, 2);
  }
  return { column, values };
}

export function formatWhereExpression(predicates) {
  if (!Array.isArray(predicates) || predicates.length === 0) return null;
  return predicates.map((p) => `${p.column} in [${p.values.join(', ')}]`).join(' AND ');
}

function cellScalarMatches(cell, target) {
  if (cell === null || cell === undefined) {
    return target.toLowerCase() === 'null';
  }
  if (typeof cell === 'boolean') {
    return String(cell) === target.toLowerCase();
  }
  if (typeof cell === 'number') {
    if (!Number.isFinite(cell)) return false;
    if (String(cell) === target) return true;
    return NUMERIC_LITERAL_RE.test(target) && Number(target) === cell;
  }
  if (typeof cell === 'string') {
    return cell.trim() === target;
  }
  return false;
}

function rowMatchesPredicate(row, predicate) {
  const cell = getByPath(row, predicate.column);
  if (Array.isArray(cell)) {
    return predicate.values.some((target) => cell.some((item) => cellScalarMatches(item, target)));
  }
  return predicate.values.some((target) => cellScalarMatches(cell, target));
}

function parseJsonlRows(absPath) {
  const raw = fs.readFileSync(absPath, 'utf8');
  const lines = raw.split(/\r\n|\n|\r/);
  const rows = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = (i === 0 ? lines[i].replace(/^\uFEFF/, '') : lines[i]).trim();
    if (!line) continue;
    let obj;
    try {
      obj = JSON.parse(line);
    } catch (err) {
      cliFail(`上游 analysis_dataset 第 ${i + 1} 行 JSONL 解析失败：${err.message}`, 1);
    }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      cliFail(`上游 analysis_dataset 第 ${i + 1} 行不是 JSON 对象`, 1);
    }
    rows.push(obj);
  }
  return rows;
}

function resolveContainedArtifact(quantiDir, canonQuantiDir, relPath, label) {
  const absPath = path.resolve(quantiDir, relPath);
  if (!isSubpath(absPath, path.resolve(quantiDir))) {
    cliFail(`上游 ${label} 路径越界（禁止路径穿越）：${relPath}`, 1);
  }
  if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
    cliFail(`找不到上游 ${label} 文件：${absPath}`, 1);
  }
  const canonPath = fs.realpathSync(absPath);
  if (!isSubpath(canonPath, canonQuantiDir)) {
    cliFail(`上游 ${label} 真实路径越界（禁止软链逃逸上游定量运行目录）：${relPath}`, 1);
  }
  return { absPath, canonPath };
}

function resolveQuantiHandoffBundle(quantiRunArg) {
  let absManifest = path.resolve(quantiRunArg);
  if (fs.existsSync(absManifest) && fs.statSync(absManifest).isDirectory()) {
    absManifest = path.join(absManifest, 'verified-analysis.json');
  }
  if (!fs.existsSync(absManifest) || !fs.statSync(absManifest).isFile()) {
    cliFail(`找不到上游定量 verified-analysis.json 清单：${absManifest}（请先在上游定量运行目录执行 quanti.mjs check --stage final）`, 1);
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(absManifest, 'utf8'));
  } catch (err) {
    cliFail(`上游 verified-analysis.json 不是合法 JSON：${err.message}`, 1);
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    cliFail(`上游 verified-analysis.json 必须是 JSON 对象：${absManifest}`, 1);
  }

  const quantiDir = path.dirname(absManifest);
  const canonQuantiDir = fs.realpathSync(quantiDir);
  const sourceId = manifest.source_id;
  if (!isValidSourceId(sourceId)) {
    cliFail(`上游 verified-analysis.json 的 source_id 非法：${JSON.stringify(sourceId)}`, 1);
  }
  if (isBlank(manifest.source_index)) {
    cliFail(`上游 verified-analysis.json 缺少 source_index：${absManifest}`, 1);
  }
  if (!Array.isArray(manifest.derived_from_sources) || manifest.derived_from_sources.length === 0) {
    cliFail(`上游 verified-analysis.json 缺少非空 derived_from_sources：${absManifest}`, 1);
  }
  const manifestArtifacts = Array.isArray(manifest.artifacts) ? manifest.artifacts : null;
  if (!manifestArtifacts || manifestArtifacts.length === 0) {
    cliFail(`上游 verified-analysis.json 缺少非空 artifacts：${absManifest}`, 1);
  }
  const { absPath: absUpSourceIndex } = resolveContainedArtifact(quantiDir, canonQuantiDir, manifest.source_index, 'source_index');
  if (isBlank(manifest.report_path)) {
    cliFail(`上游 verified-analysis.json 缺少 report_path：${absManifest}`, 1);
  }
  resolveContainedArtifact(quantiDir, canonQuantiDir, manifest.report_path, 'report_path');

  // Verify every declared artifact is contained within quantiDir and matches its pinned SHA-256
  let datasetArtifact = null;
  let datasetResolved = null;
  for (let i = 0; i < manifestArtifacts.length; i += 1) {
    const art = manifestArtifacts[i];
    if (!art || typeof art !== 'object' || isBlank(art.path)) {
      cliFail(`上游 verified-analysis.json 的 artifacts[${i}] 缺少有效 path`, 1);
    }
    const label = art.role || `artifacts[${i}]`;
    const resolved = resolveContainedArtifact(quantiDir, canonQuantiDir, art.path, label);
    const diskSha = sha256File(resolved.canonPath);
    if (art.sha256 !== undefined && art.sha256 !== null) {
      if (!SHA256_RE.test(String(art.sha256))) {
        cliFail(`上游 ${label} 的 sha256 格式非法：${art.sha256}`, 1);
      }
      if (diskSha !== art.sha256) {
        cliFail(
          `上游 ${label} (${art.path}) 磁盘 SHA-256 (${diskSha}) 与 verified-analysis.json (${art.sha256}) 不一致（分析产物已被篡改或漂移）`,
          1,
        );
      }
    }
    if (art.role === 'analysis_dataset') {
      if (!art.sha256 || !SHA256_RE.test(String(art.sha256))) {
        cliFail(`上游 analysis_dataset (${art.path}) 缺少有效的 64 位 sha256 哈希绑定`, 1);
      }
      datasetArtifact = art;
      datasetResolved = { ...resolved, sha256: diskSha };
    }
  }

  if (!datasetArtifact || !datasetResolved) {
    cliFail(
      `上游 verified-analysis.json 缺少 role="analysis_dataset" 的分析底表产物（多表定量运行需在 compute 时指定 --base-table 并写出 QUANTI_DERIVED_OUT）：${absManifest}`,
      1,
    );
  }

  return {
    quantiDir,
    canonQuantiDir,
    manifestPath: absManifest,
    manifest,
    sourceId,
    upstreamSourceIndexPath: absUpSourceIndex,
    datasetArtifact,
    datasetPath: datasetResolved.absPath,
    canonDatasetPath: datasetResolved.canonPath,
    datasetSha256: datasetResolved.sha256,
    derivedColumns: Array.isArray(datasetArtifact.derived_columns)
      ? datasetArtifact.derived_columns.filter((c) => typeof c === 'string' && c.trim())
      : [],
    exploratoryColumns: Array.isArray(datasetArtifact.exploratory_columns)
      ? datasetArtifact.exploratory_columns.filter((c) => typeof c === 'string' && c.trim())
      : [],
  };
}

export async function runIngestFromQuantiAnalysis(parsed, { quantiRunArg, outputDirArg }) {
  const forbiddenScopeFlags = ['--read-scope', '--gap-scope']
    .filter((f) => parsed.flags[f] !== undefined);
  if (forbiddenScopeFlags.length > 0) {
    cliFail(
      `--from-quanti-analysis 模式下禁止使用 ${forbiddenScopeFlags.join(', ')} 手动覆盖确定性计算的 matched/total 切片范围（read_scope 与 gap_scope 由切片结果自动生成以防篡改）`,
      2,
    );
  }

  const cliProvenance = strFlag(parsed.flags, '--provenance');
  const cliTextField = strFlag(parsed.flags, '--text-field');
  const cliGroupField = strFlag(parsed.flags, '--group-field');
  const cliActorField = strFlag(parsed.flags, '--actor-field');
  const cliRole = strFlag(parsed.flags, '--role');
  const cliIdentityStatus = strFlag(parsed.flags, '--identity-status');
  const cliReason = cleanOptionalStr(strFlag(parsed.flags, '--reason'));
  const cliImpact = cleanOptionalStr(strFlag(parsed.flags, '--impact'));
  const strictFiles = Boolean(parsed.flags['--strict-files']);
  const rawWhereClauses = Array.isArray(parsed.flags['--where']) ? parsed.flags['--where'] : [];

  if (cliProvenance !== undefined) {
    if (cliProvenance === 'source') {
      cliFail('verified_analysis_provenance_laundered: --from-quanti-analysis 导入的分析产物严禁声明 provenance="source"（仅允许 verified_derived 或 unverified_summary）', 1);
    }
    if (!VALID_QUANTI_IMPORT_PROVENANCE.has(cliProvenance)) {
      cliFail(`非法 --provenance "${cliProvenance}"；--from-quanti-analysis 仅允许 verified_derived | unverified_summary`, 2);
    }
  }
  if (cliIdentityStatus !== undefined && !VALID_IDENTITY_STATUS.has(cliIdentityStatus)) {
    cliFail(`非法 --identity-status "${cliIdentityStatus}"；必须是 verified | inferred | unknown`, 2);
  }
  if (cliRole !== undefined && isBlank(cliRole)) {
    cliFail('选项 --role 不得为空字符串', 2);
  }

  const wherePredicates = rawWhereClauses.map(parseWhereClause);
  const whereExpr = formatWhereExpression(wherePredicates);

  const bundle = resolveQuantiHandoffBundle(quantiRunArg);
  const outputDir = path.resolve(outputDirArg);
  if (safeRealpath(outputDir) === bundle.canonQuantiDir) {
    cliFail(`输出目录不得与上游定量运行目录相同（禁止覆写上游 source-index.json）：${outputDir}`, 1);
  }

  // Upfront validation of upstream source-index.json & weakest-link provenance ceiling BEFORE creating outputDir
  const factCheckCli = resolveFactCheckCli();
  const upValRes = await invokeFactCheck(
    ['ledger', 'validate', bundle.upstreamSourceIndexPath, ...(strictFiles ? ['--strict-files'] : [])],
    { cliPath: factCheckCli },
  );
  if (upValRes.status !== 0 || upValRes.json?.valid === false) {
    const detail = Array.isArray(upValRes.json?.errors)
      ? upValRes.json.errors.map((e) => `[${e.code}] ${e.message}`).join('；')
      : (upValRes.stderr || upValRes.stdout || '').trim();
    cliFail(`上游定量 source-index.json 未通过校验（拒绝导入）：${detail}`, 1);
  }

  const upstreamProvs = collectUpstreamProvenances(
    bundle.upstreamSourceIndexPath,
    bundle.manifest.derived_from_sources,
  );
  const provenanceCeiling = computeProvenanceCeiling(upstreamProvs, {
    contractVersion: CURRENT_SOURCE_INDEX_VERSION,
  });
  if (!provenanceCeiling) {
    cliFail('上游定量 source-index.json 不含任何可读且具合法 provenance 的上游来源，无法导入', 1);
  }
  if (bundle.manifest.provenance !== undefined && bundle.manifest.provenance !== null) {
    const declaredManifestProv = normalizeProvenance(bundle.manifest.provenance, {
      isVerifiedAnalysis: true,
      contractVersion: CURRENT_SOURCE_INDEX_VERSION,
    }).value;
    if (!declaredManifestProv || declaredManifestProv === 'source') {
      cliFail(
        `verified_analysis_provenance_laundered: 上游 verified-analysis.json 声明了非法 provenance=${JSON.stringify(bundle.manifest.provenance)}`,
        1,
      );
    }
    if (PROVENANCE_RANK[declaredManifestProv] > PROVENANCE_RANK[provenanceCeiling]) {
      cliFail(
        `verified_analysis_provenance_laundered: 上游 verified-analysis.json 声明 provenance="${declaredManifestProv}" 超过上游血统上限 "${provenanceCeiling}"（严禁将 unverified_summary 洗白为 verified_derived）`,
        1,
      );
    }
  }
  if (cliProvenance !== undefined && PROVENANCE_RANK[cliProvenance] > PROVENANCE_RANK[provenanceCeiling]) {
    cliFail(
      `verified_analysis_provenance_laundered: --provenance="${cliProvenance}" 超过上游血统上限 "${provenanceCeiling}"（严禁将 unverified_summary 洗白为 verified_derived）`,
      1,
    );
  }

  const upstreamRows = parseJsonlRows(bundle.canonDatasetPath);
  if (upstreamRows.length === 0) {
    cliFail(`上游 analysis_dataset 为空（0 行）：${bundle.datasetPath}`, 1);
  }
  if (
    typeof bundle.datasetArtifact.row_count === 'number'
    && upstreamRows.length !== bundle.datasetArtifact.row_count
  ) {
    cliFail(
      `上游 analysis_dataset 行数 (${upstreamRows.length}) 与 verified-analysis.json 声明的 row_count (${bundle.datasetArtifact.row_count}) 不一致`,
      1,
    );
  }

  const seenRecordIds = new Set();
  const availableColumns = new Set();
  for (let i = 0; i < upstreamRows.length; i += 1) {
    const row = upstreamRows[i];
    const rid = cleanOptionalStr(row.record_id);
    if (!rid) {
      cliFail(`上游 analysis_dataset 第 ${i + 1} 行缺少非空 record_id`, 1);
    }
    if (seenRecordIds.has(rid)) {
      cliFail(`上游 analysis_dataset 存在重复 record_id：${rid}`, 1);
    }
    seenRecordIds.add(rid);
    for (const k of Object.keys(row)) availableColumns.add(k);
  }

  const availList = [...availableColumns].sort().join(', ');
  const columnExists = (col) => upstreamRows.some((r) => hasColumnPath(r, col));

  const effectiveTextField = cliTextField ? cliTextField.trim() : 'text';
  if (!columnExists(effectiveTextField)) {
    if (cliTextField) {
      cliFail(`指定的 --text-field "${effectiveTextField}" 在上游分析底表中不存在（可用列：${availList}）`, 1);
    }
    cliFail(`上游分析底表缺少默认文本列 "text"，请使用 --text-field <列名> 指定定性文本列（可用列：${availList}）`, 1);
  }
  if (cliGroupField !== undefined && !columnExists(cliGroupField.trim())) {
    cliFail(`指定的 --group-field "${cliGroupField.trim()}" 在上游分析底表中不存在（可用列：${availList}）`, 1);
  }
  if (cliActorField !== undefined && !columnExists(cliActorField.trim())) {
    cliFail(`指定的 --actor-field "${cliActorField.trim()}" 在上游分析底表中不存在（可用列：${availList}）`, 1);
  }
  for (const pred of wherePredicates) {
    if (!columnExists(pred.column)) {
      cliFail(`--where 引用的过滤列 "${pred.column}" 在上游分析底表中不存在（可用列：${availList}）`, 1);
    }
  }

  const matchedRows = wherePredicates.length > 0
    ? upstreamRows.filter((row) => wherePredicates.every((pred) => rowMatchesPredicate(row, pred)))
    : upstreamRows;
  const totalCount = upstreamRows.length;
  const matchedCount = matchedRows.length;
  const excludedCount = totalCount - matchedCount;
  if (matchedCount === 0) {
    cliFail(`--where 切片过滤（${whereExpr}）未命中任何记录（0/${totalCount} 条），拒绝生成空语料`, 1);
  }

  const normalized = [];
  let emptyText = 0;
  for (let idx = 0; idx < matchedRows.length; idx += 1) {
    const row = matchedRows[idx];
    const recordId = String(row.record_id).trim();

    const rawTextVal = getByPath(row, effectiveTextField);
    const text = (rawTextVal !== undefined && rawTextVal !== null && typeof rawTextVal !== 'object')
      ? String(rawTextVal).trim()
      : '';
    if (!text) emptyText += 1;

    const locator = cleanOptionalStr(row.locator)
      ?? (row.source_row !== undefined && row.source_row !== null && String(row.source_row).trim() !== ''
        ? `row:${String(row.source_row).trim()}`
        : `line:${idx + 1}`);

    const actorIdentity = cliActorField !== undefined
      ? (cleanOptionalStr(getByPath(row, cliActorField.trim())) ?? 'unknown')
      : (cleanOptionalStr(row.actor_identity) ?? 'unknown');

    const upstreamIdentity = cleanOptionalStr(row.identity_status);
    const identityStatus = cliIdentityStatus
      ?? (upstreamIdentity && VALID_IDENTITY_STATUS.has(upstreamIdentity) ? upstreamIdentity : 'unknown');

    const evidenceRole = cliRole !== undefined
      ? cliRole.trim()
      : (cleanOptionalStr(row.evidence_role) ?? 'unassigned');

    const group = cliGroupField !== undefined
      ? cleanOptionalStr(getByPath(row, cliGroupField.trim()))
      : cleanOptionalStr(row.group);

    const parentId = cleanOptionalStr(row.parent_id);
    const threadId = cleanOptionalStr(row.thread_id);
    const timestamp = cleanOptionalStr(row.timestamp);
    const engagement = parseNumericValue(row.engagement);
    const context = cleanOptionalStr(row.context) ?? '';

    normalized.push({
      record_id: recordId,
      source_id: bundle.sourceId,
      dataset_id: bundle.sourceId,
      locator,
      actor_identity: actorIdentity,
      identity_status: identityStatus,
      evidence_role: evidenceRole,
      parent_id: parentId,
      thread_id: threadId,
      timestamp,
      engagement,
      group,
      text,
      context,
      raw_meta: structuredClone(row),
    });
  }

  if (emptyText === normalized.length) {
    cliFail(`上游分析底表的文本列 "${effectiveTextField}" 在命中记录中全部为空（0/${normalized.length} 条非空文本），拒绝生成空语料`, 1);
  }

  // Write normalized-corpus.jsonl & source-index.json via planners-fact-check (source-index/4.0.0)
  fs.mkdirSync(outputDir, { recursive: true });
  const corpusFile = path.join(outputDir, 'normalized-corpus.jsonl');
  const corpusContent = `${normalized.map((item) => JSON.stringify(item)).join('\n')}\n`;
  fs.writeFileSync(corpusFile, corpusContent, 'utf8');
  const corpusSha256 = sha256(Buffer.from(corpusContent, 'utf8'));

  const indexPath = path.join(outputDir, 'source-index.json');
  const relSourceRoot = toPosixRelative(outputDir, bundle.quantiDir);

  await runFactCheckLedger(factCheckCli, ['init', indexPath, '--source-root', relSourceRoot]);

  const importArgs = [
    'import-analysis', indexPath,
    '--manifest', bundle.manifestPath,
    '--id', bundle.sourceId,
    ...(cliProvenance ? ['--provenance', cliProvenance] : []),
    ...(strictFiles ? ['--strict-files'] : []),
  ];
  const importStdout = await runFactCheckLedger(factCheckCli, importArgs);
  const importRes = JSON.parse(importStdout);

  const idxDoc = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  const importedEntry = (idxDoc.sources ?? []).find((s) => s.source_id === bundle.sourceId);
  if (!importedEntry) {
    cliFail(`内部错误：import-analysis 未在 source-index.json 中写入 ${bundle.sourceId}`, 1);
  }

  const isSliced = excludedCount > 0;
  const sliceReadScope = isSliced
    ? `${whereExpr} (${matchedCount}/${totalCount} records)`
    : null;
  const sliceGapScope = isSliced
    ? `${excludedCount}/${totalCount} records excluded by quantitative slice filter (${whereExpr})`
    : null;
  const sliceReason = isSliced
    ? (cliReason ?? `按上游定量分析底表条件切片解码（${whereExpr}）`)
    : null;
  const sliceImpact = isSliced
    ? (cliImpact ?? `本轮定性分析仅覆盖满足 ${whereExpr} 的 ${matchedCount}/${totalCount} 条子集记录，结论不得外推至被排除的 ${excludedCount}/${totalCount} 条上游定量记录`)
    : null;

  const updatedCoverage = {
    status: isSliced ? 'partial' : (importedEntry.coverage?.status ?? 'full'),
    read_scope: isSliced ? sliceReadScope : (importedEntry.coverage?.read_scope ?? null),
    reason: isSliced ? sliceReason : (importedEntry.coverage?.reason ?? null),
    impact_if_incomplete: isSliced ? sliceImpact : (importedEntry.coverage?.impact_if_incomplete ?? null),
  };

  const updatedMeta = {
    ...(importedEntry.meta && typeof importedEntry.meta === 'object' ? importedEntry.meta : {}),
    counts: {
      logical_records: matchedCount,
      upstream_total_records: totalCount,
      excluded_records: excludedCount,
      empty_text: emptyText,
    },
    ...(cliRole !== undefined && cliRole.trim().toLowerCase() !== 'unassigned'
      ? { evidence_role: cliRole.trim() }
      : {}),
    anchors: [
      { kind: 'corpus-lines', value: `1-${normalized.length}`, note: '本上游定量分析底表在 normalized-corpus.jsonl 中的逻辑记录行区间' },
      { kind: 'analysis-dataset', value: toPosixRelative(outputDir, bundle.canonDatasetPath), note: `上游定量分析底表（${matchedCount}/${totalCount} 条）` },
    ],
  };

  const exploratorySet = new Set(bundle.exploratoryColumns);
  const exploratoryHitMap = new Map();
  const recordExploratoryHit = (col, via) => {
    if (!exploratorySet.has(col)) return;
    let set = exploratoryHitMap.get(col);
    if (!set) {
      set = new Set();
      exploratoryHitMap.set(col, set);
    }
    set.add(via);
  };
  for (const pred of wherePredicates) {
    recordExploratoryHit(pred.column, 'where');
  }
  if (cliGroupField !== undefined) {
    recordExploratoryHit(cliGroupField.trim(), 'group-field');
  }
  if (exploratorySet.has(effectiveTextField)) {
    recordExploratoryHit(effectiveTextField, 'text-field');
  }
  if (cliActorField !== undefined) {
    recordExploratoryHit(cliActorField.trim(), 'actor-field');
  }
  // Propagate any remaining upstream exploratory column carried into normalized-corpus.jsonl (raw_meta)
  for (const col of bundle.exploratoryColumns) {
    if (!exploratoryHitMap.has(col) && matchedRows.some((r) => hasColumnPath(r, col))) {
      recordExploratoryHit(col, 'inherited_column');
    }
  }

  const exploratorySegmentHits = [...exploratoryHitMap.entries()].map(([column, roles]) => ({
    column,
    used_by: [...roles],
  }));
  const exploratoryActiveColumns = exploratorySegmentHits
    .filter((h) => h.used_by.some((u) => u !== 'inherited_column'))
    .map((h) => h.column);
  const exploratoryInheritedColumns = exploratorySegmentHits
    .filter((h) => h.used_by.every((u) => u === 'inherited_column'))
    .map((h) => h.column);

  const addedBlindSpots = [];
  const blindSpotsToRegister = [];
  if (isSliced) {
    blindSpotsToRegister.push({
      source_id: bundle.sourceId,
      gap_scope: sliceGapScope,
      reason: sliceReason,
      impact: sliceImpact,
    });
    addedBlindSpots.push('slice');
  }
  if (exploratorySegmentHits.length > 0) {
    const hitCols = exploratorySegmentHits.map((h) => h.column);
    const hitDesc = exploratorySegmentHits.map((h) => `${h.column} via ${h.used_by.join('+')}`).join('; ');
    const usageNoteParts = [];
    if (exploratoryActiveColumns.length > 0) {
      usageNoteParts.push(`主动用于过滤/分组/映射字段 [${exploratoryActiveColumns.join(', ')}]`);
    }
    if (exploratoryInheritedColumns.length > 0) {
      usageNoteParts.push(`随分析底表 raw_meta 透传衍生列 [${exploratoryInheritedColumns.join(', ')}]`);
    }
    const impactText = exploratoryActiveColumns.length > 0 && exploratoryInheritedColumns.length > 0
      ? `主动引用探索性定量列 [${exploratoryActiveColumns.join(', ')}] 的切片/分组/映射结论及透传探索性衍生列 [${exploratoryInheritedColumns.join(', ')}] 均仅具探索性参考价值，未经重新校准不得当作确证分群结论`
      : exploratoryActiveColumns.length > 0
        ? `基于探索性定量分群/映射列 [${exploratoryActiveColumns.join(', ')}] 执行的切片、分组或字段映射定性结论仅具探索性参考价值，未经重新校准不得外推为确证分群结论`
        : `本轮语料 raw_meta 继承了上游未通过行级复核的探索性衍生列 [${exploratoryInheritedColumns.join(', ')}]；后续若基于这些列开展检索、分组或跨箱解释，须显式限定为探索性结论且不得当作确证真值`;
    blindSpotsToRegister.push({
      source_id: bundle.sourceId,
      gap_scope: `exploratory_upstream_segment: ${hitCols.join(', ')} (${hitDesc})`,
      reason: `上游定量分析底表的衍生列 [${hitCols.join(', ')}] 已被标记为 exploratory_columns（未通过行级抽样复核门槛或已降级为探索性标签；${usageNoteParts.join('；')}）`,
      impact: impactText,
    });
    addedBlindSpots.push('exploratory_upstream_segment');
  }

  const canonicalEntry = {
    source_id: importedEntry.source_id,
    origin: { path: importedEntry.origin.path },
    provenance: importedEntry.provenance,
    coverage: updatedCoverage,
    audit_layer: importedEntry.audit_layer,
    meta: updatedMeta,
    ...(blindSpotsToRegister.length > 0 ? { blind_spots: blindSpotsToRegister } : {}),
  };
  await runFactCheckLedger(
    factCheckCli,
    ['register', indexPath, '--json-stdin', '--stamp', ...(strictFiles ? ['--strict-files'] : [])],
    { input: JSON.stringify(canonicalEntry) },
  );

  const finalIndex = JSON.parse(fs.readFileSync(indexPath, 'utf8'));

  return {
    code: 0,
    stdout: JSON.stringify({
      ok: true,
      command: 'ingest',
      output_dir: outputDir,
      corpus_path: corpusFile,
      corpus_sha256: corpusSha256,
      source_index_path: indexPath,
      index_sha256: finalIndex.index_sha256,
      total_records: normalized.length,
      datasets: [{
        source_id: bundle.sourceId,
        dataset_id: bundle.sourceId,
        path: bundle.datasetPath,
        format: 'jsonl',
        coverage_status: updatedCoverage.status,
        skipped_disk_read: false,
        logical_records: matchedCount,
        upstream_total_records: totalCount,
        excluded_records: excludedCount,
        empty_text: emptyText,
        line_range: `1-${normalized.length}`,
      }],
      quanti_handoff: {
        quanti_run_dir: bundle.quantiDir,
        manifest_path: bundle.manifestPath,
        source_id: bundle.sourceId,
        provenance: importRes.provenance,
        analysis_dataset_path: bundle.datasetPath,
        analysis_dataset_rel_path: bundle.datasetArtifact.path,
        analysis_dataset_sha256: bundle.datasetSha256,
        upstream_total_records: totalCount,
        matched_records: matchedCount,
        excluded_records: excludedCount,
        coverage_status: updatedCoverage.status,
        ...(isSliced ? { read_scope: sliceReadScope, gap_scope: sliceGapScope } : {}),
        where: wherePredicates,
        where_expression: whereExpr,
        text_field: effectiveTextField,
        group_field: cliGroupField ? cliGroupField.trim() : null,
        actor_field: cliActorField ? cliActorField.trim() : null,
        derived_columns: bundle.derivedColumns,
        exploratory_columns: bundle.exploratoryColumns,
        exploratory_segment_hits: exploratorySegmentHits,
        exploratory_active_columns: exploratoryActiveColumns,
        exploratory_inherited_columns: exploratoryInheritedColumns,
        exploratory_upstream_segment: exploratorySegmentHits.length > 0,
        inherited_blind_spots: importRes.inherited_blind_spots ?? 0,
        added_blind_spots: addedBlindSpots,
      },
      registered_sources: finalIndex.sources.length,
      blind_spots: finalIndex.blind_spots.length,
    }, null, 2),
  };
}

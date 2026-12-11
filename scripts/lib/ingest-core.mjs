/**
 * ADR-0019 Sibling Sync Pair [delimited-parser]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/ingest-core.mjs (parseDelimited)
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/data.mjs (parseDelimitedRaw / parseDelimited)
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 *
 * planners-quali-box 入库深模块（ingest-core）。
 *
 * 职责：
 * - 纯 Node 解析 CSV / TSV（RFC-4180 逻辑记录 != 物理行）/ JSON / JSONL；
 * - 借助可选轻量 Python（scripts/lib/read_excel.py）读取多工作表 Excel（.xlsx / .xls）；
 * - 生成规范化语料 normalized-corpus.jsonl，严格分离记录级 record_id 与文件级 source_id；
 * - 经 planners-fact-check/scripts/fact-check.mjs ledger register-batch + stamp 批量写出并校验 source-index.json；
 * - 对 unread / excluded 来源严格跳过读盘与语料发射，明确分离 read_scope 与 gap_scope。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cliFail, isBlank, parseStrictArgs, strFlag } from './cli-args.mjs';
import { resolveFactCheckCli } from './fact-check-client.mjs';
import { sha256 } from './json-hash.mjs';
import { runIngestFromQuantiAnalysis } from './quanti-ingest.mjs';
import {
  buildRepairedAuditArtifacts,
  formatRepairedAuditMethod,
  REPAIR_ANCHOR_KINDS,
  resolveRepairedFromSpec,
  safeRealpath,
  toPosixRelative,
} from './repaired-lineage.mjs';
import {
  SAFE_SOURCE_ID_RE,
  cleanOptionalStr,
  getByPath,
  isSkippedCoverage,
  isValidSourceId,
  parseNumericValue,
  runFactCheckLedger,
} from './shared-utils.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const READ_EXCEL_PY = path.join(HERE, 'read_excel.py');

export const VALID_PROVENANCE = new Set(['source', 'unverified_summary']);
export const VALID_COVERAGE = new Set(['full', 'partial', 'sampled', 'excluded', 'unread']);
export const VALID_IDENTITY_STATUS = new Set(['verified', 'inferred', 'unknown']);
export { SAFE_SOURCE_ID_RE, isValidSourceId, parseNumericValue };

export const INGEST_HELP = `用法：
  node quali.mjs ingest <corpus-config.json> <output-dir> [选项]
  node quali.mjs ingest --from-quanti-analysis <quanti-run-dir> <output-dir> [选项]
  node quali.mjs ingest --help

将 CSV / TSV / JSON / JSONL / Excel(.xlsx/.xls) 原始语料按逻辑记录规范化为
normalized-corpus.jsonl（稳定 record_id 与文件级 source_id 分离），并经
planners-fact-check 批量写入与盖章 source-index.json（source-index/3.0.0）。

反向承接上游定量分析（Quanti -> Quali / 往返钻取）：
  --from-quanti-analysis <quanti-run-dir>   从上游定量运行目录的 verified-analysis.json 反向入箱（别名 --quanti-run）
  --text-field <col>                        定性文本列名（未指定时默认回退 text 列；无文本列或全空则报错阻断）
  --group-field <col>                       可选：映射至 group 字段的定量/衍生列名（用于 profile/sample/search 切片）
  --actor-field <col>                       可选：映射至 actor_identity 字段的列名
  --role <evidence_role>                    可选：映射至 evidence_role 字段的证据角色
  --identity-status <verified|inferred|unknown>  可选：说话者身份置信等级（默认保留上游值或 unknown）
  --where <col=val1,val2>                   可选：声明式子集切片过滤（可重复传入；多参数间 AND、单参数逗号间 OR）；
                                            只要排除任意记录即自动将覆盖态锁为 partial 并写入精确 matched/total 盲区（禁止用 --read-scope/--gap-scope 覆盖），
                                            若主动使用或随底表透传任意上游 exploratory_columns 则自动写入 exploratory_upstream_segment 盲区

脏数据修复溯源（可选 repaired_from）：
  单条数据集配置可声明：
    "repaired_from": { "path": "<未改动脏原件>", "script": "<修复脚本>", "log": "<repair-log.md>", "summary": "<转换摘要>" }
  - dataset.path 指向确定性脚本产出的修复工作文件，用于实际解析入库；
  - source-index.json 的 origin 锁定未改动原件（provenance="source" + 原件 SHA-256，绝不标为 excluded/unread，不新增第四级 provenance）；
  - audit_layer 记录修复工作文件/修复脚本/repair-log.md 的相对路径、SHA-256 与转换摘要。

分析底表主键继承：
  导入已带稳定 record_id 的上游 analysis-dataset.jsonl（或设置 preserve_record_id: true）时原样保留既有 record_id，不重新生成。

选项：
  --provenance <source|unverified_summary>  缺省来源等级（原始入库允许 source|unverified_summary；--from-quanti-analysis 自动继承上游最差兜底上限，严禁洗白）
  --read-scope <str>                        缺省已读范围（partial/sampled 数据集未在配置中逐条声明时生效）
  --gap-scope <str>                         缺省未读缺口范围（写入 blind_spots[].gap_scope，与 --read-scope 严格分离）
  --reason <str>                            缺省未读全/未读/排除原因
  --impact <str>                            缺省信息不全影响说明
  --strict-files                            校验来源台账时缺失源文件视为硬错误
`;

/**
 * RFC-4180 分隔文本解析：支持引号内嵌换行、双引号转义与 UTF-8 BOM；
 * 仅在字段开头进入引号模式，避免字段中段寸号（如 15" 屏）破坏解析。
 */
export function parseDelimited(text, delimiter) {
  const physicalLines = text.length === 0 ? 0 : text.split(/\r\n|\n|\r/).length;
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let quoteStartRow = 1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field.length === 0) {
      quoted = true;
      quoteStartRow = rows.length + 1;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (quoted) {
    cliFail(`CSV/TSV 语法错误：第 ${quoteStartRow} 逻辑行起存在未闭合引号（拒绝静默吞并后续记录）`, 1);
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  if (rows.length === 0) return { records: [], physicalLines };

  const headers = rows[0].map((value, index) => (index === 0 ? value.replace(/^\uFEFF/, '') : value));
  const seenHeaders = new Set();
  const duplicateHeaders = [];
  for (const h of headers) {
    if (seenHeaders.has(h)) duplicateHeaders.push(h || '(空表头)');
    else seenHeaders.add(h);
  }
  if (duplicateHeaders.length > 0) {
    cliFail(`CSV/TSV 存在重名表头列（拒绝静默覆盖）：${[...new Set(duplicateHeaders)].join(', ')}`, 1);
  }

  const records = [];
  for (let r = 1; r < rows.length; r += 1) {
    const values = rows[r];
    if (!values.some((v) => v !== '')) continue;
    const record = { __logical_row: r + 1 };
    headers.forEach((header, col) => {
      record[header] = values[col] ?? '';
    });
    records.push(record);
  }
  return { records, physicalLines };
}

export function expandJson(value, expression) {
  if (!expression || expression === '$' || expression === '[]') {
    return Array.isArray(value)
      ? value.map((record, index) => ({ record, inherited: {}, locator: [index] }))
      : [{ record: value, inherited: {}, locator: [] }];
  }
  const tokens = expression.replace(/^\$\.?/, '').split('.').filter(Boolean);
  let states = [{ value, inherited: {}, locator: [] }];
  for (const token of tokens) {
    const arrayToken = token.endsWith('[]');
    const key = arrayToken ? token.slice(0, -2) : token;
    const next = [];
    for (const state of states) {
      const target = key ? state.value?.[key] : state.value;
      if (arrayToken) {
        const parentFields = state.value && typeof state.value === 'object' && !Array.isArray(state.value)
          ? Object.fromEntries(Object.entries(state.value).filter(([parentKey]) => parentKey !== key))
          : {};
        for (const [index, item] of (Array.isArray(target) ? target : []).entries()) {
          next.push({
            value: item,
            inherited: { ...state.inherited, ...parentFields },
            locator: [...state.locator, index],
          });
        }
      } else if (target !== undefined) {
        next.push({ value: target, inherited: state.inherited, locator: state.locator });
      }
    }
    states = next;
  }
  return states.map((state) => ({ record: state.value, inherited: state.inherited, locator: state.locator }));
}

function parseJsonl(text, recordPath) {
  const lines = text.split(/\r\n|\n|\r/);
  const physicalLines = lines.length;
  const expanded = [];
  for (let i = 0; i < lines.length; i += 1) {
    const raw = (i === 0 ? lines[i].replace(/^\uFEFF/, '') : lines[i]).trim();
    if (!raw) continue;
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      cliFail(`JSONL 第 ${i + 1} 行解析失败：${err.message}`, 1);
    }
    if (recordPath) {
      const sub = expandJson(parsed, recordPath);
      for (const item of sub) {
        expanded.push({
          record: item.record,
          inherited: { ...item.inherited, __logical_row: i + 1 },
          locator: [i + 1, ...item.locator],
        });
      }
    } else {
      expanded.push({
        record: parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? { __logical_row: i + 1, ...parsed }
          : { __logical_row: i + 1, value: parsed },
        inherited: {},
        locator: [i + 1],
      });
    }
  }
  return { expanded, physicalLines };
}

function resolvePythonBin() {
  if (process.env.PLANNERS_PYTHON?.trim()) return process.env.PLANNERS_PYTHON.trim();
  return 'python3';
}

function readExcelWorkbook(sourcePath, dataset) {
  const pyBin = resolvePythonBin();
  const args = [READ_EXCEL_PY, sourcePath];
  const selectedSheets = Array.isArray(dataset.sheets)
    ? dataset.sheets
    : (typeof dataset.sheet === 'string' && dataset.sheet.trim() && dataset.sheet !== '*' && dataset.sheet !== 'all'
      ? [dataset.sheet.trim()]
      : null);
  if (selectedSheets) {
    args.push('--sheets', JSON.stringify(selectedSheets));
  }
  if (dataset.header_row !== undefined && dataset.header_row !== null) {
    args.push('--header-row', String(dataset.header_row));
  }

  const res = spawnSync(pyBin, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.error) {
    cliFail(`无法启动 Python 读取 Excel（${pyBin}）：${res.error.message}；可设置 PLANNERS_PYTHON 或导出为 CSV`, 1);
  }
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    cliFail(detail || `读取 Excel 失败（退出码 ${res.status}）：${sourcePath}`, 1);
  }
  let payload;
  try {
    payload = JSON.parse(res.stdout);
  } catch (err) {
    cliFail(`read_excel.py 输出非合法 JSON：${err.message}`, 1);
  }
  const sheets = Array.isArray(payload.sheets) ? payload.sheets : [];
  const multiSheet = sheets.length > 1;
  const expanded = [];
  for (const sheet of sheets) {
    for (const row of sheet.rows ?? []) {
      expanded.push({
        record: row,
        inherited: {},
        locator: [sheet.name, row.__logical_row],
        sheetName: sheet.name,
        multiSheet,
      });
    }
  }
  return { expanded, sheetCount: sheets.length };
}

/**
 * 将记录级定位段规整为不含 `:`、`/`、`..` 与空白的稳定标识片段。
 */
export function cleanRecordPart(value) {
  const cleaned = String(value ?? '')
    .trim()
    .replace(/\s+/g, '_')
    .replace(/\.\.+/g, '-')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'item';
}

function parseEngagement(record, engagementField) {
  if (!engagementField) return null;
  if (Array.isArray(engagementField)) {
    let sum = 0;
    let found = false;
    for (const f of engagementField) {
      const n = parseNumericValue(getByPath(record, f));
      if (n !== null) {
        sum += n;
        found = true;
      }
    }
    return found ? sum : null;
  }
  return parseNumericValue(getByPath(record, engagementField));
}

function findDeclaredBlindSpot(declaredBlindSpots, { sourceId, originPath, absPath, configDir, cwd }) {
  const matchesPath = (candidate) => Boolean(candidate) && (
    path.resolve(configDir, String(candidate)) === absPath
    || path.resolve(cwd, String(candidate)) === absPath
  );
  return declaredBlindSpots.find((entry) => entry && (
    entry.source_id === sourceId
    || entry.dataset === sourceId
    || entry.dataset === originPath
    || entry.input === originPath
    || matchesPath(entry.dataset)
    || matchesPath(entry.input)
  ));
}

export async function runIngestCommand(argv) {
  const parsed = parseStrictArgs(argv, {
    booleans: ['--strict-files'],
    values: [
      '--provenance', '--read-scope', '--gap-scope', '--reason', '--impact',
      '--from-quanti-analysis', '--text-field', '--group-field', '--actor-field', '--role', '--identity-status',
    ],
    multiValues: ['--where'],
    aliases: {
      '--quanti-run': '--from-quanti-analysis',
    },
  });
  if (parsed.help) return { code: 0, stdout: INGEST_HELP.trimEnd() };

  const quantiRunArg = strFlag(parsed.flags, '--from-quanti-analysis');
  if (quantiRunArg !== undefined) {
    if (parsed.positionals.length !== 1) {
      cliFail('用法：node quali.mjs ingest --from-quanti-analysis <quanti-run-dir> <output-dir> [--text-field <col>] [--where <col=v1,v2>] [--group-field <col>] [--actor-field <col>] [--role <evidence_role>] [--identity-status <verified|inferred|unknown>]');
    }
    return runIngestFromQuantiAnalysis(parsed, {
      quantiRunArg,
      outputDirArg: parsed.positionals[0],
    });
  }

  const quantiOnlyFlags = ['--text-field', '--group-field', '--actor-field', '--role', '--identity-status', '--where']
    .filter((f) => parsed.flags[f] !== undefined);
  if (quantiOnlyFlags.length > 0) {
    cliFail(`选项 ${quantiOnlyFlags.join(', ')} 仅可配合 --from-quanti-analysis / --quanti-run 使用`);
  }

  const [configPathArg, outputDirArg] = parsed.positionals;
  if (!configPathArg || !outputDirArg) {
    cliFail('用法：node quali.mjs ingest <corpus-config.json> <output-dir> [--provenance ...] [--read-scope ...] [--gap-scope ...] [--reason ...] [--impact ...]');
  }

  const cliProvenance = strFlag(parsed.flags, '--provenance');
  if (cliProvenance !== undefined && !VALID_PROVENANCE.has(cliProvenance)) {
    cliFail(`非法 --provenance "${cliProvenance}"；原始语料入库仅允许 source | unverified_summary（verified_derived 仅由 quali check 门禁签发）`, 1);
  }
  const cliReadScope = strFlag(parsed.flags, '--read-scope');
  const cliGapScope = strFlag(parsed.flags, '--gap-scope');
  const cliReason = strFlag(parsed.flags, '--reason');
  const cliImpact = strFlag(parsed.flags, '--impact');
  const strictFiles = Boolean(parsed.flags['--strict-files']);

  const absConfigPath = path.resolve(configPathArg);
  if (!fs.existsSync(absConfigPath)) {
    cliFail(`找不到语料配置文件：${absConfigPath}`, 1);
  }
  let config;
  try {
    config = JSON.parse(fs.readFileSync(absConfigPath, 'utf8'));
  } catch (err) {
    cliFail(`语料配置文件不是合法 JSON：${err.message}`, 1);
  }
  if (config.provenance !== undefined && config.provenance !== null && !VALID_PROVENANCE.has(config.provenance)) {
    cliFail(`非法 config.provenance "${config.provenance}"；原始语料入库仅允许 source | unverified_summary（verified_derived 仅由 quali check 门禁签发）`, 1);
  }
  if (!Array.isArray(config.datasets) || config.datasets.length === 0) {
    cliFail('corpus-config.json 必须包含非空 datasets 数组', 1);
  }

  const configDir = path.dirname(absConfigPath);
  const cwd = process.cwd();
  const outputDir = path.resolve(outputDirArg);
  const declaredBlindSpots = Array.isArray(config.blind_spots) ? config.blind_spots : [];

  const normalized = [];
  const seenRecordIds = new Set();
  const seenSourceIds = new Set();
  const datasetSummaries = [];
  const batchEntries = [];
  const repairedBySourceId = new Map();
  const matchedBlindSpotIndices = new Set();

  // 先在内存中校验所有数据集的契约与盲区，再写任何输出文件，防止脏状态落盘。
  for (const dataset of config.datasets) {
    const sourceId = String(dataset.source_id ?? dataset.dataset_id ?? '').trim();
    const datasetId = String(dataset.dataset_id ?? sourceId).trim();
    if (!isValidSourceId(sourceId)) {
      cliFail(`非法 source_id/dataset_id "${sourceId}"；文件级 source_id 仅允许 ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ 且不得含冒号、斜杠或 ..`, 1);
    }
    if (seenSourceIds.has(sourceId)) {
      cliFail(`重复的数据集 source_id：${sourceId}`, 1);
    }
    seenSourceIds.add(sourceId);

    if (isBlank(dataset.path)) {
      cliFail(`数据集 ${sourceId} 缺少 path`, 1);
    }

    const coverageStatus = dataset.coverage_status || 'full';
    if (!VALID_COVERAGE.has(coverageStatus)) {
      cliFail(`数据集 ${sourceId} 的 coverage_status "${coverageStatus}" 非法；必须是 full | partial | sampled | excluded | unread`, 1);
    }

    const skipped = isSkippedCoverage(coverageStatus);
    const rawProvenance = dataset.provenance ?? config.provenance ?? cliProvenance;
    if (rawProvenance !== undefined && rawProvenance !== null) {
      if (!VALID_PROVENANCE.has(rawProvenance)) {
        cliFail(`数据集 ${sourceId} 的 provenance "${rawProvenance}" 非法；原始语料入库仅允许 source | unverified_summary（verified_derived 仅由 quali check 门禁签发）`, 1);
      }
    } else if (!skipped) {
      cliFail(`数据集 ${sourceId} 缺少 provenance（source|unverified_summary）；请在配置中声明或传入 --provenance，绝不静默默认 source`, 1);
    }

    if (dataset.identity_status !== undefined && !VALID_IDENTITY_STATUS.has(dataset.identity_status)) {
      cliFail(`数据集 ${sourceId} 的 identity_status "${dataset.identity_status}" 非法；必须是 verified | inferred | unknown`, 1);
    }

    const absPath = path.resolve(configDir, dataset.path);
    const repairedInfo = resolveRepairedFromSpec(dataset, {
      sourceId,
      configDir,
      absWorkingPath: absPath,
      coverageStatus,
      rawProvenance,
    });
    if (repairedInfo) {
      repairedBySourceId.set(sourceId, repairedInfo);
    }

    const originAbsPath = repairedInfo ? repairedInfo.rawPath : absPath;
    const originPath = toPosixRelative(cwd, originAbsPath);
    const workingOriginRel = toPosixRelative(cwd, absPath);
    const declaredHit = findDeclaredBlindSpot(declaredBlindSpots, { sourceId, originPath, absPath: originAbsPath, configDir, cwd });
    if (declaredHit) {
      matchedBlindSpotIndices.add(declaredBlindSpots.indexOf(declaredHit));
    }

    const readScope = skipped
      ? null
      : cleanOptionalStr(dataset.read_scope ?? dataset.coverage_scope ?? cliReadScope);
    const gapScope = cleanOptionalStr(
      dataset.gap_scope ?? declaredHit?.gap_scope ?? declaredHit?.scope ?? cliGapScope,
    );
    const reason = cleanOptionalStr(
      dataset.coverage_reason ?? dataset.reason ?? declaredHit?.reason ?? cliReason,
    );
    const impact = cleanOptionalStr(
      dataset.impact_if_incomplete ?? dataset.impact ?? declaredHit?.impact ?? cliImpact,
    );

    if (coverageStatus === 'partial' || coverageStatus === 'sampled') {
      if (!readScope) {
        cliFail(`数据集 ${sourceId} 的 coverage_status=${coverageStatus}，必须声明已读范围 read_scope（或传入 --read-scope）`, 1);
      }
      if (!gapScope || !reason || !impact) {
        cliFail(`数据集 ${sourceId} 的 coverage_status=${coverageStatus}，必须补齐未读缺口 gap_scope、reason 与 impact（严禁把 read_scope 抄作 gap_scope）`, 1);
      }
    }
    if (skipped) {
      if (!reason || !impact) {
        cliFail(`数据集 ${sourceId} 的 coverage_status=${coverageStatus}，必须提供 reason 与 impact_if_incomplete（不可省略原因与影响）`, 1);
      }
      // unread / excluded 严格跳过磁盘读取与语料输出，且不绑定派生审计层路径。
      const format = (dataset.format ?? path.extname(dataset.path).slice(1)).toLowerCase() || 'unknown';
      const defaultKind = format === 'xlsx' || format === 'xls' ? 'workbook' : (format === 'pdf' ? 'document' : 'corpus');
      const batchItem = {
        source_id: sourceId,
        path: originPath,
        kind: dataset.kind ?? defaultKind,
        coverage: coverageStatus,
        mode: 'normalized_corpus',
        audit_method: `${coverageStatus}（跳过读取与语料抽取）`,
        reason,
        impact,
        ...(gapScope ? { gap_scope: gapScope } : {}),
        ...(rawProvenance ? { provenance: rawProvenance } : {}),
        ...(dataset.role ? { role: dataset.role } : {}),
        ...(dataset.evidence_role && dataset.evidence_role !== 'unassigned' ? { evidence_role: dataset.evidence_role } : {}),
        ...(dataset.url ? { url: dataset.url } : {}),
        ...(dataset.acquisition ? { acquisition: dataset.acquisition } : {}),
        ...(dataset.analysis_unit ? { analysis_unit: dataset.analysis_unit } : {}),
        conflicts: [],
        notes: dataset.notes ?? '',
      };
      batchEntries.push(batchItem);
      datasetSummaries.push({
        source_id: sourceId,
        dataset_id: datasetId,
        path: absPath,
        format,
        coverage_status: coverageStatus,
        skipped_disk_read: true,
        logical_records: 0,
        empty_text: 0,
      });
      continue;
    }

    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      cliFail(`数据集 ${sourceId} 的输入文件不存在：${absPath}`, 1);
    }

    const format = (dataset.format ?? path.extname(absPath).slice(1)).toLowerCase();
    let expanded;
    let physicalLines = null;
    let sheetCount = null;
    let auditMethod;

    if (format === 'csv' || format === 'tsv') {
      const parsedDel = parseDelimited(fs.readFileSync(absPath, 'utf8'), format === 'tsv' ? '\t' : ',');
      physicalLines = parsedDel.physicalLines;
      expanded = parsedDel.records.map((record) => ({ record, inherited: {}, locator: [record.__logical_row] }));
      auditMethod = `${format} → normalized-corpus.jsonl (RFC-4180 pure Node)`;
    } else if (format === 'json') {
      let jsonDoc;
      try {
        jsonDoc = JSON.parse(fs.readFileSync(absPath, 'utf8'));
      } catch (err) {
        cliFail(`JSON 文件解析失败 (${absPath})：${err.message}`, 1);
      }
      expanded = expandJson(jsonDoc, dataset.record_path ?? '[]');
      auditMethod = 'json → normalized-corpus.jsonl (pure Node)';
    } else if (format === 'jsonl' || format === 'ndjson') {
      const parsedJsonl = parseJsonl(fs.readFileSync(absPath, 'utf8'), dataset.record_path);
      physicalLines = parsedJsonl.physicalLines;
      expanded = parsedJsonl.expanded;
      auditMethod = 'jsonl → normalized-corpus.jsonl (pure Node)';
    } else if (format === 'xlsx' || format === 'xls' || format === 'xlsm' || format === 'excel') {
      const xl = readExcelWorkbook(absPath, dataset);
      expanded = xl.expanded;
      sheetCount = xl.sheetCount;
      auditMethod = `${format} → normalized-corpus.jsonl (read_excel.py)`;
    } else {
      cliFail(`数据集 ${sourceId} 使用了不支持的格式 "${format}"（支持：csv / tsv / json / jsonl / xlsx / xls）`, 1);
    }

    let emptyText = 0;
    const startLine = normalized.length + 1;
    const textFields = dataset.text_fields ?? ['text', 'content'];
    const contextFields = dataset.context_fields ?? [];
    const locatorFields = dataset.locator_fields ?? [];

    for (let index = 0; index < expanded.length; index += 1) {
      const item = expanded[index];
      const merged = {
        ...item.inherited,
        ...(item.record && typeof item.record === 'object' ? item.record : { value: item.record }),
      };

      const text = textFields
        .map((key) => getByPath(merged, key))
        .filter((value) => value !== undefined && value !== null && String(value).trim() !== '')
        .map((value) => String(value))
        .join('\n')
        .trim();
      if (!text) emptyText += 1;

      const locatorParts = locatorFields
        .map((key) => getByPath(merged, key))
        .filter((value) => value !== undefined && value !== null && String(value).trim() !== '')
        .map((value) => String(value).trim());

      if (locatorFields.length > 0 && locatorParts.length === 0) {
        cliFail(`数据集 ${sourceId} 第 ${index + 1} 条记录未能解析出 locator_fields (${locatorFields.join(', ')})`, 1);
      }
      if (locatorParts.length === 0 && format === 'json' && dataset.record_path && !dataset.allow_positional_locator) {
        cliFail(`JSON 数据集 ${sourceId} 指定了 record_path，必须提供 locator_fields 或显式设置 allow_positional_locator=true`, 1);
      }

      let locator;
      let recordIdSuffix;
      if (item.sheetName) {
        const sheetPart = cleanRecordPart(item.sheetName);
        if (locatorParts.length > 0) {
          if (item.multiSheet || dataset.include_sheet_in_locator) {
            locator = `${item.sheetName}/${locatorParts.join('/')}`;
            recordIdSuffix = `${sheetPart}__${cleanRecordPart(locatorParts.join('-'))}`;
          } else {
            locator = locatorParts.join('/');
            recordIdSuffix = cleanRecordPart(locatorParts.join('-'));
          }
        } else {
          locator = `${item.sheetName}/row-${merged.__logical_row ?? (index + 2)}`;
          recordIdSuffix = `${sheetPart}__row-${merged.__logical_row ?? (index + 2)}`;
        }
      } else if (locatorParts.length > 0) {
        locator = locatorParts.join('/');
        recordIdSuffix = cleanRecordPart(locatorParts.join('-'));
      } else if (format === 'csv' || format === 'tsv') {
        locator = `row:${merged.__logical_row ?? (index + 2)}`;
        recordIdSuffix = `row-${merged.__logical_row ?? (index + 2)}`;
      } else if (format === 'jsonl' || format === 'ndjson') {
        locator = `line:${item.locator.join('.') || (index + 1)}`;
        recordIdSuffix = `line-${item.locator.join('-') || (index + 1)}`;
      } else {
        locator = `json:${item.locator.join('.') || index}`;
        recordIdSuffix = `json-${item.locator.join('-') || index}`;
      }

      const explicitRecordIdField = typeof dataset.record_id_field === 'string' && dataset.record_id_field.trim()
        ? dataset.record_id_field.trim()
        : null;
      const shouldPreserveRecordId = dataset.preserve_record_id === true
        || Boolean(explicitRecordIdField)
        || ((format === 'jsonl' || format === 'ndjson') && locatorParts.length === 0 && dataset.preserve_record_id !== false);
      const inheritedRecordId = shouldPreserveRecordId
        ? cleanOptionalStr(getByPath(merged, explicitRecordIdField ?? 'record_id'))
        : null;
      const inheritedLocator = shouldPreserveRecordId && locatorParts.length === 0
        ? cleanOptionalStr(merged.locator)
        : null;
      if (inheritedLocator) {
        locator = inheritedLocator;
      }

      const recordId = inheritedRecordId ?? `${sourceId}__${recordIdSuffix}`;
      if (seenRecordIds.has(recordId)) {
        cliFail(`发现重复 record_id：${recordId}（请检查数据集 ${sourceId} 的 locator_fields 或上游 record_id 是否唯一）`, 1);
      }
      seenRecordIds.add(recordId);

      const resolvedIdentityRaw = dataset.identity_status_field
        ? cleanOptionalStr(getByPath(merged, dataset.identity_status_field))
        : null;
      const identityStatus = resolvedIdentityRaw && VALID_IDENTITY_STATUS.has(resolvedIdentityRaw)
        ? resolvedIdentityRaw
        : (dataset.identity_status ?? 'unknown');

      const resolvedEvidenceRole = dataset.evidence_role_field
        ? cleanOptionalStr(getByPath(merged, dataset.evidence_role_field))
        : null;
      const evidenceRole = resolvedEvidenceRole ?? dataset.evidence_role ?? 'unassigned';

      const actorRaw = dataset.actor_field ? getByPath(merged, dataset.actor_field) : undefined;
      const actorIdentity = cleanOptionalStr(actorRaw) ?? cleanOptionalStr(dataset.actor_default) ?? 'unknown';

      const parentId = cleanOptionalStr(getByPath(merged, dataset.parent_field ?? dataset.parent_id_field));
      const threadId = cleanOptionalStr(getByPath(merged, dataset.thread_field ?? dataset.thread_id_field));
      const timestamp = cleanOptionalStr(getByPath(merged, dataset.timestamp_field ?? dataset.time_field));
      const engagement = parseEngagement(merged, dataset.engagement_field);
      const group = cleanOptionalStr(getByPath(merged, dataset.group_field ?? dataset.brand_field))
        ?? cleanOptionalStr(dataset.group);

      const context = contextFields
        .map((key) => getByPath(merged, key))
        .filter((value) => value !== undefined && value !== null && String(value).trim() !== '')
        .map((value) => String(value).trim())
        .join(' | ');

      normalized.push({
        record_id: recordId,
        source_id: sourceId,
        dataset_id: datasetId,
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
        raw_meta: merged,
      });
    }

    const endLine = normalized.length;
    const lineRange = endLine >= startLine ? `${startLine}-${endLine}` : '0-0';
    const counts = {
      logical_records: expanded.length,
      empty_text: emptyText,
      ...(physicalLines !== null ? { physical_lines: physicalLines } : {}),
      ...(sheetCount !== null ? { sheets: sheetCount } : {}),
    };
    const isWorkbook = format === 'xlsx' || format === 'xls' || format === 'xlsm' || format === 'excel';

    const effectiveAuditMethod = repairedInfo
      ? formatRepairedAuditMethod(auditMethod, repairedInfo.summary)
      : auditMethod;
    const anchors = [
      { kind: 'corpus-lines', value: lineRange, note: '本数据集在 normalized-corpus.jsonl 中的逻辑记录行区间' },
      repairedInfo
        ? { kind: 'file', value: originPath, note: '未改动原始输入文件（repaired_from.path）' }
        : { kind: 'file', value: originPath },
      ...(repairedInfo
        ? [
            { kind: REPAIR_ANCHOR_KINDS.WORKING_FILE, value: workingOriginRel, note: repairedInfo.summary },
            { kind: REPAIR_ANCHOR_KINDS.SCRIPT, value: toPosixRelative(cwd, repairedInfo.scriptPath) },
            { kind: REPAIR_ANCHOR_KINDS.LOG, value: toPosixRelative(cwd, repairedInfo.logPath) },
          ]
        : []),
    ];

    batchEntries.push({
      source_id: sourceId,
      path: originPath,
      kind: dataset.kind ?? (isWorkbook ? 'workbook' : 'corpus'),
      role: dataset.role || `${sourceId}（${format}）`,
      provenance: rawProvenance,
      ...(dataset.evidence_role && dataset.evidence_role !== 'unassigned' ? { evidence_role: dataset.evidence_role } : {}),
      ...(dataset.url ? { url: dataset.url } : {}),
      ...(dataset.acquisition ? { acquisition: dataset.acquisition } : {}),
      mode: 'normalized_corpus',
      audit_path: 'normalized-corpus.jsonl',
      audit_method: effectiveAuditMethod,
      ...(repairedInfo ? { snapshot_sha256: repairedInfo.workingSha256 } : {}),
      coverage: coverageStatus,
      ...(readScope ? { read_scope: readScope } : {}),
      ...(gapScope ? { gap_scope: gapScope } : {}),
      ...(reason ? { reason } : {}),
      ...(impact ? { impact } : {}),
      counts,
      ...(dataset.analysis_unit ? { analysis_unit: dataset.analysis_unit } : {}),
      anchors,
      conflicts: [],
      notes: dataset.notes ?? '',
    });

    datasetSummaries.push({
      source_id: sourceId,
      dataset_id: datasetId,
      path: absPath,
      format,
      coverage_status: coverageStatus,
      skipped_disk_read: false,
      logical_records: expanded.length,
      empty_text: emptyText,
      ...(physicalLines !== null ? { physical_lines: physicalLines } : {}),
      ...(sheetCount !== null ? { sheets: sheetCount } : {}),
      line_range: lineRange,
      ...(repairedInfo
        ? {
            repaired_from: {
              raw_path: repairedInfo.rawPath,
              raw_sha256: repairedInfo.rawSha256,
              repaired_path: repairedInfo.workingPath,
              repaired_sha256: repairedInfo.workingSha256,
              script: repairedInfo.scriptPath,
              script_sha256: repairedInfo.scriptSha256,
              log: repairedInfo.logPath,
              log_sha256: repairedInfo.logSha256,
              summary: repairedInfo.summary,
            },
          }
        : {}),
    });
  }

  // 禁止在同一批配置中把已通过 repaired_from 锁定的未改动脏原件另行标为 excluded / unread
  if (repairedBySourceId.size > 0) {
    const rawPathToSourceId = new Map();
    for (const [sid, rep] of repairedBySourceId.entries()) {
      rawPathToSourceId.set(safeRealpath(rep.rawPath), sid);
    }
    for (const ds of datasetSummaries) {
      if (!ds.skipped_disk_read) continue;
      const realSkipPath = safeRealpath(ds.path);
      const matchedId = rawPathToSourceId.get(realSkipPath);
      if (matchedId) {
        cliFail(
          `数据集 ${ds.source_id} 将修复溯源来源 ${matchedId} 的未改动脏原件 (${ds.path}) 错误标为 ${ds.coverage_status}；脏原件已由 ${matchedId}.origin 以 provenance="source" 锁定，严禁另行标为 excluded/unread`,
          1,
        );
      }
    }
  }

  // 校验额外未匹配到单个数据集的全局 blind_spots
  const extraGlobalBlindSpots = [];
  for (let i = 0; i < declaredBlindSpots.length; i += 1) {
    if (matchedBlindSpotIndices.has(i)) continue;
    const entry = declaredBlindSpots[i];
    if (!entry || typeof entry !== 'object') continue;
    const gScope = cleanOptionalStr(entry.gap_scope ?? entry.scope);
    const gReason = cleanOptionalStr(entry.reason);
    const gImpact = cleanOptionalStr(entry.impact);
    if (!gScope || !gReason || !gImpact) {
      cliFail(`config.blind_spots[${i}] 缺少 gap_scope / reason / impact`, 1);
    }
    extraGlobalBlindSpots.push({
      source_id: cleanOptionalStr(entry.source_id),
      gap_scope: gScope,
      reason: gReason,
      impact: gImpact,
    });
  }

  // 全部前置校验通过后才落盘
  fs.mkdirSync(outputDir, { recursive: true });
  const corpusFile = path.join(outputDir, 'normalized-corpus.jsonl');
  const corpusContent = normalized.length > 0
    ? `${normalized.map((item) => JSON.stringify(item)).join('\n')}\n`
    : '';
  fs.writeFileSync(corpusFile, corpusContent, 'utf8');
  const corpusSha256 = sha256(Buffer.from(corpusContent, 'utf8'));

  const factCheckCli = resolveFactCheckCli();
  const indexPath = path.join(outputDir, 'source-index.json');
  const relSourceRoot = toPosixRelative(outputDir, cwd);

  await runFactCheckLedger(factCheckCli, ['init', indexPath, '--source-root', relSourceRoot]);

  const needsPostBatchStamp = extraGlobalBlindSpots.length > 0 || repairedBySourceId.size > 0;
  const registerArgs = ['register-batch', indexPath];
  if (!needsPostBatchStamp) registerArgs.push('--stamp');
  if (strictFiles) registerArgs.push('--strict-files');

  await runFactCheckLedger(factCheckCli, registerArgs, { input: JSON.stringify(batchEntries) });

  if (repairedBySourceId.size > 0) {
    const idxDoc = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    for (const src of idxDoc.sources ?? []) {
      const rep = repairedBySourceId.get(src?.source_id);
      if (!rep || !src?.audit_layer) continue;
      src.audit_layer.analysis_artifacts = buildRepairedAuditArtifacts(rep, outputDir);
    }
    idxDoc.index_sha256 = null;
    fs.writeFileSync(indexPath, `${JSON.stringify(idxDoc, null, 2)}\n`, 'utf8');
  }

  if (extraGlobalBlindSpots.length > 0) {
    for (const spot of extraGlobalBlindSpots) {
      const bsArgs = [
        'blind-spot', indexPath,
        ...(spot.source_id ? ['--source-id', spot.source_id] : []),
        '--gap-scope', spot.gap_scope,
        '--reason', spot.reason,
        '--impact', spot.impact,
      ];
      await runFactCheckLedger(factCheckCli, bsArgs);
    }
  }

  if (needsPostBatchStamp) {
    const stampArgs = ['stamp', indexPath];
    if (strictFiles) stampArgs.push('--strict-files');
    await runFactCheckLedger(factCheckCli, stampArgs);
  }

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
      datasets: datasetSummaries,
      registered_sources: finalIndex.sources.length,
      blind_spots: finalIndex.blind_spots.length,
    }, null, 2),
  };
}

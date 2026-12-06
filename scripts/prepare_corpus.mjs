#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { moduleScript } from './lib/planners-modules.mjs';

const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const VALID_PROVENANCE = new Set(['primary', 'secondary', 'press', 'summary']);
const VALID_COVERAGE = new Set(['full', 'partial', 'sampled', 'excluded', 'unread']);

function parseCliArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) flags[token.slice(2, eq)] = token.slice(eq + 1);
      else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) flags[key] = true;
        else { flags[key] = next; i += 1; }
      }
    } else positional.push(token);
  }
  return { positional, flags };
}

const { positional, flags } = parseCliArgs(process.argv.slice(2));
const [configPath, outputDirArg] = positional;
if (!configPath || !outputDirArg) {
  console.error('Usage: node prepare_corpus.mjs corpus-config.json OUTPUT_DIRECTORY [--provenance primary|secondary|press|summary]');
  process.exit(2);
}
if (flags.provenance === true) {
  console.error('--provenance requires a value: primary | secondary | press | summary');
  process.exit(2);
}
if (flags.provenance !== undefined && !VALID_PROVENANCE.has(flags.provenance)) {
  console.error(`Invalid --provenance "${flags.provenance}"; must be one of: primary, secondary, press, summary`);
  process.exit(1);
}

function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === delimiter) { row.push(field); field = ''; }
    else if (char === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = ''; }
    else field += char;
  }
  if (field || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row); }
  if (!rows.length) return [];
  const headers = rows[0].map((value, index) => (index === 0 ? value.replace(/^\uFEFF/, '') : value));
  return rows.slice(1).filter(rowValue => rowValue.some(Boolean)).map((values, index) => {
    const record = { __logical_row: index + 2 };
    headers.forEach((header, column) => { record[header] = values[column] ?? ''; });
    return record;
  });
}

function expandJson(value, expression) {
  if (!expression || expression === '$' || expression === '[]') return Array.isArray(value) ? value.map((record, index) => ({ record, inherited: {}, locator: [index] })) : [{ record: value, inherited: {}, locator: [] }];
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
          next.push({ value: item, inherited: { ...state.inherited, ...parentFields }, locator: [...state.locator, index] });
        }
      } else if (target !== undefined) next.push({ value: target, inherited: state.inherited, locator: state.locator });
    }
    states = next;
  }
  return states.map(state => ({ record: state.value, inherited: state.inherited, locator: state.locator }));
}

function get(record, key) {
  return key?.split('.').reduce((value, part) => value?.[part], record);
}

function cleanId(value) {
  return String(value).trim().replace(/\s+/g, '_').replace(/[^\p{L}\p{N}_.:@/-]+/gu, '-').replace(/^-+|-+$/g, '');
}

const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const configDir = path.dirname(path.resolve(configPath));
if (config.provenance !== undefined && config.provenance !== null && !VALID_PROVENANCE.has(config.provenance)) {
  console.error(`Invalid config.provenance "${config.provenance}"; must be one of: primary, secondary, press, summary`);
  process.exit(1);
}
const outputDir = path.resolve(outputDirArg);
fs.mkdirSync(outputDir, { recursive: true });
const normalized = [];
const datasets = [];

for (const dataset of config.datasets ?? []) {
  const coverageStatus = dataset.coverage_status || 'full';
  if (!VALID_COVERAGE.has(coverageStatus)) {
    throw new Error(`Invalid coverage_status "${coverageStatus}" for ${dataset.dataset_id}; must be full|partial|sampled|excluded|unread`);
  }
  if ((coverageStatus === 'partial' || coverageStatus === 'sampled') && !String(dataset.coverage_scope || '').trim()) {
    console.error(`Dataset ${dataset.dataset_id} has coverage_status=${coverageStatus} and requires coverage_scope.`);
    process.exit(1);
  }
  const rawProvenance = dataset.provenance ?? config.provenance ?? flags.provenance;
  if (rawProvenance !== undefined && rawProvenance !== null) {
    if (!VALID_PROVENANCE.has(rawProvenance)) {
      console.error(`Invalid provenance "${rawProvenance}" for dataset ${dataset.dataset_id}; must be one of: primary, secondary, press, summary`);
      process.exit(1);
    }
  } else if (coverageStatus !== 'unread') {
    console.error(`Missing provenance for dataset ${dataset.dataset_id}. Declare provenance (primary|secondary|press|summary) in dataset/config or pass --provenance; prepare_corpus.mjs will not silently default to primary.`);
    process.exit(1);
  }
  const sourcePath = path.resolve(configDir, dataset.path);
  const format = (dataset.format ?? path.extname(sourcePath).slice(1)).toLowerCase();
  let expanded;
  if (format === 'csv' || format === 'tsv') {
    const records = parseDelimited(fs.readFileSync(sourcePath, 'utf8'), format === 'tsv' ? '\t' : ',');
    expanded = records.map(record => ({ record, inherited: {}, locator: [record.__logical_row] }));
  } else if (format === 'json') {
    expanded = expandJson(JSON.parse(fs.readFileSync(sourcePath, 'utf8')), dataset.record_path ?? '[]');
  } else {
    throw new Error(`Unsupported format ${format} for ${sourcePath}. Export Excel sheets to CSV or JSON first with the workspace-native spreadsheet reader.`);
  }

  let emptyText = 0;
  const startLine = normalized.length + 1;
  for (const [index, item] of expanded.entries()) {
    const merged = { ...item.inherited, ...(item.record && typeof item.record === 'object' ? item.record : { value: item.record }) };
    const text = (dataset.text_fields ?? ['text', 'content']).map(key => get(merged, key)).filter(value => value !== undefined && value !== null && String(value).trim()).join('\n').trim();
    if (!text) emptyText++;
    const locatorParts = (dataset.locator_fields ?? []).map(key => get(merged, key)).filter(value => value !== undefined && value !== null && String(value).trim());
    if (!locatorParts.length && dataset.locator_fields?.length) throw new Error(`No locator fields resolved for ${dataset.dataset_id} record ${index}`);
    if (!locatorParts.length && format === 'json' && dataset.record_path && !dataset.allow_positional_locator) {
      throw new Error(`JSON dataset ${dataset.dataset_id} requires locator_fields or allow_positional_locator=true; array position alone is not stable`);
    }
    const locator = locatorParts.length ? locatorParts.join('/') : (format === 'csv' || format === 'tsv' ? `row:${merged.__logical_row}` : `json:${item.locator.join('.') || index}`);
    const sourceId = `${cleanId(dataset.dataset_id)}:${cleanId(locator)}`;
    normalized.push({
      source_id: sourceId,
      dataset_id: dataset.dataset_id,
      locator,
      actor_identity: String(get(merged, dataset.actor_field) ?? dataset.actor_default ?? 'unknown'),
      identity_status: dataset.identity_status ?? 'unknown',
      evidence_role: dataset.evidence_role ?? 'unassigned',
      text,
      context: (dataset.context_fields ?? []).map(key => get(merged, key)).filter(Boolean).join(' | '),
      raw: merged
    });
  }
  datasets.push({
    dataset_id: dataset.dataset_id, path: sourcePath, format,
    logical_records: expanded.length, empty_text: emptyText,
    line_range: `${startLine}-${normalized.length}`,
    role: dataset.role ?? null,
    provenance: dataset.provenance ?? config.provenance ?? flags.provenance ?? null,
    analysis_unit: dataset.analysis_unit ?? null,
    coverage_status: dataset.coverage_status ?? null,
    coverage_scope: dataset.coverage_scope ?? null,
    coverage_reason: dataset.coverage_reason ?? null,
    impact_if_incomplete: dataset.impact_if_incomplete ?? null,
  });
}

const duplicateIds = [...new Set(normalized.map(item => item.source_id).filter((id, index, values) => values.indexOf(id) !== index))];
if (duplicateIds.length) throw new Error(`Duplicate source_id values: ${duplicateIds.slice(0, 10).join(', ')}`);
const corpusFile = path.join(outputDir, 'normalized-corpus.jsonl');
fs.writeFileSync(corpusFile, normalized.map(item => JSON.stringify(item)).join('\n') + '\n');
const corpusHash = sha256(fs.readFileSync(corpusFile));

// 数据集级账目 → 公共底座 planners-fact-check（source-index/2.1.0，唯一 CLI 写入与校验）。
const cwd = process.cwd();
const absBySourceId = new Map();
const pendingSources = datasets.map(dataset => {
  const absolute = path.resolve(dataset.path);
  absBySourceId.set(dataset.dataset_id, absolute);
  return {
    source_id: dataset.dataset_id,
    originPath: path.relative(cwd, absolute).split(path.sep).join('/'),
    provenance: dataset.provenance ?? null,
    role: dataset.role || `${dataset.dataset_id}（${dataset.format}）`,
    auditPath: path.relative(outputDir, corpusFile).split(path.sep).join('/'),
    auditMethod: `${dataset.format} → normalized-corpus.jsonl`,
    coverageStatus: dataset.coverage_status || 'full',
    coverageScope: dataset.coverage_scope ?? null,
    coverageReason: dataset.coverage_reason ?? null,
    impactIfIncomplete: dataset.impact_if_incomplete ?? null,
    counts: { logical_records: dataset.logical_records, empty_text: dataset.empty_text },
    analysisUnit: dataset.analysis_unit ?? null,
    anchors: [
      { kind: 'corpus-lines', value: dataset.line_range, note: '本数据集在 normalized-corpus.jsonl 里的行区间' },
      { kind: 'file', value: dataset.path },
    ],
  };
});
// 盲区：coverage 不是 full 就必须逐条声明 {source_id, scope, reason, impact}，缺一条就不写盘。
const declaredBlindSpots = Array.isArray(config.blind_spots) ? config.blind_spots : [];
const blindSpots = [];
const missingBlindSpots = [];
const matchesDeclaredPath = (candidate, absPath) => Boolean(candidate)
  && (path.resolve(configDir, String(candidate)) === absPath || path.resolve(cwd, String(candidate)) === absPath);
for (const source of pendingSources) {
  if (source.coverageStatus === 'full') continue;
  const absPath = absBySourceId.get(source.source_id);
  const hit = declaredBlindSpots.find(entry => entry && (
    entry.source_id === source.source_id
    || entry.dataset === source.source_id
    || entry.dataset === source.originPath
    || entry.input === source.originPath
    || matchesDeclaredPath(entry.dataset, absPath)
    || matchesDeclaredPath(entry.input, absPath)));
  const scope = String(hit?.scope ?? '').trim();
  const reason = String(hit?.reason ?? '').trim();
  const impact = String(hit?.impact ?? '').trim();
  if (!hit || !scope || !reason || !impact) {
    missingBlindSpots.push(source.originPath);
    continue;
  }
  blindSpots.push({
    source_id: source.source_id,
    scope,
    reason,
    impact,
  });
}
if (missingBlindSpots.length) {
  console.error('这些来源的 coverage 不是 full，必须在 corpus-config.json 的 blind_spots 里逐条写齐 scope、reason 与 impact：');
  for (const item of missingBlindSpots) console.error(`  - ${item}`);
  console.error('写法：{"blind_spots": [{"dataset": "<原文件路径或 dataset_id>", "scope": "缺的是哪一段/哪些记录", "reason": "没读到什么、为什么", "impact": "会让哪些判断不成立"}]}');
  console.error('source-index.json 未写盘。');
  process.exit(1);
}

const sourceIndexCli = moduleScript('planners-fact-check', 'scripts/source-index.mjs');
const runSourceIndex = (cliArgs) => {
  const res = spawnSync(process.execPath, [sourceIndexCli, ...cliArgs], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (res.status !== 0) {
    throw new Error(`source-index CLI failed (${cliArgs[0]}): ${(res.stderr || res.stdout || '').trim()}`);
  }
};
const indexPath = path.join(outputDir, 'source-index.json');
runSourceIndex(['init', indexPath, '--source-root', path.relative(outputDir, cwd) || '.']);
for (const source of pendingSources) {
  const regArgs = [
    'register', indexPath,
    '--id', source.source_id,
    '--path', source.originPath,
    '--kind', 'corpus',
    '--role', source.role,
    ...(source.provenance ? ['--provenance', source.provenance] : []),
    '--mode', 'normalized_corpus',
    '--audit-path', source.auditPath,
    '--audit-method', source.auditMethod,
    '--coverage', source.coverageStatus,
    ...(source.coverageScope !== null ? ['--scope', source.coverageScope] : []),
    ...(source.coverageReason !== null ? ['--reason', source.coverageReason] : []),
    ...(source.impactIfIncomplete !== null ? ['--impact', source.impactIfIncomplete] : []),
    '--counts', JSON.stringify(source.counts),
    ...(source.analysisUnit !== null ? ['--analysis-unit', source.analysisUnit] : []),
    '--anchors', JSON.stringify(source.anchors),
    '--conflicts', '[]',
    '--notes', '',
  ];
  runSourceIndex(regArgs);
}
for (const spot of blindSpots) {
  runSourceIndex([
    'blind-spot', indexPath,
    '--source-id', spot.source_id,
    '--scope', spot.scope,
    '--reason', spot.reason,
    '--impact', spot.impact,
  ]);
}
runSourceIndex(['stamp', indexPath]);
console.log(`Prepared ${normalized.length} records across ${datasets.length} datasets in ${outputDir}`);
console.log(`Wrote source-index.json (${pendingSources.length} sources, ${blindSpots.length} blind spots)`);

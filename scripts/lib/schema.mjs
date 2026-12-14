/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/schema.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [schema-validator]:
 *   - 00-system/planners-fact-check/scripts/lib/schema-validate.mjs
 *   - 01-data-analysis/planners-quali-box/scripts/lib/schema.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/schema.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * Zero-dependency JSON Schema validator
 * shared across planners-fact-check, planners-quali-box, and planners-quanti-box.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CONTRACTS_DIR = path.resolve(HERE, '..', '..', 'contracts');

const schemaCache = new Map();
const patternCache = new Map();
const ISO_DATE_TIME_RE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])[T ](?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/i;

function isValidIsoDateTime(value) {
  return ISO_DATE_TIME_RE.test(value) && !Number.isNaN(Date.parse(value));
}

function getCompiledPattern(pattern) {
  let re = patternCache.get(pattern);
  if (!re) {
    re = new RegExp(pattern);
    patternCache.set(pattern, re);
  }
  return re;
}

const describeType = (value) => {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return String(value);
    if (Number.isInteger(value)) return 'integer';
    return 'number';
  }
  return typeof value;
};

function matchesType(value, expected) {
  if (expected === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (expected === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (value === null) return expected === 'null';
  if (Array.isArray(value)) return expected === 'array';
  return typeof value === expected;
}

function resolveRef(root, ref) {
  if (!String(ref).startsWith('#/')) {
    throw new Error(`Only local schema refs are supported: ${ref}`);
  }
  return String(ref)
    .slice(2)
    .split('/')
    .reduce((node, key) => node?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], root);
}

function walkSchema(schema, value, at, onError, root = schema, zh = false) {
  if (schema.$ref) {
    const target = resolveRef(root, schema.$ref);
    if (!target) {
      onError('$ref', zh ? `${at} 存在无法解析的 $ref ${schema.$ref}` : `${at} has unresolved schema ref ${schema.$ref}`);
      return;
    }
    walkSchema(target, value, at, onError, root, zh);
    return;
  }
  if (schema.const !== undefined && value !== schema.const) {
    onError('const', zh ? `${at} 必须是 ${JSON.stringify(schema.const)}` : `${at} must equal ${JSON.stringify(schema.const)}`);
  }
  if (schema.enum && !schema.enum.some((item) => item === value)) {
    onError(
      'enum',
      zh
        ? `${at} 取值 ${JSON.stringify(value)} 不在 ${JSON.stringify(schema.enum)}`
        : `${at} must be one of ${schema.enum.join(', ')}`,
    );
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((type) => matchesType(value, type))) {
      onError(
        'type',
        zh
          ? `${at} 应为 ${types.join('|')}，实际是 ${describeType(value)}`
          : `${at} must be ${types.join(' or ')}, got ${describeType(value)}`,
      );
      return;
    }
  }
  if (schema.oneOf) {
    const matches = schema.oneOf.filter((candidate) => {
      let failed = false;
      walkSchema(candidate, value, at, () => { failed = true; }, root, zh);
      return !failed;
    }).length;
    if (matches !== 1) {
      onError('oneOf', zh ? `${at} 必须且只能匹配一个 oneOf 分支` : `${at} must match exactly one oneOf branch`);
    }
  }
  if (schema.not) {
    let failed = false;
    walkSchema(schema.not, value, at, () => { failed = true; }, root, zh);
    if (!failed) {
      onError('not', zh ? `${at} 命中了禁止的 not 模式` : `${at} matches forbidden schema`);
    }
  }
  for (const child of schema.allOf ?? []) {
    walkSchema(child, value, at, onError, root, zh);
  }
  if (schema.if) {
    let condFailed = false;
    walkSchema(schema.if, value, at, () => { condFailed = true; }, root, zh);
    if (!condFailed && schema.then) walkSchema(schema.then, value, at, onError, root, zh);
    else if (condFailed && schema.else) walkSchema(schema.else, value, at, onError, root, zh);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      onError('minLength', zh ? `${at} 长度不足 ${schema.minLength}` : `${at} is shorter than ${schema.minLength}`);
    }
    if (schema.pattern && !getCompiledPattern(schema.pattern).test(value)) {
      onError('pattern', zh ? `${at} 不匹配 ${schema.pattern}` : `${at} does not match ${schema.pattern}`);
    }
    if (schema.format === 'date-time' && !isValidIsoDateTime(value)) {
      onError('format', zh ? `${at} 不是合法的 ISO date-time` : `${at} must be an ISO date-time`);
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      onError('minimum', zh ? `${at} 小于 ${schema.minimum}` : `${at} is below ${schema.minimum}`);
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      onError('maximum', zh ? `${at} 大于 ${schema.maximum}` : `${at} is above ${schema.maximum}`);
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      onError('minItems', zh ? `${at} 至少 ${schema.minItems} 项` : `${at} needs at least ${schema.minItems} item(s)`);
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      onError('maxItems', zh ? `${at} 最多 ${schema.maxItems} 项` : `${at} allows at most ${schema.maxItems} item(s)`);
    }
    if (schema.uniqueItems && new Set(value.map((item) => JSON.stringify(item))).size !== value.length) {
      onError('uniqueItems', zh ? `${at} 元素必须唯一` : `${at} items must be unique`);
    }
    if (schema.items) {
      value.forEach((item, index) => walkSchema(schema.items, item, `${at}[${index}]`, onError, root, zh));
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value);
    if (schema.minProperties !== undefined && keys.length < schema.minProperties) {
      onError(
        'minProperties',
        zh ? `${at} 至少需要 ${schema.minProperties} 个属性` : `${at} needs at least ${schema.minProperties} properties`,
      );
    }
    for (const key of schema.required ?? []) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) {
        onError('required', zh ? `${at} 缺少必填字段 ${key}` : `${at} missing required property ${key}`);
      }
    }
    if (schema.propertyNames && typeof schema.propertyNames === 'object') {
      for (const key of keys) {
        walkSchema(schema.propertyNames, key, `${at}.${key}`, onError, root, zh);
      }
    }
    const props = schema.properties || {};
    for (const key of keys) {
      if (Object.prototype.hasOwnProperty.call(props, key)) {
        walkSchema(props[key], value[key], `${at}.${key}`, onError, root, zh);
      } else if (schema.additionalProperties === false) {
        onError('additionalProperties', zh ? `${at} 出现未定义字段 ${key}` : `${at}.${key} is not allowed`);
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        walkSchema(schema.additionalProperties, value[key], `${at}.${key}`, onError, root, zh);
      }
    }
  }
}

export function loadSchemaCached(schemaPath) {
  const abs = path.resolve(schemaPath);
  let cached = schemaCache.get(abs);
  if (!cached) {
    cached = JSON.parse(fs.readFileSync(abs, 'utf8'));
    schemaCache.set(abs, cached);
  }
  return cached;
}

export function loadContractSchema(schemaName) {
  return loadSchemaCached(path.join(CONTRACTS_DIR, schemaName));
}

export function validateSchema(node, schema, onError, at = '$') {
  walkSchema(schema, node, at, onError, schema, true);
}

export function validateAgainstSchema(value, schema, label = 'value') {
  const errors = [];
  walkSchema(schema, value, label, (_code, msg) => errors.push(msg), schema, false);
  if (errors.length) throw new Error(`Contract validation failed:\n- ${errors.join('\n- ')}`);
}

export function loadAndValidateSchema(schemaPath, value, label) {
  const schema = loadSchemaCached(schemaPath);
  validateAgainstSchema(value, schema, label);
}

export function validateWithContract(value, schemaName, label = '$') {
  const schema = loadContractSchema(schemaName);
  const errors = [];
  walkSchema(schema, value, label, (_code, msg) => errors.push(msg), schema, false);
  return errors;
}

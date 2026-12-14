/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/cli-args.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [cli-args]:
 *   - 00-system/planners-fact-check/scripts/lib/cli-args.mjs
 *   - 01-data-analysis/planners-quali-box/scripts/lib/cli-args.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/cli-args.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * 统一严格 CLI 参数解析器（零外部依赖）。
 *
 * 纪律：
 * - 显式声明 booleans / values / multiValues 表：布尔选项永不吞掉紧跟其后的位置参数；
 * - 未知选项、布尔选项带 =value、值选项缺值均立即抛出 CliExit(2)；
 * - 支持 --flag=value（含以 -- 开头的值）、-- 分隔符、全路径 --help / -h，以及由调用方声明的 deprecatedFlags 迁移提示。
 */

export class CliExit extends Error {
  constructor(code, { stdout = null, stderr = null } = {}) {
    super(stderr || stdout || `exit ${code}`);
    this.code = code;
    this.stdout = stdout;
    this.stderr = stderr;
  }
}

export function cliFail(message, code = 2) {
  throw new CliExit(code, { stderr: message });
}

function lookupDeprecatedFlag(deprecatedFlags, rawKey) {
  if (!deprecatedFlags) return undefined;
  if (deprecatedFlags instanceof Map) {
    return deprecatedFlags.has(rawKey) ? deprecatedFlags.get(rawKey) : undefined;
  }
  if (typeof deprecatedFlags === 'object' && Object.prototype.hasOwnProperty.call(deprecatedFlags, rawKey)) {
    return deprecatedFlags[rawKey];
  }
  return undefined;
}

export function parseStrictArgs(
  argv,
  { booleans = [], values = [], multiValues = [], aliases = {}, deprecatedFlags = {} } = {},
) {
  const boolSet = new Set(booleans);
  const valSet = new Set(values);
  const multiSet = new Set(multiValues);
  const flags = {};
  const positionals = [];
  let passthrough = [];

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      passthrough = argv.slice(i + 1);
      positionals.push(...passthrough);
      break;
    }
    if (token === '--help' || token === '-h') {
      return { help: true, flags, positionals, passthrough };
    }
    if (!token.startsWith('-') || token === '-') {
      positionals.push(token);
      continue;
    }
    if (!token.startsWith('--')) {
      cliFail(`未知短选项：${token}（请使用完整 --选项 或 --help 查看用法）`);
    }

    const eq = token.indexOf('=');
    const rawKey = eq >= 0 ? token.slice(0, eq) : token;
    const key = aliases[rawKey] ?? rawKey;
    const inlineVal = eq >= 0 ? token.slice(eq + 1) : null;

    if (boolSet.has(key)) {
      if (inlineVal !== null) {
        cliFail(`布尔选项 ${rawKey} 不支持赋值（收到 ${token}）`);
      }
      flags[key] = true;
      continue;
    }

    if (valSet.has(key) || multiSet.has(key)) {
      let val;
      if (inlineVal !== null) {
        val = inlineVal;
      } else {
        const next = argv[i + 1];
        if (next === undefined || next === '--') {
          cliFail(`选项 ${rawKey} 缺少参数值`);
        }
        if (next.startsWith('--')) {
          cliFail(`选项 ${rawKey} 缺少参数值（若值本身以 -- 开头，请写作 ${rawKey}=<值>）`);
        }
        val = next;
        i += 1;
      }
      if (multiSet.has(key)) {
        if (!Array.isArray(flags[key])) flags[key] = [];
        flags[key].push(val);
      } else {
        flags[key] = val;
      }
      continue;
    }

    const deprecatedHint = lookupDeprecatedFlag(deprecatedFlags, rawKey);
    if (deprecatedHint !== undefined) {
      const guidance = typeof deprecatedHint === 'string' ? deprecatedHint.trim() : '';
      cliFail(guidance ? `选项 ${rawKey} 已退役；${guidance}` : `选项 ${rawKey} 已退役`);
    }
    cliFail(`未知参数：${rawKey}（使用 --help 查看支持的选项）`);
  }

  return { help: false, flags, positionals, passthrough };
}

export function strFlag(flags, key) {
  const v = flags[key];
  if (v === undefined || v === true) return undefined;
  return String(v);
}

export function listFlag(flags, key) {
  const v = flags[key];
  if (!v) return [];
  return Array.isArray(v) ? v.map(String) : [String(v)];
}

export function intFlag(flags, key, defaultVal = undefined, { min = undefined, max = undefined } = {}) {
  const raw = strFlag(flags, key);
  if (raw === undefined) return defaultVal;
  if (!/^-?\d+$/.test(raw.trim())) {
    cliFail(`选项 ${key} 需要整数，收到 ${JSON.stringify(raw)}`);
  }
  const num = Number.parseInt(raw.trim(), 10);
  if (min !== undefined && num < min) cliFail(`选项 ${key} 必须 >= ${min}（收到 ${num}）`);
  if (max !== undefined && num > max) cliFail(`选项 ${key} 必须 <= ${max}（收到 ${num}）`);
  return num;
}

export function parseJsonFlag(flags, key) {
  const raw = strFlag(flags, key);
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw);
  } catch (e) {
    cliFail(`${key} 不是合法 JSON：${e.message}`);
  }
}

export function isBlank(value) {
  return value === undefined || value === null || String(value).trim() === '';
}

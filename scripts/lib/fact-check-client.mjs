/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/fact-check-client.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [fact-check-client]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/fact-check-client.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/fact-check-client.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * planners-fact-check 进程内 ESM 直调 + 透明 CLI 子进程回退适配器（零外部依赖）。
 *
 * 策略：
 *   1. 当未设置 PLANNERS_FORCE_CLI=1 且未通过 PLANNERS_FACT_CHECK_CLI 覆盖外部 CLI 路径，
 *      且解析到的 scripts/fact-check.mjs 同目录存在 scripts/api.mjs 时，直接动态 import()
 *      在当前进程内执行（零子进程冷启开销，复用 Schema 与正则缓存）。
 *   2. 找不到 api.mjs（如旧版独立安装）或显式指定外部 CLI / PLANNERS_FORCE_CLI=1 时，
 *      透明回退至 spawnSync(process.execPath, [factCheckCli, ...args])，输出与退出码 100% 等价。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { moduleScript } from './planners-modules.mjs';

const apiModuleCache = new Map();
const transportStats = { esm: 0, cli: 0 };

function tryParseJson(stdout) {
  if (!stdout) return null;
  try {
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

export function getFactCheckStats() {
  return { ...transportStats };
}

export function resetFactCheckStats() {
  transportStats.esm = 0;
  transportStats.cli = 0;
}

export function resolveFactCheckCli({ env = process.env, cliPath } = {}) {
  if (cliPath) return cliPath;
  const override = env?.PLANNERS_FACT_CHECK_CLI?.trim();
  if (override) {
    if (!fs.existsSync(override)) {
      throw new Error(`PLANNERS_FACT_CHECK_CLI 指向的脚本不存在：${override}`);
    }
    return path.resolve(override);
  }
  return moduleScript('planners-fact-check', 'scripts/fact-check.mjs', { env });
}

async function loadFactCheckApi(apiPath) {
  if (apiModuleCache.has(apiPath)) {
    return apiModuleCache.get(apiPath);
  }
  const mod = await import(pathToFileURL(apiPath).href);
  if (typeof mod?.runFactCheck !== 'function') {
    return null;
  }
  apiModuleCache.set(apiPath, mod);
  return mod;
}

/**
 * 调用 planners-fact-check（优先进程内 ESM 直调，缺失或强制覆盖时透明回退子进程）。
 *
 * @param {string[]} args fact-check 子命令与参数数组（例如 ['ledger', 'validate', ...]）
 * @param {{ cwd?: string, stdin?: string, env?: NodeJS.ProcessEnv, cliPath?: string }} [options]
 * @returns {Promise<{ status: number, stdout: string, stderr: string, json: any, transport: 'esm' | 'cli' }>}
 */
export async function invokeFactCheck(args, options = {}) {
  const env = options.env ?? process.env;
  const resolvedCli = resolveFactCheckCli({ env, cliPath: options.cliPath });
  const forceCli = env?.PLANNERS_FORCE_CLI === '1'
    || env?.PLANNERS_FORCE_CLI === 'true'
    || Boolean(env?.PLANNERS_FACT_CHECK_CLI?.trim());
  const apiPath = path.join(path.dirname(resolvedCli), 'api.mjs');

  if (!forceCli && fs.existsSync(apiPath)) {
    try {
      const api = await loadFactCheckApi(apiPath);
      if (api) {
        transportStats.esm += 1;
        const res = await api.runFactCheck(args, {
          cwd: options.cwd,
          stdin: options.stdin,
        });
        return {
          status: res.status,
          stdout: res.stdout,
          stderr: res.stderr,
          json: res.json,
          transport: 'esm',
        };
      }
    } catch {
      // Fall back transparently to CLI subprocess if dynamic import fails.
    }
  }

  transportStats.cli += 1;
  const res = spawnSync(process.execPath, [resolvedCli, ...args], {
    encoding: 'utf8',
    ...(options.cwd !== undefined ? { cwd: options.cwd } : {}),
    ...(options.stdin !== undefined ? { input: options.stdin } : {}),
    env,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  const stdout = res.stdout ?? '';
  const stderr = res.stderr ?? '';
  return {
    status: res.status ?? 1,
    stdout,
    stderr,
    json: tryParseJson(stdout),
    transport: 'cli',
  };
}

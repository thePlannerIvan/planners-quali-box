/**
 * 兄弟技能（公共模组）解析适配器：只解析、不自动克隆安装。
 * 本 Skill 仅消费 `planners-fact-check`。
 *
 * 搜索顺序：
 *   1. $PLANNERS_MODULES_HOME/<name>
 *   2. 祖先目录下的平铺兄弟 <skills-root>/<name> 或 monorepo 分类 <repo>/<NN-*>/<name>
 *   3. $PLANNERS_MODULES_INSTALL_DIR/<name> 或 ~/.planners-modules/<name>
 *
 * 自检：node scripts/lib/planners-modules.mjs --check
 */
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_OWNER = 'thePlannerIvan';
const SUPPORTED_MODULES = new Set(['planners-fact-check']);
const resolvedCache = new Map();

function ancestors(start, maxDepth = 6) {
  const out = [];
  let current = resolve(start);
  for (let depth = 0; depth < maxDepth; depth += 1) {
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
    out.push(current);
  }
  return out;
}

function isSkillDir(dir) {
  try {
    return existsSync(dir) && statSync(dir).isDirectory() && existsSync(join(dir, 'SKILL.md'));
  } catch {
    return false;
  }
}

export function moduleCandidates(name, { startDir = HERE, env = process.env } = {}) {
  const out = [];
  const homeEnv = env.PLANNERS_MODULES_HOME?.trim();
  if (homeEnv) out.push(join(homeEnv, name));
  for (const dir of ancestors(startDir)) {
    out.push(join(dir, name));
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory() && /^\d\d-/.test(entry.name)) out.push(join(dir, entry.name, name));
      }
    } catch {
      // Ignore unreadable ancestor directories.
    }
  }
  const installDir = env.PLANNERS_MODULES_INSTALL_DIR?.trim() || join(homedir(), '.planners-modules');
  out.push(join(installDir, name));
  return [...new Set(out)];
}

export function resolveModule(name, { startDir = HERE, env = process.env } = {}) {
  if (!SUPPORTED_MODULES.has(name)) {
    throw new Error(`不支持的公共模块 ${name}（本 Skill 仅支持：planners-fact-check）`);
  }
  const cacheKey = `${resolve(startDir)}\0${env.PLANNERS_MODULES_HOME ?? ''}\0${env.PLANNERS_MODULES_INSTALL_DIR ?? ''}\0${name}`;
  if (resolvedCache.has(cacheKey)) return resolvedCache.get(cacheKey);

  for (const candidate of moduleCandidates(name, { startDir, env })) {
    if (isSkillDir(candidate)) {
      resolvedCache.set(cacheKey, candidate);
      return candidate;
    }
  }

  throw new Error(
    `缺少公共模块 ${name}；请先运行：npx skills add https://github.com/${REPO_OWNER}/${name} --skill ${name}（或设 PLANNERS_MODULES_HOME）`,
  );
}

export function moduleScript(name, relPath, options) {
  const target = join(resolveModule(name, options), relPath);
  if (!existsSync(target)) throw new Error(`公共模块 ${name} 缺少脚本：${relPath}`);
  return target;
}

if (process.argv[1] && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url)) && process.argv.includes('--check')) {
  let ok = true;
  for (const name of SUPPORTED_MODULES) {
    try {
      const dir = resolveModule(name);
      console.log(`✓ ${name} → ${dir}`);
    } catch (error) {
      ok = false;
      console.log(`✗ ${name}：${String(error.message).split('\n')[0]}`);
    }
  }
  if (!ok) process.exitCode = 1;
}

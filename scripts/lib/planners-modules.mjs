/**
 * AUTO-GENERATED FROM SHARED PRIMITIVE — DO NOT EDIT DIRECTLY.
 * Canonical source in skills library: _shared/primitives/planners-modules.mjs (sync via _maintenance/sync-shared-primitives.mjs)
 * ADR-0019 Sibling Sync Pair [planners-modules]:
 *   - 01-data-analysis/planners-quali-box/scripts/lib/planners-modules.mjs
 *   - 01-data-analysis/planners-quanti-box/scripts/lib/planners-modules.mjs
 * Cross-repo parity test: _maintenance/test_shared_primitives_parity.mjs
 */
/**
 * 兄弟技能（公共模组）解析适配器：只解析、不自动克隆安装。
 * 本 Skill 仅消费 `planners-fact-check`。
 *
 * 搜索顺序：
 *   1. $PLANNERS_MODULES_HOME/<name>
 *   2. 祖先目录下的平铺兄弟 <skills-root>/<name> 或 monorepo 分类 <repo>/<NN-*>/<name>
 *   3. $PLANNERS_MODULES_INSTALL_DIR/<name> 或 ~/.planners-modules/<name>
 *   4. 标准运行时技能目录：~/.agents/skills、~/.codex/skills、~/.claude/skills、~/.gemini/config/skills
 *
 * 自检：node scripts/lib/planners-modules.mjs --check
 */
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CHECK_REQUIRED_MODULES = ['planners-fact-check'];
const CHECK_OPTIONAL_MODULES = [];
const SUPPORTED_MODULES = new Set(['planners-fact-check']);

// === CANONICAL PLANNERS-MODULES ENGINE (DO NOT EDIT PER-SKILL) ===
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_OWNER = 'thePlannerIvan';
const RUNTIME_SKILL_ROOTS = [
  ['.agents', 'skills'],
  ['.codex', 'skills'],
  ['.claude', 'skills'],
  ['.gemini', 'config', 'skills'],
];
const resolvedCache = new Map();

function resolveHomeDir(env, homeDir) {
  if (homeDir !== undefined && homeDir !== null) return String(homeDir);
  const envHome = env?.HOME?.trim() || env?.USERPROFILE?.trim();
  return envHome || homedir();
}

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

export function moduleCandidates(name, { startDir = HERE, env = process.env, homeDir } = {}) {
  const out = [];
  const homeEnv = env?.PLANNERS_MODULES_HOME?.trim();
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
  const home = resolveHomeDir(env, homeDir);
  const installDir = env?.PLANNERS_MODULES_INSTALL_DIR?.trim() || join(home, '.planners-modules');
  out.push(join(installDir, name));
  for (const parts of RUNTIME_SKILL_ROOTS) {
    out.push(join(home, ...parts, name));
  }
  return [...new Set(out)];
}

export function resolveModule(name, { startDir = HERE, env = process.env, homeDir } = {}) {
  if (SUPPORTED_MODULES && !SUPPORTED_MODULES.has(name)) {
    throw new Error(`不支持的公共模块 ${name}（本 Skill 仅支持：${[...SUPPORTED_MODULES].join('、')}）`);
  }
  const home = resolveHomeDir(env, homeDir);
  const cacheKey = `${resolve(startDir)}\0${home}\0${env?.PLANNERS_MODULES_HOME ?? ''}\0${env?.PLANNERS_MODULES_INSTALL_DIR ?? ''}\0${name}`;
  if (resolvedCache.has(cacheKey)) return resolvedCache.get(cacheKey);

  for (const candidate of moduleCandidates(name, { startDir, env, homeDir: home })) {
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

function isDirectEntry() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isDirectEntry()) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log(
      '用法：node planners-modules.mjs --check\n\n'
      + '只读解析并校验当前 Skill 所需的公共模组（不自动克隆安装）。\n'
      + '搜索顺序：$PLANNERS_MODULES_HOME → 祖先/分类目录 → $PLANNERS_MODULES_INSTALL_DIR (~/.planners-modules) → ~/.agents|~/.codex|~/.claude|~/.gemini/config/skills',
    );
  } else if (process.argv.includes('--check')) {
    let ok = true;
    for (const name of CHECK_REQUIRED_MODULES) {
      try {
        const dir = resolveModule(name);
        console.log(`✓ ${name} → ${dir}`);
      } catch (error) {
        ok = false;
        console.log(`✗ ${name}：${String(error.message).split('\n')[0]}`);
      }
    }
    for (const name of CHECK_OPTIONAL_MODULES) {
      try {
        const dir = resolveModule(name);
        console.log(`✓ ${name}（可选增强）→ ${dir}`);
      } catch {
        console.log(`- ${name}（可选增强，未安装；按需跳过）`);
      }
    }
    if (!ok) process.exitCode = 1;
  }
}

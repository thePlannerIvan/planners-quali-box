import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { moduleCandidates, moduleScript, resolveModule } from './planners-modules.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESOLVER_PATH = join(HERE, 'planners-modules.mjs');

test('resolves planners-fact-check in monorepo and locates fact-check.mjs', () => {
  const modDir = resolveModule('planners-fact-check');
  assert.ok(existsSync(join(modDir, 'SKILL.md')));
  const cli = moduleScript('planners-fact-check', 'scripts/fact-check.mjs');
  assert.ok(existsSync(cli));
});

test('prefers PLANNERS_MODULES_HOME and includes all 4 standard runtime skill root fallbacks', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'pm-home-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const customHome = join(base, 'custom-home');
  const fakeUserHome = join(base, 'user-home');
  const override = join(customHome, 'planners-fact-check');
  mkdirSync(override, { recursive: true });
  writeFileSync(join(override, 'SKILL.md'), '---\nname: planners-fact-check\n---\n', 'utf8');

  const resolved = resolveModule('planners-fact-check', {
    startDir: join(base, 'nested', 'scripts', 'lib'),
    env: { PLANNERS_MODULES_HOME: customHome, HOME: fakeUserHome },
  });
  assert.equal(resolved, override);

  const candidates = moduleCandidates('planners-fact-check', {
    startDir: join(base, 'nested', 'scripts', 'lib'),
    env: { PLANNERS_MODULES_HOME: customHome, HOME: fakeUserHome },
  });
  assert.equal(candidates[0], override);
  for (const suffix of [
    join('.planners-modules', 'planners-fact-check'),
    join('.agents', 'skills', 'planners-fact-check'),
    join('.codex', 'skills', 'planners-fact-check'),
    join('.claude', 'skills', 'planners-fact-check'),
    join('.gemini', 'config', 'skills', 'planners-fact-check'),
  ]) {
    assert.ok(candidates.some((c) => c.endsWith(suffix)), `missing candidate ending with ${suffix}`);
  }

  // Fallback resolves from ~/.gemini/config/skills when higher-priority paths absent
  const geminiMod = join(fakeUserHome, '.gemini', 'config', 'skills', 'planners-fact-check');
  mkdirSync(geminiMod, { recursive: true });
  writeFileSync(join(geminiMod, 'SKILL.md'), '---\nname: planners-fact-check\n---\n', 'utf8');
  const fromGemini = resolveModule('planners-fact-check', {
    startDir: join(base, 'other', 'scripts', 'lib'),
    env: { HOME: fakeUserHome },
  });
  assert.equal(fromGemini, geminiMod);
});

test('throws clear manual install hint when planners-fact-check is missing (read-only)', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'pm-missing-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const emptyInstall = join(base, 'empty-install');
  const emptyHome = join(base, 'empty-home');
  mkdirSync(emptyInstall, { recursive: true });
  mkdirSync(emptyHome, { recursive: true });

  assert.throws(
    () => resolveModule('planners-fact-check', {
      startDir: join(base, 'a', 'b', 'c'),
      env: { PLANNERS_MODULES_HOME: join(base, 'missing-home'), PLANNERS_MODULES_INSTALL_DIR: emptyInstall, HOME: emptyHome },
    }),
    (err) => {
      assert.match(err.message, /npx skills add https:\/\/github\.com\/thePlannerIvan\/planners-fact-check --skill planners-fact-check/);
      assert.match(err.message, /PLANNERS_MODULES_HOME/);
      return true;
    },
  );

  // Isolated CLI check (no ancestor monorepo, isolated HOME) fails cleanly with manual command
  const isolatedScript = join(base, 'planners-modules.mjs');
  copyFileSync(RESOLVER_PATH, isolatedScript);
  const res = spawnSync(process.execPath, [isolatedScript, '--check'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: emptyHome, PLANNERS_MODULES_HOME: join(base, 'missing-home'), PLANNERS_MODULES_INSTALL_DIR: emptyInstall },
  });
  assert.equal(res.status, 1);
  assert.match(res.stdout, /npx skills add https:\/\/github\.com\/thePlannerIvan\/planners-fact-check --skill planners-fact-check/);
  assert.match(res.stdout, /PLANNERS_MODULES_HOME/);
});

test('rejects retired/unsupported module names, supports --help & symlinked --check, and has zero auto-install logic', (t) => {
  for (const retired of ['planners-source-index', 'planners-report-kit', 'planners-review-core']) {
    assert.throws(() => resolveModule(retired), /不支持的公共模块/);
  }
  const source = readFileSync(RESOLVER_PATH, 'utf8');
  assert.equal(source.includes('git clone'), false);
  assert.equal(source.includes('PLANNERS_NO_AUTO_INSTALL'), false);

  const help = spawnSync(process.execPath, [RESOLVER_PATH, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /--check/);

  const check = spawnSync(process.execPath, [RESOLVER_PATH, '--check'], { encoding: 'utf8' });
  assert.equal(check.status, 0);
  assert.match(check.stdout, /✓ planners-fact-check →/);
  assert.equal(check.stdout.includes('planners-source-index'), false);

  const linkDir = mkdtempSync(join(tmpdir(), 'pm-symlink-'));
  t.after(() => rmSync(linkDir, { recursive: true, force: true }));
  const symlinkPath = join(linkDir, 'planners-modules-link.mjs');
  symlinkSync(RESOLVER_PATH, symlinkPath);
  const symCheck = spawnSync(process.execPath, [symlinkPath, '--check'], { encoding: 'utf8' });
  assert.equal(symCheck.status, 0, symCheck.stderr || symCheck.stdout);
  assert.match(symCheck.stdout, /✓ planners-fact-check →/);
});

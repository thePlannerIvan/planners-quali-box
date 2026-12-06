import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { moduleCandidates, moduleScript, resolveModule } from './planners-modules.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESOLVER_PATH = join(HERE, 'planners-modules.mjs');

test('resolves planners-fact-check in monorepo and locates its scripts', () => {
  const modDir = resolveModule('planners-fact-check');
  assert.ok(existsSync(join(modDir, 'SKILL.md')));
  const cli = moduleScript('planners-fact-check', 'scripts/source-index.mjs');
  assert.ok(existsSync(cli));
});

test('prefers PLANNERS_MODULES_HOME when it contains a valid skill directory', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'pm-home-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const override = join(base, 'planners-fact-check');
  mkdirSync(override, { recursive: true });
  writeFileSync(join(override, 'SKILL.md'), '---\nname: planners-fact-check\n---\n', 'utf8');

  const resolved = resolveModule('planners-fact-check', {
    startDir: join(base, 'nested', 'scripts', 'lib'),
    env: { PLANNERS_MODULES_HOME: base },
  });
  assert.equal(resolved, override);
  assert.equal(moduleCandidates('planners-fact-check', { env: { PLANNERS_MODULES_HOME: base } })[0], override);
});

test('throws clear manual install hint when planners-fact-check is missing (read-only)', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'pm-missing-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const emptyInstall = join(base, 'empty-install');
  mkdirSync(emptyInstall, { recursive: true });

  assert.throws(
    () => resolveModule('planners-fact-check', {
      startDir: join(base, 'a', 'b', 'c'),
      env: { PLANNERS_MODULES_HOME: join(base, 'missing-home'), PLANNERS_MODULES_INSTALL_DIR: emptyInstall },
    }),
    (err) => {
      assert.match(err.message, /npx skills add https:\/\/github\.com\/thePlannerIvan\/planners-fact-check --skill planners-fact-check/);
      assert.match(err.message, /PLANNERS_MODULES_HOME/);
      return true;
    },
  );

  // Isolated CLI check (no ancestor monorepo) fails cleanly with manual command
  const isolatedScript = join(base, 'planners-modules.mjs');
  copyFileSync(RESOLVER_PATH, isolatedScript);
  const res = spawnSync(process.execPath, [isolatedScript, '--check'], {
    encoding: 'utf8',
    env: { ...process.env, PLANNERS_MODULES_HOME: join(base, 'missing-home'), PLANNERS_MODULES_INSTALL_DIR: emptyInstall },
  });
  assert.equal(res.status, 1);
  assert.match(res.stdout, /npx skills add https:\/\/github\.com\/thePlannerIvan\/planners-fact-check --skill planners-fact-check/);
  assert.match(res.stdout, /PLANNERS_MODULES_HOME/);
});

test('rejects retired or unsupported module names and has zero auto-install logic', () => {
  for (const retired of ['planners-source-index', 'planners-report-kit', 'planners-review-core']) {
    assert.throws(() => resolveModule(retired), /不支持的公共模块/);
  }
  const source = readFileSync(RESOLVER_PATH, 'utf8');
  assert.equal(source.includes('git clone'), false);
  assert.equal(source.includes('PLANNERS_NO_AUTO_INSTALL'), false);

  const check = spawnSync(process.execPath, [RESOLVER_PATH, '--check'], { encoding: 'utf8' });
  assert.equal(check.status, 0);
  assert.match(check.stdout, /✓ planners-fact-check →/);
  assert.equal(check.stdout.includes('planners-source-index'), false);
});

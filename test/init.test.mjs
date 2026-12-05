import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { init } from '../bin/cli.mjs';

const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'cli.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nofake-init-'));
const read = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');

test('init installs every piece into an empty git project', () => {
  const dir = tmp();
  execFileSync('git', ['-C', dir, 'init', '-q']);
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { dev: 'vite' } }, null, 2));
  init(dir);
  for (const f of [
    'AGENTS.md', 'CLAUDE.md', '.gitignore',
    'scripts/no-fake/check.mjs', 'scripts/no-fake/claude-stop-hook.mjs', 'scripts/no-fake/setup-hooks.mjs',
    'scripts/no-fake/claude-guard-hook.mjs', 'scripts/no-fake/audit-ui.mjs',
    '.agents/workflows/fake-hunt.md', '.claude/agents/fake-hunter.md',
    '.agents/skills/no-fake-code/references/fake-hunter.md',
    '.agents/skills/no-fake-code/SKILL.md', '.agents/skills/no-fake-code/references/done-report.md',
    '.agents/workflows/build-real.md',
    '.claude/skills/no-fake-code/SKILL.md', '.claude/settings.json',
    '.githooks/pre-commit', '.github/workflows/no-fake.yml',
  ]) {
    assert.ok(fs.existsSync(path.join(dir, f)), `missing ${f}`);
  }
  const pkg = JSON.parse(read(dir, 'package.json'));
  assert.equal(pkg.scripts.dev, 'vite');
  assert.equal(pkg.scripts['check:fake'], 'node scripts/no-fake/check.mjs');
  assert.equal(pkg.scripts.prepare, 'node scripts/no-fake/setup-hooks.mjs');
  assert.match(read(dir, 'CLAUDE.md'), /^@AGENTS\.md$/m);
  assert.equal(execFileSync('git', ['-C', dir, 'config', 'core.hooksPath'], { encoding: 'utf8' }).trim(), '.githooks');
  const settings = JSON.parse(read(dir, '.claude/settings.json'));
  assert.match(settings.hooks.Stop[0].hooks[0].command, /claude-stop-hook\.mjs/);
  assert.match(settings.hooks.PreToolUse[0].hooks[0].command, /claude-guard-hook\.mjs/);
  assert.equal(pkg.scripts['audit:ui'], 'node scripts/no-fake/audit-ui.mjs');
  assert.match(read(dir, '.github/workflows/no-fake.yml'), /github:DoTienSy\/no-fake-code#v\d+\.\d+\.\d+ check/);
  if (process.platform !== 'win32') assert.ok(fs.statSync(path.join(dir, '.githooks/pre-commit')).mode & 0o111);
});

test('init keeps existing content and is idempotent', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# My project\n\nUse pnpm.\n');
  fs.mkdirSync(path.join(dir, '.claude'));
  fs.writeFileSync(path.join(dir, '.claude/settings.json'), JSON.stringify({ permissions: { allow: ['Bash(ls)'] } }));
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n');
  init(dir);
  const once = read(dir, 'AGENTS.md');
  assert.match(once, /^# My project\n\nUse pnpm\.\n\n<!-- no-fake-code:start -->/);
  const settings = JSON.parse(read(dir, '.claude/settings.json'));
  assert.deepEqual(settings.permissions.allow, ['Bash(ls)']);
  assert.match(read(dir, '.gitignore'), /node_modules\n\n# secrets and saved login sessions \(no-fake-code\)\n\.env\n\.env\.local\n\.auth\/\n/);

  const second = init(dir);
  assert.equal(read(dir, 'AGENTS.md'), once);
  assert.equal(JSON.parse(read(dir, '.claude/settings.json')).hooks.Stop.length, 1);
  assert.equal(JSON.parse(read(dir, '.claude/settings.json')).hooks.PreToolUse.length, 1);
  assert.ok(second.log.every((l) => l.status === 'unchanged' || l.status === 'skipped'), JSON.stringify(second.log));
});

test('init refreshes the marked block and never overwrites user-edited files without --force', () => {
  const dir = tmp();
  init(dir);
  fs.writeFileSync(path.join(dir, 'AGENTS.md'),
    read(dir, 'AGENTS.md').replace('No fake code (no-fake-code)', 'OLD') + '\n## Mine\nkeep me\n');
  fs.writeFileSync(path.join(dir, '.agents/workflows/build-real.md'), 'my custom workflow');
  const r = init(dir);
  assert.match(read(dir, 'AGENTS.md'), /No fake code \(no-fake-code\)/);
  assert.match(read(dir, 'AGENTS.md'), /## Mine\nkeep me/);
  assert.equal(read(dir, '.agents/workflows/build-real.md'), 'my custom workflow');
  assert.ok(r.log.some((l) => l.file === '.agents/workflows/build-real.md' && l.status === 'skipped'));
  init(dir, { force: true });
  assert.notEqual(read(dir, '.agents/workflows/build-real.md'), 'my custom workflow');
});

test('--dry-run writes nothing; --no-* flags skip parts', () => {
  const dir = tmp();
  init(dir, { dryRun: true });
  assert.deepEqual(fs.readdirSync(dir), []);
  init(dir, { noClaude: true, noCi: true, noGitHook: true, noAntigravity: true });
  assert.ok(fs.existsSync(path.join(dir, 'AGENTS.md')));
  for (const f of ['CLAUDE.md', '.claude', '.github', '.githooks', '.agents']) {
    assert.ok(!fs.existsSync(path.join(dir, f)), `${f} should not exist`);
  }
});

test('installed pre-commit hook blocks a commit with fake code and allows a clean one', () => {
  const dir = tmp();
  const g = (...a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8' });
  g('init', '-q');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  g('config', 'commit.gpgsign', 'false');
  init(dir);
  g('add', '.');
  assert.equal(g('commit', '-qm', 'kit').status, 0, 'installing the kit must be committable');
  fs.writeFileSync(path.join(dir, 'app.ts'), 'export const mockData = [1];\n');
  g('add', 'app.ts');
  const blocked = g('commit', '-qm', 'fake');
  assert.notEqual(blocked.status, 0);
  assert.match(blocked.stdout + blocked.stderr, /mock-data/);
  fs.writeFileSync(path.join(dir, 'app.ts'), 'export const items = await db.query("select * from items");\n');
  g('add', 'app.ts');
  assert.equal(g('commit', '-qm', 'real').status, 0);
});

test('Claude Code Stop hook blocks once, then lets the agent stop', () => {
  const dir = tmp();
  execFileSync('git', ['-C', dir, 'init', '-q']);
  init(dir);
  fs.writeFileSync(path.join(dir, 'page.tsx'), '<button onClick={() => {}}>Pay</button>\n');
  const hook = path.join(dir, 'scripts/no-fake/claude-stop-hook.mjs');
  const env = { ...process.env, CLAUDE_PROJECT_DIR: dir };
  const first = spawnSync('node', [hook], { input: JSON.stringify({ stop_hook_active: false }), env, encoding: 'utf8' });
  assert.equal(first.status, 2);
  assert.match(first.stderr, /empty-handler/);
  const again = spawnSync('node', [hook], { input: JSON.stringify({ stop_hook_active: true }), env, encoding: 'utf8' });
  assert.equal(again.status, 0);
});

test('CLI: help, version, check exit codes', () => {
  const run = (...a) => spawnSync('node', [cli, ...a], { encoding: 'utf8' });
  assert.match(run('--help').stdout, /no-fake-code/);
  assert.match(run('--version').stdout, /^\d+\.\d+\.\d+/);
  const fixtures = path.join(path.dirname(cli), '..', 'test', 'fixtures');
  assert.equal(run('check', path.join(fixtures, 'fake-app')).status, 1);
  assert.equal(run('check', path.join(fixtures, 'real-app')).status, 0);
  assert.equal(run('nope').status, 2);
});

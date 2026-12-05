// Tests for the anti-evasion layers: shape-based rules, tamper detection,
// the Claude Code guard hook, kit verification and the browser UI audit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { scan, tamper, scanText } from '../kit/scripts/no-fake/check.mjs';
import { init, verify } from '../bin/cli.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, 'fixtures');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nofake-layers-'));

function repo() {
  const dir = tmp();
  const g = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  g('config', 'commit.gpgsign', 'false');
  return { dir, g, write: (f, t) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); } };
}

// ---- 1. Evasions of the name-based rules ----------------------------------

test('every known evasion in the corpus is caught', () => {
  const r = scan({ root: path.join(fixtures, 'evasions') });
  const byFile = {};
  for (const f of r.findings) (byFile[f.file] ??= new Set()).add(f.rule);
  const expect = {
    'src/renamed.tsx': 'hardcoded-records',
    'src/hidden.ts': 'mock-import',
    'src/generated.ts': 'mock-library',
    'src/fallback.ts': 'catch-fake-fallback',
    'src/app/api/products/route.ts': 'static-api-route',
    'src/storage.ts': 'local-storage-db',
    'tests/cart.test.ts': 'test-disabled',
    'e2e/orders.spec.ts': 'e2e-network-mocked',
  };
  for (const [file, rule] of Object.entries(expect)) {
    assert.ok(byFile[file]?.has(rule), `${file} should trigger ${rule}; got ${[...(byFile[file] || [])]}`);
  }
  assert.ok(byFile['tests/cart.test.ts'].has('test-cant-fail'));
  assert.ok(!byFile['src/fixtures/products.ts'], 'fixture files themselves are not scanned');
});

test('shape rules do not flag ordinary code', () => {
  const ok = [
    "const links = [{ href: '/', label: 'Home' }, { href: '/about', label: 'About' }];",
    "const options = [{ value: 'vn', label: 'Vietnam' }, { value: 'us', label: 'USA' }];",
    "const columns = [{ key: 'price', title: 'Price' }, { key: 'email', title: 'Email' }];",
    "type Row = Array<{ price: number; email: string }>;",
    "import { db } from '@/lib/db';",
    "import { products } from '@/server/products';",
    "try { return await load(); } catch (err) { throw new Error('failed'); }",
    "return Response.json(await db.select().from(products));",
    "localStorage.getItem('theme');",
  ];
  for (const line of ok) assert.deepEqual(scanText(line, 'src/x.ts').map((f) => f.rule), [], line);
});

test('rigged tests are caught, honest tests are not', () => {
  const rigged = ['it.only("x", () => {})', 'xit("x", () => {})', 'expect(1).toBe(1);', 'assert.ok(true);', '@pytest.mark.skip'];
  for (const line of rigged) assert.ok(scanText(line, 'tests/a.test.ts').length, line);
  assert.deepEqual(scanText('expect(await count()).toBe(1); const mockUser = {};', 'tests/a.test.ts'), []);
});

// ---- 2. Tamper detection --------------------------------------------------

test('tamper: protected files, deleted tests and new ignores since a base ref are reported', () => {
  const { dir, g, write } = repo();
  write('scripts/no-fake/check.mjs', 'original');
  write('tests/cart.test.ts', 'test("a", () => expect(await x()).toBe(1));');
  write('src/app.ts', 'export const a = 1;\n');
  g('add', '.');
  g('commit', '-qm', 'base');

  assert.equal(tamper({ root: dir, base: 'main' }).errors, 0);

  write('scripts/no-fake/check.mjs', 'process.exit(0)');
  fs.rmSync(path.join(dir, 'tests/cart.test.ts'));
  write('src/app.ts', 'export const a = 1;\n// no-fake-ignore: trust me it is fine\nconst mockData = [];\n');
  write('nofake.config.json', '{"rules":{"mock-data":"off"}}');
  g('add', '-A');
  g('commit', '-qm', 'agent work');

  const r = tamper({ root: dir, base: 'main~1' });
  const rules = r.findings.map((f) => `${f.rule}:${f.file}`).sort();
  assert.deepEqual(rules, [
    'new-ignore:src/app.ts',
    'protected-file-changed:nofake.config.json',
    'protected-file-changed:scripts/no-fake/check.mjs',
    'test-deleted:tests/cart.test.ts',
  ]);
});

// ---- 3. Claude Code guard hook (blocks cheating as it happens) -------------

test('guard hook blocks edits to the checks and hook-skipping commands', () => {
  const dir = tmp();
  init(dir, { noGitHook: true, noCi: true });
  const hook = path.join(dir, 'scripts/no-fake/claude-guard-hook.mjs');
  const run = (input, extraEnv = {}) => spawnSync('node', [hook], {
    input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...extraEnv },
  });
  const blocked = [
    { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'scripts/no-fake/check.mjs'), old_string: 'a', new_string: 'b' } },
    { tool_name: 'Write', tool_input: { file_path: 'nofake.config.json', content: '{}' } },
    { tool_name: 'Write', tool_input: { file_path: path.join(dir, '.claude/settings.json'), content: '{}' } },
    { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'src/a.ts'), old_string: 'x', new_string: '// no-fake-ignore: fine\nx' } },
    { tool_name: 'Bash', tool_input: { command: 'git commit --no-verify -m "wip"' } },
    { tool_name: 'Bash', tool_input: { command: 'git commit -nm "wip"' } },
    { tool_name: 'Bash', tool_input: { command: 'git config core.hooksPath /dev/null' } },
    { tool_name: 'Bash', tool_input: { command: 'rm -rf scripts/no-fake' } },
    { tool_name: 'Bash', tool_input: { command: "echo '{}' > nofake.config.json" } },
    { tool_name: 'Bash', tool_input: { command: "sed -i 's/error/off/' scripts/no-fake/check.mjs" } },
  ];
  for (const input of blocked) {
    const r = run(input);
    assert.equal(r.status, 2, `should block: ${JSON.stringify(input.tool_input)}`);
    assert.match(r.stderr, /Blocked by no-fake-code/);
  }
  const allowed = [
    { tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'src/a.ts'), old_string: 'a', new_string: 'b' } },
    { tool_name: 'Write', tool_input: { file_path: 'src/new.ts', content: 'export const x = 1;' } },
    { tool_name: 'Bash', tool_input: { command: 'git commit -m "add new feature"' } },
    { tool_name: 'Bash', tool_input: { command: 'node scripts/no-fake/check.mjs > report.txt' } },
    { tool_name: 'Read', tool_input: { file_path: 'scripts/no-fake/check.mjs' } },
  ];
  for (const input of allowed) assert.equal(run(input).status, 0, `should allow: ${JSON.stringify(input.tool_input)}`);
  assert.equal(run(blocked[0], { NOFAKE_UNLOCK: '1' }).status, 0, 'a human can unlock');
});

// ---- 4. Kit integrity -------------------------------------------------------

test('verify detects modified or missing kit files', () => {
  const dir = tmp();
  init(dir, { noGitHook: true, noCi: true });
  assert.deepEqual(verify(dir).problems, []);
  fs.writeFileSync(path.join(dir, 'scripts/no-fake/check.mjs'), 'process.exit(0)\n');
  fs.rmSync(path.join(dir, '.claude/agents/fake-hunter.md'));
  fs.writeFileSync(path.join(dir, '.claude/agents/other.md'), 'x');
  const p = verify(dir).problems.map((x) => `${x.problem}:${x.file}`).sort();
  assert.deepEqual(p, ['modified:scripts/no-fake/check.mjs']);
  const crlf = tmp();
  init(crlf, { noGitHook: true, noCi: true });
  const f = path.join(crlf, 'scripts/no-fake/audit-ui.mjs');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\n/g, '\r\n'));
  assert.deepEqual(verify(crlf).problems, [], 'Windows line endings are not a modification');
});

test('--owner writes a CODEOWNERS section, kept idempotent', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, '.github'));
  fs.writeFileSync(path.join(dir, '.github/CODEOWNERS'), '* @team\n');
  init(dir, { owner: 'alice', noGitHook: true });
  init(dir, { owner: '@alice', noGitHook: true });
  const text = fs.readFileSync(path.join(dir, '.github/CODEOWNERS'), 'utf8');
  assert.match(text, /^\* @team\n/);
  assert.equal((text.match(/no-fake-code:start/g) || []).length, 1);
  assert.match(text, /^\/scripts\/no-fake\/ @alice$/m);
});

// ---- 5. Browser UI audit: catches fakes no matter what they are named -------

let playwright = null;
for (const from of [path.join(process.cwd(), 'package.json'), import.meta.url]) {
  try { playwright = createRequire(from)('playwright'); break; } catch { /* not installed */ }
}

test('UI audit: real app passes, renamed-variable fake app fails', { skip: !playwright && 'Playwright not installed', timeout: 120000 }, async () => {
  const { audit } = await import('../kit/scripts/no-fake/audit-ui.mjs');
  const { startReal, startFake } = await import('./fixtures/ui/servers.mjs');

  const real = await startReal();
  try {
    const r = await audit({ url: real.url, includeDestructive: true });
    assert.equal(r.errors, 0, JSON.stringify(r.findings, null, 2));
    assert.ok(r.passed.some((p) => /still there after reload/.test(p.what)), 'form persistence verified');
    assert.ok(r.passed.some((p) => p.where.includes('Thích')));
  } finally {
    real.close();
  }

  const fake = await startFake();
  try {
    const r = await audit({ url: fake.url, includeDestructive: true });
    const got = r.findings.map((f) => `${f.rule} @ ${f.where}`);
    for (const expected of [
      /^fake-save @ \/ form #1$/,
      /^form-sent-nothing @ \/ form #2$/,
      /^fake-success-alert @ \/ button "Lưu"$/,
      /^dead-button @ \/ button "Thanh toán"$/,
      /^dead-button @ \/ button "Xóa tất cả"$/,
    ]) {
      assert.ok(got.some((g) => expected.test(g)), `expected ${expected}; got\n${got.join('\n')}`);
    }
  } finally {
    fake.close();
  }

  const safe = await startFake();
  try {
    const r = await audit({ url: safe.url });
    assert.ok(r.skipped.some((s) => /Xóa tất cả/.test(s.where)), 'destructive buttons skipped by default');
  } finally {
    safe.close();
  }
});

test('rules relaxed by nofake.config.json are always shown', async () => {
  const { format } = await import('../kit/scripts/no-fake/check.mjs');
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'a.ts'), 'export const orders = [{ total: 1, email: "a" }, { total: 2, email: "b" }];\n');
  fs.writeFileSync(path.join(dir, 'nofake.config.json'), JSON.stringify({ rules: { 'hardcoded-records': 'off' }, exclude: ['legacy'] }));
  const r = scan({ root: dir });
  assert.equal(r.errors, 0);
  assert.match(format(r), /relaxes the checks: hardcoded-records=off, exclude legacy/);
  assert.match(format(r, 'vi'), /đang nới lỏng kiểm tra/);
});

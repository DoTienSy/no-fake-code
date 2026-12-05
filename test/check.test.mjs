import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scan, scanText, run } from '../kit/scripts/no-fake/check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, 'fixtures');
const rules = (r) => r.findings.filter((f) => !f.ignored).map((f) => f.rule);

test('fake app: every typical fake pattern is caught', () => {
  const r = scan({ root: path.join(fixtures, 'fake-app') });
  const found = new Set(rules(r));
  for (const id of [
    'mock-data', 'lorem-ipsum', 'placeholder-secret', 'fake-latency', 'resolved-literal',
    'random-data', 'todo-marker', 'empty-handler', 'log-only-handler', 'alert-call',
    'not-implemented', 'ignore-needs-reason',
  ]) {
    assert.ok(found.has(id), `expected rule ${id} to fire; got ${[...found].join(', ')}`);
  }
  assert.ok(r.errors > 0);
});

test('fake app: ignore comment with a reason silences one line, without a reason it does not', () => {
  const r = scan({ root: path.join(fixtures, 'fake-app') });
  const inIgnored = r.findings.filter((f) => f.file === 'src/ignored.ts');
  assert.ok(inIgnored.some((f) => f.rule === 'mock-data' && f.ignored && f.snippet.includes('DUMMY_DATA')));
  assert.ok(inIgnored.some((f) => f.rule === 'mock-data' && !f.ignored && f.snippet.includes('fakeUsers')));
  assert.equal(r.ignored, 1);
});

test('real app: no findings; seed files skipped, honest tests may use mocks', () => {
  const r = scan({ root: path.join(fixtures, 'real-app') });
  assert.deepEqual(r.findings, []);
  assert.equal(r.filesScanned, 2); // app file + test file (seed skipped)
});

test('legitimate code is not flagged', () => {
  const ok = [
    '<input placeholder="you@example.com" />',
    'const users = await db.select().from(usersTable);',
    'window.dispatchEvent(new Event("x"));',
    'await new Promise((r) => setTimeout(r, backoffMs)); // retry backoff',
    'const todoList = await api.get("/todos");',
    'element.alertLevel = 3;',
    'const id = crypto.randomUUID();',
  ];
  for (const line of ok) {
    assert.deepEqual(scanText(line, 'x.ts').map((f) => f.rule), [], line);
  }
});

test('secrets are caught', () => {
  const lines = [
    'const stripe = new Stripe("sk_live_abcdefghijklmnop");',
    'const key = "AKIAABCDEFGHIJKLMNOP";',
    'const token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";',
  ];
  for (const line of lines) {
    assert.deepEqual(scanText(line, 'x.ts').map((f) => f.rule), ['hardcoded-secret'], line);
  }
});

test('config: rules can be turned off or downgraded, paths excluded', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nofake-'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'legacy'));
  fs.writeFileSync(path.join(dir, 'src/a.ts'), '// TODO later\nalert("hi")\n');
  fs.writeFileSync(path.join(dir, 'legacy/b.ts'), 'const mockData = [];\n');
  fs.writeFileSync(path.join(dir, 'nofake.config.json'), JSON.stringify({
    exclude: ['legacy'], rules: { 'todo-marker': 'warn', 'alert-call': 'off' },
  }));
  const r = scan({ root: dir });
  assert.equal(r.errors, 0);
  assert.equal(r.warnings, 1);
  assert.deepEqual(rules(r), ['todo-marker']);
});

function gitRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nofake-git-'));
  const g = (...a) => execFileSync('git', ['-C', dir, ...a], { stdio: 'ignore' });
  g('init', '-q');
  g('config', 'user.email', 't@t');
  g('config', 'user.name', 't');
  g('config', 'commit.gpgsign', 'false');
  return { dir, g };
}

test('--changed only looks at changed and untracked files', () => {
  const { dir, g } = gitRepo();
  fs.writeFileSync(path.join(dir, 'old.ts'), '// TODO pre-existing\n');
  g('add', '.');
  g('commit', '-qm', 'init');
  fs.writeFileSync(path.join(dir, 'new.ts'), 'const mockData = [];\n');
  const r = scan({ root: dir, mode: 'changed' });
  assert.deepEqual(r.findings.map((f) => f.file), ['new.ts']);
  const all = scan({ root: dir, mode: 'all' });
  assert.equal(all.errors, 2);
});

test('--staged reads the staged content, and committed .env files are flagged', () => {
  const { dir, g } = gitRepo();
  fs.writeFileSync(path.join(dir, 'a.ts'), 'const fakeData = [];\n');
  g('add', 'a.ts');
  fs.writeFileSync(path.join(dir, 'a.ts'), 'export const ok = 1;\n'); // unstaged fix
  fs.writeFileSync(path.join(dir, '.env'), 'KEY=1\n');
  g('add', '.env');
  const r = scan({ root: dir, mode: 'staged' });
  assert.deepEqual(rules(r).sort(), ['env-committed', 'mock-data']);
});

test('exit codes', () => {
  const log = console.log;
  console.log = () => {};
  try {
    assert.equal(run([path.join(fixtures, 'fake-app')]), 1);
    assert.equal(run([path.join(fixtures, 'real-app')]), 0);
    assert.equal(run(['--bogus']), 2);
  } finally {
    console.log = log;
  }
});

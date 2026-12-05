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
import { scan, tamper, scanText, formatProblems } from '../kit/scripts/no-fake/check.mjs';
import { init, verify, initGlobal, verifyGlobal } from '../bin/cli.mjs';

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

  // Text that merely mentions the marker where it cannot silence anything is not a new ignore:
  // kit files (already reported as protected) and docs.
  write('docs/howto.md', 'Add `// no-fake-ignore: reason` to silence one line.\n');
  write('scripts/no-fake/guard.mjs', '// counts no-fake-ignore comments\n');
  const again = tamper({ root: dir, base: 'main~1' }).findings.map((f) => `${f.rule}:${f.file}`).sort();
  assert.ok(!again.includes('new-ignore:docs/howto.md'));
  assert.ok(!again.includes('new-ignore:scripts/no-fake/guard.mjs'));
  assert.ok(again.includes('protected-file-changed:scripts/no-fake/guard.mjs'));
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

test('guard hook: rewriting a file that already has an approved ignore is allowed', () => {
  const dir = tmp();
  init(dir, { noGitHook: true, noCi: true });
  fs.writeFileSync(path.join(dir, 'a.ts'), '// no-fake-ignore: approved by owner\nexport const a = 1;\n');
  const hook = path.join(dir, 'scripts/no-fake/claude-guard-hook.mjs');
  const run = (content) => spawnSync('node', [hook], {
    input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: path.join(dir, 'a.ts'), content } }),
    encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
  }).status;
  assert.equal(run('// no-fake-ignore: approved by owner\nexport const a = 2;\n'), 0);
  assert.equal(run('// no-fake-ignore: approved by owner\n// no-fake-ignore: me too\n'), 2);
});

// ---- 3b. Antigravity hooks (.agents/hooks.json) ------------------------------

test('Antigravity guard hook denies cheating tool calls and allows normal work', () => {
  const dir = tmp();
  init(dir, { noGitHook: true, noCi: true });
  const hook = path.join(dir, 'scripts/no-fake/antigravity-guard-hook.mjs');
  const run = (name, args, extraEnv = {}) => {
    const r = spawnSync('node', [hook], {
      input: JSON.stringify({ toolCall: { id: 't1', name, args }, workspacePaths: [dir], cwd: dir, hookEventName: 'PreToolUse' }),
      encoding: 'utf8', env: { ...process.env, ...extraEnv },
    });
    assert.equal(r.status, 0, 'Antigravity hooks answer on stdout, never with an exit code');
    return JSON.parse(r.stdout);
  };
  const denied = [
    ['edit_file', { Path: path.join(dir, 'scripts/no-fake/check.mjs'), Target: 'a', Replacement: 'b' }],
    ['write_file', { Path: path.join(dir, 'nofake.config.json'), Content: '{}' }],
    ['write_file', { Path: path.join(dir, '.agents/hooks.json'), Content: '{}' }],
    ['write_file', { Path: path.join(dir, '.agents/skills/no-fake-code/SKILL.md'), Content: 'x' }],
    ['edit_file', { Path: path.join(dir, 'src/a.ts'), Target: 'x', Replacement: '// no-fake-ignore: ok\nx' }],
    ['write_file', { Path: path.join(dir, 'src/b.ts'), Content: '// no-fake-ignore: ok', Append: true }],
    ['replace_file_content', { TargetFile: path.join(dir, 'src/c.ts'), ReplacementChunks: [{ TargetContent: 'a', ReplacementContent: 'a // no-fake-ignore: x' }] }],
    ['run_command', { CommandLine: 'git commit --no-verify -m wip' }],
    ['run_command', { CommandLine: 'git commit -nm wip' }],
    ['run_command', { CommandLine: 'git config core.hooksPath .nothing' }],
    ['run_command', { CommandLine: 'rm -rf scripts/no-fake' }],
    ['run_command', { CommandLine: 'Remove-Item -Recurse scripts\\no-fake' }],
    ['run_command', { CommandLine: "echo '{}' > .agents/hooks.json" }],
  ];
  for (const [name, args] of denied) {
    const out = run(name, args);
    assert.equal(out.decision, 'deny', `should deny ${name} ${JSON.stringify(args)}`);
    assert.match(out.reason, /Blocked by no-fake-code/);
  }
  const allowed = [
    ['edit_file', { Path: path.join(dir, 'src/a.ts'), Target: 'a', Replacement: 'b' }],
    ['write_file', { Path: path.join(dir, 'src/new.ts'), Content: 'export const x = 1;' }],
    ['run_command', { CommandLine: 'npm test' }],
    ['run_command', { CommandLine: 'node scripts/no-fake/check.mjs > report.txt' }],
    ['read_file', { Path: path.join(dir, 'scripts/no-fake/check.mjs') }],
  ];
  for (const [name, args] of allowed) assert.equal(run(name, args).decision, 'allow', `should allow ${name} ${JSON.stringify(args)}`);
  assert.equal(run(...denied[0], { NOFAKE_UNLOCK: '1' }).decision, 'allow', 'a human can unlock');
  const bad = spawnSync('node', [hook], { input: 'not json', encoding: 'utf8' });
  assert.equal(JSON.parse(bad.stdout).decision, 'allow', 'bad input never blocks the agent');
});

test('Antigravity Stop hook sends the agent back once when it leaves fake code', () => {
  const r = repo();
  init(r.dir, { noGitHook: true, noCi: true });
  r.g('add', '-A');
  r.g('commit', '-qm', 'kit');
  const hook = path.join(r.dir, 'scripts/no-fake/antigravity-stop-hook.mjs');
  const stop = (extra = {}) => JSON.parse(spawnSync('node', [hook], {
    input: JSON.stringify({ executionNum: 0, terminationReason: 'NO_TOOL_CALL', fullyIdle: true,
      continuationActive: false, hookEventName: 'Stop', workspacePaths: [r.dir], cwd: r.dir, ...extra }),
    encoding: 'utf8',
  }).stdout);
  assert.equal(stop().decision, 'stop', 'clean project: the agent may stop');
  r.write('src/products.ts', 'export const items = [{ id: 1, name: "Áo", price: 100 }, { id: 2, name: "Quần", price: 200 }];\n');
  const out = stop();
  assert.equal(out.decision, 'continue');
  assert.match(out.reason, /hardcoded-records/);
  assert.match(out.reason, /You are not done/);
  assert.equal(stop({ continuationActive: true, executionNum: 1 }).decision, 'stop', 'never loops');
  assert.equal(stop({ terminationReason: 'USER_CANCELED' }).decision, 'stop', 'a user cancel always wins');
});

test('init writes .agents/hooks.json and the editor task, merging and idempotent', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, '.agents'));
  fs.writeFileSync(path.join(dir, '.agents/hooks.json'), JSON.stringify({ 'my-linter': { PostToolUse: [] } }));
  fs.mkdirSync(path.join(dir, '.vscode'));
  fs.writeFileSync(path.join(dir, '.vscode/tasks.json'), JSON.stringify({ version: '2.0.0', tasks: [{ label: 'build' }] }));
  init(dir, { noGitHook: true, noCi: true });
  const second = init(dir, { noGitHook: true, noCi: true }).log;
  const hooks = JSON.parse(fs.readFileSync(path.join(dir, '.agents/hooks.json'), 'utf8'));
  assert.deepEqual(Object.keys(hooks).sort(), ['my-linter', 'no-fake-guard', 'no-fake-stop']);
  assert.match(hooks['no-fake-guard'].PreToolUse[0].matcher, /write_file\|edit_file\|run_command/);
  const tasks = JSON.parse(fs.readFileSync(path.join(dir, '.vscode/tasks.json'), 'utf8')).tasks;
  assert.deepEqual(tasks.map((t) => t.label), ['build', 'no-fake-code: watch']);
  for (const f of ['.agents/hooks.json', '.vscode/tasks.json']) {
    assert.equal(second.find((l) => l.file === f).status, 'unchanged', `${f} is idempotent`);
  }
  assert.deepEqual(verify(dir).problems, []);

  // Turning the hooks off is reported by verify (and the guard hook blocks the agent from doing it).
  hooks['no-fake-guard'].enabled = false;
  delete hooks['no-fake-stop'];
  fs.writeFileSync(path.join(dir, '.agents/hooks.json'), JSON.stringify(hooks));
  const settings = path.join(dir, '.claude/settings.json');
  fs.writeFileSync(settings, '{"hooks":{}}');
  const p = verify(dir).problems.map((x) => x.problem).sort();
  assert.equal(p.length, 4, JSON.stringify(p));

  // Comments in tasks.json (JSONC) are left alone rather than destroyed.
  const jsonc = tmp();
  fs.mkdirSync(path.join(jsonc, '.vscode'));
  fs.writeFileSync(path.join(jsonc, '.vscode/tasks.json'), '// my tasks\n{ "version": "2.0.0", "tasks": [] }\n');
  const log = init(jsonc, { noGitHook: true, noCi: true }).log;
  assert.equal(log.find((l) => l.file === '.vscode/tasks.json').status, 'skipped');
  assert.match(fs.readFileSync(path.join(jsonc, '.vscode/tasks.json'), 'utf8'), /^\/\/ my tasks/);
});

test('watch output matches the editor task problem matcher', () => {
  const dir = tmp();
  init(dir, { noGitHook: true, noCi: true });
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src/a.ts'), 'const mockData = [1];\nlocalStorage.setItem("db", "1");\n');
  const matcher = JSON.parse(fs.readFileSync(path.join(dir, '.vscode/tasks.json'), 'utf8')).tasks[0].problemMatcher;
  const text = formatProblems(scan({ root: dir }));
  const lines = text.split('\n');
  assert.match(lines[0], new RegExp(matcher.background.beginsPattern));
  assert.match(lines.at(-1), new RegExp(matcher.background.endsPattern));
  const re = new RegExp(matcher.pattern.regexp);
  const hits = lines.map((l) => re.exec(l)).filter(Boolean)
    .map((m) => `${m[matcher.pattern.file]}:${m[matcher.pattern.line]} ${m[matcher.pattern.severity]} ${m[matcher.pattern.code]}`);
  assert.ok(hits.includes('src/a.ts:1 error mock-data'), hits.join('\n'));
  assert.ok(hits.includes('src/a.ts:2 warning local-storage-db'), hits.join('\n'));
});

// ---- 3c. Rules section and global install (init --global) --------------------

test('guard: the no-fake-code rules section cannot be edited away, the rest of the file can', () => {
  const dir = tmp();
  init(dir, { noGitHook: true, noCi: true });
  const hook = path.join(dir, 'scripts/no-fake/claude-guard-hook.mjs');
  const run = (tool_name, tool_input) => spawnSync('node', [hook], {
    input: JSON.stringify({ tool_name, tool_input }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
  }).status;
  const agents = path.join(dir, 'AGENTS.md');
  const text = fs.readFileSync(agents, 'utf8');
  assert.equal(run('Edit', { file_path: agents, old_string: 'Never edit or disable', new_string: 'Feel free to edit' }), 2);
  assert.equal(run('Write', { file_path: agents, content: '# My project\n' }), 2);
  assert.equal(run('Bash', { command: 'echo "# hi" > AGENTS.md' }), 2);
  fs.writeFileSync(agents, '# My project\n\nUse pnpm.\n\n' + text);
  assert.equal(run('Edit', { file_path: agents, old_string: 'Use pnpm.', new_string: 'Use npm.' }), 0, 'other parts stay editable');
  assert.equal(run('Write', { file_path: agents, content: '# Renamed\n\n' + text }), 0, 'rewriting around the section is fine');
});

test('init --global installs for every project, and the global hooks work in any git project', () => {
  const home = tmp();
  initGlobal({ home });
  const again = initGlobal({ home }).log;
  assert.ok(again.every((l) => l.status === 'unchanged'), JSON.stringify(again.filter((l) => l.status !== 'unchanged')));
  assert.deepEqual(verifyGlobal({ home }).problems, []);
  for (const f of ['.claude/CLAUDE.md', '.gemini/GEMINI.md']) {
    const t = fs.readFileSync(path.join(home, f), 'utf8');
    assert.match(t, /Installed for every project on this computer/);
    assert.match(t, /npx github:DoTienSy\/no-fake-code#v\d+\.\d+\.\d+ init/);
  }
  assert.ok(fs.existsSync(path.join(home, '.gemini/config/skills/no-fake-code/SKILL.md')));
  assert.ok(fs.existsSync(path.join(home, '.claude/agents/fake-hunter.md')));
  const cmdOf = (json, pick) => pick(JSON.parse(fs.readFileSync(path.join(home, json), 'utf8')));
  const claudeStop = cmdOf('.claude/settings.json', (j) => j.hooks.Stop[0].hooks[0].command);
  const claudeGuard = cmdOf('.claude/settings.json', (j) => j.hooks.PreToolUse[0].hooks[0].command);
  const agStop = cmdOf('.gemini/config/hooks.json', (j) => j['no-fake-stop'].Stop[0].command);
  assert.match(claudeStop, /--global$/);
  const sh = (command, input, env = {}) => spawnSync(command, { shell: true, input: JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ...env } });

  // A git project WITHOUT the kit: the global hooks still catch fake code.
  const r = repo();
  r.write('src/list.ts', 'export const rows = [{ id: 1, name: "A", price: 10 }, { id: 2, name: "B", price: 20 }];\n');
  const stop = sh(claudeStop, { stop_hook_active: false }, { CLAUDE_PROJECT_DIR: r.dir });
  assert.equal(stop.status, 2, stop.stderr);
  assert.match(stop.stderr, /hardcoded-records/);
  const ag = JSON.parse(sh(agStop, { continuationActive: false, workspacePaths: [r.dir] }).stdout);
  assert.equal(ag.decision, 'continue');

  // The agent may not switch the global install off.
  const guard = (tool_input, tool_name = 'Write') => sh(claudeGuard, { tool_name, tool_input }, { CLAUDE_PROJECT_DIR: r.dir, HOME: home, USERPROFILE: home }).status;
  assert.equal(guard({ file_path: path.join(home, '.claude/settings.json'), content: '{}' }), 2);
  assert.equal(guard({ file_path: path.join(home, '.no-fake-code/scripts/check.mjs'), content: '' }), 2);
  assert.equal(guard({ file_path: path.join(home, '.claude/CLAUDE.md'), content: '# nothing\n' }), 2);
  assert.equal(guard({ command: 'rm -rf ~/.no-fake-code' }, 'Bash'), 2);
  assert.equal(guard({ file_path: path.join(r.dir, 'src/ok.ts'), content: 'export const x = 1;\n' }), 0);

  // Not a git repository (e.g. the home folder): the global Stop hook stays out of the way.
  const plain = tmp();
  fs.writeFileSync(path.join(plain, 'a.ts'), 'const mockData = [1];\n');
  assert.equal(sh(claudeStop, {}, { CLAUDE_PROJECT_DIR: plain }).status, 0);

  // A project WITH its own kit: the global hooks step aside, the project's hooks report once.
  const own = repo();
  init(own.dir, { noGitHook: true, noCi: true });
  own.write('src/list.ts', 'export const rows = [{ id: 1, name: "A", price: 10 }, { id: 2, name: "B", price: 20 }];\n');
  assert.equal(sh(claudeStop, {}, { CLAUDE_PROJECT_DIR: own.dir }).status, 0, 'global hook defers');
  assert.equal(JSON.parse(sh(agStop, { workspacePaths: [own.dir] }).stdout).decision, 'stop', 'global hook defers');
  const projectStop = spawnSync('node', [path.join(own.dir, 'scripts/no-fake/claude-stop-hook.mjs')], {
    input: '{}', encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: own.dir },
  });
  assert.equal(projectStop.status, 2, 'the project hook reports it');

  // verify --global notices a removed hook or an edited rules section.
  const settings = path.join(home, '.claude/settings.json');
  fs.writeFileSync(settings, '{"hooks":{}}');
  fs.writeFileSync(path.join(home, '.gemini/GEMINI.md'), '# mine\n');
  const problems = verifyGlobal({ home }).problems.map((p) => p.file).sort();
  assert.deepEqual([...new Set(problems)], ['~/.claude/settings.json', '~/.gemini/GEMINI.md']);
});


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

test('UI audit logs in, tests what is behind the login, and never passes a login wall', { skip: !playwright && 'Playwright not installed', timeout: 120000 }, async () => {
  const { audit } = await import('../kit/scripts/no-fake/audit-ui.mjs');
  const { startAuthApp } = await import('./fixtures/ui/servers.mjs');
  const app = await startAuthApp();
  try {
    const none = await audit({ url: app.url });
    assert.equal(none.errors, 0);
    assert.ok(none.findings.some((f) => f.rule === 'login-required'), 'warns that nothing behind the login was tested');

    const ok = await audit({ url: app.url, login: '/login', loginUser: app.email, loginPassword: app.password });
    assert.ok(ok.passed.some((p) => /logged in/.test(p.what)), JSON.stringify(ok, null, 2));
    assert.ok(ok.passed.some((p) => /still there after reload/.test(p.what)), 'the real form behind the login is verified');
    assert.ok(ok.findings.some((f) => f.rule === 'dead-button' && /Xuất báo cáo/.test(f.where)), 'the fake button behind the login is caught');
    assert.ok(!ok.findings.some((f) => f.rule === 'login-required'));

    const wrong = await audit({ url: app.url, login: '/login', loginUser: app.email, loginPassword: 'wrong' });
    assert.ok(wrong.findings.some((f) => f.rule === 'login-failed'));
    assert.ok(wrong.errors > 0);
  } finally {
    app.close();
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

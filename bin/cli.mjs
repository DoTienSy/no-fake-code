#!/usr/bin/env node
// no-fake-code CLI — installs the kit into a project and runs the checker.
//   npx github:DoTienSy/no-fake-code init [dir]
//   npx github:DoTienSy/no-fake-code check [dir]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { run as runCheck, VERSION } from '../kit/scripts/no-fake/check.mjs';

const KIT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'kit');
const START = '<!-- no-fake-code:start -->';
const END = '<!-- no-fake-code:end -->';
const HOOK_MARK = 'claude-stop-hook.mjs';
const GUARD_MARK = 'claude-guard-hook.mjs';
const PIN = /github:DoTienSy\/no-fake-code#v\d+\.\d+\.\d+/g;
const OWNED_SCRIPTS = [
  'check.mjs', 'guard.mjs', 'audit-ui.mjs', 'setup-hooks.mjs',
  'claude-stop-hook.mjs', 'claude-guard-hook.mjs', 'antigravity-guard-hook.mjs', 'antigravity-stop-hook.mjs',
];
// Antigravity hooks (.agents/hooks.json), per antigravity.google/docs/hooks.
const agHooks = (cmd) => ({
  'no-fake-guard': {
    PreToolUse: [{
      matcher: 'write_file|edit_file|run_command|write_to_file|replace_file_content|multi_replace_file_content',
      hooks: [{ type: 'command', command: cmd('antigravity-guard-hook.mjs'), timeout: 30 }],
    }],
  },
  'no-fake-stop': {
    Stop: [{ type: 'command', command: cmd('antigravity-stop-hook.mjs'), timeout: 60 }],
  },
});
const AG_HOOKS = agHooks((script) => `node scripts/no-fake/${script}`);
// init --global: one copy of the scripts in the home folder, used by every project.
const GLOBAL_DIR = '.no-fake-code';
const globalScript = (home, script) => path.join(home, GLOBAL_DIR, 'scripts', script).replace(/\\/g, '/');
const globalCmd = (home) => (script) => `node "${globalScript(home, script)}" --global`;
// Editor task: re-checks on every save and fills the Problems panel (VS Code, Antigravity IDE, Cursor, Windsurf).
const WATCH_TASK_LABEL = 'no-fake-code: watch';
const WATCH_TASK = {
  label: WATCH_TASK_LABEL,
  type: 'shell',
  command: 'node',
  args: ['scripts/no-fake/check.mjs', '--watch'],
  isBackground: true,
  runOptions: { runOn: 'folderOpen' },
  presentation: { reveal: 'never', panel: 'dedicated', showReuseMessage: false },
  problemMatcher: {
    owner: 'no-fake-code',
    source: 'no-fake-code',
    fileLocation: ['relative', '${workspaceFolder}'],
    pattern: {
      regexp: '^(.+?):(\\d+):(\\d+): (error|warning) \\[([\\w-]+)\\] (.*)$',
      file: 1, line: 2, column: 3, severity: 4, code: 5, message: 6,
    },
    background: { activatesOnStart: true, beginsPattern: '^no-fake-code: scanned', endsPattern: '^no-fake-code: done' },
  },
};
const CODEOWNERS_PATHS = [
  '/scripts/no-fake/', '/nofake.config.json', '/.githooks/', '/.github/workflows/no-fake.yml',
  '/.github/CODEOWNERS', '/.claude/settings.json', '/.claude/agents/fake-hunter.md', '/.agents/hooks.json',
  '/.claude/skills/no-fake-code/', '/.agents/skills/no-fake-code/', '/AGENTS.md', '/CLAUDE.md',
];

const HELP = `no-fake-code ${VERSION} — stop AI coding agents from writing fake buttons, mock data and placeholder code.

Usage:
  npx github:DoTienSy/no-fake-code init [dir] [options]   install the kit into a project
  npx github:DoTienSy/no-fake-code check [dir] [options]  scan a project for fake code
  npx github:DoTienSy/no-fake-code verify [dir]           check the installed kit files were not modified
  npx github:DoTienSy/no-fake-code init --global          install for EVERY project on this computer
                                                          (Claude Code + Antigravity rules, skill, hooks)
  npx github:DoTienSy/no-fake-code verify --global        check the computer-wide install

init options:
  --dry-run          show what would change, write nothing
  --force            overwrite files you may have edited (workflow, CI, git hook)
  --no-antigravity   skip .agents/ (Antigravity skill + /build-real workflow)
  --no-claude        skip CLAUDE.md, .claude/skills and the Claude Code Stop hook
  --no-git-hook      skip the pre-commit hook
  --no-ci            skip the GitHub Actions workflow
  --no-editor-task   skip the .vscode/tasks.json live check
  --owner @name      add a CODEOWNERS section so changes to the checks need @name's review
  --global           install into your home folder for every project (not into one project)
  --home <dir>       with --global: use this folder instead of your home folder

check options:
  --changed | --staged | --tamper <ref> | --watch | --json | --lang vi   (see: check --help)

UI audit (needs Playwright), after init:
  node scripts/no-fake/audit-ui.mjs --url http://localhost:3000
`;

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

// File writers relative to one root folder (a project, or the home folder with --global).
function writers(root, opts) {
  const log = [];
  const note = (status, file, extra = '') => log.push({ status, file, extra });

  const write = (rel, content, mode) => {
    if (opts.dryRun) return;
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    if (mode) fs.chmodSync(abs, mode);
  };

  // Files the kit owns: always kept up to date (this is how upgrades work).
  const syncOwned = (rel, content, mode) => {
    const abs = path.join(root, rel);
    if (fs.existsSync(abs)) {
      if (read(abs) === content) return note('unchanged', rel);
      write(rel, content, mode);
      return note('updated', rel);
    }
    write(rel, content, mode);
    note('created', rel);
  };

  // Files the user may customise: never overwritten unless --force.
  const createOnce = (rel, content, mode) => {
    const abs = path.join(root, rel);
    if (fs.existsSync(abs)) {
      if (read(abs) === content) return note('unchanged', rel);
      if (!opts.force) return note('skipped', rel, 'already exists (use --force to overwrite)');
      write(rel, content, mode);
      return note('updated', rel);
    }
    write(rel, content, mode);
    note('created', rel);
  };

  // Marked block inside a shared file (AGENTS.md, CLAUDE.md): replaced in place, rest untouched.
  const upsertBlock = (rel, block) => {
    const abs = path.join(root, rel);
    block = block.trim() + '\n';
    if (!fs.existsSync(abs)) {
      write(rel, block);
      return note('created', rel);
    }
    const text = read(abs);
    const s = text.indexOf(START);
    const e = text.indexOf(END);
    let next;
    if (s !== -1 && e > s) {
      next = text.slice(0, s) + block.trimEnd() + text.slice(e + END.length);
    } else {
      next = text.replace(/\s*$/, '') + '\n\n' + block;
    }
    if (next === text) return note('unchanged', rel);
    write(rel, next);
    note('updated', rel, s !== -1 ? 'no-fake-code section refreshed' : 'no-fake-code section appended');
  };

  const copyDir = (srcDir, destRel, writer) => {
    for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const src = path.join(srcDir, entry.name);
      const rel = `${destRel}/${entry.name}`;
      if (entry.isDirectory()) copyDir(src, rel, writer);
      else writer(rel, read(src));
    }
  };

  return { log, note, write, syncOwned, createOnce, upsertBlock, copyDir };
}

export function init(target, opts = {}) {
  const root = path.resolve(target || '.');
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`Folder not found: ${root}`);
  }
  const { log, note, write, syncOwned, createOnce, upsertBlock, copyDir } = writers(root, opts);

  // 1. Rules every agent reads (Antigravity, Codex, Cursor, Copilot, Claude via import).
  upsertBlock('AGENTS.md', read(path.join(KIT, 'AGENTS.block.md')));

  // 2. Checker scripts.
  for (const name of OWNED_SCRIPTS) {
    syncOwned(`scripts/no-fake/${name}`, read(path.join(KIT, 'scripts/no-fake', name)), 0o755);
  }

  // 3. Antigravity: skill, /build-real + /fake-hunt workflows, guard + Stop hooks.
  if (!opts.noAntigravity) {
    copyDir(path.join(KIT, 'skill'), '.agents/skills/no-fake-code', syncOwned);
    createOnce('.agents/workflows/build-real.md', read(path.join(KIT, '.agents/workflows/build-real.md')));
    createOnce('.agents/workflows/fake-hunt.md', read(path.join(KIT, '.agents/workflows/fake-hunt.md')));
    addAntigravityHooks(root, note, write);
  }

  // 3b. Editor task: live Problems-panel check while any agent (or person) edits.
  if (!opts.noEditorTask) addWatchTask(root, note, write);

  // 4. Claude Code: CLAUDE.md import, skill, Stop hook.
  if (!opts.noClaude) {
    const claudeMd = path.join(root, 'CLAUDE.md');
    if (fs.existsSync(claudeMd) && /^@AGENTS\.md\s*$/m.test(read(claudeMd))) {
      note('unchanged', 'CLAUDE.md', 'already imports AGENTS.md');
    } else {
      upsertBlock('CLAUDE.md', `${START}\n@AGENTS.md\n${END}`);
    }
    copyDir(path.join(KIT, 'skill'), '.claude/skills/no-fake-code', syncOwned);
    syncOwned('.claude/agents/fake-hunter.md', read(path.join(KIT, 'claude-agents/fake-hunter.md')));
    addClaudeHooks(root, opts, note, write);
  }

  // 5. Git pre-commit hook.
  if (!opts.noGitHook) {
    createOnce('.githooks/pre-commit', read(path.join(KIT, '.githooks/pre-commit')).replace(/\r\n/g, '\n'), 0o755);
    setHooksPath(root, opts, note);
  }

  // 6. CI.
  if (!opts.noCi) {
    const ci = '.github/workflows/no-fake.yml';
    createOnce(ci, read(path.join(KIT, ci)));
    // Keep the pinned checker version in step with the kit, even in a customised workflow.
    const abs = path.join(root, ci);
    if (fs.existsSync(abs)) {
      const text = read(abs);
      const pinned = text.replace(PIN, `github:DoTienSy/no-fake-code#v${VERSION}`);
      if (pinned !== text) {
        write(ci, pinned);
        note('updated', ci, `checker pinned to v${VERSION}`);
      }
    }
  }

  // 7. CODEOWNERS: changes to the checks need a human reviewer.
  if (opts.owner) {
    const owner = opts.owner.startsWith('@') ? opts.owner : `@${opts.owner}`;
    const block = `# ${START.slice(5, -4)}\n` +
      '# Changes to the checks that keep this project free of fake code need a human review.\n' +
      CODEOWNERS_PATHS.map((p) => `${p} ${owner}`).join('\n') + `\n# ${END.slice(5, -4)}`;
    upsertCodeowners(root, block, note, write);
  }

  // 8. package.json scripts and .gitignore.
  addPackageScripts(root, opts, note, write);
  ensureGitignore(root, note, write);

  return { root, log };
}

function addClaudeHooks(root, opts, note, write, cmd = (script) => `node "$CLAUDE_PROJECT_DIR/scripts/no-fake/${script}"`) {
  const rel = '.claude/settings.json';
  const abs = path.join(root, rel);
  let settings = {};
  if (fs.existsSync(abs)) {
    try {
      settings = JSON.parse(read(abs));
    } catch {
      return note('skipped', rel, 'not valid JSON — add the hooks by hand (see README)');
    }
  }
  settings.hooks ??= {};
  const added = [];
  settings.hooks.Stop ??= [];
  if (!JSON.stringify(settings.hooks.Stop).includes(HOOK_MARK)) {
    settings.hooks.Stop.push({
      hooks: [{ type: 'command', command: cmd(HOOK_MARK), timeout: 60 }],
    });
    added.push('Stop');
  }
  settings.hooks.PreToolUse ??= [];
  if (!JSON.stringify(settings.hooks.PreToolUse).includes(GUARD_MARK)) {
    settings.hooks.PreToolUse.push({
      matcher: 'Edit|Write|MultiEdit|NotebookEdit|Bash',
      hooks: [{ type: 'command', command: cmd(GUARD_MARK), timeout: 30 }],
    });
    added.push('PreToolUse guard');
  }
  if (!added.length) return note('unchanged', rel);
  const existed = fs.existsSync(abs);
  write(rel, JSON.stringify(settings, null, 2) + '\n');
  note(existed ? 'updated' : 'created', rel, `hooks added: ${added.join(', ')}`);
}

function readJsonFile(abs) {
  if (!fs.existsSync(abs)) return {};
  try {
    const value = JSON.parse(read(abs));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function addAntigravityHooks(root, note, write, rel = '.agents/hooks.json', defs = AG_HOOKS) {
  const abs = path.join(root, rel);
  const existed = fs.existsSync(abs);
  const hooks = readJsonFile(abs);
  if (!hooks) return note('skipped', rel, 'not valid JSON — add the no-fake-code hooks by hand (see README)');
  let changed = false;
  for (const [name, def] of Object.entries(defs)) {
    if (JSON.stringify(hooks[name]) !== JSON.stringify(def)) {
      hooks[name] = def;
      changed = true;
    }
  }
  if (!changed) return note('unchanged', rel);
  write(rel, JSON.stringify(hooks, null, 2) + '\n');
  note(existed ? 'updated' : 'created', rel, 'hooks: no-fake-guard (PreToolUse), no-fake-stop (Stop)');
}

function addWatchTask(root, note, write) {
  const rel = '.vscode/tasks.json';
  const abs = path.join(root, rel);
  const existed = fs.existsSync(abs);
  const tasks = readJsonFile(abs);
  if (!tasks) return note('skipped', rel, `has comments or is not plain JSON — add the "${WATCH_TASK_LABEL}" task by hand (see README)`);
  tasks.version ??= '2.0.0';
  tasks.tasks ??= [];
  if (!Array.isArray(tasks.tasks)) return note('skipped', rel, '"tasks" is not a list');
  if (tasks.tasks.some((t) => t && t.label === WATCH_TASK_LABEL)) return note('unchanged', rel);
  tasks.tasks.push(WATCH_TASK);
  write(rel, JSON.stringify(tasks, null, 2) + '\n');
  note(existed ? 'updated' : 'created', rel, `task "${WATCH_TASK_LABEL}" (runs when the folder opens)`);
}

function upsertCodeowners(root, block, note, write) {
  const rel = '.github/CODEOWNERS';
  const abs = path.join(root, rel);
  const startMark = block.split('\n')[0];
  const endMark = block.split('\n').at(-1);
  if (!fs.existsSync(abs)) {
    write(rel, block + '\n');
    return note('created', rel);
  }
  const text = read(abs);
  const s = text.indexOf(startMark);
  const e = text.indexOf(endMark);
  const next = s !== -1 && e > s
    ? text.slice(0, s) + block + text.slice(e + endMark.length)
    : text.replace(/\s*$/, '') + '\n\n' + block + '\n';
  if (next === text) return note('unchanged', rel);
  write(rel, next);
  note('updated', rel, 'no-fake-code owners section');
}

// Compares the installed kit files with this version of the kit.
// Rules for every project on this computer: the project rules, plus how to bring the kit
// into a project and how to run the checks before it is there.
function globalRules(home) {
  const block = read(path.join(KIT, 'AGENTS.block.md')).trim();
  const extra = `
### Installed for every project on this computer
These rules apply in **every** project, not only where the kit is installed.
- When you **create a new app**, install the kit in it right after creating the project (run \`git init\` first if needed): \`npx github:DoTienSy/no-fake-code#v${VERSION} init\`, and tell the user.
- When you start building in an **existing project** without \`scripts/no-fake/\`, tell the user what the kit adds and ask once whether to install it there.
- Until it is installed, run the checks from this computer's copy: \`node "${globalScript(home, 'check.mjs')}"\` and \`node "${globalScript(home, 'audit-ui.mjs')}" --url <app url>\`.
`;
  return block.replace(END, '\n' + extra.trimStart() + END);
}

/** init --global: install the rules, skill, reviewer and hooks for every project on this computer. */
export function initGlobal(opts = {}) {
  const home = path.resolve(opts.home || os.homedir());
  const { log, note, write, syncOwned, upsertBlock, copyDir } = writers(home, opts);
  for (const name of OWNED_SCRIPTS) {
    syncOwned(`${GLOBAL_DIR}/scripts/${name}`, read(path.join(KIT, 'scripts/no-fake', name)), 0o755);
  }
  const rules = globalRules(home);
  if (!opts.noClaude) {
    upsertBlock('.claude/CLAUDE.md', rules);
    copyDir(path.join(KIT, 'skill'), '.claude/skills/no-fake-code', syncOwned);
    syncOwned('.claude/agents/fake-hunter.md', read(path.join(KIT, 'claude-agents/fake-hunter.md')));
    addClaudeHooks(home, opts, note, write, globalCmd(home));
  }
  if (!opts.noAntigravity) {
    upsertBlock('.gemini/GEMINI.md', rules);
    copyDir(path.join(KIT, 'skill'), '.gemini/config/skills/no-fake-code', syncOwned);
    addAntigravityHooks(home, note, write, '.gemini/config/hooks.json', agHooks(globalCmd(home)));
  }
  return { root: home, log, global: true };
}

export function verifyGlobal(opts = {}) {
  const home = path.resolve(opts.home || os.homedir());
  const norm = (t) => t.replace(/\r\n/g, '\n');
  const problems = [];
  let checked = 0;
  const compare = (rel, content) => {
    const abs = path.join(home, rel);
    if (!fs.existsSync(abs)) return problems.push({ file: `~/${rel}`, problem: 'missing' });
    checked++;
    if (norm(read(abs)) !== norm(content)) problems.push({ file: `~/${rel}`, problem: 'modified' });
  };
  for (const name of OWNED_SCRIPTS) compare(`${GLOBAL_DIR}/scripts/${name}`, read(path.join(KIT, 'scripts/no-fake', name)));
  const section = (text) => {
    const s = text.indexOf(START);
    const e = text.indexOf(END);
    return s !== -1 && e > s ? norm(text.slice(s, e + END.length)) : null;
  };
  const expected = norm(globalRules(home).trim());
  const agents = [];
  if (fs.existsSync(path.join(home, '.claude/skills/no-fake-code'))) agents.push(['.claude/CLAUDE.md', '.claude/skills/no-fake-code']);
  if (fs.existsSync(path.join(home, '.gemini/config/skills/no-fake-code'))) agents.push(['.gemini/GEMINI.md', '.gemini/config/skills/no-fake-code']);
  for (const [rulesFile, skillDir] of agents) {
    checked++;
    const abs = path.join(home, rulesFile);
    if (section(fs.existsSync(abs) ? read(abs) : '') !== expected) problems.push({ file: `~/${rulesFile}`, problem: 'no-fake-code section missing or changed' });
    for (const f of ['SKILL.md', 'references/done-report.md', 'references/e2e-persistence.md', 'references/fake-hunter.md']) {
      compare(`${skillDir}/${f}`, read(path.join(KIT, 'skill', f)));
    }
  }
  if (agents.some(([f]) => f.startsWith('.claude'))) {
    checked++;
    const settings = readJsonFile(path.join(home, '.claude/settings.json'));
    const text = JSON.stringify((settings && settings.hooks) || {});
    for (const mark of [HOOK_MARK, GUARD_MARK]) {
      if (!text.includes(globalScript(home, mark))) problems.push({ file: '~/.claude/settings.json', problem: `hook ${mark} missing` });
    }
  }
  if (agents.some(([f]) => f.startsWith('.gemini'))) {
    checked++;
    const hooks = readJsonFile(path.join(home, '.gemini/config/hooks.json'));
    for (const [name, def] of Object.entries(agHooks(globalCmd(home)))) {
      const h = hooks && hooks[name];
      if (!h || h.enabled === false || JSON.stringify({ ...h, enabled: undefined }) !== JSON.stringify(def)) {
        problems.push({ file: '~/.gemini/config/hooks.json', problem: `hook "${name}" missing, changed or disabled` });
      }
    }
  }
  if (!checked) problems.push({ file: `~/${GLOBAL_DIR}`, problem: 'not installed — run: init --global' });
  return { root: home, version: VERSION, checked, problems, global: true };
}

export function verify(target) {
  const root = path.resolve(target || '.');
  const norm = (t) => t.replace(/\r\n/g, '\n');
  const problems = [];
  let checked = 0;
  const compare = (rel, src) => {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) return problems.push({ file: rel, problem: 'missing' });
    checked++;
    if (norm(read(abs)) !== norm(read(src))) problems.push({ file: rel, problem: 'modified' });
  };
  for (const name of OWNED_SCRIPTS) compare(`scripts/no-fake/${name}`, path.join(KIT, 'scripts/no-fake', name));
  const walkSkill = (dir, relBase) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const src = path.join(dir, entry.name);
      if (entry.isDirectory()) walkSkill(src, `${relBase}/${entry.name}`);
      else compare(`${relBase}/${entry.name}`, src);
    }
  };
  for (const base of ['.agents/skills/no-fake-code', '.claude/skills/no-fake-code']) {
    if (fs.existsSync(path.join(root, base))) walkSkill(path.join(KIT, 'skill'), base);
  }
  if (fs.existsSync(path.join(root, '.claude/agents/fake-hunter.md'))) {
    compare('.claude/agents/fake-hunter.md', path.join(KIT, 'claude-agents/fake-hunter.md'));
  }
  // Hooks must still be wired up where they were installed.
  if (fs.existsSync(path.join(root, '.agents/skills/no-fake-code'))) {
    const hooks = readJsonFile(path.join(root, '.agents/hooks.json'));
    checked++;
    for (const [name, def] of Object.entries(AG_HOOKS)) {
      const h = hooks && hooks[name];
      if (!h || h.enabled === false || JSON.stringify({ ...h, enabled: undefined }) !== JSON.stringify(def)) {
        problems.push({ file: '.agents/hooks.json', problem: `hook "${name}" missing, changed or disabled` });
      }
    }
  }
  if (fs.existsSync(path.join(root, '.claude/skills/no-fake-code'))) {
    const settings = readJsonFile(path.join(root, '.claude/settings.json'));
    const text = JSON.stringify((settings && settings.hooks) || {});
    checked++;
    for (const mark of [HOOK_MARK, GUARD_MARK]) {
      if (!text.includes(mark)) problems.push({ file: '.claude/settings.json', problem: `hook ${mark} missing` });
    }
  }
  return { root, version: VERSION, checked, problems };
}

function setHooksPath(root, opts, note) {
  let current = '';
  try {
    execFileSync('git', ['-C', root, 'rev-parse', '--git-dir'], { stdio: 'ignore' });
  } catch {
    return note('skipped', 'git config core.hooksPath', 'not a git repository yet — run "git init" then init again');
  }
  try {
    current = execFileSync('git', ['-C', root, 'config', '--get', 'core.hooksPath'], { encoding: 'utf8' }).trim();
  } catch {
    current = '';
  }
  if (current === '.githooks') return note('unchanged', 'git config core.hooksPath');
  if (current) {
    return note('skipped', 'git config core.hooksPath', `already "${current}" — add "node scripts/no-fake/check.mjs --staged" to your pre-commit hook`);
  }
  if (!opts.dryRun) execFileSync('git', ['-C', root, 'config', 'core.hooksPath', '.githooks']);
  note('updated', 'git config core.hooksPath', '.githooks');
}

function addPackageScripts(root, opts, note, write) {
  const rel = 'package.json';
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return;
  let pkg;
  const raw = read(abs);
  try {
    pkg = JSON.parse(raw);
  } catch {
    return note('skipped', rel, 'not valid JSON');
  }
  pkg.scripts ??= {};
  const added = [];
  if (!pkg.scripts['check:fake']) {
    pkg.scripts['check:fake'] = 'node scripts/no-fake/check.mjs';
    added.push('check:fake');
  }
  if (!pkg.scripts['audit:ui']) {
    pkg.scripts['audit:ui'] = 'node scripts/no-fake/audit-ui.mjs';
    added.push('audit:ui');
  }
  if (!opts.noGitHook) {
    const setup = 'node scripts/no-fake/setup-hooks.mjs';
    if (!pkg.scripts.prepare) {
      pkg.scripts.prepare = setup;
      added.push('prepare');
    } else if (!pkg.scripts.prepare.includes('setup-hooks.mjs')) {
      note('skipped', 'package.json "prepare"', `already set — append " && ${setup}" so teammates get the git hook`);
    }
  }
  if (!added.length) return note('unchanged', rel);
  const indent = raw.match(/^[ \t]+(?=")/m)?.[0] ?? '  ';
  write(rel, JSON.stringify(pkg, null, indent) + '\n');
  note('updated', rel, `scripts: ${added.join(', ')}`);
}

function ensureGitignore(root, note, write) {
  const rel = '.gitignore';
  const abs = path.join(root, rel);
  const text = fs.existsSync(abs) ? read(abs) : '';
  const have = new Set(text.split(/\r?\n/).map((l) => l.trim()));
  const missing = ['.env', '.env.local', '.auth/']
    .filter((l) => !have.has(l) && !(l.startsWith('.env') && have.has('.env*')) && !(l === '.auth/' && have.has('.auth')));
  if (!missing.length) return note('unchanged', rel);
  const next = (text && !text.endsWith('\n') ? text + '\n' : text) +
    (text ? '\n' : '') + '# secrets and saved login sessions (no-fake-code)\n' + missing.join('\n') + '\n';
  write(rel, next);
  note(text ? 'updated' : 'created', rel, `ignores ${missing.join(', ')}`);
}

function printGlobalReport({ root, log }, dryRun) {
  const icon = { created: '+', updated: '~', unchanged: '=', skipped: '!' };
  console.log(`\nno-fake-code ${VERSION} → every project on this computer (${root})${dryRun ? '  (dry run, nothing written)' : ''}\n`);
  for (const { status, file, extra } of log) {
    console.log(`  ${icon[status]} ${status.padEnd(9)} ~/${file}${extra ? `  — ${extra}` : ''}`);
  }
  console.log(`
Done. In every project, Claude Code and Antigravity now get the no-fake-code rules, skill and
hooks. They install the full kit (git hook, CI, UI audit) into each new app they create.
Check it any time:  npx github:DoTienSy/no-fake-code#v${VERSION} verify --global
Antigravity: open Customizations to see the rules and skill marked "Global".
`);
}

function printReport({ root, log }, dryRun) {
  const icon = { created: '+', updated: '~', unchanged: '=', skipped: '!' };
  console.log(`\nno-fake-code ${VERSION} → ${root}${dryRun ? '  (dry run, nothing written)' : ''}\n`);
  for (const { status, file, extra } of log) {
    console.log(`  ${icon[status]} ${status.padEnd(9)} ${file}${extra ? `  — ${extra}` : ''}`);
  }
  console.log(`
Next steps:
  1. See what is fake today:      node scripts/no-fake/check.mjs
  2. Give your agent real infrastructure (e.g. the Supabase MCP server) and put real keys in .env
  3. Antigravity: type  /build-real <what you want>, then /fake-hunt in a new conversation
     Claude Code: just ask — the skill, hooks and fake-hunter reviewer apply
  4. Test the running app like a user:  npm i -D playwright && npx playwright install chromium
                                        node scripts/no-fake/audit-ui.mjs --url http://localhost:3000
     Behind a login: set NOFAKE_LOGIN_USER / NOFAKE_LOGIN_PASSWORD (a test account) and add --login /login
  5. Antigravity: trust this folder so .agents/hooks.json runs, and allow the "no-fake-code: watch"
     task when the editor asks (fake code then shows up in the Problems panel as it is written)
  6. Commit the new files, and protect main so the "no-fake" check must pass (README: Protect main)
`);
}

function parseInitArgs(args) {
  const opts = {};
  let dir;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--no-antigravity') opts.noAntigravity = true;
    else if (a === '--no-claude') opts.noClaude = true;
    else if (a === '--no-git-hook') opts.noGitHook = true;
    else if (a === '--no-ci') opts.noCi = true;
    else if (a === '--no-editor-task') opts.noEditorTask = true;
    else if (a === '--global') opts.global = true;
    else if (a === '--home') opts.home = args[++i];
    else if (a === '--owner') opts.owner = args[++i];
    else if (a.startsWith('--owner=')) opts.owner = a.slice(8);
    else if (a.startsWith('-')) throw new Error(`Unknown option: ${a}`);
    else dir = a;
  }
  return { dir, opts };
}

export function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === 'help' || cmd === '-h' || cmd === '--help') {
    console.log(HELP);
    return 0;
  }
  if (cmd === '-v' || cmd === '--version' || cmd === 'version') {
    console.log(VERSION);
    return 0;
  }
  if (cmd === 'check') return runCheck(rest);
  if (cmd === 'verify') {
    const homeAt = rest.indexOf('--home');
    const r = rest.includes('--global')
      ? verifyGlobal({ home: homeAt !== -1 ? rest[homeAt + 1] : undefined })
      : verify(rest.find((a) => !a.startsWith('-')));
    if (rest.includes('--json')) console.log(JSON.stringify(r, null, 2));
    else {
      for (const p of r.problems) console.log(`✖ ${p.file}  ${p.problem}`);
      console.log(r.problems.length
        ? `❌ ${r.problems.length} no-fake-code files differ from v${r.version}. Restore them with: npx github:DoTienSy/no-fake-code#v${r.version} init${r.global ? ' --global' : ''}`
        : `✅ ${r.checked} no-fake-code files match v${r.version}.`);
    }
    return r.problems.length ? 1 : 0;
  }
  if (cmd === 'init') {
    try {
      const { dir, opts } = parseInitArgs(rest);
      if (opts.global) {
        if (dir) throw new Error('--global installs into your home folder; do not pass a folder (use --home to choose another)');
        printGlobalReport(initGlobal(opts), opts.dryRun);
      } else printReport(init(dir, opts), opts.dryRun);
      return 0;
    } catch (err) {
      console.error(`no-fake-code: ${err.message}\n\n${HELP}`);
      return 2;
    }
  }
  console.error(`Unknown command: ${cmd}\n\n${HELP}`);
  return 2;
}

const invoked = process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) process.exitCode = main(process.argv.slice(2));

// Shared guard logic for the real-time agent hooks (Claude Code and Antigravity).
// Given one proposed tool call, return a reason to block it, or null to allow it.
// It stops the agent from weakening the checks: editing protected no-fake-code files,
// changing the no-fake-code rules section, adding no-fake-ignore comments, and running
// shell commands that skip or remove the checks.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isProtected } from './check.mjs';

export const ASK =
  'If this change is really needed, stop and ask the user to make it themselves ' +
  '(or to restart the agent with NOFAKE_UNLOCK=1). Otherwise fix the code, not the checks.';

const PROTECTED_PATH =
  /scripts[\\/]no-fake|nofake\.config\.json|\.githooks|workflows[\\/]no-fake\.yml|\.claude[\\/]settings\.json|\.agents[\\/]hooks\.json|\.gemini[\\/]config[\\/]hooks\.json|\.no-fake-code\b|skills[\\/]no-fake-code|fake-hunter\.md|build-real\.md|fake-hunt\.md|CODEOWNERS|(?:AGENTS|CLAUDE|GEMINI)\.md/;

const COMMAND_RULES = [
  [/--no-verify\b/, 'skipping git hooks with --no-verify'],
  [/\bgit\b[^|;&\n]*\bcommit\b[^|;&\n]*\s-[a-zA-Z]*n[a-zA-Z]*\b/, 'skipping git hooks with "git commit -n"'],
  [/\bcore\.hooksPath\b/, 'changing core.hooksPath (turns the pre-commit check off)'],
  [/\bHUSKY=0\b|\bSKIP_HOOKS?=/, 'disabling git hooks with an environment variable'],
  [/\bNOFAKE_UNLOCK\b/, 'setting NOFAKE_UNLOCK (only the user may do that)'],
];

const countIgnores = (s) => (String(s || '').match(/no-fake-ignore/g) || []).length;

// The marked no-fake-code section of AGENTS.md / CLAUDE.md / GEMINI.md / CODEOWNERS.
function rulesSection(text) {
  const s = text.indexOf('no-fake-code:start');
  if (s === -1) return null;
  const e = text.indexOf('no-fake-code:end', s);
  return text.slice(s, e === -1 ? undefined : e);
}

function readExisting(abs) {
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return '';
  }
}

// What the file would contain after the tool call.
function applyWrite(existing, call) {
  if (call.content !== undefined) return call.append ? existing + call.content : call.content;
  let text = existing;
  for (const e of call.edits || []) {
    const next = String(e.new ?? '');
    const i = typeof e.old === 'string' && e.old ? text.indexOf(e.old) : -1;
    // Not found (file missing, line endings differ…): judge the new text on its own, to be safe.
    if (i === -1) text += '\n' + next;
    else if (e.all) text = text.split(e.old).join(next);
    else text = text.slice(0, i) + next + text.slice(i + e.old.length);
  }
  return text;
}

/** Files of a global install (init --global) the agent must not touch. */
function globalProtected(abs, home) {
  if (!fs.existsSync(path.join(home, '.no-fake-code'))) return false;
  const norm = (p) => path.resolve(p).replace(/\\/g, '/').toLowerCase();
  const a = norm(abs);
  return a.startsWith(norm(path.join(home, '.no-fake-code')) + '/') ||
    [path.join(home, '.claude', 'settings.json'), path.join(home, '.gemini', 'config', 'hooks.json')]
      .some((p) => norm(p) === a);
}

/**
 * A tool call in neutral form:
 *   { kind: 'write', file, content?, append?, edits?: [{ old, new, all }] }
 *   { kind: 'command', command }
 *   null — anything else (always allowed)
 */
export function check(call, root, { home = os.homedir() } = {}) {
  if (!call) return null;
  if (call.kind === 'write') {
    if (!call.file) return null;
    const abs = path.resolve(root, String(call.file));
    const rel = path.relative(root, abs).replace(/\\/g, '/');
    if (!rel.startsWith('..') && isProtected(rel)) {
      return `"${rel}" is protected — it is part of the checks that keep this project free of fake code.`;
    }
    if (globalProtected(abs, home)) {
      return `"${abs}" belongs to the no-fake-code install on this computer.`;
    }
    const existing = readExisting(abs);
    const after = applyWrite(existing, call);
    const before = rulesSection(existing);
    if (before !== null && rulesSection(after) !== before) {
      return `this changes or removes the no-fake-code section of "${path.basename(abs)}".`;
    }
    if (countIgnores(after) > countIgnores(existing)) {
      return 'adding a no-fake-ignore comment silences the checker. Only the user may approve that.';
    }
    return null;
  }
  if (call.kind === 'command') {
    const cmd = String(call.command || '');
    for (const [re, why] of COMMAND_RULES) if (re.test(cmd)) return why + '.';
    const p = PROTECTED_PATH.source;
    const writesProtected =
      new RegExp(`\\b(rm|mv|cp|del|unlink|truncate|chmod|ln|Remove-Item|Set-Content|Out-File)\\b[^|;&\\n]*(${p})`, 'i').test(cmd) ||
      new RegExp(`(>|\\btee\\b|\\bsed\\s+-i|\\bperl\\s+-[a-z]*i)[^|;&\\n]*(${p})`).test(cmd) ||
      new RegExp(`\\bgit\\s+(checkout|restore|rm)\\b[^|;&\\n]*(${p})`).test(cmd);
    if (writesProtected) return 'this command changes protected no-fake-code files.';
  }
  return null;
}

/** Claude Code PreToolUse payload → neutral call. */
export function fromClaude(input) {
  const tool = input.tool_name || '';
  const a = input.tool_input || {};
  if (tool === 'Write') return { kind: 'write', file: a.file_path, content: String(a.content ?? '') };
  if (tool === 'Edit') {
    return { kind: 'write', file: a.file_path, edits: [{ old: a.old_string, new: a.new_string, all: !!a.replace_all }] };
  }
  if (tool === 'MultiEdit') {
    const edits = (Array.isArray(a.edits) ? a.edits : []).map((e) => ({ old: e.old_string, new: e.new_string, all: !!e.replace_all }));
    return { kind: 'write', file: a.file_path, edits };
  }
  if (tool === 'NotebookEdit') {
    // Notebook cells live inside JSON: count the new cell text on top of what is there.
    return { kind: 'write', file: a.notebook_path, content: '\n' + String(a.new_source ?? ''), append: true };
  }
  if (tool === 'Bash') return { kind: 'command', command: a.command };
  return null;
}

/**
 * Antigravity PreToolUse payload → neutral call.
 * Current tools: write_file(Path, Content, Overwrite, Append), edit_file(Path, Target, Replacement),
 * run_command(CommandLine). Older builds used write_to_file / replace_file_content /
 * multi_replace_file_content with TargetFile, CodeContent and ReplacementChunks; those are read too.
 */
export function fromAntigravity(input) {
  const tc = input.toolCall || {};
  const name = String(tc.name || '');
  const a = tc.args || {};
  if (name === 'run_command') return { kind: 'command', command: a.CommandLine };
  const file = a.Path || a.TargetFile || a.AbsolutePath || a.FilePath;
  if (!file) return null;
  if (name === 'write_file' || name === 'write_to_file') {
    return { kind: 'write', file, content: String(a.Content ?? a.CodeContent ?? ''), append: !!a.Append };
  }
  if (/^(edit_file|replace_file_content|multi_replace_file_content)$/.test(name)) {
    const chunks = Array.isArray(a.ReplacementChunks) ? a.ReplacementChunks : [];
    const edits = [
      { old: a.Target ?? a.TargetContent, new: a.Replacement ?? a.ReplacementContent },
      ...chunks.map((c) => ({ old: c.TargetContent, new: c.ReplacementContent, all: !!c.AllowMultiple })),
    ];
    return { kind: 'write', file, edits };
  }
  return null;
}

/**
 * With --global, a hook installed for the whole computer steps aside when the project has
 * its own copy of the same hook (installed with init), so findings are not reported twice.
 */
export function projectHasOwnHook(root, agent, kind) {
  const script = `${agent}-${kind}-hook.mjs`;
  if (!fs.existsSync(path.join(root, 'scripts/no-fake', script))) return false;
  const config = agent === 'claude' ? '.claude/settings.json' : '.agents/hooks.json';
  return readExisting(path.join(root, config)).includes(script);
}

export function readStdinJson() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    return null;
  }
}

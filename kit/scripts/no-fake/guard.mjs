// Shared guard logic for the real-time agent hooks (Claude Code and Antigravity).
// Given one proposed tool call, return a reason to block it, or null to allow it.
// It stops the agent from weakening the checks: editing protected no-fake-code files,
// adding no-fake-ignore comments, and running shell commands that skip or remove them.
import fs from 'node:fs';
import path from 'node:path';
import { isProtected } from './check.mjs';

export const ASK =
  'If this change is really needed, stop and ask the user to make it themselves ' +
  '(or to restart the agent with NOFAKE_UNLOCK=1). Otherwise fix the code, not the checks.';

const PROTECTED_PATH =
  /scripts[\\/]no-fake|nofake\.config\.json|\.githooks|workflows[\\/]no-fake\.yml|\.claude[\\/]settings\.json|\.agents[\\/]hooks\.json|skills[\\/]no-fake-code|fake-hunter\.md|build-real\.md|fake-hunt\.md|CODEOWNERS/;

const COMMAND_RULES = [
  [/--no-verify\b/, 'skipping git hooks with --no-verify'],
  [/\bgit\b[^|;&\n]*\bcommit\b[^|;&\n]*\s-[a-zA-Z]*n[a-zA-Z]*\b/, 'skipping git hooks with "git commit -n"'],
  [/\bcore\.hooksPath\b/, 'changing core.hooksPath (turns the pre-commit check off)'],
  [/\bHUSKY=0\b|\bSKIP_HOOKS?=/, 'disabling git hooks with an environment variable'],
  [/\bNOFAKE_UNLOCK\b/, 'setting NOFAKE_UNLOCK (only the user may do that)'],
];

const countIgnores = (s) => (String(s || '').match(/no-fake-ignore/g) || []).length;

function relPath(root, p) {
  if (!p) return '';
  const abs = path.resolve(root, String(p));
  return path.relative(root, abs).replace(/\\/g, '/');
}

function readExisting(root, p) {
  try {
    return fs.readFileSync(path.resolve(root, String(p)), 'utf8');
  } catch {
    return '';
  }
}

/**
 * A tool call in neutral form:
 *   { kind: 'write', file, added, before }  — a file is created or changed
 *   { kind: 'command', command }            — a shell command
 *   null                                    — anything else (always allowed)
 * For a whole-file write, `before` is the current file on disk, so rewriting a file
 * that already carries an approved no-fake-ignore is not mistaken for adding one.
 */
export function check(call, root) {
  if (!call) return null;
  if (call.kind === 'write') {
    const file = relPath(root, call.file);
    if (file && !file.startsWith('..') && isProtected(file)) {
      return `"${file}" is protected — it is part of the checks that keep this project free of fake code.`;
    }
    const before = call.wholeFile ? readExisting(root, call.file) : call.before;
    if (countIgnores(call.added) > countIgnores(before)) {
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
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const edits = Array.isArray(a.edits) ? a.edits : [];
    return {
      kind: 'write',
      file: a.file_path || a.notebook_path,
      wholeFile: tool === 'Write',
      added: [a.new_string, a.content, a.new_source, ...edits.map((e) => e.new_string)].filter(Boolean).join('\n'),
      before: [a.old_string, ...edits.map((e) => e.old_string)].filter(Boolean).join('\n'),
    };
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
  const isWrite = /^(write_file|write_to_file|edit_file|replace_file_content|multi_replace_file_content)$/.test(name);
  if (!isWrite || !file) return null;
  const chunks = Array.isArray(a.ReplacementChunks) ? a.ReplacementChunks : [];
  const wholeWrite = name === 'write_file' || name === 'write_to_file';
  return {
    kind: 'write',
    file,
    wholeFile: wholeWrite && !a.Append,
    added: [a.Content, a.CodeContent, a.Replacement, a.ReplacementContent, ...chunks.map((c) => c.ReplacementContent)]
      .filter((s) => typeof s === 'string').join('\n'),
    before: [a.Target, a.TargetContent, ...chunks.map((c) => c.TargetContent)]
      .filter((s) => typeof s === 'string').join('\n'),
  };
}

export function readStdinJson() {
  try {
    return JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
  } catch {
    return null;
  }
}

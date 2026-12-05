#!/usr/bin/env node
// Claude Code "PreToolUse" hook: stops the agent from weakening the checks.
// Blocks edits to protected no-fake-code files, new no-fake-ignore comments,
// and shell commands that skip or remove the git hook / checker.
// A human can lift it for one session by starting Claude Code with NOFAKE_UNLOCK=1.
import fs from 'node:fs';
import path from 'node:path';
import { isProtected } from './check.mjs';

if (process.env.NOFAKE_UNLOCK === '1') process.exit(0);

let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
} catch {
  process.exit(0);
}

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const tool = input.tool_name || '';
const args = input.tool_input || {};

const ASK = '\nIf this change is really needed, stop and ask the user to make it themselves ' +
  '(or to restart Claude Code with NOFAKE_UNLOCK=1). Otherwise fix the code, not the checks.';

function block(reason) {
  process.stderr.write(`Blocked by no-fake-code: ${reason}${ASK}\n`);
  process.exit(2);
}

function rel(p) {
  if (!p) return '';
  const abs = path.resolve(root, p);
  return path.relative(root, abs).replace(/\\/g, '/');
}

if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
  const file = rel(args.file_path || args.notebook_path);
  if (file && !file.startsWith('..') && isProtected(file)) {
    block(`"${file}" is protected — it is part of the checks that keep this project free of fake code.`);
  }
  const added = [args.new_string, args.content, args.new_source,
    ...(Array.isArray(args.edits) ? args.edits.map((e) => e.new_string) : [])]
    .filter(Boolean).join('\n');
  const before = [args.old_string, ...(Array.isArray(args.edits) ? args.edits.map((e) => e.old_string) : [])]
    .filter(Boolean).join('\n');
  const count = (s) => (s.match(/no-fake-ignore/g) || []).length;
  if (count(added) > count(before)) {
    block('adding a no-fake-ignore comment silences the checker. Only the user may approve that.');
  }
}

if (tool === 'Bash') {
  const cmd = String(args.command || '');
  const PROTECTED_PATH = /scripts[\\/]no-fake|nofake\.config\.json|\.githooks|workflows[\\/]no-fake\.yml|\.claude[\\/]settings\.json|skills[\\/]no-fake-code|fake-hunter\.md|CODEOWNERS/;
  const rules = [
    [/--no-verify\b/, 'skipping git hooks with --no-verify'],
    [/\bgit\b[^|;&\n]*\bcommit\b[^|;&\n]*\s-[a-zA-Z]*n[a-zA-Z]*\b/, 'skipping git hooks with "git commit -n"'],
    [/\bcore\.hooksPath\b/, 'changing core.hooksPath (turns the pre-commit check off)'],
    [/\bHUSKY=0\b|\bSKIP_HOOKS?=/, 'disabling git hooks with an environment variable'],
    [/\bNOFAKE_UNLOCK\b/, 'setting NOFAKE_UNLOCK (only the user may do that)'],
  ];
  for (const [re, why] of rules) if (re.test(cmd)) block(why + '.');
  const writesProtected =
    new RegExp(`\\b(rm|mv|cp|del|unlink|truncate|chmod|ln)\\b[^|;&\\n]*(${PROTECTED_PATH.source})`).test(cmd) ||
    new RegExp(`(>|\\btee\\b|\\bsed\\s+-i|\\bperl\\s+-[a-z]*i)[^|;&\\n]*(${PROTECTED_PATH.source})`).test(cmd) ||
    new RegExp(`\\bgit\\s+(checkout|restore|rm)\\b[^|;&\\n]*(${PROTECTED_PATH.source})`).test(cmd);
  if (writesProtected) block('this command changes protected no-fake-code files.');
}

process.exit(0);

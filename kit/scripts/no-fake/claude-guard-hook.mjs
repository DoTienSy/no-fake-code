#!/usr/bin/env node
// Claude Code "PreToolUse" hook: stops the agent from weakening the checks.
// Blocks edits to protected no-fake-code files and to the no-fake-code rules section,
// new no-fake-ignore comments, and shell commands that skip or remove the checks.
// With --global (installed by "init --global" for every project) it steps aside when the
// project has its own copy of this hook.
// A human can lift it for one session by starting Claude Code with NOFAKE_UNLOCK=1.
import { check, fromClaude, readStdinJson, projectHasOwnHook, ASK } from './guard.mjs';

if (process.env.NOFAKE_UNLOCK === '1') process.exit(0);

const input = readStdinJson();
if (!input) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
if (process.argv.includes('--global') && projectHasOwnHook(root, 'claude', 'guard')) process.exit(0);
const reason = check(fromClaude(input), root);
if (reason) {
  process.stderr.write(`Blocked by no-fake-code: ${reason}\n${ASK}\n`);
  process.exit(2);
}
process.exit(0);

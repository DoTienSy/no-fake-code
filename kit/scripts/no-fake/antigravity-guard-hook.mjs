#!/usr/bin/env node
// Antigravity "PreToolUse" hook (.agents/hooks.json): stops the agent from weakening the checks.
// Same rules as the Claude Code guard: no edits to protected no-fake-code files, no new
// no-fake-ignore comments, no shell commands that skip or remove the git hook / checker.
// Contract (antigravity.google/docs/hooks): JSON on stdin with toolCall.{name,args};
// print {"decision":"deny","reason":...} on stdout to block, {"decision":"allow"} otherwise.
// A human can lift it by starting Antigravity with NOFAKE_UNLOCK=1.
import { check, fromAntigravity, readStdinJson, projectHasOwnHook, ASK } from './guard.mjs';

const allow = () => { process.stdout.write('{"decision":"allow"}\n'); process.exit(0); };

if (process.env.NOFAKE_UNLOCK === '1') allow();
const input = readStdinJson();
if (!input) allow();

const root = (input.workspacePaths && input.workspacePaths[0]) || input.cwd || process.cwd();
// --global: installed for every project by "init --global"; the project's own hook wins.
if (process.argv.includes('--global') && projectHasOwnHook(root, 'antigravity', 'guard')) allow();
const reason = check(fromAntigravity(input), root);
if (!reason) allow();
process.stdout.write(JSON.stringify({ decision: 'deny', reason: `Blocked by no-fake-code: ${reason} ${ASK}` }) + '\n');
process.exit(0);

#!/usr/bin/env node
// Claude Code "Stop" hook: when Claude says it is done, check the files it changed.
// If fake code is found, exit 2 so Claude Code sends the report back and Claude keeps working.
// Only blocks once per stop (stop_hook_active), so it can never loop forever.
import fs from 'node:fs';
import { scan, format } from './check.mjs';

let input = {};
try {
  input = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
} catch {
  input = {};
}

if (input.stop_hook_active) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
let result;
try {
  result = scan({ root, mode: 'changed' });
} catch (err) {
  process.stderr.write(`no-fake-code hook skipped: ${err.message}\n`);
  process.exit(0);
}

if (result.errors > 0) {
  process.stderr.write(
    format(result, process.env.NOFAKE_LANG || 'en') +
    '\n\nYou are not done. Replace every finding above with a real, working implementation. ' +
    'If you need credentials, a data source or a decision, stop and ask the user. ' +
    'Do not edit the checker, disable rules or add no-fake-ignore comments without the user\'s approval.\n',
  );
  process.exit(2);
}
process.exit(0);

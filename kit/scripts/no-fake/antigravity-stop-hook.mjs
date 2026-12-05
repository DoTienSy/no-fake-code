#!/usr/bin/env node
// Antigravity "Stop" hook (.agents/hooks.json): when the agent says it is done, check the
// files it changed. If fake code is found, answer {"decision":"continue"} with the report,
// so the agent goes back to work instead of handing over fake code.
// It only continues once: when continuationActive is true it lets the agent stop, so it can
// never loop forever.
import { scan, format, isGitRepo } from './check.mjs';
import { readStdinJson, projectHasOwnHook } from './guard.mjs';

const stop = () => { process.stdout.write('{"decision":"stop"}\n'); process.exit(0); };

const input = readStdinJson() || {};
if (input.continuationActive) stop();
if (['USER_CANCELED', 'ERROR'].includes(input.terminationReason)) stop();

const root = (input.workspacePaths && input.workspacePaths[0]) || input.cwd || process.cwd();
// --global: installed for every project by "init --global"; only git projects, and the
// project's own hook wins.
if (process.argv.includes('--global') && (!isGitRepo(root) || projectHasOwnHook(root, 'antigravity', 'stop'))) stop();
let result;
try {
  result = scan({ root, mode: 'changed' });
} catch {
  stop();
}
if (!result || result.errors === 0) stop();

const reason =
  format(result, process.env.NOFAKE_LANG || 'en') +
  '\n\nYou are not done. Replace every finding above with a real, working implementation. ' +
  'If you need credentials, a data source or a decision, stop and ask the user. ' +
  'Do not edit the checker, disable rules or add no-fake-ignore comments without the user\'s approval.';
process.stdout.write(JSON.stringify({ decision: 'continue', reason }) + '\n');
process.exit(0);

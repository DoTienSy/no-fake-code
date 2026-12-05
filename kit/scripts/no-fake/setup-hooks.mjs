#!/usr/bin/env node
// Points git at .githooks so the pre-commit check runs for everyone on the team.
// Called from the "prepare" npm script; never fails the install.
import { execFileSync } from 'node:child_process';

try {
  const current = (() => {
    try {
      return execFileSync('git', ['config', '--get', 'core.hooksPath'], { encoding: 'utf8' }).trim();
    } catch {
      return '';
    }
  })();
  if (current && current !== '.githooks') {
    console.log(`no-fake-code: core.hooksPath is already "${current}". Add "node scripts/no-fake/check.mjs --staged" to your own pre-commit hook.`);
  } else if (!current) {
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
  }
} catch {
  // Not a git repository (CI, tarball install): nothing to do.
}

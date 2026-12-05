# Contributing

Thanks for helping make AI-written apps real. / Cảm ơn bạn đã đóng góp!

## Report a missed pattern or a false positive

Open an issue with:
- the code sample (a few lines are enough),
- whether it is fake code that was **missed**, or real code that was **wrongly flagged**,
- the agent that wrote it (Antigravity, Claude Code, Cursor…), if relevant.

## Send a pull request

1. Add a test that fails without your change. A new evasion goes in `test/fixtures/evasions/` and `test/layers.test.mjs`, so it stays caught forever.
2. Change the rule in `kit/scripts/no-fake/check.mjs` (keep it dependency-free, Node 18+).
3. If you add a rule, document it in both `README.md` and `README.vi.md`.
4. Run `npm test`.

Keep rules **precise**: a checker that cries wolf gets switched off. When in doubt, make a new rule a `warn`.

## Repository layout

```
bin/cli.mjs                 installer + CLI (npx entry point)
kit/                        everything copied into a user's project
  AGENTS.block.md           rules section for AGENTS.md
  skill/                    the no-fake-code skill + fake-hunter checklist (Antigravity + Claude Code)
  claude-agents/            the fake-hunter reviewer subagent (Claude Code)
  .agents/workflows/        /build-real and /fake-hunt (Antigravity)
  scripts/no-fake/          checker, browser UI audit, Claude Code guard + Stop hooks, git hook setup
  .githooks/pre-commit      git hook
  .github/workflows/        CI for the user's project
test/                       node:test suites and fixtures (fake/real apps, evasion corpus, UI demo servers)
```

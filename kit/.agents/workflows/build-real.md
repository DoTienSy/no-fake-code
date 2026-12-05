---
description: Build a feature for real — real data, working buttons, verified end to end (no-fake-code)
---

Follow the `no-fake-code` skill for this request. Steps:

1. Restate the request as a short list of features, each with acceptance criteria a person can test. List what each needs (tables, APIs, env var names). If anything is missing or unclear, ask me now and wait. Do not start coding until I confirm.
2. Connect the real data source. Create or change the schema through migrations (use the database MCP server if available). Add new env var names to `.env.example`.
3. Build ONE feature at a time as a vertical slice: data → server/API → UI wired to it → loading/empty/error states → tests. Never build the UI first and wire it later.
4. After each feature run: build, type-check, tests (including a create → reload → still there test), and `node scripts/no-fake/check.mjs`. Fix the code, never the checks.
5. Open the app, use every new button and form yourself, and confirm the data changed in the real data store. If Playwright is installed, run `node scripts/no-fake/audit-ui.mjs --url <app url>` and fix everything it reports. Capture evidence.
6. Finish with the done report from the skill's `references/done-report.md`, including what is NOT done yet.
7. Remind me to run `/fake-hunt` in a new conversation for an independent review before I accept the work.

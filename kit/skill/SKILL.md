---
name: no-fake-code
description: Use when building, changing or finishing any app feature, screen, button, form, API or data flow. Forces a real, working implementation — no mock data, fake buttons, placeholder code or simulated APIs — and end-to-end verification before claiming the work is done.
---

# No fake code

Fake code is code that makes a feature *look* finished when it is not: hardcoded data instead of a database, buttons that only `console.log`, `alert("Saved!")` with nothing saved, `setTimeout` pretending to be an API, `TODO`s, "coming soon".

It usually happens for three reasons. Each has a fix in this skill:

| Cause | Fix |
|---|---|
| The agent has no real backend or credentials, so it invents data | Step 1: find what is missing and **ask** |
| The request is vague, so the agent optimises for how it looks | Step 1: write acceptance criteria first |
| Nobody checks, so "done" is just a claim | Steps 4–5: verify with evidence |

## Step 1 — Clarify before coding

For each feature, write down:
- **Acceptance criteria** a person can test, e.g. "Add a product with name, price and image; it appears in the list; after a page reload it is still there."
- **What it needs**: data store and tables, APIs, credentials (env var names), third-party services.

Check each need exists. If anything is missing — a key, a table, a decision — **stop and ask the user**. Never substitute a fake. Asking is progress; faking is not.

## Step 2 — Connect the real data source

- Use the real database or API. If an MCP server or CLI for it is available (Supabase, Firebase, Postgres…), use it to inspect and create the schema through migrations.
- Read secrets from environment variables. Add every new variable name to `.env.example` (no values). Never commit `.env`.
- If the data store has access rules (e.g. Supabase Row Level Security), set them up — a real app is also a secure app.
- Seed data is fine **only** in a clearly named seed script, never inline in app code.

## Step 3 — Build vertical slices

One feature at a time, all the way through:

```
data/schema → server/API → UI wired to it → loading / empty / error states → test
```

Do not build every screen first and "wire it later": that is how fake buttons are born. A smaller app that fully works beats a large one that pretends.

## Step 4 — Verify (all of it, every time)

Run and read the output of:

1. Build and type-check.
2. Tests — including at least one that proves **persistence**: create → reload/re-fetch → still there. See `references/e2e-persistence.md`.
3. `node scripts/no-fake/check.mjs` — must report no errors.
4. **Use the app yourself.** Start it, click every new button, submit every new form, then confirm in the real data store that the data changed. Use a browser tool if you have one.
5. **UI audit** (if Playwright is installed): `node scripts/no-fake/audit-ui.mjs --url <app url>`. It clicks every action button and submits every form, and fails if nothing reaches a server or the data is gone after a reload. Renaming variables cannot fool it.
6. **Independent review.** You must not grade your own work. Claude Code: run the `fake-hunter` subagent on your changes. Antigravity: ask the user to run `/fake-hunt` in a new conversation. Fix every finding. Checklist: `references/fake-hunter.md`.

If any step fails, fix the code — not the check.

## Step 5 — Report honestly

Use `references/done-report.md`. Say what you verified and how, and list plainly anything that is **not** done or not verified. Never say "done" with unfinished parts hidden.

## Red flags — stop if you think any of these

| Thought | Do this instead |
|---|---|
| "I'll mock it for now and connect it later" | Ask the user for what you need |
| "I don't have the API key, I'll put a placeholder" | Ask the user for the key (env var name) |
| "Let me make the UI look complete first" | Build one working vertical slice |
| "The check flags this, I'll rename the variable" | Replace the fake data with real data |
| "I'll add `no-fake-ignore` to get past it" | Only with the user's explicit approval |
| "I'll move the data to a constants file / JSON" | That is still fake data — load it from the real source |
| "I'll keep it in state / localStorage for now" | Business data goes to the real data store |
| "The test is flaky, I'll skip it" | Fix the code or the test; never skip it |
| "I'll just use `--no-verify` this once" | Never. The hook is there for exactly this moment |
| "It should work" | Run it and look |

## Allowed

Mocks and fixtures inside test files, seed scripts, storybook stories, and documentation examples. App code must not import them.

## Cheating is detected

Protected files (`scripts/no-fake/`, `nofake.config.json`, git hooks, the CI workflow, these skills) are watched: in Claude Code edits to them are blocked, and in CI every change to them, every deleted test and every new `no-fake-ignore` is reported to the user for approval.

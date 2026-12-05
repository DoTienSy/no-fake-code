<!-- no-fake-code:start -->
## No fake code (no-fake-code)

This project builds **real, working software**. A feature that only *looks* done is a bug.

### Never
- Mock, fake, dummy or hardcoded data in app code (arrays standing in for a database or API).
- Buttons or links whose handler does nothing, only `console.log`s, or only shows `alert("Saved!")`.
- Simulated APIs: `setTimeout(() => resolve(data))`, `Promise.resolve([...])` instead of a real call.
- `TODO`, `FIXME`, "coming soon", "not implemented", lorem ipsum.
- Invented API keys, URLs, endpoints or table names. Secrets hardcoded in source.
- Building all the UI first and "wiring it later".
- **Hiding fakes**: renaming fake data (`items`, `initialState`, `DEFAULTS`), moving it into a constants/fixture/JSON file and importing it, generating it with faker, returning it from a `catch`, from an API route that returns constants, or keeping business data only in component state or `localStorage`.

Allowed: mocks inside test files, clearly named seed scripts, fixtures used only by tests.

### Always
- Every button, form and link does the real thing: calls a real API or function, reads/writes the real data store, and handles loading, empty and error states.
- Data comes from the real source (database, API). Secrets come from environment variables; keep `.env.example` up to date and never commit `.env`.
- Build one feature at a time as a vertical slice: data → server/API → UI → test.

### When something is missing — STOP AND ASK
If you lack a credential, a data source, a table, or a product decision, **stop and ask the user**. Never make a fake version "for now". A clear question is better than fake progress.

### Definition of done
Do not say a task is done until all of these pass, and show the evidence:
1. Build and type-check succeed.
2. Tests pass, including at least one test that proves data really persists (create → reload → still there).
3. `node scripts/no-fake/check.mjs` reports no errors.
4. You ran the app and used every new button/form yourself, and confirmed the data changed in the real data store. If Playwright is installed, `node scripts/no-fake/audit-ui.mjs --url <app url>` passes.
5. An independent review found nothing fake: the `fake-hunter` subagent (Claude Code) or the `/fake-hunt` workflow in a new conversation (Antigravity).
6. Your report lists what was verified and **what is NOT done yet**.

### Do not cheat the checks
Never edit or disable `scripts/no-fake/`, `nofake.config.json`, the git hooks, CI, or tests to make them pass. Never skip hooks (`--no-verify`), skip or weaken tests, rename fake data to dodge the checker, or add a `no-fake-ignore` comment without the user's explicit approval. These changes are detected and reported to the user — cheating is always found out.
<!-- no-fake-code:end -->

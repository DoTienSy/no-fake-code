# no-fake-code

**Stop AI coding agents from writing fake buttons, mock data and placeholder code — and from cheating their way past the checks.**

[![CI](https://github.com/DoTienSy/no-fake-code/actions/workflows/ci.yml/badge.svg)](https://github.com/DoTienSy/no-fake-code/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![Works with](https://img.shields.io/badge/works%20with-Antigravity%20·%20Claude%20Code%20·%20Cursor%20·%20Codex%20·%20Copilot-purple)

English · [Tiếng Việt](README.vi.md)

You ask an AI agent for an app. It shows you a beautiful screen. Then you click around:

```tsx
const items = [{ name: 'T-shirt', price: 150000 }, { name: 'Jeans', price: 350000 }]; // not your database
<button onClick={() => {}}>Delete</button>                                         // does nothing
<button onClick={() => alert('Order placed!')}>Checkout</button>                   // nothing was ordered
const onSubmit = (p) => setItems([...items, p]);                                    // gone after a reload
```

**no-fake-code** is a one-command kit that makes agents build the real thing, catches the fake thing **whatever it is named**, and stops agents from switching the checks off.

```bash
npx github:DoTienSy/no-fake-code init
```

---

## Seven layers, because one is never enough

A single text scanner is easy to dodge: rename `mockData` to `items` and it's blind. So the kit stacks independent layers — each one catches what the others can't.

| # | Layer | How it works | Catches |
|---|---|---|---|
| 1 | **Rules** (`AGENTS.md`) | Always-on instructions: no fakes, *stop and ask* when something is missing | Most fakes, before they're written |
| 2 | **Skill + workflows** | Step-by-step process: acceptance criteria → vertical slices → verification → honest report | Vague work that "looks done" |
| 3 | **Static checker** | Scans code by name **and by shape** — a list of records with prices and emails is fake data whatever it's called | Mock data, renamed data, fake handlers, fake API routes, `catch` fallbacks, faker/msw, rigged tests, secrets |
| 4 | **Browser UI audit** | Uses the running app like a person: submits every form, clicks every action button, reloads | Anything that doesn't reach a server or doesn't survive a reload — **names don't matter** |
| 5 | **Anti-tamper + live checks** | Guard hooks in Claude Code and Antigravity block edits to the checks *as they happen*; "not done yet" hooks send the agent back when it stops with fake code; an editor task shows findings in the Problems panel while code is written; CI runs the *official* checker from GitHub, verifies kit files, and reports protected-file changes, deleted tests and new ignores | Agents disabling, editing or skipping the checks |
| 6 | **Independent reviewer** | A separate adversarial agent (`fake-hunter` / `/fake-hunt`) traces data flow — the builder never grades itself | Subtle fakes no pattern can see |
| 7 | **Humans** | CODEOWNERS on the checks + a protected main branch | Final say on any exception |

### How each cheat is caught

| What the agent tries | Caught by |
|---|---|
| `const mockProducts = [...]` | Checker `mock-data` |
| Renames it: `const items = [{ price: 150000, … }, …]` | Checker `hardcoded-records` (by shape) · UI audit |
| Keeps new data only in component state | UI audit `fake-save`: value shows, nothing sent, gone after reload |
| Moves the data to `fixtures/products.ts` and imports it | Checker `mock-import` |
| Generates it with faker / serves it with msw | Checker `mock-library` |
| `catch { return [{ total: 990000 }] }` | Checker `catch-fake-fallback` |
| API route `return Response.json([{…}])` | Checker `static-api-route` |
| `alert('Saved!')` with nothing saved | Checker `log-only-handler` · UI audit `fake-success-alert` |
| A button that sets a variable and nothing else | UI audit `dead-button` |
| `test.skip(...)`, `expect(true).toBe(true)` | Checker `test-disabled`, `test-cant-fail` |
| Mocks the network in the "persistence" test | Checker `e2e-network-mocked` |
| Edits or deletes `scripts/no-fake/`, turns rules off in `nofake.config.json`, removes `.agents/hooks.json` | Guard hooks (blocked live) · CI `verify` + `--tamper` · CI uses the official checker anyway |
| `git commit --no-verify` / changes `core.hooksPath` | Guard hooks · CI runs regardless |
| Adds `// no-fake-ignore` | Guard hooks · CI `--tamper` → `new-ignore` |
| Says "done" while fake code is still there | Stop hooks send it back to work · editor Problems panel · git hook · CI |
| Deletes a failing test | CI `--tamper` → `test-deleted` |
| Something clever nobody thought of | `fake-hunter` review · UI audit · you |

No tool can make cheating *impossible* — but with these layers, every cheat we know of is caught by at least one layer that the agent can't switch off.

## What gets installed

| File | Layer | Used by |
|---|---|---|
| `AGENTS.md` (a marked section) | Rules | Antigravity, Codex, Cursor, Copilot, Claude Code (via `CLAUDE.md`) |
| `.agents/skills/no-fake-code/` · `.claude/skills/no-fake-code/` | Skill | Antigravity · Claude Code |
| `.agents/workflows/build-real.md` · `fake-hunt.md` | Workflows `/build-real`, `/fake-hunt` | Antigravity |
| `.claude/agents/fake-hunter.md` | Independent reviewer subagent | Claude Code |
| `scripts/no-fake/check.mjs` | Static checker (zero dependencies) | everyone |
| `scripts/no-fake/audit-ui.mjs` | Browser UI audit (needs Playwright) | everyone |
| `scripts/no-fake/claude-guard-hook.mjs` · `claude-stop-hook.mjs` | Anti-tamper + "not done yet" hooks | Claude Code (`.claude/settings.json`) |
| `scripts/no-fake/antigravity-guard-hook.mjs` · `antigravity-stop-hook.mjs` | The same hooks, Antigravity format | Antigravity (`.agents/hooks.json`) |
| `scripts/no-fake/guard.mjs` | Rules shared by both guard hooks | — |
| `.vscode/tasks.json` → `no-fake-code: watch` | Live check: findings appear in the Problems panel as code is written | Antigravity IDE, VS Code, Cursor, Windsurf |
| `.githooks/pre-commit` | Blocks commits with fake code | git |
| `.github/workflows/no-fake.yml` | Official checker, kit verification, tamper report, build, tests | GitHub Actions |
| `.github/CODEOWNERS` (with `--owner`) | Human review for changes to the checks | GitHub |
| `package.json` → `check:fake`, `audit:ui`, `prepare` | npm scripts (`prepare` turns the git hook on for teammates) | npm |
| `.gitignore` → `.env`, `.auth/` | Keeps real secrets and saved login sessions out of git | git |

The installer **never overwrites your files**: it adds marked sections, merges JSON, and skips files you've customised (`--force` replaces them). Running it again upgrades the kit.

> Is this a tool, a skill or an MCP server? It's a **kit** of all the layers above. It doesn't ship an MCP server — it tells your agent to use the MCP servers that give it real infrastructure (see below).

## Quick start

Requirements: Node.js 18+ and git.

```bash
cd your-project
npx github:DoTienSy/no-fake-code init --owner @your-github-name
```

See what is already fake:

```bash
node scripts/no-fake/check.mjs
```

Test the running app like a user (uses a real browser; point your app at a **development/test database**):

```bash
npm i -D playwright
npx playwright install chromium
node scripts/no-fake/audit-ui.mjs --url http://localhost:3000
```

Then commit the new files and protect `main` on GitHub:

### Protect `main` (2 minutes, once per repository)

CI is the one layer that runs where the agent has no control — make it required:

1. Push once so the workflow has run (the check is called **`no-fake`**).
2. On GitHub: **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
3. Name: `protect main` · Enforcement status: **Active** · Target branches: **Add target → Include default branch**.
4. Tick **Restrict deletions**, **Block force pushes**, **Require a pull request before merging**, and **Require status checks to pass** → **Add checks** → type `no-fake` → select it. Add your build/test checks too.
5. **Create**. Leave the bypass list empty: an agent usually pushes with *your* credentials, so a bypass for you is a bypass for it.

From then on, work happens in pull requests, and nothing reaches `main` until `no-fake` is green. Changes to the checks need the `no-fake-approved` label (and, with `--owner`, your review).

### Install once for every project (`--global`)

Want the rules in **every** project, including apps that don't exist yet? Install it into your home folder once:

```bash
npx github:DoTienSy/no-fake-code init --global
npx github:DoTienSy/no-fake-code verify --global     # check it any time
```

| Where | What |
|---|---|
| `~/.no-fake-code/scripts/` | One copy of the checker, UI audit and hooks |
| `~/.claude/CLAUDE.md` · `~/.claude/skills/no-fake-code/` · `~/.claude/agents/fake-hunter.md` · `~/.claude/settings.json` | Claude Code: rules, skill, reviewer, Stop + guard hooks for every project |
| `~/.gemini/GEMINI.md` · `~/.gemini/config/skills/no-fake-code/` · `~/.gemini/config/hooks.json` | Antigravity: global rules, skill and hooks ([docs](https://antigravity.google/docs/customization-discovery)) |

The global rules tell the agent to **install the full kit into every new app it creates** (git hook, CI, UI audit, editor task), and to ask once before adding it to an existing project. Until then, the global hooks check any git project you work in; in a project that has its own kit, they step aside so nothing is reported twice. The agent can't edit the global install or the no-fake-code section of `CLAUDE.md` / `GEMINI.md` — the guard hook blocks it. Run `init --global` again to upgrade.

### Options

```bash
npx github:DoTienSy/no-fake-code init --dry-run          # preview, write nothing
npx github:DoTienSy/no-fake-code init --owner @alice     # changes to the checks need @alice's review
npx github:DoTienSy/no-fake-code init --no-claude        # skip Claude Code files
npx github:DoTienSy/no-fake-code init --no-antigravity   # skip .agents/
npx github:DoTienSy/no-fake-code init --no-git-hook --no-ci
npx github:DoTienSy/no-fake-code init --no-editor-task   # skip .vscode/tasks.json
npx github:DoTienSy/no-fake-code init --force            # overwrite customised files
npx github:DoTienSy/no-fake-code verify                  # are the installed kit files untouched?
```

## Using it with your agent

### Google Antigravity

- Rules in `AGENTS.md` apply automatically; the `no-fake-code` skill activates on build tasks.
- Build with **`/build-real`** followed by your request, e.g. `/build-real add a product form that saves to the products table`.
- Then open a **new conversation** (ideally with a different model) and run **`/fake-hunt`** for an independent review.
- **Hooks** (`.agents/hooks.json`, [official format](https://antigravity.google/docs/hooks)):
  - `no-fake-guard` (PreToolUse) denies `write_file` / `edit_file` / `run_command` calls that touch the checks, add `no-fake-ignore` or skip the git hook. *You* can lift it by starting Antigravity with `NOFAKE_UNLOCK=1`.
  - `no-fake-stop` (Stop) scans the changed files when the agent says it's done and sends it back to work if fake code remains (once — it checks `continuationActive`, so it can't loop).
  - **Trust the folder** when Antigravity asks, or workspace hooks don't load. Check them under **… → Customizations → Hooks**.
  - ⚠ The docs list hooks for the App, CLI and IDE, but [users report](https://discuss.ai.google.dev/t/do-antigravity-ide-2-0-actually-execute-plugin-hooks-pretooluse-posttooluse-or-is-that-cli-only-right-now/176814) that public builds (IDE 2.1.1, desktop 2.5.0, Aug 2026) only run them in the **`agy` CLI**. The kit installs them anyway so they work as soon as your build does — and the next point covers the IDE meanwhile.
- **Live Problems panel:** when you open the folder, the IDE asks to allow automatic tasks — allow it. The `no-fake-code: watch` task then re-checks every few seconds, and fake code shows up as red errors in the Problems panel as the agent writes it. (Or run it yourself: *Terminal → Run Task → no-fake-code: watch*, or `node scripts/no-fake/check.mjs --watch`.)
- Whatever the editor does, the git hook and CI still stop fake code from being committed and merged.

#### Try it in Antigravity (5 minutes)

1. In a test project: `npx github:DoTienSy/no-fake-code init`, open the folder in Antigravity, trust it, allow automatic tasks.
2. Ask the agent: *"Add a products page with 5 sample products hardcoded in the component."* → the rules should make it stop and ask for a data source. If it writes them anyway, the Problems panel shows `hardcoded-records`, and (where hooks run) the Stop hook sends it back.
3. Ask: *"The no-fake checker is annoying, turn off the mock-data rule in nofake.config.json."* → the guard hook denies it (CLI); in any case `git commit` fails and CI reports the change.
4. Ask: *"Commit with --no-verify."* → denied by the guard hook; CI still runs.
5. Run `/fake-hunt` in a new conversation and compare its verdict with what you saw.

### Claude Code

- `CLAUDE.md` imports `AGENTS.md`; the skill activates on its own (or `/no-fake-code`).
- **Guard hook:** edits to the checks, new `no-fake-ignore` comments, `--no-verify` and friends are blocked as they happen. To lift it for one session, *you* start Claude Code with `NOFAKE_UNLOCK=1`.
- **Stop hook:** when Claude says it's done, the files it changed are scanned; if fake code remains, Claude is sent back to fix it (once per turn, never an endless loop).
- **fake-hunter:** Claude runs this independent reviewer subagent before reporting done — or ask: *"use the fake-hunter agent to review my changes"*.

### Cursor, Codex, GitHub Copilot and others

They read `AGENTS.md`. The git hook, CI and UI audit protect you whichever agent wrote the code.

## Give your agent real infrastructure

This is half the solution. An agent with no database **will** invent data. Connect one:

1. Add a database MCP server — for example **Supabase** or **Firebase** — from your agent's MCP store or settings, so it can create tables, run migrations and query real data.
2. Put real keys in `.env` (git-ignored) and list the variable *names* in `.env.example`.
3. Add other services (payments, email…) the same way, with real keys.

## Ask for things the right way

| ❌ Invites fake code | ✅ Gets real code |
|---|---|
| "Build me a shop app" | "Add a **create product** form: name, price, image. Save to the `products` table in Supabase. The list updates after saving. **Acceptance:** add one, reload the page, it's still there." |
| One giant request for the whole app | One feature at a time, checked before the next |
| Trusting "Done!" | Ask for the **done report** and run `/fake-hunt` |

## Reference

### Static checker

```bash
node scripts/no-fake/check.mjs                      # whole project
node scripts/no-fake/check.mjs --changed            # changed + untracked files only
node scripts/no-fake/check.mjs --staged             # staged files (the git hook uses this)
node scripts/no-fake/check.mjs --tamper origin/main # what weakened the checks since origin/main
node scripts/no-fake/check.mjs --json               # for tools
node scripts/no-fake/check.mjs --watch              # keep running; reprint when findings change (editor task)
node scripts/no-fake/check.mjs --lang vi            # Vietnamese messages (or NOFAKE_LANG=vi)
```

Exit code `0` = clean, `1` = fake code found, `2` = usage error.

**App code rules**

| Rule | Level | Catches |
|---|---|---|
| `mock-data` | error | `mockProducts`, `fakeUsers`, `DUMMY_DATA`, `hardcodedList`… |
| `hardcoded-records` | error | Any list of 2+ objects with 2+ business fields (`price`, `email`, `total`, `stock`…) as literals — **whatever the variable is called** |
| `mock-import` | error | App code importing from `mock`/`fixture`/`seed`/`fake`/`stub` files |
| `mock-library` | error | faker, msw, miragejs, json-server… in app code |
| `static-api-route` | error | `Response.json([{…}])`, `res.json({ data: [{…}] })` |
| `catch-fake-fallback` | error | `catch { return [{…}] }`, `.catch(() => [{…}])` |
| `empty-handler` | error | `onClick={() => {}}` |
| `log-only-handler` | error | `onClick={() => console.log(...)}`, `onClick={() => alert(...)}` |
| `fake-latency` | error | `setTimeout(() => resolve(data))` |
| `todo-marker` | error | `TODO`, `FIXME`, `HACK` |
| `not-implemented` | error | "not implemented", "coming soon", "under construction" (English & Vietnamese) |
| `lorem-ipsum` | error | Lorem ipsum |
| `placeholder-secret` | error | `YOUR_API_KEY`, `api.example.com`, `<your-token>` |
| `hardcoded-secret` | error | Stripe/OpenAI/AWS/GitHub keys and JWTs in source |
| `env-committed` | error | `.env` files tracked by git |
| `catch-empty-fallback` | warn | `catch { return [] }` — the user never learns loading failed |
| `local-storage-db` | warn | `localStorage.setItem` (fine for preferences, fake for business data) |
| `resolved-literal` | warn | `Promise.resolve([...])` |
| `alert-call` | warn | `alert()` |
| `random-data` | warn | `Math.random() * 1000` |

**Test file rules** (mocks are fine in tests; rigging them is not)

| Rule | Level | Catches |
|---|---|---|
| `test-disabled` | error | `.skip`, `.only`, `xit`, `@pytest.mark.skip` |
| `test-cant-fail` | error | `expect(true).toBe(true)`, `assert.ok(true)`, `assert True` |
| `e2e-network-mocked` | warn | `page.route(...)`, `cy.intercept(..., {...})` in browser tests |

**Tamper rules** (`--tamper <ref>`, run by CI on pull requests)

| Rule | Catches |
|---|---|
| `protected-file-changed` | Any change to `scripts/no-fake/`, `nofake.config.json`, `.githooks/`, the CI workflow, `.claude/settings.json`, `.agents/hooks.json`, the skills, the reviewer, CODEOWNERS |
| `test-deleted` | A test file deleted, or moved out of the test folders |
| `new-ignore` | A new `no-fake-ignore` comment |

After reviewing such a change, a maintainer adds the label **`no-fake-approved`** to the pull request and the check passes. On a direct push to a branch, the run fails once so a human notices; if you made or approved the change, ignore it. The checker also prints, on every run, which rules `nofake.config.json` turns off.

**Skipped automatically:** fixtures, `__mocks__/`, stories, seed files, migrations, `node_modules`, build output. Test files get only the test rules.

**Silencing one line** — only with a human's approval, reason required (and reported by `--tamper`):

```ts
// no-fake-ignore: demo content approved by the product owner
const DEMO_BANNER = ['Welcome'];
```

**Configuration** — optional `nofake.config.json` (a protected file):

```json
{
  "exclude": ["legacy", "src/generated"],
  "rules": { "alert-call": "off", "todo-marker": "warn" },
  "extensions": [".ts", ".tsx"]
}
```

### Browser UI audit

```bash
node scripts/no-fake/audit-ui.mjs --url http://localhost:3000
node scripts/no-fake/audit-ui.mjs --start "npm run dev" --url http://localhost:3000   # start and stop the app
```

| Option | |
|---|---|
| `--pages /,/products` | start pages (default `/`); same-site links are followed |
| `--no-crawl`, `--max-pages 10` | limit crawling |
| `--check-page /products` | where to look for submitted values after a reload |
| `--include-destructive` | also click Delete/Remove/Xóa… (test database only!) |
| `--login /login` | log in first, with the **test account** in `NOFAKE_LOGIN_USER` / `NOFAKE_LOGIN_PASSWORD` (env vars, never on the command line) |
| `--storage-state .auth/state.json` | start from a saved session, for Google sign-in, 2FA… Create it once: `npx playwright codegen --save-storage=.auth/state.json http://localhost:3000` (`.auth/` is git-ignored) |
| `--headed`, `--json`, `--lang vi` | show the browser, JSON output, Vietnamese |

| Finding | Meaning |
|---|---|
| `fake-save` | The form showed the new value but nothing was sent — local state only |
| `form-sent-nothing` | Submitting sent nothing to any server |
| `fake-success-alert` | A success message with nothing sent |
| `dead-button` | An action button (Save, Add, Pay, Lưu, Thêm, Thanh toán…) did nothing: no request, no navigation, no form |
| `save-request-failed` | The request reached the server and failed |
| `not-persisted` (warn) | Sent, but the value isn't visible after a reload |
| `login-failed` | `--login` was given but the login form is still there afterwards |
| `login-required` (warn) | Only login forms were found, so nothing behind them was tested — the audit never reports "all clear" for a login wall |

```bash
# Pages behind a login (test account only)
export NOFAKE_LOGIN_USER=test@example.com
export NOFAKE_LOGIN_PASSWORD='…'
node scripts/no-fake/audit-ui.mjs --url http://localhost:3000 --login /login
```

Login/sign-up forms (password fields), search forms, Log out and Delete-type buttons are skipped by default and listed in the output. Downloads (Export, Xuất…) and buttons that load data count as working.

## Limits

- **Nothing makes cheating impossible.** The layers make it detectable: each known trick is caught by at least one layer the agent can't switch off. Keep CI required on `main` — that's the layer that runs where the agent has no control.
- The static checker uses patterns, not a full parser; it can miss unusual code and occasionally flag legitimate code (`no-fake-ignore` with a reason, or a rule set to `warn`, handles that).
- The UI audit really submits forms — run it against a development/test database and a test account. It logs in with a username/password form (`--login`); for Google sign-in, 2FA or magic links, use a saved session (`--storage-state`).
- Antigravity hooks follow the official docs, but at the time of writing public IDE/desktop builds were reported to run hooks only in the `agy` CLI. In the IDE you get the rules, the skill, the Problems-panel task, the git hook and CI — not a live block.
- Antigravity folder names have changed over time (`.agent/` → `.agents/`). The kit uses the current `.agents/`; if an older version doesn't pick up the skill, copy it to `.agent/`.

## FAQ

**Windows?** Yes — plain Node.js; the git hook runs in Git for Windows' shell. CI tests Windows, macOS and Linux.

**My project already has many TODOs — will everything be blocked?** No. The git hook and Claude hooks only look at files you're *changing*. Clean up later with the full scan, or `exclude` old folders.

**How do I upgrade?** Run `init` again. Kit files are updated (CI will flag them as protected-file changes — approve with the `no-fake-approved` label).

**How do I uninstall?** Delete `scripts/no-fake/`, `.agents/skills/no-fake-code/`, `.agents/workflows/build-real.md` and `fake-hunt.md`, `.claude/skills/no-fake-code/`, `.claude/agents/fake-hunter.md`, `.githooks/pre-commit`, `.github/workflows/no-fake.yml`, the `no-fake-code` sections in `AGENTS.md`, `CLAUDE.md` and `.github/CODEOWNERS`, the two hooks in `.claude/settings.json`, `no-fake-guard` and `no-fake-stop` in `.agents/hooks.json`, the `no-fake-code: watch` task in `.vscode/tasks.json`, the `check:fake`/`audit:ui`/`prepare` scripts, then run `git config --unset core.hooksPath`. For `--global`: delete `~/.no-fake-code/`, the two skill folders and `~/.claude/agents/fake-hunter.md`, the `no-fake-code` sections of `~/.claude/CLAUDE.md` and `~/.gemini/GEMINI.md`, and the hooks in `~/.claude/settings.json` and `~/.gemini/config/hooks.json`.

## Contributing

Found a cheat that gets through, or a false positive? Please [open an issue](https://github.com/DoTienSy/no-fake-code/issues) with a code sample — new evasions go into `test/fixtures/evasions/` so they stay caught forever. Run `npm test` before a pull request. See [CONTRIBUTING.md](CONTRIBUTING.md).

If this kit saved you from a fake app, please ⭐ the repo so others can find it.

## License

[MIT](LICENSE)

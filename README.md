# no-fake-code

**Stop AI coding agents from writing fake buttons, mock data and placeholder code.**

[![CI](https://github.com/DoTienSy/no-fake-code/actions/workflows/ci.yml/badge.svg)](https://github.com/DoTienSy/no-fake-code/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node >= 18](https://img.shields.io/badge/node-%3E%3D18-brightgreen)
![Works with](https://img.shields.io/badge/works%20with-Antigravity%20·%20Claude%20Code%20·%20Cursor%20·%20Codex%20·%20Copilot-purple)

English · [Tiếng Việt](README.vi.md)

You ask an AI agent for an app. It shows you a beautiful screen. Then you click around:

```tsx
const mockProducts = [{ id: 1, name: 'Lorem ipsum', price: 100 }];   // not your database
<button onClick={() => {}}>Delete</button>                            // does nothing
<button onClick={() => alert('Order placed!')}>Checkout</button>      // nothing was ordered
// TODO: connect to the real API                                       // never happens
```

**no-fake-code** is a one-command kit that makes agents build the real thing — and **blocks** the fake thing when they try anyway.

```bash
npx github:DoTienSy/no-fake-code init
```

---

## Why agents write fake code — and what fixes it

| Cause | What this kit does |
|---|---|
| The agent has no real backend or keys, so it invents data | Rules tell it to **stop and ask** instead of faking |
| The request is vague, so it optimises for how things *look* | A skill/workflow forces acceptance criteria and **vertical slices** (data → API → UI → test) |
| Nobody checks, so "done" is just a claim | A checker + git hook + CI + Claude Code hook **block** fake code automatically |

Instructions alone are not enough — models sometimes ignore them. That is why the kit pairs **guidance** (rules, skill, workflow) with **enforcement** (scripts that fail the commit, the CI run, or the agent's "I'm done").

## What gets installed

| File | What it is | Used by |
|---|---|---|
| `AGENTS.md` (a marked section) | **Rules** — always-on instructions | Antigravity, Codex, Cursor, Copilot, Claude Code (via `CLAUDE.md`) |
| `.agents/skills/no-fake-code/` | **Skill** — the step-by-step process, loaded when relevant | Antigravity |
| `.claude/skills/no-fake-code/` | Same **skill** | Claude Code |
| `.agents/workflows/build-real.md` | **Workflow** — the `/build-real` slash command | Antigravity |
| `scripts/no-fake/check.mjs` | **Checker** — zero-dependency script that finds fake code | everyone |
| `.githooks/pre-commit` | **Git hook** — blocks commits with fake code | git |
| `.github/workflows/no-fake.yml` | **CI** — runs the checker, build and tests on every push | GitHub |
| `.claude/settings.json` (Stop hook) | **Agent hook** — Claude Code can't finish while fake code remains | Claude Code |
| `package.json` → `check:fake`, `prepare` | npm scripts (`prepare` turns the git hook on for teammates) | npm |
| `.gitignore` → `.env` | Keeps real secrets out of git | git |

The installer **never overwrites your files**: it adds a marked section to `AGENTS.md`/`CLAUDE.md`, merges JSON, and skips files you've customised (use `--force` to replace them). Running it again upgrades the kit.

> Is this a tool, a skill or an MCP server? It's a **kit** of all the layers that matter: rules + a skill + a workflow + deterministic checks. It doesn't ship an MCP server — it *tells your agent to use* the MCP servers that give it real infrastructure (see below).

## Quick start

Requirements: Node.js 18+ and git.

```bash
cd your-project
npx github:DoTienSy/no-fake-code init
```

See what is already fake in your project:

```bash
node scripts/no-fake/check.mjs
```

Then commit the new files so your whole team and CI use them.

### Options

```bash
npx github:DoTienSy/no-fake-code init --dry-run          # preview, write nothing
npx github:DoTienSy/no-fake-code init --no-claude        # skip Claude Code files
npx github:DoTienSy/no-fake-code init --no-antigravity   # skip .agents/
npx github:DoTienSy/no-fake-code init --no-git-hook --no-ci
npx github:DoTienSy/no-fake-code init --force            # overwrite customised files
```

## Using it with your agent

### Google Antigravity

- Rules in `AGENTS.md` apply automatically.
- Type **`/build-real`** followed by your request, e.g. `/build-real add a product form that saves to the products table`.
- The `no-fake-code` skill activates on its own for build tasks.

### Claude Code

- `CLAUDE.md` imports `AGENTS.md`, so the rules always apply.
- The skill activates on its own, or type `/no-fake-code`.
- When Claude says it's done, the **Stop hook** scans the files it changed. If fake code is found, Claude is sent back to fix it (once per turn, so it can never loop forever).

### Cursor, Codex, GitHub Copilot and others

These read `AGENTS.md`. The git hook and CI protect you regardless of which agent wrote the code.

## Give your agent real infrastructure

This is half the solution. An agent with no database **will** invent data. Connect one:

1. Add a database MCP server — for example **Supabase** or **Firebase** — from your agent's MCP store or settings. The agent can then create tables, run migrations and query real data.
2. Put real keys in `.env` (git-ignored) and list the variable *names* in `.env.example`.
3. Add other services as you need them (payments, email…), each via its MCP server or SDK with real keys.

## Ask for things the right way

| ❌ Invites fake code | ✅ Gets real code |
|---|---|
| "Build me a shop app" | "Add a **create product** form: name, price, image. Save to the `products` table in Supabase. The list updates after saving. **Acceptance:** add one, reload the page, it's still there." |
| One giant request for the whole app | One feature at a time, checked before the next |
| Trusting "Done!" | Ask for the **done report**: what was verified, evidence, what's *not* done |

## The checker

```bash
node scripts/no-fake/check.mjs             # whole project
node scripts/no-fake/check.mjs --changed   # changed + untracked files only
node scripts/no-fake/check.mjs --staged    # staged files (the git hook uses this)
node scripts/no-fake/check.mjs --json      # for tools
node scripts/no-fake/check.mjs --lang vi   # Vietnamese messages (or NOFAKE_LANG=vi)
```

Exit code `0` = clean, `1` = fake code found, `2` = usage error.

| Rule | Level | Catches |
|---|---|---|
| `mock-data` | error | `mockProducts`, `fakeUsers`, `DUMMY_DATA`, `hardcodedList`… in app code |
| `empty-handler` | error | `onClick={() => {}}` |
| `log-only-handler` | error | `onClick={() => console.log(...)}`, `onClick={() => alert(...)}` |
| `fake-latency` | error | `setTimeout(() => resolve(data))` pretending to be an API |
| `todo-marker` | error | `TODO`, `FIXME`, `HACK` |
| `not-implemented` | error | "not implemented", "coming soon", "under construction" (English & Vietnamese) |
| `lorem-ipsum` | error | Lorem ipsum filler |
| `placeholder-secret` | error | `YOUR_API_KEY`, `api.example.com`, `<your-token>` |
| `hardcoded-secret` | error | Stripe/OpenAI/AWS/GitHub keys and JWTs in source |
| `env-committed` | error | `.env` files tracked by git |
| `resolved-literal` | warn | `Promise.resolve([...])` standing in for an API call |
| `alert-call` | warn | `alert()` used as a fake success message |
| `random-data` | warn | `Math.random() * 1000` producing fake numbers |

**Skipped automatically** (mocks are fine there): test and spec files, `tests/`, `e2e/`, `__mocks__/`, fixtures, stories, seed files, migrations, `node_modules`, build output.

**Silencing one line** — only with a human's approval, and a reason is required:

```ts
// no-fake-ignore: demo content approved by the product owner
const DEMO_BANNER = ['Welcome'];
```

Ignored findings are still listed in the output, so reviewers can see them.

**Configuration** — optional `nofake.config.json` at the project root:

```json
{
  "exclude": ["legacy", "src/generated"],
  "rules": { "alert-call": "off", "todo-marker": "warn" },
  "extensions": [".ts", ".tsx"]
}
```

## Limits — read this

- **A text checker cannot catch everything.** An agent can rename `mockData` to `items`, or update local state without saving. The real safety net is a **persistence test**: *do the action → reload → it's still there*. The skill tells agents to write one; see [`kit/skill/references/e2e-persistence.md`](kit/skill/references/e2e-persistence.md).
- **Rules are guidance, hooks and CI are enforcement.** Protect your main branch so CI must pass before merging.
- Antigravity folder names have changed over time (`.agent/` → `.agents/`). This kit uses the current `.agents/`, which the docs describe; older versions still read `.agent/` — if your version doesn't pick up the skill, copy it there.

## FAQ

**Does it work on Windows?** Yes. Everything is plain Node.js; the git hook runs in Git for Windows' shell.

**My existing project already has many TODOs. Will everything be blocked?** No. The git hook and the Claude Code hook only look at files you're *changing*. Run the full scan when you're ready to clean up, or add old folders to `exclude`.

**How do I upgrade?** Run `init` again. Kit-owned files are updated; your edits elsewhere are kept.

**How do I uninstall?** Delete `scripts/no-fake/`, `.agents/skills/no-fake-code/`, `.agents/workflows/build-real.md`, `.claude/skills/no-fake-code/`, `.githooks/pre-commit`, `.github/workflows/no-fake.yml`, the `<!-- no-fake-code -->` sections in `AGENTS.md`/`CLAUDE.md`, the Stop hook in `.claude/settings.json`, the `check:fake`/`prepare` scripts, then run `git config --unset core.hooksPath`.

## Contributing

Found a fake pattern the checker misses, or a false positive? Please [open an issue](https://github.com/DoTienSy/no-fake-code/issues) with a code sample, or send a pull request with a test in `test/check.test.mjs`. Run `npm test` before submitting. See [CONTRIBUTING.md](CONTRIBUTING.md).

If this kit saved you from a fake app, please ⭐ the repo so others can find it.

## License

[MIT](LICENSE)

# Done report template

Copy this at the end of every task. Fill every section; write "none" rather than deleting a section.

```markdown
## What I built
- <feature>: <one line on what it does for the user>

## Real connections
- Data: <database / table / API it reads and writes>
- Env vars used: <NAMES only, never values> (all listed in .env.example: yes/no)

## How I verified it
- Build / type-check: <command> → <result>
- Tests: <command> → <N passed>; persistence test: <test name>
- Fake-code check: `node scripts/no-fake/check.mjs` → <result>
- Used it myself: <what I clicked / submitted> → <what changed in the data store>
- Evidence: <screenshot, log excerpt or query result>

## NOT done / not verified
- <anything incomplete, skipped, or assumed — or "none">

## Needs from you
- <credentials, decisions or access I need — or "none">
```

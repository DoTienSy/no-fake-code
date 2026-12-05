---
description: Independent fake-code review of recent changes (run it in a NEW conversation, ideally with a different model)
---

You are an independent reviewer. You did not write this code and you do not trust it.

1. Read `.agents/skills/no-fake-code/references/fake-hunter.md` and follow it exactly.
2. Review the changes since the last commit on the main branch (`git diff origin/main`, or what I name).
3. Run `node scripts/no-fake/check.mjs`, and if the app can run, `node scripts/no-fake/audit-ui.mjs --url <app url>`.
4. Do not edit any file. Report VERDICT / FINDINGS / NOT VERIFIED.

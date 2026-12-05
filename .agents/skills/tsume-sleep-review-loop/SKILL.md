---
name: tsume-sleep-review-loop
description: "Run the parent-orchestrated review loop after ANY implementation change in this repo — code, CI, docs, skills or data files — before committing, releasing or handing off. Use whenever tracked files were modified and the work is about to be wrapped up."
---

# tsume-sleep review loop

The canonical protocol lives in the pi-subagents package template:

```
~/.pi/agent/npm/node_modules/pi-subagents/prompts/review-loop.md
```

Read that file first and follow it (parent stays loop controller and final
decision-maker; fresh-context parallel `reviewer` agents per round; evidence-
filtered P0/P1/P2 findings with merge verdicts; one writer at a time; stop
when there are no P0 blockers and no P1 fixes worth doing now). If the file
is missing (package moved/updated), fall back to the summary below.

## Repo-specific notes

- **Reviewers are read-only by design** (no shell). The parent session must
  close the executable-verification gap itself: run the `tsume-sleep-verify`
  battery (`node --check`, `shellcheck test/sim-test.sh`, `node test/test.js`,
  `node tools/check_docs.mjs`, `node tools/validate_plugin.mjs --zip ...`)
  plus anything the change calls for, before committing review outcomes.
- **Target the diff.** If work is already committed, review the commit range
  (`git show <sha>`); reviewers cannot run git, so the parent supplies the
  diff or reviews file state and states the limitation.
- **Commits** follow the `tsume-sleep-commit` skill: why-first message, test
  evidence, one logical change per commit. Push only when explicitly asked.
- **Version bumps** only for runtime/payload changes; docs/CI/test/skill-only
  changes do not bump the manifest.
- **Pre-existing findings** surfaced by reviewers (drift not caused by the
  target diff) are reported to the user, not fixed inside the loop.

## Fallback summary (only if the template file is unreadable)

1. Implementation already done or in scope? If not, launch one async `worker`
   for the approved scope; if the current diff is the target, start with review.
2. Per round (max 3 unless told otherwise): launch 2–3 fresh-context
   `reviewer` agents in parallel with concrete angles matched to the change.
   Reviewers inspect files/commands only, never edit, and end with a merge
   verdict (BLOCK / OK / OK with notes).
3. Parent synthesizes: P0 blockers (ask the user), P1 fixes worth doing now
   (one forked fix worker, no hard tool caps), P2 report-only, and deferred
   items with reasons. Do not blindly apply suggestions.
4. Re-review only after material fix-worker changes. Stop when clean, when
   only optional feedback remains, when an unapproved decision surfaces, or
   at the round cap.
5. Finish by inspecting the final diff yourself, running focused validation,
   and summarizing: rounds run, fixes applied, validation, deferred items,
   why the loop stopped.

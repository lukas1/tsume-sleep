---
name: tsume-sleep-commit
description: "Commit tsume-sleep work with a structured why-first message including test evidence. Use after making changes — before releases, pushes or handoff."
---

# tsume-sleep commits

One logical change per commit.

1. `git status --short` and `git diff --stat` — review what is staged. Confirm
   `env.local.sh` is never staged (it is gitignored; double check). Confirm
   the `tsume-sleep-review-loop` has run for this change (AGENTS.md
   Conventions) — run it now if not.
2. `git add -A`, then `git status --short` again.
3. Commit with a message that:
   - first line: imperative summary of the change (e.g. "Read sleepScreen from
     the /api/settings descriptor array"),
   - body: **why** the change was made, **what** changed (concise bullets), and
     **what was tested** — unit tests, simulator devices, manual checks,
   - mentions the version bump when the change warrants one.
4. Confirm with `git log --oneline -3`.

Do not commit unrelated changes. Do not push — push only when explicitly asked.

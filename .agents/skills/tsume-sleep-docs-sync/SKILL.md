---
name: tsume-sleep-docs-sync
description: "Keep the tsume-sleep documentation consistent — run the docs checker and respect the one-normative-owner-per-fact model (payload README and DETAILS.md canonical, root README links, skills carry procedures). Use when updating docs or when a change touches docs-relevant behavior."
---

# tsume-sleep docs sync

The docs follow **one normative owner per fact**. Repeated facts are either
explicit derivatives that link to the canonical copy, or machine-checked.

First, run the checker — it catches tag/version drift, broken links and
anchors, and screen-table divergence between docs and `plugin.js`:

```sh
node tools/check_docs.mjs
```

## Ownership map

- `tsume-sleep.crosspoint-plugin/README.md` — **canonical for everything
  user-facing**: install, usage, *Data files* (the `.solutions` format spec),
  options, jobs, sleep-folder/backup behaviour, credits. It ships in the
  payload, so anything an installed user needs documented lives here — never
  link from the payload to repo-root-only files as the source of a fact.
- `tsume-sleep.crosspoint-plugin/DETAILS.md` — **canonical for technical
  detail**: architecture, firmware behaviour, endpoints, screen sizes, page
  layout, data pipeline, simulator testing.
- Root `README.md` — repo entry point only: pitch, screenshot, publishing
  (Plugin Hub), firmware support. **Link** into the payload docs
  instead of restating their sections. The publishing note references the
  current release tag (`v` + manifest version) — the checker enforces that
  the tag appears in the root README. Its Credits section is a deliberate
  short repetition of the payload README's credit (same name + URL).
- `.agents/skills/*/SKILL.md` — **procedures, not specs**. E.g.
  `tsume-sleep-solutions-format` points at the plugin README's *Data files*
  section for the format and keeps only conversion workflow and
  implementation quirks. Do not fork normative prose into a skill.

## Manual rules (not covered by the checker)

- When a change touches user-facing or technical behaviour, update the
  canonical owner **first**, then adjust any derivative summaries so they
  still describe the same behaviour (without copying whole sections).
- Keep the release checklist invariant true: manifest version == tag ==
  release title == README publishing note (release-day; the checker enforces
  the README half).
- Prefer editing existing sections over adding parallel ones; keep the
  README formatting style (short intro, bold lead-ins, links between files).

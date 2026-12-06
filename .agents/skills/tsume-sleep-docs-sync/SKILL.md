---
name: tsume-sleep-docs-sync
description: "Keep the tsume-sleep documentation consistent — run the docs checker and respect the one-normative-owner-per-fact model (payload README canonical for users, docs/DEVELOPMENT.md for technical detail, payload DETAILS.md as the short on-device description, root README links, skills carry procedures). Use when updating docs or when a change touches docs-relevant behavior."
---

# tsume-sleep docs sync

The docs follow **one normative owner per fact**. Repeated facts are either
explicit derivatives that link to the canonical copy, or machine-checked.

First, run the checkers — they catch tag/version drift, broken links and
anchors, screen-table divergence between docs and `plugin.js`, and
Plugin Hub details-size violations:

```sh
node tools/check_docs.mjs
node tools/validate_plugin.mjs
```

## Ownership map

- `tsume-sleep.crosspoint-plugin/README.md` — **canonical for everything
  user-facing**: install, usage, *Data files* (the `.solutions` format spec),
  options, jobs, sleep-folder/backup behaviour, credits. It ships in the
  payload, so anything an installed user needs documented lives here — never
  link from the payload to repo-root-only files as the source of a fact (use
  the full GitHub URL when a pointer to repository documentation is needed).
- `docs/DEVELOPMENT.md` — **canonical for technical detail**: architecture,
  firmware behaviour, endpoints, screen sizes, page layout, data pipeline,
  simulator testing, publishing mechanics. Repository-only — it never ships.
- `tsume-sleep.crosspoint-plugin/DETAILS.md` — **the short on-device
  description** shown in the Plugin Hub: what the plugin does, key features,
  getting started, credits. No technical architecture, algorithms, API specs,
  binary formats, dev setup, big tables or release notes; the on-device
  renderer only supports paragraphs, H1–H3, `- ` lists, bold/italic (inline
  backticks are stripped; tables/code/links display literally). Budget:
  **≤ 2,048 bytes** (repo editorial target); hard upstream limits are
  16,384 source bytes / 24,576 rendered HTML bytes — exceeding the source
  limit makes the Hub skip the plugin entirely (that is what removed
  tsume-sleep from the catalog at v0.5.1). Enforced by
  `node tools/validate_plugin.mjs`.
- Root `README.md` — repo entry point only: pitch, screenshot, publishing
  (Plugin Hub), firmware support. **Link** into the docs above instead of
  restating their sections. The publishing note references the current
  release tag (`v` + manifest version) — the checker enforces that the tag
  appears in the root README. Its Credits section is a deliberate short
  repetition of the payload README's credit (same name + URL).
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

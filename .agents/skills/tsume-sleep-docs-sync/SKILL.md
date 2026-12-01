---
name: tsume-sleep-docs-sync
description: "Keep the tsume-sleep documentation consistent across the root README, the plugin README and DETAILS.md — wording, custom-packs section, credits, release tag, links. Use when updating docs or when a change touches docs-relevant behavior."
---

# tsume-sleep docs sync

Three files carry the same information in three ways:

- root `README.md` — project overview, publishing (Plugin Hub), firmware support,
  custom packs, credits
- `tsume-sleep.crosspoint-plugin/README.md` — install, usage, development,
  custom packs, credits
- `tsume-sleep.crosspoint-plugin/DETAILS.md` — architecture, firmware behavior,
  sleep folder management, simulator notes

Rules:

- Keep wording and flow identical across the three for the same topic. The root
  README is the short version — link to the plugin README rather than duplicating
  long sections.
- The publishing notes in the root README reference the current release tag —
  update it on every release.
- The credits section (Motohiro Isozaki dataset) stays in both READMEs.
- Docs that mention the pack location, backup behavior or the release flow must
  agree across all three.
- Check links: relative links (e.g. `assets/sleep-screen-example.png`,
  `DETAILS.md`) must resolve from the file that contains them.
- Prefer editing existing sections over adding parallel ones; keep the README
  formatting style (short intro, bold lead-ins, links to the other files).

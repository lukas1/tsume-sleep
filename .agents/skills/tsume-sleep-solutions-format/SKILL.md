---
name: tsume-sleep-solutions-format
description: "Convert a shogi collection into the tsume-sleep .solutions format — workflow, validation and import-route rules; the normative format spec lives in the plugin README. Use when converting a collection into the format or when working with data files and packs."
---

# .solutions conversion workflow

The **normative specification** of the `.solutions` format — SFEN layout,
turn field, hand encoding, PSN notation, naming convention and the import
limits — lives in the payload README (it ships with the plugin, so it is the
single source of truth). Read it before converting anything; do not restate
or fork it here:

- `tsume-sleep.crosspoint-plugin/README.md` — section *Data files*
- `tsume-sleep.crosspoint-plugin/DETAILS.md` — section *Data format*

## Task notes (implementation quirks, not spec)

- Only `.solutions` and `.csv` files are picked up from `data/`
  (`isValidDataFileName()` in `plugin.js`).
- `inferMateLength()` in `plugin.js` reads an odd number 3–13 from the file
  name; it feeds the checkbox label fallback and the legacy `types` job
  option. The page always labels the *actual* solution length, so file naming
  is a convention, not a requirement.
- Unparseable non-blank lines are skipped and counted; the per-file count is
  reported in the generation status message.
- All bundled data uses `b` (sente to move); the caption follows the SFEN
  turn field, so `w` problems are supported but untested in practice.

## Import routes

- URL import (`fetchToSd`): any size — the route for full generator files
  (~536k lines, 50–100 MB).
- Local upload: capped at **256 KB** per file by the firmware plugin write
  endpoint — recommend the URL import above that.

## Converting a collection

When asked to convert a collection (PDF book, web page, spreadsheet, KIF or
other notation) into this format:

1. Normalize every problem to the 3-field quoted line from the spec, with a
   valid SFEN and PSN (or derive one and say so — never invent moves).
2. Keep a `mate-N`-style file name if the mate length is known; otherwise use
   a descriptive name and note that the label falls back to the actual
   solution length.
3. Validate by running the unit tests (`node test/test.js`) and the simulator
   path (`tsume-sleep-simulator-test`) if the format or rendering changed.
4. If the collection is large (>256 KB), recommend the URL import rather than
   a local upload.

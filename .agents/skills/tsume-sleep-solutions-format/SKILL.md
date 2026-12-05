---
name: tsume-sleep-solutions-format
description: "The tsume-sleep .solutions format and custom pack import — SFEN, PSN notation, naming conventions, 256 KB upload cap, checkbox auto-add. Use when converting a collection into the format or when working with data files and packs."
---

# .solutions format and custom packs

All paths are relative to the repository root.

## Format

One problem per line, three `"`-quoted fields separated by `";"`:

```
"initial SFEN";"final SFEN";"PSN solution moves"
```

- **SFEN**: standard shogi SFEN — 9 rows (uppercase sente, lowercase gote,
  `+` prefix = promoted), the turn field (`b` = black = sente to move,
  `w` = white = gote to move), then the hand part (sente hand, gote
  hand; e.g. `b 2GS3Pnp -` = sente to move, sente holds 金2 銀 歩3). The board
  rows are read as-is; sente is drawn at the bottom.
- **final SFEN** (second column): not read by the plugin — the board rendered
  is always the initial position — but keep it so the file stays valid
  generator output.
- **PSN solution**: whitespace-separated moves, e.g. `S*5b K-5d G*5e` —
  `*` drop, `-` move, `x` capture, trailing `+` = promoted (drops never
  promote). Parsed and validated on import; non-blank unparseable lines are
  skipped and counted on generation, and the count is reported in the
  generation status message.
- **File names**: free — the checkbox is labelled with the file name (without
  the extension). By convention they carry the mate length (`mate3.solutions`,
  `sente-mate5.solutions`); `inferMateLength()` reads the odd number 3–13 from
  the name and is used for the label and the legacy `types` job option.
- Only `.solutions` and `.csv` files are picked up from `data/`
  (`isValidDataFileName()`).

## Import rules

- URL import (`fetchToSd`): any size — this is the route for full generator
  files (~536k lines, 50–100 MB).
- Local upload: capped at **256 KB** per file by the firmware plugin write
  endpoint — larger files must use the URL import. Uploaded files become their
  own checkbox (checked by default) like any other pack.

## Converting a collection

When asked to convert a collection (PDF book, web page, spreadsheet, KIF or
other notation) into this format:

1. Normalize every problem to a 3-field quoted line, with a valid SFEN and
   PSN (or derive one and say so — never invent moves).
2. Keep a `mate-N`-style file name if the mate length is known; otherwise use a
   descriptive name and note that the label will fall back to the actual
   solution length.
3. Validate by running the unit tests (`node test/test.js`) and the simulator
   path (`tsume-sleep-simulator-test`) if the format or rendering changed.
4. If the collection is large (>256 KB), recommend the URL import rather than
   a local upload.

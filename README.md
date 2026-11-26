# tsume-sleep — CrossPoint tsumeshogi sleep screen plugin

A CrossPoint browser plugin that writes random tsumeshogi puzzle pages to the
`/sleep/` folder for the reader's Custom sleep screen. Each page is styled
like a newspaper tsume problem, and the PSN solution is printed **upside
down** at the bottom — flip the device over to read it.

- Plugin: [`tsume-sleep.crosspoint-plugin/`](tsume-sleep.crosspoint-plugin/) —
  pure JS + JSON + data files, no build step.
- Docs: [`README.md`](tsume-sleep.crosspoint-plugin/README.md) (usage) and
  [`DETAILS.md`](tsume-sleep.crosspoint-plugin/DETAILS.md) (how it works,
  simulator testing).
- Tests: `node test/test.js`; visual preview: `test/preview.html`.

The puzzle data is sampled from the tsume-generator project's
`sente-mateN.solutions` output (SFEN + PSN solutions, one problem per line);
2500 deterministic samples per mate length are bundled in
`tsume-sleep.crosspoint-plugin/data/`.

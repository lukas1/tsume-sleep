# tsume-sleep — CrossPoint tsumeshogi sleep screen plugin

A CrossPoint browser plugin that writes random tsumeshogi puzzle pages to the
`/.sleep/` folder for the reader's Custom sleep screen. Each page is styled
like a newspaper tsume problem, and the PSN solution is printed **upside
down** at the bottom — flip the device over to read it. Existing sleep
folders (`.sleep/`, `sleep/`, `.sleep-overlay/`, `sleep-overlay/`) that hold
your own images are backed up to `*_backup/` folders before a pack is
written, and restored when the pack is deleted.

## What the sleep screen looks like

![Example generated puzzle page](assets/sleep-screen-example.png)

A generated puzzle page at 480×800. The board and task line read normally;
the PSN solution between the rules at the bottom is printed upside down —
turn the device over to read it.

- Plugin: [`tsume-sleep.crosspoint-plugin/`](tsume-sleep.crosspoint-plugin/) —
  pure JS + JSON + data files, no build step.
- Docs: [`tsume-sleep.crosspoint-plugin/README.md`](tsume-sleep.crosspoint-plugin/README.md)
  (user manual, ships with the plugin) and
  [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md) (developer reference: how it
  works, simulator testing). The payload's
  [`DETAILS.md`](tsume-sleep.crosspoint-plugin/DETAILS.md) is the short
  on-device description shown in the Plugin Hub.
- Tests: `node test/test.js`; visual preview: `test/preview.html`.
- Docs consistency: `node tools/check_docs.mjs` (release tag vs manifest,
  links/anchors, screen tables vs code; CI enforces this on every push).
- Shell tooling lint: `shellcheck test/sim-test.sh` (install:
  `brew install shellcheck` / `apt install shellcheck`; CI enforces this on
  every push).
- Contract validation: `node tools/validate_plugin.mjs --zip` (also runs in
  GitHub Actions on every push, PR and release).
- Local simulator setup: copy [`env.local.sh.example`](env.local.sh.example)
  to `env.local.sh`, fill in this machine's values, and `source env.local.sh`
  before running the tooling (`env.local.sh` is gitignored).

## Publishing (Plugin Hub)

The payload follows the [Plugin Hub plugin contract](https://github.com/crosspoint-reader/crosspoint-plugin-hub/blob/main/PLUGIN_HUB_CONTRACT.md):
stable ID `tsume-sleep`, version `MAJOR.MINOR.PATCH`, explicit `manifest.files`
allowlist, dev files outside the payload.

- **Repo topic:** the public GitHub repository carries the topic
  `crosspoint-plugin` (preferred discovery mechanism).
- **Release:** a non-draft, non-prerelease GitHub Release at tag `v0.5.2`,
  matching the manifest version. No release assets are attached — the Hub
  pins the payload files to the immutable release tag and generates the
  distribution catalog itself.
- **Immutability:** release tags are never reused or rewritten. Every
  runtime change that installed users should receive gets a new
  `MAJOR.MINOR.PATCH` version, a new tag and a new release.

## Firmware support

This is a standard browser plugin of the existing CrossPoint plugin system
(it registers via `CrossPoint.registerPlugin` and uses the documented host
APIs `writeFile`, `fetchToSd`, `pluginFile`, `registerAction` and the
same-origin file/settings endpoints). It therefore runs on **stock
CrossPoint firmware**, which advertises `firmware_family: crosspoint` and
`plugin_api` 1 — exactly what the manifest declares in `compatibility`.
No SD theme-pack or wallpaper-pack capabilities are involved; those belong
to a separate extension system that stock firmware does not implement.

The puzzle data is sampled from the tsume-generator project's
`sente-mateN.solutions` output (SFEN + PSN solutions, one problem per line);
2500 deterministic samples per mate length are bundled in
`tsume-sleep.crosspoint-plugin/data/`.

## Custom problem packs

Every `.solutions` file in the plugin's `data/` folder becomes its own
checkbox on the plugin page — import your own collections by URL or upload
them from the page and mix them freely with the bundled samples.

The normative specification of the `.solutions` format and the import limits
(256 KB local-upload cap, any-size URL import) lives in the
[plugin README — Data files](tsume-sleep.crosspoint-plugin/README.md#data-files),
with the data pipeline in [`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md#data-format);
this README deliberately does not restate it.

**Have a collection in another form** — a PDF problem book, a web page, a
spreadsheet, KIF or some other move notation? Give an AI agent the link to
this repository — <https://github.com/lukas1/tsume-sleep> — and ask it to
convert the collection; the plugin README is the complete spec to follow.

## Credits

The problem dataset was originally published by Motohiro Isozaki (yaneurao)
on his official blog:
[https://yaneuraou.yaneu.com/2020/12/25/christmas-present/](https://yaneuraou.yaneu.com/2020/12/25/christmas-present/)

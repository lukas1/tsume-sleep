# tsume-sleep — developer reference

Technical documentation for contributors and coding agents: how the plugin
works, the formats involved, and how to run it in the CrossPoint simulator.
User-facing behaviour is documented in the payload
[`README.md`](../tsume-sleep.crosspoint-plugin/README.md) (it ships with the
plugin); this file is repository-only and never installed on a device. The
short on-device description is
[`DETAILS.md`](../tsume-sleep.crosspoint-plugin/DETAILS.md).

## Architecture

CrossPoint plugins are browser-side JavaScript: `plugin.js` runs in the
reader's web UI (the Settings page mount point), with the `CrossPoint.registerPlugin`
host API (`api.pluginFile`, `api.writeFile`, `api.fetchToSd`,
`api.registerAction`, …). All shogi logic — SFEN parsing, piece rendering,
reservoir sampling, BMP encoding — lives in plain, dependency-free JS so the
same code runs in the browser and under Node for tests
(`plugin.js` exports its core as `window.TsumeSleep` in the browser and as
`module.exports` under Node).

Generation flow:

1. `pickProblems(files, count)` — for each selected data file, stream
   `data/<file>` through the device's `/download?path=…` endpoint and
   reservoir-sample up to `count` problems per file (the largest share any
   file can take). Lines are split on `\n`, parsed, and non-blank unparseable
   lines are skipped and counted — the per-file counts are reported in the
   generation status message. Shares of the pack are then allocated
   proportional to the true problem count per file (`allocateProportional`,
   largest-remainder method, capped at each file's size, surplus
   redistributed), so the mix is unbiased across packs of very different
   sizes and no share is stranded when a small pack runs dry. A pack much
   smaller than the others contributes proportionally little — possibly
   zero problems. Each file's
   sample is shuffled down to its share; the pooled sample is shuffled and
   trimmed to `count` (`fitPool`); when the selected packs hold fewer
   parseable puzzles than `count` the pack is generated with exactly the
   available puzzles — the pool is never padded, and the status message
   reports the shortfall.
   Sampling happens first so a failing pack never touches the folders below.
2. `prepareSleepFolders()` — snapshot the SD card's sleep folders, plan the
   cleanup/backup ops and execute them (see *Sleep folder management* below).
3. `renderToCanvas(canvas, W, H, problem, opts)` — draws one page.
4. `encodeMonoBmp(rgba, W, H)` — 1-bit BMP, bottom-up, palette 0 = black /
   1 = white, luminance threshold 150.
5. `api.writeFile('/.sleep/tsume-sleep-NN.bmp', base64)` — absolute paths
   pass `protectedpaths::isPluginPath()`, and the plugin write endpoint
   creates missing parent folders, which is how the hidden `/.sleep/`
   folder comes into existence (`/mkdir` refuses dot names).

Nothing is written until the user presses **Generate pack** (or a `fill` job
arrives). `config.json` is stored in the plugin folder and re-read on every
page load.

## Sleep screen behaviour (firmware)

From `src/activities/boot_sleep/SleepActivity.cpp`: with `sleepScreen = 2`
(Custom), the reader shows `/sleep.bmp` if it exists; otherwise it cycles a
*random union* of the valid images found in **both** `/.sleep/` and `/sleep/`
(no immediate repeats). Dot-named files inside those folders are skipped,
and `/.sleep`-style hidden folders are listed even though the web file
manager hides them. Transparent overlays use `/.sleep-overlay/` with
`/sleep-overlay/` as legacy fallback. Images with the exact screen
dimensions take the fast path — no scaling — which is why the pack is
rendered at the detected native size.

Because the two standard folders are *merged* by the reader, your own images
in either one would show up alongside the pack. That is the whole reason
for the backup step below.

## Sleep folder management

The firmware web API has no endpoint that renames or moves a *folder*
(`/rename` and `/move` are file-only, and WebDAV `MOVE` refuses dot-named
paths), and `/mkdir` refuses dot names. So the plugin treats folder moves
as a *plan of primitive file ops* that the endpoints do support:

| op | endpoint | notes |
| --- | --- | --- |
| `rmfile` | `POST /delete` | dot names allowed; "not found" is not an error |
| `rmdir` | `POST /delete` | only empty folders; dot names allowed |
| `mkdir` | `POST /mkdir` | one level, non-hidden names only |
| `sentinel` | plugin write (`api.writeFile`) | writes a 1-byte `.tsume-sleep-keep` marker; the write endpoint auto-creates the parent — this is how hidden folders are created |
| `move` | `POST /move` | file only; destination folder must exist and not be hidden |
| `rename` | `POST /rename` | file only, within its folder; non-hidden names — used to disambiguate a name collision before a move |
| `copy` | `GET /download` + `POST /upload?path=…&overwrite=1` | the browser downloads the file into memory and uploads it as one Blob — the whole file is buffered in the browser, which is fine for sleep-screen-sized images; used for files whose *destination* folder is hidden, which `/move` refuses |

Planning (`planGenerateSleepFolders` / `planDeleteSleepFolders`, exported
and unit-tested) works on a snapshot tree of the eight known folders and
emits the ops in an order that always respects the endpoint rules — the
destination folder exists before anything moves into it, the sentinel
precedes the first `copy` into a hidden folder, and the marker is removed
only after the last move. Nothing is ever deleted before it has been
safely moved; a collision keeps both copies via a ` (1)`-style rename.

Snapshot caveats (firmware behaviour): `GET /api/files` answers `200 []` for
a missing folder exactly as for an empty one, and hides dot-named entries
unless *Show hidden files* is on. So the plugin probes each of the eight
known folder names directly instead of scanning the card root, and a folder
that is empty or holds only hidden files is treated as empty. The one
consequence: if a sleep folder contains *hidden files* the plugin cannot
see, the final `rmdir` of that folder fails with "folder not empty" — the
plugin then reports a warning and leaves those files exactly where they
were (the reader skips dot-named files, so a leftover hidden file does not
show up as a sleep screen). No user file is ever deleted in that situation.

Delete/restore only runs when the pack was actually a folder's whole
content: at least one of `/.sleep/` or `/sleep/` must have had pack images
removed *and* been left empty. A `*_backup` folder with any other name
(e.g. `books_backup/`) is never touched.

## Screen sizes

`/api/status` reports `device`:

| `device` | Screen (portrait) |
| --- | --- |
| `X4`, `xteink_x4_pro`, `xteink_x4_classic`, `sticky`, `m5stack_paper_mono`, `metalio_eink4`, `picco` | 480×800 |
| `X3`, `xteink_x3`, `xteink_x3_uc8279` | 528×792 |
| `eego_a4` | 552×768 |
| `metalio_eink4_plus` | 684×1216 |

The page offers **Auto** (the mapping above) or a forced size, so a wrong
device string never breaks generation — worst case the images are scaled by
the firmware. The authoritative table lives in `DEVICE_SCREEN`/`SCREENS` in
`plugin.js`; `tools/check_docs.mjs` machine-checks this table and the
payload README's forced-size list against the code.

## Page layout

Everything is laid out relative to a reference width of 480 px
(`s = W / 480`), so the same code produces balanced pages on every supported
screen:

```
 ┌────────────────────────────┐
 │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ │
 │ ▬ TSUME SHOGI ▬            │  double rule masthead
 │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ │
 │ ♖ 持駒: 桂 歩               │  gote hand (above the board)
 │  9 8 7 6 5 4 3 2 1         │
 │ ┌──────────────────────┐   │
 │ │   9×9 board + a…i    │   │  plain kanji; gote pieces rotated
 │ └──────────────────────┘   │  180° to mark the side
 │ 持駒: 飛 歩3 ♗             │  sente hand (below the board)
 │ Sente to play and mate in 5│  task line
 │ ─────────────────────────  │  thin rule
 │  ˙˙˙ upside-down solution ˙˙˙ │  PSN moves rotated 180°
 │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ │  thick rule
 └────────────────────────────┘
```

The task line names the side to move from the SFEN turn field (`b` →
"Sente to play…", `w` → "Gote to play…"); all bundled packs are
sente-to-move, so they always read "Sente".

The solution line is centred between the two rules and drawn with
`ctx.rotate(π)` about the band centre, so the whole image stays upright while
only the moves are inverted. Long solutions wrap to two lines at the
mid-token boundary, each line font-fitted independently; when that happens
the band grows from 56 px to 76 px (scaled) so the two lines never crowd
each other.

Fonts are the canvas defaults (serif for the page, matching the newspaper
style); no web fonts are shipped, so rendering is deterministic across
devices.

## Data format

The user-facing specification of the `.solutions` format (what users need to
write their own packs) lives in the payload README's *Data files* section.
This section covers the technical side.

`sente-mateN.solutions` (from the tsume-generator project, which solves with
`TsumeSolver.kts` / `TsumeGenerator.main.kts`):

```
"lns+R4l/1p1p5/p1pkppB1p/6p2/1R7/6P1P/P1PPnPS2/2+b1G1g2/L3K1sNL b 2GS3Pnp 51";"…final SFEN…";"S*5b K-5d G*5e"
```

- SFEN: 9 rows from the gote perspective (top = rank a… row 0), uppercase
  sente / lowercase gote pieces, `+` prefix for promotion, then the turn
  field (`b` = black = sente to move, `w` = white = gote to move), a single
  case-split hand field (next bullet) and an optional, ignored trailing move
  number (`51` in the example).
- The hand field `2GS3Pnp` means sente holds 2 金, 1 銀, 3 歩 and gote holds
  1 桂, 1 歩 (`-` = none).
- The PSN move string is whitespace-separated: `[+]<piece><-|*|x><file><rank>[+]`
  (drops use `*`, captures `x`, moves `-`; a trailing `+` means the piece
  promoted, except drops never do).
- The *second* column (final SFEN) is not used — the board shown is the
  initial position.

Mate length is inferred from the file name (`mate3.solutions` → 3, etc.).
Note that a `mateN` file can contain a handful of *shorter* mates (a position
aimed at mate in N that is actually faster); those are kept and the page
labels the real length, so the caption always matches the printed solution.

Reservoir sampling keeps exactly the requested number of problems regardless
of file size: each line i is kept with probability `min(n, i+1)/…` — standard
Algorithm R — so the sample is uniform over the whole file with one pass and
O(n) memory.

## 1-bit BMP

Hand-encoded (no library): 14-byte file header + 40-byte BITMAPINFOHEADER +
8-byte palette (index 0 black, index 1 white), rows bottom-up, each row padded
to 4 bytes. This is exactly what the firmware's sleep-screen decoder expects
for the fast path. Hand lines are re-thresholded in their own bounding box at
a higher cutoff (190) before encoding, so the Mincho hairline inside 日
survives 1-bit conversion — at the page-wide cutoff a hand 香 would rasterise
as 杏; the page-wide threshold stays 150.

## Endpoints used

| Endpoint | Use |
| --- | --- |
| `GET /api/status` | device name for screen detection |
| `GET /api/files?path=…` | list the sleep folders and plugin `data/` (200 `[]` for missing *and* empty folders; dot entries hidden) |
| `GET /download?path=…` | stream data files for sampling (Content-Length gives the total), and fetch a file for a `copy` into a hidden folder |
| `POST /upload?path=…&overwrite=1` | put a `copy`ed file into a hidden destination folder (the browser buffers the whole file in memory before uploading — fine for sleep-screen-sized images) |
| `POST /move?path=…&dest=…` | move one file into a (non-hidden) folder during a backup/restore |
| `POST /rename?path=…&name=…` | disambiguate a same-name collision before a move |
| `POST /mkdir?name=…&path=…` | create a non-hidden backup folder |
| `POST /delete?path=…` | remove old pack files, empty folders, and the `.tsume-sleep-keep` marker |
| `GET /api/settings?keys=sleepScreen` | check the sleep screen mode (answers with an **array** of `{key, value, …}` descriptors — find the `sleepScreen` entry and read its `value`) |
| `POST /api/settings` | one-click fix to `sleepScreen = 2` |
| `POST /api/plugin-fs` | write `/.sleep/*.bmp`, the `.tsume-sleep-keep` marker (parent folder auto-created), `config.json` and uploaded data files (via `api.writeFile`; 256 KB cap per file) |
| `POST /api/fetch` | device-side download of imported data URLs (via `api.fetchToSd`) |

## Plugin Hub publishing

The payload follows the
[Plugin Hub plugin contract](https://github.com/crosspoint-reader/crosspoint-plugin-hub/blob/main/PLUGIN_HUB_CONTRACT.md):
stable ID `tsume-sleep`, `manifest.files` allowlist, both Markdown files
declared. The Hub catalog builder
([`build_catalog.py`](https://github.com/crosspoint-reader/crosspoint-plugin-hub/blob/main/tools/build_catalog.py))
fetches the tagged `DETAILS.md` via `GitHubClient.text_file()` and renders it
to HTML with a small subset renderer (`markdown_details_to_html`); its hard
limits are **16,384 source bytes** and **24,576 rendered HTML bytes**. An
oversized source raises `CatalogError`, which `discover_plugins()` catches —
the plugin is silently skipped (this is what removed tsume-sleep from the
Community catalog at v0.5.1, when `DETAILS.md` was a 16,470-byte technical
document). `tools/validate_plugin.mjs` enforces both limits locally with a
dependency-free port of the upstream renderer (`tools/plugin_details.mjs`);
the editorial budget for this repository is **2,048 source bytes** — keep
`DETAILS.md` a short, standalone user-facing description (the on-device
renderer supports paragraphs, H1–H3, `- ` lists, bold/italic; inline
backticks are stripped, tables/code/links are not supported).

## Testing in the simulator

The simulator (`crosspoint-simulator`) builds the reader firmware natively
with PlatformIO and SDL2; `tools/run_plugin.py` copies the plugin folder onto
a virtual SD card and enables the plugin settings. The firmware exposes its
web server on `http://127.0.0.1:8080` once it has a network, so the plugin
page is driven from a real browser (headless Chrome over CDP) — exactly the
way a user would use it.

### Host setup

- One-time host deps: `pip install platformio`; SDL2 via `brew install sdl2`
  (macOS) or `apt install libsdl2-dev` (Debian/Ubuntu); Chrome or Chromium
  for the CDP driver (or set `CHROME_BIN`).
- Machine-local settings (paths to the checkouts, `pio`, Chrome): copy
  `env.local.sh.example` to `env.local.sh` (gitignored), edit it, and
  `source env.local.sh` before running the simulator tooling — env vars do
  not persist across shell calls, so source it in the same command.
- Add the simulator environments to `crosspoint-reader/platformio.ini`
  (see `crosspoint-simulator/sample-platformio-macos.ini`), then build:

  ```sh
  cd crosspoint-reader
  pio run -e simulator               # X4, 480x800
  pio run -e simulator_x3            # X3, 528x792
  pio run -e simulator_x4_pro        # X4 Pro, 480x800
  pio run -e simulator_eego_a4       # EEGO A4, 552x768
  ```

### Running a pack generation

Start the simulator with the plugin on a kept SD card and bring up the web
server via Home > File Transfer > Create Hotspot (scripted); the default
layout is three sibling directories (crosspoint-reader, crosspoint-simulator,
tsume-sleep) — adjust paths or set `CROSSPOINT_FIRMWARE_DIR` /
`CROSSPOINT_SIMULATOR_DIR` otherwise:

```sh
python3 ../crosspoint-simulator/tools/run_plugin.py \
  ../tsume-sleep/tsume-sleep.crosspoint-plugin --headless --sd /tmp/sim-sd \
  --program .pio/build/simulator/program \
  --script '0:WAIT:Entering activity: Home;400:DOWN;700:DOWN;1000:DOWN;1300:ENTER;\
            400:WAIT:Entering activity: NetworkModeSelection;\
            400:DOWN;700:DOWN;1000:ENTER;400:WAIT:Access Point started!'
```

In another terminal, generate a pack through the real plugin page:

```sh
node test/cdp-plugin.mjs http://127.0.0.1:8080 tsume-sleep /tmp/tsume-x4
```

Input-script notes (cost some runs): times after a `WAIT` all count from that
WAIT's match, not from the previous step; and the EEGO A4 has no physical
confirm key — `Return` is disabled there, so navigate Home/File Transfer with
`TAP` touches (e.g. `TAP:276,570` then `TAP:276,310` on Create Hotspot at its
552x768 layout) instead of `ENTER`.

`test/sim-test.sh` automates build + hotspot + generate + dimension check for
one board (it verifies the pack lands in `.sleep/`). It is path-portable —
see its header comment for the env vars (`CROSSPOINT_FIRMWARE_DIR`,
`CROSSPOINT_SIMULATOR_DIR`, `PIO`, `SIM_PROGRAM`) — and keeps its scratch
space in a temporary folder that is removed on exit. To verify the sleep
screen itself, run the same SD card once more with
`…;1200:SLEEP;2600:SHOT:/tmp/sleep.bmp;…` after the AP wait — the firmware
logs `Loading: /.sleep/tsume-sleep-NN.bmp … drawing to 0 x 0` (exact screen
size, no scaling) and the screenshot shows a random puzzle page; rotate the
image 180° to read the solution. `tsume-sleep-05`, `-16`, … were observed
across runs, confirming the pack cycles.

Verified in the simulator: **X4** (480x800, plus the sleep screen), **X3**
(528x792), **X4 Pro** (480x800), **EEGO A4** (552x768) — each reported its
`/api/status` device name, auto-detected the right screen, and wrote a 20
image pack of 1-bit BMPs at the native dimensions. The backup/restore dance
(user images pre-seeded in the sleep folders, then generate, inspect the
`_backup/` folders, delete the pack, inspect the restored folders) was also
verified on the X4 simulator.

## Unit tests, preview and CDP driver

- `node test/test.js` — SFEN/PSN parsing, sampling, allocation, BMP encoder,
  screen mapping, sleep-folder planning/execution (ops replayed against a
  fake device that mirrors the firmware endpoints), the publishing validator's
  details-size checks, and a headless render smoke test.
- Serve the repo (`python3 -m http.server`), open `test/preview.html` for the
  exact pages the plugin writes, at every supported size, with and without
  the device flipped.
- `test/cdp-plugin.mjs <base-url> <plugin> <out-prefix>` — drives the real
  plugin page in headless Chrome over CDP: loads `/plugins`, screenshots it,
  clicks **Generate pack**, waits for the status line. Chrome is resolved via
  `$CHROME_BIN`, then `PATH`, then platform defaults; the debug port is
  auto-picked (`$CDP_PORT` to force one) and the profile is a temporary
  folder.
- `node tools/check_docs.mjs` — docs consistency (release tag vs manifest,
  links/anchors, screen tables vs `plugin.js`).
- `node tools/validate_plugin.mjs --zip dist/tsume-sleep-verify.zip` —
  Plugin Hub contract validation plus a byte-verified ZIP of the declared
  install set.

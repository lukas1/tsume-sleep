# tsume-sleep — technical details

This document explains how the plugin works, the formats involved, and how to
run it in the CrossPoint simulator.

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

1. `pickProblems(type, count)` — for each required mate length, stream
   `data/<file>` through the device's `/download?path=…` endpoint and
   reservoir-sample exactly `ceil(count / lengths)` problems per file. Lines
   are split on `\n`, parsed, and unparseable lines are skipped silently.
2. `renderToCanvas(canvas, W, H, problem, opts)` — draws one page.
3. `encodeMonoBmp(rgba, W, H)` — 1-bit BMP, bottom-up, palette 0 = black /
   1 = white, luminance threshold 150.
4. `api.writeFile('/sleep/tsume-sleep-NN.bmp', base64)` — absolute paths pass
   `protectedpaths::isPluginPath()`, so the plugin writes directly into the
   sleep folder.

Nothing is written until the user presses **Generate pack** (or a `fill` job
arrives). `config.json` is stored in the plugin folder and re-read on every
page load.

## Sleep screen behaviour (firmware)

From `src/activities/boot_sleep/SleepActivity.cpp`: with `sleepScreen = 2`
(Custom), the reader shows `/sleep.bmp` if it exists; otherwise it cycles the
files in `/sleep/` at random (no immediate repeats). Images with the exact
screen dimensions take the fast path — no scaling — which is why the pack is
rendered at the detected native size.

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
the firmware.

## Page layout

Everything is laid out relative to a reference width of 480 px
(`s = W / 480`), so the same code produces balanced pages on every supported
screen:

```
 ┌────────────────────────────┐
 │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ │
 │ ▬ TSUME SHOGI ▬            │  double rule masthead
 │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ │
 │ ○ 持駒: 桂 歩               │  gote hand (above the board)
 │  9 8 7 6 5 4 3 2 1         │
 │ ┌──────────────────────┐   │
 │ │   9×9 board + a…i    │   │  piece tiles: outline, kanji,
 │ └──────────────────────┘   │  promotion tint handled by the piece set
 │ ● 持駒: 飛 歩3             │  sente hand (below the board)
 │ Sente to play and mate in 5│  task line
 │ ─────────────────────────  │  thin rule
 │  ˙˙˙ upside-down solution ˙˙˙ │  PSN moves rotated 180°
 │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬ │  thick rule
 └────────────────────────────┘
```

The solution line is centred between the two rules and drawn with
`ctx.rotate(π)` about the band centre, so the whole image stays upright while
only the moves are inverted. Long solutions wrap to two lines at the
mid-token boundary and each line is font-fitted independently.

Fonts are the canvas defaults (serif for the page, matching the newspaper
style); no web fonts are shipped, so rendering is deterministic across
devices.

## Data format

`sente-mateN.solutions` (from the tsume-generator project, which solves with
`TsumeSolver.kts` / `TsumeGenerator.main.kts`):

```
"lns+R4l/1p1p5/p1pkppB1p/6p2/1R7/6P1P/P1PPnPS2/2+b1G1g2/L3K1sNL b 2GS3Pnp 51";"…final SFEN…";"S*5b K-5d G*5e"
```

- SFEN: 9 rows from the gote perspective (top = rank a… row 0), uppercase
  sente / lowercase gote pieces, `+` prefix for promotion, then side to move,
  sente hand, gote hand, turn, move number.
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
for the fast path.

## Endpoints used

| Endpoint | Use |
| --- | --- |
| `GET /api/status` | device name for screen detection |
| `GET /api/files?path=…` | list `/`, `/sleep`, plugin `data/` |
| `GET /download?path=…` | stream data files for sampling (Content-Length gives the total) |
| `POST /mkdir?name=…` | create `/sleep` if missing |
| `POST /delete?path=…` | remove old pack files (only `tsume-sleep-\d{2}\.bmp`) |
| `GET /api/settings?keys=sleepScreen` | check the sleep screen mode |
| `POST /api/settings` | one-click fix to `sleepScreen = 2` |
| `POST /api/plugin-fs` | write `/sleep/*.bmp` and `config.json` (via `api.writeFile`) |
| `POST /api/fetch` | device-side download of imported data URLs (via `api.fetchToSd`) |

## Testing in the simulator

The simulator (`crosspoint-simulator`) builds the reader firmware natively
with PlatformIO and SDL2; `tools/run_plugin.py` copies a plugin folder onto a
virtual SD card, enables the plugin settings, and opens the plugin page in a
browser.

```sh
# one-time host deps
brew install sdl2
python3 -m pip install platformio

# build the native simulator (default X4 board)
cd crosspoint-reader
pio run -e simulator

# run the plugin (temporary SD card; use --sd <path> to keep it between runs)
python3 ../crosspoint-simulator/tools/run_plugin.py \
  ../tsume-sleep/tsume-sleep.crosspoint-plugin --open
```

Other boards are selected with compile definitions, e.g.

```sh
pio run -e simulator -D SIMULATOR_DEVICE_X3        # 528x792
pio run -e simulator -D SIMULATOR_DEVICE_X4_PRO    # 480x800, touch
pio run -e simulator -D SIMULATOR_DEVICE_EEGO_A4   # 552x768
```

and then the same `run_plugin.py` command. To verify the sleep screen itself,
power-cycle the simulator window (it boots into the sleep activity) after a
pack has been generated — a random `tsume-sleep-NN.bmp` is shown, and the
solution reads correctly when the window image is rotated 180°.

Unit tests: `node test/test.js` (parsing, sampling, encoder, mapping).
Visual check: `test/preview.html` (serve the repo, e.g.
`python3 -m http.server`), which renders the first problem of each data file
at every supported size, shown both normally and with the device flipped.

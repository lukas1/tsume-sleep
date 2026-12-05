# tsume-sleep

A CrossPoint reader plugin that turns the lock/sleep screen into a random
tsumeshogi puzzle page — styled after a classic newspaper problem page — with
the solution printed **upside down** at the bottom, so you have to flip the
device over to read it.

Instead of one static image, it writes a *pack* of 1–100 images to
`/.sleep/`. The reader's **Custom** sleep screen picks a different image at
random every time you sleep, so you get a fresh puzzle every lock.

Made for the XTEINK X4 family (480x800) with support for X3 (528x792), EEGO
A4 (552x768) and Metalio E-Ink 4 Plus (684x1216).

## Install

If your reader has the Plugin Hub installed, the plugin is also available
from its Community catalog (Home → Plugins) — no manual copy needed.
Otherwise the files in `tsume-sleep.crosspoint-plugin/` are the whole plugin —
no build step. Copy them to `/plugins/tsume-sleep/` on the SD card, or create
that folder in the reader's web file manager and upload the files into it.

1. Open the reader's web UI (e.g. `http://10.11.99.1/`) and go to
   **Settings → tsume shogi sleep screen**.
2. Tick the problem packs to include: every file in `data/` gets a
   checkbox (named after the file), all checked by default — any
   combination works, and a newly imported pack gets its own checkbox.
3. Set the **pack size** (1–100 images; default 20).
4. Press **Generate pack**. The first run streams the data files and takes a
   minute or two; afterwards generation is instant from the bundled samples.

That's it. When the reader sleeps it now shows a random puzzle from the pack.
Flip the reader over to read the solution.

To remove the images: **Delete pack & restore backups** (only this
plugin's `tsume-sleep-NN.bmp` files are deleted, nothing else). If the
pack was the only content of a sleep folder, any `*_backup/` folders the
plugin made (see below) are moved back to their original names.

## What the plugin does

- Picks `N` random problems from the `.solutions` data files (see below) using
  reservoir sampling over the streamed file — a 100 MB file is never held in
  memory.
- Draws each problem on a canvas: newspaper masthead, 9×9 board with printed
  coordinates, captured pieces (持駒) above and below, and the task line
  "Sente to play and mate in N" — the side follows the SFEN's turn field
  (`b` = sente to move, `w` = gote to move).
- Prints the PSN solution (e.g. `G*8c Kx8c N*7e K-9b +Rx8a`) between two rules at
  the bottom, **rotated 180°** so it reads normally only when the device is
  upside down.
- Encodes the page as a 1-bit BMP with the exact screen dimensions of your
  device (auto-detected, overridable) and writes it to
  `/.sleep/tsume-sleep-NN.bmp` via the device's web API.

The reader cycles the valid images it finds in **both** `/.sleep/` and
`/sleep/` (it prefers `/sleep.bmp` at the card root above both), so if you
have other sleep images in either folder they show up alongside the pack —
which is why the plugin moves them into backup folders (next section).
If you have a `sleep.bmp` at the card root the pack will not be used; the
plugin warns about this on its page. The sleep screen must be set to
**Custom**; if it isn't, the plugin offers a one-click fix.

## Sleep folders and backups

The reader knows four sleep folders: `/.sleep/` and `/sleep/` (standard
sleep screens) and `/.sleep-overlay/` and `/sleep-overlay/` (transparent
sleep overlays). So that the pack gets a folder to itself and your own
images are never lost, the plugin manages those folders:

**When you generate a pack**, before any file is written the plugin:

1. deletes old `tsume-sleep-NN.bmp` images from `/.sleep/` and `/sleep/`
   (plugin versions before 0.5 wrote the pack to `/sleep/`), and removes a
   folder if that left it empty — other files in the folder are never
   touched;
2. moves every one of the four folders that still contains other files
   into a sibling with `_backup` appended: `/.sleep/` → `/.sleep_backup/`,
   `/sleep/` → `/sleep_backup/`, `/.sleep-overlay/` →
   `/.sleep-overlay_backup/`, `/sleep-overlay/` → `/sleep-overlay_backup/`.
   Existing backups are merged into, and a same-named file keeps both
   copies (the newcomer gets a ` (1)` suffix). Subfolders are moved along;
3. writes the new pack into `/.sleep/`, creating the folder if needed.

**When you delete the pack**, the `tsume-sleep-NN.bmp` files are removed
from `/.sleep/` and `/sleep/`, and if that emptied one of them, the
`_backup` folders are moved back to their original names. No folder with a
`_backup` suffix other than those four is ever renamed (a `books_backup/`
yours stays where it is).

## Data files

The plugin ships with 2500 deterministic samples of each mate length in
`data/` (from the tsume-generator project, seed 20261126), enough for a pack
of 100. It also supports **custom tsume shogi packs**: any additional
`.solutions` file in `data/` becomes its own checkbox, so your own
collections can be added and mixed in freely. When several files are
ticked, each file's share of the pack is proportional to how many problems
it holds, so small packs never crowd out big ones — and a very small pack
ticked alongside much larger ones may contribute few or no problems;
its share is proportional to its size. Add them from the plugin page:

- **Import data** (URL): paste an http/https URL and the device downloads
  the file into `data/` with `fetchToSd` — no computer needed, and it works
  for the full generator files (≈536k lines, 50–100 MB).
- **Upload from computer**: pick a local file and it is written into `data/`
  from the browser. The firmware's plugin write endpoint caps this at
  **256 KB** per file — for larger files use the URL import.

**Have a collection in another form** — a PDF problem book, a web page, a
spreadsheet, KIF or some other move notation? The fastest route is to give
an AI agent the link to this repository —
<https://github.com/lukas1/tsume-sleep> — and ask it to convert your
collection into the format below; the specification is complete in this
section and in `DETAILS.md`.

Format (one problem per line, `";"`-separated, quoted):

```
"initial SFEN";"final SFEN";"PSN solution moves"
```

- SFEN: standard shogi SFEN — 9 rows of the position (uppercase sente,
  lowercase gote, `+` prefix = promoted), then the turn field (`b` = black =
  sente to move, `w` = white = gote to move) and a **single hand field**: one
  case-split string where uppercase letters are sente pieces and lowercase
  are gote pieces, with an optional count before each piece (`2GS3Pnp` =
  sente holds 2 金, 1 銀, 3 歩 and gote holds 1 桂, 1 歩; `-` = no pieces
  at all). A trailing move number is allowed and ignored, e.g.
  `b 2GS3Pnp 51`.
- The second column (final SFEN) is not read by the plugin — the board
  rendered is always the initial position — but keep it so the file stays
  a valid generator output.
- PSN solution: whitespace-separated moves, e.g. `S*5b K-5d G*5e` —
  `*` drop, `-` move, `x` capture, trailing `+` = promoted (drops never
  promote).
- File names are free — the checkbox is labelled with the file name
  (without the extension); by convention they contain the target mate
  length, e.g. `mate3.solutions` or `sente-mate5.solutions`. The page
  always labels the *actual* solution length, so a file's occasional
  shorter mates are labelled correctly.

## Plugin page options

| Option | Meaning |
| --- | --- |
| Problem packs | one checkbox per data file in `data/` (named after the file) — tick any combination (all checked by default) |
| Pack size | 1–100 images per pack — when the selected packs hold fewer valid puzzles than this, a smaller pack is written and the status line says so |
| Show solution | omit the upside-down solution line (puzzle-only screens) |
| Screen | auto-detect, or force 480x800 / 528x792 / 552x768 / 684x1216 |
| Import data | download a data file from a URL (any size), or upload a local `.solutions`/`.csv` file up to 256 KB |

## Jobs

The plugin registers two actions for the CrossPoint job queue
(`POST /api/plugin-jobs`):

- `{"plugin":"tsume-sleep","action":"fill","files":["mate3.solutions","mate9.solutions"],"count":20}` —
  generate a pack from the given data files. Legacy `"types":[3,9]` /
  `"type":5` select the files whose mate length matches; without either the
  page's checkbox selection is used.
- `{"plugin":"tsume-sleep","action":"clean"}` — delete the pack and restore
  any `*_backup/` folders made by the plugin.

## Credits

The problem dataset was originally published by Motohiro Isozaki (yaneurao):
<https://yaneuraou.yaneu.com/2020-12-25/christmas-present/>

## Development

- Machine-local settings: copy `env.local.sh.example` to `env.local.sh` (gitignored),
  fill in this machine's paths, and `source env.local.sh` before running the
  simulator tooling — see the file's header for details.
- `node test/test.js` — SFEN/PSN parsing, sampling, BMP encoder, screen
  mapping, sleep-folder planning/execution (ops replayed against a fake
  device that mirrors the firmware endpoints), and a headless render smoke
  test.
- Serve the repo (`python3 -m http.server`), open `test/preview.html` for the
  exact pages the plugin writes, at every supported size, with and without
  the device flipped.
- `test/cdp-plugin.mjs <base-url> <plugin> <out-prefix>` — drives the real
  plugin page in headless Chrome over CDP: loads `/plugins`, screenshots it,
  clicks **Generate pack**, waits for the status line. Used for the
  simulator runs below. Chrome is resolved via `$CHROME_BIN`, then `PATH`,
  then platform defaults; the debug port is auto-picked (`$CDP_PORT` to
  force one) and the profile is a temporary folder.
- `test/sim-test.sh <env> <device> <w,h> [confirm-key] [port]` — build + run
  the simulator, generate a pack through the browser, verify every file's
  dimensions. Run from anywhere; it finds the firmware/simulator checkouts
  next to this repo (or via `CROSSPOINT_FIRMWARE_DIR` /
  `CROSSPOINT_SIMULATOR_DIR`) and the `pio` executable (or `$PIO`). See the
  script's header comment for all options.
- See `DETAILS.md` for the rendering and data pipeline.

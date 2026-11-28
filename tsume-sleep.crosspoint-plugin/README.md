# tsume-sleep

A CrossPoint reader plugin that turns the lock/sleep screen into a random
tsumeshogi puzzle page — styled after a classic newspaper problem page — with
the solution printed **upside down** at the bottom, so you have to flip the
device over to read it.

Instead of one static image, it writes a *pack* of 1–100 images to `/sleep/`.
The reader's **Custom** sleep screen picks a different image at random every
time you sleep, so you get a fresh puzzle every lock.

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

To remove the images: **Delete pack from /sleep/** (only this plugin's
`tsume-sleep-NN.bmp` files are deleted, nothing else in `/sleep/`).

## What the plugin does

- Picks `N` random problems from the `.solutions` data files (see below) using
  reservoir sampling over the streamed file — a 100 MB file is never held in
  memory.
- Draws each problem on a canvas: newspaper masthead, 9×9 board with printed
  coordinates, captured pieces (持駒) above and below, and the task line
  "Sente to play and mate in N".
- Prints the PSN solution (e.g. `G*8c Kx8c N*7e K-9b +Rx8a`) between two rules at
  the bottom, **rotated 180°** so it reads normally only when the device is
  upside down.
- Encodes the page as a 1-bit BMP with the exact screen dimensions of your
  device (auto-detected, overridable) and writes it to
  `/sleep/tsume-sleep-NN.bmp` via the device's web API.

The reader shows `/sleep.bmp` in preference to the `/sleep/` folder, so if you
have a `sleep.bmp` at the card root the pack will not be used — the plugin
warns about this on its page. The sleep screen must be set to **Custom**; if
it isn't, the plugin offers a one-click fix.

## Data files

The plugin ships with 2500 deterministic samples of each mate length in
`data/` (from the tsume-generator project, seed 20261126), enough for a pack
of 100. More problem packs can be added from the plugin page:

- **Import data** (URL): paste an http/https URL and the device downloads
  the file into `data/` with `fetchToSd` — no computer needed, and it works
  for the full generator files (≈536k lines, 50–100 MB).
- **Upload from computer**: pick a local file and it is written into `data/`
  from the browser. The firmware's plugin write endpoint caps this at
  **256 KB** per file — for larger files use the URL import.

Format (one problem per line, `";"`-separated, quoted):

```
"initial SFEN";"final SFEN";"PSN solution moves"
```

The mate length is inferred from the file name (`mate3.solutions`,
`sente-mate5.solutions`, `mate9`, `mate11`, …). The page always labels the
*actual* solution length, so a file's occasional shorter mates are labelled
correctly.

## Plugin page options

| Option | Meaning |
| --- | --- |
| Problem packs | one checkbox per data file in `data/` (named after the file) — tick any combination (all checked by default) |
| Pack size | 1–100 images per pack |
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
- `{"plugin":"tsume-sleep","action":"clean"}` — delete the pack.

## Development

- `node test/test.js` — SFEN/PSN parsing, sampling, BMP encoder, screen
  mapping, and a headless render smoke test.
- Serve the repo (`python3 -m http.server`), open `test/preview.html` for the
  exact pages the plugin writes, at every supported size, with and without
  the device flipped.
- `test/cdp-plugin.mjs <base-url> <plugin> <out-prefix>` — drives the real
  plugin page in headless Chrome over CDP: loads `/plugins`, screenshots it,
  clicks **Generate pack**, waits for the status line. Used for the
  simulator runs below.
- `test/sim-test.sh <env> <program-dir> <device> <w,h>` — build + run the
  simulator, generate a pack through the browser, verify every file's
  dimensions. Run from the firmware repo.
- See `DETAILS.md` for the rendering and data pipeline.

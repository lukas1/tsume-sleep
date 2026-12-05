---
name: tsume-sleep-visual-check
description: "Render the tsume-sleep puzzle page headlessly and inspect it — layout, kanji, hand lines, solution band. Use after any rendering or layout change, and when a pack looks wrong but the tests pass."
---

# tsume-sleep visual check

Pi must run from the repository root. All paths are relative to it.

## Environment

`test/preview.html` is in-repo; headless Chrome is the one external dependency.
Source `env.local.sh` first if it exists — it pins `CHROME_BIN` when Chrome is
not on PATH (env vars do not persist across bash calls, so source in the same
command as the screenshot):

```sh
source env.local.sh 2>/dev/null
```

Without it, Chrome is resolved from `CHROME_BIN`, then PATH (`google-chrome`,
`chromium`), then platform defaults.

## Steps

1. Serve the repo:

   ```sh
   (python3 -m http.server 8123 >/dev/null 2>&1 &) && sleep 1
   ```

2. Headless screenshot:

   ```sh
   CHROME="${CHROME_BIN:-$(command -v google-chrome || command -v chromium || echo google-chrome)}"
   "$CHROME" --headless=new --disable-gpu --no-sandbox \
     --window-size=3700,1450 --virtual-time-budget=15000 \
     --screenshot=/tmp/preview.png \
     "http://127.0.0.1:8123/test/preview.html"
   ```

3. Inspect with PIL crops — the full image is too small to read; crop a single
   cell (e.g. the 480x800 page, or the flipped-page cell) and resize before
   judging anything. Always crop both hand lines and check thin-stroke kanji
   survive the 1-bit threshold: 香 must keep the middle hairline of its 日
   (香, not 杏) at every size the preview renders.

   ```sh
   python3 - <<'EOF'
   from PIL import Image
   im = Image.open('/tmp/preview.png')
   im.crop((x, y, x + w, y + h)).resize((w * 3, h * 3)).save('/tmp/crop.png')
   EOF
   ```

4. Tear down:

   ```sh
   pkill -f "http.server 8123"
   ```

`test/preview.html` renders the first problem of each data file at
480x800, 528x792 and 552x768 — normal and with the device flipped — which is
the fastest way to check board/hand/solution-band rendering changes. For the
real device rendering, use the simulator (`tsume-sleep-simulator-test`).

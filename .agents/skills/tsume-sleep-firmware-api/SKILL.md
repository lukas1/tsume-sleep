---
name: tsume-sleep-firmware-api
description: "Reference for the CrossPoint firmware web API quirks the tsume-sleep plugin relies on — settings shape, folder-move restrictions, hidden folders, upload caps. Use when debugging plugin behavior against the device API or writing plugin code that touches files or settings."
---

# CrossPoint firmware API quirks (tsume-sleep)

All paths are relative to the repository root. Details in
`tsume-sleep.crosspoint-plugin/DETAILS.md`.

- `/api/settings` always answers with a JSON **array** of `{key, value, …}`
  descriptors, never a flat object. `sleepScreen` = 2 means Custom. Read it via
  `sleepScreenValueFromSettings()` in `plugin.js` — reading `doc.sleepScreen`
  off the array is a bug (the "not set to Custom" warning fires even when it is).
- Dot-named folders (`/.sleep/`) cannot be created with `/mkdir` (refuses dot
  names); the plugin creates them via a sentinel write
  (`api.writeFile('/.sleep/.tsume-sleep-keep', …)`), which auto-creates parent
  folders.
- `/move` and `/rename` are **file-only** and refuse dot-named paths; `/move`
  also refuses hidden destinations. Files whose destination folder is hidden
  are copied via `GET /download` + `POST /upload?path=…&overwrite=1`, then the
  source is deleted after a successful upload.
- `/delete` allows dot names; "not found" is not an error. `/mkdir` is
  non-hidden only.
- `/api/files` answers `200 []` for a missing folder exactly as for an empty
  one, and hides dot-named entries unless *Show hidden files* is on — the
  snapshot step probes and must not trust an empty listing.
- Local file upload is capped at **256 KB** per file (firmware limit for plugin
  file writes) — larger files must go through the URL import (`fetchToSd`).
- The reader cycles the union of valid images in **both** `/.sleep/` and
  `/sleep/` (prefers `/sleep.bmp` at the card root); transparent overlays use
  `/.sleep-overlay/` (legacy `/sleep-overlay/`).
- Plugin writes must use absolute paths (e.g. `/.sleep/…`) to pass
  `protectedpaths::isPluginPath()`.
- The reader's sleep screen: with `sleepScreen = 2` (Custom), it shows
  `/sleep.bmp` if it exists; otherwise it cycles a random union of the images
  in both standard folders (no immediate repeats). Images with the exact
  screen dimensions take the fast path (no scaling).

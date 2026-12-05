---
name: tsume-sleep-simulator-test
description: "Build and run the tsume-sleep plugin in the CrossPoint simulator — pack generation, dimension checks, sleep-screen verification. Use when verifying a plugin change in a simulator or answering how the plugin is tested."
---

# tsume-sleep simulator testing

Pi must run from the repository root (`tsume-sleep/`). All paths below are
relative to it.

## Environment

The tooling reads machine-local overrides from `env.local.sh` (gitignored).
It is **not** sourced automatically and env vars do not persist across bash
calls, so source it in the same command as the tooling invocation:

```sh
source env.local.sh 2>/dev/null
```

If `env.local.sh` does not exist, defaults apply: `crosspoint-reader` and
`crosspoint-simulator` as sibling directories, `pio` from PATH, Chrome from
PATH. Without the sibling checkouts the script fails with a clear error —
set `CROSSPOINT_FIRMWARE_DIR` / `CROSSPOINT_SIMULATOR_DIR` (or create
`env.local.sh` from `env.local.sh.example`).

## Quick path

```sh
source env.local.sh 2>/dev/null
bash test/sim-test.sh <pio-env> <expect-device> <expect-size> [confirm-key] [port]
# e.g.
bash test/sim-test.sh simulator_x3 X3 528,792
```

This builds the firmware, starts the simulator headless with the plugin on a
fresh SD card, drives the real plugin page in headless Chrome (CDP), generates
a pack, and verifies every file's dimensions and the reported device name.

Available envs: `simulator` (X4, 480x800), `simulator_x3` (X3, 528x792),
`simulator_x4_pro` (X4 Pro, 480x800), `simulator_eego_a4` (EEGO A4, 552x768).

## Notes

- The EEGO A4 has no physical confirm key — pass the TAP-based input script
  (see the input-script notes in `tsume-sleep.crosspoint-plugin/DETAILS.md`).
- The port must be free; the script refuses to start otherwise. Kill the other
  simulator or pass a different port.
- To verify the sleep screen itself (not just the pack), drive
  `crosspoint-simulator/tools/run_plugin.py` directly with
  `…;1200:SLEEP;2600:SHOT:/tmp/sleep.bmp;…` after the hotspot wait — see
  `DETAILS.md`.
- `sim-test.sh` keeps scratch in a `mktemp -d` folder and removes it on exit.

## What "verified" means

- `/api/status` reports the expected device name (no DEVICE MISMATCH),
- the CDP driver exits 0 and reports `status: Wrote N image(s)` —
  `Generate failed`, a timeout or a missing status line fail the run,
- `.sleep/tsume-sleep-*.bmp` files number exactly N and all exist at the
  expected `w,h` (1-bit BMPs).

A failed generation status, a missing pack, a count mismatch or a size
mismatch is not verified — do not claim the plugin works.

## Cleanup

`sim-test.sh` kills the simulator and removes scratch on exit. If the simulator
was started manually, `pkill -f "build/<env>/program"` and `pkill -f run_plugin.py`.

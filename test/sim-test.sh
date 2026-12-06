#!/bin/bash
# Test the tsume-sleep plugin in the simulator for a given env.
#
# Usage: sim-test.sh <pio-env> <expect-device> <expect-size> [confirm-key] [port]
#   <pio-env>      PlatformIO env to build, e.g. simulator, simulator_x3
#   <expect-device> device name the simulator should report (from /api/status)
#   <expect-size>  expected image size as "w,h", e.g. 480,800
#   [confirm-key]  key to press when prompted (default ENTER; see
#                  docs/DEVELOPMENT.md for the EEGO A4, which has no confirm
#                  key)
#   [port]         web-server port (default 8080); must be free
#
# Environment variables (all optional):
#   CROSSPOINT_FIRMWARE_DIR   firmware checkout (default: ../crosspoint-reader,
#                             i.e. a sibling of this repo)
#   CROSSPOINT_SIMULATOR_DIR  simulator checkout (default: ../crosspoint-simulator)
#   PIO                       PlatformIO executable (default: pio from PATH,
#                             then ~/Library/Python/3.9/bin/pio if present)
#   SIM_PROGRAM               simulator binary (default: .pio/build/<pio-env>/program
#                             inside the firmware checkout; absolute or relative
#                             to the firmware checkout)
#   TMPDIR                    scratch space (default: /tmp)
#
# The port must be free: the script would otherwise silently drive some
# other simulator's web server.
set -e

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FIRMWARE="${CROSSPOINT_FIRMWARE_DIR:-$ROOT/../crosspoint-reader}"
SIMULATOR="${CROSSPOINT_SIMULATOR_DIR:-$ROOT/../crosspoint-simulator}"
PLUGIN="$ROOT/tsume-sleep.crosspoint-plugin"

if [ -z "${PIO:-}" ]; then
  if command -v pio >/dev/null 2>&1; then
    PIO="pio"
  elif [ -x "$HOME/Library/Python/3.9/bin/pio" ]; then
    PIO="$HOME/Library/Python/3.9/bin/pio"
  else
    echo "error: PlatformIO 'pio' not found — install it (pip install platformio) or set PIO to its path" >&2
    exit 1
  fi
fi

ENV="$1"; DEV="$2"; SIZE="$3"; CONFIRM="${4:-ENTER}"; PORT="${5:-8080}"
if [ -z "$ENV" ] || [ -z "$DEV" ] || [ -z "$SIZE" ]; then
  cat <<EOF >&2
usage: $(basename "$0") <pio-env> <expect-device> <expect-size> [confirm-key] [port]
  <expect-size> is "w,h", e.g. 480,800. See the header comment for env vars.
EOF
  exit 2
fi

if [ -z "${SIM_PROGRAM:-}" ]; then
  PROGRAM="$FIRMWARE/.pio/build/$ENV/program"
elif [[ "$SIM_PROGRAM" == /* ]]; then
  PROGRAM="$SIM_PROGRAM"
else
  PROGRAM="$FIRMWARE/$SIM_PROGRAM"
fi

WORK="$(mktemp -d "${TMPDIR:-/tmp}/tsume-sleep-$ENV.XXXXXX")"
SD="$WORK/sim-sd"
SIMPID=""
cleanup() {
  if [ -n "$SIMPID" ]; then
    # Kill only the process tree we started. A path-based `pkill -f
    # "$PROGRAM"` matched any process whose command line contains the
    # binary path and could take down an unrelated simulator built from
    # the same checkout.
    pkill -P "$SIMPID" 2>/dev/null || true
    kill "$SIMPID" 2>/dev/null || true
  fi
  rm -rf "$WORK"
}
trap cleanup EXIT

if [ ! -d "$FIRMWARE" ]; then
  echo "error: firmware repo not found: $FIRMWARE" >&2
  echo "set CROSSPOINT_FIRMWARE_DIR to the checkout (see header comment)" >&2
  exit 1
fi
if [ ! -d "$SIMULATOR" ]; then
  echo "error: simulator repo not found: $SIMULATOR" >&2
  echo "set CROSSPOINT_SIMULATOR_DIR to the checkout (see header comment)" >&2
  exit 1
fi
if [ ! -f "$SIMULATOR/tools/run_plugin.py" ]; then
  echo "error: run_plugin.py not found: $SIMULATOR/tools/run_plugin.py" >&2
  exit 1
fi

CHECKS="$ROOT/test/sim-checks.py"
RC=0
python3 "$CHECKS" port-free "$PORT" || RC=$?
if [ "$RC" -ne 0 ]; then
  # Exit 1 = port in use; other non-zero (e.g. 2 = bad argument) already
  # reported its own error by sim-checks.py.
  if [ "$RC" -eq 1 ]; then
    echo "port $PORT is already in use — kill the other simulator or pass another port"
  fi
  exit 1
fi

# Fail before the long build/run if the dimension check's dependency is
# missing — an opaque ImportError halfway through wastes the whole run.
if ! python3 -c 'import PIL' >/dev/null 2>&1; then
  echo "error: Pillow is required for the dimension check (pip install pillow)" >&2
  exit 1
fi

cd "$FIRMWARE"
echo "=== building $ENV ==="
"$PIO" run -e "$ENV" > "$WORK/pio-$ENV.log" 2>&1 || { tail -20 "$WORK/pio-$ENV.log"; exit 1; }

echo "=== running simulator ($ENV) ==="
nohup python3 "$SIMULATOR/tools/run_plugin.py" "$PLUGIN" --headless --sd "$SD" --program "$PROGRAM" --port "$PORT" \
  --script "0:WAIT:Entering activity: Home;400:DOWN;700:DOWN;1000:DOWN;1300:$CONFIRM;400:WAIT:Entering activity: NetworkModeSelection;400:DOWN;700:DOWN;1000:$CONFIRM;400:WAIT:Access Point started!" \
  > "$WORK/sim-$ENV.log" 2>&1 &
SIMPID=$!
for _ in $(seq 1 90); do
  grep -q "Access Point started" "$WORK/sim-$ENV.log" 2>/dev/null && break
  sleep 1
done
grep -q "Access Point started" "$WORK/sim-$ENV.log" || { tail -20 "$WORK/sim-$ENV.log"; exit 1; }

python3 "$CHECKS" device "$PORT" "$DEV" || exit 1

echo "=== generating pack via browser ==="
# Capture the driver's output and check its real exit code. Piping node
# straight into grep let the driver fail with exit 0 (the pipeline's status
# was grep's), and grep happily matched "status: Generate failed".
if ! node "$ROOT/test/cdp-plugin.mjs" "http://127.0.0.1:$PORT" tsume-sleep "$WORK/tsume-$ENV" > "$WORK/cdp-$ENV.log" 2>&1; then
  grep -E "^status:|^click:|^FAILED:" "$WORK/cdp-$ENV.log" || true
  tail -20 "$WORK/cdp-$ENV.log"
  echo "browser driver failed (exit non-zero)" >&2
  exit 1
fi
grep -E "^status:|^click:" "$WORK/cdp-$ENV.log" || true
# A successful generation reports "status: Wrote N image(s) ...". Anything
# else — "Generate failed", a timeout, a missing status line — must fail
# the run even if stray BMPs are already on the card.
WROTE=$(sed -n 's/^status: Wrote \([0-9][0-9]*\) image.*/\1/p' "$WORK/cdp-$ENV.log" | head -1)
if [ -z "$WROTE" ]; then
  echo "no successful generation status ('status: Wrote N image(s)') in browser output" >&2
  exit 1
fi

echo "=== verifying files ==="
N=$(find "$SD/.sleep" -maxdepth 1 -name 'tsume-sleep-*.bmp' 2>/dev/null | wc -l | tr -d ' ')
# The plugin reported WROTE images; the card must hold exactly that many.
# A pre-seeded or partial pack must not pass just because it is non-empty.
if [ "$N" -ne "$WROTE" ]; then
  echo "pack count mismatch: plugin reported $WROTE image(s), $SD/.sleep has $N file(s)" >&2
  exit 1
fi
echo "pack files on card: $N (as reported by the plugin)"
# Real exit codes: sim-checks.py exits non-zero on a size mismatch, a
# missing file or an empty glob — printing "SIZE MISMATCH" from a heredoc
# would let a wrong-screen run pass (set -e does not catch a string).
python3 "$CHECKS" packs "$SD/.sleep" "$SIZE" || { echo "dimension check failed" >&2; exit 1; }
python3 "$CHECKS" leftovers "$SD"

echo "=== $ENV done ==="

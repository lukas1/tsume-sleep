#!/bin/bash
# Test the tsume-sleep plugin in the simulator for a given env.
#
# Usage: sim-test.sh <pio-env> <expect-device> <expect-size> [confirm-key] [port]
#   <pio-env>      PlatformIO env to build, e.g. simulator, simulator_x3
#   <expect-device> device name the simulator should report (from /api/status)
#   <expect-size>  expected image size as "w,h", e.g. 480,800
#   [confirm-key]  key to press when prompted (default ENTER; see DETAILS.md
#                  for the EEGO A4, which has no confirm key)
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
  if [ -n "$SIMPID" ]; then kill "$SIMPID" 2>/dev/null; fi
  if command -v pkill >/dev/null 2>&1; then pkill -f "$PROGRAM" 2>/dev/null; fi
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

if python3 - "$PORT" <<'PY'; then
import socket, sys
s = socket.socket()
s.settimeout(1)
try:
    s.connect(('127.0.0.1', int(sys.argv[1])))
    sys.exit(0)
except OSError:
    sys.exit(1)
finally:
    s.close()
PY
  echo "port $PORT is already in use — kill the other simulator or pass another port"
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

DEVICE=$(curl -s "http://127.0.0.1:$PORT/api/status" | python3 -c "
import json, sys
try:
    print(json.load(sys.stdin).get('device'))
except Exception:
    print('(unreachable)')
")
echo "device reported: $DEVICE (expected: $DEV)"
if [ "$DEVICE" != "$DEV" ]; then
  echo "DEVICE MISMATCH" >&2
  exit 1
fi

echo "=== generating pack via browser ==="
node "$ROOT/test/cdp-plugin.mjs" "http://127.0.0.1:$PORT" tsume-sleep "$WORK/tsume-$ENV" 2>&1 | grep -E "^status:|^click:"

echo "=== verifying files ==="
N=$(find "$SD/.sleep" -maxdepth 1 -name 'tsume-sleep-*.bmp' 2>/dev/null | wc -l | tr -d ' ')
if [ "$N" -eq 0 ]; then
  echo "no pack files found in $SD/.sleep/ — generation failed"
  exit 1
fi
DIM=$(python3 -c "
from PIL import Image
import glob
fs = sorted(glob.glob('$SD/.sleep/tsume-sleep-*.bmp'))
print(len(fs), Image.open(fs[0]).size[0], 'x', Image.open(fs[0]).size[1], Image.open(fs[0]).mode)
")
echo "pack files: $N; first file: $DIM"
echo "expected size: $SIZE"
# Exit non-zero on a size mismatch — printing "SIZE MISMATCH" alone would
# let a wrong-screen run pass (set -e does not catch a printed string).
# An empty glob must also fail: all() over an empty list is True, so a run
# that produced no images at all would otherwise "pass" this check.
python3 -c "
from PIL import Image
import glob, sys
fs = sorted(glob.glob('$SD/.sleep/tsume-sleep-*.bmp'))
if not fs:
    print('NO PACK FILES — generation produced nothing')
    sys.exit(1)
ok = all(Image.open(f).size == ($SIZE,) for f in fs)
print('ALL', len(fs), 'FILES CORRECT SIZE' if ok else 'SIZE MISMATCH')
sys.exit(0 if ok else 1)
" || { echo "dimension check failed" >&2; exit 1; }
python3 -c "
import os
left = [d for d in ['sleep', '.sleep', '.sleep-overlay', 'sleep-overlay'] if os.path.isdir(os.path.join('$SD', d))]
print('sleep folders still on card:', left if left else '(none except .sleep with the pack)')
"

echo "=== $ENV done ==="

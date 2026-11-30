#!/bin/bash
# Test the tsume-sleep plugin in the simulator for a given env.
# Usage: sim-test.sh <pio-env> <program-dir> <expect-device> <expect-size> [confirm-key] [port]
# The port must be free: the script would otherwise silently drive some
# other simulator's web server.
set -e
PIO=~/Library/Python/3.9/bin/pio
FIRMWARE=/Users/lukas/Documents/Development/my-own/crosspoint/crosspoint-reader
PLUGIN=../tsume-sleep/tsume-sleep.crosspoint-plugin
ENV=$1; PROG=$2; DEV=$3; SIZE=$4; CONFIRM=${5:-ENTER}; PORT=${6:-8080}
SD=/tmp/sim-sd-$ENV
rm -rf "$SD" /tmp/tsume-$ENV* /tmp/sleep-?.bmp

if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "port $PORT is already in use — kill the other simulator or pass another port"
  exit 1
fi

cd "$FIRMWARE"
echo "=== building $ENV ==="
$PIO run -e "$ENV" > /tmp/pio-$ENV.log 2>&1 || { tail -20 /tmp/pio-$ENV.log; exit 1; }
echo "=== running simulator ($ENV) ==="
nohup python3 ../crosspoint-simulator/tools/run_plugin.py "$PLUGIN" --headless --sd "$SD" --program .pio/build/$ENV/program --port $PORT \
  --script "0:WAIT:Entering activity: Home;400:DOWN;700:DOWN;1000:DOWN;1300:$CONFIRM;400:WAIT:Entering activity: NetworkModeSelection;400:DOWN;700:DOWN;1000:$CONFIRM;400:WAIT:Access Point started!" \
  > /tmp/sim-$ENV.log 2>&1 &
SIMPID=$!
for i in $(seq 1 90); do
  grep -q "Access Point started" /tmp/sim-$ENV.log 2>/dev/null && break
  sleep 1
done
grep -q "Access Point started" /tmp/sim-$ENV.log || { tail -20 /tmp/sim-$ENV.log; exit 1; }

DEVICE=$(curl -s http://127.0.0.1:$PORT/api/status | python3 -c "import json,sys; print(json.load(sys.stdin).get('device'))")
echo "device reported: $DEVICE (expected: $DEV)"
[ "$DEVICE" = "$DEV" ] || echo "DEVICE MISMATCH"

echo "=== generating pack via browser ==="
node ../tsume-sleep/test/cdp-plugin.mjs http://127.0.0.1:$PORT tsume-sleep /tmp/tsume-$ENV 2>&1 | grep -E "^status:|^click:"

echo "=== verifying files ==="
N=$(ls "$SD/.sleep/tsume-sleep-"*.bmp 2>/dev/null | wc -l | tr -d ' ')
DIM=$(python3 -c "
from PIL import Image
import glob
fs = sorted(glob.glob('$SD/.sleep/tsume-sleep-*.bmp'))
print(len(fs), Image.open(fs[0]).size[0], 'x', Image.open(fs[0]).size[1], Image.open(fs[0]).mode)
")
echo "pack files: $N; first file: $DIM"
echo "expected size: $SIZE"
python3 -c "
from PIL import Image
import glob
fs = sorted(glob.glob('$SD/.sleep/tsume-sleep-*.bmp'))
ok = all(Image.open(f).size == ($SIZE,) for f in fs)
print('ALL FILES CORRECT SIZE' if ok else 'SIZE MISMATCH')
"
python3 -c "
import os
left = [d for d in ['sleep', '.sleep', '.sleep-overlay', 'sleep-overlay'] if os.path.isdir(os.path.join('$SD', d))]
print('sleep folders still on card:', left if left else '(none except .sleep with the pack)')
"

kill $SIMPID 2>/dev/null; pkill -f "build/$ENV/program" 2>/dev/null
echo "=== $ENV done ==="

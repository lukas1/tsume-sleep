#!/usr/bin/env python3
"""Device-facing checks for test/sim-test.sh, with real exit codes.

Every subcommand exits 0 on pass and non-zero on fail, so the shell script's
`set -e` (or explicit `|| exit 1`) actually sees failures — printing a
"MISMATCH" string from an inline heredoc does not.

Subcommands:
  port-free <port>              exit 0 if the TCP port is free, 1 if in use
  device <port> <expected>      fetch http://127.0.0.1:<port>/api/status and
                                compare the 'device' field to <expected>
  packs <sleep-dir> <w,h>       every tsume-sleep-*.bmp in <sleep-dir> must
                                exist and have size (w,h); needs Pillow and
                                fails loudly if it is missing
  leftovers <sd-root>           list sleep-related folders left on the card
                                (informational; always exits 0)
"""
import glob
import json
import os
import socket
import sys
import urllib.request


def cmd_port_free(port):
    try:
        port = int(port)
    except ValueError:
        print('bad port {!r} — port must be a number'.format(port), file=sys.stderr)
        return 2
    s = socket.socket()
    s.settimeout(1)
    try:
        s.connect(('127.0.0.1', port))
    except OSError:
        return 0  # nothing listening — port is free
    finally:
        s.close()
    return 1  # something answered — port is in use


def cmd_device(port, expected):
    url = 'http://127.0.0.1:{}/api/status'.format(port)
    try:
        with urllib.request.urlopen(url, timeout=5) as r:
            device = json.load(r).get('device')
    except Exception as e:
        print('device check failed: cannot read {}: {}'.format(url, e), file=sys.stderr)
        return 1
    print('device reported: {} (expected: {})'.format(device, expected))
    if device != expected:
        print('DEVICE MISMATCH', file=sys.stderr)
        return 1
    return 0


def cmd_packs(sleep_dir, size):
    try:
        w, h = (int(x) for x in size.split(','))
    except ValueError:
        print('bad size {!r} — expected "w,h", e.g. 480,800'.format(size), file=sys.stderr)
        return 2
    try:
        from PIL import Image
    except ImportError:
        print('Pillow is required for the dimension check — install it: pip install pillow',
              file=sys.stderr)
        return 2
    files = sorted(glob.glob(os.path.join(sleep_dir, 'tsume-sleep-*.bmp')))
    if not files:
        print('NO PACK FILES — generation produced nothing in {}'.format(sleep_dir),
              file=sys.stderr)
        return 1
    first = Image.open(files[0])
    print('pack files: {}; first file: {} x {} {}'.format(
        len(files), first.size[0], first.size[1], first.mode))
    bad = [f for f in files if Image.open(f).size != (w, h)]
    if bad:
        print('SIZE MISMATCH — expected {} x {}:'.format(w, h), file=sys.stderr)
        for f in bad[:5]:
            print('  {} is {} x {}'.format(f, *Image.open(f).size), file=sys.stderr)
        return 1
    print('ALL {} FILES CORRECT SIZE'.format(len(files)))
    return 0


def cmd_leftovers(sd_root):
    names = ['sleep', '.sleep', '.sleep-overlay', 'sleep-overlay']
    left = [d for d in names if os.path.isdir(os.path.join(sd_root, d))]
    print('sleep folders still on card:', left if left else '(none except .sleep with the pack)')
    return 0


def main():
    if len(sys.argv) < 2:
        print(__doc__, file=sys.stderr)
        return 2
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == 'port-free' and len(args) == 1:
        return cmd_port_free(args[0])
    if cmd == 'device' and len(args) == 2:
        return cmd_device(args[0], args[1])
    if cmd == 'packs' and len(args) == 2:
        return cmd_packs(args[0], args[1])
    if cmd == 'leftovers' and len(args) == 1:
        return cmd_leftovers(args[0])
    print('usage: sim-checks.py <port-free|device|packs|leftovers> [args] — see module docstring',
          file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main())

#!/bin/sh
# Candidate launcher: the detached supervisor owns stdin and never returns a native decision.
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd) || exit 0
python3 "$root/scripts/observe-hook-worker.py" "$root" "$1" <&0 >/dev/null 2>&1 &
exit 0

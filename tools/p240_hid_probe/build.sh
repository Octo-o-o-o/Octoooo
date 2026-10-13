#!/bin/sh
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
swiftc -O -o "$ROOT/p240-hid-probe" "$ROOT/P240HIDProbe.swift" -framework IOKit -framework Foundation
echo "built $ROOT/p240-hid-probe"

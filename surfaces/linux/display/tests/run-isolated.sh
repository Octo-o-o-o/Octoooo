#!/bin/sh
set -eu
# This test owns /var/lib/anyvia-display. Run only in a disposable container.
[ "${ANYVIA_ISOLATED_NATIVE_TEST:-}" = 1 ] || { echo "disposable native test container required" >&2; exit 1; }
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
mkdir -p /var/lib/anyvia-display /tmp/anyvia-qt-build
cd /tmp/anyvia-qt-build
qmake "$root/anyvia-display.pro"
make -j4
make INSTALL_ROOT=/tmp/anyvia-install install
for file in "$root"/assets/motion/*.png "$root"/assets/motion/previews/*.png; do
 relative=${file#"$root/assets/motion/"}
 cmp "$file" "/tmp/anyvia-install/var/lib/anyvia-display/motion/$relative"
done
cmake -S "$root" -B /tmp/anyvia-core
cmake --build /tmp/anyvia-core -j4
ctest --test-dir /tmp/anyvia-core --output-on-failure
for suite in reconnect presentation consumption tts motion ambient; do
 mkdir "/tmp/anyvia-$suite"
 cd "/tmp/anyvia-$suite"
 qmake "$root/tests/$suite.pro"
 make -j4
 QT_QPA_PLATFORM=offscreen ANYVIA_MOTION_DIR="$root/assets/motion" "./test-$suite"
done
mkdir /tmp/anyvia-design /tmp/anyvia-design-renders
cd /tmp/anyvia-design
qmake "$root/tests/design.pro"
make -j4
QT_QPA_PLATFORM=offscreen ANYVIA_MOTION_DIR="$root/assets/motion" ./test-design /tmp/anyvia-design-renders
python3 "$root/tests/test_recording_tap.py"
mkdir /tmp/anyvia-previews
cd /tmp/anyvia-previews
qmake "$root/tools/gen_motion_previews.pro"
make -j4
QT_QPA_PLATFORM=offscreen ./gen_motion_previews "$root/assets/motion" /tmp/anyvia-generated-previews
[ "$(find /tmp/anyvia-generated-previews -name '*.png' | wc -l)" -eq 8 ]
# Optional artifact output for inspection/regeneration; never writes the source mount.
if [ -d /evidence ]; then
 cp /tmp/anyvia-generated-previews/*.png /evidence/
 cp /tmp/anyvia-public-standby.png /evidence/
 cp /tmp/anyvia-focus-home.png /evidence/
 cp /tmp/anyvia-personal-focus.png /evidence/
 cp /tmp/anyvia-personal-canvas.png /evidence/
fi

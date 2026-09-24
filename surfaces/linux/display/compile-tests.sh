#!/bin/sh
set -e
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$root"
out=${1:-/tmp/anyvia-display-tests}
clang++ -std=c++17 -Wall -Wextra -Werror -Isrc \
  src/platform/Endpoint.cpp \
  src/platform/DisplayOrient.cpp \
  src/platform/TouchMap.cpp \
  src/platform/Uuid.cpp \
  src/audio/PcmMix.cpp \
  src/audio/HitlChime.cpp \
  src/identity/Identity.cpp \
  src/session/Credentials.cpp \
  src/session/PairingPolicy.cpp \
  src/session/Recovery.cpp \
  src/sync/StagingStore.cpp \
  src/sync/UsageBoard.cpp \
  src/sync/DisplayAmbient.cpp \
  src/ui/DisplaySkin.cpp \
  src/session/AmbientPrefs.cpp \
  src/media/Library.cpp \
  src/assistant/RoundState.cpp \
  tests/test_core.cpp \
  -o "$out"
"$out"

#!/bin/sh
# Use an isolated size-optimized config; retain the existing flash layout and assertions.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$root"
output=${1:-build-presentation}
mkdir -p "$output"
output=$(CDPATH= cd -- "$output" && pwd)
python3 - "$output/sdkconfig" <<'PY'
import os
import sys
from pathlib import Path
candidates = [Path('build-device/sdkconfig'), Path('sdkconfig'), Path('sdkconfig.defaults')]
source = next(path for path in candidates if path.exists())
lines = source.read_text().splitlines()
lines = [line for line in lines if not any(line.startswith(prefix) for prefix in (
    'CONFIG_COMPILER_OPTIMIZATION_DEBUG=', 'CONFIG_COMPILER_OPTIMIZATION_SIZE=',
    '# CONFIG_COMPILER_OPTIMIZATION_DEBUG ', '# CONFIG_COMPILER_OPTIMIZATION_SIZE ',
))]
lines += ['# CONFIG_COMPILER_OPTIMIZATION_DEBUG is not set', 'CONFIG_COMPILER_OPTIMIZATION_SIZE=y']
path = Path(sys.argv[1])
path.write_text('\n'.join(lines)+'\n')
os.chmod(path, 0o600)
PY
idf.py -B "$output" -D "SDKCONFIG=$output/sdkconfig" -D OCTO_PASSPORT_HTTP_PROBE=0 build

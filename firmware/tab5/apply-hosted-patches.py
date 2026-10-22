#!/usr/bin/env python3
"""Apply the local ESP-Hosted patches in order; fail on baseline drift."""
from pathlib import Path
import subprocess
import sys

root = Path(__file__).resolve().parents[2]
patches = sorted((Path(__file__).resolve().parent / 'patches').glob('*.patch'))
required = {'esp-hosted-rx-frame-allocation.patch', 'esp-hosted-tx-buffer-allocation.patch',
            'esp-hosted-ap-info-rssi.patch'}
missing = required - {patch.name for patch in patches}
if missing:
    sys.exit('Missing required ESP-Hosted patches: ' + ', '.join(sorted(missing)))

def check(patch, *args):
    return subprocess.run(['git', 'apply', *args, str(patch)], cwd=root,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

for patch in patches:
    if check(patch, '--reverse', '--check').returncode == 0:
        print(f'{patch.name} already applied')
        continue
    result = check(patch, '--check')
    if result.returncode != 0:
        sys.exit(f'ESP-Hosted port differs from the supported baseline for '
                 f'{patch.name}; preserve it and reconcile before building.\n'
                 + result.stderr)
    result = check(patch)
    if result.returncode != 0:
        sys.exit(result.stderr)
    print(f'Applied {patch.name}')

#!/usr/bin/env python3
"""Run each software gate with a distinct log and exit code in this candidate."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone

parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
scope = parser.add_mutually_exclusive_group()
scope.add_argument('--core', action='store_true', help='Run only the daily gate')
scope.add_argument('--all-browsers', action='store_true', help='Include Firefox and WebKit alongside Chromium')
parser.add_argument('--surface-lab', action='store_true', help='Also capture the historical concept-demo sweep')
arguments = parser.parse_args()

root = Path(__file__).resolve().parents[1]
stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
out = root / 'artifacts' / 'r6' / ('software-' + stamp)
out.mkdir(parents=True)
results = []
commands = [['pnpm', 'gate']]
if not arguments.core:
    commands.extend([['pnpm', name] for name in ['test:tooling', 'test:smoke', 'test:native', 'test:browser:all' if arguments.all_browsers else 'test:browser', 'e2e']])
if arguments.surface_lab:
    commands.append(['node', 'scripts/verify-surface-lab.mjs'])
for index, command in enumerate(commands):
    log = out / ('%02d.log' % index)
    with log.open('wb') as stream:
        result = subprocess.run([sys.executable, str(root / 'scripts/r6-isolated.py'), *command], cwd=root, stdout=stream, stderr=subprocess.STDOUT)
    results.append({'command': command, 'exit_code': result.returncode, 'log': str(log.relative_to(root)), 'sha256': hashlib.sha256(log.read_bytes()).hexdigest()})
    (out / 'results.json').write_text(json.dumps(results, indent=2) + '\n')
    print(json.dumps(results[-1]), flush=True)
print(str(out), flush=True)
sys.exit(1 if any(row['exit_code'] != 0 for row in results) else 0)

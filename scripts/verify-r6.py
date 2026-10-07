#!/usr/bin/env python3
"""Run each software gate with a distinct log and exit code in this candidate."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone

root = Path(__file__).resolve().parents[1]
stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
out = root / 'artifacts' / 'r6' / ('software-' + stamp)
out.mkdir(parents=True)
results = []
commands = [['pnpm', 'gate']]
if '--core' not in sys.argv:
    commands.extend([['pnpm', name] for name in ['test:tooling', 'test:smoke', 'test:native', 'test:browser:all' if '--all-browsers' in sys.argv else 'test:browser', 'e2e']])
if '--surface-lab' in sys.argv:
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

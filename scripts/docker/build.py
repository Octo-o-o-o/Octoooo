#!/usr/bin/env python3
"""Build a retained development image with provenance labels; never replace a tag."""
import argparse
import datetime as dt
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[2]
CONTEXTS = {'avatar-decoder': 'tools/avatar-decoder',
            'linux-display-tests': 'surfaces/linux/display/tests'}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('component', choices=CONTEXTS)
    p.add_argument('--tag')
    p.add_argument('--print-command', action='store_true')
    a = p.parse_args()
    now = dt.datetime.now(dt.timezone.utc)
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    dirty = bool(subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT, text=True).strip())
    tag = a.tag or f'anyvia-{a.component}:{now:%Y%m%dT%H%M%S%f}-{commit[:12]}'
    if not tag.startswith(f'anyvia-{a.component}:'):
        p.error('tag must use the component repository')
    labels = dict(project='Octoooo', component=a.component, commit=commit,
                  purpose='dev-test', **{'created-at': now.isoformat(), 'retention': 'keep',
                                         'source-dirty': str(dirty).lower()})
    cmd = ['docker', 'build']
    for key, value in labels.items():
        cmd += ['--label', f'io.octoooo.{key}={value}']
    cmd += ['-t', tag, CONTEXTS[a.component]]
    if a.print_command:
        import shlex
        print(shlex.join(cmd))
        return
    subprocess.run(['docker', 'info', '--format', '{{.ServerVersion}}'], check=True, stdout=subprocess.DEVNULL, timeout=30)
    tags = subprocess.check_output(['docker', 'image', 'ls', '--format', '{{.Repository}}:{{.Tag}}'], text=True, timeout=30).splitlines()
    if tag in tags:
        p.error('tag exists; use a new tag to preserve the offline/rollback image')
    subprocess.run(cmd, cwd=ROOT, check=True)

if __name__ == '__main__':
    main()

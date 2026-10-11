#!/usr/bin/env python3
"""Octoooo Docker inventory. v1 deliberately supports read-only reminders only."""
import argparse
import datetime as dt
import json
from pathlib import Path
import subprocess

PREFIX = 'io.octoooo.'
LEGACY = {
    'sha256:a40766759f3254f4a807e9bdfc7cdd556911d07f78140d97c3bf31a8d793083d': 'avatar-decoder',
    'sha256:e69be3a4c312c19d6020a9b8793cb514fb9ced4bcc3d31e4d4a5369696155ffe': 'linux-display-tests',
}

def docker(*args):
    return subprocess.check_output(['docker', *args], text=True, timeout=45)

def inventory():
    ids = sorted(set(docker('image', 'ls', '-aq', '--no-trunc').split()))
    images = json.loads(docker('image', 'inspect', *ids)) if ids else []
    containers = docker('container', 'ls', '-aq', '--no-trunc').split()
    # Project no container commands, environment values or mount data into receipts.
    refs = {}
    for cid in containers:
        iid = docker('container', 'inspect', '--format', '{{.Image}}', cid).strip()
        refs.setdefault(iid, []).append(cid)
    now = dt.datetime.now(dt.timezone.utc)
    rows = []
    for im in images:
        iid = im['Id']
        labels = im.get('Config', {}).get('Labels') or {}
        owned = labels.get(PREFIX + 'project') == 'Octoooo'
        component = labels.get(PREFIX + 'component') if owned else LEGACY.get(iid)
        if not component:
            continue
        created = dt.datetime.fromisoformat(im['Created'].replace('Z', '+00:00'))
        reasons = ['read-only policy: no verified rebuild/archive admission exists',
                   'retain current/offline candidate and all rollback/evidence images']
        if now - created <= dt.timedelta(days=14):
            reasons.append('not older than 14 days')
        if refs.get(iid):
            reasons.append('referenced by running or stopped container')
        rows.append(dict(image_id=iid, tags=im.get('RepoTags') or [],
                         size_bytes=im['Size'], project='Octoooo', component=component,
                         ownership='image-label' if owned else 'exact-ID legacy inventory',
                         commit=labels.get(PREFIX + 'commit', 'unknown'),
                         purpose=labels.get(PREFIX + 'purpose', 'dev-test (legacy; provenance incomplete)'),
                         created_at=im['Created'],
                         retention=labels.get(PREFIX + 'retention', 'keep'),
                         container_ids=refs.get(iid, []), status='KEEP',
                         rebuild_evidence=None, reasons=reasons))
    return dict(schema_version=1, mode='READ_ONLY_REMINDER', observed_at=now.isoformat(),
                docker_context=docker('context', 'show').strip(),
                candidate_count=0, deleted_count=0, reclaimed_bytes=0,
                size_note='Image virtual sizes include shared layers; never sum as reclaimable bytes.',
                images=rows, excluded_unknown_or_other_image_count=len(images)-len(rows))

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['dry-run', 'apply'])
    parser.add_argument('--receipt', type=Path, required=True)
    args = parser.parse_args()
    # Reserve a fresh receipt before contacting Docker; never overwrite evidence.
    args.receipt.parent.mkdir(parents=True, exist_ok=True)
    with args.receipt.open('x') as f:
        try:
            report = inventory()
            report['requested_action'] = args.action
            report['result'] = 'NO_SAFE_CANDIDATES' if args.action == 'dry-run' else 'READ_ONLY_NOOP'
        except Exception as exc:
            report = dict(schema_version=1, result='ERROR', error=type(exc).__name__,
                          candidate_count=None, deleted_count=0)
            json.dump(report, f, indent=2)
            raise
        json.dump(report, f, indent=2)
        f.write('\n')
    print(json.dumps(report, indent=2))

if __name__ == '__main__':
    main()

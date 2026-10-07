#!/usr/bin/env python3
"""Manually capture synthetic migration fixtures from the real 1.0 Gateway (POSIX only)."""
import json
import os
from pathlib import Path
import sqlite3
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
REVISION = '91abbe099988f81ae06805687503e47ff1b9cbc3'
OUTPUT = ROOT / 'tests/fixtures/migrations/captured-1.0'


def run(args, cwd, env=None):
    return subprocess.check_output(args, cwd=cwd, env=env, text=True, timeout=90)


def main():
    if os.name == 'nt':
        raise SystemExit('Capture on POSIX; consuming the captured fixtures works on Windows.')
    OUTPUT.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='anyvia-legacy-capture-') as temporary:
        archive = Path(temporary)
        run(['git', 'archive', '--format=tar', '-o', str(archive / 'legacy.tar'), REVISION], ROOT)
        run(['tar', '-xf', 'legacy.tar'], archive)
        (archive / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
        env = {k: v for k, v in os.environ.items() if not k.startswith(('OCTO_', 'DOTENV_', 'NODE_OPTIONS'))}
        env.update(OCTO_SOURCE_TOKEN='core-daily-source-token-01234567', OCTO_OWNER_TOKEN='core-daily-owner-token-012345678')
        for name, helper in [('online', 'legacy-1.0-seed.mjs'), ('offline-rotate', 'legacy-1.0-offline-rotate-seed.mjs')]:
            seed = json.loads(run(['node', str(ROOT / 'node_modules/tsx/dist/cli.mjs'), str(ROOT / 'tests/helpers' / helper)], archive, env))
            with sqlite3.connect(seed['databasePath']) as original:
                sql = '\n'.join(original.iterdump()) + '\n'
                for pragma in ['user_version', 'application_id']:
                    sql += f'PRAGMA {pragma} = {original.execute(f"PRAGMA {pragma}").fetchone()[0]};\n'
                # Check capture fidelity against the actual old DB before writing it.
                with sqlite3.connect(':memory:') as restored:
                    restored.executescript(sql)
                    query = "SELECT type, name, sql FROM sqlite_master ORDER BY type, name"
                    assert original.execute(query).fetchall() == restored.execute(query).fetchall()
                    for (table,) in original.execute("SELECT name FROM sqlite_master WHERE type='table'"):
                        query = 'SELECT * FROM "' + table.replace('"', '""') + '"'
                        assert sorted(original.execute(query).fetchall(), key=repr) == sorted(restored.execute(query).fetchall(), key=repr)
            events = Path(seed['eventLogPath']).read_text()
            for key in ['databasePath', 'eventLogPath', 'providerInventoryPath']:
                seed.pop(key, None)
            metadata = json.dumps({'sourceRevision': REVISION, 'sourceHelper': helper, **seed}, ensure_ascii=False, indent=2) + '\n'
            assert str(archive) not in sql + events + metadata, 'Do not capture machine paths'
            (OUTPUT / f'{name}.sql').write_text(sql)
            (OUTPUT / f'{name}.jsonl').write_text(events)
            (OUTPUT / f'{name}.json').write_text(metadata)
            print(f'{name}: captured and round-trip verified')


if __name__ == '__main__':
    main()

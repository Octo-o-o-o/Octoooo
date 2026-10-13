#!/usr/bin/env python3
"""Validate the current tracked/untracked source in a fresh directory without Git metadata."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import time


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', help='New evidence directory; must not already exist')
    parser.add_argument('--store-dir', help='Existing pnpm cache used for offline frozen-lock installation')
    arguments = parser.parse_args()
    root = Path(__file__).resolve().parent.parent
    output = Path(arguments.output).resolve() if arguments.output else Path(tempfile.mkdtemp(prefix='anyvia-clean-source-'))
    if arguments.output:
        output.mkdir(parents=True, exist_ok=False)
    exported = output / 'source'
    exported.mkdir()
    paths = sorted(set(subprocess.check_output(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], cwd=root).decode().split('\0')) - {''})
    manifest = {}
    for name in paths:
        source = root / name
        if not source.exists() and not source.is_symlink():
            continue  # A tracked deletion is part of the current candidate.
        if source.is_dir() and not source.is_symlink():
            raise RuntimeError('Nested repository requires an explicit export policy: ' + name)
        destination = exported / name
        destination.parent.mkdir(parents=True, exist_ok=True)
        if source.is_symlink():
            target = os.readlink(source)
            if not source.resolve().is_relative_to(root):
                raise RuntimeError('Source symlink escapes checkout: ' + name)
            destination.symlink_to(target)
            content = target.encode()
        else:
            shutil.copy2(source, destination)
            content = source.read_bytes()
        manifest[name] = hashlib.sha256(content).hexdigest()
    (output / 'source-files.json').write_text(json.dumps(manifest, indent=2) + '\n')
    evidence = {'head': subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip(),
                'sourceFiles': len(manifest), 'sourceManifestSha256': hashlib.sha256((output / 'source-files.json').read_bytes()).hexdigest(),
                'gitMetadata': False, 'releaseHead': False, 'commands': []}
    commands = [['pnpm', 'install', '--offline', '--frozen-lockfile', '--store-dir', str(Path(arguments.store_dir).resolve() if arguments.store_dir else root / '.pnpm-store')],
                ['pnpm', 'build'], ['pnpm', '-r', 'typecheck']]
    environment = {key: value for key, value in os.environ.items() if not key.startswith(('OCTO_', 'DOTENV_'))}
    environment['CI'] = 'true'
    for index, command in enumerate(commands):
        started = time.monotonic()
        with (output / f'{index + 1}.log').open('wb') as log:
            process = subprocess.Popen(command, cwd=exported, env=environment, stdin=subprocess.DEVNULL,
                                       stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            try:
                code = process.wait(timeout=900)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    os.killpg(process.pid, signal.SIGKILL)
                    process.wait()
                code = 124
        result = {'command': command, 'exitCode': code, 'seconds': time.monotonic() - started, 'log': f'{index + 1}.log'}
        evidence['commands'].append(result)
        (output / 'results.json').write_text(json.dumps(evidence, indent=2) + '\n')
        print(json.dumps(result), flush=True)
        if code:
            return code
    print(json.dumps({'passed': True, 'evidence': str(output)}), flush=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())

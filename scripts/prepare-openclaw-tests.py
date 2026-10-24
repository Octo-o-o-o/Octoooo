#!/usr/bin/env python3
"""Prepare the pinned macOS OpenClaw software fixture, never an actual account."""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tarfile
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
VERSION = '2026.9.9'
FIXTURE_REVISION = 'npm11.21.1-mcp1.32.1'
NODE_VERSION = '26.8.2'
NODE_BINARY = '3fbe98203f8f4a86ce5b0b573a1a30aa4253064c4c2a0299c436d259b68e54b0'
ARCHIVE_HASH = 'a46df5fc5e4d73837d5b3eeebc286e64a85dffc429c30f3a07f6398e2a9423f7'
ARCHIVE_SRI = 'sha512-3sB6ejq5smBozfBhVEDfK48wFpbkx+0f6PJ19qZjC3ab3RoFrYO58CnE2mAsbUy8sXdxdBtjQ3vkAqcW9BZXAw=='
LOCK = ROOT / 'scripts/runtime/openclaw-macos-test-package-lock.json'
PACKAGE = {'name': 'anyvia-openclaw-native-tests', 'version': '1.0.0',
           'private': True, 'dependencies': {'openclaw': VERSION},
           'overrides': {f'openclaw@{VERSION}': {'npm': '11.21.1', '@modelcontextprotocol/sdk': '1.32.1'}}}


def validate_lock(lock):
    packages = lock['packages']
    pins = {
        'node_modules/openclaw': (VERSION, ARCHIVE_SRI),
        'node_modules/npm': ('11.21.1', 'sha512-YTzL6QBEJXyHcTu0JiUc7RKMp+mzlJtl7rGLmERaXUQeFHIMc9atdr6G9M9C8vDWbv40epoTQAzNL2/PtZVDhQ=='),
        'node_modules/@modelcontextprotocol/sdk': ('1.32.1', 'sha512-2DdE+SJDtzLEEWzY1ZjY7Q+VcPhcV1KisD3zI4u0XZyktsjHum1mwbMI+JaulUBi2OZk+KJAi2uPXzxichPkdw=='),
    }
    if packages['']['dependencies'] != PACKAGE['dependencies']:
        raise RuntimeError('Standalone native fixture root dependency mismatch')
    for name, (version, integrity) in pins.items():
        entry = packages.get(name, {})
        if entry.get('version') != version or entry.get('integrity') != integrity:
            raise RuntimeError('Standalone native fixture security pin mismatch: ' + name)
    brace = packages.get('node_modules/npm/node_modules/brace-expansion', {})
    if brace.get('version') != '5.0.12' or brace.get('inBundle') is not True:
        raise RuntimeError('Standalone native fixture bundled dependency mismatch')


def digest(path):
    value = hashlib.sha256()
    with path.open('rb') as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b''):
            value.update(chunk)
    return value.hexdigest()


def download(url, maximum):
    with urllib.request.urlopen(url, timeout=90) as response:
        data = response.read(maximum + 1)
    if len(data) > maximum:
        raise RuntimeError('Native fixture download exceeds its bound')
    return data


def inventory(out):
    entries = []
    for path in sorted((out / 'node_modules').rglob('*')):
        relative = path.relative_to(out).as_posix()
        if path.is_symlink():
            path.resolve().relative_to(out / 'node_modules')
            entries.append({'path': relative, 'link': os.readlink(path)})
        elif path.is_dir():
            path.chmod(path.stat().st_mode & ~0o022)
            entries.append({'path': relative, 'directory': True})
        elif path.is_file():
            path.chmod(path.stat().st_mode & ~0o022)
            entries.append({'path': relative, 'bytes': path.stat().st_size, 'sha256': digest(path)})
        else:
            raise RuntimeError('Unexpected native fixture file type')
    if not entries or len(entries) > 100000:
        raise RuntimeError('Native fixture inventory exceeds its bound')
    return entries


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--create-lock', action='store_true',
                        help='Create a missing standalone fixture lock once; never update an existing lock')
    args = parser.parse_args()
    if (platform.system(), platform.machine().lower()) != ('Darwin', 'arm64'):
        raise SystemExit('No verified OpenClaw fixture profile for this OS/CPU')
    node_root = ROOT / f'artifacts/node-runtime-cache/node-v{NODE_VERSION}-darwin-arm64'
    node = node_root / 'bin/node'
    if node.exists():
        if node.is_symlink() or digest(node) != NODE_BINARY:
            raise RuntimeError('Existing fixture Node does not match the native profile')
    else:
        archive_name = f'node-v{NODE_VERSION}-darwin-arm64.tar.gz'
        base = f'https://nodejs.org/dist/v{NODE_VERSION}/'
        sums = download(base + 'SHASUMS256.txt', 1024 * 1024).decode('ascii')
        expected = next(line.split()[0] for line in sums.splitlines() if line.endswith('  ' + archive_name))
        data = download(base + archive_name, 128 * 1024 * 1024)
        if hashlib.sha256(data).hexdigest() != expected:
            raise RuntimeError('Official Node archive checksum mismatch')
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as tar:
            content = tar.extractfile(f'node-v{NODE_VERSION}-darwin-arm64/bin/node').read()
            license_bytes = tar.extractfile(f'node-v{NODE_VERSION}-darwin-arm64/LICENSE').read()
        if hashlib.sha256(content).hexdigest() != NODE_BINARY:
            raise RuntimeError('Fixture Node executable pin mismatch')
        node.parent.mkdir(parents=True, exist_ok=True)
        with node.open('xb') as target:
            target.write(content)
        node.chmod(0o700)
        (node_root / 'LICENSE').write_bytes(license_bytes)
        (node_root / 'provenance.json').write_text(json.dumps({'version': NODE_VERSION,
            'archive_sha256': expected, 'binary_sha256': NODE_BINARY}, indent=2) + '\n')

    out = ROOT / f'artifacts/native-test-runtimes/openclaw-macos-{VERSION}-{FIXTURE_REVISION}'
    out.mkdir(parents=True, exist_ok=True, mode=0o700)
    if out.is_symlink() or out.stat().st_uid != os.getuid() or out.stat().st_mode & 0o077:
        raise RuntimeError('Native fixture root must be private and owned')
    package_file = out / 'package.json'
    if package_file.exists() and json.loads(package_file.read_text()) != PACKAGE:
        raise RuntimeError('Unexpected existing native fixture package')
    package_file.write_text(json.dumps(PACKAGE, indent=2) + '\n')
    home = out / 'prepare-home'
    home.mkdir(mode=0o700, exist_ok=True)
    env = {'PATH': str(node.parent) + os.pathsep + os.environ['PATH'], 'HOME': str(home),
           'CI': 'true', 'npm_config_update_notifier': 'false',
           **{key: os.environ[key] for key in ['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY'] if key in os.environ}}
    npm = Path(shutil.which('npm')).resolve()
    command = [str(node), str(npm)]
    if not LOCK.exists():
        if not args.create_lock:
            raise RuntimeError('Standalone native fixture lock missing; explicit creation required')
        subprocess.run(command + ['install', '--package-lock-only', '--ignore-scripts', '--engine-strict'],
                       cwd=out, env=env, check=True, timeout=240)
        lock = json.loads((out / 'package-lock.json').read_text())
        validate_lock(lock)
        LOCK.write_text(json.dumps(lock, indent=2) + '\n')
    shutil.copyfile(LOCK, out / 'package-lock.json')
    lock = json.loads(LOCK.read_text())
    validate_lock(lock)
    metadata = out / 'closure-metadata.json'
    if not metadata.exists():
        data = download(f'https://registry.npmjs.org/openclaw/-/openclaw-{VERSION}.tgz', 192 * 1024 * 1024)
        sri = 'sha512-' + base64.b64encode(hashlib.sha512(data).digest()).decode('ascii')
        if hashlib.sha256(data).hexdigest() != ARCHIVE_HASH or sri != ARCHIVE_SRI:
            raise RuntimeError('Official OpenClaw archive integrity mismatch')
        subprocess.run(command + ['ci', '--ignore-scripts', '--engine-strict'], cwd=out, env=env, check=True, timeout=480)
        subprocess.run(command + ['audit', 'signatures'], cwd=out, env=env, check=True, timeout=240)
    entries = inventory(out)
    raw = (json.dumps(entries, separators=(',', ':')) + '\n').encode()
    if metadata.exists():
        registered = json.loads(metadata.read_text())
        manifest = out / 'closure-manifest.json'
        if manifest.is_symlink() or not manifest.is_file() or registered.get('fixture_revision') != FIXTURE_REVISION or registered.get('root_package_sha256') != digest(package_file) or registered.get('lock_sha256') != digest(LOCK) or registered.get('digest') != hashlib.sha256(raw).hexdigest() or digest(manifest) != registered.get('digest'):
            raise RuntimeError('Existing native fixture inventory changed; retain it for inspection')
        if registered.get('lifecycle_complete') is True:
            print(json.dumps({'status': 'VERIFIED', 'output': str(out), 'files': len(entries)}))
            return
    # Only this audited package's exact lifecycle script may mutate the fixture.
    # Complete it before sealing the read-only execution snapshot.
    lifecycle = out / 'node_modules/openclaw/scripts/postinstall-bundled-plugins.mjs'
    subprocess.run([str(node), str(lifecycle)], cwd=out, env=env, check=True, timeout=90)
    if (out / 'node_modules/openclaw/.openclaw-lifecycle-pending').exists():
        raise RuntimeError('Official package lifecycle did not complete')
    entries = inventory(out)
    raw = (json.dumps(entries, separators=(',', ':')) + '\n').encode()
    (out / 'closure-manifest.json').write_bytes(raw)
    metadata.write_text(json.dumps({'version': VERSION, 'node_binary_sha256': NODE_BINARY,
        'fixture_revision': FIXTURE_REVISION, 'root_package_sha256': digest(package_file),
        'archive_sha256': ARCHIVE_HASH, 'lock_sha256': digest(LOCK),
        'lifecycle_complete': True, 'lifecycle_script_sha256': digest(lifecycle),
        'digest': hashlib.sha256(raw).hexdigest(), 'files': len(entries),
        'scope': 'official CLI against synthetic local TLS model only; no account or provider acceptance'}, indent=2) + '\n')
    print(json.dumps({'status': 'PREPARED', 'output': str(out), 'files': len(entries)}))


if __name__ == '__main__':
    main()

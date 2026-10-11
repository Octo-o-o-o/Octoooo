#!/usr/bin/env python3
"""Prepare the pinned official OpenCode test binary locally, never globally."""
from pathlib import Path
import base64
import hashlib
import io
import json
import platform
import tarfile
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
VERSION = '1.18.35'
PINS = {
    ('Darwin', 'arm64'): (
        'opencode-darwin-arm64', 'artifacts/native-test-runtimes/opencode-darwin-arm64-1.18.35',
        'sha512-WlM5yNbT6OppyXBaTgnri0tnsi/axeLl16vlIrfIdjm4yEvuZVD0JBpBNOLBI21jig0Rw7/HRAO0XWokgJge9g==',
        '8c3c351b138cfe35905ab11846a1373f1beea590aee7eda412fb765b72c79d82', 'opencode'),
    ('Windows', 'amd64'): (
        'opencode-windows-x64', 'artifacts/w09-server-connectors-development/official/opencode-windows-x64',
        'sha512-KFFt0MPMoKsniQ9NO0HqVIYM7ZoVwKNT+xg6oNOk0qRgPk2sAHCDcKZCnAuzVmdEzG7MJfDdkav9kjVCZce6sQ==',
        '83567c13cc5e361ded7e48351cb024cd4503285960d82c30fc585194da46d757', 'opencode.exe'),
}


def main():
    pin = PINS.get((platform.system(), platform.machine().lower()))
    if pin is None:
        raise SystemExit('No verified official native test profile for this platform')
    package, directory, integrity, binary_hash, executable = pin
    out = ROOT / directory
    binary = out / 'package/bin' / executable
    if binary.exists():
        if binary.is_symlink() or hashlib.sha256(binary.read_bytes()).hexdigest() != binary_hash:
            raise SystemExit('Existing native test binary does not match the pinned profile')
        print('Verified existing native test binary:', package, VERSION)
        return
    url = f'https://registry.npmjs.org/{package}/-/{package}-{VERSION}.tgz'
    with urllib.request.urlopen(url, timeout=90) as response:
        data = response.read(250 * 1024 * 1024 + 1)
    if len(data) > 250 * 1024 * 1024 or 'sha512-' + base64.b64encode(hashlib.sha512(data).digest()).decode() != integrity:
        raise SystemExit('Official native test archive integrity mismatch')
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
        member = archive.getmember('package/bin/' + executable)
        if not member.isfile() or member.size > 240 * 1024 * 1024:
            raise SystemExit('Unexpected native binary archive member')
        content = archive.extractfile(member).read()
    if hashlib.sha256(content).hexdigest() != binary_hash:
        raise SystemExit('Official native executable hash mismatch')
    binary.parent.mkdir(parents=True, exist_ok=True)
    with binary.open('xb') as target:
        target.write(content)
    binary.chmod(0o700)
    (out / 'provenance.json').write_text(json.dumps(dict(package=package, version=VERSION, integrity=integrity, binarySHA256=binary_hash), indent=2) + '\n')
    print('Prepared verified native test binary:', package, VERSION)


if __name__ == '__main__':
    main()

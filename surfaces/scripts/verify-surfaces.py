"""Build and test task-owned mock surfaces; never target a physical device."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument('--platform', required=True, choices=['apple', 'android', 'harmony', 'watches', 'linux'])
parser.add_argument('--skip-gt3', action='store_true', help='Explicitly defer GT3; never marks its native gate passed')
parser.add_argument('--mode', choices=['mock'], default='mock')
args = parser.parse_args()
output = ROOT / 'artifacts/r6' / ('verify-' + args.platform + '-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
output.mkdir(parents=True)
env = {k: v for k, v in os.environ.items() if not k.startswith(('OCTO_', 'DOTENV_'))}
env['JAVA_HOME'] = '/Applications/Android Studio.app/Contents/jbr/Contents/Home'
env['DEVECO_SDK_HOME'] = '/Applications/DevEco-Studio.app/Contents/sdk'
env['NODE_HOME'] = '/Applications/DevEco-Studio.app/Contents/tools/node'
results = []

def run(label, command, cwd=ROOT, timeout=1800):
    log = output / (label + '.log')
    with log.open('wb') as stream:
        try:
            result = subprocess.run(command, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                                    stdout=stream, stderr=subprocess.STDOUT, timeout=timeout)
            code = result.returncode
        except subprocess.TimeoutExpired:
            code = 124
    results.append({'label': label, 'command': command, 'cwd': str(cwd), 'exit_code': code,
                    'log': str(log), 'sha256': hashlib.sha256(log.read_bytes()).hexdigest()})
    (output / 'results.json').write_text(json.dumps({'platform': args.platform, 'mode': args.mode,
        'evidence_level': 'software and owned simulators only', 'results': results}, indent=2))
    if code:
        print(json.dumps({'status': 'FAILED', 'label': label, 'exit_code': code, 'results': str(output / 'results.json')}))
        raise SystemExit(code)

py = sys.executable
if args.platform == 'apple':
    run('xcode-version', ['xcodebuild', '-version'])
    run('swift-version', ['swift', '--version'])
    run('apple-clear-lifecycle', [py, 'scripts/verify-apple-clear.py'])
    run('core-unit', ['swift', 'test'], ROOT / 'mobile/apple')
    run('apple-native-ui', [py, 'scripts/apple-integration-run.py'])
elif args.platform == 'android':
    run('gradle-version', ['./gradlew', '--version'], ROOT / 'mobile/android')
    run('android-build-lint-unit', [py, 'scripts/android-build-run.py'])
    run('display-native-ui', [py, 'scripts/android-ui-run.py', '--display'])
    run('phone-pad-ui', [py, 'scripts/android-ui-run.py'])
    run('android12-largefont-ui', [py, 'scripts/android-ui-run.py', '--android12', '--large-font'])
elif args.platform == 'linux':
    run('linux-display-core', [str(ROOT / 'linux/display/compile-tests.sh')])
elif args.platform == 'harmony':
    run('harmony-unsigned-preflight', [py, 'scripts/harmony-unsigned-preflight.py', str(ROOT / 'mobile/harmonyos')])
    run('harmony-push-lifecycle-race', ['node', 'scripts/verify-harmony-push-race.mjs'])
    hvigor = '/Applications/DevEco-Studio.app/Contents/tools/hvigor/bin/hvigorw'
    run('hvigor-version', [hvigor, '--version'], ROOT / 'mobile/harmonyos')
    for target in ['default', 'ohosTest']:
        run('harmony-build-' + target, [hvigor, '--mode', 'module', '-p', 'product=default',
            '-p', 'module=entry@' + target, '-p', 'buildMode=debug', 'assembleHap', '--no-daemon'], ROOT / 'mobile/harmonyos')
    run('harmony-phone-native-ui-contract', [py, 'scripts/harmony-boot-check.py', '--network', '--contracts'])
    run('harmony-pad-native-ui-contract', [py, 'scripts/harmony-boot-check.py', '--network', '--contracts', '--pad'])
else:
    run('watchos-native-ui', [py, 'scripts/apple-integration-run.py', '--watch'])
    run('wear-build-lint-unit', ['./gradlew', '--no-daemon', ':core:testDebugUnitTest', ':wear:assembleDebug',
        ':wear:lintDebug', ':wear:assembleDebugAndroidTest'], ROOT / 'mobile/android')
    run('wear-native-ui', [py, 'scripts/android-ui-run.py', '--wear'])
    if not args.skip_gt3:
        run('gt3-lite-protocol', ['node', '--test', 'HuaWei_GT3/tests/bridge.test.mjs'])
        run('gt3-bridge-unit', [py, '-m', 'unittest', 'discover', '-s', 'tests', '-v'], ROOT / 'HuaWei_GT3')
if args.platform == 'watches' and args.skip_gt3:
    record = json.loads((output / 'results.json').read_text())
    record['status'] = 'PASS_WITH_DEFERRED_GT3'
    record['deferred'] = ['GT3 explicitly deferred by user on 2026-09-13; native build not passed']
    (output / 'results.json').write_text(json.dumps(record, indent=2))
    print(json.dumps({'status': record['status'], 'results': str(output / 'results.json')}))
    raise SystemExit(0)
if args.platform == 'watches':
    pending = ['GT3 Lite official SDK/toolchain/signing and native HAP build are not available; protocol tests do not replace them']
    record = json.loads((output / 'results.json').read_text())
    record['status'] = 'PARTIAL'
    record['verified'] = ['watchOS simulator', 'Wear OS simulator', 'GT3 companion and protocol tests']
    record['pending'] = pending
    (output / 'results.json').write_text(json.dumps(record, indent=2))
    print(json.dumps({'status': 'PARTIAL', 'pending': pending, 'results': str(output / 'results.json')}))
    raise SystemExit(2)
print(json.dumps({'status': 'PASS', 'results': str(output / 'results.json')}))

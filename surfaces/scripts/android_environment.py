"""Shared Android SDK discovery; local device data stays outside the repository."""
import json
import os
import sys
from pathlib import Path


def configuration():
    home = Path.home()
    default_sdk = home / ('Library/Android/sdk' if sys.platform == 'darwin' else 'Android/Sdk')
    if sys.platform == 'win32':
        default_sdk = Path(os.environ.get('LOCALAPPDATA', home / 'AppData/Local')) / 'Android/Sdk'
    sdk = Path(os.environ.get('ANYVIA_TEST_ANDROID_SDK') or os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or default_sdk).expanduser().resolve()
    emulator_sdk = Path(os.environ.get('ANYVIA_TEST_EMULATOR_SDK') or sdk).expanduser().resolve()
    avd = Path(os.environ.get('ANYVIA_TEST_AVD_HOME') or os.environ.get('ANDROID_AVD_HOME') or home / 'Library/Android/avd/Octoooo').expanduser().resolve()
    user = Path(os.environ.get('ANYVIA_TEST_ANDROID_USER_HOME') or os.environ.get('ANDROID_USER_HOME') or home / '.android').expanduser().resolve()
    return sdk, emulator_sdk, avd, user


def environment():
    sdk, emulator_sdk, avd, user = configuration()
    env = {k: v for k, v in os.environ.items() if not k.startswith(('OCTO_', 'DOTENV_'))}
    env.update(ANDROID_HOME=str(sdk), ANDROID_SDK_ROOT=str(sdk), ANDROID_AVD_HOME=str(avd), ANDROID_USER_HOME=str(user))
    if not env.get('JAVA_HOME'):
        studio_java = Path('/Applications/Android Studio.app/Contents/jbr/Contents/Home')
        if studio_java.is_dir():
            env['JAVA_HOME'] = str(studio_java)
    return env


def device_matrix():
    return json.loads((Path(__file__).resolve().parents[1] / 'mobile/android/devices.json').read_text())


def check():
    sdk, emulator_sdk, avd, user = configuration()
    suffix = '.exe' if sys.platform == 'win32' else ''
    required = [sdk / ('platform-tools/adb' + suffix), emulator_sdk / ('emulator/emulator' + suffix)]
    devices = {}
    for name, entry in device_matrix()['devices'].items():
        registry = avd / (entry['avd'] + '.ini')
        required.extend([registry, sdk / entry['image'] / 'package.xml'])
        if registry.is_file():
            values = dict(line.split('=', 1) for line in registry.read_text().splitlines() if '=' in line)
            config = Path(values['path']) / 'config.ini'
            required.append(config)
            if config.is_file():
                values = dict(line.split('=', 1) for line in config.read_text().splitlines() if '=' in line)
                actual_image = values.get('image.sysdir.1', '').rstrip('/')
                if actual_image != entry['image']:
                    raise ValueError(f'{name}: unexpected system image {actual_image}')
        devices[name] = str(registry)
    missing = [str(p) for p in required if not p.exists()]
    print(json.dumps(dict(sdk=str(sdk), emulator_sdk=str(emulator_sdk), avd_home=str(avd), user_home=str(user), devices=devices, missing=missing), indent=2))
    if missing:
        raise SystemExit(1)


if __name__ == '__main__':
    check()

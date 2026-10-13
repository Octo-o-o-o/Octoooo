"""Refuse signing configuration before the mock-only Harmony verification pipeline."""
import pathlib
import re
import sys


def check(project):
    profiles = [project / 'build-profile.json5', *project.glob('*/build-profile.json5')]
    for profile in profiles:
        if not profile.is_file():
            continue
        # Conservative: even an empty/commented signing declaration needs explicit review.
        # Do not parse, print, remove or rewrite any signing material.
        if re.search(r'\bsigningConfigs?\b', profile.read_text()):
            print('BLOCKED: Harmony mock verification found signing declarations. '
                  'Use a separately prepared unsigned candidate; no build task was started.', file=sys.stderr)
            return 1
    if not profiles[0].is_file():
        print('BLOCKED: Harmony build profile is missing.', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(check(pathlib.Path(sys.argv[1])))

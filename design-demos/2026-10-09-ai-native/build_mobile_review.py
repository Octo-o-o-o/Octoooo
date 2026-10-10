"""Package the reviewed prototypes without overwriting previous review archives."""
from pathlib import Path
import hashlib
import json
import zipfile

ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[1]
DEST = Path.home() / 'Downloads/Anyvia_Phone_First_Demo_Review_2026-10-09.zip'
qa = json.loads((ROOT/'review/qa-phone-first.json').read_text(encoding='utf-8'))
assert len(qa['tests']) == 20 and all(t['pass'] for t in qa['tests'])
for name in ['mobile.html','mobile.js','mobile.css','phone-native.js','phone-native.css']:
    assert (ROOT/'frontend/dist'/name).is_file(), name
for original, copy in [('anyvia-mark.svg','anyvia-mark.svg'),('export/anyvia-favicon.svg','anyvia-favicon.svg'),('anyvia-mark-white-on-black.svg','anyvia-mark-dark.svg')]:
    assert (REPO/'docs/brand'/original).read_bytes() == (ROOT/'frontend/dist/assets'/copy).read_bytes()
references = [
    'docs/plan/2026-09-24-voice-ui-surface-alignment.md',
    'web/design-demos/anyvia-voice-pad/index.html',
    'web/design-demos/passport/passport-unified.html',
    'surfaces/linux/display/README.md',
    'firmware/ai-passport/main/octo_ui.c',
    'firmware/tab5/main/octo_theme.h',
    'docs/device-surface-kit/octoooo.fit-priority.md',
    'surfaces/mobile/apple/Intents/AnyviaShortcuts.swift',
    'surfaces/mobile/apple/App/VoiceSheet.swift',
]
sources = [{'path':p,'sha256':hashlib.sha256((REPO/p).read_bytes()).hexdigest()} for p in references if (REPO/p).is_file()]
(ROOT/'review/phone-reference-manifest.json').write_text(json.dumps(sources,ensure_ascii=False,indent=2),encoding='utf-8')
files = sorted(p for p in ROOT.rglob('*') if p.is_file() and p.name!='MANIFEST.sha256' and '__pycache__' not in p.parts)
(ROOT/'MANIFEST.sha256').write_text('\n'.join(f'{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.relative_to(ROOT).as_posix()}' for p in files)+'\n',encoding='utf-8')
with zipfile.ZipFile(DEST,'w',zipfile.ZIP_DEFLATED) as archive:
    for p in files+[ROOT/'MANIFEST.sha256']:
        archive.write(p,Path(ROOT.name)/p.relative_to(ROOT))
with zipfile.ZipFile(DEST) as archive:
    assert archive.testzip() is None
print(json.dumps({'archive':str(DEST),'files':len(files)+1,'bytes':DEST.stat().st_size,'sha256':hashlib.sha256(DEST.read_bytes()).hexdigest(),'browser_checks':len(qa['tests'])},ensure_ascii=False))

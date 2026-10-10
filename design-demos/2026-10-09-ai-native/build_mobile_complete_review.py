from pathlib import Path
import hashlib, json, zipfile
root=Path(__file__).resolve().parent
qa=json.loads((root/'review/qa-mobile-complete.json').read_text(encoding='utf-8'))
assert len(qa['tests'])==23 and all(t['pass'] for t in qa['tests'])
for name in ['mobile.html','mobile.js','phone-native.js','mobile-flow.js','mobile-flow.css']:
    assert (root/'frontend/dist'/name).is_file()
files=sorted(p for p in root.rglob('*') if p.is_file() and p.name!='MANIFEST.sha256' and '__pycache__' not in p.parts)
(root/'MANIFEST.sha256').write_text('\n'.join(f'{hashlib.sha256(p.read_bytes()).hexdigest()}  {p.relative_to(root).as_posix()}' for p in files)+'\n',encoding='utf-8')
dest=Path.home()/'Downloads/Anyvia_Mobile_Complete_Review_2026-10-09.zip'
with zipfile.ZipFile(dest,'w',zipfile.ZIP_DEFLATED) as archive:
    for p in files+[root/'MANIFEST.sha256']:
        archive.write(p,Path(root.name)/p.relative_to(root))
with zipfile.ZipFile(dest) as archive:
    assert archive.testzip() is None
print(json.dumps({'archive':str(dest),'files':len(files)+1,'sha256':hashlib.sha256(dest.read_bytes()).hexdigest(),'checks':len(qa['tests'])},ensure_ascii=False))

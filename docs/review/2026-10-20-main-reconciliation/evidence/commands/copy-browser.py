import json,hashlib,shutil
from pathlib import Path
source=Path(r'C:\WorkSpace\AV12-runtime-repair-20261012\tools\browser-cache-ipc2-orientation2').resolve()
manifest=Path(r'C:\WorkSpace\AV12-runtime-repair-20261012\evidence\webkit-orientation-native-cache-complete-manifest.json')
dest=Path('artifacts/convergence-20261020/playwright').resolve();dest.mkdir(exist_ok=False)
data=manifest.read_bytes();j=json.loads(data);verified=[]
for row in j['rows']:
 rel=Path(row['relative']);s=(source/rel).resolve();d=dest/rel
 if rel.is_absolute() or '..' in rel.parts or not s.is_relative_to(source) or s.is_symlink():raise RuntimeError('Invalid browser input')
 b=s.read_bytes()
 if len(b)!=row['bytes'] or hashlib.sha256(b).hexdigest()!=row['sha256']:raise RuntimeError('Browser source hash mismatch: '+str(rel))
 d.parent.mkdir(parents=True,exist_ok=True);d.write_bytes(b)
 if hashlib.sha256(d.read_bytes()).hexdigest()!=row['sha256']:raise RuntimeError('Browser copy mismatch')
 verified.append(row)
record=dict(sourceManifestSha256=hashlib.sha256(data).hexdigest(),kind=j['kind'],files=len(verified),bytes=sum(x['bytes'] for x in verified),source=str(source),destination=str(dest),rows=verified)
Path('artifacts/convergence-20261020/browser-tool-source.json').write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({k:v for k,v in record.items() if k!='rows'}))

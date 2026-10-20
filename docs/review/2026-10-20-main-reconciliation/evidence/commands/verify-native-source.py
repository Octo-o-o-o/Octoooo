import json,hashlib,sys
from pathlib import Path
records=json.loads(Path('native-source-files.json').read_text()); failures=[]
for r in records:
 p=Path(r['path'])
 if 'symlink' in r:
  if not p.is_symlink() or str(p.readlink())!=r['symlink']:failures.append(r['path'])
 elif not p.is_file() or hashlib.sha256(p.read_bytes()).hexdigest()!=r['sha256']:failures.append(r['path'])
result=dict(candidate='0eb56420f9b3460c962daf035855165ebea84d18',files=len(records),failures=failures,sourceManifestSha256=hashlib.sha256(Path('native-source-files.json').read_bytes()).hexdigest(),phase=sys.argv[1])
Path('evidence/native-source-'+sys.argv[1]+'.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps(result));sys.exit(bool(failures))

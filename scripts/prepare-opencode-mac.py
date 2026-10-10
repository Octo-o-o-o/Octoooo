#!/usr/bin/env python3
"""Install the verified official OpenCode Mac test runtime locally; honors HTTPS_PROXY."""
from pathlib import Path
import urllib.request,json,hashlib,base64,tarfile,io
root=Path(__file__).resolve().parents[1]
out=root/'artifacts/native-test-runtimes/opencode-darwin-arm64-1.18.35';out.mkdir(parents=True,exist_ok=True)
op=urllib.request.build_opener()
url='https://registry.npmjs.org/opencode-darwin-arm64/1.18.35'
with op.open(url,timeout=25) as r:meta=json.load(r)
assert meta['name']=='opencode-darwin-arm64' and meta['version']=='1.18.35'
with op.open(meta['dist']['tarball'],timeout=90) as r:data=r.read()
expected='sha512-'+base64.b64encode(hashlib.sha512(data).digest()).decode()
assert expected==meta['dist']['integrity']=='sha512-WlM5yNbT6OppyXBaTgnri0tnsi/axeLl16vlIrfIdjm4yEvuZVD0JBpBNOLBI21jig0Rw7/HRAO0XWokgJge9g=='
with tarfile.open(fileobj=io.BytesIO(data),mode='r:gz') as t:
 members=t.getmembers();print('Members:',[m.name for m in members])
 for name in ['package/bin/opencode','package/package.json']:
  m=t.getmember(name);assert m.isfile();b=t.extractfile(m).read();p=out/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b)
  if name.endswith('/opencode'):p.chmod(0o700)
info={'registry':url,'version':meta['version'],'integrity':meta['dist']['integrity'],'tarballSHA256':hashlib.sha256(data).hexdigest(),'binarySHA256':hashlib.sha256((out/'package/bin/opencode').read_bytes()).hexdigest()}
assert info['binarySHA256']=='8c3c351b138cfe35905ab11846a1373f1beea590aee7eda412fb765b72c79d82'
(out/'provenance.json').write_text(json.dumps(info,indent=2)+'\n');print(json.dumps(info,indent=2))

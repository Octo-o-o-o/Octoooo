"""Stage the separately supplied official Lite SDK, without changing source or installing."""
import argparse, hashlib, json, shutil
from pathlib import Path
p=argparse.ArgumentParser()
p.add_argument('--sdk',required=True,type=Path)
p.add_argument('--sha256',required=True)
p.add_argument('--phone-bundle',required=True)
p.add_argument('--phone-fingerprint',required=True)
p.add_argument('--output',required=True,type=Path)
a=p.parse_args()
if hashlib.sha256(a.sdk.read_bytes()).hexdigest()!=a.sha256.lower():p.error('SDK checksum mismatch')
if len(a.phone_fingerprint)!=64 or any(c not in '0123456789abcdefABCDEF' for c in a.phone_fingerprint):p.error('Exact SHA-256 signing fingerprint required')
if a.output.exists():p.error('Output must not exist; source and previous artifacts are preserved')
root=Path(__file__).resolve().parents[1]
shutil.copytree(root/'HuaWei_GT3/watch',a.output,ignore=shutil.ignore_patterns('build','.hvigor','node_modules'))
base=a.output/'entry/src/main/js/MainAbility'
shutil.copyfile(a.sdk,base/'common/wearengine.js')
(base/'app.js').write_text("import { P2pClient, Message, Builder } from './common/wearengine.js';\nimport { wearEngineTransport } from './common/wearEngineAdapter.js';\nimport { attachBridge, clearBridge } from './common/bridge.js';\nexport default { onCreate() { attachBridge(wearEngineTransport({ P2pClient: P2pClient, Message: Message, Builder: Builder }, "+json.dumps(a.phone_bundle)+", "+json.dumps(a.phone_fingerprint)+")); }, onDestroy() { clearBridge(); } };\n")
config=a.output/'entry/src/main/config.json';data=json.loads(config.read_text());data['module']['metaData']={'customizeData':[{'name':'supportLists','value':a.phone_bundle+':'+a.phone_fingerprint,'extra':''}]};config.write_text(json.dumps(data,indent=2)+'\n')
(a.output/'sdk-provenance.json').write_text(json.dumps({'sdk_sha256':a.sha256.lower(),'phone_bundle':a.phone_bundle,'signed':False,'installed':False},indent=2)+'\n')
print(json.dumps({'staged':str(a.output.resolve()),'signed':False,'installed':False}))

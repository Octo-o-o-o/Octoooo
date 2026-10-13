import subprocess,json,time
from pathlib import Path
root=Path(__file__).resolve().parents[1]
out=root/'artifacts/r6'/time.strftime('apple-%Y%m%dT%H%M%SZ',time.gmtime());out.mkdir(parents=True)
commands=[['swift','test'],['xcodebuild','-project','OctooooSurfaces.xcodeproj','-scheme','Octoooo','-sdk','iphonesimulator','-destination','generic/platform=iOS Simulator','-derivedDataPath',str(root/'artifacts/r6/apple-derived'),'build'],['xcodebuild','-project','OctooooSurfaces.xcodeproj','-scheme','OctooooWatch','-sdk','watchsimulator','-destination','generic/platform=watchOS Simulator','-derivedDataPath',str(root/'artifacts/r6/watch-derived'),'build']]
results=[]
for i,command in enumerate(commands):
 with (out/f'{i}.log').open('w') as log:
  run=subprocess.run(command,cwd=root/'mobile/apple',stdout=log,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL)
 results.append({'command':command,'exit_code':run.returncode,'log':str(out/f'{i}.log')})
 (out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps(results))
raise SystemExit(0 if all(r['exit_code']==0 for r in results) else 1)

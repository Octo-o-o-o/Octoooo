import subprocess,json,time
from pathlib import Path
root=Path(__file__).resolve().parents[1]
out=root/'artifacts/r6'/time.strftime('apple-ui-%Y%m%dT%H%M%SZ',time.gmtime());out.mkdir(parents=True)
devices=json.loads((root/'artifacts/r6/apple-simulators.json').read_text())
commands=[]
for name in ['iPad']:
 commands.append(['xcodebuild','-project','OctooooSurfaces.xcodeproj','-scheme','Octoooo','-destination','platform=iOS Simulator,id='+devices[name],'-parallel-testing-enabled','NO','-derivedDataPath',str(root/'artifacts/r6/apple-derived'),'-resultBundlePath',str(out/(name+'.xcresult')),'-collect-test-diagnostics','never','test'])
commands.extend([['xcodebuild','-project','OctooooSurfaces.xcodeproj','-scheme','OctooooWatch','-sdk','watchsimulator','-destination','generic/platform=watchOS Simulator','-derivedDataPath',str(root/'artifacts/r6/watch-derived'),'build'],['xcrun','simctl','install',devices['S9'],str(root/'artifacts/r6/watch-derived/Build/Products/Debug-watchsimulator/OctooooWatch.app')],['xcrun','simctl','launch',devices['S9'],'org.octoooo.r6.watch']])
results=[]
for i,command in enumerate(commands):
 with (out/f'{i}.log').open('w') as log: run=subprocess.run(command,cwd=root/'mobile/apple',stdout=log,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL)
 results.append({'command':command,'exit_code':run.returncode,'log':str(out/f'{i}.log')});(out/'results.json').write_text(json.dumps(results,indent=2))
 if run.returncode and i>=2: break
print(json.dumps(results));raise SystemExit(0 if all(r['exit_code']==0 for r in results) else 1)

import subprocess,json,time,os
from pathlib import Path
root=Path(__file__).resolve().parents[1]
out=root/'artifacts/r6'/time.strftime('android-build-%Y%m%dT%H%M%SZ',time.gmtime());out.mkdir(parents=True)
env=os.environ.copy();env['JAVA_HOME']='/Applications/Android Studio.app/Contents/jbr/Contents/Home'
results=[]
for task in [':core:testDebugUnitTest',':app:assembleCompanionDebug',':app:assembleDisplayDebug',':wear:assembleDebug',':app:lintCompanionDebug',':app:lintDisplayDebug',':wear:lintDebug',':app:assembleCompanionDebugAndroidTest',':app:assembleDisplayDebugAndroidTest',':wear:assembleDebugAndroidTest']:
 command=['./gradlew','--no-daemon',task]
 logfile=out/(task.replace(':','_')+'.log')
 with logfile.open('w')as log:run=subprocess.run(command,cwd=root/'mobile/android',env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
 results.append({'command':command,'exit_code':run.returncode,'log':str(logfile)});(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps(results));raise SystemExit(0 if all(r['exit_code']==0 for r in results)else 1)

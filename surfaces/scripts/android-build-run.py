import subprocess,json,time,os
from pathlib import Path
from android_environment import environment
root=Path(__file__).resolve().parents[1]
out=Path(os.environ['ANYVIA_TEST_OUTPUT']) if 'ANYVIA_TEST_OUTPUT' in os.environ else root/'artifacts/android'/time.strftime('build-%Y%m%dT%H%M%SZ',time.gmtime());out.mkdir(parents=True,exist_ok=False)
env=environment()
# Gradle's local.properties has precedence over ANDROID_HOME; reject silent divergence.
local=root/'mobile/android/local.properties'
if local.is_file():
 for line in local.read_text().splitlines():
  if line.strip().startswith('sdk.dir='):
   value=line.split('=',1)[1].strip().replace('\\:',':').replace('\\ ', ' ')
   if Path(value).expanduser().resolve()!=Path(env['ANDROID_HOME']):
    raise SystemExit('local.properties sdk.dir conflicts with selected SDK; update this ignored local file first')
results=[]
for task in [':core:testDebugUnitTest',':app:assembleCompanionDebug',':app:assembleDisplayDebug',':wear:assembleDebug',':app:lintCompanionDebug',':app:lintDisplayDebug',':wear:lintDebug',':app:assembleCompanionDebugAndroidTest',':app:assembleDisplayDebugAndroidTest',':wear:assembleDebugAndroidTest']:
 command=['./gradlew','--no-daemon',task]
 logfile=out/(task.replace(':','_')+'.log')
 with logfile.open('w')as log:run=subprocess.run(command,cwd=root/'mobile/android',env=env,stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
 results.append({'command':command,'exit_code':run.returncode,'log':str(logfile)});(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps(results));raise SystemExit(0 if all(r['exit_code']==0 for r in results)else 1)

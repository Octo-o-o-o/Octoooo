import subprocess,json,time,os,selectors,socket,re,sys,atexit
from pathlib import Path
root=Path(__file__).resolve().parents[1]
core=Path(os.environ.get('OCTOOOO_CORE_CANDIDATE',str(Path(__file__).resolve().parents[2])))
sdk=Path(os.environ.get('ANYVIA_TEST_ANDROID_SDK',os.environ.get('ANDROID_HOME',str(Path.home()/'Library/Android/sdk'))));adb=str(sdk/'platform-tools/adb')
out=Path(os.environ['ANYVIA_TEST_OUTPUT']) if 'ANYVIA_TEST_OUTPUT' in os.environ else root/'artifacts/r6'/time.strftime('android-ui-%Y%m%dT%H%M%SZ',time.gmtime());out.mkdir(parents=True,exist_ok=False)
env={k:v for k,v in os.environ.items() if not k.startswith(('OCTO_','DOTENV_'))};env['ANDROID_AVD_HOME']=os.environ.get('ANYVIA_TEST_AVD_HOME',str(root/'artifacts/r6/android-avd'));env['ANDROID_USER_HOME']=os.environ.get('ANYVIA_TEST_ANDROID_USER_HOME',str(root/'artifacts/r6/android-user'))
results=[]
adb_args=[adb]
if 'ANYVIA_TEST_ADB_PORT' in os.environ:
 adb_port=int(os.environ['ANYVIA_TEST_ADB_PORT'])
 if not 1024<=adb_port<=65535:raise ValueError('Invalid owned ADB port')
 with socket.socket() as probe:probe.bind(('127.0.0.1',adb_port))
 env['ANDROID_ADB_SERVER_PORT']=str(adb_port)
 adb_args=[adb,'-P',str(adb_port)]
 subprocess.run([*adb_args,'start-server'],env=env,stdin=subprocess.DEVNULL,capture_output=True,timeout=20,check=True)
 atexit.register(lambda: subprocess.run([*adb_args,'kill-server'],env=env,stdin=subprocess.DEVNULL,capture_output=True,timeout=15))
def record(command,name,timeout=120):
 r=subprocess.run(command,cwd=root,env=env,stdin=subprocess.DEVNULL,capture_output=True,timeout=timeout)
 log=out/(name+'.log');log.write_bytes(r.stdout+r.stderr)
 results.append({'command':command,'exit_code':r.returncode,'log':str(log)});(out/'results.json').write_text(json.dumps(results,indent=2));r.check_returncode();return r.stdout.decode(errors='replace')
wear='--wear' in sys.argv;pad12='--android12' in sys.argv;display='--display' in sys.argv
if wear and display:raise ValueError('Choose either wear or display')
flavor='display' if display else 'companion'
emulator_sdk=Path(os.environ['ANYVIA_TEST_EMULATOR_SDK']) if 'ANYVIA_TEST_EMULATOR_SDK' in os.environ else root/'artifacts/r6/android-sdk' if wear or pad12 else sdk
env['ANDROID_HOME']=str(emulator_sdk);env['ANDROID_SDK_ROOT']=str(emulator_sdk)
module='wear' if wear else 'app';app_id='org.octoooo.r6.wear' if wear else 'org.octoooo.r6.display' if display else 'org.octoooo.r6.android';test_count=1 if wear or display else 9
matrix=[('wear','OctooooR6Wear01a095b3',5582)] if wear else [('pad12','OctooooR6Pad12_01a095b3',5580)] if pad12 else [('display','OctooooR6Pad01a095b3',5578)] if display else [('phone','OctooooR6Phone01a095b3',5576),('pad','OctooooR6Pad01a095b3',5578)]
if '--tablet' in sys.argv: matrix=[entry for entry in matrix if entry[0]=='pad']
for name,avd,port in matrix:
 serial='emulator-'+str(port)
 for p in [port,port+1]:
  with socket.socket() as probe:probe.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);probe.bind(('127.0.0.1',p))
 server=None;emulator=None
 server_log=(out/(name+'-server.log')).open('w');emulator_log=(out/(name+'-emulator.log')).open('w')
 try:
  server=subprocess.Popen(['node','--import','tsx','scripts/native-mock-gateway.ts'],cwd=core,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=server_log,text=True)
  selector=selectors.DefaultSelector();selector.register(server.stdout,selectors.EVENT_READ)
  if not selector.select(20):raise RuntimeError('Synthetic server ready timeout')
  line=server.stdout.readline();server_log.write(line);server_log.flush();selector.close()
  if not json.loads(line).get('ready'):raise RuntimeError('Synthetic server failed')
  emulator=subprocess.Popen([str(emulator_sdk/'emulator/emulator'),'-avd',avd,'-port',str(port),'-no-window','-no-audio','-no-snapshot','-no-boot-anim','-gpu','swiftshader','-camera-back','none','-camera-front','none'],env=env,stdin=subprocess.DEVNULL,stdout=emulator_log,stderr=subprocess.STDOUT)
  deadline=time.monotonic()+180
  while True:
   if emulator.poll()is not None:raise RuntimeError('Owned emulator exited during boot')
   r=subprocess.run([*adb_args,'-s',serial,'shell','getprop','sys.boot_completed'],capture_output=True,text=True,timeout=10)
   if r.returncode==0 and r.stdout.strip()=='1':break
   if time.monotonic()>deadline:raise RuntimeError('Owned emulator boot timeout')
   time.sleep(2)
  if '--large-font' in sys.argv:
   record([*adb_args,'-s',serial,'shell','settings','put','system','font_scale','1.6'],name+'-font-scale')
  if wear:
   record([*adb_args,'-s',serial,'shell','dumpsys','activity','activities'],name+'-before-activities')
   record([*adb_args,'-s',serial,'shell','pm','list','packages'],name+'-packages')
   record([*adb_args,'-s',serial,'shell','settings','put','global','device_provisioned','1'],name+'-fixture-device-provisioned')
   record([*adb_args,'-s',serial,'shell','settings','put','secure','user_setup_complete','1'],name+'-fixture-user-setup')
   record([*adb_args,'-s',serial,'shell','settings','put','global','wearable_setup_has_run','1'],name+'-fixture-wear-setup')
   record([*adb_args,'-s',serial,'shell','dumpsys','battery','unplug'],name+'-fixture-unplug')
   record([*adb_args,'-s',serial,'shell','settings','put','system','screen_off_timeout','600000'],name+'-fixture-screen-timeout')
   record([*adb_args,'-s',serial,'shell','input','keyevent','KEYCODE_WAKEUP'],name+'-fixture-wake')
   record([*adb_args,'-s',serial,'shell','input','keyevent','KEYCODE_HOME'],name+'-fixture-home')
  apks=[(root/f'mobile/android/{module}/build/outputs/apk/debug/{module}-debug.apk','app'),(root/f'mobile/android/{module}/build/outputs/apk/androidTest/debug/{module}-debug-androidTest.apk','tests')] if wear else [(root/f'mobile/android/app/build/outputs/apk/{flavor}/debug/app-{flavor}-debug.apk','app'),(root/f'mobile/android/app/build/outputs/apk/androidTest/{flavor}/debug/app-{flavor}-debug-androidTest.apk','tests')]
  installed=record([*adb_args,'-s',serial,'shell','pm','list','packages',app_id],name+'-existing-package')
  if ('package:'+app_id) in installed.splitlines():
   record([*adb_args,'-s',serial,'shell','pm','clear',app_id],name+'-clear-fixture')
  for package,label in apks:
   record([*adb_args,'-s',serial,'install','-r',*(['-g'] if display and label=='app' else []),str(package)],name+'-install-'+label)
  selection=[] if wear else ['-e','class','org.octoooo.r6.DisplaySyntheticUiTest' if display else 'org.octoooo.r6.SurfaceUiTest,org.octoooo.r6.PresentationPlaybackTest']
  output=record([*adb_args,'-s',serial,'shell','am','instrument','-w',*selection,app_id+'.test/androidx.test.runner.AndroidJUnitRunner'],name+'-instrumentation',300)
  if not re.search(rf'OK \({test_count} tests?\)',output) or 'FAILURES!!!' in output or 'INSTRUMENTATION_FAILED' in output:
   results[-1]['test_verdict']='FAILED';(out/'results.json').write_text(json.dumps(results,indent=2));raise RuntimeError('Native UI tests failed; inspect instrumentation log')
  results[-1]['test_verdict']=f'PASS {test_count} tests';(out/'results.json').write_text(json.dumps(results,indent=2))
  record([*adb_args,'-s',serial,'pull','/sdcard/Android/data/'+app_id+'/files/r6-screens',str(out/(name+'-screens'))],name+'-screens')
 finally:
  try:
   if emulator is not None:
    if not (out/(name+'-screens')).exists():
     subprocess.run([*adb_args,'-s',serial,'pull','/sdcard/Android/data/'+app_id+'/files/r6-screens',str(out/(name+'-screens'))],capture_output=True,timeout=20)
    shot=subprocess.run([*adb_args,'-s',serial,'exec-out','screencap','-p'],capture_output=True,timeout=20);(out/(name+'-final.png')).write_bytes(shot.stdout)
    r=subprocess.run([*adb_args,'-s',serial,'logcat','-d','-s','AndroidRuntime:E'],capture_output=True,timeout=20);(out/(name+'-runtime-errors.log')).write_bytes(r.stdout+r.stderr)
   if emulator is not None and wear:
    for sub,label in [(['shell','dumpsys','activity','activities'],'final-activities'),(['shell','uiautomator','dump','/sdcard/r6-window.xml'],'final-window-dump'),(['pull','/sdcard/r6-window.xml',str(out/'wear-window.xml')],'final-window-pull')]:
     r=subprocess.run([*adb_args,'-s',serial]+sub,capture_output=True,timeout=20);(out/(label+'.log')).write_bytes(r.stdout+r.stderr)
    r=subprocess.run([*adb_args,'-s',serial,'exec-out','screencap','-p'],capture_output=True,timeout=20);(out/'wear-final.png').write_bytes(r.stdout)
  except (subprocess.SubprocessError, OSError) as error:
   (out/"cleanup-diagnostics-error.txt").write_text(type(error).__name__)
  if emulator is not None:
   subprocess.run([*adb_args,'-s',serial,'emu','kill'],capture_output=True,timeout=15)
   try:emulator.wait(timeout=15)
   except subprocess.TimeoutExpired:emulator.terminate();emulator.wait(timeout=10)
  if server is not None:
   server.terminate()
   try:server.wait(timeout=10)
   except subprocess.TimeoutExpired:server.kill();server.wait()
  server_log.close();emulator_log.close()
print(json.dumps(results))

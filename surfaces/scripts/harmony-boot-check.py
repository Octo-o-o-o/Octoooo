import subprocess,time,json,socket,sys,re,os,selectors,urllib.request
from pathlib import Path
root=Path(__file__).resolve().parents[1]
out=root/'artifacts/r6'/time.strftime('harmony-boot-%Y%m%dT%H%M%SZ',time.gmtime());out.mkdir(parents=True)
exe='/Applications/DevEco-Studio.app/Contents/tools/emulator/Emulator'
hdc='/Applications/DevEco-Studio.app/Contents/sdk/default/openharmony/toolchains/hdc'
name='OctooooR6HarmonyPad01a095b3' if '--pad' in sys.argv else 'OctooooR6HarmonyPhone01a095b3'
parent=root/'artifacts/r6/harmony-instances';target='127.0.0.1:13337'
with socket.socket()as probe:probe.bind(('127.0.0.1',13337))
results=[]
def record(command,label,timeout=30):
 run=subprocess.run(command,capture_output=True,timeout=timeout,stdin=subprocess.DEVNULL)
 log=out/(label+'.log');log.write_bytes(run.stdout+run.stderr)
 results.append({'command':command,'exit_code':run.returncode,'log':str(log)});(out/'results.json').write_text(json.dumps(results,indent=2));return run
server=None;server_log=None
log=(out/'emulator.log').open('w')
process=subprocess.Popen([exe,'-start',name,'-instancePath',str(parent),'-imageRoot',os.environ.get('HUAWEI_SDK_ROOT',str(Path.home()/'Library/Huawei/Sdk')),'-bootmode','coldboot_no_save','-hdcPort','13337'],stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT)
try:
 if '--network' in sys.argv:
  core=Path(os.environ.get('OCTOOOO_CORE_CANDIDATE',str(Path(__file__).resolve().parents[2])))
  env={k:v for k,v in os.environ.items() if not k.startswith(('OCTO_','DOTENV_'))}
  server_log=(out/'fixture-server.log').open('w')
  server=subprocess.Popen(['node','--import','tsx','scripts/native-mock-gateway.ts']+(['--export-golden',str(root/'mobile/shared/fixtures')] if '--export-golden' in sys.argv else []),cwd=core,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=server_log,text=True)
  selector=selectors.DefaultSelector();selector.register(server.stdout,selectors.EVENT_READ)
  if not selector.select(20):raise RuntimeError('Fixture ready timeout')
  line=server.stdout.readline();selector.close();server_log.write(line);server_log.flush()
  if not json.loads(line).get('ready'):raise RuntimeError('Fixture not ready')
 deadline=time.monotonic()+150
 while True:
  result=subprocess.run([hdc,'tconn',target],capture_output=True,timeout=10)
  info=subprocess.run([hdc,'-t',target,'shell','param','get','const.product.devicetype'],capture_output=True,timeout=10)
  if info.returncode==0 and info.stdout.strip() in [b'phone',b'default',b'tablet']:break
  if time.monotonic()>deadline:raise RuntimeError('Owned Harmony emulator did not become ready')
  time.sleep(3)
 record([hdc,'-t',target,'shell','param','get','const.product.devicetype'],'device-type').check_returncode()
 deadline=time.monotonic()+90
 while True:
  ready=subprocess.run([hdc,'-t',target,'shell','bm','dump','-a'],capture_output=True,timeout=15)
  if b'org.' in ready.stdout or b'com.' in ready.stdout:break
  if time.monotonic()>deadline:
   (out/'bundle-ready.log').write_bytes(ready.stdout+ready.stderr)
   raise RuntimeError('Owned emulator bundle manager did not become ready')
  time.sleep(3)
 record([hdc,'-t',target,'shell','bm','dump','-a'],'bundle-ready')
 deadline=time.monotonic()+90
 while True:
  completed=subprocess.run([hdc,'-t',target,'shell','param','get','bootevent.boot.completed'],capture_output=True,timeout=10)
  if completed.stdout.strip() in [b'true',b'1']:break
  if time.monotonic()>deadline:break
  time.sleep(3)
 record([hdc,'-t',target,'shell','param','get','bootevent.boot.completed'],'boot-completed')
 record([hdc,'-t',target,'shell','hidumper','-s','PowerManagerService'],'power-state')
 record([hdc,'-t',target,'shell','uitest','dumpLayout','-p','/data/local/tmp/octoooo-layout.json'],'layout')
 record([hdc,'-t',target,'file','recv','/data/local/tmp/octoooo-layout.json',str(out/'layout.json')],'layout-pull')
 result=record([hdc,'-t',target,'install',str(root/'mobile/harmonyos/entry/build/default/outputs/default/entry-default-unsigned.hap')],'install',90)
 if b'successfully'not in result.stdout.lower():
  record([hdc,'-t',target,'file','send',str(root/'mobile/harmonyos/entry/build/default/outputs/default/entry-default-unsigned.hap'),'/data/local/tmp/octoooo-r6.hap'],'send-hap')
  record([hdc,'-t',target,'shell','bm','install','-p','/data/local/tmp/octoooo-r6.hap'],'bundle-install')
  record([hdc,'-t',target,'shell','hilog','-x','-d','-t','100'],'install-log')
  raise RuntimeError('Unsigned HAP installation not confirmed; diagnostic retained')
 if '--contracts' in sys.argv:
  result=record([hdc,'-t',target,'install',str(root/'mobile/harmonyos/entry/build/default/outputs/ohosTest/entry-ohosTest-unsigned.hap')],'install-contract-tests',90)
  if b'successfully'not in result.stdout.lower():raise RuntimeError('Contract test HAP install failed')
  result=record([hdc,'-t',target,'shell','aa','test','-b','org.octoooo.r6.harmony','-m','entry_test','-s','unittest','OpenHarmonyTestRunner','-s','timeout','60000'],'contract-tests',100)
  (out/'contract-output.txt').write_bytes(result.stdout+result.stderr)
  if b'Tests run: 8, Failure: 0, Error: 0, Pass: 8, Ignore: 0' not in result.stdout or b'TestFinished-ResultCode: 0' not in result.stdout:raise AssertionError('Native contract tests not passed')
 record([hdc,'-t',target,'shell','uitest','uiInput','keyEvent','Home'],'wake-home')
 time.sleep(2)
 record([hdc,'-t',target,'shell','snapshot_display','-f','/data/local/tmp/octoooo-before.jpeg'],'before-screen')
 record([hdc,'-t',target,'file','recv','/data/local/tmp/octoooo-before.jpeg',str(out/'before.jpeg')],'before-pull')
 result=record([hdc,'-t',target,'shell','aa','start','-a','EntryAbility','-b','org.octoooo.r6.harmony']+(['--ps','r6Fixture','true'] if '--network' in sys.argv else []),'launch')
 if b'success'not in result.stdout.lower() and b'10106102' in result.stdout:
  record([hdc,'-t',target,'shell','uitest','uiInput','keyEvent','Power'],'wake-power')
  time.sleep(2)
  record([hdc,'-t',target,'shell','uitest','uiInput','keyEvent','Home'],'wake-home-after-power')
  time.sleep(2)
  result=record([hdc,'-t',target,'shell','aa','start','-a','EntryAbility','-b','org.octoooo.r6.harmony']+(['--ps','r6Fixture','true'] if '--network' in sys.argv else []),'launch-after-wake')
 if b'success'not in result.stdout.lower():raise RuntimeError('HAP launch not confirmed')
 time.sleep(5)
 record([hdc,'-t',target,'shell','uitest','dumpLayout','-p','/data/local/tmp/octoooo-app-layout.json'],'app-layout')
 record([hdc,'-t',target,'file','recv','/data/local/tmp/octoooo-app-layout.json',str(out/'app-layout.json')],'app-layout-pull')
 record([hdc,'-t',target,'shell','hilog','-x','-d','-t','100'],'app-log')
 record([hdc,'-t',target,'shell','snapshot_display','-f','/data/local/tmp/octoooo-r6.jpeg'],'screenshot')
 record([hdc,'-t',target,'file','recv','/data/local/tmp/octoooo-r6.jpeg',str(out/'phone.jpeg')],'pull-screenshot')
 counter=[0]
 def layout():
  counter[0]+=1;label='ui-'+str(counter[0])
  for attempt in range(3):
   dumped=record([hdc,'-t',target,'shell','uitest','dumpLayout','-p','/data/local/tmp/octoooo-test.json'],label+'-dump-'+str(attempt))
   if dumped.returncode==0 and b'DumpLayout saved to:' in dumped.stdout:
    pulled=record([hdc,'-t',target,'file','recv','/data/local/tmp/octoooo-test.json',str(out/(label+'.json'))],label+'-pull-'+str(attempt))
    if pulled.returncode==0:
     try:tree=json.loads((out/(label+'.json')).read_text());break
     except json.JSONDecodeError:pass
   time.sleep(.4)
  else:raise AssertionError('Native UI layout unavailable after transition')
  nodes=[]
  def visit(node):
   nodes.append(node.get('attributes',{}))
   for child in node.get('children',[]):visit(child)
  visit(tree);return nodes
 def node(key,value):
  found=[n for n in layout() if n.get(key)==value]
  if not found:raise AssertionError('Missing UI '+key+'='+value)
  return found[0]
 def click(key,value):
  n=node(key,value);coords=list(map(int,re.findall(r'\d+',n['bounds'])))
  if len(coords)!=4:raise AssertionError('Invalid UI bounds')
  x=(coords[0]+coords[2])//2;y=(coords[1]+coords[3])//2
  record([hdc,'-t',target,'shell','uitest','uiInput','click',str(x),str(y)],'click-'+str(counter[0]));time.sleep(.6)
 def scenario(value):
  click('id','settings')
  for attempt in range(10):
   nodes=layout();found=[n for n in nodes if n.get('id')=='mock-'+value and n.get('visible')=='true']
   if found:break
   rootbounds=list(map(int,re.findall(r'\d+',nodes[0]['bounds'])))
   w,h=rootbounds[2],rootbounds[3]
   order=['unpaired','verifying','pairing','offline','revoked','empty','no-permission','long-content','calm','running','attention','stale','unknown']
   seen=[order.index(n['id'][5:]) for n in nodes if n.get('id','').startswith('mock-') and n['id'][5:] in order and n.get('visible')=='true']
   earlier=bool(seen) and min(seen)>order.index(value)
   start,end=(h//3,h*3//4) if earlier else (h*3//4,h//3)
   record([hdc,'-t',target,'shell','uitest','uiInput','swipe',str(w//2),str(start),str(w//2),str(end),'800'],'settings-scroll-'+str(counter[0]))
  click('id','mock-'+value)
 def screen(label):
  record([hdc,'-t',target,'shell','snapshot_display','-f','/data/local/tmp/octoooo-test.jpeg'],label+'-capture')
  record([hdc,'-t',target,'file','recv','/data/local/tmp/octoooo-test.jpeg',str(out/(label+'.jpeg'))],label+'-pull')
 if '--network' in sys.argv:
  record([hdc,'-t',target,'rport','tcp:19341','tcp:19341'],'fixture-port')
  click('id','settings');node('text','http://127.0.0.1:19341')
  click('id','pair')
  deadline=time.monotonic()+35
  while not any(n.get('text')=='已同步 · 设备授权范围' for n in layout()):
   if time.monotonic()>deadline:raise AssertionError('Synthetic pairing did not synchronize')
   time.sleep(1)
  click('text','刷新并返回');node('text','已用 42%');click('id','attention-banner')
  node('text','51 项授权事项');click('id','activity-00000000-0000-4000-8000-000000000001');click('id','mark-read')
  deadline=time.monotonic()+20
  while not any(n.get('text')=='已读' for n in layout()):
   if time.monotonic()>deadline:raise AssertionError('Read not acknowledged')
   time.sleep(1)
  click('id','dismiss')
  deadline=time.monotonic()+20
  while not any(n.get('text')=='已忽略' for n in layout()):
   if time.monotonic()>deadline:raise AssertionError('Dismiss not acknowledged')
   time.sleep(1)
  with urllib.request.urlopen('http://127.0.0.1:19342/evidence',timeout=10) as response:evidence=json.load(response)
  if evidence['read']!=1 or evidence['dismissed']!=1 or evidence['source_status']!='running':raise AssertionError('Read/source ownership mismatch')
  screen('network-read')
  with urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:19342/revoke',method='POST'),timeout=10) as response:json.load(response)
  deadline=time.monotonic()+25
  while any(n.get('id')=='mark-read' or n.get('text')=='原生合成事项 1' for n in layout()):
   if time.monotonic()>deadline:raise AssertionError('Revoked detail retained')
   time.sleep(1)
  click('id','tab-usage');node('text','还没有用量采样');screen('network-revoked')
  (out/'network-verdict.json').write_text(json.dumps({'status':'PASS','evidence':evidence,'checks':['pair','pagination-51','explicit-read','source-unchanged','grant-removal']}))
  scenario('calm')
 node('id','usage-value');scenario('attention');node('text','已用 42%')
 click('id','attention-banner')
 activity=next(n for n in layout() if n.get('id','').startswith('activity-'))
 click('id',activity['id']);click('id','mark-read');node('text','已读');screen('read')
 if any(n.get('text')=='待查看' for n in layout()):raise AssertionError('List retained stale unread state')
 click('id','tab-usage');node('text','已用 42%')
 scenario('unknown');node('text','未知');screen('unknown')
 scenario('stale');node('text','旧采样 · 非实时');screen('stale')
 if '--layout' in sys.argv:
  for state in ['unpaired','verifying','pairing','offline','revoked','empty','no-permission','long-content']:
   scenario(state)
   for page in ['standby','usage','inbox','consumption','settings']:
    click('id','tab-'+page)
    voice=node('id','voice-fab')
    bounds=list(map(int,re.findall(r'\d+',voice['bounds'])))
    if len(bounds)!=4 or bounds[2]<=bounds[0] or bounds[3]<=bounds[1]:raise AssertionError('Voice button has no hit area')
    if page != 'settings' and state in ['unpaired','verifying','pairing','offline','revoked']:
     node('text',{'unpaired':'连接后，让事情来到手边','verifying':'正在验证设备授权','pairing':'等待你确认配对','offline':'正在恢复同步','revoked':'设备授权已失效'}[state])
    screen('layout-'+state+'-'+page)
   click('id','tab-usage')
  click('id','voice-fab');node('id','voice-mic');screen('layout-voice')
 (out/'ui-verdict.json').write_text(json.dumps({'status':'PASS','device':name,'checks':['native-page','explicit-read','usage-return','unknown','stale']}))
finally:
 record([exe,'-stop',name,'-instancePath',str(parent)],'stop',30)
 try:process.wait(timeout=15)
 except subprocess.TimeoutExpired:process.terminate();process.wait(timeout=10)
 record([hdc,'tconn',target,'-remove'],'disconnect',15)
 log.close()
 if server is not None:
  server.terminate()
  try:server.wait(timeout=10)
  except subprocess.TimeoutExpired:server.kill();server.wait()
 if server_log is not None:server_log.close()
print(json.dumps(results))

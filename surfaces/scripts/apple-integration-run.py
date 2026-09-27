import subprocess,json,time,os,selectors,sys
from pathlib import Path
root=Path(__file__).resolve().parents[1]
core=Path(os.environ.get('OCTOOOO_CORE_CANDIDATE',str(Path(__file__).resolve().parents[2])))
out=root/'artifacts/r6'/time.strftime('apple-integration-%Y%m%dT%H%M%SZ',time.gmtime());out.mkdir(parents=True)
devices=json.loads((root/'artifacts/r6/apple-simulators.json').read_text())
results=[]
watch='--watch' in sys.argv
for name in (['S9'] if watch else ['iPad'] if '--focused' in sys.argv else ['iPad','Air']):
 env={k:v for k,v in os.environ.items() if not k.startswith(('OCTO_','DOTENV_'))}
 server_log=(out/(name+'-server.log')).open('w')
 server=subprocess.Popen(['node','--import','tsx','scripts/native-mock-gateway.ts','--fault-proxy'],cwd=core,env=env,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=server_log,text=True)
 try:
  selector=selectors.DefaultSelector();selector.register(server.stdout,selectors.EVENT_READ)
  if not selector.select(20): raise RuntimeError('Synthetic server ready timeout')
  line=server.stdout.readline();server_log.write(line);server_log.flush()
  if not json.loads(line).get('ready'): raise RuntimeError('Synthetic server failed')
  selector.close()
  command=['xcodebuild','-project','OctooooSurfaces.xcodeproj','-scheme','OctooooWatch' if watch else 'Octoooo','-destination',('platform=watchOS Simulator,id=' if watch else 'platform=iOS Simulator,id=')+devices[name],'-parallel-testing-enabled','NO','-derivedDataPath',str(root/('artifacts/r6/watch-derived' if watch else 'artifacts/r6/apple-derived')),'-resultBundlePath',str(out/(name+'.xcresult')),'-collect-test-diagnostics','never','CODE_SIGNING_ALLOWED=YES','CODE_SIGN_IDENTITY=-','test']
  if '--focused' in sys.argv: command.append('-only-testing:OctooooUITests/SurfaceUITests/testRealSyntheticGatewayPairingPaginationReadAndGrantRemoval')
  with (out/(name+'.log')).open('w') as log: run=subprocess.run(command,cwd=root/'mobile/apple',stdout=log,stderr=subprocess.STDOUT,stdin=subprocess.DEVNULL)
  results.append({'command':command,'exit_code':run.returncode,'log':str(out/(name+'.log'))});(out/'results.json').write_text(json.dumps(results,indent=2))
 finally:
  server.terminate()
  try: server.wait(timeout=10)
  except subprocess.TimeoutExpired: server.kill();server.wait()
  server_log.close()
 if results[-1]['exit_code']!=0: break
print(json.dumps(results));raise SystemExit(0 if results and all(r['exit_code']==0 for r in results) else 1)

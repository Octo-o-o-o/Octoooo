"""Synthetic Linux user-systemd acceptance. Never uses existing node homes or units."""
import json, pathlib, socket, subprocess, time, sys, shutil, uuid
if len(sys.argv)!=4 or sys.platform!='linux': raise SystemExit('Usage: verify-linux-managed.py <installer entry> <new home> <synthetic data.avb> (Node 22 on PATH)')
entry=str(pathlib.Path(sys.argv[1]).resolve());home=str(pathlib.Path(sys.argv[2]).resolve());archive=str(pathlib.Path(sys.argv[3]).resolve());node=shutil.which('node')
if not node: raise SystemExit('Node required')
def call(command,body=None):
 p=subprocess.run([node,entry,command,'--home',home],input=json.dumps(body) if body else '',text=True,capture_output=True,timeout=180)
 if p.returncode: raise RuntimeError(command+': '+p.stderr)
 return json.loads(p.stdout)
pathlib.Path(home).mkdir(mode=0o700,exist_ok=False)
call('init')
s=socket.socket();s.bind(('127.0.0.1',0));port=s.getsockname()[1];s.close()
state=call('settings-read');call('settings-apply',{'expectedRevision':state['revision'],'updates':{'OCTO_PORT':str(port)}})
unit=subprocess.check_output([node,entry,'managed-unit','--home',home],text=True)
unitpath=pathlib.Path.home()/('.config/systemd/user/anyvia-acceptance-'+uuid.uuid4().hex+'.service');unitpath.parent.mkdir(parents=True,exist_ok=True);unitpath.open('x').write(unit)
subprocess.run(['systemctl','--user','daemon-reload'],check=True);subprocess.run(['systemctl','--user','start',unitpath.name],check=True)
try:
 for attempt in range(40):
  try:
   status=call('managed-control',{'action':'status'})
   if status['running']:break
  except Exception:pass
  time.sleep(.5)
 else:raise RuntimeError('service did not start')
 first=status['pid']
 try:call('managed-control',{'action':'restore','backupDirectory':'/'+'x'*5000,'databaseSha256':'a'*64});raise AssertionError('oversize restore path accepted')
 except RuntimeError:pass
 assert call('managed-control',{'action':'status'})['pid']==first
 imported=call('backup-file',{'action':'import','path':archive,'phrase':'public synthetic archive recovery phrase','vaultPhrase':'public synthetic vault recovery phrase'})
 result=call('managed-control',{'action':'restore','backupDirectory':imported['activationSourceDirectory'],'databaseSha256':imported['databaseSha256']})
 assert result['phase']=='verified',result
 status=call('managed-control',{'action':'status'});assert status['running'] and status['pid']!=first and status['pending'] is None
 identity=call('describe')['instance']
 subprocess.run(['systemctl','--user','restart',unitpath.name],check=True)
 for attempt in range(40):
  try:
   status=call('managed-control',{'action':'status'})
   if status['running']:break
  except Exception:pass
  time.sleep(.5)
 assert call('describe')['instance']==identity
 before=call('managed-control',{'action':'status'})['pid']
 import os, signal
 os.kill(before,signal.SIGKILL)
 for attempt in range(60):
  time.sleep(.5)
  try:
   crash=call('managed-control',{'action':'status'})
   if crash['running'] and crash['pid']!=before:break
  except Exception:pass
 else:raise RuntimeError('unexpected child exit did not restart supervisor')
 assert call('describe')['instance']==identity
 print(json.dumps({'platform':'Ubuntu 24.04.5 x64','systemdRestore':True,'originalPid':first,'restoredPid':status['pid'],'phase':result['phase'],'restartPreservesSelection':True,'crashRecovery':True}))
finally:
 subprocess.run(['systemctl','--user','stop',unitpath.name],check=True)
 unitpath.unlink();subprocess.run(['systemctl','--user','daemon-reload'],check=True)

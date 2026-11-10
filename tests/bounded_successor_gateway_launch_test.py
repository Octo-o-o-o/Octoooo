"""Public-files-only tests; one POSIX case owns a real inert Python child."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
import signal
import subprocess
import sys
import time
from unittest.mock import patch

source=Path(__file__).resolve().parents[1]/'scripts/bounded-successor-gateway-launch.py'
spec=importlib.util.spec_from_file_location('public_gateway_operations',source)
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
real_monotonic,real_sleep=time.monotonic,time.sleep


class GatewayOperations(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='anyvia-PUBLIC-gateway-parent-')
        self.root=Path(self.temp.name).resolve()
        self.runtime=self.root/'runtime';self.home=self.root/'home'
        self.runtime.mkdir();self.home.mkdir()
        self.node=self.runtime/'node';self.entry=self.runtime/'apps/gateway/dist/index.js'
        self.entry.parent.mkdir(parents=True)
        self.node.write_bytes(b'PUBLIC inert Node port');self.entry.write_bytes(b'PUBLIC inert main')
        (self.home/'.env').write_bytes(b'PUBLIC fixture only\n')
        source_manifest=self.root/'source.json';source_manifest.write_text('{}')
        self.manifest=self.root/'runtime.json'
        self.manifest.write_text(json.dumps({'root':str(self.runtime),'files':[
            {'path':p.relative_to(self.runtime).as_posix(),'bytes':p.stat().st_size,'sha256':'sha256:'+module.sha(p.read_bytes())} for p in (self.node,self.entry)]}))
        self.raw={'format':'anyvia.owner-test-window/1','windowId':'PUBLIC-window','ownerStartAuthorized':True,'startAtMs':1000000,'hardStopAtMs':1900000,
            'successorCandidateFiles':{'sourceManifest':str(source_manifest),'runtimeManifest':str(self.manifest)},
            'boundedTestAuthorization':{'successor':{'candidate':{'anyviaSourceDigest':'sha256:'+module.sha(source_manifest.read_bytes()),'anyviaRuntimeDigest':'sha256:'+module.sha(self.manifest.read_bytes())}}},
            'gatewayAutomation':{'format':'anyvia.successor-gateway-operations/1','runtimeRoot':str(self.runtime),'nodePath':str(self.node),'home':str(self.home),
                'homeIdentity':[self.home.stat().st_dev,self.home.stat().st_ino],'environmentSha256':module.sha((self.home/'.env').read_bytes()),'databaseIdentities':[],'launcherSha256':module.sha(source.read_bytes())}}
        self.window=self.root/'window.json';self.clock=1000.;self.signals=[];self.calls=[]
        parent=self
        class Child:
            returncode=0
            def poll(self):return 0 if parent.signals else None
            def send_signal(self,sig):parent.signals.append(sig)
        self.child=Child()
        self.write()
        for file in self.root.rglob('*'):
            if file.is_file():file.chmod(0o600)
    def tearDown(self):
        self.assertEqual(self.root,Path(self.temp.name).resolve())
        self.temp.cleanup()
    def write(self):
        self.window.write_text(json.dumps(self.raw));self.window.chmod(0o600);self.digest=module.sha(self.window.read_bytes())
    def popen(self,argv,**kwargs):self.calls.append((argv,kwargs));return self.child
    def sleep(self,_):self.clock+=300.
    def launch(self,role='gateway'):
        with patch.object(module.time,'time',lambda:self.clock),patch.object(module.time,'monotonic',lambda:self.clock),patch.object(module.time,'sleep',self.sleep),patch.object(module.subprocess,'Popen',self.popen):
            return module.launch(str(self.window),self.digest,role)
    def test_inactive_template_touches_no_personal_home_or_process(self):
        self.raw['ownerStartAuthorized']=False;self.raw['gatewayAutomation']['home']='ABSENT-PUBLIC-HOME';self.write()
        with self.assertRaisesRegex(RuntimeError,'fresh explicit'):self.launch()
        self.assertEqual(self.calls,[])
    def test_gateway_entry_uses_no_node_flags_and_stops_once(self):
        with patch.dict(os.environ,{'NODE_OPTIONS':'PUBLIC-forbidden','NODE_PATH':'PUBLIC-forbidden','OCTO_LEAK':'PUBLIC-forbidden'}):self.launch()
        self.assertEqual(self.calls[0][0],[str(self.node),str(self.entry)])
        env=self.calls[0][1]['env'];self.assertNotIn('NODE_OPTIONS',env);self.assertNotIn('NODE_PATH',env);self.assertNotIn('OCTO_LEAK',env)
        self.assertEqual(env['OCTO_BOUNDED_OWNER_TEST_WINDOW_SHA256'],self.digest);self.assertEqual(len(self.signals),1)
        self.clock=1000.
        with self.assertRaises(FileExistsError):self.launch()
        self.assertEqual(len(self.calls),1)
    def test_changed_runtime_is_rejected_before_process(self):
        self.entry.write_bytes(b'PUBLIC changed')
        with self.assertRaisesRegex(RuntimeError,'entry runtime'):self.launch()
        self.assertEqual(self.calls,[])
    def test_host_gets_its_exact_entry_and_window_without_node_flags(self):
        entry=self.runtime/'scripts/bounded-successor-host-launch.mjs';entry.parent.mkdir();entry.write_bytes(b'PUBLIC inert Host entry');entry.chmod(0o600)
        config=self.home/'host-config.json';config.write_text('{}');config.chmod(0o600)
        self.raw['hostAutomation']={'format':'anyvia.successor-host-operations/1','runtimeRoot':str(self.runtime),'hostHome':str(self.home),'nativeDirectory':str(self.root/'native'),
            'originalConfigPath':str(config),'originalConfigSha256':module.sha(config.read_bytes()),'nodePath':str(self.node),'helperSha256':'PUBLIC',
            'launcherSha256':module.sha(entry.read_bytes()),'supervisorSha256':module.sha(source.read_bytes())}
        manifest=json.loads(self.manifest.read_text());manifest['files'].append({'path':entry.relative_to(self.runtime).as_posix(),'bytes':entry.stat().st_size,'sha256':'sha256:'+module.sha(entry.read_bytes())})
        self.manifest.write_text(json.dumps(manifest));self.raw['boundedTestAuthorization']['successor']['candidate']['anyviaRuntimeDigest']='sha256:'+module.sha(self.manifest.read_bytes());self.write()
        self.launch('host')
        self.assertEqual(self.calls[0][0],[str(self.node),str(entry),str(self.window),self.digest])
        self.assertEqual(len(self.signals),1)
    def test_late_admission_does_not_reset_start(self):
        self.clock=1120.001
        with self.assertRaisesRegex(RuntimeError,'first admission'):self.launch()
        self.assertEqual(self.calls,[])
    def test_failed_stop_write_still_signals_child(self):
        original=module.exclusive
        def write(file,value):
            if str(file).endswith('.stopped.json'):raise OSError('PUBLIC injected stop write failure')
            original(file,value)
        with patch.object(module,'exclusive',write),self.assertRaisesRegex(OSError,'stop write failure'):self.launch()
        self.assertEqual(len(self.signals),1)
    def test_unresponsive_owned_child_is_reaped_at_hard_deadline(self):
        actions=[]
        class Unresponsive:
            returncode=None
            def poll(self):return self.returncode
            def send_signal(self,sig):actions.append(('signal',sig))
            def terminate(self):actions.append(('terminate',))
            def kill(self):actions.append(('kill',));self.returncode=-9
            def wait(self,timeout):actions.append(('wait',timeout));return self.returncode
        self.child=Unresponsive()
        self.sleep=lambda _:setattr(self,'clock',self.clock+60.)
        with self.assertRaisesRegex(RuntimeError,'not a confirmed normal stop'):self.launch()
        self.assertEqual(actions,[('signal',signal.SIGINT),('terminate',),('kill',),('wait',5)])
        self.assertIsNotNone(self.child.poll())
        self.assertLessEqual(self.clock,1900.25+60.)
        self.clock=1000.
        with self.assertRaises(FileExistsError):self.launch()
        self.assertEqual(len(self.calls),1)
    def test_observation_error_does_not_orphan_ignoring_child(self):
        actions=[]
        class Unresponsive:
            returncode=None
            def poll(self):return self.returncode
            def send_signal(self,sig):actions.append(sig)
            def terminate(self):actions.append('terminate')
            def kill(self):actions.append('kill');self.returncode=-9
            def wait(self,timeout):return self.returncode
        self.child=Unresponsive()
        def sleep(_):
            self.clock+=60.
            self.window.write_text('PUBLIC changed after launch')
        self.sleep=sleep
        with self.assertRaisesRegex(RuntimeError,'not a confirmed normal stop'):self.launch()
        self.assertEqual(actions,[signal.SIGINT,'terminate','kill'])
        self.assertIsNotNone(self.child.poll())
    def test_failed_latch_and_abnormal_exit_are_both_retained(self):
        self.child.returncode=None
        self.child.poll=lambda:self.child.returncode
        self.child.terminate=lambda:self.signals.append('terminate')
        self.child.kill=lambda:setattr(self.child,'returncode',-9)
        self.child.wait=lambda timeout:self.child.returncode
        original=module.exclusive
        def write(file,value):
            if str(file).endswith('.stopped.json'):raise OSError('PUBLIC stop write failure')
            original(file,value)
        with patch.object(module,'exclusive',write),self.assertRaises(module.SupervisionFailure) as captured:self.launch()
        self.assertEqual(len(captured.exception.failures),2)
        self.assertIsInstance(captured.exception.failures[0],OSError)
        self.assertEqual(self.child.poll(),-9)
    @unittest.skipIf(os.name=='nt','POSIX signal lifecycle is checked on the target Mac')
    def test_real_inert_child_ignoring_both_normal_signals_is_reaped(self):
        ready=self.root/'PUBLIC-child-ready'
        child_source=self.root/'PUBLIC-inert-child.py'
        child_source.write_text('import signal,time\nfrom pathlib import Path\n'
            'signal.signal(signal.SIGINT,signal.SIG_IGN)\nsignal.signal(signal.SIGTERM,signal.SIG_IGN)\n'
            f'Path({str(ready)!r}).touch()\nwhile True: time.sleep(0.1)\n')
        real_popen=subprocess.Popen
        owned=[]
        def actual_child(_argv,**_kwargs):
            child=real_popen([sys.executable,str(child_source)],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            owned.append(child)
            deadline=real_monotonic()+5
            while not ready.exists() and real_monotonic()<deadline and child.poll() is None:real_sleep(0.01)
            if not ready.exists():raise RuntimeError('PUBLIC child did not become ready')
            return child
        self.popen=actual_child
        self.sleep=lambda _:setattr(self,'clock',self.clock+60.)
        try:
            with self.assertRaisesRegex(RuntimeError,'not a confirmed normal stop'):self.launch()
            self.assertEqual(len(owned),1)
            self.assertEqual(owned[0].poll(),-signal.SIGKILL)
            self.assertTrue(Path(str(self.root/('.anyvia-owner-window-'+self.raw['windowId']))+'.stopped.json').is_file())
        finally:
            for child in owned:
                if child.poll() is None:child.kill();child.wait(timeout=5)


if __name__=='__main__':unittest.main()

import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,realpathSync,readdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {createServer,type AddressInfo} from 'node:net';
import {afterEach,expect,test,vi} from 'vitest';
import {MacControlledProcess} from '../apps/gateway/src/adapters/macos-controlled-process.js';
import {OwnedAcpConnections} from '../apps/gateway/src/gateway/personal-acp-runtime.js';

afterEach(()=>vi.restoreAllMocks());
async function fixture(sidecar?:boolean){
 const base=realpathSync(mkdtempSync(join(tmpdir(),'anyvia-acp-diagnostic-'))),root=join(base,'private');mkdirSync(root,{mode:0o700});
 const canary=join(base,'outside-canary'),binary=join(base,'peer');writeFileSync(canary,'PUBLIC-ROOT-OUTSIDE-CANARY',{mode:0o600});
 execFileSync('/usr/bin/clang',['-O2',resolve('tests/fixtures/acp-native-boundary.c'),'-o',binary],{timeout:10000});
 let connections=0;const server=createServer(s=>{connections++;s.end();});await new Promise<void>((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
 const args=[canary,String((server.address() as AddressInfo).port)],files=[{path:binary,sha256:createHash('sha256').update(readFileSync(binary)).digest('hex')}];
 if(sidecar!==undefined){const asset=join(base,'public-asset');writeFileSync(asset,'PUBLIC-PINNED-SIDECAR',{mode:0o600});args.push(asset);if(sidecar)files.push({path:asset,sha256:createHash('sha256').update(readFileSync(asset)).digest('hex')});}
 const runtime=new OwnedAcpConnections([{id:'public-acp',provider:'generic-acp',hostId:'public-host',root,executable:binary,args,version:'public-canary',files,maxRuntimes:1}]);
 const connection={id:randomUUID(),instanceId:randomUUID(),profileId:'public-acp',hostId:'public-host',connectionEpoch:1};
 return {runtime,connection,root,connections:()=>connections,async close(){await runtime.dispose();await new Promise<void>(r=>server.close(()=>r()));rmSync(base,{recursive:true});}};
}
test.runIf(process.platform==='darwin')('ACP diagnostics/authentication deny root-outside file and unrelated loopback with a real native peer',async()=>{
 const f=await fixture();try{
  const result=await f.runtime.diagnose(f.connection,new AbortController().signal);
  expect(result.authentication.methods).toMatchObject([{id:'fixture',name:'read=0;network=0;home=1'}]);expect(f.connections()).toBe(0);
  const authenticated=await f.runtime.authenticate(f.connection,'fixture',new AbortController().signal);expect(authenticated.authentication.lastResult).toBe('protocol_completed');expect(f.connections()).toBe(0);
  expect(readdirSync(f.root)).toEqual([]);
 }finally{await f.close();}
});

test.runIf(process.platform==='darwin')('ACP allocation is exclusive and abort closes the real child before freeing its scope',async()=>{
 const f=await fixture(),controller=new AbortController();
 try{
  const spawn=MacControlledProcess.prototype.spawn;let pid:number|undefined;
  vi.spyOn(MacControlledProcess.prototype,'spawn').mockImplementation(function(this:MacControlledProcess,args,env){const child=spawn.call(this,args,env);pid=child.pid;setImmediate(()=>controller.abort());return child;});
  const first=f.runtime.diagnose(f.connection,controller.signal),failed=expect(first).rejects.toThrow();
  await expect(f.runtime.diagnose(f.connection,new AbortController().signal)).rejects.toThrow('already active');await failed;
  expect(pid).toBeDefined();expect(()=>process.kill(pid!,0)).toThrow();expect(f.connections()).toBe(0);expect(readdirSync(f.root)).toEqual([]);
 }finally{await f.close();}
});
test.runIf(process.platform==='darwin')('ACP stop fences an in-flight allocation and unsupported platforms reject before allocation',async()=>{
 const f=await fixture();try{
  const first=f.runtime.diagnose(f.connection,new AbortController().signal),failed=expect(first).rejects.toThrow();await f.runtime.stop(f.connection.id,f.connection.instanceId);await failed;expect(readdirSync(f.root)).toEqual([]);
  const descriptor=Object.getOwnPropertyDescriptor(process,'platform')!;
  try{Object.defineProperty(process,'platform',{value:'linux'});await expect(f.runtime.diagnose(f.connection,new AbortController().signal)).rejects.toThrow('verified OS isolation boundary');}finally{Object.defineProperty(process,'platform',descriptor);}
  expect(readdirSync(f.root)).toEqual([]);expect(f.connections()).toBe(0);
 }finally{await f.close();}
});

test.runIf(process.platform==='darwin').each([true,false])('ACP copies only exact pinned sidecars into the readable closure (%s)',async pin=>{
 const f=await fixture(pin);try{const result=await f.runtime.diagnose(f.connection,new AbortController().signal);expect(result.authentication.methods).toMatchObject([{name:`read=0;network=0;home=1;asset=${pin?1:0}`}]);expect(f.connections()).toBe(0);expect(readdirSync(f.root)).toEqual([]);}finally{await f.close();}
});

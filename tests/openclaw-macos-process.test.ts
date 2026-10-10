import {test,expect} from 'vitest';
import {mkdtempSync,realpathSync,rmSync,writeFileSync,readFileSync,mkdirSync,readdirSync,existsSync,renameSync,copyFileSync,lstatSync,chmodSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createServer,type AddressInfo} from 'node:net';
import {tmpdir} from 'node:os';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {MacOpenClawProcess} from '../apps/gateway/src/adapters/openclaw-macos-process.js';
// Software package fixture tests real OS process lifetime only; official OpenClaw is tested separately.
test.skipIf(process.platform!=='darwin'||process.arch!=='arm64')('UPGRADE.T11.998 real Mac scoped detached same-executable child is found beyond original process group and reaped before private snapshot deletion',async()=>{
 const root=realpathSync(mkdtempSync(join(tmpdir(),'anyvia-openclaw-process-'))),closureRoot=join(root,'closure');mkdirSync(join(closureRoot,'node_modules/openclaw'),{recursive:true,mode:0o700});
 const childCode="process.on('SIGTERM',()=>{});require('node:fs').writeFileSync(process.env.HOME+'/detached-ready',String(process.pid));setInterval(()=>{},1000);";
 const code=`import {spawn} from 'node:child_process';import {createServer} from 'node:http';import {writeFileSync,existsSync} from 'node:fs';spawn(process.execPath,['-e',${JSON.stringify(childCode)}],{detached:true,stdio:'ignore'}).unref();writeFileSync(process.env.HOME+'/parent-pid',String(process.pid));const port=Number(process.argv[process.argv.indexOf('--port')+1]);createServer((req,res)=>{res.statusCode=existsSync(process.env.HOME+'/detached-ready')?200:503;res.end();}).listen(port,'127.0.0.1');`;
 const files:{[key:string]:string}={'node_modules/openclaw/openclaw.mjs':code,'node_modules/openclaw/package.json':JSON.stringify({name:'openclaw',version:'2026.9.9'})};for(const [path,raw]of Object.entries(files))writeFileSync(join(closureRoot,path),raw,{mode:0o600});const manifest=JSON.stringify(Object.entries(files).map(([path,raw])=>({path,bytes:Buffer.byteLength(raw),sha256:createHash('sha256').update(raw).digest('hex')}))),closureManifest=join(root,'manifest');writeFileSync(closureManifest,manifest,{mode:0o600});
 const relay=createServer(s=>s.end());await new Promise<void>(done=>relay.listen(0,'127.0.0.1',done));let host:MacOpenClawProcess|undefined,child=0;const deployment={root,node:realpathSync(resolve('artifacts/node-runtime-cache/node-v26.8.2-darwin-arm64/bin/node')),closureRoot,closureManifest,closureDigest:createHash('sha256').update(manifest).digest('hex')};
 try{host=await MacOpenClawProcess.acquire(deployment,(relay.address() as AddressInfo).port,()=>({}),new AbortController().signal,()=>{});
  const scopeRoot=dirname(host.snapshot);child=Number(readFileSync(join(scopeRoot,'home/detached-ready'),'utf8'));const parent=Number(readFileSync(join(scopeRoot,'home/parent-pid'),'utf8'));
  const group=(pid:number)=>execFileSync('/bin/ps',['-o','pgid=','-p',String(pid)],{encoding:'utf8'}).trim();expect(group(child)).not.toBe(group(parent));expect(execFileSync('/usr/sbin/lsof',['-nP','-a','-t','-d','txt','--',join(scopeRoot,'agent')],{encoding:'utf8'}).trim().split(/\s+/)).toContain(String(child));
  await host.close();expect(()=>process.kill(child,0)).toThrow();expect(existsSync(scopeRoot)).toBe(false);expect(readdirSync(root).filter(n=>n.startsWith('controlled-'))).toEqual([]);
  // A changed executable inode must never cause a false empty inventory or free capacity.
  host=await MacOpenClawProcess.acquire(deployment,(relay.address() as AddressInfo).port,()=>({}),new AbortController().signal,()=>{});const retained=dirname(host.snapshot),retainedChild=Number(readFileSync(join(retained,'home/detached-ready'),'utf8')),retainedParent=Number(readFileSync(join(retained,'home/parent-pid'),'utf8')),agent=join(retained,'agent');renameSync(agent,agent+'-original');copyFileSync(deployment.node,agent);
  await expect(host.close()).rejects.toThrow('executable identity changed');expect(existsSync(retained)).toBe(true);for(let i=0;i<7;i++)mkdirSync(join(root,'controlled-retained-'+i),{mode:0o700});await expect(MacOpenClawProcess.acquire(deployment,(relay.address() as AddressInfo).port,()=>({}),new AbortController().signal,()=>{})).rejects.toThrow('capacity');
  // Explicit test recovery owns both recorded PIDs; production retains the directory for recovery.
  process.kill(-retainedParent,'SIGKILL');process.kill(retainedChild,'SIGKILL');await expect.poll(()=>{try{process.kill(retainedParent,0);return false;}catch{return true;}},{timeout:5000}).toBe(true);await expect.poll(()=>{try{process.kill(retainedChild,0);return false;}catch{return true;}},{timeout:5000}).toBe(true);
  const thaw=(path:string)=>{const st=lstatSync(path);if(st.isDirectory()&&!st.isSymbolicLink()){chmodSync(path,0o700);for(const name of readdirSync(path))thaw(join(path,name));}};thaw(retained);rmSync(retained,{recursive:true});host=undefined;
 }finally{await host?.close();await new Promise<void>(done=>relay.close(()=>done()));rmSync(root,{recursive:true,force:true});}
},45000);

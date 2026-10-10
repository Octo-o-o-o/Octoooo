import {spawn,execFile,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {createServer,type AddressInfo} from 'node:net';
import {lstatSync,mkdirSync,writeFileSync,readFileSync,readdirSync,openSync,closeSync,fstatSync,fchmodSync,constants,existsSync} from 'node:fs';
import {createHash,randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {MacControlledProcess} from './macos-controlled-process.js';
import {verifyOpenClawClosure} from './openclaw-linux-closure.js';
export interface OpenClawMacDeployment {root:string;node:string;closureRoot:string;closureManifest:string;closureDigest:string}
export const openClawMacNodeSHA256='3fbe98203f8f4a86ce5b0b573a1a30aa4253064c4c2a0299c436d259b68e54b0';
async function reservePort(){const server=createServer();await new Promise<void>((done,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',done);});const port=(server.address() as AddressInfo).port;await new Promise<void>((done,reject)=>server.close(error=>error?reject(error):done()));return port;}
function thawSnapshot(root:string){if(!existsSync(root))return;const walk=(path:string)=>{const s=lstatSync(path);if(s.isSymbolicLink()||!s.isDirectory())return;const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW);try{const current=fstatSync(fd);if(!current.isDirectory()||current.dev!==s.dev||current.ino!==s.ino||current.uid!==process.getuid?.())throw Error('OpenClaw cleanup directory replaced; retained');fchmodSync(fd,0o700);for(const name of readdirSync(path))walk(join(path,name));}finally{closeSync(fd);}};walk(root);}
function executableUsers(path:string):Promise<number[]>{return new Promise((done,reject)=>execFile('/usr/sbin/lsof',['-nP','-a','-t','-d','txt','--',path],{env:{PATH:'/usr/bin:/bin'},timeout:5000,maxBuffer:32768},(error,stdout,stderr)=>{if(stderr.trim()||error&&error.code!==1){reject(Error('OpenClaw native process inventory unavailable; retained',{cause:error}));return;}const rows=stdout.trim()?stdout.trim().split(/\s+/):[];if(rows.some(v=>!/^\d+$/.test(v)||Number(v)<=1)){reject(Error('OpenClaw native process inventory invalid; retained'));return;}done([...new Set(rows.map(Number))]);}));}
/** One pinned Node runtime, a verified independent package snapshot, one loopback
 * listener and one authenticated model relay. Native execution remains OS scoped. */
export class MacOpenClawProcess {
 readonly token=randomBytes(32).toString('hex');readonly port:number;readonly snapshot:string;
 private readonly snapshotIdentity:{dev:number;ino:number};private readonly agentIdentity:{dev:number;ino:number};private child:ChildProcessWithoutNullStreams|undefined;private exited:Promise<void>|undefined;
 private stopped=false;private closing:Promise<void>|undefined;private callbackFailure:unknown;private readonly abort=()=>{void this.close().catch(()=>{});};
 private constructor(private controlled:MacControlledProcess,port:number,private signal:AbortSignal){this.port=port;this.snapshot=join(controlled.root,'snapshot');const st=lstatSync(this.snapshot);this.snapshotIdentity={dev:st.dev,ino:st.ino};const agent=lstatSync(join(controlled.root,'agent'));this.agentIdentity={dev:agent.dev,ino:agent.ino};signal.addEventListener('abort',this.abort,{once:true});}
 static async acquire(deployment:OpenClawMacDeployment,relayPort:number,nativeConfiguration:(port:number,workspace:string)=>object,signal:AbortSignal,onClosed:()=>void){
  if(process.platform!=='darwin'||process.arch!=='arm64'||signal.aborted)throw Error('OpenClaw Mac deployment unsupported');
  const port=await reservePort();let controlled:MacControlledProcess|undefined,host:MacOpenClawProcess|undefined;
  try{controlled=await MacControlledProcess.acquire({root:deployment.root,executable:deployment.node,sha256:openClawMacNodeSHA256,relayPort,listenPort:port,allowFork:true},signal);
   const snapshot=join(controlled.root,'snapshot');mkdirSync(snapshot,{mode:0o700});await verifyOpenClawClosure(deployment.closureRoot,deployment.closureManifest,deployment.closureDigest,signal,snapshot);
   const metadata=JSON.parse(readFileSync(join(snapshot,'node_modules/openclaw/package.json'),'utf8')) as {name?:string;version?:string};if(metadata.name!=='openclaw'||metadata.version!=='2026.9.9')throw Error('OpenClaw native version pin changed');
   host=new MacOpenClawProcess(controlled,port,signal);const configuration=nativeConfiguration(port,controlled.workspace),raw=JSON.stringify(configuration);if(Buffer.byteLength(raw)>32768)throw Error('OpenClaw native configuration too large');const path=join(controlled.root,'openclaw.json');writeFileSync(path,raw,{flag:'wx',mode:0o400});
   host.assertCurrent();const input=controlled.command([join(snapshot,'node_modules/openclaw/openclaw.mjs'),'gateway','run','--bind','loopback','--port',String(port),'--auth','token','--tailscale','off'],{OPENCLAW_HOME:controlled.home,OPENCLAW_STATE_DIR:join(controlled.home,'state'),OPENCLAW_CONFIG_PATH:path,OPENCLAW_GATEWAY_TOKEN:host.token,OPENCLAW_NO_RESPAWN:'1',NODE_DISABLE_COMPILE_CACHE:'1',FS_SAFE_NATIVE_MODE:'require',NO_COLOR:'1'});
   const child=spawn(input.executable,input.args,{cwd:input.cwd,env:input.env,stdio:'pipe',detached:true,shell:false});host.child=child;
   host.exited=new Promise<void>(done=>child.once('close',()=>{host!.stopped=true;try{onClosed();}catch(error){host!.callbackFailure=error;}finally{done();}}));child.stdout.resume();child.stderr.resume();
   await new Promise<void>((done,reject)=>{child.once('spawn',done);child.once('error',reject);});
   const deadline=Date.now()+60000;let last:unknown;
   while(Date.now()<deadline){host.assertCurrent();try{const response=await fetch(`http://127.0.0.1:${port}/readyz`,{signal:AbortSignal.any([signal,AbortSignal.timeout(1000)]),redirect:'error'});await response.body?.cancel();if(response.status===200){host.assertCurrent();return host;}}catch(error){last=error;}await new Promise(done=>setTimeout(done,200));}
   throw new Error('OpenClaw Mac owned listener unavailable',{cause:last});
  }catch(error){if(host)await host.close();else if(controlled){thawSnapshot(join(controlled.root,'snapshot'));await controlled.close();}throw error;}
 }
 get profileDigest(){return createHash('sha256').update(this.controlled.profileDigest).update(this.snapshot).digest('hex');}
 get evidenceId(){return this.controlled.evidenceId;}
 assertCurrent(){this.controlled.assertCurrent();if(this.stopped||this.signal.aborted||this.child&&(this.child.exitCode!==null||this.child.signalCode!==null))throw Error('OpenClaw Mac host stopped');const st=lstatSync(this.snapshot);if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid?.()||(st.mode&0o777)!==0o500||st.dev!==this.snapshotIdentity.dev||st.ino!==this.snapshotIdentity.ino)throw Error('OpenClaw Mac snapshot replaced');}
 close():Promise<void>{if(this.closing)return this.closing;this.stopped=true;this.signal.removeEventListener('abort',this.abort);return this.closing=Promise.resolve().then(async()=>{
  const pid=this.child?.pid,agent=join(this.controlled.root,'agent');const alive=()=>{if(!pid)return false;try{process.kill(-pid,0);return true;}catch(error){if((error as NodeJS.ErrnoException).code==='ESRCH')return false;throw error;}};
  const users=async()=>{const before=lstatSync(agent);if(before.isSymbolicLink()||before.dev!==this.agentIdentity.dev||before.ino!==this.agentIdentity.ino)throw Error('OpenClaw executable identity changed; retained');const list=await executableUsers(agent);const after=lstatSync(agent);if(after.dev!==before.dev||after.ino!==before.ino)throw Error('OpenClaw executable changed during inventory; retained');return list;};
  const terminate=(id:number,signal:NodeJS.Signals)=>{try{process.kill(id,signal);}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw error;}};
  const deadline=Date.now()+10000;let empty=0;
  while(Date.now()<deadline){const targets=await users();if(!targets.length&&!alive()){if(++empty===2)break;}else{empty=0;const signal=Date.now()>=deadline-5000?'SIGKILL':'SIGTERM';if(alive())terminate(-pid!,signal);for(const child of targets){if(child===process.pid)throw Error('OpenClaw inventory includes owner process; retained');if((await users()).includes(child))terminate(child,signal);}}await new Promise(done=>setTimeout(done,100));}
  if(empty<2||alive()||(await users()).length)throw Error('OpenClaw Mac executable descendants exit unconfirmed; retained');await this.exited;const snapshot=lstatSync(this.snapshot);if(snapshot.dev!==this.snapshotIdentity.dev||snapshot.ino!==this.snapshotIdentity.ino||snapshot.isSymbolicLink())throw Error("OpenClaw snapshot cleanup identity changed; retained");thawSnapshot(this.snapshot);await this.controlled.close();if(this.callbackFailure!==undefined)throw Error('OpenClaw Mac close notification failed after cleanup',{cause:this.callbackFailure});
 });}
}

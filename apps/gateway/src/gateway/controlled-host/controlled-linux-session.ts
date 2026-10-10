import {constants,createReadStream,createWriteStream} from 'node:fs';
import {open,lstat,mkdir,mkdtemp,chmod,writeFile,realpath,readdir,unlink,rmdir} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {spawn,execFile,type ChildProcessWithoutNullStreams} from 'node:child_process';
import {ControlledPairingTunnel} from './controlled-pairing-tunnel.js';
import {ControlledCodexRelay} from './controlled-codex-relay.js';
import type {ControlledDispatchDelivery,ControlledDeliveryTicket,ControlledHostScope} from './controlled-dispatch-delivery.js';
import {publishControlledSession} from '../../adapters/controlled-session-registry.js';
import {ControlledTrialCommandGate} from './controlled-trial-command-gate.js';

const codexHash='628e35487d888a28f0427fc37501da529dd3d81fcbad7a2c3421c1e8670d92e1';
const bridgeHash='0784f8fc361bcb127b16033b4f68ce44e2a4ff790bb568da424dda42e16aaac3';
const bwrapHash='523da3e7399044be5163aee6f57a77a6bef7454376e28f0a0627920bae1b76b6';
async function copyVerified(source:string,target:string,expected:string){
 const fd=await open(source,constants.O_RDONLY|constants.O_NOFOLLOW);
 try{
  const before=await fd.stat();if(!before.isFile()||before.size>512*1024*1024||(before.mode&0o022))throw Error('Unsafe executable source');
  const hash=createHash('sha256');
  await pipeline(createReadStream(source,{fd:fd.fd,autoClose:false}),new Transform({transform(chunk,_encoding,done){hash.update(chunk);done(null,chunk);}}),createWriteStream(target,{flags:'wx',mode:0o500}));
  const after=await fd.stat();if(before.dev!==after.dev||before.ino!==after.ino||before.size!==after.size||before.mtimeMs!==after.mtimeMs||hash.digest('hex')!==expected)throw Error('Executable identity changed');
 }finally{await fd.close();}
}
async function assertPrivate(path:string){const st=await lstat(path);if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)||st.uid!==process.getuid?.()||await realpath(path)!==path)throw Error('Host root must be private and canonical');}

type DirectoryIdentity={dev:number;ino:number};
const allocating=new Map<string,Promise<void>>();
async function allocate(root:string){
 const previous=allocating.get(root)??Promise.resolve();let release!:()=>void;
 const barrier=new Promise<void>(resolve=>{release=resolve;});const pending=previous.then(()=>barrier);allocating.set(root,pending);await previous;
 let lock:Awaited<ReturnType<typeof open>>|undefined;
 try{await assertPrivate(root);lock=await open(join(root,'.allocation-lock'),'wx',0o600);const entries=await readdir(root);if(entries.filter(x=>x.startsWith('session-')).length>=8)throw Error('Controlled host retained-session capacity reached; inspect retained evidence before retry');
  const path=await mkdtemp(join(root,'session-'));await chmod(path,0o700);const st=await lstat(path);return {path,identity:{dev:st.dev,ino:st.ino}};
 }finally{try{if(lock){await lock.close();await unlink(join(root,'.allocation-lock'));}}finally{release();if(allocating.get(root)===pending)allocating.delete(root);}}
}
async function cleanOwned(root:string,identity:DirectoryIdentity,verifiedBridge:boolean){
 const st=await lstat(root);if(st.isSymbolicLink()||!st.isDirectory()||st.dev!==identity.dev||st.ino!==identity.ino||await realpath(root)!==root)throw Error('Controlled cleanup identity changed; retained');
 if(verifiedBridge){await new Promise<void>((resolve,reject)=>execFile(join(root,'bridge'),['--cleanup',root,String(identity.dev),String(identity.ino)],{timeout:15000,maxBuffer:8192,env:{}},error=>error?reject(Error('Controlled cleanup failed; retained')):resolve()));}
 else{const entries=await readdir(root);if(entries.some(name=>name!=='bridge'))throw Error('Unverified startup cleanup retained');if(entries.length)await unlink(join(root,'bridge'));}
 const after=await lstat(root);if(after.dev!==identity.dev||after.ino!==identity.ino||after.isSymbolicLink())throw Error('Controlled cleanup root changed; retained');await rmdir(root);
}

/** Standalone Linux launcher; only fixed pinned binaries and public empty
 * workspace. An owned stdio adapter may adopt child, never an arbitrary PID.
 * No user-selected command, ambient environment, credentials, or broad mounts.
 */
export class ControlledLinuxSession {
 private pairing:ControlledPairingTunnel|undefined;
 private inference:ControlledCodexRelay|undefined;
 private phase:'offline'|'pairing'|'ready'|'inference'|'closed'='offline';
 private closed=false;
 private closing:Promise<void>|undefined;
 private readonly exited:Promise<void>;
 private registration:{endpoint:string;close:()=>void}|undefined;
 private trialGate:ControlledTrialCommandGate|undefined;
 /** Conservative presentation bound; actual termination uses the bridge's
  * CLOCK_MONOTONIC deadline, never this wall-clock value as authority. */
 readonly expiresAt=Date.now()+119000;
 private constructor(readonly child:ChildProcessWithoutNullStreams,readonly root:string,readonly scope:Readonly<ControlledHostScope>,private readonly identity:DirectoryIdentity){this.exited=new Promise(resolve=>child.once('close',()=>resolve()));child.once('exit',()=>{void this.close().catch(()=>{});});}
 static async start(input:{root:string;codex:string;bridge:string;scope:ControlledHostScope}):Promise<ControlledLinuxSession>{
  if(process.platform!=='linux'||process.arch!=='x64'||input.scope.binarySHA256!==codexHash||input.scope.schemaDigest!=='c258e7b56ef3880951a7fd8acf178d05774a34d0c79807d4aabea0d7bafc50fe'||input.scope.workspace!=='public_empty_read_only'||input.scope.network!=='codex_https_scoped')throw Error('Unsupported controlled host profile');
  await assertPrivate(input.root);
  const allocated=await allocate(input.root),root=allocated.path;let verifiedBridge=false;let session:ControlledLinuxSession|undefined;
  try{
  await copyVerified(input.bridge,join(root,'bridge'),bridgeHash);verifiedBridge=true;
  await copyVerified(input.codex,join(root,'codex'),codexHash);
  // Pin the actual launched supervisor too, rather than hash then reopening it.
  await copyVerified('/usr/bin/bwrap',join(root,'bwrap'),bwrapHash);
  for(const name of ['home','workspace','relay'])await mkdir(join(root,name),{mode:0o700});
  await chmod(join(root,'workspace'),0o500);
  await writeFile(join(root,'home/config.toml'),'cli_auth_credentials_store = "ephemeral"\n[analytics]\nenabled = false\n',{flag:'wx',mode:0o600});
  const ca='/etc/ssl/certs/ca-certificates.crt';const caStat=await lstat(ca);if(!caStat.isFile()||caStat.isSymbolicLink()||(caStat.mode&0o022))throw Error('Public TLS roots unavailable');
  const argv=['--unshare-all','--unshare-user','--disable-userns','--assert-userns-disabled','--new-session','--die-with-parent','--cap-drop','ALL','--clearenv',
   '--dir','/agent','--ro-bind',join(root,'codex'),'/agent/codex','--ro-bind',join(root,'bridge'),'/agent/bridge','--size','67108864','--tmpfs','/home/agent','--ro-bind',join(root,'home/config.toml'),'/home/agent/config.toml','--ro-bind',join(root,'workspace'),'/workspace','--ro-bind',join(root,'relay'),'/relay',
   '--ro-bind',ca,'/etc/ssl/certs/ca-certificates.crt','--size','67108864','--tmpfs','/tmp','--proc','/proc','--dev','/dev','--chdir','/workspace',
   '--setenv','HOME','/home/agent','--setenv','CODEX_HOME','/home/agent','--setenv','PATH','/agent','--setenv','SSL_CERT_FILE','/etc/ssl/certs/ca-certificates.crt',
   '--setenv','HTTPS_PROXY','http://127.0.0.1:46123','--setenv','HTTP_PROXY','http://127.0.0.1:46123','--setenv','NO_PROXY','127.0.0.1,localhost',
   '--','/agent/bridge','/agent/codex','app-server','--strict-config','--listen','stdio://'];
  const values=['approval_policy="never"','sandbox_mode="read-only"','web_search="disabled"','features.respect_system_proxy=true',
   'model_provider="anyvia_scoped_codex"','model_providers.anyvia_scoped_codex.name="Codex controlled HTTPS"','model_providers.anyvia_scoped_codex.base_url="http://127.0.0.1:46123"','model_providers.anyvia_scoped_codex.wire_api="responses"','model_providers.anyvia_scoped_codex.requires_openai_auth=true','model_providers.anyvia_scoped_codex.supports_websockets=false','model_providers.anyvia_scoped_codex.request_max_retries=0','model_providers.anyvia_scoped_codex.stream_max_retries=0',
   ...['apps','plugins','remote_plugin','shell_tool','unified_exec','hooks','multi_agent','multi_agent_v2','goals','memories','tool_suggest','code_mode','code_mode_host','image_generation','view_image','skill_search','skill_mcp_dependency_install'].map(k=>'features.'+k+'=false')];
  argv.push(...values.flatMap(v=>['-c',v]));
  const child=spawn(join(root,'bwrap'),argv,{cwd:root,env:{},stdio:['pipe','pipe','pipe'],detached:true});
  session=new ControlledLinuxSession(child,root,Object.freeze(structuredClone(input.scope)),allocated.identity);
  await new Promise<void>((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});return session;
  }catch(error){if(session)await session.close();else await cleanOwned(root,allocated.identity,verifiedBridge);throw error;}
 }
 private current(){if(this.closed||this.child.exitCode!==null||this.child.signalCode!==null)throw Error('Controlled host exited');}
 /** Internal caller receives only an opaque endpoint, not a configurable
  * isolation claim. The existing CodexStdio takes the only writer claim. */
 registerStdio(){
  this.current();if(this.registration)throw Error('Session already registered');
  const endpoint='stdio:/__anyvia_owned_session__/'+randomUUID();
  const lease=publishControlledSession({endpoint,profile:{executable:join(this.root,'codex'),home:join(this.root,'home'),cwd:join(this.root,'workspace'),nativeHumanRequests:false,nativeLocalTools:false},child:this.child,instanceEpoch:this.scope.instanceEpoch,hostId:this.scope.hostId,assertCurrent:()=>this.current(),assertOperation:frame=>this.operation(frame),stop:()=>{void this.close().catch(()=>{/* The original shared closing promise remains rejected for awaited stop/dispose. */});}});
  this.registration={endpoint,close:lease.close};return endpoint;
 }
 private operation(frame:Record<string,unknown>){
  this.current();const method=frame.method,params=frame.params as Record<string,unknown>|undefined;
  if(['initialize','initialized','config/read','mcpServerStatus/list','account/read','model/list','thread/read','thread/turns/list'].includes(String(method)))return;
  if(method==='account/login/start'&&this.phase==='pairing'&&params?.type==='chatgptDeviceCode'&&Object.keys(params).length===1)return;
  if(method==='account/login/cancel'&&this.phase==='pairing')return;
  if(this.phase==='inference'&&this.trialGate&&['thread/start','turn/start'].includes(String(method))){this.trialGate.check(frame);return;}
  // An unsupported native request may receive only the existing fixed refusal.
  const error=frame.error as Record<string,unknown>|undefined;if(method===undefined&&error?.code===-32601&&Object.keys(frame).sort().join(',')==='error,id')return;
  throw Error('RPC not authorized in current controlled session phase');
 }
 bindTrialThread(id:string){this.current();if(this.phase!=='inference'||!this.trialGate)throw Error('Trial not armed');this.trialGate.bindThread(id);}
 async beginPair(withCurrent:(write:()=>void)=>void,signal:AbortSignal){
  this.current();if(this.phase!=='offline')throw Error('Pairing phase cannot be replayed');this.phase='pairing';
  const tunnel=new ControlledPairingTunnel(write=>{this.current();if(this.phase!=='pairing')throw Error('Pairing ended');withCurrent(write);},signal);this.pairing=tunnel;
  await tunnel.listen(join(this.root,'relay/socket'));
 }
 async finishPair(){this.current();if(this.phase!=='pairing')throw Error('Not pairing');this.phase='ready';await this.pairing!.closeAndWait();this.pairing=undefined;}
 async beginInference(delivery:ControlledDispatchDelivery,ticket:ControlledDeliveryTicket,signal:AbortSignal){
  this.current();if(this.phase!=='ready')throw Error('Inference requires completed native pairing');this.phase='inference';
  const effect=delivery.trialEffect(ticket,this.scope);this.trialGate=new ControlledTrialCommandGate(effect,()=>{this.current();delivery.trialEffect(ticket,this.scope);});
  const relay=new ControlledCodexRelay(delivery,ticket,this.scope,signal);this.inference=relay;await relay.listen(join(this.root,'relay/socket'));
 }
 close():Promise<void>{
  if(this.closing)return this.closing;
  this.closed=true;this.phase='closed';
  // Assign the shared promise before registry.close calls back into this method.
  this.closing=Promise.resolve().then(async()=>{
   this.registration?.close();this.pairing?.close();this.inference?.close();
   let escalation:ReturnType<typeof setTimeout>|undefined,deadline:ReturnType<typeof setTimeout>|undefined;
   try{
    if(this.child.pid&&this.child.exitCode===null&&this.child.signalCode===null){
     try{process.kill(-this.child.pid,'SIGTERM');}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw error;}
     escalation=setTimeout(()=>{try{if(this.child.exitCode===null&&this.child.signalCode===null)process.kill(-this.child.pid!,'SIGKILL');}catch{/* Final timeout reports unconfirmed exit. */}},3000);
    }
    await Promise.race([this.exited,new Promise<never>((_,reject)=>{deadline=setTimeout(()=>reject(Error('Controlled child exit unconfirmed; retained')),7000);})]);
   }finally{clearTimeout(escalation);clearTimeout(deadline);}
   await cleanOwned(this.root,this.identity,true);
  });return this.closing;
 }
}

import type {ProviderMediaWriter} from '../modules/shared/provider-media-encoding.js';
import {publishOwnedProviderMedia} from '../modules/shared/owned-provider-media.js';
import {readPrivateFileSync} from '../private-fs.js';
import {compileOpenCodeModelTarget,openCodeTargetDigest} from '../modules/shared/opencode-model-target.js';
import {OpenCodeModelRelay} from './opencode-model-relay.js';
import {constants,createReadStream,createWriteStream,lstatSync} from 'node:fs';
import {open,lstat,mkdtemp,mkdir,chmod,realpath,readdir,writeFile,rmdir,unlink} from 'node:fs/promises';
import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {join,isAbsolute} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {Transform} from 'node:stream';
import {spawn,execFile,type ChildProcessWithoutNullStreams} from 'node:child_process';
import type {PersonalConnection} from '@anyvia/contracts/types';
import type {OpenCodeExecutionBinding} from '../modules/shared/opencode-invocation-types.js';
import {OpenCodeOwnedHttp} from './opencode-owned-http.js';
const binaryHash='77b2cfe4b97df6f15c3673b22100b9f79c711f25ecb9bf513bb82526b15d24fa';
const ingressHash='5bbabcc9b05652dff7c0e833ad3254fd874c9e4a2b241d889c02fd7bdb89eee2';
const cleanupHash='d235fcaac4268ceaf8bbc5a0e878942ef4c0d0838c953a6c856aa19d0ee34d7a';
const bwrapHash='523da3e7399044be5163aee6f57a77a6bef7454376e28f0a0627920bae1b76b6';
const libraries:Record<string,string>={'libc.so.6':'85e64f97e348786a8fb4d9f3d52fec289e2fb86bba20f0731dfe61990525e0f7','libpthread.so.0':'1327fc40710691dbd94e88b6cf4efce27fefe8fbb93f7d1164a75b4dccaea696','libdl.so.2':'59d725ca30596a9863f4fa2552a7125f834842abc86b40890231c129358965d2','libm.so.6':'1c488db6f4fe8cecb72456bc018de000b7a9b539c2994864b0416b5e8371b3d8','ld-linux-x86-64.so.2':'bda779ea9e9ad234f60315477d7cfd0bdde861cd8ddd9df8cdaf62f18c4cec14'};
/** Deployment-controlled paths, never supplied by HTTP/Owner JSON. Exact runtime profile, not arbitrary execution. */
export interface LinuxOpenCodeConfiguration {root:string;binary:string;ingress:string;cleanup:string;hostId:string;model?:{credentialFile:string;recipientId:string;maxOutputTokens:number;maxCostMicros:number}}
type Identity={dev:number;ino:number};
async function copyVerified(source:string,target:string,hash:string){const fd=await open(source,constants.O_RDONLY|constants.O_NOFOLLOW);try{const before=await fd.stat();if(!before.isFile()||(before.mode&0o022)||before.size>256*1024*1024)throw Error('Unsafe runtime source');const digest=createHash('sha256');await pipeline(createReadStream(source,{fd:fd.fd,autoClose:false}),new Transform({transform(chunk,_encoding,done){digest.update(chunk);done(null,chunk);}}),createWriteStream(target,{flags:'wx',mode:0o500}));const after=await fd.stat();if(before.dev!==after.dev||before.ino!==after.ino||before.size!==after.size||before.mtimeMs!==after.mtimeMs||digest.digest('hex')!==hash)throw Error('Runtime hash or identity mismatch');}finally{await fd.close();}}
async function privateRoot(root:string){const st=await lstat(root);if(!st.isDirectory()||st.isSymbolicLink()||st.uid!==process.getuid?.()||(st.mode&0o077)||await realpath(root)!==root)throw Error('OpenCode root must be private and canonical');}
async function cleanup(root:string,identity:Identity){const before=await lstat(root);if(before.dev!==identity.dev||before.ino!==identity.ino||before.isSymbolicLink()||await realpath(root)!==root)throw Error('OpenCode cleanup identity changed; retained');await new Promise<void>((resolve,reject)=>execFile(join(root,'cleanup'),[root,String(identity.dev),String(identity.ino)],{env:{},timeout:15000,maxBuffer:8192},error=>error?reject(Error('OpenCode cleanup failed; retained')):resolve()));const after=await lstat(root);if(after.dev!==identity.dev||after.ino!==identity.ino||after.isSymbolicLink())throw Error('OpenCode root replaced; retained');await rmdir(root);}
export class LinuxOpenCodeScope {
 readonly workspace='/workspace';readonly http:OpenCodeOwnedHttp;readonly binding:OpenCodeExecutionBinding;
 private removeMediaRecipient:(()=>void)|undefined;
 private relay:OpenCodeModelRelay|undefined;private modelWrite:((write:()=>void)=>void)|undefined;
 private closed=false;private closing:Promise<void>|undefined;private socketIdentity:Identity|undefined;private exited:Promise<void>;private readonly abort:()=>void;
 private constructor(private child:ChildProcessWithoutNullStreams,private root:string,private identity:Identity,connection:Readonly<PersonalConnection>,secret:string,private signal:AbortSignal,modelTarget:OpenCodeExecutionBinding["modelTarget"]){
  const now=Date.now();this.binding={protocol:'opencode-server',modelTarget:modelTarget??null,connectionId:connection.id,connectionRevision:connection.revision,connectionEpoch:connection.connectionEpoch,hostId:connection.hostId!,instanceEpoch:randomUUID(),profileDigest:createHash('sha256').update(JSON.stringify([binaryHash,ingressHash,bwrapHash,libraries,modelTarget??'network_none','public_empty_read_only'])).digest('hex'),policy:{evidenceId:randomUUID(),expiresAt:now+110000,readOnly:true,networkDisabled:!modelTarget,builtInToolsDisabled:true,...(modelTarget?{networkRecipientDigest:openCodeTargetDigest(modelTarget)}:{})}};
  this.exited=new Promise<void>(resolve=>child.once('close',resolve));this.abort=()=>this.stop();signal.addEventListener('abort',this.abort,{once:true});
  this.http=new OpenCodeOwnedHttp({socketPath:join(root,'control/socket'),authorization:()=> 'Basic '+Buffer.from('opencode:'+secret).toString('base64'),assertCurrent:()=>this.assertCurrent()});
  child.stdout.resume();child.stderr.resume();child.once('exit',()=>this.stop());
 }
 static async acquire(config:LinuxOpenCodeConfiguration,connection:Readonly<PersonalConnection>,signal:AbortSignal){
  if(signal.aborted)throw new DOMException('OpenCode preparation cancelled before allocation','AbortError');if(process.platform!=='linux'||process.arch!=='x64'||connection.provider!=='opencode-server'||!connection.hostId||connection.hostId!==config.hostId||connection.profileId!==(config.model?'opencode-owned-linux-anthropic':'opencode-owned-linux-offline')||[config.root,config.binary,config.ingress,config.cleanup].some(v=>typeof v!=='string'||!isAbsolute(v)))throw Error('Unsupported Linux OpenCode scope');await privateRoot(config.root);
  const lock=await open(join(config.root,'.allocation-lock'),'wx',0o600);let root:string;try{if((await readdir(config.root)).filter(n=>n.startsWith('session-')).length>=8)throw Error('OpenCode retained runtime capacity reached');root=await mkdtemp(join(config.root,'session-'));await chmod(root,0o700);}finally{await lock.close();await unlink(join(config.root,'.allocation-lock'));}
  const stat=await lstat(root),identity={dev:stat.dev,ino:stat.ino};let verifiedCleanup=false,session:LinuxOpenCodeScope|undefined;let relay:OpenCodeModelRelay|undefined;
  try{
   await copyVerified(config.cleanup,join(root,'cleanup'),cleanupHash);verifiedCleanup=true;await copyVerified(config.binary,join(root,'opencode'),binaryHash);await copyVerified(config.ingress,join(root,'ingress'),ingressHash);await copyVerified('/usr/bin/bwrap',join(root,'bwrap'),bwrapHash);
   for(const [name,hash] of Object.entries(libraries))await copyVerified('/usr/lib/x86_64-linux-gnu/'+name,join(root,name),hash);
   await mkdir(join(root,'control'),{mode:0o700});await mkdir(join(root,'workspace'),{mode:0o500});const secret=randomBytes(32).toString('hex');await writeFile(join(root,'password'),secret,{flag:'wx',mode:0o400});const credential=config.model?readPrivateFileSync(config.model.credentialFile).trim():null;
   if(credential!==null&&(!credential||credential.length>4096||/[\r\n]/.test(credential)))throw Error('Configured OpenCode credential invalid');
   const target=config.model?compileOpenCodeModelTarget({recipientId:config.model.recipientId,credentialReferenceDigest:createHash('sha256').update(credential!).digest('hex'),maxOutputTokens:config.model.maxOutputTokens,maxCostMicros:config.model.maxCostMicros},Date.now()):null;
   const nativeConfig={
    permissions:[{action:'*',resource:'*',effect:'deny'}],share:'disabled',autoupdate:false,
    ...(target?{
     model:'anthropic/'+target.modelId,
     providers:{anthropic:{
      env:['ANTHROPIC_API_KEY'],api:{type:'aisdk',package:'@ai-sdk/anthropic',url:'http://127.0.0.1:46125/v1'},
      request:{body:{service_tier:'standard_only'}},
      models:{[target.modelId]:{limit:{context:200000,output:target.billing.maxOutputTokens}}}
     }}
    }:{})
   };
   await writeFile(join(root,'opencode.json'),JSON.stringify(nativeConfig),{flag:'wx',mode:0o400});
   if(target){relay=new OpenCodeModelRelay(target,()=>credential!,write=>{if(!session?.modelWrite)throw Error('OpenCode model Dispatch not attached');session.modelWrite(write);},()=>{if(!session?.modelWrite)throw Error('OpenCode model Dispatch not attached');session.assertCurrent();},signal);await relay.listen(join(root,'control/model.sock'));}
   const args=['--unshare-all','--unshare-user','--disable-userns','--assert-userns-disabled','--new-session','--die-with-parent','--cap-drop','ALL','--clearenv','--dir','/agent'];
   for(const name of ['opencode','ingress','password','opencode.json'])args.push('--ro-bind',join(root,name),'/agent/'+name);
   for(const name of Object.keys(libraries))args.push('--ro-bind',join(root,name),'/lib/x86_64-linux-gnu/'+name);args.push('--ro-bind',join(root,'ld-linux-x86-64.so.2'),'/lib64/ld-linux-x86-64.so.2','--ro-bind',join(root,'workspace'),'/workspace','--bind',join(root,'control'),'/control','--size','67108864','--tmpfs','/home/agent','--size','67108864','--tmpfs','/tmp','--proc','/proc','--dev','/dev','--chdir','/workspace');
   const env={HOME:'/home/agent',PATH:'/agent',TMPDIR:'/tmp',XDG_CONFIG_HOME:'/home/agent/config',XDG_DATA_HOME:'/home/agent/data',XDG_CACHE_HOME:'/home/agent/cache',XDG_STATE_HOME:'/home/agent/state',OPENCODE_CONFIG:'/agent/opencode.json',OPENCODE_CONFIG_DIR:'/agent',OPENCODE_DISABLE_PROJECT_CONFIG:'true',OPENCODE_DISABLE_AUTOUPDATE:'true',OPENCODE_DISABLE_MODELS_FETCH:'true',OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER:'true',OPENCODE_PURE:'true',...(target?{ANTHROPIC_API_KEY:'anyvia-relay-only-not-a-provider-credential'}:{})};for(const [k,v] of Object.entries(env))args.push('--setenv',k,v);args.push('--','/agent/ingress');
   if(signal.aborted)throw Error('OpenCode preparation cancelled');const child=spawn(join(root,'bwrap'),args,{cwd:root,env:{},stdio:['pipe','pipe','pipe'],detached:true});session=new LinuxOpenCodeScope(child,root,identity,connection,secret,signal,target);session.relay=relay;await new Promise<void>((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
   for(let attempt=0;attempt<150;attempt++){session.assertCurrent();try{const sock=await lstat(join(root,'control/socket'));if(!sock.isSocket()||sock.uid!==process.getuid?.()||(sock.mode&0o077))throw Error('Unsafe OpenCode socket');session.socketIdentity={dev:sock.dev,ino:sock.ino};const response=await session.http.read('v2.agent.list',{},AbortSignal.any([signal,AbortSignal.timeout(1000)]));const agents=(response.value as {data?:Array<{permissions?:Array<{action?:string;resource?:string;effect?:string}>}>}).data;if(response.ok&&agents?.length&&agents.every(a=>{const rule=a.permissions?.at(-1);return rule?.effect==='deny'&&rule.action==='*'&&rule.resource==='*';})){if(target)session.removeMediaRecipient=publishOwnedProviderMedia(session.binding,()=>session!.assertCurrent());return session;}
    }catch{session.assertCurrent();}await new Promise(resolve=>setTimeout(resolve,100));}
   throw Error('OpenCode native deny policy not verified');
  }catch(error){relay?.close();if(session)await session.close();else if(verifiedCleanup)await cleanup(root,identity);else throw new Error('OpenCode cleanup helper unavailable; retained',{cause:error});if(signal.aborted)throw new DOMException('OpenCode preparation cancelled after cleanup','AbortError');throw error;}
 }
 bindModelDispatch(write:(effect:()=>void)=>void,media?:ProviderMediaWriter){this.assertCurrent();if(!this.binding.modelTarget||!this.relay||this.modelWrite)throw Error('OpenCode model dispatch already bound or unavailable');if(media)this.relay.bindMedia(media);this.modelWrite=write;}
 bindContinuationModelDispatch(write:(effect:()=>void)=>void,prompt:string){this.assertCurrent();if(!this.modelWrite||!this.relay)throw Error("Original model dispatch unavailable");this.relay.rearm(prompt);this.modelWrite=write;}
 assertCurrent(){const time=Date.now();if(!Number.isSafeInteger(time)||time<0||time>=this.binding.policy.expiresAt)this.stop();if(this.closed||this.signal.aborted||this.child.exitCode!==null||this.child.signalCode!==null)throw Error('OpenCode owned scope revoked');if(this.socketIdentity){const st=lstatSync(join(this.root,'control/socket'));if(!st.isSocket()||st.dev!==this.socketIdentity.dev||st.ino!==this.socketIdentity.ino||st.uid!==process.getuid?.()||(st.mode&0o077))throw Error('OpenCode socket replaced');}}
 stop(){if(this.closed)return;this.closed=true;void this.close().catch(()=>{/* Caller close/dispose reports retained cleanup. */});}
 close():Promise<void>{if(this.closing)return this.closing;this.closed=true;this.removeMediaRecipient?.();this.removeMediaRecipient=undefined;this.relay?.close();this.modelWrite=undefined;this.signal.removeEventListener('abort',this.abort);this.closing=Promise.resolve().then(async()=>{let kill:ReturnType<typeof setTimeout>|undefined,deadline:ReturnType<typeof setTimeout>|undefined;try{if(this.child.pid&&this.child.exitCode===null&&this.child.signalCode===null){try{process.kill(-this.child.pid,'SIGTERM');}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw error;}kill=setTimeout(()=>{if(this.child.exitCode===null&&this.child.signalCode===null)try{process.kill(-this.child.pid!,'SIGKILL');}catch{/* Deadline reports unconfirmed exit. */}},3000);}await Promise.race([this.exited,new Promise<never>((_,reject)=>{deadline=setTimeout(()=>reject(Error('OpenCode child exit unconfirmed; retained')),7000);})]);}finally{clearTimeout(kill);clearTimeout(deadline);}await cleanup(this.root,this.identity);});return this.closing;}
}
/** Returns a structural OpenCodeHostScopePort; callers cannot mint or serialize a lease. */
export function linuxOpenCodeScopes(config:LinuxOpenCodeConfiguration){const frozen=Object.freeze({...structuredClone(config),...(config.model?{model:Object.freeze({...config.model})}:{})});return{acquire:(connection:Readonly<PersonalConnection>,signal:AbortSignal)=>LinuxOpenCodeScope.acquire(frozen,connection,signal)};}

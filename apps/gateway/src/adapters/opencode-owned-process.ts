import {spawn,type ChildProcess} from 'node:child_process';
import {createServer} from 'node:net';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync,realpathSync,existsSync} from 'node:fs';
import {resolve,join,isAbsolute} from 'node:path';
import {ensurePrivateDirectory,writePrivateFileExclusive,readPrivateFileSync} from '../private-fs.js';
import {lstatSync} from '../windows-private-fs.js';
import {OpenCodeOwnedHttp} from './opencode-owned-http.js';
import {opencodeContractIdentity} from './opencode-contract.js';

export const pinnedOpenCode=Object.freeze({version:'1.18.35',schemaSHA256:opencodeContractIdentity.schemaSHA256});
const binaryPins:Readonly<Record<string,string>>=Object.freeze({'win32-x64':'83567c13cc5e361ded7e48351cb024cd4503285960d82c30fc585194da46d757','darwin-arm64':'8c3c351b138cfe35905ab11846a1373f1beea590aee7eda412fb765b72c79d82'});
export function pinnedOpenCodeForHost(platform:NodeJS.Platform=process.platform,architecture:string=process.arch){const binarySHA256=binaryPins[`${platform}-${architecture}`];if(!binarySHA256)throw Error('OpenCode platform profile is not independently verified');return Object.freeze({...pinnedOpenCode,binarySHA256});}
export interface OpenCodeInstanceIdentity {nodeId:string;connectionId:string;instanceId:string;accountBindingId:string;hostId:string;profileId:string}
type Entry={identity:OpenCodeInstanceIdentity;child:ChildProcess|null;closed:Promise<void>;retired:boolean;http:OpenCodeOwnedHttp|null};
/** Diagnostic owned runtime. No prompt/tool/session mutation API is exposed.
 * Verified transport does not establish account or enforced OS/tool isolation. */
export class OwnedOpenCodeProcesses {
 readonly profile=pinnedOpenCodeForHost();
 private readonly root:string;private entries=new Map<string,Entry>();private disposed=false;
 constructor(private options:{root:string;executable:string;maxRuntimes?:number}){
  if(!isAbsolute(options.root)||!isAbsolute(options.executable)||options.maxRuntimes!==undefined&&(!Number.isInteger(options.maxRuntimes)||options.maxRuntimes<1||options.maxRuntimes>8))throw Error('Invalid owned OpenCode profile');
  this.root=resolve(options.root);ensurePrivateDirectory(this.root);if(realpathSync(this.root)!==this.root||realpathSync(options.executable)!==options.executable)throw Error('Owned OpenCode paths must be canonical');this.checkBinary();
 }
 private checkBinary(){const st=lstatSync(this.options.executable);if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||(st.mode&0o022))throw Error('Unsafe owned OpenCode executable');if(createHash('sha256').update(readFileSync(this.options.executable)).digest('hex')!==this.profile.binarySHA256)throw Error('Owned OpenCode binary differs from verified profile');}
 private current(entry:Entry){if(this.disposed||entry.retired||this.entries.get(entry.identity.connectionId)!==entry||entry.child?.exitCode!==null||entry.child.signalCode!==null)throw Error('Owned OpenCode instance retired');}
 async diagnose(identity:OpenCodeInstanceIdentity,signal:AbortSignal){
  if(this.disposed||signal.aborted)throw Error('Owned OpenCode diagnosis cancelled');
  for(const [key,value] of Object.entries(identity)){const rule=key==='hostId'||key==='profileId'?/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/:/^[a-zA-Z0-9_-]{1,200}$/;if(typeof value!=='string'||!rule.test(value))throw Error('Invalid owned OpenCode identity');}
  if(this.entries.has(identity.connectionId)||this.entries.size>=(this.options.maxRuntimes??2))throw Error('Owned OpenCode runtime is already active or at capacity');
  this.checkBinary();const entry:Entry={identity:{...identity},child:null,closed:Promise.resolve(),retired:false,http:null};this.entries.set(identity.connectionId,entry);
  const cancel=()=>{entry.retired=true;entry.child?.kill();};signal.addEventListener('abort',cancel,{once:true});
  try{
   const directory=join(this.root,identity.instanceId);ensurePrivateDirectory(directory);const marker=join(directory,'instance.json'),body=JSON.stringify(identity);if(!existsSync(marker))writePrivateFileExclusive(marker,body);if(readPrivateFileSync(marker)!==body)throw Error('Owned OpenCode private profile identity mismatch');
   const paths=Object.fromEntries(['home','data','cache','config','state','workspace','temp','appdata','localappdata'].map(name=>{const path=join(directory,name);ensurePrivateDirectory(path);return [name,path];}));
   if(process.env.PROGRAMDATA&&existsSync(join(process.env.PROGRAMDATA,'opencode')))throw Error('Machine OpenCode policy exists and requires separate verification');
   const config=join(paths.config!,'opencode.json'),configBody=JSON.stringify({permissions:[{action:'*',resource:'*',effect:'deny'}],share:'disabled',autoupdate:false});if(!existsSync(config))writePrivateFileExclusive(config,configBody);if(readPrivateFileSync(config)!==configBody)throw Error('Owned OpenCode configuration changed');
   const password=randomBytes(32).toString('base64url');const env:NodeJS.ProcessEnv={};for(const key of ['SystemRoot','WINDIR','PROGRAMDATA'])if(process.env[key])env[key]=process.env[key];
   Object.assign(env,{PATH:process.platform==='win32'?join(process.env.SystemRoot??'C:\\Windows','System32'):'/usr/bin:/bin',HOME:paths.home,USERPROFILE:paths.home,APPDATA:paths.appdata,LOCALAPPDATA:paths.localappdata,TMP:paths.temp,TEMP:paths.temp,TMPDIR:paths.temp,XDG_DATA_HOME:paths.data,XDG_CONFIG_HOME:paths.config,XDG_CACHE_HOME:paths.cache,XDG_STATE_HOME:paths.state,OPENCODE_TEST_HOME:paths.home,OPENCODE_CONFIG_DIR:paths.config,OPENCODE_DISABLE_PROJECT_CONFIG:'true',OPENCODE_DISABLE_AUTOUPDATE:'true',OPENCODE_DISABLE_MODELS_FETCH:'true',OPENCODE_EXPERIMENTAL_DISABLE_FILEWATCHER:'true',OPENCODE_PURE:'true',OPENCODE_CONFIG_CONTENT:JSON.stringify({autoupdate:false,share:'disabled',mcp:{},plugin:[]}),OPENCODE_SERVER_PASSWORD:password});
   const reservation=createServer();await new Promise<void>((r,j)=>{reservation.once('error',j);reservation.listen(0,'127.0.0.1',r);});const port=(reservation.address() as {port:number}).port;await new Promise<void>(r=>reservation.close(()=>r()));if(signal.aborted||entry.retired)throw Error('OpenCode diagnosis cancelled before spawn');this.checkBinary();
   const child=spawn(this.options.executable,['serve','--hostname','127.0.0.1','--port',String(port)],{cwd:paths.workspace,env,windowsHide:true,stdio:['ignore','pipe','pipe']});entry.child=child;entry.closed=new Promise<void>(r=>child.once('close',()=>r()));let startup='',spawnError=false;child.once('error',()=>{spawnError=true;});child.stdout!.on('data',chunk=>{startup=(startup+chunk).slice(-8192);});child.stderr!.on('data',()=>{});
   const until=Date.now()+30000;while(!startup.includes('http://127.0.0.1:'+port)){this.current(entry);if(spawnError||Date.now()>until||signal.aborted)throw Error('Owned OpenCode startup failed or timed out');await new Promise(r=>setTimeout(r,50));}
   const http=new OpenCodeOwnedHttp({port,authorization:()=> 'Basic '+Buffer.from('opencode:'+password).toString('base64'),assertCurrent:()=>this.current(entry)});entry.http=http;
   const health=await http.read('global.health',{},signal);if(!health.ok||(health.value as {version?:unknown}).version!==pinnedOpenCode.version)throw Error('Owned OpenCode version mismatch');
   const schemaResponse=await fetch('http://127.0.0.1:'+port+'/doc',{headers:{authorization:'Basic '+Buffer.from('opencode:'+password).toString('base64')},redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(15000)])});if(!schemaResponse.ok||!schemaResponse.body)throw Error('Owned OpenCode schema unavailable');const reader=schemaResponse.body.getReader(),schemaHash=createHash('sha256');let schemaBytes=0;try{for(;;){const part=await reader.read();if(part.done)break;schemaBytes+=part.value.length;if(schemaBytes>1024*1024)throw Error('Owned OpenCode schema exceeds limit');schemaHash.update(part.value);}}finally{await reader.cancel();}this.current(entry);if(schemaHash.digest('hex')!==pinnedOpenCode.schemaSHA256)throw Error('Actual owned OpenCode schema changed');
   let agents:unknown;for(let attempt=0;attempt<100;attempt++){this.current(entry);const response=await http.read('v2.agent.list',{},signal);if(!response.ok)throw Error('Owned OpenCode agent policy unavailable');agents=response.value;const data=(agents as {data?:Array<{permissions?:Array<{action?:unknown;resource?:unknown;effect?:unknown}>}>}).data;if(data?.length&&data.every(agent=>{const last=agent.permissions?.at(-1);return last?.action==='*'&&last.resource==='*'&&last.effect==='deny';}))break;if(attempt===99)throw Error('Owned OpenCode deny policy not ready');await new Promise(r=>setTimeout(r,50));}
   this.current(entry);this.checkBinary();return {version:pinnedOpenCode.version,binarySHA256:this.profile.binarySHA256,schemaSHA256:pinnedOpenCode.schemaSHA256,account:'unknown' as const,policy:{readOnly:null,toolsDisabled:null,networkDisabled:null},healthObserved:true,denyConfigurationObserved:true,taskRoundtrip:'not_run' as const};
  }finally{signal.removeEventListener('abort',cancel);await this.stop(identity.connectionId,identity.instanceId);}
 }
 async stop(connectionId:string,instanceId?:string){const entry=this.entries.get(connectionId);if(!entry||instanceId!==undefined&&entry.identity.instanceId!==instanceId)return;entry.retired=true;if(entry.child){const wait=()=>new Promise<boolean>(resolve=>{const timer=setTimeout(()=>resolve(false),5000);void entry.closed.then(()=>{clearTimeout(timer);resolve(true);});});entry.child.kill();if(!await wait()){entry.child.kill('SIGKILL');if(!await wait())throw Error('Owned OpenCode process closure unverified');}}if(this.entries.get(connectionId)===entry)this.entries.delete(connectionId);}
 observe(connectionId:string,instanceId:string){const entry=this.entries.get(connectionId);return entry&&!entry.retired&&entry.identity.instanceId===instanceId&&entry.child?.exitCode===null&&entry.child.signalCode===null?'running' as const:'stopped' as const;}
 async dispose(){this.disposed=true;await Promise.all([...this.entries.keys()].map(id=>this.stop(id)));}
}

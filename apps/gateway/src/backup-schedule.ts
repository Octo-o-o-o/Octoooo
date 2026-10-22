import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,renameSync,unlinkSync} from 'node:fs';
import {isAbsolute,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {localProtectionAvailable,protectLocal,unprotectLocal} from './windows-private-fs.js';
import {SecretMountProtection} from './adapters/mcp-secret-mount.js';
import {inspectPersistentPath,ensurePrivateDirectory,readPrivateFileSync,writePrivateFileExclusive,hashRegularFileNoFollow} from './private-fs.js';
import {RuntimeWriterLease} from './runtime-writer-lease.js';
import {backupFileCommand} from './backup-file.js';
import {pendingManagedRestore} from './restore-runtime-selection.js';
import type {GatewayConfig} from './config.js';

type Credential={id:string;provider:string;cipher?:string;mount?:string};
type Schedule={version:1;enabled:boolean;intervalHours:number;keep:number;directory:string;credential:Credential|null;nextRun:number;lastAttempt:number|null;lastSuccess:number|null;state:string;files:Array<{path:string;sha256:string}>};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const filename=(home:string)=>join(home,'backup-schedule.json');
const helper=()=>fileURLToPath(new URL('./anyvia-backup-keychain',import.meta.url));
function defaults(home:string):Schedule{return {version:1,enabled:false,intervalHours:24,keep:14,directory:join(home,'scheduled-backups'),credential:null,nextRun:0,lastAttempt:null,lastSuccess:null,state:'disabled',files:[]};}
function read(home:string):{value:Schedule;revision:string}{
 const raw=existsSync(filename(home))?readPrivateFileSync(filename(home)):'';
 if(Buffer.byteLength(raw)>4*1024*1024)throw Error('自动备份状态过大');
 const value=raw?JSON.parse(raw) as Schedule:defaults(home);
 const timestamp=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0;
 if(!value||value.version!==1||typeof value.enabled!=='boolean'||!Number.isInteger(value.intervalHours)||value.intervalHours<1||value.intervalHours>720||!Number.isInteger(value.keep)||value.keep<1||value.keep>365||typeof value.directory!=='string'||!isAbsolute(value.directory)||!timestamp(value.nextRun)||value.lastAttempt!==null&&!timestamp(value.lastAttempt)||value.lastSuccess!==null&&!timestamp(value.lastSuccess)||typeof value.state!=='string'||!Array.isArray(value.files)||value.files.length>10000||value.files.some(f=>!f||typeof f.path!=='string'||!isAbsolute(f.path)||typeof f.sha256!=='string'||!/^[a-f0-9]{64}$/.test(f.sha256))||value.credential!==null&&(!value.credential||typeof value.credential.id!=='string'||!value.credential.id||!['windows-dpapi','macos-keychain','linux-secret-mount','linux-secret-service'].includes(value.credential.provider)))throw Error('自动备份状态无法验证');
 return {value,revision:hash(raw)};
}
function save(home:string,value:Schedule){const temp=join(home,'backup-schedule-'+randomUUID()+'.tmp');writePrivateFileExclusive(temp,JSON.stringify(value));renameSync(temp,filename(home));}
function binding(home:string,id:string){return Buffer.from('anyvia-backup-phrase-v1\0'+resolve(home)+'\0'+id);}
async function secretTool(executable:string,args:string[],input?:Buffer){
 return new Promise<Buffer>((resolve,reject)=>{
  const p=spawn(executable,args,{stdio:['pipe','pipe','pipe'],windowsHide:true});const chunks:Buffer[]=[];let bytes=0;const timer=setTimeout(()=>p.kill('SIGKILL'),15000);
  p.stderr.resume();p.stdout.on('data',(b:Buffer)=>{bytes+=b.length;if(bytes>8192)p.kill('SIGKILL');else chunks.push(b);});p.stdin.on('error',()=>{});p.stdin.end(input);
  p.once('error',()=>{clearTimeout(timer);reject(Error('系统凭据服务不可用'));});p.once('close',code=>{clearTimeout(timer);const result=Buffer.concat(chunks);for(const b of chunks)b.fill(0);if(code!==0||bytes>8192){result.fill(0);reject(Error('系统凭据服务不可用或未解锁；没有明文回退'));}else resolve(result);});
 });
}
function provider(mount?:string){if(process.platform==='win32')return localProtectionAvailable()?'windows-dpapi':'unavailable';if(process.platform==='darwin')return existsSync(helper())?'macos-keychain':'unavailable';if(process.platform==='linux')return mount?'linux-secret-mount':existsSync('/usr/bin/secret-tool')?'linux-secret-service':'unavailable';return 'unavailable';}
async function credential(home:string,item:Credential,operation:'store'|'load'|'remove',phrase?:Buffer):Promise<Buffer>{
 const entropy=binding(home,item.id);
 if(item.provider==='windows-dpapi'&&process.platform==='win32'){
  if(operation==='store'){item.cipher=protectLocal(phrase!,entropy).toString('base64');return Buffer.alloc(0);}
  return operation==='load'?unprotectLocal(Buffer.from(item.cipher!,'base64'),entropy):Buffer.alloc(0);
 }
 if(item.provider==='linux-secret-mount'&&process.platform==='linux'&&item.mount){const protection=new SecretMountProtection(item.mount,filename(home));try{if(operation==='store'){item.cipher=protection.protect(phrase!,entropy).toString('base64');return Buffer.alloc(0);}return operation==='load'?protection.unprotect(Buffer.from(item.cipher!,'base64'),entropy):Buffer.alloc(0);}finally{protection.close();}}
 const account=hash(entropy.toString());
 if(item.provider==='macos-keychain'&&process.platform==='darwin')return secretTool(helper(),[operation,account],phrase);
 if(item.provider==='linux-secret-service'&&process.platform==='linux'){
  const attrs=['application','org.anyvia.backup','account',account];
  const out=await secretTool('/usr/bin/secret-tool',operation==='store'?['store','--label=Anyvia backup file phrase',...attrs]:[operation==='load'?'lookup':'clear',...attrs],phrase);
  if(operation==='load'&&out.at(-1)===10){const result=Buffer.from(out.subarray(0,-1));out.fill(0);return result;}return out;
 }
 throw Error('备份口令属于其他系统或凭据服务不可用；请在此机器重新登记');
}
function view(home:string){const {value,revision}=read(home);return {revision,enabled:value.enabled,intervalHours:value.intervalHours,keep:value.keep,directory:value.directory,credentialConfigured:!!value.credential,provider:value.credential?.provider??provider(),mount:value.credential?.mount??'',nextRun:value.nextRun,lastAttempt:value.lastAttempt,lastSuccess:value.lastSuccess,state:value.state,retained:value.files.length,requiresRunningNode:true};}
/** Local-only control. Scheduling policy and OS-bound secrets are never part of
 * a settings export. Each backup still requires its original vault phrase. */
export async function backupScheduleCommand(home:string,config:GatewayConfig,input:unknown){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('自动备份请求无效');const body=input as Record<string,unknown>;
 if(Object.keys(body).some(k=>!['action','expectedRevision','enabled','intervalHours','keep','directory','phrase','confirmation','mount'].includes(k)))throw Error('自动备份请求字段无效');
 if(body.action==='read')return view(home);
 if(body.action==='run'){await runScheduledBackup(home,config,true);return view(home);}
 if(body.action!=='save'&&body.action!=='forget')throw Error('自动备份操作无效');
 const lock=RuntimeWriterLease.acquire(join(home,'backup-schedule-lock.sqlite'))!;
 try{if(pendingManagedRestore(home))throw Error('请先完成恢复维护');const {value,revision}=read(home);if(body.expectedRevision!==revision)throw Error('自动备份设置已变化，请重新读取');
  if(body.action==='forget'){if(value.enabled)throw Error('请先停用自动备份');if(value.credential)await credential(home,value.credential,'remove');value.credential=null;save(home,value);return view(home);}
  if(typeof body.enabled!=='boolean'||!Number.isInteger(body.intervalHours)||Number(body.intervalHours)<1||Number(body.intervalHours)>720||!Number.isInteger(body.keep)||Number(body.keep)<1||Number(body.keep)>365||typeof body.directory!=='string'||!isAbsolute(body.directory)||resolve(body.directory)!==body.directory)throw Error('需要绝对目录、1–720 小时间隔和 1–365 个保留包');
  ensurePrivateDirectory(body.directory);
  let next=value.credential;const phrase=body.phrase;
  try{
  if(phrase!==undefined&&phrase!==''){
   if(typeof phrase!=='string'||phrase.length<12||Buffer.byteLength(phrase,'utf8')>512||/[\r\n\0]/.test(phrase)||phrase!==body.confirmation)throw Error('两次口令须相同、至少 12 个字符且最多 512 UTF-8 字节');
   const mount=typeof body.mount==='string'&&body.mount?body.mount:undefined;
   next={id:randomUUID(),provider:provider(mount),...(mount?{mount}:{})};const clear=Buffer.from(phrase);
   try{await credential(home,next,'store',clear);const check=await credential(home,next,'load');try{if(!check.equals(clear))throw Error('系统托管口令回读校验失败');}finally{check.fill(0);}}finally{clear.fill(0);}
  }
  if(body.enabled&&!next)throw Error('启用前须在本机托管独立备份文件口令');
  if(body.enabled&&next){const check=await credential(home,next,'load');check.fill(0);}
  const previous=value.credential;value.credential=next;value.enabled=body.enabled;value.intervalHours=Number(body.intervalHours);value.keep=Number(body.keep);value.directory=body.directory;value.nextRun=Date.now()+value.intervalHours*3600000;value.state=value.enabled?'scheduled':'disabled';save(home,value);
  // Once durable, a later cleanup failure must not remove the new credential.
  next=null;
  if(previous&&previous.id!==value.credential?.id){try{await credential(home,previous,'remove');}catch{/* Old external reference is inert; never reselect it. */}}
  return view(home);
  }catch(error){if(next&&next.id!==read(home).value.credential?.id){try{await credential(home,next,'remove');}catch{/* Original error remains actionable; no plaintext fallback. */}}throw error;}
 }finally{lock.close();}
}
// Retention failure never causes another archive on each retry. A failed
// cleanup holds at keep + one verified archive until the conflict is resolved.
function pruneRetained(home:string,value:Schedule){
   while(value.files.length>value.keep){const oldest=value.files[0]!;if(!inspectPersistentPath(oldest.path).exists){value.files.shift();save(home,value);continue;}try{if(hashRegularFileNoFollow(oldest.path).sha256!==oldest.sha256)throw Error('保留清理遇到已变化的文件');unlinkSync(oldest.path);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}value.files.shift();save(home,value);}
}
function retentionBlocked(home:string,value:Schedule):never{value.state='retention_blocked';value.nextRun=Date.now()+3600000;save(home,value);throw Error('备份已保留，但旧文件已变化，保留清理暂停。请移走冲突文件或恢复原文件后重试；不会继续累积备份。');}
export async function runScheduledBackup(home:string,config:GatewayConfig,force=false){
 const lock=RuntimeWriterLease.acquire(join(home,'backup-schedule-lock.sqlite'))!;
 try{
  const {value}=read(home);if(force&&!value.enabled)throw Error('请先启用自动备份');if(!value.enabled||!value.credential||!force&&Date.now()<value.nextRun)return;
  if(pendingManagedRestore(home))return;
  try{pruneRetained(home,value);}catch{retentionBlocked(home,value);}
  value.lastAttempt=Date.now();value.state='running';value.nextRun=Date.now()+3600000;save(home,value);
  let clear:Buffer|undefined;
  try{
   clear=await credential(home,value.credential,'load');const phrase=clear.toString('utf8');
   const path=join(value.directory,`Anyvia-${Date.now()}-${randomUUID()}.avb`);
   const result=await backupFileCommand(home,config,{action:'export',path,phrase,confirmation:phrase});
   if(result.status!=='exported')throw Error('备份未完成');value.files.push({path,sha256:result.sha256});
   value.lastSuccess=Date.now();value.nextRun=Date.now()+value.intervalHours*3600000;value.state='verified';save(home,value);

  }catch{value.state='failed_retry_in_one_hour';value.nextRun=Date.now()+3600000;save(home,value);throw Error('自动备份未完成；请检查凭据解锁、目录空间和保留文件。稍后一小时重试。');}finally{clear?.fill(0);}
  try{pruneRetained(home,value);}catch{retentionBlocked(home,value);}
 }finally{lock.close();}
}
export function startBackupScheduler(home:string,config:GatewayConfig){let pending:Promise<void>|undefined,closed=false;const tick=()=>{if(closed||pending)return;pending=runScheduledBackup(home,config).catch(()=>{}).finally(()=>{pending=undefined;});};const timer=setInterval(tick,60000);timer.unref();tick();return {close:async()=>{closed=true;clearInterval(timer);await pending;}};}

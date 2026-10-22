import {spawn,type ChildProcess} from 'node:child_process';
import {createServer,createConnection} from 'node:net';
import {chmodSync,lstatSync,unlinkSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {RuntimeWriterLease} from './runtime-writer-lease.js';
import {ensurePrivateDirectory} from './private-fs.js';

type Operation={id:string;revision:number;phase:string};
type Input={action?:unknown;backupDirectory?:unknown;databaseSha256?:unknown;id?:unknown;revision?:unknown};
const delay=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const socketPath=(home:string)=>join(home,'managed.sock');
function linux(){if(process.platform!=='linux')throw Error('受管服务仅适用于 Linux；桌面系统请使用本机 App');}
function cleanEnvironment(){return Object.fromEntries(Object.entries(process.env).filter(([key])=>!key.startsWith('OCTO_')&&!key.startsWith('DOTENV_')&&!key.startsWith('ANYVIA_')));}

/** Owns the ChildProcess object from spawn through its exit event. A PID, free
 * port or SQLite lease is never used as an observed original exit. systemd must
 * retain KillMode=control-group so supervisor death also stops its descendants. */
export async function runLinuxManagedService(home:string,entry:string){
 linux();ensurePrivateDirectory(home);const lock=RuntimeWriterLease.acquire(join(home,'managed-supervisor.sqlite'))!;
 const path=socketPath(home);if(Buffer.byteLength(path)>100){lock.close();throw Error('Linux 受管目录过长（Unix socket 路径上限）');}
 let child:ChildProcess|undefined,exit:Promise<void>|undefined,busy=true,closing=false;let fatalError:Error|undefined;
 const tool=async(command:string,input?:unknown,operation?:string):Promise<Record<string,unknown>>=>{
  const p=spawn(process.execPath,[entry,command,'--home',home,...(operation?['--restore-operation',operation]:[])],{env:cleanEnvironment(),stdio:['pipe','pipe','pipe']});
  let output='';let size=0;const timer=setTimeout(()=>p.kill('SIGKILL'),command==='restore-prepare'?15*60*1000:30000);
  p.stderr.resume();p.stdout.on('data',(b:Buffer)=>{size+=b.length;if(size>65536)p.kill('SIGKILL');else output+=b.toString();});p.stdin.on('error',()=>{});p.stdin.end(input===undefined?'':JSON.stringify(input));
  try{await new Promise<void>((resolve,reject)=>{p.once('error',reject);p.once('close',code=>code===0?resolve():reject(Error(`本机 ${command} 未完成；资料与维护日志已保留`)));});if(size>65536)throw Error('工具响应过大');return JSON.parse(output) as Record<string,unknown>;}finally{clearTimeout(timer);}
 };
 const pending=async()=>((await tool('restore-status')).pending as Operation|null);
 const stop=async()=>{
  const owned=child;if(!owned||!exit)throw Error('没有本监督器持有的网关子进程；不能记录原进程退出');
  const pid=owned.pid;if(!pid)throw Error('子进程未启动');
  if(owned.exitCode===null&&owned.signalCode===null)owned.kill('SIGTERM');
  const timer=setTimeout(()=>owned.kill('SIGKILL'),15000);let deadline:ReturnType<typeof setTimeout>|undefined;
  try{await Promise.race([exit,new Promise<never>((_,reject)=>{deadline=setTimeout(()=>reject(Error('未观察到原网关退出')),20000);})]);child=undefined;exit=undefined;return pid;}finally{clearTimeout(timer);clearTimeout(deadline);}
 };
 const start=async(operation?:string)=>{
  if(child)throw Error('网关子进程仍存在，请先停止');
  const p=spawn(process.execPath,[entry,'start','--home',home,...(operation?['--restore-operation',operation]:[])],{env:{...cleanEnvironment(),ANYVIA_DESKTOP_PARENT_PID:String(process.pid)},stdio:['ignore','ignore','ignore']});
  child=p;exit=new Promise<void>((resolve,reject)=>{p.once('error',reject);p.once('exit',()=>resolve());});void exit.catch(()=>{});
  for(let i=0;i<60;i++){if(p.exitCode!==null||p.signalCode!==null)throw Error('受管网关启动失败');try{await tool('probe',undefined,operation);return;}catch{await delay(250);}}
  throw Error('受管网关未就绪，进程仍由监督器持有');
 };
 const resume=async(op:Operation)=>{
  if(child)await stop();
  if(['preparing','prepared','selected'].includes(op.phase))op=await tool('restore-prepare',{id:op.id,revision:op.revision}) as unknown as Operation;
  if(op.phase!=='started')throw Error('该恢复阶段需要人工核对');
  await start(op.id);return tool('restore-verify',{id:op.id,revision:op.revision});
 };
 const handle=async(input:Input)=>{
  if(!input||Array.isArray(input)||typeof input!=='object'||Object.keys(input).some(k=>!['action','backupDirectory','databaseSha256','id','revision'].includes(k)))throw Error('受管请求无效');
  const op=await pending();
  if(input.action==='status')return {pending:op,pid:child?.pid??null,running:!!child&&child.exitCode===null&&child.signalCode===null};
  if(input.action==='resume'||input.action==='rollback'){
   if(!op||input.id!==op.id||input.revision!==op.revision)throw Error('恢复状态已变化，请先读取 status');
   if(input.action==='resume')return resume(op);
   if(child)throw Error('恢复实例已启动，不能回退');const result=await tool('restore-rollback',{id:op.id,revision:op.revision});await start();return result;
  }
  if(input.action!=='restore'||op||typeof input.backupDirectory!=='string'||!isAbsolute(input.backupDirectory)||input.backupDirectory.length>4096||input.backupDirectory.includes('\0')||typeof input.databaseSha256!=='string'||!/^[a-f0-9]{64}$/.test(input.databaseSha256))throw Error('恢复需要已验证的目录和数据库摘要，且不能已有待处理任务');
  const description=await tool('describe'),pid=await stop();
  let begun:Operation;
  try{begun=await tool('restore-begin',{backupDirectory:input.backupDirectory,expectedBackupDatabaseHash:input.databaseSha256,expectedInstance:description.instance,originalProcessId:pid,originalExitObserved:true}) as unknown as Operation;}catch(error){
   // With no journal, there is no maintenance state to resume. Let systemd
   // relaunch, which rechecks the journal before selecting any runtime.
   try{if(!await pending())fatalError=Error('恢复建档失败，交由服务管理器重新核对运行状态');}catch{fatalError=Error('恢复状态不可读，交由服务管理器重新核对');}
   throw error;
  }
  return resume(begun);
 };
 const server=createServer({allowHalfOpen:true},socket=>{
  let raw='',bytes=0;socket.setTimeout(30000,()=>socket.destroy());
  socket.on('finish',()=>socket.destroy());socket.on('error',()=>{});socket.on('data',(chunk:Buffer)=>{
   bytes+=chunk.length;if(bytes>8192){socket.destroy();return;}raw+=chunk.toString();if(!raw.includes('\n'))return;
   socket.pause();if(busy||closing){socket.end(JSON.stringify({error:'监督器正在执行其他操作'})+'\n');return;}busy=true;socket.setTimeout(16*60*1000);
   void Promise.resolve().then(()=>{lock.assertCurrent();return handle(JSON.parse(raw));}).then(result=>socket.end(JSON.stringify({result})+'\n'),()=>socket.end(JSON.stringify({error:'受管操作未完成；读取 status 核对阶段，保留现有资料'})+'\n')).finally(()=>{busy=false;});
  });
 });
 try{
  try{const st=lstatSync(path);if(!st.isSocket()||st.uid!==process.getuid!())throw Error('受管 socket 被其他文件占用');unlinkSync(path);}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT'){busy=false;throw error;}}
  try{await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(path,()=>{try{chmodSync(path,0o600);resolve();}catch(error){reject(error);}});});}catch(error){busy=false;throw error;}
  try{if(!await pending()){await tool('init');await start();}}finally{busy=false;}
  console.log(JSON.stringify({event:'managed.ready',home,pending:await pending()}));
  await new Promise<void>((resolve,reject)=>{const monitor=setInterval(()=>{if(fatalError&&!busy){clearInterval(monitor);reject(fatalError);return;}if(child&&!busy&&(child.exitCode!==null||child.signalCode!==null)){clearInterval(monitor);reject(Error('受管网关意外退出，交由服务管理器重启'));}},1000);for(const signal of ['SIGTERM','SIGINT'] as const)process.once(signal,()=>{closing=true;clearInterval(monitor);resolve();});});
 }finally{closing=true;while(busy)await delay(100);if(child)await stop();await new Promise<void>(resolve=>server.close(()=>resolve()));lock.close();}
}

export async function linuxManagedControl(home:string,input:unknown){
 linux();const raw=JSON.stringify(input);if(Buffer.byteLength(raw)>8191)throw Error('受管请求过大');
 return new Promise<unknown>((resolve,reject)=>{
  const socket=createConnection(socketPath(home));let response='';socket.setTimeout(16*60*1000,()=>socket.destroy(Error('受管操作超时，请读取 status')));
  socket.on('connect',()=>socket.end(raw+'\n'));socket.on('error',reject);socket.on('data',(chunk:Buffer)=>{response+=chunk.toString();if(response.length>65536)socket.destroy(Error('受管响应过大'));});
  socket.on('end',()=>{try{const value=JSON.parse(response);if(value.error)throw Error(value.error);resolve(value.result);}catch(error){reject(error);}});
 });
}

export function linuxServiceUnit(home:string,entry:string,node=process.execPath){
 linux();const quote=(s:string)=>{if(!isAbsolute(s)||/[\r\n\0]/.test(s))throw Error('服务路径无效');return '"'+s.replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('%','%%').replaceAll('$','$$')+'"';};
 return `[Unit]\nDescription=Anyvia managed gateway\nAfter=network.target\n\n[Service]\nType=simple\nExecStart=${quote(node)} ${quote(entry)} managed-start --home ${quote(home)}\nRestart=on-failure\nRestartSec=5\nKillMode=control-group\nTimeoutStopSec=180\nUMask=0077\nNoNewPrivileges=yes\n\n[Install]\nWantedBy=default.target\n`;
}

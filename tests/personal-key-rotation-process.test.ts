import {fork,type ChildProcess} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {expect,it} from 'vitest';
type Message={kind:string;pid:number;phase:string;revision?:number};
const childPath=fileURLToPath(new URL('./helpers/rotation-process-child.ts',import.meta.url));
function start(mode:string,file:string){const child=fork(childPath,[mode,file],{execPath:process.execPath,execArgv:['--import',pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href],stdio:['ignore','pipe','pipe','ipc']});let output='';child.stdout!.on('data',b=>{output+=b.toString();});child.stderr!.on('data',b=>{output+=b.toString();});const message=new Promise<Message>((resolve,reject)=>{child.once('message',v=>resolve(v as Message));child.once('error',reject);child.once('exit',(code,signal)=>reject(new Error(`Child exited before checkpoint: ${code}/${signal} ${output}`)));});return {child,message};}
async function stop(child:ChildProcess|undefined){if(child&&child.exitCode===null&&child.signalCode===null){const ended=once(child,'exit');child.kill('SIGKILL');await ended;}}
it('UPGRADE.T02.672 owned process is force-killed after durable shadow and authenticated identity staging and a distinct process resumes exact encrypted generation',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'anyvia-rotation-kill-')),file=join(directory,'vault.sqlite');let first:ChildProcess|undefined,second:ChildProcess|undefined;
 try{const a=start('checkpoint',file);first=a.child;const checkpoint=await a.message;expect(checkpoint).toMatchObject({kind:'durable-shadow',phase:'verify',pid:first.pid});expect(checkpoint.revision).toBeGreaterThan(1);
 const terminated=once(first,'exit');expect(first.kill('SIGKILL')).toBe(true);const [code,signal]=await terminated;expect(code!==0||signal!==null).toBe(true);
 const b=start('resume',file);second=b.child;const completed=once(second,'exit');expect(second.pid).not.toBe(first.pid);expect(await b.message).toMatchObject({kind:'resumed',phase:'complete',pid:second.pid});expect((await completed)[0]).toBe(0);
 }finally{await stop(first);await stop(second);rmSync(directory,{recursive:true,force:true});}
});

it('UPGRADE.T02.667 real owned process killed after fsynced repair frame resumes in distinct PID and downloads original content',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'anyvia-repair-kill-')),file=join(directory,'vault.sqlite');let first:ChildProcess|undefined,second:ChildProcess|undefined;
 try{const a=start('repair-checkpoint',file);first=a.child;expect(await a.message).toMatchObject({kind:'durable-repair',phase:'retire',pid:first.pid});const ended=once(first,'exit');expect(first.kill('SIGKILL')).toBe(true);const [code,signal]=await ended;expect(code!==0||signal!==null).toBe(true);
 const b=start('repair-resume',file);second=b.child;const completed=once(second,'exit');expect(second.pid).not.toBe(first.pid);expect(await b.message).toMatchObject({kind:'resumed-repair',phase:'complete',pid:second.pid});expect((await completed)[0]).toBe(0);
 }finally{await stop(first);await stop(second);rmSync(directory,{recursive:true,force:true});}
},45000);

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createConnection,createServer } from 'node:net';
import { createHash } from 'node:crypto';
import { existsSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const output=process.argv[2];assert(output&&!existsSync(output));
const childPath=fileURLToPath(new URL('./ipc-matrix-v2-child.mjs',import.meta.url));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const results=[];
for(const serialization of ['json','advanced'])for(const pipes of [false,true]) {
 const root=mkdtempSync(join(tmpdir(),'av12-unack-socket-')),marker=join(root,'entry'),blocked=join(root,'control');
 const events=[],errors=[],sendResults=[];
 let closeCount=0,exitSeen=false,nativeStreamsClosed=false,peerEnded=false,peerClosed=false,actionError;
 const started=performance.now(),add=name=>events.push({name,ms:Math.round(performance.now()-started)});
 const server=createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const accepted=new Promise(resolve=>server.once('connection',resolve));
 const sourceSocket=createConnection({host:'127.0.0.1',port:server.address().port});
 sourceSocket.on('error',error=>errors.push({code:error.code,message:error.message}));
 await new Promise((resolve,reject)=>{sourceSocket.once('connect',resolve);sourceSocket.once('error',reject);});
 const peer=await accepted;peer.resume();
 let resolvePeer,resolveChild;
 const peerReleased=new Promise(resolve=>{resolvePeer=resolve;});
 peer.on('end',()=>{peerEnded=true;add('peer:end');});
 peer.on('close',()=>{peerClosed=true;add('peer:close');resolvePeer();});
 const child=spawn(process.execPath,[childPath,'unack-handle-eof',marker,blocked],{stdio:['ignore',pipes?'pipe':'ignore',pipes?'pipe':'ignore','ipc'],serialization});
 child.stdout?.resume();child.stderr?.resume();
 child.on('error',error=>errors.push({code:error.code,message:error.message}));
 child.on('exit',()=>{exitSeen=true;add('exit');});
 child.on('disconnect',()=>add('disconnect'));
 const childClosed=new Promise(resolve=>{resolveChild=resolve;});
 child.on('close',()=>{closeCount++;nativeStreamsClosed=exitSeen&&(!child.stdout||child.stdout.closed)&&(!child.stderr||child.stderr.closed);add('close');resolveChild();});
 child.on('message',frame=>{
  if(frame.type!=='ready')return;
  (async()=>{
   while(!existsSync(blocked))await delay(2);
   assert.equal(readFileSync(blocked,'utf8'),'blocked-before-handle');
   add('send:false');child.send({type:'handle',index:0},sourceSocket,{keepOpen:false},error=>sendResults.push({code:error?.code??null}));
  })().catch(error=>{actionError=String(error);});
 });
 let timer,status='PASS',error;
 try {
  await Promise.race([Promise.all([childClosed,peerReleased]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('五秒内真实 close 与转交 socket peer EOF 均须成立')),5000);})]);
  clearTimeout(timer);await delay(30);
  assert.equal(actionError,undefined);assert.equal(closeCount,1);assert.equal(nativeStreamsClosed,true);
  assert.equal(peerEnded,true);assert.equal(peerClosed,true);assert.equal(child.exitCode,1);assert.equal(existsSync(marker),false);assert.equal(errors.length,0);
 }catch(caught){clearTimeout(timer);status='FAIL';error=String(caught);}
 results.push({status,error,root,serialization,pipes,closeCount,nativeStreamsClosed,peerEnded,peerClosed,exitCode:child.exitCode,markerAbsent:!existsSync(marker),events,sendResults,errors,activeNativeResources:process.getActiveResourcesInfo()});
 // 失败先留证，再关闭本夹具拥有的 socket；不私改 pending 字段，也不伪造 peer EOF。
 sourceSocket.destroy();peer.destroy();await new Promise(resolve=>server.close(resolve));
 if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
}
const failed=results.some(row=>row.status!=='PASS');
writeFileSync(output,JSON.stringify({node:process.version,nodeSHA256:hash(readFileSync(process.execPath)),parentSHA256:hash(readFileSync(fileURLToPath(import.meta.url))),childSHA256:hash(readFileSync(childPath)),deadlineMs:5000,forcedProcessExitCleanup:failed,results},null,2),{flag:'wx'});
console.log(JSON.stringify({PASS:results.filter(row=>row.status==='PASS').length,FAIL:results.filter(row=>row.status==='FAIL').length,output}));
if(failed)process.exit(1);

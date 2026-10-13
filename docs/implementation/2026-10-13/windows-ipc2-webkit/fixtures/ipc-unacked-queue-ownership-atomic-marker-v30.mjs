import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer,createConnection } from 'node:net';
import { existsSync,mkdtempSync,readFileSync,writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const output=process.argv[2];assert(output&&!existsSync(output));
const childPath=fileURLToPath(new URL('./ipc-matrix-v2-child-atomic-marker-v30.mjs',import.meta.url));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const results=[];
for(const serialization of ['json','advanced'])for(const pipes of [false,true])for(const keepOpen of [false,true])for(const requestDisconnect of [false,true]) {
 const root=mkdtempSync(join(tmpdir(),'av12-unack-queue-')),marker=join(root,'entry'),blocked=join(root,'control');
 const events=[],callbacks=[],errors=[],failureOrder=[],connections=[];
 let closeCount=0,disconnectCount=0,exitSeen=false,actionError;
 const observed={ready:[],blockedReads:[],sendCalls:[]};
 const started=performance.now(),add=name=>events.push({name,ms:Math.round(performance.now()-started)});
 const server=createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 async function connect(index) {
  const accepted=new Promise(resolve=>server.once('connection',resolve));
  const socket=createConnection({host:'127.0.0.1',port:server.address().port});
  await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
  const peer=await accepted,row={socket,peer,ended:false,closed:false,received:[],returned:[]};
  row.released=new Promise(resolve=>peer.once('close',()=>{row.closed=true;add(`peer:${index}:close`);resolve();}));
  peer.on('end',()=>{row.ended=true;add(`peer:${index}:end`);});
  peer.on('data',bytes=>{row.received.push(bytes.toString());peer.write(bytes);});
  socket.on('data',bytes=>row.returned.push(bytes.toString()));
  socket.on('error',error=>errors.push({source:`socket:${index}`,code:error.code}));
  connections.push(row);return row;
 }
 const first=await connect(0),queued=await connect(1);
 const child=spawn(process.execPath,[childPath,'unack-handle-eof',marker,blocked],{stdio:['ignore',pipes?'pipe':'ignore',pipes?'pipe':'ignore','ipc'],serialization});
 child.stdout?.resume();child.stderr?.resume();
 child.on('error',error=>{errors.push({source:'child',code:error.code});if(error.code==='ERR_IPC_CHANNEL_CLOSED')failureOrder.push(3);});
 child.on('exit',()=>{exitSeen=true;add('exit');});
 child.on('disconnect',()=>{disconnectCount++;add('disconnect');});
 const childClosed=new Promise(resolve=>child.on('close',()=>{closeCount++;add('close');resolve();}));
 const callback=index=>error=>{callbacks.push({index,code:error?.code??null});add(`callback:${index}`);if(index)failureOrder.push(index);};
 child.on('message',frame=>{
  if(frame.type!=='ready')return;
  observed.ready.push({ms:Math.round(performance.now()-started)});add('ready');
  (async()=>{
   while(!existsSync(blocked))await delay(2);
   const blockedRead=readFileSync(blocked,'utf8');observed.blockedReads.push({value:blockedRead,ms:Math.round(performance.now()-started)});
   assert.equal(blockedRead,'blocked-before-handle');
   observed.sendCalls.push({index:0,stage:'call',ms:Math.round(performance.now()-started)});
   const sendReturn0=child.send({type:'handle',index:0},first.socket,{keepOpen},callback(0));
   observed.sendCalls.push({index:0,stage:'return',value:sendReturn0,ms:Math.round(performance.now()-started)});
   observed.sendCalls.push({index:1,stage:'call',ms:Math.round(performance.now()-started)});
   const sendReturn1=child.send({type:'handle',index:1},queued.socket,{keepOpen:false},callback(1));
   observed.sendCalls.push({index:1,stage:'return',value:sendReturn1,ms:Math.round(performance.now()-started)});
   observed.sendCalls.push({index:2,stage:'call',ms:Math.round(performance.now()-started)});
   const sendReturn2=child.send({type:'queued',index:2},callback(2));
   observed.sendCalls.push({index:2,stage:'return',value:sendReturn2,ms:Math.round(performance.now()-started)});
   observed.sendCalls.push({index:3,stage:'call',ms:Math.round(performance.now()-started)});
   const sendReturn3=child.send({type:'queued',index:3});
   observed.sendCalls.push({index:3,stage:'return',value:sendReturn3,ms:Math.round(performance.now()-started)});
   if(requestDisconnect){add('request-disconnect');child.disconnect();}
  })().catch(error=>{actionError=String(error);add('action-error');});
 });
 let status='PASS',error,timer,ownership;
 try {
  await Promise.race([Promise.all([childClosed,...(keepOpen?[]:[first.released])]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('原五秒截止内 child close 与转交 socket peer EOF 必须成立')),5000);})]);
  clearTimeout(timer);await delay(30);
  assert.equal(actionError,undefined);assert.equal(closeCount,1);assert.equal(disconnectCount,1);assert.equal(exitSeen,true);
  assert.equal(child.exitCode,1);assert.equal(existsSync(marker),false);
  assert.equal(!child.stdout||child.stdout.closed,true);assert.equal(!child.stderr||child.stderr.closed,true);
  assert.deepEqual(callbacks,[{index:0,code:null},{index:1,code:'ERR_IPC_CHANNEL_CLOSED'},{index:2,code:'ERR_IPC_CHANNEL_CLOSED'}]);
  assert.deepEqual(failureOrder,[1,2,3]);assert.deepEqual(errors,[{source:'child',code:'ERR_IPC_CHANNEL_CLOSED'}]);
  // 未转交 Socket 必须仍支持真实双向传输，不以私有字段或模拟事件证明所有权。
  const nonce=`owned-${serialization}-${pipes}-${keepOpen}-${requestDisconnect}`;
  queued.socket.write(nonce);
  if(keepOpen)first.socket.write(nonce);
  const until=performance.now()+1000;
  while((queued.returned.join('')!==nonce||(keepOpen&&first.returned.join('')!==nonce))&&performance.now()<until)await delay(5);
  assert.equal(queued.returned.join(''),nonce);assert.equal(queued.received.join(''),nonce);
  assert.equal(queued.ended,false);assert.equal(queued.closed,false);assert.equal(queued.socket.destroyed,false);
  if(keepOpen){assert.equal(first.returned.join(''),nonce);assert.equal(first.ended,false);assert.equal(first.closed,false);}
  else {assert.equal(first.ended,true);assert.equal(first.closed,true);}
  ownership={queuedRoundTrip:queued.returned.join(''),queuedPeerClosed:queued.closed,firstPeerClosed:first.closed,firstRoundTrip:first.returned.join('')};
  child.disconnect();
  assert.deepEqual(errors,[{source:'child',code:'ERR_IPC_CHANNEL_CLOSED'},{source:'child',code:'ERR_IPC_DISCONNECTED'}]);
 }catch(caught){clearTimeout(timer);status='FAIL';error=String(caught);}
 results.push({status,error,actionError,observed,serialization,pipes,keepOpen,requestDisconnect,root,closeCount,disconnectCount,exitCode:child.exitCode,markerAbsent:!existsSync(marker),ownership,callbacks:[...callbacks],errors:[...errors],failureOrder:[...failureOrder],events:[...events],controlUTF8:existsSync(blocked)?readFileSync(blocked,'utf8'):null,activeNativeResources:process.getActiveResourcesInfo()});
 // 先冻结观测，再清理夹具自己的 Socket；此阶段不参与 PASS 判定。
 for(const row of connections){row.socket.destroy();row.peer.destroy();}
 await new Promise(resolve=>server.close(resolve));
 if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
}
const failed=results.some(row=>row.status!=='PASS');
writeFileSync(output,JSON.stringify({node:process.version,nodeSHA256:sha(readFileSync(process.execPath)),parentSHA256:sha(readFileSync(fileURLToPath(import.meta.url))),childSHA256:sha(readFileSync(childPath)),deadlineMs:5000,forcedProcessExitCleanup:failed,results},null,2),{flag:'wx'});
console.log(JSON.stringify({PASS:results.filter(row=>row.status==='PASS').length,FAIL:results.filter(row=>row.status==='FAIL').length,output}));
if(failed)process.exit(1);

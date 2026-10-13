import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {createHook} from 'node:async_hooks';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const output=process.argv[2];assert(output&&!existsSync(output));
const childPath=fileURLToPath(new URL('./ipc-receiver-boundary-v3-child.mjs',import.meta.url));
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const results=[];
for(const serialization of ['json','advanced'])for(const pipes of [false,true])for(const listener of ['none','late']){
 const started=performance.now(),events=[],frames=[];
 let closeCount=0,disconnectCount=0,timer,status='PASS',error;
 const child=spawn(process.execPath,[childPath,'frames'],{serialization,stdio:['ignore',pipes?'pipe':'ignore',pipes?'pipe':'ignore','ipc']});
 child.stdout?.resume();child.stderr?.resume();
 child.on('disconnect',()=>{disconnectCount++;events.push('disconnect');if(listener==='late')child.on('message',frame=>frames.push(frame));});
 child.on('exit',()=>events.push('exit'));
 const closed=new Promise(resolve=>child.on('close',()=>{closeCount++;events.push('close');resolve();}));
 try{
  await Promise.race([closed,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('原五秒 close 截止')),5000);})]);
  clearTimeout(timer);await delay(30);
  assert.equal(child.exitCode,0);assert.equal(closeCount,1);assert.equal(disconnectCount,1);
  assert.equal(child.connected,false);assert.equal(child.channel,null);
  assert.ok(!child.stdout||child.stdout.closed);assert.ok(!child.stderr||child.stderr.closed);
  assert.deepEqual(frames,[]);
 }catch(e){status='FAIL';error=String(e);}
 results.push({mode:'complete-frame-'+listener,serialization,pipes,status,error,seconds:(performance.now()-started)/1000,events,closeCount,disconnectCount,exitCode:child.exitCode,frames,childChannelNull:child.channel===null});
 if(child.exitCode===null)child.kill('SIGKILL');
}
for(const serialization of ['json','advanced'])for(const pipes of [false,true])for(const requestDisconnect of [false,true]){
 const started=performance.now(),events=[],tcpInit=[],tcpDestroy=[],errors=[];
 let watching=false,peer,child,closeCount=0,disconnectCount=0,largeFrames=0,partialObserved=false,killAccepted=false,peerEnded=false,peerClosed=false,timer,status='PASS',error;
 const add=name=>events.push({name,ms:Math.round(performance.now()-started)});
 const server=createServer(socket=>{peer=socket;peer.resume();peer.on('end',()=>{peerEnded=true;add('peer-end');});peer.on('close',()=>{peerClosed=true;add('peer-close');});});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const hook=createHook({init(id,type){
  if(!watching||type!=='TCPWRAP')return;
  tcpInit.push(id);add('raw-tcp-init');
  killAccepted=child.kill('SIGKILL');add('kill-owned-sender');
  process.nextTick(()=>{
   const symbol=Object.getOwnPropertySymbols(child).find(key=>key.description==='kChannelHandle');
   // 只读真实通道状态；不赋值、不伪造帧或句柄。
   partialObserved=Boolean(symbol&&child[symbol]?.buffering)&&largeFrames===0;
   if(!partialObserved){errors.push('未观察到真实半帧，不据此判运行时通过');return;}
   if(requestDisconnect){add('public-disconnect');child.disconnect();}
  });
 },destroy(id){if(tcpInit.includes(id)){tcpDestroy.push(id);add('raw-tcp-destroy');}}});
 hook.enable();
 child=spawn(process.execPath,[childPath,'partial',String(server.address().port),serialization],{serialization,stdio:['ignore',pipes?'pipe':'ignore',pipes?'pipe':'ignore','ipc']});
 child.stdout?.resume();child.stderr?.resume();
 child.on('error',e=>errors.push(e.code??String(e)));
 child.on('exit',()=>add('sender-exit'));
 child.on('disconnect',()=>{disconnectCount++;add('disconnect');});
 child.on('close',()=>{closeCount++;add('sender-close');});
 child.on('message',(frame,handle)=>{
  if(frame.type==='connected'){assert(peer);watching=true;child.send({begin:true});}
  if(frame.type==='large'){largeFrames++;handle?.destroy();}
 });
 try{
  await Promise.race([(async()=>{while(!(closeCount===1&&peerClosed&&tcpInit.length===1&&tcpDestroy.includes(tcpInit[0])))await delay(2);})(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('原五秒内半帧接收句柄真实释放、peer EOF、child close 必须成立')),5000);})]);
  clearTimeout(timer);await delay(30);
  assert(partialObserved);assert(killAccepted);assert.equal(largeFrames,0);
  assert.equal(closeCount,1);assert.equal(disconnectCount,1);assert.equal(peerEnded,true);assert.equal(peerClosed,true);
  assert.deepEqual(tcpDestroy,tcpInit);assert.deepEqual(errors,[]);
  assert.equal(child.channel,null);assert.equal(child.connected,false);
  assert.ok(!child.stdout||child.stdout.closed);assert.ok(!child.stderr||child.stderr.closed);
  add('receiver-still-alive-before-cleanup');
 }catch(e){status=partialObserved?'FAIL':'BLOCKED';error=String(e);}
 const snapshot={mode:'partial-raw-handle-eof',serialization,pipes,requestDisconnect,status,error,seconds:(performance.now()-started)/1000,events,tcpInit,tcpDestroy,partialObserved,killAccepted,largeFrames,closeCount,disconnectCount,peerEnded,peerClosed,errors,childExitCode:child.exitCode,childSignal:child.signalCode,childChannelNull:child.channel===null,receiverAliveBeforeCleanup:true};
 results.push(snapshot);watching=false;hook.disable();clearTimeout(timer);
 if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
 peer?.destroy();await new Promise(resolve=>server.close(resolve));
}
writeFileSync(output,JSON.stringify({node:process.execPath,version:process.version,parentSha256:hash(fileURLToPath(import.meta.url)),childSha256:hash(childPath),results},null,2),{flag:'wx'});
process.exitCode=results.some(row=>row.status!=='PASS')?1:0;

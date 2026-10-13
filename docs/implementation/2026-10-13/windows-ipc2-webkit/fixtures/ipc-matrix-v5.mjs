import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createConnection, createServer } from 'node:net';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const output=process.argv[2];
assert(output && !existsSync(output));
const childPath=fileURLToPath(new URL('./ipc-matrix-v4-child.mjs',import.meta.url));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const payloadHash=hash('x'.repeat(32768));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const modes=['unack-handle-eof','queued-handle-disconnect','socket-eof','early-disconnect','repeat-disconnect','buffered-fifo'];
const results=[];
for (const serialization of ['json','advanced']) for (const pipes of [false,true]) for (const mode of modes) {
  const root=mkdtempSync(join(tmpdir(),'av12-ipc-v2-'));
  const marker=join(root,'entry'), blocked=join(root,'control');
  const errors=[], events=[], frames=[], acknowledgements=[], sendResults=[], servers=[], sockets=[];
  let closeCount=0, exitSeen=false, allStreamsClosed=false, actionFinished=false, actionError, forcedCleanup=false;
  const started=performance.now();
  const add=name=>events.push({name,ms:Math.round(performance.now()-started)});
  const snapshot=()=>{
    const bytes=existsSync(blocked)?readFileSync(blocked):null;
    return {root,markerAbsent:!existsSync(marker),exitCode:child.exitCode,signalCode:child.signalCode,
      childConnected:child.connected,control:bytes?{path:blocked,bytes:bytes.length,sha256:hash(bytes),rawUTF8:bytes.toString('utf8')}:null};
  };
  const child=spawn(process.execPath,[childPath,mode,marker,blocked],{
    stdio:['ignore',pipes?'pipe':'ignore',pipes?'pipe':'ignore','ipc'],serialization,
    env:Object.fromEntries(['SystemRoot','WINDIR','TEMP','TMP'].filter(key=>process.env[key]).map(key=>[key,process.env[key]]))
  });
  child.on('error',error=>errors.push({code:error.code,message:error.message}));
  child.on('disconnect',()=>add('disconnect'));
  child.on('exit',()=>{exitSeen=true;add('exit');});
  for (const [name,stream] of [['stdout',child.stdout],['stderr',child.stderr]]) {
    stream?.resume();stream?.on('close',()=>add(name+':close'));
  }
  let resolveClose;
  const closed=new Promise(resolve=>{resolveClose=resolve;});
  child.on('close',()=>{
    closeCount++;allStreamsClosed=exitSeen&&(!child.stdout||child.stdout.closed)&&(!child.stderr||child.stderr.closed);
    add('close');resolveClose();
  });
  const newServer=async()=>{
    const server=createServer();servers.push(server);
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    return server;
  };
  const send=(index,handle,keepOpen)=>child.send({type:'handle',index},handle,{keepOpen},error=>sendResults.push({index,code:error?.code??null}));
  child.on('message',frame=>{
    if(frame.type==='payload'||frame.type==='last')frames.push(frame);
    if(frame.type==='handleAck')acknowledgements.push(frame.index);
    if(frame.type!=='ready')return;
    add('ready');
    (async()=>{
      if(mode==='unack-handle-eof') {
        while(!existsSync(blocked))await delay(2);
        assert.equal(readFileSync(blocked,'utf8'),'blocked-before-handle');
        const server=await newServer();send(0,server,true);
      } else if(mode==='queued-handle-disconnect') {
        const outgoing=[];
        for(let index=0;index<2;index++) {
          const server=await newServer();
          const accepted=new Promise(resolve=>server.once('connection',socket=>{sockets.push(socket);resolve(socket);}));
          const peer=createConnection({host:'127.0.0.1',port:server.address().port});sockets.push(peer);
          peer.on('error',error=>errors.push({code:error.code,message:error.message}));
          await new Promise((resolve,reject)=>{peer.once('connect',resolve);peer.once('error',reject);});
          await accepted;outgoing.push(peer);
        }
        send(0,outgoing[0],false);send(1,outgoing[1],false);child.disconnect();
      } else if(mode==='socket-eof') {
        const server=await newServer();
        const accepted=new Promise(resolve=>server.once('connection',socket=>{sockets.push(socket);resolve(socket);}));
        const peer=createConnection({host:'127.0.0.1',port:server.address().port});sockets.push(peer);
        peer.on('error',error=>errors.push({code:error.code,message:error.message}));
        await new Promise((resolve,reject)=>{peer.once('connect',resolve);peer.once('error',reject);});
        await accepted;
        send(0,peer,false);
      } else if(mode==='early-disconnect') {
        child.disconnect();
        while(!existsSync(blocked))await delay(2);
        assert.equal(readFileSync(blocked,'utf8'),'alive-after-disconnect');
        await delay(50);
        assert.equal(closeCount,0,'活着的子进程不能因 IPC disconnect 提前 close');
        assert.equal(child.exitCode,null,'确实观察到断开后仍存活');
      } else if(mode==='repeat-disconnect') {child.disconnect();child.disconnect();}
      actionFinished=true;
    })().catch(error=>{actionError=String(error);actionFinished=true;});
  });
  let timer;
  try {
    await Promise.race([closed,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('原五秒真实 close 期限')),5000);})]);
    clearTimeout(timer);await delay(30);
    assert.equal(actionFinished,true);assert.equal(actionError,undefined);
    assert.equal(closeCount,1);assert.equal(allStreamsClosed,true);assert.equal(child.exitCode,1);
    assert.equal(existsSync(marker),false,'未授权的真实入口仍未执行');
    if(mode==='repeat-disconnect')assert.deepEqual(errors.map(row=>row.code),['ERR_IPC_DISCONNECTED']);
    else assert.equal(errors.length,0,JSON.stringify(errors));
    assert(sendResults.every(row=>row.code===null||mode==='unack-handle-eof'&&row.code==='ERR_IPC_CHANNEL_CLOSED'));
    if(mode==='unack-handle-eof')assert.deepEqual(acknowledgements,[],'阻塞接收者直到 EOF 未 ACK');
    if(mode==='queued-handle-disconnect') {
      const journal=readFileSync(blocked,'utf8').trim().split('\n').map(line=>JSON.parse(line));
      const received=journal.filter(row=>row.phase==='received'), released=journal.filter(row=>row.phase==='closed');
      assert.deepEqual(received.map(row=>row.index),[0,1],'实际子进程收到两个句柄，顺序与发送一致');
      assert(received.every(row=>row.handleType==='Socket'&&row.nativeHandle===true),'收到真实原生 socket');
      assert.deepEqual(released.map(row=>row.index).sort(),[0,1],'两个真实原生 socket 均关闭');
      assert(released.every(row=>row.nativeHandle===false&&row.destroyed===true));
      assert.deepEqual(sendResults.map(row=>row.index).sort(),[0,1]);
      assert(sendResults.every(row=>row.code===null));
    }
    if(mode==='socket-eof')assert.deepEqual(acknowledgements,[0],'真实 socket 在 keepOpen=false 下交付');
    if(mode==='buffered-fifo') {
      assert.equal(frames.length,33);assert.equal(frames.at(-1).type,'last');
      for(let index=0;index<32;index++){assert.equal(frames[index].index,index);assert.equal(hash(frames[index].payload),payloadHash);}
    }
    results.push({observations:snapshot(),mode,serialization,pipes,status:'PASS',closeCount,allStreamsClosed,events,frames:frames.map(({type,index})=>({type,index})),acknowledgements,sendResults,errors,forcedCleanup});
  } catch(error) {
    clearTimeout(timer);
    if(child.exitCode===null&&child.signalCode===null){forcedCleanup=true;child.kill('SIGKILL');}
    results.push({observations:snapshot(),mode,serialization,pipes,status:'FAIL',error:String(error),actionError,closeCount,allStreamsClosed,events,acknowledgements,sendResults,errors,forcedCleanup});
  } finally {
    for(const socket of sockets)socket.destroy();
    for(const server of servers)await new Promise(resolve=>server.close(resolve));
  }
}
const record={node:process.version,executable:process.execPath,executableSHA256:hash(readFileSync(process.execPath)),platform:process.platform,deadlineMs:5000,parentSHA256:hash(readFileSync(fileURLToPath(import.meta.url))),childSHA256:hash(readFileSync(childPath)),results};
writeFileSync(output,JSON.stringify(record,null,2),{flag:'wx'});
console.log(JSON.stringify({cases:results.length,PASS:results.filter(row=>row.status==='PASS').length,FAIL:results.filter(row=>row.status==='FAIL').length,output}));
if(results.some(row=>row.status!=='PASS'))process.exitCode=1;

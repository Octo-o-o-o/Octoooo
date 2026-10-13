import {createConnection} from 'node:net';
const [mode,port,serialization]=process.argv.slice(2);
if(mode==='frames'){
 process.send({type:'complete',index:0},()=>process.send({type:'complete',index:1},()=>process.disconnect()));
}else{
 setInterval(()=>{},1000);
 const socket=createConnection({host:'127.0.0.1',port:Number(port)});
 socket.on('error',error=>{process.stderr.write(error.code+'\n');process.exitCode=1;});
 socket.once('connect',()=>{
  process.send({type:'connected'});
  process.once('message',()=>{
   // 真正写入 IPC 原生管道并转交原生 TCP；不赋值 pendingHandle 或伪造读取事件。
   // Windows libuv 在一次原生写入完整接收后才暴露句柄；因此写完整原生包，但 Node 帧只写前缀。
   const symbol=Object.getOwnPropertySymbols(process).find(key=>key.description==='kChannelHandle');
   const channel=process[symbol];
   const {WriteWrap}=process.binding('stream_wrap');
   const req=new WriteWrap();req.handle=channel;req.oncomplete=status=>{if(status!==0)process.stderr.write(String(status)+'\n');};
   const prefix=serialization==='json'?Buffer.from('{"cmd":"NODE_HANDLE","msg":'):Buffer.from([0,0,4,0,255]);
   req.buffer=prefix;
   const result=channel.writeBuffer(req,prefix,socket._handle);
   if(result!==0)throw Error('真实原生 IPC 写入失败 '+result);
  });
 });
}

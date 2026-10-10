import {createServer,type ServerResponse} from 'node:http';
import {test,expect} from 'vitest';
import {OpenCodeOwnedHttp} from '../apps/gateway/src/adapters/opencode-owned-http.js';

async function server(handle:(response:ServerResponse)=>void){
 let requests=0;const app=createServer((_request,response)=>{requests++;handle(response);});
 await new Promise<void>(resolve=>app.listen(0,'127.0.0.1',resolve));
 const address=app.address();if(!address||typeof address==='string')throw Error('No listener');
 return {port:address.port,count:()=>requests,close:()=>new Promise<void>(resolve=>{app.close(()=>resolve());app.closeAllConnections();})};
}
const signal=()=>new AbortController().signal;
function client(port:number,guard=()=>{}){return new OpenCodeOwnedHttp({port,authorization:()=> 'Basic '+Buffer.from('owned:ephemeral').toString('base64'),assertCurrent:guard});}
const prepare=(http:OpenCodeOwnedHttp)=>http.prepare('v2.session.permission.reply',{sessionID:'ses_owned',requestID:'per_owned'},{reply:'reject'});

test('UPGRADE.T06.963 real loopback dispatch admission denial sends zero requests and prepared command cannot replay',async()=>{
 const app=await server(response=>{response.writeHead(204);response.end();});
 try{const http=client(app.port),command=prepare(http);let consumed=0;
  await expect(http.send(command,signal(),()=>{throw Error('Permit stale');})).rejects.toMatchObject({outcome:'not_sent'});
  await new Promise(resolve=>setTimeout(resolve,30));expect(app.count()).toBe(0);
  expect(()=>http.send(command,signal(),()=>{consumed++;})).toThrow();
  const result=await http.send(prepare(http),signal(),()=>{consumed++;});expect(result).toEqual({ok:true,value:null});expect(consumed).toBe(1);expect(app.count()).toBe(1);
 }finally{await app.close();}
});
test('UPGRADE.T06.964 command ownership and runtime epoch are checked again at final send',async()=>{
 const app=await server(response=>response.end());
 try{let checks=0,consumed=0;const http=client(app.port,()=>{if(++checks===2)throw Error('Epoch changed');});
  expect(()=>client(app.port).send(prepare(http),signal(),()=>{})).toThrow();
  await expect(http.send(prepare(http),signal(),()=>{consumed++;})).rejects.toMatchObject({outcome:'not_sent'});
  await new Promise(resolve=>setTimeout(resolve,30));expect(consumed).toBe(0);expect(app.count()).toBe(0);
 }finally{await app.close();}
});
test('UPGRADE.T06.965 redirect, oversized body and disconnected acknowledgment remain unknown without retry',async()=>{
 for(const handler of [(r:ServerResponse)=>{r.writeHead(302,{location:'http://127.0.0.1:1/steal'});r.end();},(r:ServerResponse)=>r.end('x'.repeat(1024*1024+1)),(r:ServerResponse)=>r.destroy()]){
  const app=await server(handler);try{const http=client(app.port);let consumed=0;
   await expect(http.send(prepare(http),signal(),()=>{consumed++;})).rejects.toMatchObject({outcome:'unknown'});expect(consumed).toBe(1);expect(app.count()).toBe(1);
  }finally{await app.close();}
 }
});
test('UPGRADE.T06.966 aborted requests and stale response identity cannot report success',async()=>{
 const app=await server(response=>{response.writeHead(204);response.end();});
 try{let checks=0;const http=client(app.port,()=>{if(++checks===3)throw Error('Removed');});
  await expect(http.send(prepare(http),signal(),()=>{})).rejects.toMatchObject({outcome:'unknown'});
  const abort=new AbortController();abort.abort();const fresh=client(app.port);expect(()=>fresh.send(prepare(fresh),abort.signal,()=>{})).toThrow('aborted');expect(app.count()).toBe(1);
 }finally{await app.close();}
});

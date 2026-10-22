import {createServer, type IncomingHttpHeaders} from 'node:http';
import {request} from 'node:https';
import {checkServerIdentity} from 'node:tls';
import {createHash,timingSafeEqual} from 'node:crypto';
import type {Socket} from 'node:net';
import type {DesktopTls} from './desktop-tls.js';

/** Explicit loopback ingress for Serve. The fixed upstream retains both normal
 * certificate validation and the installation pin, including WebSocket upgrades.
 * No Tailscale identity header is treated as an Anyvia authorization. */
export async function startTailscaleTlsProxy(port:number,upstreamPort:number,tls:DesktopTls){
 if(!Number.isInteger(port)||port<1||port>65535||port===upstreamPort)throw Error('Tailscale 本机转接端口无效');
 const sockets=new Set<Socket>();
 const headers=(input:IncomingHttpHeaders,upgrade=false)=>{
  const result:IncomingHttpHeaders={...input,host:`127.0.0.1:${upstreamPort}`};
  for(const name of ['proxy-authorization','proxy-connection','tailscale-user-login','tailscale-user-name','tailscale-user-profile-pic'])delete result[name];
  if(!upgrade){for(const name of String(input.connection??'').split(',').map(v=>v.trim().toLowerCase()))if(name)delete result[name];delete result.connection;delete result.upgrade;}
  return result;
 };
 const options={hostname:'127.0.0.1',port:upstreamPort,ca:tls.cert,agent:false as const,minVersion:'TLSv1.2' as const,
  checkServerIdentity(host:string,peer:Parameters<typeof checkServerIdentity>[1]){
   const error=checkServerIdentity(host,peer);if(error)return error;
   return timingSafeEqual(createHash('sha256').update(peer.raw).digest(),Buffer.from(tls.sha256,'hex'))?undefined:Error('Upstream installation pin changed');
  }};
 const valid=(path:string|undefined)=>typeof path==='string'&&path.startsWith('/')&&!path.startsWith('//');
 const server=createServer((incoming,outgoing)=>{
  if(!valid(incoming.url)){outgoing.writeHead(400).end();return;}
  const upstream=request({...options,path:incoming.url,method:incoming.method,headers:headers(incoming.headers)},response=>{
   outgoing.writeHead(response.statusCode??502,response.headers);response.pipe(outgoing);
   response.on('error',()=>outgoing.destroy());
  });
  upstream.on('error',()=>{if(!outgoing.headersSent)outgoing.writeHead(502);outgoing.end();});
  incoming.on('aborted',()=>upstream.destroy());outgoing.on('close',()=>upstream.destroy());incoming.pipe(upstream);
 });
 server.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));});
 server.on('upgrade',(incoming,socket,head)=>{
  if(!valid(incoming.url)||incoming.headers.upgrade?.toLowerCase()!=='websocket'){socket.destroy();return;}
  const upstream=request({...options,path:incoming.url,method:'GET',headers:headers(incoming.headers,true)});
  upstream.on('upgrade',(response,remote,remoteHead)=>{
   sockets.add(remote);remote.on('close',()=>{sockets.delete(remote);socket.destroy();});socket.on('close',()=>remote.destroy());
   socket.write(`HTTP/1.1 101 Switching Protocols\r\n${response.rawHeaders.reduce((s,v,i)=>s+v+(i%2?'\r\n':': '),'')}\r\n`);
   if(remoteHead.length)socket.write(remoteHead);if(head.length)remote.write(head);socket.pipe(remote).pipe(socket);
   remote.on('error',()=>socket.destroy());socket.on('error',()=>remote.destroy());
  });
  upstream.on('response',response=>{response.resume();socket.destroy();});upstream.on('error',()=>socket.destroy());socket.on('close',()=>upstream.destroy());upstream.end();
 });
 await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.removeListener('error',reject);resolve();});});
 return {close:()=>new Promise<void>(resolve=>{for(const socket of sockets)socket.destroy();server.close(()=>resolve());})};
}

import { lookup } from 'node:dns/promises';
import { connect, type Socket } from 'node:net';
import { createServer, type IncomingMessage } from 'node:http';
import {lstat,realpath,chmod} from 'node:fs/promises';
import {dirname} from 'node:path';
import { publicRelayAddress } from './controlled-codex-relay.js';

/** Inspect only the public TLS ClientHello; subsequent TLS stays end-to-end.
 * No arbitrary SNI, missing SNI, or encrypted-client-hello routing is accepted.
 */
export function pairingClientHello(chunks:Buffer):'incomplete'|'valid'{
 let offset=0,handshake=Buffer.alloc(0);
 while(offset<chunks.length){
  if(chunks.length-offset<5)return 'incomplete';
  if(chunks[offset]!==22||chunks[offset+1]!==3)throw Error('Pairing requires TLS handshake');
  const size=chunks.readUInt16BE(offset+3);if(size===0||size>18432)throw Error('TLS record limit');
  if(chunks.length-offset-5<size)return 'incomplete';
  handshake=Buffer.concat([handshake,chunks.subarray(offset+5,offset+5+size)]);offset+=5+size;
  if(handshake.length<4)continue;
  const length=handshake.readUIntBE(1,3);if(handshake[0]!==1||length>65536)throw Error('Invalid client hello');
  if(handshake.length<length+4)continue;
  if(handshake.length!==length+4||offset!==chunks.length)throw Error('Unexpected early TLS payload');
  let pos=4;
  const take=(n:number)=>{if(!Number.isInteger(n)||n<0||pos+n>handshake.length)throw Error('Truncated client hello');const out=handshake.subarray(pos,pos+n);pos+=n;return out;};
  take(34);take(take(1)[0]!);const cipher=take(2).readUInt16BE();if(!cipher||cipher%2)throw Error('Invalid cipher list');take(cipher);take(take(1)[0]!);
  const extLength=take(2).readUInt16BE();if(pos+extLength!==handshake.length)throw Error('Invalid extensions');
  let hostname:string|null=null;const seen=new Set<number>();
  while(pos<handshake.length){const kind=take(2).readUInt16BE(),n=take(2).readUInt16BE(),value=take(n);if(seen.has(kind)||kind===0xfe0d)throw Error('Ambiguous or encrypted routing');seen.add(kind);
   if(kind===0){if(value.length<5||value.readUInt16BE()!==value.length-2||value[2]!==0||value.readUInt16BE(3)!==value.length-5||!value.subarray(5).equals(Buffer.from('auth.openai.com','ascii')))throw Error('Invalid server name');hostname='auth.openai.com';}
  }
  if(hostname!=='auth.openai.com')throw Error('Wrong authentication server name');return 'valid';
 }
 return 'incomplete';
}

/** Purpose is native app-server pairing only. The caller supplies the existing
 * captured PairTicket's synchronous business-transaction guard. This is an
 * explicit destination-domain boundary, never an HTTP-path authorization.
 */
export class ControlledPairingTunnel {
 readonly server=createServer((_req,res)=>{res.writeHead(403,{'Content-Length':'0',Connection:'close'});res.end();});
 private readonly sockets=new Set<Socket>();
 private closed=false;
 private requests=0;
 private readonly timer:ReturnType<typeof setTimeout>;
 constructor(private readonly withPairCurrent:(write:()=>void)=>void,signal:AbortSignal){
  this.server.maxConnections=2;this.server.headersTimeout=5000;this.server.requestTimeout=5000;
  this.server.on('clientError',(_error,socket)=>socket.destroy());
  this.server.on('upgrade',(_req,socket)=>socket.destroy());
  this.server.on('connect',(req,socket,head)=>{void this.tunnel(req,socket as Socket,head);});
  this.timer=setTimeout(()=>this.close(),120000);this.timer.unref();
  signal.addEventListener('abort',()=>this.close(),{once:true});if(signal.aborted)this.close();
 }
 async listen(path:string):Promise<void>{
  if(this.closed||process.platform!=='linux')throw Error('Pairing Unix relay requires Linux');const parent=dirname(path),st=await lstat(parent);
  if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)||st.uid!==process.getuid?.()||await realpath(parent)!==parent)throw Error('Pairing relay directory must be private');
  await new Promise<void>((resolve,reject)=>{this.server.once('error',reject);this.server.listen(path,()=>{this.server.off('error',reject);resolve();});});await chmod(path,0o600);
  if(this.closed)throw Error('Pairing ended during startup');
 }
 protected async destination():Promise<{address:string;port:number}>{
  const all=await lookup('auth.openai.com',{all:true,verbatim:true});if(!all.length||all.some(x=>!publicRelayAddress(x.address)))throw Error('Non-public auth endpoint');return {address:all[0]!.address,port:443};
 }
 private guarded(write:()=>void){if(this.closed)throw Error('Pairing phase ended');this.withPairCurrent(()=>{if(this.closed)throw Error('Pairing phase ended');write();});}
 private async tunnel(req:IncomingMessage,client:Socket,head:Buffer){
  let upstream:Socket|undefined;
  const stop=()=>{client.destroy();upstream?.destroy();this.sockets.delete(client);if(upstream)this.sockets.delete(upstream);};
  client.on('error',stop);client.on('close',stop);client.setTimeout(10000,stop);
  this.sockets.add(client);client.pause();
  try{
   const names=new Set<string>();for(let i=0;i<req.rawHeaders.length;i+=2){const name=req.rawHeaders[i]!.toLowerCase();if(names.has(name))throw Error('Duplicate proxy header');names.add(name);}
   if(req.url!=='auth.openai.com:443'||req.headers.host!=='auth.openai.com:443'||head.length!==0||this.requests>=32||this.sockets.size>2)throw Error('Pairing destination rejected');
   this.guarded(()=>{});this.requests++;
   this.guarded(()=>client.write('HTTP/1.1 200 Connection Established\r\n\r\n'));
   // Validate the actual public SNI before even opening a fixed-destination
   // upstream connection. CONNECT headers alone are not the TLS identity.
   const hello=await new Promise<Buffer>((resolve,reject)=>{
    let initial=Buffer.alloc(0);
    const cleanup=()=>{client.pause();client.off('data',data);client.off('close',closed);client.off('error',failed);};
    const failed=(error:Error)=>{cleanup();reject(error);};
    const closed=()=>failed(Error('Pairing client closed before TLS hello'));
    const data=(chunk:Buffer)=>{try{this.guarded(()=>{});initial=Buffer.concat([initial,chunk]);if(initial.length>65536)throw Error('Client hello limit');if(pairingClientHello(initial)==='incomplete')return;cleanup();resolve(initial);}catch(error){failed(error instanceof Error?error:Error('Invalid hello'));}};
    client.on('data',data);client.once('close',closed);client.once('error',failed);client.resume();
   });
   const target=await this.destination();this.guarded(()=>{});
   upstream=connect({host:target.address,port:target.port});this.sockets.add(upstream);upstream.setTimeout(10000,stop);upstream.on('error',stop);upstream.on('close',stop);
   await new Promise<void>((resolve,reject)=>{upstream!.once('connect',resolve);upstream!.once('error',reject);});
   let sent=hello.length,received=0;
   client.on('data',(data:Buffer)=>{try{
    sent+=data.length;if(sent>1024*1024)throw Error('Pairing outbound limit');
    this.guarded(()=>{if(!upstream!.write(data))client.pause();});
   }catch{stop();}});
   upstream.on('drain',()=>client.resume());
   upstream.on('data',(data:Buffer)=>{try{received+=data.length;if(received>2*1024*1024)throw Error('Pairing inbound limit');this.guarded(()=>{if(!client.write(data))upstream!.pause();});}catch{stop();}});
   client.on('drain',()=>upstream?.resume());
   this.guarded(()=>{if(upstream!.write(hello))client.resume();});
  }catch{stop();}
 }
 close(){if(this.closed)return;this.closed=true;clearTimeout(this.timer);for(const socket of this.sockets)socket.destroy();this.sockets.clear();this.server.closeAllConnections();this.server.close();}
 async closeAndWait(){if(!this.server.listening){this.close();return;}const done=new Promise<void>(resolve=>this.server.once('close',resolve));this.close();await done;}
}

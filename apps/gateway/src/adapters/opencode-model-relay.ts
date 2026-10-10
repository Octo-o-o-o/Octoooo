import {timingSafeEqual} from 'node:crypto';
import type {ProviderMediaWriter} from '../modules/shared/provider-media-encoding.js';
import { lookup } from 'node:dns/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { request, type RequestOptions } from 'node:https';
import { BlockList, isIP, type AddressInfo } from 'node:net';
import { lstat, chmod, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { TLSSocket } from 'node:tls';
import {assertOpenCodeModelTarget,inspectOpenCodeModelRequest,type OpenCodeModelTarget} from '../modules/shared/opencode-model-target.js';

const denied = new BlockList();
for(const [ip,prefix] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]] as const)denied.addSubnet(ip,prefix,'ipv4');
const v6Global = new BlockList();v6Global.addSubnet('2000::',3,'ipv6');
for(const [ip,prefix] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]] as const)denied.addSubnet(ip,prefix,'ipv6');
export function publicRelayAddress(ip:string):boolean {
 const version=isIP(ip);return version===4?!denied.check(ip,'ipv4'):version===6&&v6Global.check(ip,'ipv6')&&!denied.check(ip,'ipv6');
}
/** Linux Gateway owns this Unix HTTP endpoint; child namespace only mounts its
 * private directory. It is not a user-configurable forward proxy. No auth/body
 * logs, redirects, upgrades, retries, cookies, or arbitrary URL selection.
 */
export class OpenCodeModelRelay {
 private readonly server=createServer({maxHeaderSize:16384},(req,res)=>{void this.handle(req,res);});
 private readonly abort = new AbortController();
 private closed=false;
 private media:ProviderMediaWriter|undefined;
 bindMedia(writer:ProviderMediaWriter){if(this.media||this.active||this.accepted||this.closed)throw Error("Media writer binding unavailable");this.media=writer;}
 private inspectBody(body:Buffer){if(this.media)this.media.inspect(body,this.time());else inspectOpenCodeModelRequest(this.target,body,this.time());if(this.continuationPrompt!==undefined){const value=JSON.parse(body.toString()) as {messages?:Array<{role?:string;content?:unknown}>},last=value.messages?.at(-1);const content=typeof last?.content==="string"?last.content:Array.isArray(last?.content)&&last.content.every(part=>part&&typeof part==="object"&&(part as {type?:unknown}).type==="text"&&typeof (part as {text?:unknown}).text==="string")?last.content.map(part=>(part as {text:string}).text).join(""):null;if(last?.role!=="user"||content!==this.continuationPrompt)throw Error("Continuation model request differs from explicitly approved prompt");}}
 private highWater=0;
 private active=false;
 private accepted=false;
 private responseFinished=false;private requests=0;private continuationPrompt:string|undefined;
 /** Explicit new consumed Dispatch only; an interrupted/unknown prior request cannot be retried. */
 rearm(prompt:string){if(this.closed||this.active||!this.accepted||!this.responseFinished||this.requests>=32||typeof prompt!=="string"||!prompt.trim()||Buffer.byteLength(prompt)>16384)throw Error("Relay previous response is unresolved or continuation capacity exhausted");this.media?.dispose();this.media=undefined;this.continuationPrompt=prompt;this.accepted=false;this.responseFinished=false;}
 private readonly timer:ReturnType<typeof setTimeout>;
 constructor(private readonly target:OpenCodeModelTarget,private readonly credential:()=>string,
  private readonly authorizeWrite:(write:()=>void)=>void,private readonly assertScope:()=>void,private readonly signal:AbortSignal){
  assertOpenCodeModelTarget(target,this.time());
  this.server.maxConnections=2;this.server.requestTimeout=10000;this.server.headersTimeout=10000;this.server.keepAliveTimeout=1;
  this.server.on('clientError',(_error,socket)=>socket.destroy());
  this.server.on('upgrade',(_req,socket)=>socket.destroy());
  this.server.on('connect',(_req,socket)=>socket.destroy());
  signal.addEventListener('abort',this.cancel,{once:true});
  if(signal.aborted)this.cancel();
  this.timer=setTimeout(this.cancel,120000);this.timer.unref();
 }
 private readonly cancel=()=>{this.closed=true;this.media?.dispose();this.abort.abort();this.server.closeAllConnections();this.server.close();};
 async listen(path:string):Promise<void>{
  if(this.closed||process.platform!=='linux')throw new Error('Controlled Unix relay requires Linux');
  const directory=dirname(path);const parent=await lstat(directory);
  if(await realpath(directory)!==directory)throw new Error('Relay directory is not canonical');
  if(!parent.isDirectory()||parent.isSymbolicLink()||(parent.mode&0o077)!==0||parent.uid!==process.getuid?.())throw new Error('Relay directory is not private');
  await new Promise<void>((resolve,reject)=>{this.server.once('error',reject);this.server.listen(path,()=>{this.server.off('error',reject);resolve();});});
  await chmod(path,0o600);
  if(this.closed)throw new Error('Relay closed during startup');
 }
 /** Fixed pinned provider destination; test subclasses may provide a local TLS peer solely in
  * software fixtures. This is never selected from Owner/connector input. */
 private tcpPort:number|undefined;private localCredential:Buffer|undefined;
 bindLocalCredential(secret:string){if(this.server.listening||this.closed||this.localCredential||!/^[a-f0-9]{64}$/.test(secret))throw Error('Relay local credential binding invalid');this.localCredential=Buffer.from(secret);}

 async listenTcp():Promise<number>{
  if(this.closed||this.server.listening||!this.localCredential||process.platform!=='darwin')throw Error('Controlled Mac relay unavailable');
  await new Promise<void>((resolve,reject)=>{this.server.once('error',reject);this.server.listen(0,'127.0.0.1',()=>{this.server.off('error',reject);resolve();});});
  if(this.closed)throw Error('Relay closed during startup');
  this.tcpPort=(this.server.address() as AddressInfo).port;return this.tcpPort;
 }
 protected localAuthority():string{return '127.0.0.1:'+(this.tcpPort??46125);}
 protected async destination():Promise<RequestOptions>{
  const addresses=await lookup('api.anthropic.com',{all:true,verbatim:true});
  if(!addresses.length||addresses.some(a=>!publicRelayAddress(a.address)))throw new Error('Non-public provider address');
  const selected=addresses[0]!;
  return {hostname:'api.anthropic.com',port:443,servername:'api.anthropic.com',rejectUnauthorized:true,lookup:(_host,_options,done)=>done(null,selected.address,selected.family)};
 }
 private time():number{const time=Date.now();if(!Number.isSafeInteger(time)||time<0)throw Error('Invalid relay clock');this.highWater=Math.max(this.highWater,time);return this.highWater;}
 protected acceptsPath(path:string|undefined):boolean{return path==='/v1/messages';}
 private async handle(req:IncomingMessage,res:ServerResponse):Promise<void>{
  let upstream:ReturnType<typeof request>|undefined;
  let ownsActive=false;
  const finish=()=>upstream?.destroy();
  res.once('close',finish);
  try{
   if(this.closed||this.active||this.accepted||req.method!=='POST'||!this.acceptsPath(req.url)||req.headers.host!==this.localAuthority())throw new Error('Relay request denied');
   if(this.localCredential){const actual=Buffer.from(typeof req.headers['x-api-key']==='string'?req.headers['x-api-key']:'');if(actual.length!==this.localCredential.length||!timingSafeEqual(actual,this.localCredential))throw Error('Relay local authentication denied');}
   const names=new Set<string>();for(let i=0;i<req.rawHeaders.length;i+=2){const name=req.rawHeaders[i]!.toLowerCase();if(names.has(name))throw new Error('Duplicate header');names.add(name);}
   if(['transfer-encoding','upgrade','expect','proxy-authorization'].some(k=>names.has(k)))throw new Error('Unsupported framing');
   const length=req.headers['content-length'];if(typeof length!=='string'||!/^\d{1,8}$/.test(length)||Number(length)>1048576)throw new Error('Request limit');
   this.active=true;ownsActive=true;
   const chunks:Buffer[]=[];let bytes=0;
   for await(const chunk of req){if(this.closed)throw new Error('Relay closed');const part=Buffer.from(chunk as Uint8Array);bytes+=part.length;if(bytes>Number(length))throw new Error('Body limit');chunks.push(part);}
   if(bytes!==Number(length))throw new Error('Incomplete body');
   const body=Buffer.concat(chunks);this.assertScope();this.inspectBody(body);
   const destination=await this.destination();
   if(this.closed||res.destroyed||req.aborted)throw new Error('Relay closed');
   const key=this.credential();if(!key||key.length>4096||/[\r\n]/.test(key))throw Error('Provider credential unavailable');
   const headers:Record<string,string>={host:'api.anthropic.com','content-length':String(body.length),connection:'close','content-type':'application/json','anthropic-version':'2023-06-01','x-api-key':key};
   // No caller authentication, beta headers, geography, cookies or uncompiled API features are forwarded.
   upstream=request({...destination,path:'/v1/messages',method:'POST',headers,agent:false,signal:this.abort.signal});
   upstream.setTimeout(10000,()=>upstream!.destroy(new Error('Provider idle timeout')));
   const responsePromise=new Promise<IncomingMessage>((resolve,reject)=>{upstream!.once('response',resolve);upstream!.once('error',reject);});
   // Attach a rejection handler immediately while TLS is still pending.
   void responsePromise.catch(()=>{});
   await new Promise<void>((resolve,reject)=>{
    upstream!.once('error',reject);upstream!.once('socket',socket=>{
     const tls=socket as TLSSocket;
     tls.once('secureConnect',()=>{if(!tls.authorized)reject(new Error('TLS verification failed'));else resolve();});
    });
   });
   this.authorizeWrite(()=>{this.assertScope();this.inspectBody(body);if(this.closed||res.destroyed||req.aborted)throw new Error('Relay closed');this.media?.beforeWrite(body,this.time());this.accepted=true;this.requests++;upstream!.end(body);});
   const response=await responsePromise;
   const status=response.statusCode??502;if(status===101||(status>=300&&status<400))throw new Error('Redirect denied');
   let total=0;
   for await(const chunk of response){
    const part=Buffer.from(chunk as Uint8Array);total+=part.length;if(total>16*1024*1024)throw new Error('Response limit');
    let drained=true;
    this.authorizeWrite(()=>{this.assertScope();
     if(this.closed)throw new Error('Relay closed');
     if(!res.headersSent){res.statusCode=status;res.setHeader('Connection','close');res.setHeader('Content-Type',response.headers['content-type']??'application/octet-stream');}
     drained=res.write(part);
    });
    if(!drained)await new Promise<void>((resolve,reject)=>{const closed=()=>{res.off('drain',done);reject(new Error('Recipient closed'));};const done=()=>{res.off('close',closed);resolve();};res.once('drain',done);res.once('close',closed);});
   }
   this.authorizeWrite(()=>{this.assertScope();if(!res.headersSent)res.statusCode=status;res.end();this.responseFinished=status>=200&&status<300;});
  }catch{
   upstream?.destroy();
   if(!res.headersSent){res.writeHead(403,{'Content-Length':'0',Connection:'close'});res.end();}else res.destroy();
  }finally{if(ownsActive)this.active=false;res.off('close',finish);}
 }
 close():void{clearTimeout(this.timer);this.signal.removeEventListener('abort',this.cancel);this.cancel();}
}

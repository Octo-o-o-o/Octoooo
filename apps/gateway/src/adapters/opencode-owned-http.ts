import {request} from 'node:http';
import {isAbsolute} from 'node:path';
import type {Socket} from 'node:net';
import {parseOpenCodeSse,type OpenCodeSseFrame} from './opencode-sse.js';
import {operationRequest,operationResponse,type Operation} from './opencode-contract.js';
export type PreparedOpenCodeCommand=Readonly<{operation:Operation;method:string;path:string;body:string|undefined}>;
/** Owned private-loopback runtime only. Remote TLS/DNS registration is a separate
 * capability. HTTP acknowledgment never means that a tool or task completed. */
export class OpenCodeOwnedHttp {
 private commands=new WeakSet<PreparedOpenCodeCommand>();
 constructor(private runtime:({port:number;socketPath?:never}|{socketPath:string;port?:never})&{authorization():string;assertCurrent():void}){
  if(runtime.socketPath!==undefined){if(process.platform!=='linux'||!isAbsolute(runtime.socketPath)||Buffer.byteLength(runtime.socketPath)>100||runtime.socketPath.includes('\0'))throw Error('Invalid owned OpenCode Unix endpoint');}
  else if(!Number.isInteger(runtime.port)||runtime.port!<1024||runtime.port!>65535)throw Error('Invalid owned OpenCode port');
 }
 private endpoint(){return this.runtime.socketPath!==undefined?{socketPath:this.runtime.socketPath}:{host:'127.0.0.1',port:this.runtime.port};}
 private expectedPeer(socket:Socket){return this.runtime.socketPath!==undefined?socket.remoteAddress===undefined:socket.remoteAddress==='127.0.0.1';}
 prepare(operation:Operation,parameters:Record<string,string|number>,body:unknown):PreparedOpenCodeCommand{
  const value=operationRequest(operation,parameters,body);if(value.method==='GET')throw Error('Read operation is not an effect');this.commands.add(value);return value;
 }
 read(operation:Operation,parameters:Record<string,string|number>,signal:AbortSignal){const value=operationRequest(operation,parameters);if(value.method!=='GET'||(operation==='v2.session.events'||operation==='v2.event.subscribe'))throw Error('Not a bounded JSON read');return this.exchange(value,signal);}
 send(command:PreparedOpenCodeCommand,signal:AbortSignal,consume:()=>void){if(!this.commands.delete(command))throw Error('Prepared effect was not issued by this runtime or has been used');return this.exchange(command,signal,write=>{consume();write();});}
 sendAuthorized(command:PreparedOpenCodeCommand,signal:AbortSignal,authorizeWrite:(write:()=>void)=>void){
  if(!this.commands.delete(command))throw Error('Prepared effect was not issued by this runtime or has been used');return this.exchange(command,signal,authorizeWrite);
 }
 stream(operation:'v2.session.events'|'v2.event.subscribe',parameters:Record<string,string|number>,signal:AbortSignal){
  const command=operationRequest(operation,parameters);this.runtime.assertCurrent();if(signal.aborted)throw Error('OpenCode stream aborted');const authorization=this.runtime.authorization();if(!/^Basic [A-Za-z0-9+/=]+$/.test(authorization))throw Error('Owned runtime credential unavailable');
  return new Promise<{frames:AsyncIterable<OpenCodeSseFrame>;close():void}>((resolve,reject)=>{
   const req=request({...this.endpoint(),path:command.path,method:'GET',agent:false,headers:{authorization,accept:'text/event-stream'}},response=>{
    clearTimeout(timer);try{this.runtime.assertCurrent();if(signal.aborted||response.statusCode!==200||!this.expectedPeer(response.socket)||!/^text\/event-stream(?:;|$)/i.test(String(response.headers['content-type']??'')))throw Error('Native event stream invalid');
     const raw=parseOpenCodeSse(response,signal),runtime=this.runtime;const frames=(async function*(){try{for await(const frame of raw){runtime.assertCurrent();if(signal.aborted)throw Error('Native stream revoked');yield frame;}}finally{response.destroy();req.destroy();}})();resolve({frames,close(){response.destroy();req.destroy();}});
    }catch(error){response.destroy();req.destroy();reject(error);}
   });
   const abort=()=>req.destroy(Error('OpenCode stream aborted')),timer=setTimeout(()=>req.destroy(Error('OpenCode event handshake deadline')),15000);signal.addEventListener('abort',abort,{once:true});req.once('close',()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);});req.on('error',()=>reject(Error('OpenCode event transport unavailable')));
   req.once('socket',socket=>{const write=()=>{try{this.runtime.assertCurrent();if(signal.aborted||socket.destroyed||!this.expectedPeer(socket))throw Error('Native stream revoked');req.end();}catch(error){req.destroy();reject(error);}};if(socket.connecting)socket.once('connect',write);else write();});
  });
 }
 private exchange(command:PreparedOpenCodeCommand,signal:AbortSignal,authorizeWrite?:(write:()=>void)=>void){
  this.runtime.assertCurrent();if(signal.aborted)throw Error('OpenCode request aborted');const authorization=this.runtime.authorization();if(!/^Basic [A-Za-z0-9+/=]+$/.test(authorization))throw Error('Owned runtime credential unavailable');
  return new Promise<{ok:boolean;value:unknown}>((resolve,reject)=>{
   let req:ReturnType<typeof request>|undefined;let sent=false;
   const fail=(message:string)=>reject(Object.assign(Error(message),{outcome:sent?'unknown':'not_sent'}));
   const abort=()=>req?.destroy(Error('Aborted'));
   const timer=setTimeout(()=>req?.destroy(Error('Deadline exceeded')),15000);
   try{
    req=request({...this.endpoint(),path:command.path,method:command.method,agent:false,headers:{authorization,accept:'application/json',...(command.body===undefined?{}:{'content-type':'application/json','content-length':Buffer.byteLength(command.body)})}},response=>{
     if(!this.expectedPeer(response.socket)){response.destroy();fail('Unexpected owned runtime peer');return;}
     const status=response.statusCode??0;if(status>=300&&status<400){response.destroy();fail('OpenCode redirects are forbidden');return;}
     const chunks:Buffer[]=[];let bytes=0;response.on('data',(part:Buffer)=>{bytes+=part.length;if(bytes>1024*1024){response.destroy(Error('Response exceeds bound'));return;}chunks.push(part);});
     response.on('error',()=>fail('OpenCode response unavailable'));response.on('end',()=>{try{this.runtime.assertCurrent();if(signal.aborted)throw Error('Request no longer current');const body=Buffer.concat(chunks),value=body.length?JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(body)):null;resolve(operationResponse(command.operation,status,value));}catch{fail('OpenCode response identity or contract invalid');}});
    });
    req.on('error',()=>fail('Owned OpenCode connection failed'));req.once('close',()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);});signal.addEventListener('abort',abort,{once:true});
    // ClientRequest.end before connect would queue authorized bytes for a later socket.
    // Wait without flushing headers, then check authority immediately at the real write.
    req.once('socket',socket=>{
     const write=()=>{try{
      this.runtime.assertCurrent();if(signal.aborted||socket.destroyed||!this.expectedPeer(socket))throw Error('Request no longer current');
      let written=false,inside=true;const finalWrite=()=>{if(!inside||written)throw Error('Final native write closure is single synchronous use');written=true;sent=true;req!.end(command.body);};
      try{if(authorizeWrite)authorizeWrite(finalWrite);else finalWrite();}finally{inside=false;}
      if(!written)throw Error('Final native write was not authorized');
     }catch{req?.destroy();fail('OpenCode send admission rejected');}};
     if(socket.connecting)socket.once('connect',write);else write();
    });
   }catch{clearTimeout(timer);signal.removeEventListener('abort',abort);req?.destroy();fail('OpenCode send admission rejected');}
  });
 }
}

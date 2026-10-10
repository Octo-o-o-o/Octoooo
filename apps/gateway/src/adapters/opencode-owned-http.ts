import {request} from 'node:http';
import {operationRequest,operationResponse,type Operation} from './opencode-contract.js';
export type PreparedOpenCodeCommand=Readonly<{operation:Operation;method:string;path:string;body:string|undefined}>;
/** Owned private-loopback runtime only. Remote TLS/DNS registration is a separate
 * capability. HTTP acknowledgment never means that a tool or task completed. */
export class OpenCodeOwnedHttp {
 private commands=new WeakSet<PreparedOpenCodeCommand>();
 constructor(private runtime:{port:number;authorization():string;assertCurrent():void}){if(!Number.isInteger(runtime.port)||runtime.port<1024||runtime.port>65535)throw Error('Invalid owned OpenCode port');}
 prepare(operation:Operation,parameters:Record<string,string|number>,body:unknown):PreparedOpenCodeCommand{
  const value=operationRequest(operation,parameters,body);if(value.method==='GET')throw Error('Read operation is not an effect');this.commands.add(value);return value;
 }
 read(operation:Operation,parameters:Record<string,string|number>,signal:AbortSignal){const value=operationRequest(operation,parameters);if(value.method!=='GET'||operation==='v2.session.events')throw Error('Not a bounded JSON read');return this.exchange(value,signal);}
 send(command:PreparedOpenCodeCommand,signal:AbortSignal,consume:()=>void){if(!this.commands.delete(command))throw Error('Prepared effect was not issued by this runtime or has been used');return this.exchange(command,signal,consume);}
 private exchange(command:PreparedOpenCodeCommand,signal:AbortSignal,consume?:()=>void){
  this.runtime.assertCurrent();if(signal.aborted)throw Error('OpenCode request aborted');const authorization=this.runtime.authorization();if(!/^Basic [A-Za-z0-9+/=]+$/.test(authorization))throw Error('Owned runtime credential unavailable');
  return new Promise<{ok:boolean;value:unknown}>((resolve,reject)=>{
   let req:ReturnType<typeof request>|undefined;let sent=false;
   const fail=(message:string)=>reject(Object.assign(Error(message),{outcome:sent?'unknown':'not_sent'}));
   const abort=()=>req?.destroy(Error('Aborted'));
   const timer=setTimeout(()=>req?.destroy(Error('Deadline exceeded')),15000);
   try{
    req=request({host:'127.0.0.1',port:this.runtime.port,path:command.path,method:command.method,agent:false,headers:{authorization,accept:'application/json',...(command.body===undefined?{}:{'content-type':'application/json','content-length':Buffer.byteLength(command.body)})}},response=>{
     if(response.socket.remoteAddress!=='127.0.0.1'){response.destroy();fail('Unexpected owned runtime peer');return;}
     const status=response.statusCode??0;if(status>=300&&status<400){response.destroy();fail('OpenCode redirects are forbidden');return;}
     const chunks:Buffer[]=[];let bytes=0;response.on('data',(part:Buffer)=>{bytes+=part.length;if(bytes>1024*1024){response.destroy(Error('Response exceeds bound'));return;}chunks.push(part);});
     response.on('error',()=>fail('OpenCode response unavailable'));response.on('end',()=>{try{this.runtime.assertCurrent();if(signal.aborted)throw Error('Request no longer current');const body=Buffer.concat(chunks),value=body.length?JSON.parse(body.toString('utf8')):null;resolve(operationResponse(command.operation,status,value));}catch{fail('OpenCode response identity or contract invalid');}});
    });
    req.on('error',()=>fail('Owned OpenCode connection failed'));req.once('close',()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);});signal.addEventListener('abort',abort,{once:true});
    // No await between the exact current runtime/permit check and the final send.
    this.runtime.assertCurrent();if(signal.aborted)throw Error('Request no longer current');consume?.();sent=true;req.end(command.body);
   }catch{clearTimeout(timer);signal.removeEventListener('abort',abort);req?.destroy();fail('OpenCode send admission rejected');}
  });
 }
}

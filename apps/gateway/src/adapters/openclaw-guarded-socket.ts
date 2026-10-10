import {assertOpenClawSynchronous} from "../modules/shared/openclaw-sync-authority.js";
import WebSocket from "ws";
import {connect} from "node:net";
import {isAbsolute} from "node:path";

/** Wire primitive only: open is NOT authenticated and grants no task permission.
 * Its caller must validate protocol/device/boot identity and use sole Dispatch.
 * No automatic reconnect, resend, compression or application send queue. */
export class OpenClawGuardedSocket {
 private socket:WebSocket|null=null;
 private retired=false;
 private closePromise:Promise<void>|null=null;
 private finishClose:(()=>void)|null=null;
 private removeAbort:(()=>void)|null=null;
 constructor(private readonly endpoint:string,private readonly receive:(text:string)=>void,private readonly disconnected:()=>void,private readonly unixSocketPath?:string){
  if(unixSocketPath!==undefined&&(!isAbsolute(unixSocketPath)||process.platform!=="linux"||Buffer.byteLength(unixSocketPath)>100))throw Error("openclaw_unix_endpoint_rejected");
  const u=new URL(endpoint);
  if(u.username||u.password||u.search||u.hash||u.pathname!=="/"||!["ws:","wss:"].includes(u.protocol)||u.protocol==="ws:"&&!["127.0.0.1","[::1]"].includes(u.hostname))throw Error("openclaw_endpoint_rejected");
 }
 get bufferedBytes(){return this.socket?.bufferedAmount??0;}
 async open(signal:AbortSignal):Promise<void>{
  if(this.socket||this.retired||signal.aborted)throw Error("openclaw_transport_retired");
  const socket=new WebSocket(this.endpoint,{perMessageDeflate:false,maxPayload:1024*1024,handshakeTimeout:10000,followRedirects:false,...(this.unixSocketPath?{createConnection:()=>connect(this.unixSocketPath!)}:{})});
  this.socket=socket;
  this.closePromise=new Promise<void>(resolve=>{this.finishClose=resolve;});
  const abort=()=>{this.retired=true;socket.terminate();};
  signal.addEventListener("abort",abort,{once:true});this.removeAbort=()=>signal.removeEventListener("abort",abort);
  socket.on("close",()=>{this.retired=true;this.removeAbort?.();this.removeAbort=null;this.finishClose?.();this.finishClose=null;this.disconnected();});
  socket.on("message",(data,isBinary)=>{
   if(this.retired)return;
   if(isBinary){abort();return;}
   try{this.receive(data.toString());}catch{abort();}
  });
  // Always retain an error listener after open to avoid unhandled socket errors.
  socket.on("error",()=>{this.retired=true;socket.terminate();});
  await new Promise<void>((resolve,reject)=>{
   const cleanup=()=>{socket.off("open",opened);socket.off("error",failed);socket.off("close",closed);};
   const opened=()=>{cleanup();if(this.retired||signal.aborted){socket.terminate();reject(Error("openclaw_transport_retired"));}else resolve();};
   const failed=()=>{cleanup();reject(Error("openclaw_transport_failed"));};
   const closed=()=>{cleanup();reject(Error("openclaw_transport_closed"));};
   socket.once("open",opened);socket.once("error",failed);socket.once("close",closed);
  });
 }
 /** Serialize plain validated JSON BEFORE calling this method. Callback must be
  * synchronous and execute write exactly once inside current authority checks.
  * After write returns bytes may be buffered in the OS: classify unknown; no recall claim. */
 write(frame:string,authorizeWrite:(write:()=>void)=>void):void{
  if(typeof frame!=="string"||Buffer.byteLength(frame)>65536)throw Error("openclaw_frame_limit");
  let calls=0,active=true;
  const current=()=>{if(this.retired||!this.socket||this.socket.readyState!==WebSocket.OPEN)throw Error("openclaw_transport_retired");if(this.socket.bufferedAmount!==0)throw Error("openclaw_transport_backpressure");return this.socket;};
  current();
  try{
   const result:unknown=authorizeWrite(()=>{
    if(!active||++calls!==1)throw Error("openclaw_write_scope_invalid");
    const socket=current();
    // ws string + compression:false executes frame generation and socket.write
    // synchronously; no Blob/compressor queue is admitted by this transport.
    socket.send(frame,{binary:false,compress:false},error=>{if(error){this.retired=true;socket.terminate();}});
   });
   assertOpenClawSynchronous(result,"openclaw_async_authority_forbidden");
   if(calls!==1)throw Error("openclaw_write_not_authorized");
  }finally{active=false;}
 }
 async close():Promise<void>{
  this.retired=true;
  if(!this.socket)return;
  const socket=this.socket;
  if(socket.readyState===WebSocket.CLOSED)return;
  // Local close is not source task cancellation. Force our socket only, bounded.
  socket.terminate();
  await Promise.race([this.closePromise,new Promise<never>((_,reject)=>{const timer=setTimeout(()=>reject(Error("openclaw_transport_close_timeout")),5000);timer.unref?.();this.closePromise?.finally(()=>clearTimeout(timer));})]);
 }
}

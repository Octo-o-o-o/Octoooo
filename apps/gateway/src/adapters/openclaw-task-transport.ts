import {assertOpenClawSynchronous} from "../modules/shared/openclaw-sync-authority.js";
import {createHash,createPublicKey,randomUUID,sign} from "node:crypto";
import {Ajv} from "ajv";
import {buildDeviceAuthPayloadV3} from "@openclaw/gateway-client";
import {ArtifactsListParamsSchema,ArtifactsDownloadParamsSchema,ConnectParamsSchema,HelloOkSchema,RequestFrameSchema,ResponseFrameSchema,EventFrameSchema,ChatSendParamsSchema,ChatAbortParamsSchema,ChatHistoryParamsSchema,SessionsCreateParamsSchema,AgentWaitParamsSchema,ExecApprovalResolveParamsSchema,ExecApprovalGetParamsSchema,SessionsMessagesSubscribeParamsSchema} from "@openclaw/gateway-protocol/schema";
import {OpenClawGuardedSocket} from "./openclaw-guarded-socket.js";
const ajv=new Ajv({strict:false,allErrors:false});
const validateConnect=ajv.compile(ConnectParamsSchema),validateHello=ajv.compile(HelloOkSchema),validateRequest=ajv.compile(RequestFrameSchema),validateResponse=ajv.compile(ResponseFrameSchema),validateEvent=ajv.compile(EventFrameSchema);
const emptyParams=ajv.compile({type:"object",properties:{},additionalProperties:false});
const paramsValidators=new Map<string,ReturnType<typeof ajv.compile>>([["artifacts.list",ajv.compile(ArtifactsListParamsSchema)],["artifacts.download",ajv.compile(ArtifactsDownloadParamsSchema)],["health",emptyParams],["sessions.messages.subscribe",ajv.compile(SessionsMessagesSubscribeParamsSchema)],["chat.send",ajv.compile(ChatSendParamsSchema)],["chat.abort",ajv.compile(ChatAbortParamsSchema)],["chat.history",ajv.compile(ChatHistoryParamsSchema)],["sessions.create",ajv.compile(SessionsCreateParamsSchema)],["agent.wait",ajv.compile(AgentWaitParamsSchema)],["exec.approval.resolve",ajv.compile(ExecApprovalResolveParamsSchema)],["exec.approval.get",ajv.compile(ExecApprovalGetParamsSchema)]]);
type Json=Record<string,unknown>;
export class OpenClawSourceRejection extends Error {
 readonly sourceCode:string|null;readonly sourceMessage:string|null;
 constructor(value:unknown){super("openclaw_source_rejected");const e=value&&typeof value==="object"?value as Json:{};this.sourceCode=typeof e.code==="string"?e.code.slice(0,128):null;this.sourceMessage=typeof e.message==="string"?e.message.slice(0,4096):null;}
}

export interface OpenClawTaskIdentity {deviceId:string;privateKeyPem:string;publicKeyPem:string}
export interface OpenClawTaskTransportOptions {/** Trusted host assembly only; never Owner JSON. */ unixSocketPath?:string;url:string;token:string;identity:OpenClawTaskIdentity;scopes:readonly ("operator.read"|"operator.write"|"operator.approvals")[];expectedVersion:"2026.9.9";assertProfileCurrent:()=>void;event:(event:Json)=>void;gap:(expected:number,received:number)=>void;closed:()=>void}
interface Pending {resolve:(value:unknown)=>void;reject:(error:Error)=>void;timer:ReturnType<typeof setTimeout>;accepted?:(value:unknown)=>void;expectFinal:boolean}
/** No reconnect or retry. Durable intents and source acceptance live outside transport. */
export class OpenClawTaskTransport {
 private readonly wire:OpenClawGuardedSocket;
 private readonly pending=new Map<string,Pending>();
 private readonly options:OpenClawTaskTransportOptions;
 private hello:Json|null=null;private sequence:number|null=null;private challenged=false;private stopped=false;private closureFailure:Error|null=null;
 private readyResolve:(()=>void)|null=null;private readyReject:((error:Error)=>void)|null=null;
 constructor(options:OpenClawTaskTransportOptions){
  if(!options.scopes.length||!options.scopes.includes("operator.read")||new Set(options.scopes).size!==options.scopes.length||options.scopes.some(x=>!["operator.read","operator.write","operator.approvals"].includes(x)))throw Error("openclaw_scope_rejected");
  if(options.expectedVersion!=="2026.9.9"||!options.token||Buffer.byteLength(options.token)>4096||/[\r\n\0]/.test(options.token))throw Error("openclaw_profile_rejected");
  const key=createPublicKey(options.identity.publicKeyPem);const raw=key.export({format:"der",type:"spki"}).subarray(-32);
  if(key.asymmetricKeyType!=="ed25519"||createHash("sha256").update(raw).digest("hex")!==options.identity.deviceId)throw Error("openclaw_device_rejected");
  this.options={...options,scopes:Object.freeze([...options.scopes]),identity:Object.freeze({...options.identity})};
  this.wire=new OpenClawGuardedSocket(options.url,text=>this.receive(text),()=>this.retire(Error("openclaw_disconnected")),options.unixSocketPath);
 }
 async connect(signal:AbortSignal):Promise<void>{
  if(this.stopped||this.readyResolve||this.hello)throw Error("openclaw_connection_retired");
  assertOpenClawSynchronous(this.options.assertProfileCurrent(),"openclaw_async_profile_forbidden");
  const ready=new Promise<void>((resolve,reject)=>{this.readyResolve=resolve;this.readyReject=reject;});
  // Attach rejection handler before socket open can fail.
  void ready.catch(()=>{});
  const timeout=setTimeout(()=>{this.retire(Error("openclaw_handshake_timeout"));void this.wire.close().catch(()=>{});},15000);
  try{await this.wire.open(signal);await ready;}catch(error){this.retire(Error("openclaw_handshake_failed"));await this.wire.close();throw error;}finally{clearTimeout(timeout);}
 }
 private retire(error:Error):void{
  if(this.stopped)return;this.stopped=true;this.hello=null;
  this.readyReject?.(error);this.readyResolve=null;this.readyReject=null;
  for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(error);}this.pending.clear();try{this.options.closed();}catch{this.closureFailure=Error("openclaw_source_close_callback_failed");}
 }
 private receive(text:string):void{
  if(this.stopped)return;const frame:unknown=JSON.parse(text);
  if(!frame||typeof frame!=="object"||Array.isArray(frame))throw Error("openclaw_frame_invalid");
  const value=frame as Json;
  if(value.type==="event"){
   if(!validateEvent(value))throw Error("openclaw_event_invalid");
   if(value.event==="connect.challenge"){
    if(this.challenged||this.hello)throw Error("openclaw_challenge_replaced");this.challenged=true;
    const payload=value.payload as Json;if(!payload||typeof payload.nonce!=="string"||!payload.nonce||payload.nonce.length>1024||!Number.isSafeInteger(payload.ts)||(payload.ts as number)<0)throw Error("openclaw_challenge_invalid");
    this.handshake(payload.nonce,payload.ts as number);return;
   }
   if(!this.hello)throw Error("openclaw_event_before_authentication");
   assertOpenClawSynchronous(this.options.assertProfileCurrent(),"openclaw_async_profile_forbidden");
   if(typeof value.seq==="number"){
    if(!Number.isSafeInteger(value.seq)||value.seq<0)throw Error("openclaw_sequence_invalid");
    if(this.sequence!==null&&value.seq<=this.sequence)return;
    if(this.sequence!==null&&value.seq!==this.sequence+1)this.options.gap(this.sequence+1,value.seq);
    this.sequence=value.seq;
   }
   this.options.event(structuredClone(value));return;
  }
  if(value.type!=="res"||!validateResponse(value)||typeof value.id!=="string")throw Error("openclaw_response_invalid");
  const pending=this.pending.get(value.id);if(!pending)return;
  if(value.ok===true&&pending.expectFinal&&(value.payload as Json|undefined)?.status==="accepted"){pending.accepted?.(structuredClone(value.payload));return;}
  this.pending.delete(value.id);clearTimeout(pending.timer);
  if(value.ok!==true){pending.reject(new OpenClawSourceRejection(value.error));return;}
  pending.resolve(structuredClone(value.payload));
 }
 private handshake(nonce:string,signedAt:number):void{
  const o=this.options,client={id:"cli",displayName:"Anyvia controlled connection",version:"0.1.0",platform:process.platform,mode:"cli"};
  const raw=createPublicKey(o.identity.publicKeyPem).export({format:"der",type:"spki"}).subarray(-32);
  const payload=buildDeviceAuthPayloadV3({deviceId:o.identity.deviceId,clientId:"cli",clientMode:"cli",role:"operator",scopes:[...o.scopes],signedAtMs:signedAt,token:o.token,nonce,platform:process.platform});
  const params={minProtocol:4,maxProtocol:4,client,role:"operator",scopes:[...o.scopes],auth:{token:o.token},device:{id:o.identity.deviceId,publicKey:raw.toString("base64url"),signature:sign(null,Buffer.from(payload),o.identity.privateKeyPem).toString("base64url"),signedAt,nonce}};
  if(!validateConnect(params))throw Error("openclaw_connect_shape");
  void this.send("connect",params,write=>{assertOpenClawSynchronous(o.assertProfileCurrent(),"openclaw_async_profile_forbidden");write();},false).then(value=>{
   if(this.stopped||!validateHello(value))throw Error("openclaw_hello_invalid");
   const h=value as unknown as Json,a=h.auth as Json,s=h.server as Json;
   if(h.protocol!==4||s.version!==o.expectedVersion||typeof s.bootId!=="string"||!s.bootId||typeof s.connId!=="string"||!s.connId||a?.role!=="operator"||!Array.isArray(a.scopes)||JSON.stringify([...a.scopes].sort())!==JSON.stringify([...o.scopes].sort()))throw Error("openclaw_hello_binding_changed");
   assertOpenClawSynchronous(o.assertProfileCurrent(),"openclaw_async_profile_forbidden");this.hello=structuredClone(h);this.readyResolve?.();this.readyResolve=null;this.readyReject=null;
  }).catch(()=>{this.retire(Error("openclaw_handshake_rejected"));void this.wire.close().catch(()=>{});});
 }
 metadata():Readonly<{bootId:string;connectionId:string;deviceId:string}>{if(!this.hello||this.stopped)throw Error("openclaw_not_authenticated");assertOpenClawSynchronous(this.options.assertProfileCurrent(),"openclaw_async_profile_forbidden");const server=this.hello.server as Json;return Object.freeze({bootId:server.bootId as string,connectionId:server.connId as string,deviceId:this.options.identity.deviceId});}
 supports(method:string):boolean{this.metadata();return Array.isArray((this.hello!.features as Json).methods)&&((this.hello!.features as Json).methods as unknown[]).includes(method);}
 request(method:string,params:unknown,authorizeWrite:(write:()=>void)=>void,options?:{expectFinal?:boolean;accepted?:(value:unknown)=>void}):Promise<unknown>{
  this.metadata();if(!Array.isArray((this.hello!.features as Json).methods)||!((this.hello!.features as Json).methods as unknown[]).includes(method))throw Error("openclaw_method_unavailable");if(!["artifacts.list","artifacts.download","health","sessions.create","chat.history","chat.send","chat.abort","agent.wait","sessions.messages.subscribe","exec.approval.get","exec.approval.resolve"].includes(method))throw Error("openclaw_method_rejected");if(["sessions.create","chat.send","chat.abort"].includes(method)&&!this.options.scopes.includes("operator.write")||method.startsWith("exec.approval.")&&!this.options.scopes.includes("operator.approvals"))throw Error("openclaw_scope_rejected");const validator=paramsValidators.get(method);if(!validator||!validator(params))throw Error("openclaw_method_params_invalid");return this.send(method,params,write=>{this.metadata();return authorizeWrite(write);},options?.expectFinal??false,options?.accepted);
 }
 private send(method:string,params:unknown,authorizeWrite:(write:()=>void)=>void,expectFinal:boolean,accepted?:(value:unknown)=>void):Promise<unknown>{
  if(this.stopped||this.pending.size>=32)throw Error("openclaw_pending_limit");
  const id=randomUUID(),frame={type:"req",id,method,params};if(!validateRequest(frame))throw Error("openclaw_request_invalid");
  const text=JSON.stringify(frame);if(this.hello&&Buffer.byteLength(text)>Math.min(65536,(this.hello.policy as Json).maxPayload as number))throw Error("openclaw_frame_limit");
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{this.pending.delete(id);reject(Error("openclaw_request_unknown_timeout"));},15000);
   this.pending.set(id,{resolve,reject,timer,expectFinal,...(accepted ? {accepted} : {})});
   try{this.wire.write(text,authorizeWrite);}catch(error){clearTimeout(timer);this.pending.delete(id);reject(error instanceof Error?error:Error("openclaw_write_rejected"));}
  });
 }
 async close():Promise<void>{this.retire(Error("openclaw_connection_closed"));await this.wire.close();if(this.closureFailure)throw this.closureFailure;}
}

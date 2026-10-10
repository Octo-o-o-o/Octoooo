import {Ajv} from "ajv";
import {ArtifactsListResultSchema,ArtifactsDownloadResultSchema} from "@openclaw/gateway-protocol/schema";
import {createHash} from "node:crypto";
import {assertOpenClawSynchronous} from "../modules/shared/openclaw-sync-authority.js";
import {isDeepStrictEqual} from "node:util";
import type {OpenClawExecutionBinding,OpenClawInvocationPayload,OpenClawInvocationRecord,OpenClawInvocationRuntime} from "../modules/shared/openclaw-invocation-types.js";
import type {OpenClawTaskTransport} from "./openclaw-task-transport.js";
const artifactAjv=new Ajv({strict:false}),validateArtifactList=artifactAjv.compile(ArtifactsListResultSchema),validateArtifactDownload=artifactAjv.compile(ArtifactsDownloadResultSchema);
type Observation=NonNullable<OpenClawInvocationRecord["observation"]>;
export interface OpenClawOwnedScope {
 /** Issued only by the configured host implementation, never from Owner JSON. */
 binding:OpenClawExecutionBinding;transport:OpenClawTaskTransport;
 /** Trusted owned configuration only; never supplied by an Owner request. */
 textCommandsDenied?:true;
 assertCurrent(time:number):void;
 close():Promise<void>;
}
interface Active {payload:OpenClawInvocationPayload;binding:OpenClawExecutionBinding;observation:Observation;stopped:boolean;superseded:boolean;done:Promise<void>}
const equal=(a:unknown,b:unknown)=>isDeepStrictEqual(a,b);
const object=(value:unknown):Record<string,unknown>=>{if(!value||typeof value!=="object"||Array.isArray(value))throw Error("openclaw_native_shape");return value as Record<string,unknown>;};
/** Receives already-consumed durable intents. It never creates a Grant or retries.
 * One owned scope per registration; a missing real host implementation stays unavailable. */
export class OpenClawInvocationRuntimeAdapter implements OpenClawInvocationRuntime {
 private scopes=new Map<string,OpenClawOwnedScope>();private active=new Map<string,Active>();private disposed=false;private closing=new Map<string,{connectionId:string;done:Promise<void>}>();
 constructor(private readonly observed:(binding:OpenClawExecutionBinding,id:string,observation:Observation)=>void){}
 attach(scope:OpenClawOwnedScope):void {const b=scope.binding;if(this.disposed||this.scopes.has(b.connectionId)||this.closing.has(JSON.stringify([b.connectionId,b.instanceEpoch])))throw Error("openclaw_scope_already_attached");this.checkSource(scope);this.scopes.set(b.connectionId,scope);}
 private checkSource(scope:OpenClawOwnedScope){const m=scope.transport.metadata(),b=scope.binding;if(m.bootId!==b.bootId||m.connectionId!==b.socketConnectionId||m.deviceId!==b.deviceId)throw Error("openclaw_native_instance_changed");}
 private scope(binding:OpenClawExecutionBinding){const s=this.scopes.get(binding.connectionId);if(this.disposed||!s||!equal(s.binding,binding))throw Error("openclaw_scope_unavailable");this.checkSource(s);return s;}
 binding(spaceId:string,connectionId:string){const scope=this.scopes.get(connectionId);if(this.disposed||!scope||scope.binding.spaceId!==spaceId)throw Error("openclaw_scope_unavailable");this.checkSource(scope);return structuredClone(scope.binding);}
 assertBinding(binding:OpenClawExecutionBinding,time:number){const result:unknown=this.scope(binding).assertCurrent(time);assertOpenClawSynchronous(result,"openclaw_async_scope_forbidden");}
 begin(binding:OpenClawExecutionBinding,id:string,payload:OpenClawInvocationPayload,authorizeWrite:(write:()=>void)=>void):void {
 const scope=this.scope(binding);if(this.active.has(id)||this.active.size>=128||[...this.active.entries()].some(([key,a])=>a.binding.connectionId===binding.connectionId&&!a.stopped&&!a.superseded&&key!==payload.continuation?.previousInvocationId))throw Error("openclaw_unresolved_intent");
 if(payload.operation!=="openclaw_prompt_v1"||payload.maxRequests!==1||payload.idempotencyKey!==id||payload.requestedSessionKey!==(payload.continuation?.sessionKey??`agent:${binding.agentId}:anyvia-${id}`))throw Error("openclaw_payload_changed");
 const previous=payload.continuation?this.active.get(payload.continuation.previousInvocationId):undefined;if(payload.continuation&&(!previous||previous.superseded||previous.stopped||previous.observation.sessionId!==payload.continuation.sessionId||!equal(previous.binding,binding)))throw Error("Original OpenClaw session unavailable");
 const active:Active={payload:structuredClone(payload),binding:structuredClone(binding),observation:{sessionId:null,runId:null,admission:"unknown",execution:"unknown"},stopped:false,superseded:false,done:Promise.resolve()};this.active.set(id,active);
 const guarded=(write:()=>void)=>{if(active.stopped)throw Error("openclaw_intent_stopped");this.scope(binding);return authorizeWrite(write);};
 active.done=this.execute(scope,id,payload,active,guarded).catch(()=>{/* Only unknown. No resend, settlement or synthetic source cancellation. */});
 }
 private async execute(scope:OpenClawOwnedScope,id:string,p:OpenClawInvocationPayload,a:Active,guard:(write:()=>void)=>void){
 const b=a.binding,t=scope.transport;
 let sessionId:string,expectedLeafEntryId:string|null=null;
 if(p.continuation){const checkpoint=await this.continuationCheckpoint(b,p.continuation.previousInvocationId,guard,AbortSignal.timeout(10000));if(!equal(checkpoint,p.continuation.checkpoint))throw Error("Original OpenClaw checkpoint changed");const previous=this.active.get(p.continuation.previousInvocationId)!;previous.superseded=true;sessionId=p.continuation.sessionId;expectedLeafEntryId=checkpoint.leafEntryId;a.observation.sessionId=sessionId;this.observed(b,id,structuredClone(a.observation));}
 else{
 const created=object(await t.request("sessions.create",{key:p.requestedSessionKey,idempotencyKey:id,agentId:b.agentId,model:`${b.target.provider}/${b.target.model}`,agentRuntime:b.target.runtimeId,permissionMode:"read-only"},guard));
 if(a.stopped)throw Error("openclaw_intent_stopped");this.scope(b);
 const resolved=object(created.resolved);if(created.ok!==true||created.key!==p.requestedSessionKey||created.runStarted!==false||typeof created.sessionId!=="string"||!created.sessionId||resolved.modelProvider!==b.target.provider||resolved.model!==b.target.model)throw Error("openclaw_created_target_changed");
 a.observation.sessionId=created.sessionId;this.observed(b,id,structuredClone(a.observation));
 // Native sessionId selector is valid only together with messageId, not page/offset.
 // Pin the actual response identity below; do not invent a transcript/message selector.
 const history=object(await t.request("chat.history",{sessionKey:p.requestedSessionKey,agentId:b.agentId,limit:1,maxBytes:16384},guard)),info=object(history.sessionInfo);
 if(history.sessionId!==created.sessionId||history.sessionKey!==p.requestedSessionKey||!Array.isArray(history.messages)||history.messages.length!==0||info.agentId!==b.agentId||info.modelProvider!==b.target.provider||info.model!==b.target.model||object(info.agentRuntime).id!==b.target.runtimeId||info.permissionModePending!==false||info.hasActiveRun!==false||info.activeLeafEntryId!==null)throw Error("openclaw_session_snapshot_changed");
 sessionId=created.sessionId;
 }
 // Config/model/recipient enforcement is additionally the host scope's final guard.
 // Source read-only permission alone is NOT proof of filesystem/network confinement.
 const response=object(await t.request("chat.send",{sessionKey:p.requestedSessionKey,sessionId,agentId:b.agentId,message:p.prompt,idempotencyKey:p.idempotencyKey,deliver:false,...(scope.textCommandsDenied===true?{}:{suppressCommandInterpretation:true}),expectedLeafEntryId,expectedPermissionMode:"read-only"},guard));
 if(a.stopped)throw Error("openclaw_intent_stopped");this.scope(b);
 if(p.continuation&&response.runId===this.active.get(p.continuation.previousInvocationId)?.observation.runId)throw Error("openclaw_continuation_reused_run");
 if(response.status!=="started"||typeof response.runId!=="string"||!response.runId||response.runId.length>256)throw Error("openclaw_admission_unknown");
 a.observation={sessionId,runId:response.runId,admission:"native_started",execution:"unknown"};this.observed(b,id,structuredClone(a.observation));
 }
 async artifacts(binding:OpenClawExecutionBinding,id:string,authorizeRead:(write:()=>void)=>void,signal:AbortSignal){
  const scope=this.scope(binding),active=this.active.get(id);if(!active||active.stopped||!equal(active.binding,binding)||!active.observation.sessionId||!active.observation.runId)throw Error("openclaw_artifact_source_unavailable");
  if(!scope.transport.supports("artifacts.list")||!scope.transport.supports("artifacts.download"))return [];
  const params={sessionKey:active.payload.requestedSessionKey,agentId:binding.agentId,runId:active.observation.runId,messageRole:"assistant"},files:Array<{artifactId:string;fileName:string;mimeType:string;bytes:Uint8Array;runId:string}>=[];let cursor:string|undefined,total=0;
  const guard=(write:()=>void)=>{signal.throwIfAborted();this.scope(binding);if(active.stopped||!equal(active.binding,binding))throw Error("openclaw_artifact_source_changed");authorizeRead(write);};
  try{for(let page=0;page<25;page++){const raw=await scope.transport.request("artifacts.list",{...params,limit:4,...(cursor?{cursor}:{})},guard);guard(()=>{});if(!validateArtifactList(raw))throw Error("openclaw_artifact_list_invalid");const list=raw as {artifacts:Array<{id:string;title:string;sessionKey?:string;runId?:string;mimeType?:string;sizeBytes?:number;download:{mode:string}}>;nextCursor?:string;omittedOversized?:boolean};
   for(const a of list.artifacts){if(a.sessionKey!==params.sessionKey||a.runId!==params.runId)throw Error("openclaw_artifact_source_substitution");if(a.download.mode!=="bytes")continue;if(!a.mimeType||!Number.isSafeInteger(a.sizeBytes)||a.sizeBytes!<1||a.sizeBytes!>3*1024*1024||/[\\/]/.test(a.title)||[...a.title].some(c=>c.charCodeAt(0)<32)||Buffer.byteLength(a.title)>512)throw Error("openclaw_artifact_metadata_invalid");const downloaded=await scope.transport.request("artifacts.download",{...params,artifactId:a.id},guard);guard(()=>{});if(!validateArtifactDownload(downloaded))throw Error("openclaw_artifact_download_invalid");const d=downloaded as {artifact:typeof a;encoding?:string;data?:string};if(!equal(d.artifact,a)||d.encoding!=="base64"||typeof d.data!=="string"||d.data.length>4*1024*1024)throw Error("openclaw_artifact_receipt_changed");const bytes=Buffer.from(d.data,"base64");if(bytes.length!==a.sizeBytes||bytes.toString("base64")!==d.data){bytes.fill(0);throw Error("openclaw_artifact_bytes_invalid");}total+=bytes.length;if(total>32*1024*1024){bytes.fill(0);throw Error("openclaw_artifact_bytes_limit");}files.push({artifactId:a.id,fileName:a.title,mimeType:a.mimeType,bytes,runId:params.runId});}
   if(!list.nextCursor)return files;if(list.nextCursor===cursor)throw Error("openclaw_artifact_cursor_stalled");cursor=list.nextCursor;
  }throw Error("openclaw_artifact_page_limit");}catch(error){for(const f of files)f.bytes.fill(0);throw error;}
 }
 async continuationCheckpoint(binding:OpenClawExecutionBinding,id:string,authorizeRead:(write:()=>void)=>void,signal:AbortSignal){
  const scope=this.scope(binding),active=this.active.get(id);if(!active||active.stopped||active.superseded||!equal(active.binding,binding)||!active.observation.sessionId||active.observation.admission!=="native_started")throw Error("Original OpenClaw native admission unavailable");signal.throwIfAborted();
  const raw=object(await scope.transport.request("chat.history",{sessionKey:active.payload.requestedSessionKey,agentId:binding.agentId,limit:1,maxBytes:16384},write=>{signal.throwIfAborted();this.scope(binding);authorizeRead(write);})),info=object(raw.sessionInfo);signal.throwIfAborted();this.scope(binding);
  if(raw.sessionId!==active.observation.sessionId||raw.sessionKey!==active.payload.requestedSessionKey||info.sessionId!==active.observation.sessionId||info.agentId!==binding.agentId||info.modelProvider!==binding.target.provider||info.model!==binding.target.model||object(info.agentRuntime).id!==binding.target.runtimeId||info.permissionModePending!==false||info.hasActiveRun!==false||typeof info.activeLeafEntryId!=="string"||!info.activeLeafEntryId||info.activeLeafEntryId.length>256||!Number.isSafeInteger(info.updatedAt)||!Number.isSafeInteger(raw.totalMessages)||(raw.totalMessages as number)<1||active.superseded||active.stopped)throw Error("Original OpenClaw native session is not an idle verified checkpoint");
  return {leafEntryId:info.activeLeafEntryId,headDigest:createHash("sha256").update(JSON.stringify([raw.sessionId,info.updatedAt,info.activeLeafEntryId,raw.totalMessages,binding.target])).digest("hex"),messageCount:raw.totalMessages as number};
 }
 async history(binding:OpenClawExecutionBinding,id:string,offset:number,authorizeRead:(write:()=>void)=>void,signal:AbortSignal):Promise<unknown>{
 const scope=this.scope(binding),active=this.active.get(id);if(!active||active.stopped||!equal(active.binding,binding)||!active.observation.sessionId||!Number.isSafeInteger(offset)||offset<0)throw Error("openclaw_history_source_unavailable");signal.throwIfAborted();
 const page=await scope.transport.request("chat.history",{sessionKey:active.payload.requestedSessionKey,agentId:binding.agentId,offset,limit:20,maxBytes:32768},write=>{signal.throwIfAborted();this.scope(binding);return authorizeRead(write);});signal.throwIfAborted();this.scope(binding);return page;
 }
 async interrupt(binding:OpenClawExecutionBinding,id:string,authorizeWrite:(write:()=>void)=>void):Promise<"source_accepted"|"not_active"> {
 const scope=this.scope(binding),active=this.active.get(id);if(!active||active.stopped||!equal(active.binding,binding)||!active.observation.runId||!active.observation.sessionId)throw Error("openclaw_exact_run_unavailable");
 const runId=active.observation.runId;const result=object(await scope.transport.request("chat.abort",{sessionKey:active.payload.requestedSessionKey,agentId:binding.agentId,runId,preserveSideRuns:true,discardPendingInput:false},write=>{this.scope(binding);if(active.stopped||active.observation.runId!==runId)throw Error("openclaw_cancel_source_changed");return authorizeWrite(write);}));
 if(result.ok!==true||!Array.isArray(result.runIds)||typeof result.aborted!=="boolean")throw Error("openclaw_cancel_unknown");
 if(result.aborted===false&&result.runIds.length===0)return "not_active";
 if(result.aborted===true&&result.runIds.length===1&&result.runIds[0]===runId)return "source_accepted";
 throw Error("openclaw_cancel_unknown");
 }
 async wait(id:string){await this.active.get(id)?.done;}
 stopConnection(connectionId:string):void {const scope=this.scopes.get(connectionId);if(!scope)return;const key=JSON.stringify([connectionId,scope.binding.instanceEpoch]);const done=this.closeConnection(connectionId);this.closing.set(key,{connectionId,done});void done.catch(()=>{});}
 async waitStopped(connectionId:string):Promise<void>{await Promise.all([...this.closing.values()].filter(v=>v.connectionId===connectionId).map(v=>v.done));}
 private async closeConnection(connectionId:string):Promise<void>{const scope=this.scopes.get(connectionId);this.scopes.delete(connectionId);const pending=[...this.active.values()].filter(x=>x.binding.connectionId===connectionId);for(const a of pending)a.stopped=true;const errors:unknown[]=[];if(scope){try{await scope.transport.close();}catch(e){errors.push(e);}try{await scope.close();}catch(e){errors.push(e);}}await Promise.all(pending.map(a=>a.done));for(const [id,a] of this.active)if(pending.includes(a)){a.payload.prompt="";this.active.delete(id);}if(errors.length)throw new AggregateError(errors,"OpenClaw cleanup incomplete");}
 async dispose(){this.disposed=true;for(const id of this.scopes.keys())this.stopConnection(id);const results=await Promise.allSettled([...this.closing.values()].map(v=>v.done));const errors=results.filter((x):x is PromiseRejectedResult=>x.status==="rejected").map(x=>x.reason);if(errors.length)throw new AggregateError(errors,"OpenClaw cleanup incomplete");}
}

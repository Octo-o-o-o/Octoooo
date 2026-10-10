import {claimOpenCodePreparedMedia,type OpenCodePreparedMedia} from "../modules/shared/opencode-media-runtime.js";
import type {OpenCodeExecutionBinding,OpenCodeInvocationPayload,OpenCodeInvocationRecord,OpenCodeInvocationRuntime} from "../modules/shared/opencode-invocation-types.js";
import type {OpenCodeOwnedHttp} from "./opencode-owned-http.js";
import {OpenCodeHumanRequests} from "./opencode-human-requests.js";
type Observation=NonNullable<OpenCodeInvocationRecord["observation"]>;
/** Host-owned capability, deliberately not constructible from Owner request JSON. */
export interface OpenCodeExecutionScopePort {
 binding(spaceId:string,connectionId:string):OpenCodeExecutionBinding;
 acquire(binding:OpenCodeExecutionBinding):{http:OpenCodeOwnedHttp;workspace:string;assertCurrent():void;stop():void};
}
export class OpenCodeInvocationRuntimeAdapter implements OpenCodeInvocationRuntime {
 private active=new Map<string,{binding:OpenCodeExecutionBinding;controller:AbortController;observation:Observation;stop():void;human:OpenCodeHumanRequests|undefined}>();
 constructor(private scope:OpenCodeExecutionScopePort|undefined,private publish:(id:string,observation:Observation,human:OpenCodeHumanRequests|null)=>void){}
 binding(spaceId:string,connectionId:string){if(!this.scope)throw Error("OpenCode host execution isolation is not connected");return this.scope.binding(spaceId,connectionId);}
 begin(binding:OpenCodeExecutionBinding,id:string,payload:OpenCodeInvocationPayload,authorizeWrite:(write:()=>void)=>void,media?:OpenCodePreparedMedia){
  if(!this.scope||this.active.has(id)||[...this.active.values()].some(v=>v.binding.connectionId===binding.connectionId&&(!v.controller.signal.aborted||v.binding.instanceEpoch===binding.instanceEpoch||v.binding.connectionEpoch>=binding.connectionEpoch)))throw Error("OpenCode invocation unavailable or unresolved");
  if(payload.operation!=="opencode_prompt_v1"||payload.maxRequests!==1||payload.requestedSessionId!=="ses_"+id.replaceAll("-","")||payload.requestedMessageId!=="msg_"+id.replaceAll("-",""))throw Error("OpenCode durable intent identity invalid");
  const owned=this.scope.acquire(binding),controller=new AbortController();owned.assertCurrent();
  const images=media?claimOpenCodePreparedMedia(media,id,JSON.stringify(payload),binding.instanceEpoch):undefined;
  const entry={binding,controller,observation:{state:"unknown",sessionId:null,messageId:null,admittedSeq:null,execution:"unknown"} as Observation,stop:()=>{images?.close();owned.stop();},human:undefined as OpenCodeHumanRequests|undefined};this.active.set(id,entry);
  const current=()=>{owned.assertCurrent();images?.assertCurrent();if(controller.signal.aborted||this.active.get(id)!==entry)throw Error("OpenCode source revoked");};
  const send=async(operation:Parameters<OpenCodeOwnedHttp["prepare"]>[0],parameters:Record<string,string>,body:unknown)=>{current();return owned.http.sendAuthorized(owned.http.prepare(operation,parameters,body),controller.signal,write=>authorizeWrite(()=>{current();write();}));};
  void(async()=>{try{
   const created=await send("v2.session.create",{},{id:payload.requestedSessionId,location:{directory:owned.workspace},...(binding.modelTarget?{model:{id:binding.modelTarget.modelId,providerID:binding.modelTarget.providerId,variant:binding.modelTarget.variant}}:{})});current();
   const session=(created.value as {data?:{id?:string}})?.data?.id;if(!created.ok||session!==payload.requestedSessionId)throw Error("Native session identity not acknowledged");
   if(binding.modelTarget){const model=(created.value as {data?:{model?:{id?:string;providerID?:string;variant?:string}}})?.data?.model;if(model?.id!==binding.modelTarget.modelId||model.providerID!==binding.modelTarget.providerId||model.variant!==binding.modelTarget.variant)throw Error("Native model selection differs from frozen target");}
   entry.observation={...entry.observation,sessionId:session};this.publish(id,structuredClone(entry.observation),null);
   entry.human=new OpenCodeHumanRequests(binding.instanceEpoch,session,owned.http,current);
   // Publish the source channel before prompt admission so requests cannot be mistaken for another session.
   this.publish(id,structuredClone(entry.observation),entry.human);
   // Subscribe before snapshot; the native global stream has no durable barrier.
   // Event frames are invalidation signals only, never direct authority or completion evidence.
   const live=await owned.http.stream("v2.event.subscribe",{},controller.signal);current();
   const human=entry.human;
   void(async()=>{try{for await(const frame of live.frames){void frame;current();await human.refresh(controller.signal);}}catch{if(!controller.signal.aborted){human.close();entry.observation={...entry.observation,state:"unknown"};try{this.publish(id,structuredClone(entry.observation),human);}catch{/* Revoked durable authority remains unknown. */}}}finally{live.close();}})();
   await human.refresh(controller.signal);current();
   const result=await send("v2.session.prompt",{sessionID:session},{id:payload.requestedMessageId,prompt:{text:payload.prompt,...(images?{files:images.files}:{})},delivery:"queue",resume:true});current();
   const admitted=(result.value as {data?:{id?:string;sessionID?:string;admittedSeq?:number}})?.data;
   if(!result.ok||admitted?.id!==payload.requestedMessageId||admitted.sessionID!==session||!Number.isSafeInteger(admitted.admittedSeq))throw Error("Native admission evidence invalid");
   entry.observation={state:"native_admitted",sessionId:session,messageId:admitted.id,admittedSeq:admitted.admittedSeq!,execution:"unknown"};this.publish(id,structuredClone(entry.observation),entry.human);
  }catch{if(controller.signal.aborted)return;entry.observation={...entry.observation,state:"unknown"};try{this.publish(id,structuredClone(entry.observation),entry.human??null);}catch{/* Durable intent remains unknown; never retry effects. */}}})();
 }
 async interrupt(binding:OpenCodeExecutionBinding,id:string,authorizeWrite:(write:()=>void)=>void){const entry=this.active.get(id);if(!this.scope||!entry||!entry.observation.sessionId||entry.controller.signal.aborted||JSON.stringify(binding)!==JSON.stringify(entry.binding))throw Error("OpenCode interruption source unavailable");const owned=this.scope.acquire(binding);owned.assertCurrent();const result=await owned.http.sendAuthorized(owned.http.prepare("v2.session.interrupt",{sessionID:entry.observation.sessionId},undefined),AbortSignal.timeout(10000),write=>authorizeWrite(()=>{owned.assertCurrent();if(entry.controller.signal.aborted)throw Error("OpenCode source stopped");write();}));if(!result.ok)throw Error("OpenCode interruption not acknowledged");}
 async history(binding:OpenCodeExecutionBinding,id:string,after:number,signal:AbortSignal){const entry=this.active.get(id);if(!this.scope||!entry||!entry.observation.sessionId||JSON.stringify(binding)!==JSON.stringify(entry.binding)||!Number.isSafeInteger(after)||after<0)throw Error("OpenCode history source unavailable");const owned=this.scope.acquire(binding);owned.assertCurrent();const result=await owned.http.read("v2.session.history",{sessionID:entry.observation.sessionId,after:String(after),limit:"100"},signal);owned.assertCurrent();if(entry.controller.signal.aborted||!result.ok)throw Error("OpenCode history unavailable");return result.value;}
 inspect(binding:OpenCodeExecutionBinding,id:string){const entry=this.active.get(id);if(!entry||JSON.stringify(entry.binding)!==JSON.stringify(binding))return null;return structuredClone(entry.observation);}
 stopConnection(connectionId:string){for(const entry of this.active.values())if(entry.binding.connectionId===connectionId&&!entry.controller.signal.aborted){entry.controller.abort();entry.human?.close();entry.stop();entry.observation={...entry.observation,state:"unknown"};}}
 dispose(){for(const id of new Set([...this.active.values()].map(v=>v.binding.connectionId)))this.stopConnection(id);this.active.clear();}
}

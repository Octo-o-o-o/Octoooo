import {assertOpenClawSynchronous} from "../modules/shared/openclaw-sync-authority.js";
import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import type Database from "better-sqlite3";
import type {PersonalConnection,PersonalWriteBoundary,PersonalHumanSources} from "@anyvia/contracts/types";
import {OpenClawInvocationRuntimeAdapter,type OpenClawOwnedScope} from "../adapters/openclaw-invocation-runtime.js";
import {OpenClawHumanRequests} from "../adapters/openclaw-human-requests.js";
import type {OpenClawExecutionBinding,OpenClawInvocationPayload,OpenClawInvocationRecord,OpenClawInvocationRuntime} from "../modules/shared/openclaw-invocation-types.js";
import {ClientError} from "../modules/shared/client-error.js";
interface VaultBoundary {usesDatabase(db:Database.Database):boolean;withObservedTime<T>(f:(time:number)=>T):T;assertOwnerWriteBoundary(expected:PersonalWriteBoundary):unknown;onLock(f:()=>void):()=>void}
interface Connections {get(spaceId:string,id:string):PersonalConnection}
export interface OpenClawHostScopePort {
 acquire(connection:Readonly<PersonalConnection>,signal:AbortSignal,hooks:{event(event:Record<string,unknown>):void;gap():void;closed():void}):Promise<OpenClawOwnedScope&{
  /** Installs the exact consumed Dispatch final check at the model egress writer.
   * This is not an Owner-provided boolean or a tool permission mode. */
  bindModelDispatch(guard:(write:()=>void)=>void):void;
  bindContinuationModelDispatch?(guard:(write:()=>void)=>void,prompt:string):void;
 }>;
}
type Scope=Awaited<ReturnType<OpenClawHostScopePort["acquire"]>>;
type Observation=NonNullable<OpenClawInvocationRecord["observation"]>;
type Live={connection:PersonalConnection;expected:PersonalWriteBoundary;scope:Scope;dispatchId:string|null;sessionKey:string|null;human:OpenClawHumanRequests|null;events:Record<string,unknown>[];eventBytes:number};
/** Production assembly only accepts a trusted configured OS host. Without it,
 * preparation fails closed; diagnosis/read-only Gateway is not task authority. */
export class ManagedOpenClawInvocations implements OpenClawInvocationRuntime {
 private readonly live=new Map<string,Live>();private readonly pending=new Map<string,AbortController>();private readonly pendingInstances=new Map<string,string>();private readonly preparing=new Map<string,Promise<void>>();private readonly failures=new Map<string,unknown>();
 private readonly runtime:OpenClawInvocationRuntimeAdapter;private readonly off:()=>void;private disposed=false;
 constructor(private db:Database.Database,private vault:VaultBoundary,private connections:Connections,private publish:(spaceId:string,id:string,value:Observation)=>void,private publishEvent:(spaceId:string,id:string,source:{bootId:string;connectionId:string;deviceId:string},event:unknown,gap:boolean)=>void,private scopes?:OpenClawHostScopePort){
  if(!vault.usesDatabase(db))throw Error("OpenClaw scope database mismatch");
  this.runtime=new OpenClawInvocationRuntimeAdapter((binding,id,value)=>{
   const live=this.live.get(binding.connectionId);if(!live||live.dispatchId!==id)throw Error("OpenClaw invocation detached");this.binding(live.connection.spaceId,live.connection.id);this.publish(live.connection.spaceId,id,value);
   if(value.sessionId&&value.runId&&!live.human){const b=live.scope.binding;live.human=new OpenClawHumanRequests(b.instanceEpoch,{bootId:b.bootId,connectionId:b.socketConnectionId,deviceId:b.deviceId,sessionKey:live.sessionKey!,sessionId:value.sessionId,agentId:b.agentId,runId:value.runId},live.scope.transport,()=>{this.binding(live.connection.spaceId,live.connection.id);});
    const events=live.events;live.events=[];live.eventBytes=0;for(const event of events)this.event(live,event);
   }
  });this.off=vault.onLock(()=>this.invalidate());
 }
 private read<T>(f:(time:number)=>T){return this.vault.withObservedTime(time=>this.db.inTransaction?f(time):this.db.transaction(()=>f(time)).immediate());}
 private same(a:PersonalConnection,b:PersonalConnection){return a.id===b.id&&a.spaceId===b.spaceId&&a.instanceId===b.instanceId&&a.revision===b.revision&&a.connectionEpoch===b.connectionEpoch&&a.profileId===b.profileId&&a.hostId===b.hostId&&a.accountBindingId===b.accountBindingId&&b.provider==="openclaw-gateway"&&!["paused","removed"].includes(b.state);}
 async prepare(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary){
  this.read(()=>this.vault.assertOwnerWriteBoundary(expected));const c=this.connections.get(spaceId,id);if(this.disposed||c.revision!==revision||!this.same(c,c))throw new ClientError("OpenClaw connection changed",409);
  if(!this.scopes)throw new ClientError("OpenClaw requires verified file-read, tool and exact model-egress host scope; task execution is not connected",422);
  // An ACK-lost retry can inspect the same still-current prepared identity.
  // It never acquires another scope or clears an existing consumed invocation.
  if(this.live.has(id)){const binding=this.binding(spaceId,id);if(this.live.get(id)!.dispatchId)throw new ClientError("OpenClaw invocation already consumed; inspect its durable result instead of preparing again",409);return{connectionId:id,instanceEpoch:binding.instanceEpoch,nativeSessionId:null,execution:"not_performed" as const};}
  if(this.pending.has(id)||this.live.size+this.pending.size>=8)throw new ClientError("OpenClaw controlled preparation pending or capacity reached",409);
  const controller=new AbortController();this.pending.set(id,controller);this.pendingInstances.set(id,c.instanceId);let finish!:()=>void;const done=new Promise<void>(r=>finish=r);this.preparing.set(id,done);let scope:Scope|undefined;let attached=false;
  try{
   scope=await this.scopes.acquire(structuredClone(c),controller.signal,{event:event=>{const live=this.live.get(id);if(live&&live.scope===scope)this.event(live,event);},gap:()=>{controller.abort();if(this.live.get(id)?.scope===scope)this.stopConnection(id);},closed:()=>{controller.abort();if(this.live.get(id)?.scope===scope)this.stopConnection(id);}});
   this.read(time=>{this.vault.assertOwnerWriteBoundary(expected);if(this.disposed||controller.signal.aborted||!this.same(c,this.connections.get(spaceId,id)))throw new ClientError("OpenClaw preparation was revoked",409);assertOpenClawSynchronous(scope!.assertCurrent(time),"openclaw_async_scope_forbidden");});
   const b=scope.binding;if(b.spaceId!==spaceId||b.connectionId!==id||b.connectionRevision!==c.revision||b.connectionEpoch!==c.connectionEpoch||b.hostId!==c.hostId)throw new ClientError("OpenClaw scope registration mismatch",409);
   this.runtime.attach(scope);attached=true;this.live.set(id,{connection:c,expected:structuredClone(expected),scope,dispatchId:null,sessionKey:null,human:null,events:[],eventBytes:0});this.binding(spaceId,id);
   return{connectionId:id,instanceEpoch:b.instanceEpoch,nativeSessionId:null,execution:"not_performed" as const};
  }catch(error){if(attached){this.stopConnection(id);try{await this.runtime.waitStopped(id);}catch(cleanup){this.failures.set(id,cleanup);throw cleanup;}}else{try{await scope?.close();}catch(cleanup){this.failures.set(id,cleanup);throw cleanup;}if(!scope&&!(controller.signal.aborted&&error instanceof Error&&error.name==="AbortError"))this.failures.set(id,error);}throw error;
  }finally{if(this.pending.get(id)===controller){this.pending.delete(id);this.pendingInstances.delete(id);}if(this.preparing.get(id)===done)this.preparing.delete(id);finish();}
 }
 binding(spaceId:string,id:string){return this.read(time=>{const live=this.live.get(id);if(!live||live.connection.spaceId!==spaceId||this.disposed)throw new ClientError("OpenClaw controlled source unavailable",409);this.vault.assertOwnerWriteBoundary(live.expected);if(!this.same(live.connection,this.connections.get(spaceId,id)))throw new ClientError("OpenClaw source generation changed",409);this.runtime.assertBinding(live.scope.binding,time);if(live.scope.binding.policy.expiresAt<=time||live.scope.binding.target.expiresAt<=time)throw new ClientError("OpenClaw scope expired",409);return structuredClone(live.scope.binding);});}
 assertBinding(binding:OpenClawExecutionBinding,time:number){if(!isDeepStrictEqual(this.binding(binding.spaceId,binding.connectionId),binding))throw new ClientError("OpenClaw scope changed",409);this.runtime.assertBinding(binding,time);}
 begin(binding:OpenClawExecutionBinding,id:string,payload:OpenClawInvocationPayload,authorizeWrite:(write:()=>void)=>void){const live=this.live.get(binding.connectionId);if(!live||(payload.continuation?live.dispatchId!==payload.continuation.previousInvocationId:!!live.dispatchId)||!isDeepStrictEqual(this.binding(binding.spaceId,binding.connectionId),binding))throw new ClientError("OpenClaw invocation cannot replay",409);const guard=(write:()=>void)=>authorizeWrite(()=>{this.binding(binding.spaceId,binding.connectionId);write();});if(payload.continuation){if(!live.scope.bindContinuationModelDispatch)throw new ClientError("原模型通道不支持受控续问",422);guard(()=>live.scope.bindContinuationModelDispatch!(guard,payload.prompt));}else live.scope.bindModelDispatch(guard);live.dispatchId=id;live.sessionKey=payload.requestedSessionKey;this.runtime.begin(binding,id,payload,authorizeWrite);}
 artifacts(...args:Parameters<OpenClawInvocationRuntimeAdapter["artifacts"]>){return this.runtime.artifacts(...args);}
 continuationCheckpoint(...args:Parameters<OpenClawInvocationRuntimeAdapter["continuationCheckpoint"]>){return this.runtime.continuationCheckpoint(...args);}
 history(...args:Parameters<OpenClawInvocationRuntime["history"]>){return this.runtime.history(...args);}
 interrupt(...args:Parameters<OpenClawInvocationRuntime["interrupt"]>){return this.runtime.interrupt(...args);}
 private event(live:Live,event:Record<string,unknown>){
  this.binding(live.connection.spaceId,live.connection.id);if(!live.dispatchId||!live.sessionKey)return;
  if(!["chat","exec.approval.requested","exec.approval.resolved"].includes(String(event.event)))return;
  if(!live.human){const bytes=Buffer.byteLength(JSON.stringify(event));if(live.events.length>=128||live.eventBytes+bytes>262144){this.stopConnection(live.connection.id);throw Error("OpenClaw unbound native event capacity reached");}live.events.push(structuredClone(event));live.eventBytes+=bytes;return;}
  const b=live.scope.binding;
  if(event.event==="chat")this.publishEvent(live.connection.spaceId,live.dispatchId,{bootId:b.bootId,connectionId:b.socketConnectionId,deviceId:b.deviceId},event.payload,false);
  else if(event.event==="exec.approval.requested")live.human.requested(event.payload);
  else live.human.resolved(event.payload);
 }
 nativeHumanTargets(after="",limit=20):{targets:PersonalHumanSources["targets"];nextCursor:string|null}{if(typeof after!=="string"||after.length>256||!Number.isSafeInteger(limit)||limit<1||limit>50)throw new ClientError("OpenClaw source page invalid",400);const rows:PersonalHumanSources["targets"]=[];for(const [id,live]of this.live){if(!live.human||!live.sessionKey)continue;this.binding(live.connection.spaceId,id);const sessionId=createHash("sha256").update(JSON.stringify([id,live.scope.binding.instanceEpoch,live.sessionKey])).digest("hex");if(sessionId>after)rows.push({protocol:"openclaw-gateway",projectId:"openclaw-gateway:"+id,sessionId,nativeSessionKey:live.sessionKey,projectName:live.connection.label,title:"OpenClaw 原生本人回应"});}rows.sort((a,b)=>a.sessionId.localeCompare(b.sessionId));return{targets:rows.slice(0,limit),nextCursor:rows.length>limit?rows[limit-1]!.sessionId:null};}
 nativeHumanChannel(projectId:string,sessionKey:string){const id=projectId.startsWith("openclaw-gateway:")?projectId.slice(17):"",live=this.live.get(id);if(!live?.human||live.sessionKey!==sessionKey)throw new ClientError("OpenClaw native session not registered",409);this.binding(live.connection.spaceId,id);return live.human;}
 closeNativeHumanRuntime(projectId:string){if(projectId.startsWith("openclaw-gateway:"))this.stopConnection(projectId.slice(17));}
 stopConnection(id:string){this.pending.get(id)?.abort();const live=this.live.get(id);if(live){this.live.delete(id);live.events=[];live.eventBytes=0;try{live.human?.close();}catch(error){this.failures.set(id,error);}}this.runtime.stopConnection(id);}
 private invalidate(){for(const p of this.pending.values())p.abort();for(const id of [...this.live.keys()])this.stopConnection(id);}
 async stopOwnedConnection(id:string,instanceId?:string){if(instanceId&&(this.live.get(id)?.connection.instanceId??this.pendingInstances.get(id))!==instanceId)return;this.stopConnection(id);await this.preparing.get(id);await this.runtime.waitStopped(id);if(this.failures.has(id))throw this.failures.get(id);}
 async dispose(){this.disposed=true;this.off();this.invalidate();await Promise.allSettled([...this.preparing.values()]);await this.runtime.dispose();if(this.failures.size)throw new AggregateError([...this.failures.values()],"OpenClaw cleanup incomplete");}
}

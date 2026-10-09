import {randomUUID,createHash} from "node:crypto";
import type Database from "better-sqlite3";
import type {NativeHumanChannel,NativeHumanRef} from "@anyvia/connector-api";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import type {PersonalHumanRequests,HumanSourceBinding} from "./personal-human-requests.js";
import type {HumanChannelRegistry} from "./personal-human-decisions.js";
import {ClientError} from "../../modules/shared/client-error.js";
interface ManagedHumanRuntime {nativeHumanChannel(projectId:string,threadId:string):NativeHumanChannel;closeNativeHumanRuntime(projectId:string):void}
interface CaseDeletionEvents {onDeleted(listener:(spaceId:string,id:string)=>void):()=>void}
interface Binding extends HumanSourceBinding {id:string;projectId:string;expected:PersonalWriteBoundary}
export class PersonalHumanBroker implements HumanChannelRegistry {
 private active=new Map<string,{binding:Binding;channel:NativeHumanChannel;unsubscribe:()=>void}>();private stopLock:()=>void;private stopDeleted:()=>void;
 constructor(private db:Database.Database,private vault:PersonalVault,private requests:PersonalHumanRequests,private runtime:ManagedHumanRuntime,cases:CaseDeletionEvents){if(!vault.usesDatabase(db)||!requests.usesDatabase(db))throw new Error("Human broker database mismatch");this.stopLock=vault.onLock(()=>this.stop());this.stopDeleted=cases.onDeleted((spaceId,id)=>{for(const live of [...this.active.values()])if(live.binding.spaceId===spaceId&&live.binding.caseId===id)this.stopProject(live.binding.projectId);});}
 private check(expected:PersonalWriteBoundary){const s=this.vault.status();if(s.state!=="unlocked")throw new ClientError("请先解锁",423);if(s.restoreQuarantined||s.nodeId!==expected.nodeId||s.authorityEpoch!==expected.authorityEpoch||s.vaultGeneration!==expected.vaultGeneration||s.restrictionSequence!==expected.restrictionSequence)throw new ClientError("原生请求连接授权已变化",409);}
 bind(projectId:string,threadId:string,spaceId:string,caseId:string,caseRevision:number,expected:PersonalWriteBoundary){
  this.check(expected);if(this.active.size>=32)throw new ClientError("活动原生请求绑定达到上限，请先解除旧绑定",429);const c=this.vault.caseDispatchState(spaceId,caseId);if(!c||c.revision!==caseRevision)throw new ClientError("事项已变化",409);
  for(const value of this.active.values())if(value.binding.projectId===projectId&&value.binding.threadId===threadId)throw new ClientError("同一原生线程已有主持绑定，请显式解除旧绑定",409);
  const channel=this.runtime.nativeHumanChannel(projectId,threadId),snapshot=channel.snapshot(),id=randomUUID(),binding:Binding={id,registrationId:id,projectId,threadId,spaceId,caseId,ownerId:this.vault.status().ownerId!,instanceEpoch:snapshot.instanceEpoch,expected:structuredClone(expected)};
  this.vault.withObservedTime(time=>this.db.transaction(()=>{this.check(expected);const current=this.vault.caseDispatchState(spaceId,caseId);if(!current||current.revision!==caseRevision)throw new ClientError("事项已变化",409);this.vault.writeCaseObject(spaceId,`human-source:${id}`,1,binding);this.db.prepare("INSERT INTO personal_human_sources(id,case_id,space_id,object_id) VALUES(?,?,?,?)").run(id,caseId,spaceId,`human-source:${id}`);this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('human.source_bound',?,1,?)").run(id,time);}).immediate());
  const listener=(event:Parameters<PersonalHumanRequests["observe"]>[1])=>{if(event.ref.threadId!==threadId)return;this.check(expected);this.requests.observe(binding,event);};
  // Subscribe first, then snapshot; per-source sequence makes buffered/repeated notifications idempotent.
  const unsubscribe=channel.subscribe(listener);this.active.set(id,{binding,channel,unsubscribe});try{for(const request of channel.snapshot().requests)listener(request);}catch(error){unsubscribe();this.active.delete(id);throw error;}
  return {id,caseId,spaceId,coverage:"connection_only" as const,execution:"not_performed" as const};
 }
 channel(registrationId:string,instanceEpoch:string):NativeHumanChannel{const live=this.active.get(registrationId);if(!live||live.binding.instanceEpoch!==instanceEpoch)throw new ClientError("原生连接不可用，不能重放旧批准",409);this.check(live.binding.expected);this.vault.caseDispatchState(live.binding.spaceId,live.binding.caseId);const row=this.db.prepare("SELECT quarantined FROM personal_human_sources WHERE id=?").get(registrationId) as {quarantined:number}|undefined;if(!row||row.quarantined)throw new ClientError("来源绑定已停用",409);const current=this.runtime.nativeHumanChannel(live.binding.projectId,live.binding.threadId);if(current!==live.channel||current.snapshot().instanceEpoch!==instanceEpoch)throw new ClientError("受管原生实例已更换",409);return current;}
 executionIdentity(registrationId:string,ref:NativeHumanRef){const live=this.active.get(registrationId);this.channel(registrationId,ref.instanceEpoch);if(!live||live.binding.threadId!==ref.threadId)throw new ClientError("原生线程身份不符",409);return {hostId:"managed-codex",connectionId:ref.instanceEpoch,sessionId:ref.threadId,nativeRequestId:createHash("sha256").update(JSON.stringify([typeof ref.requestId,ref.requestId])).digest("hex")};}
 unbind(id:string,expected:PersonalWriteBoundary){this.check(expected);const live=this.active.get(id);if(!live)throw new ClientError("原生绑定不存在或已停用",404);
  // One managed process may serve multiple bound threads. Closing it invalidates all such bindings.
  const ids=[...this.active.values()].filter(x=>x.binding.projectId===live.binding.projectId).map(x=>x.binding.id);
  this.vault.withObservedTime(time=>this.db.transaction(()=>{this.check(expected);for(const sourceId of ids){this.db.prepare("UPDATE personal_human_sources SET quarantined=1 WHERE id=?").run(sourceId);this.db.prepare("UPDATE personal_dispatches SET state=CASE WHEN state='pending' THEN 'cancelled' ELSE 'unknown' END,revision=revision+1,updated_at=? WHERE state IN('pending','admitted') AND id IN(SELECT a.dispatch_id FROM personal_human_attempts a JOIN personal_human_requests r ON r.id=a.request_id WHERE r.source_registration_id=?)").run(time,sourceId);this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('human.source_unbound',?,0,?)").run(sourceId,time);}}).immediate());
  this.stopProject(live.binding.projectId);return {localBinding:"stopped" as const,remoteState:"unknown" as const};}
 private stopProject(projectId:string){for(const [id,value] of this.active)if(value.binding.projectId===projectId){this.active.delete(id);try{value.unsubscribe();}catch{/* Continue clearing all plaintext references. */}}try{this.runtime.closeNativeHumanRuntime(projectId);}catch{/* An unresponsive source does not regain a local binding. */}}
 private stop(){const projects=new Set([...this.active.values()].map(x=>x.binding.projectId));for(const project of projects)this.stopProject(project);}
 dispose(){this.stopLock();this.stopDeleted();this.stop();}
}

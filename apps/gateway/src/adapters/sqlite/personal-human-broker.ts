import {nativeHumanSession,humanBindingSession} from "../../modules/shared/native-human-identity.js";
import {randomUUID,createHash} from "node:crypto";

import type Database from "better-sqlite3";

import type {NativeHumanChannel,NativeHumanRef,NativeHumanSourceIdentity} from "@anyvia/connector-api";

import type {PersonalWriteBoundary,PersonalHumanSources} from "@anyvia/contracts/types";

import type {PersonalVault} from "./personal-vault.js";

import type {PersonalHumanRequests,HumanSourceBinding} from "./personal-human-requests.js";

import type {HumanChannelRegistry} from "./personal-human-decisions.js";

import {ClientError} from "../../modules/shared/client-error.js";

export interface ManagedHumanRuntime {nativeHumanTargets?(after?:string,limit?:number):{targets:PersonalHumanSources["targets"];nextCursor:string|null};nativeHumanChannel(projectId:string,threadId:string):NativeHumanChannel;closeNativeHumanRuntime(projectId:string):void}

interface CaseDeletionEvents {onDeleted(listener:(spaceId:string,id:string)=>void):()=>void}

type Binding = HumanSourceBinding & {id:string;projectId:string;expected:PersonalWriteBoundary;sourceIdentity?:NativeHumanSourceIdentity};

export class PersonalHumanBroker implements HumanChannelRegistry {

 private active=new Map<string,{binding:Binding;channel:NativeHumanChannel;unsubscribe:()=>void}>();private stopLock:()=>void;private stopDeleted:()=>void;

 constructor(private db:Database.Database,private vault:PersonalVault,private requests:PersonalHumanRequests,private runtime:ManagedHumanRuntime,cases:CaseDeletionEvents){if(!vault.usesDatabase(db)||!requests.usesDatabase(db))throw new Error("Human broker database mismatch");this.stopLock=vault.onLock(()=>this.stop());this.stopDeleted=cases.onDeleted((spaceId,id)=>{for(const live of [...this.active.values()])if(live.binding.spaceId===spaceId&&live.binding.caseId===id)this.stopProject(live.binding.projectId);});}

 private check(expected:PersonalWriteBoundary){const s=this.vault.status();if(s.state!=="unlocked")throw new ClientError("请先解锁",423);if(s.restoreQuarantined||s.nodeId!==expected.nodeId||s.authorityEpoch!==expected.authorityEpoch||s.vaultGeneration!==expected.vaultGeneration||s.restrictionSequence!==expected.restrictionSequence)throw new ClientError("原生请求连接授权已变化",409);}

 bind(projectId:string,threadId:string,spaceId:string,caseId:string,caseRevision:number,expected:PersonalWriteBoundary,protocol:"codex-app-server"|"acp-v1"|"claude-agent-sdk"|"opencode-server"|"openclaw-gateway"="codex-app-server"){

  this.check(expected);if(this.active.size>=32)throw new ClientError("活动原生请求绑定达到上限，请先解除旧绑定",429);const c=this.vault.caseDispatchState(spaceId,caseId);if(!c||c.revision!==caseRevision)throw new ClientError("事项已变化",409);

  for(const value of this.active.values())if(value.binding.projectId===projectId&&humanBindingSession(value.binding)===threadId)throw new ClientError("同一原生线程已有主持绑定，请显式解除旧绑定",409);

  const channel=this.runtime.nativeHumanChannel(projectId,threadId),snapshot=channel.snapshot(),id=randomUUID(),binding:Binding={id,registrationId:id,projectId,...(protocol==="openclaw-gateway"?{protocol,nativeSessionKey:threadId}:((protocol==="acp-v1"||protocol==="claude-agent-sdk"||protocol==="opencode-server")?{protocol,nativeSessionId:threadId}:{threadId})),spaceId,caseId,ownerId:this.vault.status().ownerId!,instanceEpoch:snapshot.instanceEpoch,expected:structuredClone(expected),...(channel.sourceIdentity?{sourceIdentity:structuredClone(channel.sourceIdentity)}:{})};if((channel.protocol??"codex-app-server")!==protocol)throw new ClientError("来源实际协议与选择不符",409);

  this.vault.withObservedTime(time=>this.db.transaction(()=>{this.check(expected);const current=this.vault.caseDispatchState(spaceId,caseId);if(!current||current.revision!==caseRevision)throw new ClientError("事项已变化",409);this.vault.writeCaseObject(spaceId,`human-source:${id}`,1,binding);this.db.prepare("INSERT INTO personal_human_sources(id,case_id,space_id,object_id) VALUES(?,?,?,?)").run(id,caseId,spaceId,`human-source:${id}`);this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('human.source_bound',?,1,?)").run(id,time);}).immediate());

  const listener=(event:Parameters<PersonalHumanRequests["observe"]>[1])=>{if(nativeHumanSession(event.ref)!==threadId)return;if(JSON.stringify(channel.sourceIdentity??null)!==JSON.stringify(binding.sourceIdentity??null))throw new ClientError("原生来源schema身份已经变化",409);this.check(expected);this.requests.observe(binding,event);};

  // Subscribe first, then snapshot; per-source sequence makes buffered/repeated notifications idempotent.

  const unsubscribe=channel.subscribe(listener);this.active.set(id,{binding,channel,unsubscribe});try{for(const request of channel.snapshot().requests)listener(request);}catch(error){unsubscribe();this.active.delete(id);throw error;}

  return {id,caseId,spaceId,coverage:"connection_only" as const,execution:"not_performed" as const};

 }

 channel(registrationId:string,instanceEpoch:string):NativeHumanChannel{const live=this.active.get(registrationId);if(!live||live.binding.instanceEpoch!==instanceEpoch)throw new ClientError("原生连接不可用，不能重放旧批准",409);this.check(live.binding.expected);this.vault.caseDispatchState(live.binding.spaceId,live.binding.caseId);const row=this.db.prepare("SELECT quarantined FROM personal_human_sources WHERE id=?").get(registrationId) as {quarantined:number}|undefined;if(!row||row.quarantined)throw new ClientError("来源绑定已停用",409);const current=this.runtime.nativeHumanChannel(live.binding.projectId,humanBindingSession(live.binding));if(current!==live.channel||current.snapshot().instanceEpoch!==instanceEpoch||JSON.stringify(current.sourceIdentity??null)!==JSON.stringify(live.binding.sourceIdentity??null))throw new ClientError("受管原生实例已更换",409);return current;}

 /** Internal compiler binding; metadata alone never establishes source authority. */

 statusBinding(registrationId:string){

  const live=this.active.get(registrationId);if(!live)throw new ClientError("查询来源当前未连接",409);

  const binding=live.binding;if(binding.protocol==="openclaw-gateway"||binding.protocol==="acp-v1"||binding.protocol==="claude-agent-sdk"||binding.protocol==="opencode-server")throw new ClientError("Codex状态编译器不支持此原生协议",422);this.channel(registrationId,binding.instanceEpoch);

  const persisted=this.vault.readCaseObject<Binding>(binding.spaceId,`human-source:${registrationId}`);

  if(!persisted||JSON.stringify(persisted.value)!==JSON.stringify(binding))throw new ClientError("查询来源加密绑定已变化",409);

  const c=this.vault.caseDispatchState(binding.spaceId,binding.caseId);if(!c)throw new ClientError("查询来源事项不存在",409);

  return {registrationId,projectId:binding.projectId,threadId:binding.threadId,instanceEpoch:binding.instanceEpoch,caseId:binding.caseId,spaceId:binding.spaceId,ownerId:binding.ownerId,hostId:"managed-codex" as const,expected:structuredClone(binding.expected),caseRevision:c.revision,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision};

 }

 executionIdentity(registrationId:string,ref:NativeHumanRef){const live=this.active.get(registrationId);this.channel(registrationId,ref.instanceEpoch);if(!live||humanBindingSession(live.binding)!==nativeHumanSession(ref)||(live.binding.protocol??"codex-app-server")!==(ref.protocol??"codex-app-server"))throw new ClientError("原生线程身份不符",409);return {hostId:ref.protocol==="openclaw-gateway"?"managed-openclaw":ref.protocol==="opencode-server"?"managed-opencode":ref.protocol==="claude-agent-sdk"?"managed-claude-sdk":ref.protocol==="acp-v1"?"managed-acp":"managed-codex",connectionId:ref.instanceEpoch,sessionId:nativeHumanSession(ref),nativeRequestId:createHash("sha256").update(JSON.stringify([typeof ref.requestId,ref.requestId])).digest("hex")};}

 private bindingIsLive(binding:Binding){if(binding.protocol!=="claude-agent-sdk"&&binding.protocol!=="opencode-server"&&binding.protocol!=="openclaw-gateway")return true;try{this.runtime.nativeHumanChannel(binding.projectId,humanBindingSession(binding));return true;}catch{return false;}}
 listConnections(spaceId:string,caseId:string,cursor?:string,bindingsCursor?:string){

  const boundary=()=>{this.vault.attachmentScope(spaceId);const c=this.vault.caseDispatchState(spaceId,caseId);if(!c)throw new ClientError("事项不存在",404);const s=this.vault.status(),sequence=(this.db.prepare("SELECT sequence FROM personal_human_state WHERE singleton=1").get() as {sequence:number}).sequence;return JSON.stringify([spaceId,caseId,s.nodeId,s.authorityEpoch,s.vaultGeneration,s.restrictionSequence,c.revision,sequence]);};

  const mark=boundary();let after="";

  if(bindingsCursor){try{if(bindingsCursor.length>4096)throw new Error();const parts=bindingsCursor.split(".");if(parts.length!==2)throw new Error();const body=Buffer.from(parts[0]!,"base64url").toString("utf8");if(this.vault.attachmentCursor(body)!==parts[1])throw new Error();const value=JSON.parse(body);if(!Array.isArray(value)||value.length!==2||value[0]!==mark||typeof value[1]!=="string"||!/^[a-f0-9-]{36}$/.test(value[1]))throw new Error();after=value[1];}catch{throw new ClientError("来源绑定页已失效，请重新核对",409);}}

  const rows=this.db.prepare("SELECT id,object_id,quarantined FROM personal_human_sources WHERE space_id=? AND case_id=? AND id>? ORDER BY id LIMIT 51").all(spaceId,caseId,after) as Array<{id:string;object_id:string;quarantined:number}>;

  const bindings=rows.slice(0,50).map(row=>{const item=this.vault.readCaseObject<Binding>(spaceId,row.object_id);if(!item||item.value.id!==row.id||item.value.caseId!==caseId||item.value.spaceId!==spaceId)throw new ClientError("来源绑定正文身份损坏",422);return {id:row.id,projectId:item.value.projectId,...(item.value.protocol==="openclaw-gateway"?{protocol:item.value.protocol,nativeSessionKey:item.value.nativeSessionKey}:((item.value.protocol==="acp-v1"||item.value.protocol==="claude-agent-sdk"||item.value.protocol==="opencode-server")?{protocol:item.value.protocol,nativeSessionId:item.value.nativeSessionId}:{threadId:item.value.threadId})),active:!row.quarantined&&this.active.has(row.id)&&this.bindingIsLive(item.value)};});

  if(!this.runtime.nativeHumanTargets)throw new ClientError("来源目录尚未接通",422);const page=this.runtime.nativeHumanTargets(cursor,20);if(boundary()!==mark)throw new ClientError("来源绑定读取期间权限或连接已变化",409);let bindingsNextCursor:string|null=null;if(rows.length>50){const body=JSON.stringify([mark,bindings.at(-1)!.id]);bindingsNextCursor=Buffer.from(body).toString("base64url")+"."+this.vault.attachmentCursor(body);}return {targets:page.targets,targetNextCursor:page.nextCursor,bindings,bindingsNextCursor};

 }

 unbind(id:string,expected:PersonalWriteBoundary){this.check(expected);const live=this.active.get(id);if(!live)throw new ClientError("原生绑定不存在或已停用",404);

  // One managed process may serve multiple bound threads. Closing it invalidates all such bindings.

  const ids=[...this.active.values()].filter(x=>x.binding.projectId===live.binding.projectId).map(x=>x.binding.id);

  this.vault.withObservedTime(time=>this.db.transaction(()=>{this.check(expected);for(const sourceId of ids){this.db.prepare("UPDATE personal_human_sources SET quarantined=1 WHERE id=?").run(sourceId);this.db.prepare("UPDATE personal_dispatches SET state=CASE WHEN state='pending' THEN 'cancelled' ELSE 'unknown' END,revision=revision+1,updated_at=? WHERE state IN('pending','admitted') AND id IN(SELECT a.dispatch_id FROM personal_human_attempts a JOIN personal_human_requests r ON r.id=a.request_id WHERE r.source_registration_id=?)").run(time,sourceId);this.db.prepare("UPDATE personal_dispatches SET state=CASE WHEN state='pending' THEN 'cancelled' ELSE 'unknown' END,revision=revision+1,updated_at=? WHERE state IN('pending','admitted') AND id IN(SELECT id FROM personal_native_status_compilers WHERE source_registration_id=?)").run(time,sourceId);this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('human.source_unbound',?,0,?)").run(sourceId,time);}}).immediate());

  this.stopProject(live.binding.projectId);return {localBinding:"stopped" as const,remoteState:"unknown" as const};}

 private stopProject(projectId:string){for(const [id,value] of this.active)if(value.binding.projectId===projectId){this.active.delete(id);try{value.unsubscribe();}catch{/* Continue clearing all plaintext references. */}}try{this.runtime.closeNativeHumanRuntime(projectId);}catch{/* An unresponsive source does not regain a local binding. */}}

 private stop(){const projects=new Set([...this.active.values()].map(x=>x.binding.projectId));for(const project of projects)this.stopProject(project);}

 dispose(){this.stopLock();this.stopDeleted();this.stop();}

}

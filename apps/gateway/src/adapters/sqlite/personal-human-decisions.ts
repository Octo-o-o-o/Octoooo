import {randomUUID} from "node:crypto";
import type Database from "better-sqlite3";
import type {NativeHumanChannel,NativeHumanRef} from "@anyvia/connector-api";
import type {PersonalVault} from "./personal-vault.js";
import type {PersonalHumanRequests} from "./personal-human-requests.js";
import type {DecisionAuthentication,DecisionChallenge,DecisionPresentation} from "./human-request-types.js";
import type {PersonalWriteBoundary} from "@anyvia/contracts/types";
import type {DispatchGrantInput,DispatchGrant,DispatchInput,HumanDispatchParticipant,PersonalDispatch} from "./personal-dispatch.js";
import {dispatchEffectDigest} from "./personal-dispatch.js";
import {ClientError} from "../../modules/shared/client-error.js";
/** Authenticated connector registry supplies channels; no URL, source identity or native id comes from Owner input. */
export interface HumanChannelRegistry {channel(registrationId:string,instanceEpoch:string):NativeHumanChannel; executionIdentity(registrationId:string,ref:NativeHumanRef):{hostId:string;connectionId:string;sessionId:string;nativeRequestId:string}}
interface ChallengeBody extends DecisionChallenge {nativeRef:NativeHumanRef;nativeDigest:string;response:unknown;effectDigest:string|null;dispatchId:string|null;proofRef:string|null;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number}
export class PersonalHumanDecisions implements HumanDispatchParticipant {
 constructor(private db:Database.Database,private vault:PersonalVault,private requests:PersonalHumanRequests,private auth:DecisionAuthentication,private channels:HumanChannelRegistry){if(!vault.usesDatabase(db)||!requests.usesDatabase(db))throw new Error("Human decisions must share the authoritative transaction");}
 usesDatabase(db:Database.Database){return this.db===db&&this.vault.usesDatabase(db);}
 private boundary(expected:PersonalWriteBoundary){const s=this.vault.status();if(s.state!=="unlocked")throw new ClientError("请先解锁",423);if(s.restoreQuarantined||!expected||s.nodeId!==expected.nodeId||s.authorityEpoch!==expected.authorityEpoch||s.vaultGeneration!==expected.vaultGeneration||s.restrictionSequence!==expected.restrictionSequence)throw new ClientError("回应权限代次或恢复隔离已变化",409);}
 private principal(challenge?:DecisionChallenge){const p=this.auth.requirePrincipal(),s=this.vault.status();if(p.ownerId!==s.ownerId||!p.sessionId||!p.installationId)throw new ClientError("需要已认证的本人设备会话",403);if(challenge&&(p.ownerId!==challenge.ownerId||p.sessionId!==challenge.sessionId||p.installationId!==challenge.installationId))throw new ClientError("决定挑战属于另一设备会话",403);return p;}
 private needsStepUp(method:string,response:unknown){const r=response as {decision?:unknown}|null;return !(["item/commandExecution/requestApproval","item/fileChange/requestApproval"].includes(method)&&r&&["decline","cancel"].includes(String(r.decision)));}
 private audit(operation:string,id:string,time:number){this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,1,?)").run(operation,id,time);}
 prepare(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary){return this.vault.withObservedTime(time=>this.db.transaction(()=>{
  this.boundary(expected);const p=this.principal(),request=this.requests.get(spaceId,id),c=this.vault.caseDispatchState(spaceId,request.caseId);
  if(request.revision!==revision||request.remoteState.state!=="pending"||request.native.state!=="pending"||request.expiresAt<=time||!c||!["open","active","waiting"].includes(c.state))throw new ClientError("原生请求或事项已失效",409);
  const channel=this.channels.channel(request.sourceRegistrationId,request.native.ref.instanceEpoch),live=channel.snapshot().requests.find(r=>JSON.stringify(r.ref)===JSON.stringify(request.native.ref));
  if(!live||live.state!=="pending"||JSON.stringify(live.params)!==JSON.stringify(request.native.params))throw new ClientError("权威原生请求已变化",409);
  const presentation:DecisionPresentation={id:randomUUID(),requestId:id,requestRevision:revision,nativeRef:structuredClone(request.native.ref),ownerId:p.ownerId,spaceId,caseId:request.caseId,caseRevision:c.revision,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision,body:structuredClone(request.native),renderVersion:"native-structured-v1",createdAt:time,expiresAt:Math.min(time+120000,request.expiresAt)};
  const challenge:ChallengeBody={id:randomUUID(),presentationId:presentation.id,requestId:id,requestRevision:revision,expiresAt:presentation.expiresAt,expected:structuredClone(expected),sessionId:p.sessionId,installationId:p.installationId,ownerId:p.ownerId,consumed:false,nativeRef:structuredClone(request.native.ref),nativeDigest:this.vault.attachmentCursor(JSON.stringify([request.native.ref,request.native.method,request.native.params,request.native.item])),response:null,effectDigest:null,dispatchId:null,proofRef:null,caseRevision:c.revision,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision};
  this.vault.writeCaseObject(spaceId,`case-revision:human-presentation:${presentation.id}`,1,presentation);this.vault.writeCaseObject(spaceId,`human-challenge:${challenge.id}`,1,challenge);
  this.db.prepare("INSERT INTO personal_human_presentations VALUES(?,?,?)").run(presentation.id,id,`case-revision:human-presentation:${presentation.id}`);this.db.prepare("INSERT INTO personal_human_challenges(id,request_id,object_id,consumed) VALUES(?,?,?,0)").run(challenge.id,id,`human-challenge:${challenge.id}`);this.audit("human.presentation_prepared",id,time);return {presentation,challenge:{id:challenge.id,expiresAt:challenge.expiresAt}};
 }).immediate());}
 private challenge(spaceId:string,id:string){const row=this.db.prepare("SELECT object_id,request_id,consumed,quarantined FROM personal_human_challenges WHERE id=?").get(id) as {object_id:string;request_id:string;consumed:number;quarantined:number}|undefined;if(!row)throw new ClientError("决定挑战不存在",404);if(row.quarantined)throw new ClientError("恢复的历史挑战不能再次使用",409);const item=this.vault.readCaseObject<ChallengeBody>(spaceId,row.object_id);if(!item||item.value.id!==id||item.value.requestId!==row.request_id||item.value.consumed!==!!row.consumed)throw new ClientError("决定挑战正文身份损坏",422);return {row,item};}
 stepUpTarget(spaceId:string,challengeId:string,response:unknown,expected:PersonalWriteBoundary){return this.vault.withObservedTime(time=>this.db.transaction(()=>{
  this.boundary(expected);const {item}=this.challenge(spaceId,challengeId),ch=item.value;this.boundary(ch.expected);this.principal(ch);this.auth.verifySession(ch,time);
  const request=this.requests.get(spaceId,ch.requestId),c=this.vault.caseDispatchState(spaceId,request.caseId);if(ch.consumed||ch.expiresAt<=time||request.revision!==ch.requestRevision||request.expiresAt<=time||!c||c.controlGeneration!==ch.controlGeneration||c.hardConstraintsRevision!==ch.hardConstraintsRevision||c.hardConstraintsCount!==0)throw new ClientError("原始呈现或未编译硬限制不允许准备认证",409);
  const valid=this.channels.channel(request.sourceRegistrationId,request.native.ref.instanceEpoch).validateResponse(request.native.ref,response),effectDigest=dispatchEffectDigest({nativeRef:request.native.ref,result:valid});
  if(ch.nativeDigest!==this.vault.attachmentCursor(JSON.stringify([request.native.ref,request.native.method,request.native.params,request.native.item])))throw new ClientError("原始呈现已变化",409);
  return {caseId:request.caseId,challenge:structuredClone(ch),effectDigest};
 }).immediate());}
 stage(spaceId:string,challengeId:string,response:unknown,proofRef:string,expected:PersonalWriteBoundary){return this.vault.withObservedTime(time=>this.db.transaction(()=>{
  if(typeof proofRef!=="string"||proofRef.length>128)throw new ClientError("加强认证凭据引用无效",400);
  this.boundary(expected);const {item,row}=this.challenge(spaceId,challengeId),ch=item.value;this.boundary(ch.expected);this.principal(ch);
  if(ch.consumed||ch.expiresAt<=time)throw new ClientError("决定挑战已消费或过期",409);
  const request=this.requests.get(spaceId,ch.requestId);if(request.revision!==ch.requestRevision)throw new ClientError("所见原始请求已变化",409);
  const channel=this.channels.channel(request.sourceRegistrationId,request.native.ref.instanceEpoch);response=channel.validateResponse(request.native.ref,response);
  const effect={nativeRef:request.native.ref,result:response},effectDigest=dispatchEffectDigest(effect);
  // Native questions may themselves encode an app/tool approval. Until risk compilation exists, all decisions require operation-bound strong proof.
  this.auth.verifySession(ch,time);
  if(this.needsStepUp(request.native.method,response))this.auth.verifyStepUp(proofRef,ch,effectDigest);
  if(ch.effectDigest!==null&&ch.effectDigest!==effectDigest)throw new ClientError("同一挑战不能交换实际决定",409);
  ch.response=structuredClone(response);ch.effectDigest=effectDigest;ch.proofRef=proofRef;this.vault.writeCaseObject(spaceId,row.object_id,item.revision+1,ch);this.audit("human.choice_prepared",ch.requestId,time);
  return {challengeId,effect,effectDigest,requestId:ch.requestId,expiresAt:ch.expiresAt,caseId:request.caseId,controlGeneration:ch.controlGeneration,hardConstraintsRevision:ch.hardConstraintsRevision};
 }).immediate());}
 submit(dispatch:PersonalDispatch,spaceId:string,challengeId:string,response:unknown,proofRef:string,expected:PersonalWriteBoundary){
  if(!dispatch.usesDatabase(this.db))throw new ClientError("回应与出站权威数据库不同",409);
  this.boundary(expected);const {item}=this.challenge(spaceId,challengeId),ch=item.value;this.principal(ch);
  const existing=this.db.prepare("SELECT dispatch_id FROM personal_human_attempts WHERE decision_id=?").get(challengeId) as {dispatch_id:string}|undefined;
  if(existing){if(dispatchEffectDigest({nativeRef:ch.nativeRef,result:response})!==ch.effectDigest)throw new ClientError("重复回应的内容不同",409);return dispatch.inspect(existing.dispatch_id);}
  return dispatch.createEnqueueAtomic(() => {
    const choice=this.stage(spaceId,challengeId,response,proofRef,expected),request=this.requests.get(spaceId,choice.requestId),identity=this.channels.executionIdentity(request.sourceRegistrationId,request.native.ref);
    return {grant:{...identity,spaceId,purpose:"native_response",recordIds:[],parameterDigest:choice.effectDigest,expiresAt:choice.expiresAt,maxCalls:1,maxCostMicros:0,costUnit:"decision-delivery-only",caseBinding:{caseId:request.caseId,spaceId,controlGeneration:choice.controlGeneration,hardConstraintsRevision:choice.hardConstraintsRevision},humanBinding:{requestId:request.id,challengeId}},
      intent:{id:challengeId,...identity,recordRevisions:{},expiresAt:choice.expiresAt,maxCostMicros:0,payload:choice.effect}};
  });
 }
 validate(grant:DispatchGrantInput,time:number,dispatchId?:string):void{
  if(!this.db.inTransaction||!grant.humanBinding)throw new ClientError("本人回应须使用唯一出站事务",409);const {item}=this.challenge(grant.spaceId,grant.humanBinding.challengeId),ch=item.value;this.boundary(ch.expected);
  const request=this.requests.get(grant.spaceId,ch.requestId),c=this.vault.caseDispatchState(grant.spaceId,request.caseId);
  if(grant.humanBinding.requestId!==ch.requestId||ch.expiresAt<=time||request.expiresAt<=time||request.remoteState.state!=="pending"||request.native.state!=="pending"||!c||c.controlGeneration!==ch.controlGeneration||c.hardConstraintsRevision!==ch.hardConstraintsRevision||!grant.caseBinding||grant.caseBinding.caseId!==request.caseId||grant.parameterDigest!==ch.effectDigest||ch.proofRef===null||grant.expiresAt>ch.expiresAt||grant.maxCalls!==1||grant.purpose!=="native_response"||grant.recordIds.length!==0||ch.consumed&&ch.dispatchId!==dispatchId)throw new ClientError("本人回应授权、范围或挑战已失效",409);
  if(ch.nativeDigest!==this.vault.attachmentCursor(JSON.stringify([request.native.ref,request.native.method,request.native.params,request.native.item])))throw new ClientError("原生效果或原始上下文已变化",409);
  if(!ch.consumed&&request.revision!==ch.requestRevision)throw new ClientError("原始呈现已失效",409);
  const identity=this.channels.executionIdentity(request.sourceRegistrationId,request.native.ref);if(identity.hostId!==grant.hostId||identity.connectionId!==grant.connectionId||identity.sessionId!==grant.sessionId||identity.nativeRequestId!==grant.nativeRequestId)throw new ClientError("回应执行宿主或原生请求绑定不符",409);
  if(this.db.prepare("SELECT 1 FROM personal_human_attempts h JOIN personal_dispatches d ON d.id=h.dispatch_id WHERE h.request_id=? AND d.state IN ('admitted','unknown') AND d.id!=? LIMIT 1").get(ch.requestId,dispatchId??""))throw new ClientError("此前回应结果未知，请先对账",409);
  const channel=this.channels.channel(request.sourceRegistrationId,request.native.ref.instanceEpoch);channel.validateResponse(request.native.ref,ch.response);
  // Proof validity must be checked again at final admission and consumption, not only when the UI prepared it.
  this.auth.verifySession(ch,time);
  if(this.needsStepUp(request.native.method,ch.response))this.auth.verifyStepUp(ch.proofRef,ch,grant.parameterDigest);
 }
 commitEnqueue(grant:DispatchGrant,input:DispatchInput,time:number):void{
  this.validate(grant,time,input.id);const {item,row}=this.challenge(grant.spaceId,grant.humanBinding!.challengeId),ch=item.value;if(ch.consumed)throw new ClientError("决定挑战已消费",409);
  if(dispatchEffectDigest(input.payload)!==ch.effectDigest)throw new ClientError("实际回应与所见决定不符",409);ch.consumed=true;ch.dispatchId=input.id;this.vault.writeCaseObject(grant.spaceId,row.object_id,item.revision+1,ch);this.db.prepare("UPDATE personal_human_challenges SET consumed=1 WHERE id=? AND consumed=0").run(ch.id);
  this.db.prepare("INSERT INTO personal_human_attempts VALUES(?,?,?)").run(input.id,ch.requestId,ch.id);this.audit("human.decision_enqueued",ch.requestId,time);
  this.requests.recordDecision(grant.spaceId,ch.requestId,ch.requestRevision,ch.id,ch.presentationId,ch.response,input.id,time);
 }
}

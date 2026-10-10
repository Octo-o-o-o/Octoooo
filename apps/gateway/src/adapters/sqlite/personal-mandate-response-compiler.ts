import type Database from 'better-sqlite3';
import type {PersonalHumanRequest,PersonalCommunicationHost,PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {PersonalVault} from './personal-vault.js';
import type {PersonalHumanRequests} from './personal-human-requests.js';
import type {HumanChannelRegistry} from './personal-human-decisions.js';
import type {CompiledMandateAction,MandateExecutionVerifier} from './mandate-types.js';
import {dispatchEffectDigest} from './personal-dispatch.js';
import {ClientError} from '../../modules/shared/client-error.js';
export interface MandateResponseCompileInput {
 clientId:string;spaceId:string;caseId:string;caseRevision:number;requestId:string;requestRevision:number;
 kind:'answer_confirmed'|'choose_within_mandate';
 /** Exact owner-authored response, never an untrusted model-selected response. */
 response?:unknown;
 /** Deterministic priority over this single frozen native command/file effect. Session-level approvals are excluded. */
 preferredDecisions?:Array<'decline'|'cancel'|'accept'>;
 expiresAt:number;expected:PersonalWriteBoundary;
}
export interface FrozenMandateResponse {
 id:string;spaceId:string;caseId:string;requestId:string;requestRevision:number;inputDigest:string;
 expected:PersonalWriteBoundary;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number;
 native:PersonalHumanRequest['native'];sourceRegistrationId:string;response:unknown;descriptor:CompiledMandateAction;
}
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
function fail(message:string,status=409):never {throw new ClientError(message,status);}
const hash=dispatchEffectDigest;
/** Frozen effect compiler: no model, private memory, free-running planner, or invented source capability. */
export class PersonalMandateResponseCompiler implements MandateExecutionVerifier {
 constructor(private db:Database.Database,private vault:PersonalVault,private requests:Pick<PersonalHumanRequests,"usesDatabase"|"get">,private channels:HumanChannelRegistry){if(!vault.usesDatabase(db)||!requests.usesDatabase(db))throw Error('Mandate response database mismatch');}
 usesDatabase(db:Database.Database){return db===this.db;}
 owns(ref:string){return !!this.db.prepare('SELECT 1 FROM personal_mandate_responses WHERE id=?').get(ref);}
 private boundary(expected:PersonalWriteBoundary){const s=this.vault.status();if(s.state!=='unlocked')fail('请先解锁',423);if(s.restoreQuarantined||s.nodeId!==expected.nodeId||s.authorityEpoch!==expected.authorityEpoch||s.vaultGeneration!==expected.vaultGeneration||s.restrictionSequence!==expected.restrictionSequence)fail('代表回应权限代次或恢复隔离已变化');}
 private host(spaceId:string,caseId:string){const c=this.vault.readCaseObject<{communicationHost:PersonalCommunicationHost;hostRevision?:number}>(spaceId,caseId);if(!c)fail('事项不存在',404);return {revision:c.value.hostRevision??1,key:c.value.communicationHost==='owner'?'owner':`source:${c.value.communicationHost.registrationId}:${c.value.communicationHost.registryRevision}`};}
 private source(request:PersonalHumanRequest){
  const channel=this.channels.channel(request.sourceRegistrationId,request.native.ref.instanceEpoch),live=channel.snapshot().requests.find(r=>hash(r.ref)===hash(request.native.ref));
  if(!live||live.state!=='pending'||request.remoteState.state!=='pending'||request.native.state!=='pending'||hash([live.method,live.params,live.item,live.contextComplete])!==hash([request.native.method,request.native.params,request.native.item,request.native.contextComplete]))fail('代表回应的权威原生来源已变化');
  return channel;
 }
 compile(input:MandateResponseCompileInput):CompiledMandateAction {
  if(!input||Object.keys(input).some(k=>!['clientId','spaceId','caseId','caseRevision','requestId','requestRevision','kind','response','preferredDecisions','expiresAt','expected'].includes(k))||![input.clientId,input.caseId,input.requestId].every(uuid)||typeof input.spaceId!=='string'||!input.spaceId.trim()||input.spaceId.length>128||![input.caseRevision,input.requestRevision,input.expiresAt].every(v=>Number.isSafeInteger(v)&&v>0)||!input.expected||!['answer_confirmed','choose_within_mandate'].includes(input.kind))fail('代表回应编译输入无效',400);
  return this.vault.withObservedTime((time,wall)=>this.db.transaction(()=>{
   this.boundary(input.expected);this.vault.assertOwnerWriteBoundary(input.expected);if(wall<time)fail('时钟回拨，暂停新代表编译');
   const inputDigest=hash(input);if(this.owns(input.clientId)){const old=this.frozen(input.clientId);if(old.inputDigest!==inputDigest)fail('代表编译标识已有不同内容');return this.verify(input.clientId);}
   const request=this.requests.get(input.spaceId,input.requestId),c=this.vault.caseDispatchState(input.spaceId,input.caseId);
   if(request.caseId!==input.caseId||request.revision!==input.requestRevision||!c||c.revision!==input.caseRevision||c.hardConstraintsCount!==0||!['open','active','waiting'].includes(c.state))fail('事项、请求版本或未编译硬限制不允许代表');
   if(input.expiresAt<=time||input.expiresAt>Math.min(request.expiresAt,time+600000))fail('代表回应期限须在当前原生请求十分钟期限以内',400);
   const channel=this.source(request),native=request.native;
   if(native.ref.protocol&&native.ref.protocol!=='codex-app-server')fail('此协议尚无受信代表效果编译器，请本人回应',422);
   let response:unknown,selection:string;
   if(input.kind==='answer_confirmed'){
    if(input.preferredDecisions!==undefined||input.response===undefined||native.method!=='item/tool/requestUserInput'||!Array.isArray(native.params.questions)||native.params.questions.some(q=>!q||typeof q!=='object'||(q as {isSecret?:unknown}).isSecret===true))fail('仅支持本人确认的非秘密原生问题答案',422);
    response=channel.validateResponse(native.ref,input.response);selection='owner_confirmed_exact_answer';
   }else{
    if(input.response!==undefined||!Array.isArray(input.preferredDecisions)||!input.preferredDecisions.length||input.preferredDecisions.length>3||new Set(input.preferredDecisions).size!==input.preferredDecisions.length||input.preferredDecisions.some(v=>!['accept','decline','cancel'].includes(v))||!['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(native.method)||!native.contextComplete)fail('有限代选只支持完整呈现的单次原生命令或文件效果',422);
    // Freeze every authorized option and its same exact tool effect. No fallback if an option is stale.
    for(const choice of input.preferredDecisions)channel.validateResponse(native.ref,{decision:choice});
    if(native.method==='item/commandExecution/requestApproval'&&(typeof native.params.command!=='string'||typeof native.params.cwd!=='string'))fail('缺少确切命令及工作目录，不能代选',422);
    if(native.method==='item/fileChange/requestApproval'&&(!native.item||!Array.isArray(native.item.changes)||native.params.grantRoot!=null))fail('缺少完整文件变更，不能代选',422);
    response={decision:input.preferredDecisions[0]};selection='first_in_owner_frozen_priority';
   }
   const parameters={nativeMethod:native.method,originalRequest:JSON.stringify(native.params),originalItem:JSON.stringify(native.item),response:JSON.stringify(response),selection,allowedPriority:JSON.stringify(input.preferredDecisions??[])};
   if(Object.values(parameters).some(v=>Buffer.byteLength(v)>4096))fail('原始效果过大，不能省略呈现；请本人回应',413);
   const host=this.host(input.spaceId,input.caseId),identity=this.channels.executionIdentity(request.sourceRegistrationId,native.ref),payload={nativeRef:structuredClone(native.ref),result:response};
   const descriptor:CompiledMandateAction={ref:input.clientId,caseId:input.caseId,spaceId:input.spaceId,hostRevision:host.revision,...identity,nativeSourceRef:request.sourceRegistrationId,kind:input.kind,purpose:input.kind==='answer_confirmed'?'mandate_exact_native_answer':'mandate_exact_native_choice',parameterDigest:hash(payload),recordIds:[],processorReadGrantIds:[],recipientDisclosureGrantIds:[],effectSchemaDigest:hash(['owned-native-response-v1',native.method,native.params,native.item,parameters.allowedPriority]),expiresAt:input.expiresAt,communicationHostKey:host.key,compilerVersion:'owned-native-response-v1',triggerRef:request.id,causalRootRef:request.id,workUnits:1,effectPresentation:{operation:native.method,target:identity.sessionId+':'+identity.nativeRequestId,recipient:`native-source:${request.sourceRegistrationId}`,parameters}};
   const frozen:FrozenMandateResponse={id:input.clientId,spaceId:input.spaceId,caseId:input.caseId,requestId:request.id,requestRevision:request.revision,inputDigest,expected:structuredClone(input.expected),caseRevision:c.revision,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision,native:structuredClone(native),sourceRegistrationId:request.sourceRegistrationId,response:structuredClone(response),descriptor};
   this.vault.writeCaseObject(input.spaceId,`mandate-response:${input.clientId}`,1,frozen);
   this.db.prepare('INSERT INTO personal_mandate_responses(id,space_id,case_id,request_id,object_id,input_digest) VALUES(?,?,?,?,?,?)').run(input.clientId,input.spaceId,input.caseId,request.id,`mandate-response:${input.clientId}`,inputDigest);
   this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('mandate.response_compiled',?,1,?)").run(input.clientId,time);
   return structuredClone(descriptor);
  }).immediate());
 }
 frozen(ref:string):FrozenMandateResponse {
  if(!uuid(ref))fail('代表编译引用无效',400);
  const row=this.db.prepare('SELECT * FROM personal_mandate_responses WHERE id=?').get(ref) as {space_id:string;case_id:string;request_id:string;object_id:string;input_digest:string;erased:number;quarantined:number}|undefined;
  if(!row||row.erased||row.quarantined||row.object_id!==`mandate-response:${ref}`)fail('代表回应编译已失效');
  const item=this.vault.readCaseObject<FrozenMandateResponse>(row.space_id,row.object_id),f=item?.value;
  if(!f||item!.revision!==1||f.id!==ref||f.spaceId!==row.space_id||f.caseId!==row.case_id||f.requestId!==row.request_id||f.inputDigest!==row.input_digest||f.descriptor.ref!==ref||f.descriptor.spaceId!==f.spaceId||f.descriptor.caseId!==f.caseId||!['answer_confirmed','choose_within_mandate'].includes(f.descriptor.kind))fail('代表回应编译身份损坏',422);
  return structuredClone(f);
 }
 verify(ref:string):CompiledMandateAction {
  const f=this.frozen(ref);this.boundary(f.expected);
  const c=this.vault.caseDispatchState(f.spaceId,f.caseId);if(!c||c.controlGeneration!==f.controlGeneration||c.hardConstraintsRevision!==f.hardConstraintsRevision||c.hardConstraintsCount!==0||!["open","active","waiting"].includes(c.state))fail("事项已接管、暂停或权限变化");
  const request=this.requests.get(f.spaceId,f.requestId),channel=this.source(request),host=this.host(f.spaceId,f.caseId),identity=this.channels.executionIdentity(request.sourceRegistrationId,request.native.ref);
  const ownQueued=request.localDecision?.actor==='representative'&&request.localDecision.id===ref&&request.localDecision.presentationRevision===f.requestRevision&&request.revision===f.requestRevision+1;
  if((request.revision!==f.requestRevision&&!ownQueued)||request.sourceRegistrationId!==f.sourceRegistrationId||hash([request.native.ref,request.native.method,request.native.params,request.native.item])!==hash([f.native.ref,f.native.method,f.native.params,f.native.item])||host.key!==f.descriptor.communicationHostKey||host.revision!==f.descriptor.hostRevision||Object.entries(identity).some(([k,v])=>f.descriptor[k as keyof CompiledMandateAction]!==v))fail('代表效果、原生版本或主持权已变化');
  if(hash({nativeRef:request.native.ref,result:channel.validateResponse(request.native.ref,f.response)})!==f.descriptor.parameterDigest)fail('代表冻结参数已变化',422);
  return structuredClone(f.descriptor);
 }
}

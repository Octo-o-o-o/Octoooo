import {createHash} from "node:crypto";
import type Database from "better-sqlite3";
import type {PersonalWriteBoundary,PersonalCommunicationHost} from "@anyvia/contracts/types";
import type {PersonalVault} from "./personal-vault.js";
import type {CompiledMandateAction,MandateExecutionVerifier} from "./mandate-types.js";
import {dispatchEffectDigest} from "./personal-dispatch.js";
import {ClientError} from "../../modules/shared/client-error.js";
interface Source {registrationId:string;projectId:string;threadId:string;instanceEpoch:string;caseId:string;spaceId:string;ownerId:string;hostId:string;expected:PersonalWriteBoundary;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number}
interface Sources {statusBinding(registrationId:string):Source}
interface FrozenStatus {id:string;spaceId:string;caseId:string;inputDigest:string;source:Source;descriptor:CompiledMandateAction}
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const uuid=(v:unknown):v is string=>typeof v==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
/** A deterministic descriptor, never inferred from a model or user-supplied effect fields. */
export class PersonalNativeStatusCompiler implements MandateExecutionVerifier {
 constructor(private db:Database.Database,private vault:PersonalVault,private sources:Sources){if(!vault.usesDatabase(db))throw new Error("Native status compiler database mismatch");}
 private boundary(expected:PersonalWriteBoundary){const s=this.vault.status();if(s.state!=="unlocked")throw new ClientError("请先解锁",423);if(s.restoreQuarantined||JSON.stringify([s.nodeId,s.authorityEpoch,s.vaultGeneration,s.restrictionSequence])!==JSON.stringify([expected.nodeId,expected.authorityEpoch,expected.vaultGeneration,expected.restrictionSequence]))throw new ClientError("节点行动权已变化",409);}
 private host(spaceId:string,caseId:string){const c=this.vault.readCaseObject<{communicationHost:PersonalCommunicationHost;hostRevision?:number}>(spaceId,caseId);if(!c)throw new ClientError("事项不存在",404);return {revision:c.value.hostRevision??1,key:c.value.communicationHost==="owner"?"owner":`source:${c.value.communicationHost.registrationId}:${c.value.communicationHost.registryRevision}`};}
 compile(input:{clientId:string;spaceId:string;caseId:string;caseRevision:number;registrationId:string;expiresAt:number;expected:PersonalWriteBoundary}):CompiledMandateAction{
  if(!input||Object.keys(input).some(k=>!["clientId","spaceId","caseId","caseRevision","registrationId","expiresAt","expected"].includes(k))||!uuid(input.clientId)||!uuid(input.caseId)||!uuid(input.registrationId)||typeof input.spaceId!=="string"||!input.spaceId.trim()||input.spaceId.length>128||!Number.isSafeInteger(input.caseRevision)||input.caseRevision<1||!Number.isSafeInteger(input.expiresAt)||!input.expected)throw new ClientError("状态查询编译输入无效");
  return this.vault.withObservedTime(time=>this.db.transaction(()=>{
   this.boundary(input.expected);const source=this.sources.statusBinding(input.registrationId),c=this.vault.caseDispatchState(input.spaceId,input.caseId);
   if(source.spaceId!==input.spaceId||source.caseId!==input.caseId||!c||c.revision!==input.caseRevision||c.hardConstraintsCount!==0||!["open","active","waiting"].includes(c.state))throw new ClientError("事项、原生来源或未编译硬规则不允许查询",409);
   if(input.expiresAt<=time||input.expiresAt>time+3600000)throw new ClientError("查询编译期限须在一小时以内");
   const inputDigest=hash([input.spaceId,input.caseId,input.caseRevision,input.registrationId,input.expiresAt,input.expected]),old=this.db.prepare("SELECT input_digest FROM personal_native_status_compilers WHERE id=?").get(input.clientId) as {input_digest:string}|undefined;
   if(old){if(old.input_digest!==inputDigest)throw new ClientError("查询编译标识内容不同",409);return this.verify(input.clientId);}
   const host=this.host(input.spaceId,input.caseId),parameters={threadId:source.threadId,includeTurns:false},parameterDigest=dispatchEffectDigest(parameters);
   const descriptor:CompiledMandateAction={ref:input.clientId,caseId:input.caseId,spaceId:input.spaceId,hostRevision:host.revision,hostId:source.hostId,connectionId:source.instanceEpoch,sessionId:source.threadId,nativeRequestId:null,nativeSourceRef:source.registrationId,kind:"query_status",purpose:"query_owned_thread_status",parameterDigest,recordIds:[],processorReadGrantIds:[],recipientDisclosureGrantIds:[],effectSchemaDigest:hash(["codex.thread/read","threadId:string","includeTurns:false","status-only-v1"]),expiresAt:input.expiresAt,communicationHostKey:host.key,compilerVersion:"owned-codex-status-v1",triggerRef:input.clientId,causalRootRef:input.clientId,workUnits:1,effectPresentation:{operation:"thread/read",target:source.threadId,recipient:`managed-installation:${source.registrationId}`,parameters}};
   const frozen:FrozenStatus={id:input.clientId,spaceId:input.spaceId,caseId:input.caseId,inputDigest,source,descriptor};
   this.vault.writeCaseObject(input.spaceId,`native-status-compiler:${input.clientId}`,1,frozen);
   this.db.prepare("INSERT INTO personal_native_status_compilers(id,space_id,case_id,object_id,input_digest,source_registration_id) VALUES(?,?,?,?,?,?)").run(input.clientId,input.spaceId,input.caseId,`native-status-compiler:${input.clientId}`,inputDigest,source.registrationId);
   this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('mandate.status_compiled',?,1,?)").run(input.clientId,time);return structuredClone(descriptor);
  }).immediate());
 }
 binding(ref:string):Source {this.verify(ref);const row=this.db.prepare("SELECT space_id,object_id FROM personal_native_status_compilers WHERE id=?").get(ref) as {space_id:string;object_id:string};const f=this.vault.readCaseObject<FrozenStatus>(row.space_id,row.object_id);if(!f)throw new ClientError("查询编译不可读",409);return structuredClone(f.value.source);}
 verify(ref:string):CompiledMandateAction{
  if(!uuid(ref))throw new ClientError("查询编译引用无效",409);
  const row=this.db.prepare("SELECT space_id,case_id,object_id,input_digest,source_registration_id,erased,quarantined FROM personal_native_status_compilers WHERE id=?").get(ref) as {space_id:string;case_id:string;object_id:string;input_digest:string;source_registration_id:string;erased:number;quarantined:number}|undefined;
  if(!row||row.erased||row.quarantined||row.object_id!==`native-status-compiler:${ref}`)throw new ClientError("查询编译已失效",409);
  const item=this.vault.readCaseObject<FrozenStatus>(row.space_id,row.object_id),f=item?.value;
  if(!f||f.id!==ref||f.spaceId!==row.space_id||f.caseId!==row.case_id||f.inputDigest!==row.input_digest||f.source.registrationId!==row.source_registration_id||f.descriptor.ref!==ref||f.descriptor.caseId!==f.caseId||f.descriptor.spaceId!==f.spaceId||f.descriptor.kind!=="query_status")throw new ClientError("查询编译身份损坏",422);
  this.boundary(f.source.expected);const current=this.sources.statusBinding(f.source.registrationId);
  if(JSON.stringify(current)!==JSON.stringify(f.source))throw new ClientError("查询编译的原生来源或事项已变化",409);
  const host=this.host(f.spaceId,f.caseId);if(host.key!==f.descriptor.communicationHostKey||host.revision!==f.descriptor.hostRevision)throw new ClientError("主持权已变化",409);
  return structuredClone(f.descriptor);
 }
}

import {eraseCaseMaintenance} from './personal-maintenance-erasure.js';
import {eraseCaseOpenClawInvocations} from "./personal-openclaw-invocations-erasure.js";
import {eraseCaseSaydoEvents} from './personal-saydo-event-erasure.js';
import {eraseCaseDeviceGrants} from "./personal-device-erasure.js";
import {eraseCaseOpenCodeInvocations} from "./personal-opencode-invocations-erasure.js";
import {eraseCaseConnectionHumanStarts} from "./personal-connection-human-erasure.js";
import {eraseCaseClaudeInvocations} from "./personal-claude-invocations-erasure.js";
import {eraseCaseAcpInvocations} from "./personal-acp-invocations-erasure.js";
import {eraseCaseNativeStatus} from "./personal-native-status-erasure.js";
import { eraseCaseHumanRequests } from "./personal-human-requests.js";
import { erasePersonalDataScope } from "./personal-data-cleanup.js";
import { eraseCaseMandates } from "./personal-mandates.js";
import type { CommunicationHost, CommunicationHostRegistry } from "./mandate-types.js";
import { PersonalObligations, eraseCaseResponsibilities } from "./personal-obligations.js";
import type { PersonalCaseConclusionInput } from "@anyvia/contracts/types";
import { timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";
import { tightenCaseDispatches, redactCaseDispatchPayloads } from "./personal-dispatch.js";
import { ClientError } from "../../modules/shared/client-error.js";
import type { PersonalVault } from "./personal-vault.js";
import type { PersonalCase, PersonalCaseInput, PersonalCaseState, PersonalWriteBoundary } from "@anyvia/contracts/types";
export type { PersonalCase } from "@anyvia/contracts/types";
type CaseInput = PersonalCaseInput;
type CaseState = PersonalCaseState;
type Projection = { hard_constraints_count:number; input_digest: string; state: CaseState | "deleted"; id: string; space_id: string; revision: number; control_generation: number; hard_constraints_revision: number };
/** Encrypted local aggregate; native execution facts arrive through separate authenticated adapters. */
export class PersonalCases {
  private deletionListeners=new Set<(spaceId:string,id:string)=>void>();
  onDeleted(listener:(spaceId:string,id:string)=>void){this.deletionListeners.add(listener);return()=>this.deletionListeners.delete(listener);}
  constructor(private readonly db: Database.Database, private readonly vault: PersonalVault,private readonly hostRegistry:CommunicationHostRegistry={resolve(){throw new ClientError("原生来源主持登记尚未接通",422);}}) {
    if (!vault.usesDatabase(db)) throw new Error("Case service must share vault database");
  }
  usesDatabase(db:Database.Database):boolean{return this.db===db&&this.vault.usesDatabase(db);}
  obligations():PersonalObligations {return new PersonalObligations(this.db,this.vault,this);}
  private owner(actor: string) { if (actor !== "owner") throw new ClientError("需要本人操作", 403); }
  private boundary(expected?: PersonalWriteBoundary): void {
    if (expected === undefined) return; // Trusted in-process callers; HTTP always requires this binding.
    const current = this.vault.status();
    if (current.state !== "unlocked") throw new ClientError("请先解锁个人资料库", 423);
    if (expected.nodeId !== current.nodeId || expected.authorityEpoch !== current.authorityEpoch ||
      expected.vaultGeneration !== current.vaultGeneration || expected.restrictionSequence !== current.restrictionSequence)
      throw new ClientError("事项请求的节点或权限代次已变化，请重新核对", 409);
  }
  private text(value: unknown, max = 8192): string { if (typeof value !== "string" || !value.trim() || Buffer.byteLength(value,"utf8") > max || value.includes("\0")) throw new ClientError("事项文本无效"); return value; }
  private lines(value: unknown): string[] { if (!Array.isArray(value) || value.length > 64) throw new ClientError("事项规则列表无效"); return value.map(v => this.text(v, 2048)); }
  /** Reserve the largest allowed future control, including JSON escapes and safe-integer growth. */
  private reserveControlCapacity(value: PersonalCase): void {
    const worst = { ...value, state: "abandoned", revision: Number.MAX_SAFE_INTEGER,
      controlGeneration: Number.MAX_SAFE_INTEGER, hardConstraintsRevision: Number.MAX_SAFE_INTEGER,
      createdAt: Number.MAX_SAFE_INTEGER, updatedAt: Number.MAX_SAFE_INTEGER,
      latestAmendment: value.latestAmendment ? {...value.latestAmendment,revision:Number.MAX_SAFE_INTEGER} : null,
      // A one-byte control character serializes as six ASCII bytes. This is the maximum
      // JSON expansion for any valid 2048-byte UTF8 reason, and NUL is already forbidden.
      lastControlReason: "\u0001".repeat(2048) };
    if (Buffer.byteLength(JSON.stringify(worst), "utf8") > 32768)
      throw new ClientError("事项正文须在32KiB内为完整控制理由预留空间，请缩减后提交",413);
  }
  private write(value: PersonalCase, operation: string, inputDigest?: string) {
    if (Buffer.byteLength(JSON.stringify(value),"utf8") > 32768) throw new ClientError("事项正文超出32KiB预算，请缩减后提交",413);
    this.vault.writeCaseObject(value.spaceId, value.id, value.revision, value);
    // Immutable encrypted snapshot per observed revision, not plaintext event/audit payload.
    const objectId = `case-revision:${value.id}:${value.revision}`;
    this.vault.writeCaseObject(value.spaceId, objectId, 1, value);
    this.db.prepare("INSERT INTO personal_case_revisions VALUES(?,?,?,?)").run(value.id, value.revision, objectId, value.updatedAt);
    this.db.prepare("INSERT INTO personal_cases VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,state=excluded.state,control_generation=excluded.control_generation,hard_constraints_revision=excluded.hard_constraints_revision,hard_constraints_count=excluded.hard_constraints_count,updated_at=excluded.updated_at").run(value.id, value.spaceId, value.revision, value.state, value.controlGeneration, value.hardConstraintsRevision, value.hardConstraints.length, value.createdAt, value.updatedAt, inputDigest ?? (this.db.prepare("SELECT input_digest FROM personal_cases WHERE id=?").get(value.id) as {input_digest:string}).input_digest);
    this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(operation, value.id, value.revision, value.updatedAt);
  }
  create(input: CaseInput, actor: string, expected?: PersonalWriteBoundary): PersonalCase {
    this.owner(actor);
    if (!input || typeof input !== "object" || Object.keys(input).some(k=>!["clientId","spaceId","rawStatement","interpretation","expectations","hardConstraints"].includes(k)) || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(input.clientId)) throw new ClientError("事项创建身份无效");
    const rawStatement = this.text(input.rawStatement), expectations = this.lines(input.expectations), hardConstraints = this.lines(input.hardConstraints);
    const interpretation = input.interpretation === undefined ? null : { text: this.text(input.interpretation), status: "candidate" as const };
    this.vault.attachmentScope(input.spaceId);
    return this.vault.withObservedTime(time => this.db.transaction(() => {
      this.boundary(expected);
      const digest = this.vault.attachmentCursor(JSON.stringify(["case-create-v1",input.spaceId,rawStatement,interpretation,expectations,hardConstraints]));
      const existing = this.db.prepare("SELECT * FROM personal_cases WHERE id=?").get(input.clientId) as Projection | undefined;
      if (existing) {
        if (existing.state === "deleted" || existing.space_id !== input.spaceId || existing.input_digest !== digest) throw new ClientError("事项提交标识已使用或内容不同",409);
        return this.get(input.spaceId,input.clientId);
      }
      const status = this.vault.status();
      const value: PersonalCase = { id: input.clientId, spaceId: input.spaceId, revision: 1, state: "open", controlGeneration: 1, hardConstraintsRevision: 1,
        originOwner: { kind: "anyvia", nodeId: status.nodeId! }, communicationHost: "owner", rawStatement, interpretation, expectations, hardConstraints,
        latestAmendment: null, lastControlReason: null, remote: { state: "unknown", nativeRef: null }, executionConnected: false, createdAt: time, updatedAt: time };
      this.reserveControlCapacity(value); this.write(value, "case.created", digest); return value;
    }).immediate());
  }
  get(spaceId: string, id: string): PersonalCase {
    this.vault.attachmentScope(spaceId);
    const readWatermark = JSON.stringify(this.watermark(spaceId));
    const row = this.db.prepare("SELECT * FROM personal_cases WHERE id=? AND space_id=?").get(id, spaceId) as Projection | undefined;
    if (!row || row.state === "deleted") throw new ClientError("事项不存在", 404);
    const value = this.vault.readCaseObject<PersonalCase>(spaceId, id);
    if (!value || value.revision !== row.revision || value.value.id !== id || value.value.spaceId !== spaceId || value.value.controlGeneration !== row.control_generation || value.value.hardConstraintsRevision !== row.hard_constraints_revision || value.value.state !== row.state || value.value.hardConstraints.length !== row.hard_constraints_count) throw new ClientError("事项身份或版本损坏", 422);
    if (readWatermark !== JSON.stringify(this.watermark(spaceId))) throw new ClientError("事项读取期间已变化",409);
    return value.value;
  }
  amend(spaceId: string, id: string, revision: number, input: { statement: string; expectations: string[]; hardConstraints: string[] }, actor: string, expected?: PersonalWriteBoundary) {
    this.owner(actor); if (!input || Object.keys(input).some(k=>!["statement","expectations","hardConstraints"].includes(k))) throw new ClientError("事项修订字段无效"); const statement = this.text(input.statement), expectations = this.lines(input.expectations), hardConstraints = this.lines(input.hardConstraints);
    return this.change(spaceId, id, revision, "case.amended", (value) => {
      if (value.state === "closed" || value.state === "abandoned") throw new ClientError("终态事项需显式重开", 409);
      value.latestAmendment = { revision: value.revision, text: statement }; value.expectations = expectations; value.hardConstraints = hardConstraints;
      value.controlGeneration++; value.hardConstraintsRevision++; value.interpretation = null;
      this.reserveControlCapacity(value);
    }, expected);
  }
  control(spaceId: string, id: string, revision: number, action: "pause" | "takeover" | "resume", reason: string, actor: string, expected?: PersonalWriteBoundary) {
    this.owner(actor); this.text(reason, 2048);
    if (!["pause", "takeover", "resume"].includes(action)) throw new ClientError("未知事项操作");
    return this.change(spaceId, id, revision, `case.${action}`, value => {
      if (value.state === "closed" || value.state === "abandoned") throw new ClientError("终态事项需显式重开", 409);
      if (action !== "resume" && value.state === "paused") throw new ClientError("事项已暂停",409);
      if (action === "resume" && value.state !== "paused") throw new ClientError("仅能恢复已暂停事项", 409);
      value.state = action === "resume" ? "open" : "paused"; value.controlGeneration++; value.lastControlReason = reason;
      // Resume does not restore any grant or assert native execution.
    }, expected);
  }
  private watermark(spaceId: string) {
    const status = this.vault.attachmentScope(spaceId);
    const sequence = (this.db.prepare("SELECT sequence FROM personal_case_state WHERE singleton=1").get() as {sequence:number}).sequence;
    return [status.nodeId,spaceId,status.vaultGeneration,status.restrictionSequence,sequence];
  }
  private decode(cursor: string | undefined, binding: unknown[], fallback: string | number): string | number {
    if (cursor === undefined) return fallback;
    if (typeof cursor !== "string" || cursor.length > 2048 || !/^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/.test(cursor)) throw new ClientError("事项游标无效",409);
    const [encoded,signature] = cursor.split(".") as [string,string];
    if (!timingSafeEqual(Buffer.from(this.vault.attachmentCursor(encoded),"hex"),Buffer.from(signature,"hex"))) throw new ClientError("事项游标无效",409);
    let data: unknown;try{data=JSON.parse(Buffer.from(encoded,"base64url").toString());}catch{throw new ClientError("事项游标无效",409);}
    if (!Array.isArray(data) || data.length !== binding.length+1 || JSON.stringify(data.slice(0,-1)) !== JSON.stringify(binding) || typeof data.at(-1) !== typeof fallback) throw new ClientError("事项游标已失效",409);
    const after = data.at(-1) as string|number;
    if ((typeof after === "string" && after.length > 200) || (typeof after === "number" && (!Number.isSafeInteger(after) || after < 1))) throw new ClientError("事项游标无效",409);
    return after;
  }
  private cursor(binding:unknown[],after:string|number) { const encoded=Buffer.from(JSON.stringify([...binding,after])).toString("base64url");return `${encoded}.${this.vault.attachmentCursor(encoded)}`; }
  private limit(value:number) { if(!Number.isSafeInteger(value)||value<1||value>50)throw new ClientError("分页数量无效"); }
  list(spaceId:string,limit=20,cursor?:string):{cases:PersonalCase[];nextCursor:string|null} {
    this.limit(limit);if(this.db.inTransaction)throw new ClientError("不能读取未提交事项",409);
    const binding=["case-list-v1",...this.watermark(spaceId)],after=this.decode(cursor,binding,"");
    const result=this.db.transaction(()=>{
      const rows=this.db.prepare("SELECT id FROM personal_cases WHERE space_id=? AND state!='deleted' AND id>? ORDER BY id LIMIT ?").all(spaceId,after,limit+1) as Array<{id:string}>;
      return {cases:rows.slice(0,limit).map(r=>this.get(spaceId,r.id)),nextCursor:rows.length>limit?this.cursor(binding,rows[limit-1]!.id):null};
    })();
    if(JSON.stringify(binding)!==JSON.stringify(["case-list-v1",...this.watermark(spaceId)]))throw new ClientError("事项已变化",409);return result;
  }
  history(spaceId:string,id:string,limit=20,cursor?:string):{caseId:string;highestRevision:number;entries:Array<{revision:number;recordedAt:number}>;nextCursor:string|null} {
    this.limit(limit);if(this.db.inTransaction)throw new ClientError("不能读取未提交事项",409);
    const current=this.get(spaceId,id),binding=["case-history-v1",...this.watermark(spaceId),id,current.revision],before=this.decode(cursor,binding,current.revision+1);
    const rows=this.db.prepare("SELECT revision,recorded_at FROM personal_case_revisions WHERE case_id=? AND revision<? ORDER BY revision DESC LIMIT ?").all(id,before,limit+1) as Array<{revision:number;recorded_at:number}>;
    const result={caseId:id,highestRevision:current.revision,entries:rows.slice(0,limit).map(r=>({revision:r.revision,recordedAt:r.recorded_at})),nextCursor:rows.length>limit?this.cursor(binding,rows[limit-1]!.revision):null};
    if(JSON.stringify(binding)!==JSON.stringify(["case-history-v1",...this.watermark(spaceId),id,this.get(spaceId,id).revision]))throw new ClientError("事项已变化",409);return result;
  }
  version(spaceId:string,id:string,revision:number):{historical:true;case:PersonalCase} {
    if(this.db.inTransaction)throw new ClientError("不能读取未提交事项",409);
    const watermark=JSON.stringify(this.watermark(spaceId));
    const current=this.get(spaceId,id);if(!Number.isSafeInteger(revision)||revision<1||revision>current.revision)throw new ClientError("事项版本不存在",404);
    const row=this.db.prepare("SELECT object_id FROM personal_case_revisions WHERE case_id=? AND revision=?").get(id,revision) as {object_id:string}|undefined;
    if(!row)throw new ClientError("事项版本不存在",404);
    const item=this.vault.readCaseObject<PersonalCase>(spaceId,row.object_id);
    if(!item||item.revision!==1||item.value.id!==id||item.value.spaceId!==spaceId||item.value.revision!==revision)throw new ClientError("事项历史身份损坏",422);
    if(watermark!==JSON.stringify(this.watermark(spaceId)))throw new ClientError("事项已变化",409);
    return {historical:true,case:item.value};
  }
  delete(spaceId:string,id:string,revision:number,actor:string,expected?:PersonalWriteBoundary):{deleted:true;remoteState:"unknown";externalRetention:"not_erased"} {
    this.owner(actor);
    const result=this.vault.withObservedTime(time=>this.db.transaction(()=>{
      this.boundary(expected);
      const value=this.get(spaceId,id);if(value.revision!==revision)throw new ClientError("事项已变化",409);
      tightenCaseDispatches(this.db,this.vault,id,time);erasePersonalDataScope(this.db,this.vault,{caseId:id},time);redactCaseDispatchPayloads(this.db,this.vault,id,time);
      eraseCaseResponsibilities(this.db,this.vault,spaceId,id);
      eraseCaseHumanRequests(this.db,this.vault,spaceId,id,time);
      eraseCaseMandates(this.db,this.vault,spaceId,id,time);
      eraseCaseMaintenance(this.db,this.vault,spaceId,id);
      eraseCaseNativeStatus(this.db,this.vault,spaceId,id,time);
      eraseCaseSaydoEvents(this.db,this.vault,spaceId,id,time);
      eraseCaseConnectionHumanStarts(this.db,this.vault,spaceId,id);
      eraseCaseAcpInvocations(this.db,this.vault,spaceId,id);
      eraseCaseClaudeInvocations(this.db,this.vault,spaceId,id);
      eraseCaseOpenCodeInvocations(this.db,this.vault,spaceId,id);
      eraseCaseOpenClawInvocations(this.db,this.vault,spaceId,id);
      eraseCaseDeviceGrants(this.db,this.vault,spaceId,id,time);
      const refs=this.db.prepare("SELECT object_id FROM personal_case_revisions WHERE case_id=?").all(id) as Array<{object_id:string}>;
      for(const ref of refs)this.vault.eraseCaseObject(spaceId,ref.object_id);
      this.vault.eraseCaseObject(spaceId,id);
      this.db.prepare("DELETE FROM personal_case_revisions WHERE case_id=?").run(id);
      this.db.prepare("UPDATE personal_cases SET state='deleted',revision=revision+1,control_generation=control_generation+1,updated_at=? WHERE id=?").run(time,id);
      this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('case.deleted',?,?,?)").run(id,revision+1,time);
      return {deleted:true as const,remoteState:"unknown" as const,externalRetention:"not_erased" as const};
    }).immediate());
    for(const listener of this.deletionListeners)listener(spaceId,id);
    return result;
  }
// Insert into PersonalCases, and import PersonalCaseConclusionInput and PersonalObligations.
// Reuses private change(): one clock + immediate SQLite TX + immutable Case history + grant tightening.
conclude(input: PersonalCaseConclusionInput, witnessId:string, actor:string,expected:PersonalWriteBoundary):PersonalCase {
 this.owner(actor);if(!expected)throw new ClientError("缺少原始写入边界");this.text(input.reason,2048);this.text(input.acceptanceText,4096);
 if(!Array.isArray(input.acceptedExceptions)||input.acceptedExceptions.length>1000||input.acceptedExceptions.some(x=>!x||typeof x!=="object"||Object.keys(x).some(k=>!["obligationId","revision"].includes(k))||typeof x.obligationId!=="string"||!Number.isSafeInteger(x.revision)||x.revision<1)||new Set(input.acceptedExceptions.map(x=>x.obligationId)).size!==input.acceptedExceptions.length)throw new ClientError("逐项验收清单无效");
 return this.change(input.spaceId,input.caseId,input.revision,"case.closed",value=>{
  if(value.state==="closed"||value.state==="abandoned")throw new ClientError("事项已经结束",409);
  const obligations=new PersonalObligations(this.db,this.vault,this);
  obligations.consumeClosure(input,witnessId,expected,value.updatedAt);
  // An explicit Owner judgement is a human-side satisfaction fact. It does not claim native execution completed.
  this.vault.writeCaseObject(value.spaceId,`case-revision:acceptance:${value.id}:${value.revision}`,1,{actor:"owner",kind:"owner_acceptance",caseId:value.id,caseRevision:value.revision,reason:input.reason,text:input.acceptanceText,exceptions:input.acceptedExceptions,remoteState:"unknown"});
  this.db.prepare("INSERT INTO personal_case_decisions VALUES(?,?,?)").run(value.id,value.revision,`case-revision:acceptance:${value.id}:${value.revision}`);
  value.state="closed";value.controlGeneration++;value.lastControlReason=input.reason;
 },expected);
}
reopen(spaceId:string,id:string,revision:number,reason:string,actor:string,expected:PersonalWriteBoundary):PersonalCase{
 this.owner(actor);if(!expected)throw new ClientError("缺少原始写入边界");this.text(reason,2048);return this.change(spaceId,id,revision,"case.reopened",value=>{
  if(value.state!=="closed"&&value.state!=="abandoned")throw new ClientError("仅能重开已结束事项",409);
  value.state="open";value.controlGeneration++;value.lastControlReason=reason;
  // change() revokes old grants again, never reactivates a mandate or answers unresolved questions.
 },expected);
}

  /** Phase one is a committed local pause; no target expansion can roll it back. */
  prepareHostHandoff(spaceId:string,id:string,revision:number,reason:string,actor:string,expected:PersonalWriteBoundary):PersonalCase{
    this.owner(actor);this.boundary(expected);this.text(reason,512);const current=this.db.transaction(()=>{this.boundary(expected);const c=this.get(spaceId,id);if(c.revision!==revision)throw new ClientError("事项已变化",409);return c;}).immediate();
    if(current.state==="paused")return current;
    return this.control(spaceId,id,revision,"pause",reason,actor,expected);
  }
  handoffHost(spaceId:string,id:string,revision:number,opaqueTarget:string,reason:string,actor:string,expected:PersonalWriteBoundary):PersonalCase{
    this.owner(actor);this.text(reason,512);if(typeof opaqueTarget!=="string"||opaqueTarget.length>128)throw new ClientError("主持目标无效");
    return this.change(spaceId,id,revision,"case.host_handoff_requested",value=>{
      if(value.state!=="paused")throw new ClientError("请先可靠暂停事项，再准备主持交接",409);
      const target:CommunicationHost=opaqueTarget==="owner"?"owner":this.hostRegistry.resolve(opaqueTarget);this.validHost(target);if(target!=="owner"&&target.registrationId!==opaqueTarget)throw new ClientError("来源登记标识不一致",422);
      const unknown=!!this.db.prepare("SELECT 1 FROM personal_dispatches d JOIN personal_case_dispatches c ON c.dispatch_id=d.id WHERE c.case_id=? AND d.state IN ('admitted','unknown') LIMIT 1").get(id);
      value.hostHandoff={target,reason,status:unknown?"pending_reconciliation":"ready_to_confirm"};value.controlGeneration++;value.lastControlReason=reason;
      // New host fields must preserve full future control capacity. Phase-one pause is already committed.
      this.reserveControlCapacity(value);
    },expected);
  }
  completeHandoff(spaceId:string,id:string,revision:number,actor:string,expected:PersonalWriteBoundary):PersonalCase{
    this.owner(actor);return this.change(spaceId,id,revision,"case.host_handoff_completed",value=>{
      if(value.state!=="paused"||!value.hostHandoff)throw new ClientError("没有可完成的主持交接",409);
      if(this.db.prepare("SELECT 1 FROM personal_dispatches d JOIN personal_case_dispatches c ON c.dispatch_id=d.id WHERE c.case_id=? AND d.state IN ('admitted','unknown') LIMIT 1").get(id))throw new ClientError("旧主持执行仍未知，请先对账",409);
      const target=value.hostHandoff.target;this.validHost(target);
      if(target!=="owner"){const latest=this.hostRegistry.resolve(target.registrationId);this.validHost(latest);if(latest.registrationId!==target.registrationId||latest.sourcePrincipal!==target.sourcePrincipal||latest.registryRevision!==target.registryRevision)throw new ClientError("受信来源登记已变化，请重新准备交接",409);}
      value.communicationHost=target;value.hostRevision=(value.hostRevision??1)+1;value.hostHandoff=null;value.controlGeneration++;
      this.reserveControlCapacity(value);
      // Completion does not resume the Case or re-enable old mandates/grants.
    },expected);
  }
  private validHost(host:CommunicationHost){if(host==="owner")return;if(!host||host.kind!=="source"||![host.registrationId,host.sourcePrincipal].every(v=>typeof v==="string"&&/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(v))||!Number.isSafeInteger(host.registryRevision)||host.registryRevision<1)throw new ClientError("主持必须来自受信来源登记",422);}
  private change(spaceId: string, id: string, revision: number, operation: string, apply: (value: PersonalCase) => void, expected?: PersonalWriteBoundary) {
    if (!Number.isSafeInteger(revision) || revision < 1) throw new ClientError("事项版本无效");
    return this.vault.withObservedTime(time => this.db.transaction(() => {
      this.boundary(expected);
      const value = this.get(spaceId, id); if (value.revision !== revision) throw new ClientError("事项已变化", 409);
      value.revision++; value.updatedAt = time; apply(value);
      tightenCaseDispatches(this.db, this.vault, value.id, time);
      // Local cancellation is not evidence that an external native action stopped.
      this.write(value, operation); return value;
    }).immediate());
  }
}

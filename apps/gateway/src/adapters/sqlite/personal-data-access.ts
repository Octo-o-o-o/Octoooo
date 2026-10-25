import {ownedProviderMediaBinding} from '../../modules/shared/owned-provider-media.js';
import {validateAttachmentSubjects,type DataAttachmentAuthority,type DataAttachmentSubject} from "../../modules/shared/personal-data-media.js";
import {canonicalMcpUrl} from "../../modules/shared/mcp-oauth-url.js";
import {PersonalCases} from "./personal-cases.js";
import type {DataCaseSubject} from "./data-access-types.js";
import {eraseIntegrationMemoryUseContext} from './personal-integration-memory-use-erasure.js';
import {assertOriginalMemoryUseIntegrity} from './personal-integration-memory-use-integrity.js';
import {integrationDataUses,type IntegrationDataUse} from './data-access-types.js';
import {PersonalCandidatePermissions,type SaydoCandidateAuthority} from "./personal-candidate-permissions.js";
import type {McpIdentityPort} from "../../modules/shared/mcp-identity.js";
import {DataOwnerReads} from "./data-owner-reads.js";
import {appendDataGrantHistory,assertDataGrantTombstone} from "./data-grant-history.js";
import type {MandateDataPresentation} from "./data-access-types.js";
import type Database from "better-sqlite3";
import type { PersonalWriteBoundary, PersonalRecord, PersonalDispatchBinding } from "@anyvia/contracts/types";
import type { PersonalVault } from "./personal-vault.js";
import type { DataCompileInput, DataCompiledContext, DataContextReceipt, DataGrant, DataGrantInput, DataPrincipal, DataPrincipalRegistry, PersonalDataField } from "./data-access-types.js";
import { ClientError } from "../../modules/shared/client-error.js";
import {integrationOpaqueToken} from '@anyvia/contracts/integration-digest';
import { dispatchEffectDigest, type DispatchGrantInput, type DispatchGrant, type PersonalDispatch } from "./personal-dispatch.js";

const fields: readonly PersonalDataField[] = ["text", "kind", "semanticKey", "validUntil"];
const id = (x: unknown): x is string => typeof x === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(x);
const integer = (x: unknown, min = 0): x is number => Number.isSafeInteger(x) && (x as number) >= min && (x as number) <= Number.MAX_SAFE_INTEGER / 4;
function fail(message: string): never { throw new ClientError(message, 409); }
const sorted = (xs: readonly string[]) => [...xs].sort();
const equal = (a: unknown, b: unknown) => dispatchEffectDigest(a) === dispatchEffectDigest(b);
type GrantRow = { id: string; kind: string; space_id: string; object_id: string; revision: number; state: string; quarantined: number; erased:number };
type ContextRow = { id: string; space_id: string; case_id: string; object_id: string; processor_grant_id: string; disclosure_grant_id: string; state: string; quarantined: number };

/** Personal data permissions, never action authority. All external effects still use PersonalDispatch. */
export class PersonalDataAccess {
  private integrationPrincipals:(DataPrincipalRegistry & {usesDatabase(db:Database.Database):boolean})|null=null;
  attachIntegrationPrincipals(registry:DataPrincipalRegistry & {usesDatabase(db:Database.Database):boolean}){
    if(!registry.usesDatabase(this.db)||this.integrationPrincipals&&this.integrationPrincipals!==registry)throw Error('Integration recipients require fixed original Personal database');
    this.integrationPrincipals=registry;
  }
  private attachmentAuthority:DataAttachmentAuthority|null=null;
  attachAttachmentAuthority(authority:DataAttachmentAuthority){if(!authority.usesDatabase(this.db)||this.attachmentAuthority&&this.attachmentAuthority!==authority)throw Error("Attachment authority requires fixed same DB");this.attachmentAuthority=authority;}
  private attachmentSubjects(spaceId:string,value:DataAttachmentSubject[]|undefined){if(value===undefined)return;validateAttachmentSubjects(value);if(!this.attachmentAuthority)throw new ClientError("附件资料权威未装配",422);for(const subject of value){if(!equal(subject,this.attachmentAuthority.current(spaceId,subject)))fail("附件资料身份变化");}}

  private candidateIdentity:(McpIdentityPort & {usesDatabase(db:Database.Database):boolean})|null=null;
  attachCandidateIdentity(identity:McpIdentityPort & {usesDatabase(db:Database.Database):boolean}){if(!identity.usesDatabase(this.db)||this.candidateIdentity&&this.candidateIdentity!==identity)throw new Error("Candidate identity must be authoritative and fixed");this.candidateIdentity=identity;}
  private saydoCandidateAuthority:SaydoCandidateAuthority|null=null;
  attachSaydoCandidateAuthority(authority:SaydoCandidateAuthority){if(this.saydoCandidateAuthority||!authority.usesDatabase(this.db))throw new Error("SayDo candidate authority must be authoritative and fixed");this.saydoCandidateAuthority=authority;}
  candidatePermissions(){if(!this.candidateIdentity&&!this.saydoCandidateAuthority)throw new ClientError("真实候选提交连接服务未启用",503);const service=new PersonalCandidatePermissions(this.db,this.vault,this.candidateIdentity,this.principals,this);if(this.saydoCandidateAuthority)service.attachSaydoAuthority(this.saydoCandidateAuthority);return service;}
  constructor(private db: Database.Database, private vault: PersonalVault, private principals: DataPrincipalRegistry) {
    if (!vault.usesDatabase(db)) throw new Error("Data access must share authoritative vault database");
  }
  ownerRecordOptions(spaceId:string,query:string,limit=20,cursor?:string){const result=this.vault.searchRecords({spaceId,query,limit,...(cursor?{cursor}:{})});if(result.state!=="ready")return {state:result.state,spaceId,reason:result.reason};return {state:"ready" as const,spaceId,records:result.records.filter(r=>r.state==="confirmed").map(r=>({id:r.id,revision:r.revision,kind:r.kind,semanticKey:r.semanticKey,purposes:r.purposes,caseId:r.caseId,validUntil:r.validUntil})),nextCursor:result.nextCursor};}
  ownerReads(){return new DataOwnerReads(this.db,this.vault,this);}
  ownerPrincipals(spaceId:string,after=""){
    this.vault.attachmentScope(spaceId);
    const pages=[this.principals.listAvailable?.(after,48)??{principals:[],nextAfter:null},...(this.integrationPrincipals?[this.integrationPrincipals.listAvailable?.(after,48)??{principals:[],nextAfter:null}]:[])];
    const frontier=pages.map(page=>page.nextAfter).filter((value):value is string=>value!==null).sort()[0]??null;
    if(frontier!==null&&frontier<=after)throw new ClientError('可信主体分页游标未前进',422);
    const candidates=pages.flatMap((page,index)=>page.principals.filter(p=>p.id>after&&(frontier===null||p.id<=frontier)&&!(index===0&&this.integrationPrincipals&&p.id.startsWith('octodesk-memory:')))).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    const selected=candidates.slice(0,48),nextAfter=candidates.length>48?selected.at(-1)!.id:frontier;
    return{principals:[...(after?[]:[this.principal('anyvia.local.compiler'),this.principal('anyvia.local.owner')]),...selected.map(p=>this.principal(p.id))],nextAfter,otherPrincipals:'requires_trusted_registration' as const,externalDelivery:'not_attested' as const};
  }
  readContextForOwner(spaceId:string,id:string){const context=this.context(spaceId,id,true),row=this.db.prepare("SELECT quarantined FROM personal_data_contexts WHERE id=?").get(id) as {quarantined:number};return {context,quarantined:!!row.quarantined||this.vault.status().restoreQuarantined};}
  receiptForOwner(context:DataCompiledContext){return this.receipt(context);}
  vaultForControlledTools(){return this.vault;}
  usesDatabase(db: Database.Database) { return this.db === db; }
  private tx() { if (!this.db.inTransaction) fail("资料授权消费需要已有权威事务"); }
  private active(expected: PersonalWriteBoundary) {
    this.vault.assertOwnerWriteBoundary(expected);
    if (this.vault.status().restoreQuarantined) fail("恢复的历史授权不能恢复资料披露权");
  }
  private audit(op: string, objectId: string, revision: number, time: number) {
    this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(op, objectId, revision, time);
  }
  private validAudience(value:string,locality:string){if(id(value))return true;if(locality==="local")return false;try{return canonicalMcpUrl(value,true)===value;}catch{return false;}}
  private principal(opaqueId: string): DataPrincipal {
    if (!id(opaqueId)) throw new ClientError("资料主体标识无效", 400);
    const integration=opaqueId.startsWith('octodesk-memory:')&&this.integrationPrincipals;
    const p = integration?integration.resolve(opaqueId):this.principals.resolve(opaqueId);
    const nativeIdentity=(value:unknown)=>{try{integrationOpaqueToken(value);return true;}catch{return false;}};
    if (!p || p.id !== opaqueId || !integer(p.revision, 1) || !["local", "remote"].includes(p.locality) ||
      ![p.providerId,p.hostKeyId,p.hostId,p.connectionId].every(id) ||
      !(integration&&p.providerId==='octodesk'&&p.locality==='remote'&&p.audience==='octodesk-integration-memory'?[p.installationId,p.sessionId].every(nativeIdentity):[p.installationId,p.sessionId].every(id)) || !this.validAudience(p.audience,p.locality))
      throw new ClientError("可信资料主体身份未就绪", 422);
    return structuredClone(p);
  }
  private selection(revisions: Record<string, number>, selected: readonly PersonalDataField[]) {
    if (!revisions || Object.getPrototypeOf(revisions) !== Object.prototype || Object.keys(revisions).length < 1 || Object.keys(revisions).length > 100 ||
      Object.entries(revisions).some(([key, revision]) => !id(key) || !integer(revision, 1)) || !Array.isArray(selected) || selected.length < 1 ||
      selected.length > fields.length || new Set(selected).size !== selected.length || selected.some(f => !fields.includes(f))) throw new ClientError("资料版本或字段范围无效", 400);
  }
  private casePayload(spaceId:string,caseId:string|null,subject:DataCaseSubject|undefined){
    if(subject===undefined)return undefined;
    if(!caseId||!subject||Object.getPrototypeOf(subject)!==Object.prototype||Object.keys(subject).sort().join(',')!=="fields,revision"||!integer(subject.revision,1)||!Array.isArray(subject.fields)||subject.fields.length<1||subject.fields.length>3||new Set(subject.fields).size!==subject.fields.length||!subject.fields.includes("hardConstraints")||subject.fields.some(f=>!["expectations","hardConstraints","currentStatement"].includes(f)))throw new ClientError("事项资料范围须绑定版本并保留完整硬限制",400);
    const c=new PersonalCases(this.db,this.vault).get(spaceId,caseId);
    if(c.revision!==subject.revision||!["open","active","waiting"].includes(c.state))fail("事项要求版本或状态已变化");
    const values:Partial<Record<"expectations"|"hardConstraints"|"currentStatement",string|string[]>>={};
    for(const field of subject.fields)values[field]=field==="currentStatement"?(c.latestAmendment?.text??c.rawStatement):structuredClone(c[field]);
    return {id:c.id,revision:c.revision,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision,values};
  }
  private subjectSelection(revisions:Record<string,number>,selected:PersonalDataField[],subject:DataCaseSubject|undefined){
    if(subject!==undefined&&revisions&&Object.getPrototypeOf(revisions)===Object.prototype&&Object.keys(revisions).length===0&&Array.isArray(selected)&&selected.length===0)return;
    this.selection(revisions,selected);
  }
  private records(spaceId: string, revisions: Record<string, number>, purpose: string, caseId: string | null, time: number): PersonalRecord[] {
    const records = this.vault.recordsByIds(spaceId, Object.keys(revisions));
    for (const key of Object.keys(revisions)) {
      const record = records.find(r => r.id === key);
      if (!record || record.revision !== revisions[key] || record.state !== "confirmed" || !record.purposes.includes(purpose) ||
        record.validUntil !== null && record.validUntil <= time || record.caseId !== null && record.caseId !== caseId) fail("资料未确认、用途或版本范围失效");
    }
    return records.sort((a, b) => a.id.localeCompare(b.id));
  }
  grant(spaceId: string, grantId: string): DataGrant {
    this.vault.attachmentScope(spaceId);
    const sequence=(this.db.prepare("SELECT sequence FROM personal_data_state WHERE singleton=1").get() as {sequence:number}).sequence;
    const row = this.db.prepare("SELECT * FROM personal_data_grants WHERE id=? AND space_id=?").get(grantId, spaceId) as GrantRow | undefined;
    if (!row) throw new ClientError("资料授权不存在", 404);
    if(row.erased){assertDataGrantTombstone(this.db,this.vault,row);throw new ClientError("资料授权范围已随原资料删除",404);}
    const item = this.vault.readCaseObject<DataGrant>(spaceId, row.object_id), g = item?.value;
    if (!g || item!.revision !== row.revision || g.id !== grantId || g.spaceId !== spaceId || g.kind !== row.kind || g.revision !== row.revision || g.state !== row.state || g.ownerId !== this.vault.status().ownerId || row.object_id !== `data-grant:${grantId}`) throw new ClientError("资料授权正文身份损坏", 422);
    if(sequence!==(this.db.prepare("SELECT sequence FROM personal_data_state WHERE singleton=1").get() as {sequence:number}).sequence)fail("资料授权读取期间发生变化");
    return g;
  }
  create(input: DataGrantInput, expected: PersonalWriteBoundary): DataGrant {
    return this.vault.withObservedTime((time, wall) => this.db.transaction(() => {
      this.active(expected); if (wall < time) fail("时钟回拨，拒绝新的资料授权");
      if (!input || Object.keys(input).some(k => !["clientId","kind","spaceId","caseId","principalId","processingPurpose","recordRevisions","fields","expiresAt","maxUses","maxBytes","caseRequirements","attachmentSubjects","integrationUse"].includes(k)) ||
        ![input.clientId, input.spaceId, input.processingPurpose].every(id) || !["processor_read", "recipient_disclosure"].includes(input.kind) ||
        input.caseId !== null && !id(input.caseId) || !integer(input.expiresAt, time + 1) || !integer(input.maxUses, 1) || input.maxUses > 10000 || !integer(input.maxBytes, 1) || input.maxBytes > 16 * 1024 * 1024) throw new ClientError("资料授权范围或预算无效", 400);
      this.attachmentSubjects(input.spaceId,input.attachmentSubjects);
      if(input.integrationUse!==undefined&&(!integrationDataUses.includes(input.integrationUse)||input.kind!=='recipient_disclosure'||typeof input.principalId!=='string'||!input.principalId.startsWith('octodesk-memory:')||input.attachmentSubjects||['query','forget'].includes(input.integrationUse)&&(input.caseRequirements!==undefined||Array.isArray(input.fields)&&input.fields.includes('text'))))throw new ClientError('集成资料须单独授权实际接收方与具体用途',400);
      if(input.kind==='recipient_disclosure'&&typeof input.principalId==='string'&&input.principalId.startsWith('octodesk-memory:')&&input.integrationUse===undefined)throw new ClientError('集成接收方必须明确单项资料用途',400);
      if(!(input.attachmentSubjects&&input.recordRevisions&&Object.getPrototypeOf(input.recordRevisions)===Object.prototype&&Object.keys(input.recordRevisions).length===0&&Array.isArray(input.fields)&&input.fields.length===0))this.subjectSelection(input.recordRevisions,input.fields,input.caseRequirements);
      if(input.attachmentSubjects&&input.attachmentSubjects.reduce((n,s)=>n+s.byteLength,0)>input.maxBytes)throw new ClientError("附件资料超过原授权字节预算",413);
      this.casePayload(input.spaceId,input.caseId,input.caseRequirements); this.records(input.spaceId, input.recordRevisions, input.processingPurpose, input.caseId, time);
      if (input.caseId) { const c = this.vault.caseDispatchState(input.spaceId, input.caseId); if (!c || !["open", "active", "waiting"].includes(c.state)) fail("事项已停止"); }
      const principal = this.principal(input.principalId), existing = this.db.prepare("SELECT id FROM personal_data_grants WHERE id=?").get(input.clientId);
      if (existing) { const g = this.grant(input.spaceId, input.clientId); const original = { ...g } as Partial<DataGrant>; for (const key of ["id", "revision", "state", "ownerId", "principal", "expected", "createdAt"] as const) delete original[key];
        if (g.state !== "active" || !equal(original, input) || !equal(g.principal, principal) || !equal(g.expected, expected)) fail("授权提交标识已使用或内容变化"); return g; }
      const grant: DataGrant = { ...structuredClone(input), id: input.clientId, revision: 1, state: "active", ownerId: this.vault.status().ownerId!, principal, expected: structuredClone(expected), createdAt: time };
      appendDataGrantHistory(this.db,this.vault,grant);
      this.vault.writeCaseObject(input.spaceId, `data-grant:${grant.id}`, 1, grant);
      this.db.prepare("INSERT INTO personal_data_grants(id,kind,space_id,object_id,revision,state) VALUES(?,?,?,?,1,'active')").run(grant.id, grant.kind, grant.spaceId, `data-grant:${grant.id}`);
      for (const [key, revision] of Object.entries(grant.recordRevisions)) this.db.prepare("INSERT INTO personal_data_grant_records VALUES(?,?,?)").run(grant.id, key, revision);
      this.db.prepare("INSERT INTO personal_data_budget(grant_id) VALUES(?)").run(grant.id);
      this.vault.writeCaseObject(grant.spaceId,`data-budget:${grant.id}`,1,{grantId:grant.id,uses_reserved:0,bytes_reserved:0,uses_consumed:0,bytes_consumed:0});
      this.audit("data.grant_created", grant.id, 1, time); return grant;
    }).immediate());
  }
  private valid(spaceId: string, grantId: string, kind: DataGrant["kind"], purpose: string, revisions: Record<string, number>, selected: PersonalDataField[], caseId: string, expiresAt: number, time: number, caseRequirements?:DataCaseSubject, attachmentSubjects?:DataAttachmentSubject[],integrationUse?:IntegrationDataUse): DataGrant {
    this.tx(); const g = this.grant(spaceId, grantId), row = this.db.prepare("SELECT quarantined FROM personal_data_grants WHERE id=?").get(grantId) as { quarantined: number };
    this.active(g.expected);
    if (g.state !== "active" || row.quarantined || g.kind !== kind || g.processingPurpose !== purpose || g.expiresAt <= time || expiresAt > g.expiresAt || g.caseId !== null && g.caseId !== caseId ||
      !equal(g.principal, this.principal(g.principalId)) || selected.some(f => !g.fields.includes(f)) || Object.entries(revisions).some(([key, version]) => g.recordRevisions[key] !== version)) fail("资料授权主体、字段、用途、版本或期限不匹配");
    if((g.integrationUse??null)!==(integrationUse??null))fail('集成资料用途未单独授权或已变化');
    if(caseRequirements!==undefined&&(!g.caseRequirements||g.caseRequirements.revision!==caseRequirements.revision||caseRequirements.fields.some(f=>!g.caseRequirements!.fields.includes(f))))fail("事项读取或披露范围不匹配");
    this.attachmentSubjects(spaceId,attachmentSubjects);
    if(attachmentSubjects!==undefined&&(!g.attachmentSubjects||attachmentSubjects.some(subject=>!g.attachmentSubjects!.some(allowed=>equal(allowed,subject)))))fail("附件读取或披露范围不匹配");
    this.casePayload(spaceId,caseId,caseRequirements);this.records(spaceId, revisions, purpose, caseId, time); return g;
  }
  compile(input: DataCompileInput, expected: PersonalWriteBoundary): DataContextReceipt {
    return this.vault.withObservedTime((time, wall) => this.db.transaction(() => {
      this.active(expected); if (wall < time) fail("时钟回拨，拒绝新的资料编译");
      if (!input || Object.keys(input).some(k => !["clientId","spaceId","caseId","processorGrantId","disclosureGrantId","recipientId","processingPurpose","recordRevisions","fields","expiresAt","maxBytes","caseRequirements","attachmentSubjects","integrationUse"].includes(k)) ||
        ![input.clientId,input.spaceId,input.caseId,input.processorGrantId,input.disclosureGrantId,input.recipientId,input.processingPurpose].every(id) || input.clientId.length>120 || !integer(input.expiresAt,time+1) || !integer(input.maxBytes,1) || input.maxBytes>(input.attachmentSubjects?16*1024*1024:64*1024)) throw new ClientError("资料编译范围无效",400);
      if(input.integrationUse!==undefined&&['query','forget'].includes(input.integrationUse)&&(input.caseRequirements!==undefined||input.attachmentSubjects!==undefined||Array.isArray(input.fields)&&input.fields.includes('text')))throw new ClientError('query/forget 不能编译事项、附件或记录正文，未裁剪硬限制',400);
      this.attachmentSubjects(input.spaceId,input.attachmentSubjects);if(!(input.attachmentSubjects&&input.recordRevisions&&Object.getPrototypeOf(input.recordRevisions)===Object.prototype&&Object.keys(input.recordRevisions).length===0&&Array.isArray(input.fields)&&input.fields.length===0))this.subjectSelection(input.recordRevisions,input.fields,input.caseRequirements);const casePayload=this.casePayload(input.spaceId,input.caseId,input.caseRequirements);
      const processor=this.valid(input.spaceId,input.processorGrantId,"processor_read",input.processingPurpose,input.recordRevisions,input.fields,input.caseId,input.expiresAt,time,input.caseRequirements,input.attachmentSubjects);
      if(input.integrationUse!==undefined&&!integrationDataUses.includes(input.integrationUse))throw new ClientError('集成资料用途无效',400);
      const recipient=this.valid(input.spaceId,input.disclosureGrantId,"recipient_disclosure",input.processingPurpose,input.recordRevisions,input.fields,input.caseId,input.expiresAt,time,input.caseRequirements,input.attachmentSubjects,input.integrationUse);
      // This compiler runs locally; a remote processor needs its own outbound disclosure and authenticated adapter.
      if(processor.principal.id!=="anyvia.local.compiler"||processor.principal.locality!=="local")throw new ClientError("远程处理方必须另经披露与受信适配器，不能由本地编译冒充",422);
      if(recipient.principalId!==input.recipientId)fail("接收方披露授权不匹配");
      const c=this.vault.caseDispatchState(input.spaceId,input.caseId);if(!c||!["open","active","waiting"].includes(c.state)||c.hardConstraintsCount!==0&&!casePayload)fail("事项停止或硬限制尚未编译，拒绝丢弃规则");
      const records=this.records(input.spaceId,input.recordRevisions,input.processingPurpose,input.caseId,time);
      const payload:DataCompiledContext["payload"]={...(input.integrationUse?{integrationUse:input.integrationUse}:{}),...(input.attachmentSubjects?{attachments:structuredClone(input.attachmentSubjects)}:{}),version:1,purpose:input.processingPurpose,...(casePayload?{caseRequirements:casePayload,effect:"requirements_transfer_only" as const}:{}),records:records.map(r=>({id:r.id,revision:r.revision,values:Object.fromEntries(sorted(input.fields).map(field=>[field,r[field as PersonalDataField]]))}))};
      const byteLength=Buffer.byteLength(JSON.stringify(payload))+(input.attachmentSubjects?.reduce((n,s)=>n+s.byteLength,0)??0);if(byteLength>input.maxBytes||byteLength>processor.maxBytes||byteLength>recipient.maxBytes)throw new ClientError("资料或硬规则无法放入允许预算，未裁剪后发送",413);
      const old=this.db.prepare("SELECT id FROM personal_data_contexts WHERE id=?").get(input.clientId);
      if(old){const prior=this.context(input.spaceId,input.clientId);if(!equal(prior.payload,payload)||prior.processorGrantId!==processor.id||prior.disclosureGrantId!==recipient.id||prior.expiresAt!==input.expiresAt||prior.caseId!==input.caseId||prior.controlGeneration!==c.controlGeneration||prior.hardConstraintsRevision!==c.hardConstraintsRevision||!equal(prior.recipient,recipient.principal)||!equal(prior.fields,sorted(input.fields))||!equal(prior.expected,expected))fail("编译提交标识内容变化");return this.receipt(prior);}
      const context:DataCompiledContext={...(input.integrationUse?{integrationUse:input.integrationUse}:{}),...(input.attachmentSubjects?{attachmentSubjects:structuredClone(input.attachmentSubjects)}:{}),...(input.caseRequirements?{caseRequirements:structuredClone(input.caseRequirements)}:{}),id:input.clientId,spaceId:input.spaceId,caseId:input.caseId,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision,processorGrantId:processor.id,disclosureGrantId:recipient.id,processorGrantRevision:processor.revision,disclosureGrantRevision:recipient.revision,recipient:recipient.principal,processingPurpose:input.processingPurpose,recordRevisions:structuredClone(input.recordRevisions),fields:[...input.fields].sort(),expected:structuredClone(expected),expiresAt:input.expiresAt,byteLength,digest:dispatchEffectDigest(payload),payload};
      this.take(processor,byteLength,false);this.vault.writeCaseObject(input.spaceId,`data-context:${context.id}`,1,context);
      this.db.prepare("INSERT INTO personal_data_contexts(id,space_id,case_id,object_id,processor_grant_id,disclosure_grant_id,state) VALUES(?,?,?,?,?,?,'ready')").run(context.id,context.spaceId,context.caseId,`data-context:${context.id}`,processor.id,recipient.id);
      for(const [key,revision]of Object.entries(context.recordRevisions))this.db.prepare("INSERT INTO personal_data_context_records VALUES(?,?,?)").run(context.id,key,revision);
      this.audit(input.attachmentSubjects?"data.media_scope_compiled":"data.local_processed",context.id,1,time);return this.receipt(context);
    }).immediate());
  }
  private receipt(c:DataCompiledContext):DataContextReceipt{
    const disclosure=this.disclosureForOwner(c.id);
    const reports=this.db.prepare("SELECT id,object_id,space_id,context_id,principal_id,dispatch_id,report_kind,erased FROM personal_data_recipient_reports WHERE context_id=? ORDER BY id LIMIT 33").all(c.id) as Array<{id:string;object_id:string;space_id:string;context_id:string;principal_id:string;dispatch_id:string;report_kind:string;erased:number}>;
    if(reports.length>32)throw new ClientError("资料声明数量损坏",422);
    const recipientReports=reports.map(row=>{const item=this.vault.readCaseObject<{id:string;spaceId:string;contextId:string;dispatchId:string;payloadDigest:string;report:"received"|"used";principal:DataPrincipal;observedAt:number;statement:string}>(c.spaceId,row.object_id),r=item?.value;
      if(row.erased||!r||item!.revision!==1||row.object_id!==`data-recipient-report:${row.id}`||r.id!==row.id||r.spaceId!==row.space_id||r.spaceId!==c.spaceId||r.contextId!==c.id||row.context_id!==c.id||r.dispatchId!==row.dispatch_id||r.report!==row.report_kind||r.principal.id!==row.principal_id||!equal(r.principal,c.recipient)||r.payloadDigest!==c.digest||r.statement!=="authenticated_principal_report"||!integer(r.observedAt))throw new ClientError("接收方声明身份损坏",422);
      return {id:r.id,report:r.report,principalId:r.principal.id,observedAt:r.observedAt,evidence:"authenticated_principal_report" as const};});
    return {id:c.id,digest:c.digest,byteLength:c.byteLength,recordCount:Object.keys(c.recordRevisions).length,expiresAt:c.expiresAt,disclosure,recipientReports};
  }
  disclosureForOwner(id:string):DataContextReceipt["disclosure"]{
    const facts=this.db.prepare(`SELECT COALESCE(MAX(r.consumed IS NOT NULL OR d.state IS NULL OR d.state NOT IN ('pending','cancelled')),0) AS uncertain,
      COALESCE(MAX(d.state='pending'),0) AS queued FROM personal_data_context_dispatches l
      LEFT JOIN personal_dispatches d ON d.id=l.dispatch_id
      LEFT JOIN personal_data_reservations r ON r.dispatch_id=l.dispatch_id WHERE l.context_id=?`).get(id) as {uncertain:number;queued:number};
    // Consuming a permit only releases bytes to an internal adapter. Neither that bit nor legacy
    // data.disclosure_handed_to_host audit labels prove that the authenticated recipient accepted them.
    const disclosure:DataContextReceipt["disclosure"]=facts.uncertain?"unknown":facts.queued?"queued":"not_sent";
    return disclosure;
  }
  commitEnqueue(contextId:string,grant:DispatchGrantInput,dispatchId:string,time:number):void{
    const c=this.validate(contextId,grant,time);
    this.db.prepare("INSERT INTO personal_data_context_dispatches(dispatch_id,context_id) VALUES(?,?)").run(dispatchId,c.id);
    this.audit("data.disclosure_queued",dispatchId,1,time);
  }
  assertMandateContext(compiled:{dataContextId?:string;spaceId:string;caseId:string;purpose:string;parameterDigest:string;recordIds:string[];processorReadGrantIds:string[];recipientDisclosureGrantIds:string[];expiresAt:number;hostId:string;connectionId:string;sessionId:string}):void{
    this.tx();if(!compiled.dataContextId)fail("私人资料动作必须引用真实资料编译包");
    this.vault.withObservedTime(time=>{
      const c=this.context(compiled.spaceId,compiled.dataContextId!);
      this.validate(c.id,{hostId:compiled.hostId,connectionId:compiled.connectionId,sessionId:compiled.sessionId,nativeRequestId:null,spaceId:compiled.spaceId,purpose:compiled.purpose,recordIds:compiled.recordIds,parameterDigest:compiled.parameterDigest,expiresAt:compiled.expiresAt,maxCalls:1,maxCostMicros:0,costUnit:"data-delivery-only",caseBinding:{caseId:compiled.caseId,spaceId:compiled.spaceId,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision}},time);
      if(!equal(compiled.processorReadGrantIds,[c.processorGrantId])||!equal(compiled.recipientDisclosureGrantIds,[c.disclosureGrantId]))fail("编译的两类资料授权引用不匹配");
    });
  }
  /** Owner-only activation presentation, after the exact same scope/identity validation as Dispatch. */
  mandatePresentation(compiled:Parameters<PersonalDataAccess["assertMandateContext"]>[0]):MandateDataPresentation {
    this.assertMandateContext(compiled);const c=this.context(compiled.spaceId,compiled.dataContextId!),processor=this.grant(c.spaceId,c.processorGrantId),recipient=this.grant(c.spaceId,c.disclosureGrantId);
    return structuredClone({...(c.payload.caseRequirements?{caseRequirements:c.payload.caseRequirements}:{}),contextId:c.id,digest:c.digest,processingPurpose:c.processingPurpose,recordRevisions:c.recordRevisions,fields:c.fields,expiresAt:c.expiresAt,byteLength:c.byteLength,processor:{grantId:processor.id,grantRevision:processor.revision,principal:processor.principal},recipient:{grantId:recipient.id,grantRevision:recipient.revision,principal:recipient.principal}});
  }
  /** No raw external payload API: the authoritative outbox owns the actual immutable bytes. */
  assertRecipientDelivery(spaceId:string,contextId:string,principal:Readonly<DataPrincipal>,expected:PersonalWriteBoundary){
    this.tx();
    if(!id(spaceId)||!id(contextId))throw new ClientError("资料包标识无效",400);
    this.active(expected);
    const context=this.context(spaceId,contextId);
    if(context.attachmentSubjects||context.integrationUse)throw new ClientError("This context requires its original native compiler and final byte writer",422);
    if(!equal(context.expected,expected)||!equal(context.recipient,principal)||!equal(this.principal(principal.id),principal))fail("此资料包未授权给当前安装会话");
    return {dispatchId:`data:${contextId}`,host:{hostId:principal.hostId,connectionId:principal.connectionId}};
  }
  /** Recheck the exact consumed disclosure immediately before bytes leave the authenticated transport. No budget mutation. */
  assertRecipientHandoff(spaceId:string,contextId:string,principal:Readonly<DataPrincipal>,expected:PersonalWriteBoundary,binding:PersonalDispatchBinding,payloadDigest:string):void {
    this.tx();this.vault.withObservedTime(time=>{
      const target=this.assertRecipientDelivery(spaceId,contextId,principal,expected),context=this.context(spaceId,contextId);
      const row=this.db.prepare("SELECT object_id,state FROM personal_dispatches WHERE id=?").get(target.dispatchId) as {object_id:string;state:string}|undefined;
      if(!row||row.state!=="unknown")fail("资料交付不再处于待核对的已消费状态");
      const intent=this.vault.readServiceObject<{binding:PersonalDispatchBinding;input:{id:string;payload:unknown};payloadErased:boolean;permit:{consumed:boolean}|null;reservation:unknown}>("dispatch",row.object_id);
      const grant=this.vault.readServiceObject<DispatchGrant>("dispatch_grant",binding.grantId);
      if(!intent||intent.value.input.id!==target.dispatchId||!equal(intent.value.binding,binding)||intent.value.payloadErased||!intent.value.permit?.consumed||!intent.value.reservation||!grant||!grant.value.active||grant.value.revision!==binding.grantRevision||grant.value.id!==binding.grantId||grant.value.dataBinding?.contextId!==contextId||binding.expiresAt<=time||binding.expiresAt>grant.value.expiresAt||binding.parameterDigest!==payloadDigest||payloadDigest!==context.digest||dispatchEffectDigest(intent.value.input.payload)!==payloadDigest||!equal(binding.recordRevisions,context.recordRevisions)||binding.hostId!==principal.hostId||binding.connectionId!==principal.connectionId||binding.sessionId!==principal.sessionId)fail("资料交付正文、授权或期限已变化");
      this.validate(contextId,grant.value,time);
      const c=this.vault.caseDispatchState(spaceId,context.caseId);
      if(!c||!["open","active","waiting"].includes(c.state)||c.hardConstraintsCount!==0&&!context.caseRequirements||c.controlGeneration!==context.controlGeneration||c.hardConstraintsRevision!==context.hardConstraintsRevision)fail("事项限制在资料交付前已变化");
      const reservation=this.db.prepare("SELECT context_id,grant_id,consumed,byte_length FROM personal_data_reservations WHERE dispatch_id=?").get(target.dispatchId) as {context_id:string;grant_id:string;consumed:number;byte_length:number}|undefined;
      if(!reservation||reservation.context_id!==contextId||reservation.grant_id!==context.disclosureGrantId||reservation.consumed!==1||reservation.byte_length!==context.byteLength)fail("资料交付预留不匹配");
    });
  }
  /** Inbound authenticated assertion; this does not reconcile or refund the action. */
  assertRecipientReport(spaceId:string,contextId:string,principal:Readonly<DataPrincipal>,expected:PersonalWriteBoundary,payloadDigest:string){
    this.tx();this.active(expected);const c=this.context(spaceId,contextId);
    if(!equal(c.expected,expected)||!equal(c.recipient,principal)||!equal(this.principal(principal.id),principal)||c.digest!==payloadDigest)fail("接收方声明与精确资料包不匹配");
    const dispatchId=`data:${contextId}`,row=this.db.prepare("SELECT object_id FROM personal_dispatches WHERE id=?").get(dispatchId) as {object_id:string}|undefined;
    const intent=row?this.vault.readServiceObject<{input:{id:string;payload:unknown};binding:PersonalDispatchBinding;payloadErased:boolean;permit:{consumed:boolean}|null}>("dispatch",row.object_id):null;
    const reservation=this.db.prepare("SELECT context_id,consumed,byte_length FROM personal_data_reservations WHERE dispatch_id=?").get(dispatchId) as {context_id:string;consumed:number;byte_length:number}|undefined;
    if(!intent||intent.value.input.id!==dispatchId||intent.value.payloadErased||!intent.value.permit?.consumed||intent.value.binding.parameterDigest!==payloadDigest||dispatchEffectDigest(intent.value.input.payload)!==payloadDigest||intent.value.binding.sessionId!==principal.sessionId||intent.value.binding.hostId!==principal.hostId||intent.value.binding.connectionId!==principal.connectionId||!reservation||reservation.context_id!==contextId||reservation.consumed!==1||reservation.byte_length!==c.byteLength)fail("资料包尚未消费或声明归属失效");
    return this.vault.withObservedTime(observedAt=>({dispatchId,observedAt,caseId:c.caseId,recordIds:Object.keys(c.recordRevisions),recordRevisions:structuredClone(c.recordRevisions)}));
  }
  enqueue(dispatch:PersonalDispatch,spaceId:string,contextId:string,expected:PersonalWriteBoundary){
    if(!dispatch.usesDatabase(this.db))fail("资料与出站必须共享权威数据库");
    return dispatch.createEnqueueAtomic(()=>{
      this.active(expected);const c=this.context(spaceId,contextId);
      if(c.attachmentSubjects||c.integrationUse)throw new ClientError("资料须经原生编译与任务最终写闸，不支持通用描述符派发",422);
      const identity={hostId:c.recipient.hostId,connectionId:c.recipient.connectionId,sessionId:c.recipient.sessionId,nativeRequestId:null};
      return {grant:{...identity,spaceId,purpose:c.processingPurpose,recordIds:Object.keys(c.recordRevisions),parameterDigest:c.digest,expiresAt:c.expiresAt,maxCalls:1,maxCostMicros:0,costUnit:"data-delivery-only",caseBinding:{caseId:c.caseId,spaceId,controlGeneration:c.controlGeneration,hardConstraintsRevision:c.hardConstraintsRevision},dataBinding:{contextId}},
        intent:{id:`data:${contextId}`,...identity,recordRevisions:c.recordRevisions,expiresAt:c.expiresAt,maxCostMicros:0,payload:c.payload}};
    });
  }
  private context(spaceId:string,id:string,allowQuarantined=false):DataCompiledContext{
    const row=this.db.prepare("SELECT * FROM personal_data_contexts WHERE id=? AND space_id=?").get(id,spaceId) as ContextRow|undefined;
    if(!row||row.state!=="ready"||row.quarantined&&!allowQuarantined)fail("资料编译包已删除或隔离");
    const item=this.vault.readCaseObject<DataCompiledContext>(spaceId,row.object_id),c=item?.value;
    if(!c||item!.revision!==1||c.id!==id||c.spaceId!==spaceId||c.caseId!==row.case_id||c.processorGrantId!==row.processor_grant_id||c.disclosureGrantId!==row.disclosure_grant_id||row.object_id!==`data-context:${id}`||c.digest!==dispatchEffectDigest(c.payload)||c.byteLength!==Buffer.byteLength(JSON.stringify(c.payload))+(c.attachmentSubjects?.reduce((n,s)=>n+s.byteLength,0)??0)||!equal(c.attachmentSubjects??null,c.payload.attachments??null)||(c.integrationUse??null)!==(c.payload.integrationUse??null)||c.integrationUse!==undefined&&!integrationDataUses.includes(c.integrationUse)||c.integrationUse==='query'&&(c.caseRequirements!==undefined||c.payload.caseRequirements!==undefined||c.fields.includes('text')||c.payload.records.some(r=>Object.hasOwn(r.values,'text'))))throw new ClientError("资料编译包身份或正文损坏",422);return c;
  }
  /** Original-authority input to the native Memory compiler. No action grant,
   * model-send report or execution permit is created by this read. */
  integrationContextForCompiler(spaceId:string,id:string,use:IntegrationDataUse,recipient:Readonly<DataPrincipal>,expected:PersonalWriteBoundary,time:number):DataCompiledContext{
    this.tx();this.active(expected);const c=this.context(spaceId,id);
    if(use==='forget'&&(c.caseRequirements||c.fields.includes('text')||c.payload.records.some(record=>Object.hasOwn(record.values,'text'))))fail('forget 不能读取事项或记录正文');
    if(!integrationDataUses.includes(use)||c.integrationUse!==use||c.attachmentSubjects||c.expiresAt<=time||!equal(c.expected,expected)||!equal(c.recipient,recipient)||!equal(this.principal(recipient.id),recipient))fail('集成资料用途、接收方、版本或期限已变化');
    const p=this.valid(c.spaceId,c.processorGrantId,'processor_read',c.processingPurpose,c.recordRevisions,c.fields,c.caseId,c.expiresAt,time,c.caseRequirements),r=this.valid(c.spaceId,c.disclosureGrantId,'recipient_disclosure',c.processingPurpose,c.recordRevisions,c.fields,c.caseId,c.expiresAt,time,c.caseRequirements,undefined,use);
    this.budgetState(p);this.budgetState(r);
    const state=this.vault.caseDispatchState(c.spaceId,c.caseId),requirements=this.casePayload(c.spaceId,c.caseId,c.caseRequirements);
    if(p.revision!==c.processorGrantRevision||r.revision!==c.disclosureGrantRevision||!equal(r.principal,c.recipient)||!state||!['open','active','waiting'].includes(state.state)||state.controlGeneration!==c.controlGeneration||state.hardConstraintsRevision!==c.hardConstraintsRevision||state.hardConstraintsCount!==0&&!c.caseRequirements||!equal(requirements??null,c.payload.caseRequirements??null))fail('集成资料原授权或事项限制已变化');
    return structuredClone(c);
  }
  /** Original same-database participant for one real Native use. The caller
   * records the unique business snapshot and all reservations in this SAME
   * transaction. Unknown handoff stays charged; a retry is a ledger lookup. */
  reserveIntegrationDisclosures(spaceId:string,contextIds:readonly string[],use:IntegrationDataUse,recipient:Readonly<DataPrincipal>,expected:PersonalWriteBoundary,time:number):DataCompiledContext[]{
    this.tx();
    if(!Array.isArray(contextIds)||contextIds.length<1||contextIds.length>100||new Set(contextIds).size!==contextIds.length)throw new ClientError('集成资料批次范围无效',400);
    const contexts=contextIds.map(id=>this.integrationContextForCompiler(spaceId,id,use,recipient,expected,time));
    // Validate every original context before charging any of them. SQL and
    // encrypted budget objects then roll back with the caller's use/outbox.
    for(const context of contexts)this.take(this.grant(spaceId,context.disclosureGrantId),context.byteLength,true);
    return contexts;
  }
  /** Final same-Dispatch media handoff; no second reservation or permit consumption. */
  mediaContextForCompiler(spaceId:string,id:string,caseId:string,subjects:DataAttachmentSubject[],expected:PersonalWriteBoundary,time:number):DataCompiledContext {
    this.tx();this.active(expected);const c=this.context(spaceId,id);
    if(c.caseId!==caseId||!c.attachmentSubjects||!equal(c.expected,expected)||!equal(c.attachmentSubjects,subjects)||c.caseRequirements||Object.keys(c.recordRevisions).length||c.fields.length||c.expiresAt<=time)fail("Original media context changed");
    const p=this.valid(spaceId,c.processorGrantId,"processor_read",c.processingPurpose,c.recordRevisions,c.fields,caseId,c.expiresAt,time,undefined,c.attachmentSubjects),r=this.valid(spaceId,c.disclosureGrantId,"recipient_disclosure",c.processingPurpose,c.recordRevisions,c.fields,caseId,c.expiresAt,time,undefined,c.attachmentSubjects);
    if(p.revision!==c.processorGrantRevision||r.revision!==c.disclosureGrantRevision||!equal(r.principal,c.recipient))fail("Original media grants changed");
    return structuredClone(c);
  }
  assertProviderMediaHandoff(contextId:string,grant:DispatchGrantInput,dispatchId:string,time:number):void {
    this.tx();const c=this.validate(contextId,grant,time);if(grant.dataBinding?.kind!=="provider_media_v1"||grant.opencodeInvocationBinding?.invocationId!==dispatchId)fail("Media handoff identity changed");
    const row=this.db.prepare("SELECT r.context_id,r.grant_id,r.byte_length,r.consumed,d.state,l.context_id linked_context FROM personal_data_reservations r JOIN personal_dispatches d ON d.id=r.dispatch_id JOIN personal_data_context_dispatches l ON l.dispatch_id=r.dispatch_id WHERE r.dispatch_id=?").get(dispatchId) as {context_id:string;grant_id:string;byte_length:number;consumed:number;state:string;linked_context:string}|undefined;
    if(!row||row.context_id!==c.id||row.linked_context!==c.id||row.grant_id!==c.disclosureGrantId||row.byte_length!==c.byteLength||row.consumed!==1||!["admitted","unknown"].includes(row.state))fail("Media handoff reservation unavailable");
  }
  private validateProviderMedia(c:DataCompiledContext,grant:DispatchGrantInput,time:number):DataCompiledContext {
    const b=grant.dataBinding;if(!b||b.kind!=="provider_media_v1"||!c.attachmentSubjects||c.caseRequirements||Object.keys(c.recordRevisions).length||c.fields.length||!grant.deviceInputBinding||!grant.opencodeInvocationBinding||grant.claudeInvocationBinding||grant.acpInvocationBinding||grant.mandateBinding||grant.humanBinding||grant.connectionTrialBinding)throw new ClientError("Media context requires the exact owned device/provider compiler",422);
    const p=this.valid(c.spaceId,c.processorGrantId,"processor_read",c.processingPurpose,c.recordRevisions,c.fields,c.caseId,c.expiresAt,time,undefined,c.attachmentSubjects),r=this.valid(c.spaceId,c.disclosureGrantId,"recipient_disclosure",c.processingPurpose,c.recordRevisions,c.fields,c.caseId,c.expiresAt,time,undefined,c.attachmentSubjects),owned=ownedProviderMediaBinding(c.recipient.id),target=owned.modelTarget;
    if(!target||p.revision!==c.processorGrantRevision||r.revision!==c.disclosureGrantRevision||!equal(c.recipient,r.principal)||b.contextId!==c.id||b.recipientId!==c.recipient.id||b.instanceEpoch!==owned.instanceEpoch||b.nativePayloadDigest!==grant.parameterDigest||b.attachmentDigest!==dispatchEffectDigest(c.attachmentSubjects)||c.attachmentSubjects.some(v=>v.mimeType!=="image/png"&&v.mimeType!=="image/jpeg")||c.expiresAt<=time||grant.expiresAt>c.expiresAt||grant.expiresAt>owned.policy.expiresAt||grant.hostId!==owned.hostId||grant.connectionId!==owned.instanceEpoch||grant.sessionId!==grant.opencodeInvocationBinding.invocationId||grant.nativeRequestId!==null||grant.purpose!=="opencode_prompt"||grant.recordIds.length||grant.maxCalls!==1||grant.maxCostMicros!==target.billing.maxCostMicros||grant.costUnit!=="USD-micro"||!grant.caseBinding||grant.caseBinding.caseId!==c.caseId||grant.caseBinding.spaceId!==c.spaceId||grant.caseBinding.controlGeneration!==c.controlGeneration||grant.caseBinding.hardConstraintsRevision!==c.hardConstraintsRevision)fail("Media effect, current grants or owned recipient changed");
    return c;
  }
  validate(contextId:string,grant:DispatchGrantInput,time:number):DataCompiledContext{
    this.tx();const c=this.context(grant.spaceId,contextId);this.active(c.expected);
    if(c.attachmentSubjects)return this.validateProviderMedia(c,grant,time);
    if(c.integrationUse)throw new ClientError('集成资料须由原任务编译绑定并逐份核验',422);
    if(grant.dataBinding?.kind)throw new ClientError("Non-media context cannot use provider media binding",422);
    const currentCase=this.casePayload(c.spaceId,c.caseId,c.caseRequirements);if((!!c.caseRequirements)!==(c.payload.effect==="requirements_transfer_only")||!equal(currentCase??null,c.payload.caseRequirements??null))fail("事项资料正文已变化");
    const p=this.valid(c.spaceId,c.processorGrantId,"processor_read",c.processingPurpose,c.recordRevisions,c.fields,c.caseId,c.expiresAt,time,c.caseRequirements,c.attachmentSubjects),r=this.valid(c.spaceId,c.disclosureGrantId,"recipient_disclosure",c.processingPurpose,c.recordRevisions,c.fields,c.caseId,c.expiresAt,time,c.caseRequirements,c.attachmentSubjects);
    if(p.revision!==c.processorGrantRevision||r.revision!==c.disclosureGrantRevision||!equal(c.recipient,r.principal)||c.expiresAt<=time||grant.expiresAt>c.expiresAt||grant.purpose!==c.processingPurpose||grant.parameterDigest!==c.digest||!equal(sorted(grant.recordIds),sorted(Object.keys(c.recordRevisions)))||!grant.caseBinding||grant.caseBinding.caseId!==c.caseId||grant.caseBinding.spaceId!==c.spaceId||grant.caseBinding.controlGeneration!==c.controlGeneration||grant.caseBinding.hardConstraintsRevision!==c.hardConstraintsRevision||grant.hostId!==c.recipient.hostId||grant.connectionId!==c.recipient.connectionId||grant.sessionId!==c.recipient.sessionId||grant.nativeRequestId!==null)fail("出站资料包、接收方或实际效果不匹配");return c;
  }
  /** Only fixed requirements disclosure; never approval to execute or proof the rules were obeyed. */
  assertRequirementsTransfer(contextId:string,grant:DispatchGrantInput,time:number):void {
    const c=this.validate(contextId,grant,time);
    if(!c.caseRequirements||c.payload.effect!=="requirements_transfer_only"||!c.payload.caseRequirements||!Array.isArray(c.payload.caseRequirements.values.hardConstraints)||grant.nativeRequestId!==null||grant.mandateBinding!==undefined||grant.humanBinding!==undefined||grant.costUnit!=="data-delivery-only"||grant.maxCalls!==1||grant.maxCostMicros!==0)throw new ClientError("未验证执行硬规则；仅允许本人双授权的精确要求传递",422);
  }
  private budgetState(g:DataGrant){
    assertOriginalMemoryUseIntegrity(this.db,this.vault);
    const columns=["uses_reserved","bytes_reserved","uses_consumed","bytes_consumed"] as const;
    const row=this.db.prepare("SELECT uses_reserved,bytes_reserved,uses_consumed,bytes_consumed FROM personal_data_budget WHERE grant_id=?").get(g.id) as Record<typeof columns[number],number>|undefined;
    const item=this.vault.readCaseObject<Record<typeof columns[number],number>&{grantId:string}>(g.spaceId,`data-budget:${g.id}`);
    if(!row||!item||item.value.grantId!==g.id||columns.some(key=>!integer(row[key])||item.value[key]!==row[key]))throw new ClientError("资料授权预算正文与投影不一致",422);
    const floor=this.db.prepare('SELECT COUNT(*) uses,COALESCE(SUM(byte_length),0) bytes FROM personal_integration_memory_reservations WHERE grant_id=?').get(g.id) as {uses:number;bytes:number};
    if(!integer(floor.uses)||!integer(floor.bytes)||row.uses_reserved+row.uses_consumed<floor.uses||row.bytes_reserved+row.bytes_consumed<floor.bytes)throw new ClientError('集成资料原预算水位回退',409);
    return{row,item};
  }
  private take(g:DataGrant,bytes:number,reserve:boolean){
    const {item}=this.budgetState(g);
    const result=this.db.prepare(`UPDATE personal_data_budget SET ${reserve?'uses_reserved=uses_reserved+1,bytes_reserved=bytes_reserved+?':'uses_consumed=uses_consumed+1,bytes_consumed=bytes_consumed+?'} WHERE grant_id=? AND uses_reserved+uses_consumed<? AND bytes_reserved+bytes_consumed<=?`).run(bytes,g.id,g.maxUses,g.maxBytes-bytes);
    if(result.changes!==1)fail("资料授权次数或组合披露预算已耗尽");
    if(reserve){item.value.uses_reserved++;item.value.bytes_reserved+=bytes;}else{item.value.uses_consumed++;item.value.bytes_consumed+=bytes;}
    this.vault.writeCaseObject(g.spaceId,`data-budget:${g.id}`,item.revision+1,item.value);
  }
  reserve(contextId:string,grant:DispatchGrantInput,dispatchId:string,time:number){
    const c=this.validate(contextId,grant,time),g=this.grant(c.spaceId,c.disclosureGrantId);this.take(g,c.byteLength,true);
    this.db.prepare("INSERT INTO personal_data_reservations VALUES(?,?,?,?,0)").run(dispatchId,c.id,g.id,c.byteLength);this.audit("data.disclosure_admitted",dispatchId,1,time);
  }
  consume(contextId:string,grant:DispatchGrantInput,dispatchId:string,time:number){
    const c=this.validate(contextId,grant,time),row=this.db.prepare("SELECT context_id,grant_id,byte_length,consumed FROM personal_data_reservations WHERE dispatch_id=?").get(dispatchId) as {context_id:string;grant_id:string;byte_length:number;consumed:number}|undefined;
    if(!row||row.context_id!==c.id||row.grant_id!==c.disclosureGrantId||row.byte_length!==c.byteLength||row.consumed)fail("资料披露预留已消费或不匹配");
    this.db.prepare("UPDATE personal_data_reservations SET consumed=1 WHERE dispatch_id=? AND consumed=0").run(dispatchId);this.audit("data.disclosure_released_to_adapter",dispatchId,1,time);
    // Reservation deliberately remains charged. A host handoff is not proof of remote use or non-execution.
  }
  revoke(spaceId:string,id:string,revision:number,expected:PersonalWriteBoundary){return this.vault.withObservedTime(time=>this.db.transaction(()=>{
    this.active(expected);const g=this.grant(spaceId,id);if(g.revision!==revision)fail("资料授权版本已变化");if(g.state==="revoked")return g;
    g.state="revoked";g.revision++;appendDataGrantHistory(this.db,this.vault,g);this.vault.writeCaseObject(spaceId,`data-grant:${id}`,g.revision,g);this.db.prepare("UPDATE personal_data_grants SET state='revoked',revision=? WHERE id=?").run(g.revision,id);
    const sequence=this.db.prepare("INSERT INTO personal_restrictions(kind,object_id,authority_epoch,created_at) VALUES('data.grant_revoked',?,?,?)").run(id,this.vault.status().authorityEpoch+1,time);
    this.db.prepare("UPDATE personal_vault SET authority_epoch=authority_epoch+1,restriction_sequence=?").run(Number(sequence.lastInsertRowid));
    this.db.prepare("UPDATE personal_dispatches SET state='cancelled',revision=revision+1,updated_at=? WHERE state='pending'").run(time);
    for(const row of this.db.prepare("SELECT id,object_id FROM personal_data_contexts WHERE state='ready' AND (processor_grant_id=? OR disclosure_grant_id=?)").all(id,id) as Array<{id:string;object_id:string}>){eraseIntegrationMemoryUseContext(this.db,this.vault,row.id,time);this.vault.eraseCaseObject(spaceId,row.object_id);this.db.prepare("UPDATE personal_data_contexts SET state='erased' WHERE id=?").run(row.id);}
    // Clear locally queued material without asserting that an admitted remote operation stopped.
    let after="";for(;;){const rows=this.db.prepare("SELECT id,object_id,state,revision FROM personal_dispatches WHERE id>? ORDER BY id LIMIT 32").all(after) as Array<{id:string;object_id:string;state:string;revision:number}>;if(!rows.length)break;
      for(const row of rows){after=row.id;const item=this.vault.readServiceObject<{input:{payload:unknown;grantId:string};binding:{grantId:string};payloadErased:boolean;permit:{consumed:boolean}|null}>("dispatch",row.object_id);
        if(!item)throw new ClientError("出站正文缺失，资料撤销停止",422);if(item.value.payloadErased)continue;
        const grant=this.vault.readServiceObject<DispatchGrantInput>("dispatch_grant",item.value.binding.grantId);if(!grant)throw new ClientError("出站授权正文缺失",422);
        const contextId=grant.value.dataBinding?.contextId;if(!contextId)continue;
        const scope=this.db.prepare("SELECT processor_grant_id,disclosure_grant_id FROM personal_data_contexts WHERE id=?").get(contextId) as {processor_grant_id:string;disclosure_grant_id:string}|undefined;
        if(!scope)throw new ClientError("出站资料关联缺失，撤销停止",422);if(scope.processor_grant_id!==id&&scope.disclosure_grant_id!==id)continue;
        item.value.input.payload=null;item.value.payloadErased=true;if(item.value.permit)item.value.permit.consumed=true;
        this.vault.writeServiceObject("dispatch",row.object_id,item.revision+1,item.value);
        this.db.prepare("UPDATE personal_dispatches SET state=?,revision=revision+1,updated_at=? WHERE id=?").run(row.state==="admitted"?"unknown":row.state==="pending"?"cancelled":row.state,time,row.id);
        this.audit("data.dispatch_material_erased",row.id,row.revision+1,time);
      }
    }
    this.audit("data.grant_revoked",id,g.revision,time);return g;
  }).immediate());}
}

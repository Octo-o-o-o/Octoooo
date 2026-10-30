import type {PersonalDataDispatchBinding} from '../../modules/shared/provider-media-dispatch.js';
import type {PersonalDeviceInputBinding} from "../../modules/shared/personal-device-input-types.js";
import type {PersonalIntegrationScope,PersonalIntegrationGrantBinding} from '../../modules/shared/personal-integration-scope.js';
import type {BoundedOwnerTestAuthority} from '../../modules/personal/ports/bounded-owner-test.js';
import {HostError} from '@anyvia/contracts/host';
import {integrationAllowsNamespaceTarget} from '@anyvia/contracts/integration';
import {integrationDigest,integrationNamespaceSetDigest} from '@anyvia/contracts/integration-digest';
import type { MandateBinding } from "./mandate-types.js";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type Database from "better-sqlite3";
import type { PersonalDispatchBinding, PersonalDispatchState, PersonalWriteBoundary } from "@anyvia/contracts/types";
import { ClientError } from "../../modules/shared/client-error.js";
import type { PersonalDispatchVault } from "../../modules/personal/ports/vault.js";
import type {PersonalBoundedOwnerGoalFence} from '../../modules/personal/ports/bounded-owner-goal.js';

/** Internal service: callers must authenticate owner operations and bind hosts from trusted transport identity. */
export interface CaseGrantBinding { caseId: string; spaceId: string; controlGeneration: number; hardConstraintsRevision: number }
export interface HumanDispatchBinding {requestId:string;challengeId:string}
export interface HumanDispatchParticipant {
 validate(grant:DispatchGrantInput,now:number,dispatchId?:string):void;
 commitEnqueue(grant:DispatchGrant,input:DispatchInput,now:number):void;
}
export interface AcpInvocationParticipant {
 usesDatabase(db:Database.Database):boolean;
 validate(grant:DispatchGrantInput,time:number,dispatchId?:string):void;
 commitEnqueue(grant:DispatchGrant,input:DispatchInput,time:number):void;
}
export interface DispatchGrantInput {
  integrationScope?:PersonalIntegrationScope;
  integrationBinding?:PersonalIntegrationGrantBinding;
  deviceInputBinding?:PersonalDeviceInputBinding;
  acpInvocationBinding?:{invocationId:string};
  claudeInvocationBinding?:{invocationId:string};
  opencodeInvocationBinding?:{invocationId:string};
  openclawInvocationBinding?:{invocationId:string};
  connectionTrialBinding?:{trialId:string};
  humanBinding?:HumanDispatchBinding;
  caseBinding?: CaseGrantBinding;
  mandateBinding?: MandateBinding;
  dataBinding?: PersonalDataDispatchBinding;
  hostId: string; connectionId: string; sessionId: string; nativeRequestId: string | null;
  spaceId: string; purpose: string; recordIds: string[];
  parameterDigest: string; expiresAt: number;
  maxCalls: number; maxCostMicros: number; costUnit: string;
}
export interface DispatchGrant extends DispatchGrantInput { id: string; revision: number; active: boolean }
export interface DispatchBudget {
  callsReserved: number; callsSettled: number; costReservedMicros: number; costSettledMicros: number;
}
export interface DispatchInput {
  id: string; grantId: string; grantRevision: number;
  hostId: string; connectionId: string; sessionId: string; nativeRequestId: string | null;
  recordRevisions: Record<string, number>; expiresAt: number; maxCostMicros: number; payload: unknown;
}
export interface DispatchView { id: string; state: PersonalDispatchState; revision: number }
export interface DispatchHost { hostId: string; connectionId: string }
export interface DispatchPermit {
  dispatchId: string; token: string; expiresAt: number; binding: PersonalDispatchBinding;
}
interface Intent {
  input: DispatchInput; fingerprint: string; binding: PersonalDispatchBinding;
  payloadErased: boolean;
  permit: { digest: string; expiresAt: number; consumed: boolean } | null;
  reservation: { calls: number; costMicros: number } | null;
  receipt: DispatchReceipt | null;
}
/** Evidence is supplied only by an authenticated connector reconciler, never inferred from a timeout. */
export interface DispatchReceipt {
  reference: string; outcome: "completed" | "failed" | "not_executed"; actualCostMicros: number;
}
/** Additional limits participate in the same authoritative Dispatch transaction. */
interface MandateParticipant {
  usesDatabase(db: Database.Database): boolean;
  validate(binding: MandateBinding, grant: DispatchGrantInput, time: number): unknown;
  reserve(binding: MandateBinding, grant: DispatchGrant, dispatchId: string, cost: number, time: number): void;
  assertReservation(binding: MandateBinding, grant: DispatchGrant, dispatchId: string): void;
  settle(binding: MandateBinding, grant: DispatchGrant, dispatchId: string, receipt: DispatchReceipt, time: number): void;
}
type DispatchRow = { id: string; object_id: string; state: PersonalDispatchState; revision: number };
const digest = (value: string): string => createHash("sha256").update(value).digest("hex");
const fail = (message: string): never => { throw new ClientError(message, 409); };
const integer = (v: number, minimum = 0): boolean => Number.isSafeInteger(v) && v >= minimum && v <= Number.MAX_SAFE_INTEGER / 4;
const identifier = (v: string): boolean => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(v);
const keysOnly = (v: object, allowed: readonly string[]): boolean => Object.getPrototypeOf(v) === Object.prototype && Object.keys(v).every(k=>allowed.includes(k));
function canonical(value: unknown, depth = 0): string {
  if (depth > 20) throw new ClientError("意图结构过深");
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) {
    if(value.length>4096 || Array.from({length:value.length},(_,i)=>i).some(i=>!Object.hasOwn(value,i))) throw new ClientError("意图数组无效或过大");
    return `[${value.map(v => canonical(v, depth + 1)).join(",")}]`;
  }
  if (typeof value === "object" && value && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k], depth + 1)}`).join(",")}}`;
  }
  throw new ClientError("意图必须为有效 JSON");
}
export function dispatchEffectDigest(payload: unknown): string {
  const encoded = canonical(payload);
  if (Buffer.byteLength(encoded) > 64 * 1024) throw new ClientError("意图内容过大");
  return digest(encoded);
}

/** Called within the source deletion transaction. Receipts/bindings survive, local source-derived text does not. */
export function redactPersonalDispatchRecords(db: Database.Database, vault: PersonalDispatchVault, ids: readonly string[], now = Date.now()): number {
  const deleted = new Set(ids);
  return db.transaction(() => {
    let changed = 0;
    const rows = db.prepare("SELECT id,object_id,state,revision FROM personal_dispatches").all() as DispatchRow[];
    for (const row of rows) {
      const item = vault.readServiceObject<Intent>("dispatch",row.object_id);
      if (!item) throw new ClientError("出站意图缺失，删除事务停止以免漏清正文",409);
      if (item.value.payloadErased) continue;
      // Legacy intents could omit versions. The authoritative grant still identifies their source scope.
      const grant = vault.readServiceObject<DispatchGrant>("dispatch_grant",item.value.binding.grantId);
      if (!grant) throw new ClientError("出站授权缺失，删除事务停止以免漏清正文",409);
      const sourceIds = new Set([...Object.keys(item.value.binding.recordRevisions),...grant.value.recordIds]);
      if (![...sourceIds].some(id => deleted.has(id))) continue;
      item.value.input.payload = null;
      item.value.payloadErased = true;
      if (item.value.permit) item.value.permit.consumed = true;
      vault.writeServiceObject("dispatch",row.object_id,item.revision+1,item.value);
      const state = row.state === "pending" ? "cancelled" : row.state === "admitted" ? "unknown" : row.state;
      db.prepare("UPDATE personal_dispatches SET state=?,revision=revision+1,updated_at=? WHERE id=?").run(state,now,row.id);
      db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('dispatch.payload_erased',?,?,?)").run(row.id,row.revision+1,now);
      changed++;
    }
    return changed;
  })();
}

/** Durable queue and final-admission authority. It performs no network calls and grants no native approval bypass. */
interface DataAccessParticipant {
  assertRequirementsTransfer?(contextId:string,grant:DispatchGrantInput,time:number):void;
  usesDatabase(db:Database.Database):boolean;
  commitEnqueue(contextId:string,grant:DispatchGrantInput,dispatchId:string,time:number):void;
  validate(contextId:string,grant:DispatchGrantInput,time:number):unknown;
  reserve(contextId:string,grant:DispatchGrantInput,dispatchId:string,time:number):void;
  consume(contextId:string,grant:DispatchGrantInput,dispatchId:string,time:number):void;
}
export interface ConnectionTrialParticipant {usesDatabase(db:unknown):boolean;validate(grant:DispatchGrantInput,time:number):void;commitEnqueue(grant:DispatchGrantInput,dispatchId:string,time:number):void}
export class PersonalDispatch {
  private boundedGoals:PersonalBoundedOwnerGoalFence|null=null;
  installBoundedOwnerGoalFence(value:PersonalBoundedOwnerGoalFence):void{
    if(!value.usesDatabase(this.db)||value.claim.constructor.name==='AsyncFunction'||value.assert.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');
    // Constructors may rediscover the same Original service; never replace a
    // previously installed port or inherit an optional test-mode flag.
    if(!this.boundedGoals)this.boundedGoals=value;
  }
  private boundedTestAuthority:BoundedOwnerTestAuthority|null=null;
  attachBoundedOwnerTestAuthority(value:BoundedOwnerTestAuthority):void{
    if(this.boundedTestAuthority||!value.usesDatabase(this.db)||value.assertScope.constructor.name==='AsyncFunction'||value.recordScopeGrant.constructor.name==='AsyncFunction'||value.assertTaskClaim.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');this.boundedTestAuthority=value;
  }
  /** Persisted test scopes fail closed even after the opt-in driver is absent. */
  assertBoundedOwnerTestScope(scope:PersonalIntegrationScope,limits?:{maxCalls:number;maxCostMicros:number}):void{
    if(!scope.boundedTestAuthorization)return;
    if(!this.boundedTestAuthority)throw new HostError('AUTH_REVOKED');
    const result:unknown=this.boundedTestAuthority.assertScope(structuredClone(scope),limits?structuredClone(limits):undefined);
    if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
  }
  private acpInvocations:AcpInvocationParticipant|undefined;
  private deviceInputs:AcpInvocationParticipant|null=null;
  attachDeviceInputs(value:AcpInvocationParticipant){if(this.deviceInputs||!value.usesDatabase(this.db))throw new Error("Device input participant database mismatch or already attached");this.deviceInputs=value;}
  private validateDeviceInput(grant:DispatchGrantInput,time:number,dispatchId?:string){if(grant.deviceInputBinding){if(!this.deviceInputs||!grant.caseBinding||!(grant.claudeInvocationBinding||grant.opencodeInvocationBinding)||grant.humanBinding||grant.mandateBinding||(grant.dataBinding&&grant.dataBinding.kind!=="provider_media_v1")||grant.acpInvocationBinding||grant.connectionTrialBinding)throw new ClientError("设备输入原生编译未接通",422);this.deviceInputs.validate(grant,time,dispatchId);}}
  attachAcpInvocations(value:AcpInvocationParticipant){if(this.acpInvocations||!value.usesDatabase(this.db))throw new Error("ACP participant database mismatch or already attached");this.acpInvocations=value;}
  private validateAcp(grant:DispatchGrantInput,time:number,dispatchId?:string){if(grant.acpInvocationBinding){if(!keysOnly(grant.acpInvocationBinding,["invocationId"])||!identifier(grant.acpInvocationBinding.invocationId)||!this.acpInvocations)throw new ClientError("ACP invocation authority is not connected",422);this.acpInvocations.validate(grant,time,dispatchId);}}
  private claudeInvocations:AcpInvocationParticipant|undefined;
  attachClaudeInvocations(value:AcpInvocationParticipant){if(this.claudeInvocations||!value.usesDatabase(this.db))throw new Error("Claude participant database mismatch or already attached");this.claudeInvocations=value;}
  private validateClaude(grant:DispatchGrantInput,time:number,dispatchId?:string){if(grant.claudeInvocationBinding){if(!keysOnly(grant.claudeInvocationBinding,["invocationId"])||!identifier(grant.claudeInvocationBinding.invocationId)||!this.claudeInvocations)throw new ClientError("Claude invocation authority is not connected",422);this.claudeInvocations.validate(grant,time,dispatchId);}}
  private opencodeInvocations:AcpInvocationParticipant|undefined;
  attachOpenCodeInvocations(value:AcpInvocationParticipant){if(this.opencodeInvocations||!value.usesDatabase(this.db))throw new Error("OpenCode participant database mismatch or already attached");this.opencodeInvocations=value;}
  private validateOpenCode(grant:DispatchGrantInput,time:number,dispatchId?:string){if(grant.opencodeInvocationBinding){if(!keysOnly(grant.opencodeInvocationBinding,["invocationId"])||!identifier(grant.opencodeInvocationBinding.invocationId)||!this.opencodeInvocations)throw new ClientError("OpenCode invocation authority is not connected",422);this.opencodeInvocations.validate(grant,time,dispatchId);}}
  private openclawInvocations:AcpInvocationParticipant|undefined;
  attachOpenClawInvocations(value:AcpInvocationParticipant){if(this.openclawInvocations||!value.usesDatabase(this.db))throw new Error("OpenClaw participant database mismatch or already attached");this.openclawInvocations=value;}
  private validateOpenClaw(grant:DispatchGrantInput,time:number,dispatchId?:string){if(grant.openclawInvocationBinding){if(!keysOnly(grant.openclawInvocationBinding,["invocationId"])||!identifier(grant.openclawInvocationBinding.invocationId)||!this.openclawInvocations)throw new ClientError("OpenClaw invocation authority is not connected",422);this.openclawInvocations.validate(grant,time,dispatchId);}}
  private connectionTrials:ConnectionTrialParticipant|undefined;
  attachConnectionTrials(participant:ConnectionTrialParticipant):void{if(this.connectionTrials||!participant.usesDatabase(this.db))throw new Error("Trial participant must attach once to the authoritative database");this.connectionTrials=participant;}
  private validateConnectionTrial(grant:DispatchGrantInput,time:number){if(grant.connectionTrialBinding){const b=grant.connectionTrialBinding;if(!keysOnly(b,["trialId"])||!identifier(b.trialId)||!this.connectionTrials)throw new ClientError("连接试运行编译未接通",422);this.connectionTrials.validate(grant,time);}}
  /** Internal tightening only; caller already owns observed time and authoritative business transaction. */
  tightenConnectionTrial(id:string,now:number):void{if(!this.db.inTransaction||!integer(now))throw new ClientError("连接收紧需要已有事务",409);const row=this.row(id),item=this.intent(row),grant=this.grant(item.value.input.grantId);if(grant.value.connectionTrialBinding?.trialId!==id)throw new ClientError("连接试运行授权身份不符",422);if(row.state==='pending')this.transition(row,'cancelled',now);else if(row.state==='admitted')this.transition(row,'unknown',now);}
  private dataAccess:DataAccessParticipant|undefined;
  attachDataAccess(data:DataAccessParticipant):void{if(this.dataAccess||!data.usesDatabase(this.db))throw new Error("Data participant may be attached once to the same database");this.dataAccess=data;}
  private validateData(grant:DispatchGrantInput,time:number):void{
    if(grant.recordIds.length&&!grant.dataBinding)throw new ClientError("私人资料必须使用独立读取与接收方披露授权",422);
    if(grant.dataBinding){if(!keysOnly(grant.dataBinding,grant.dataBinding.kind==="provider_media_v1"?["kind","contextId","recipientId","instanceEpoch","nativePayloadDigest","attachmentDigest"]:["contextId"])||!identifier(grant.dataBinding.contextId)||!this.dataAccess)throw new ClientError("资料披露编译服务未接通",422);this.dataAccess.validate(grant.dataBinding.contextId,grant,time);}
  }

  constructor(private readonly db: Database.Database, private readonly vault: PersonalDispatchVault, private readonly now: () => number = Date.now, private readonly mandates?:MandateParticipant, private readonly human?:HumanDispatchParticipant) {
    if(mandates&&!mandates.usesDatabase(db))throw new Error("Dispatch/Mandate must share database");
    db.transaction(()=>{
      db.exec(`CREATE TABLE IF NOT EXISTS personal_dispatch_clock (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1), high_water INTEGER NOT NULL CHECK(high_water>=0)
      )`);
      db.prepare("INSERT INTO personal_dispatch_clock(singleton,high_water) VALUES(1,0) ON CONFLICT(singleton) DO NOTHING").run();
    }).immediate();
  }
  usesDatabase(db:Database.Database):boolean{return this.db===db;}
  private time(restrictOnly = false): number {
    if (this.db.inTransaction) return fail("出站服务不能在外层事务中调用，时钟高水位须独立提交");
    return this.vault.withObservedTime((effective, wall) => {
      // The outer boundary already persisted the single observation before business validation.
      this.db.prepare("UPDATE personal_dispatch_clock SET high_water=? WHERE singleton=1 AND high_water<?").run(effective, effective);
      if (!restrictOnly && wall < effective) return fail("系统时钟回拨或不可置信，停止新的出站操作");
      return effective;
    });
  }
  private authority() {
    const status = this.vault.status();
    if (status.state !== "unlocked") throw new ClientError("请先解锁个人资料库", 423);
    if (status.restoreQuarantined) return fail("恢复资料仍在隔离，不能授予或消费行动权限");
    return status;
  }
  private audit(operation: string, id: string, revision: number, now: number): void {
    this.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(operation, id, revision, now);
  }
  private row(id: string): DispatchRow {
    if (!identifier(id)) throw new ClientError("意图身份无效");
    const row = this.db.prepare("SELECT id,object_id,state,revision FROM personal_dispatches WHERE id=?").get(id) as DispatchRow | undefined;
    if (!row) throw new ClientError("意图不存在", 404);
    return row;
  }
  private intent(row: DispatchRow) {
    const item = this.vault.readServiceObject<Intent>("dispatch", row.object_id);
    if (!item || item.value.input.id !== row.id) return fail("出站意图损坏，必须核对");
    return item;
  }
  private transition(row: DispatchRow, state: PersonalDispatchState, now: number): DispatchView {
    this.db.prepare("UPDATE personal_dispatches SET state=?,revision=revision+1,updated_at=?,admitted_at=CASE WHEN ?='admitted' THEN ? ELSE admitted_at END WHERE id=?")
      .run(state, now, state, now, row.id);
    this.audit(`dispatch.${state}`, row.id, row.revision + 1, now);
    return { id: row.id, state, revision: row.revision + 1 };
  }
  private host(intent: Intent, host: DispatchHost): void {
    if (intent.binding.hostId !== host.hostId || intent.binding.connectionId !== host.connectionId) fail("出站宿主身份不匹配");
  }
  private grant(id: string) {
    if (this.db.prepare("SELECT 1 FROM personal_restored_grants WHERE grant_id=?").get(id)) return fail("恢复前的出站授权已永久隔离，请重新授权");
    return this.historicalGrant(id);
  }
  /** Receipt accounting may inspect historical scope; it never issues a permit. */
  private historicalGrant(id: string) {
    const result = this.vault.readServiceObject<DispatchGrant>("dispatch_grant", id);
    if (!result) throw new ClientError("出站授权不存在", 404);
    return result;
  }
  private budget(id: string) {
    const result = this.vault.readServiceObject<DispatchBudget>("dispatch_budget", `budget:${id}`);
    if (!result) return fail("额度账本缺失，停止出站");
    return result;
  }
  /** Only current original grants may authorize new work. Historical access is
   * kept private for reconciliation after revocation. */
  inspectGrant(id:string):DispatchGrant{this.authority();return structuredClone(this.grant(id).value);}
  /** Technical cross-store reference only. No permit, reservation, payload
   * release or independently usable Execution grant is created here. */
  integrationReference(id:string,host:DispatchHost,grantId:string,parameterDigest:string,checkOriginal:()=>void){
    if(typeof checkOriginal!=='function'||checkOriginal.constructor.name==='AsyncFunction')throw new ClientError('原集成核验必须同步执行',422);
    return this.vault.withObservedTime(()=>{const now=this.time();return this.db.transaction(()=>{
      const result:unknown=checkOriginal();if(result&&typeof(result as {then?:unknown}).then==='function')throw new ClientError('原集成核验必须同步执行',422);
      const row=this.row(id),item=this.intent(row);this.host(item.value,host);
      const grant=this.validate(item.value,now),binding=grant.integrationBinding;
      if(row.state!=='pending'||!binding||item.value.binding.grantId!==grantId||item.value.binding.parameterDigest!==parameterDigest)throw new ClientError('原 Personal 集成意图不匹配',409);
      return{grantId:grant.id,grantRevision:String(grant.revision),scopeGrantId:binding.scopeGrantId,scopeGrantRevision:String(binding.scopeGrantRevision),...(binding.namespaceTarget?{namespaceTarget:structuredClone(binding.namespaceTarget)}:{})};
    }).immediate();},this.now);
  }
  private integrationParent(grant:DispatchGrantInput,now:number,payload?:unknown):DispatchGrant|undefined{
    const binding=grant.integrationBinding;if(!binding)return;
    if(!keysOnly(binding,['scopeGrantId','scopeGrantRevision','operation','workspaceId','namespaceTarget','tenantId','actorId','deviceId','instanceId','connectionEpoch','authorityEpoch'])||!identifier(binding.scopeGrantId)||!integer(binding.scopeGrantRevision,1)||grant.integrationScope)throw new ClientError('集成原授权绑定无效',422);
    const parent=this.grant(binding.scopeGrantId).value,scope=parent.integrationScope;
    if(scope)this.assertBoundedOwnerTestScope(scope);
    if(scope?.boundedTestAuthorization){
      if(binding.operation==='task.cancel')throw new HostError('AUTH_REVOKED');
      if(binding.operation==='task.create'){if(!this.boundedTestAuthority)throw new HostError('AUTH_REVOKED');const result:unknown=this.boundedTestAuthority.assertTaskClaim(scope,payload);if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}}
    }
    const targetAllowed=scope&&(binding.workspaceId===null?!!scope.namespaceTarget&&integrationAllowsNamespaceTarget(binding.operation)&&integrationDigest(scope.namespaceTarget)===integrationDigest(binding.namespaceTarget??null):!scope.namespaceTarget&&!binding.namespaceTarget&&scope.workspaces.some(w=>w.id===binding.workspaceId));
    if(!scope||!targetAllowed||!parent.active||parent.revision!==binding.scopeGrantRevision||parent.expiresAt<=now||grant.expiresAt>parent.expiresAt||parent.hostId!==grant.hostId||parent.connectionId!==grant.connectionId||parent.spaceId!==grant.spaceId||!scope.operations.includes(binding.operation)||scope.tenantId!==binding.tenantId||scope.actorId!==binding.actorId||scope.deviceId!==binding.deviceId||scope.instanceId!==binding.instanceId||scope.connectionEpoch!==binding.connectionEpoch||scope.authorityEpoch!==binding.authorityEpoch)throw new ClientError('原 Personal 集成授权已失效',409);
    this.vault.assertOwnerWriteBoundary(scope.expected);
    if(binding.operation==='task.create'&&payload!==undefined){
      if(this.boundedGoals){const result:unknown=this.boundedGoals.assert(scope,payload);if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}}
      else{
        const objects=this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='personal_objects'").get(),metadata=this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='personal_recovery_metadata_events'").get();
        if(objects&&this.db.prepare("SELECT 1 FROM personal_objects WHERE id GLOB 'integration-owner-test-definition:*' OR id GLOB 'integration-owner-test-goal:*' OR id GLOB 'integration-owner-test-successor:*' OR id GLOB 'integration-owner-test-successor-state:*' LIMIT 1").get()||metadata&&this.db.prepare("SELECT 1 FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-owner-test-definition:*' OR object_id GLOB 'integration-owner-test-goal:*' OR object_id GLOB 'integration-owner-test-successor:*' OR object_id GLOB 'integration-owner-test-successor-state:*' LIMIT 1").get())throw new HostError('AUTH_REVOKED');
      }
    }
    if(payload!==undefined){const c=payload as Record<string,unknown>;if(c.protocolVersion!=='anyvia.integration/1'||c.operation!==binding.operation||c.workspaceId!==binding.workspaceId||c.tenantId!==binding.tenantId||c.actorId!==binding.actorId||c.deviceId!==binding.deviceId||c.octodeskInstanceId!==binding.instanceId||c.connectionEpoch!==binding.connectionEpoch||c.authorityEpoch!==binding.authorityEpoch||c.connectionId!==parent.connectionId||c.hostId!==parent.hostId)throw new ClientError('集成实际命令与原授权不符',409);}
    return parent;
  }
  createOwnerGrant(input: DispatchGrantInput, expected: PersonalWriteBoundary): DispatchGrant {
    if(expected===undefined)throw new ClientError("缺少原始出站边界",400);
    return this.vault.withObservedTime(() => this.createGrantAt(input, expected), this.now);
  }
  /** Internal Original setup transaction: the granting object and its
   * encrypted technical saga reference commit together. Callbacks may only
   * prepare/write local metadata, never perform an external operation. */
  createOwnerGrantAtomic(prepare:()=>DispatchGrantInput,expected:PersonalWriteBoundary,committed:(grant:DispatchGrant)=>void):DispatchGrant {
    if(expected===undefined||typeof prepare!=='function'||prepare.constructor.name==='AsyncFunction'||typeof committed!=='function'||committed.constructor.name==='AsyncFunction')throw new ClientError('原授权元数据必须同步提交',422);
    return this.vault.withObservedTime(()=>{const time=this.time();return this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(expected);const input=prepare();if(input instanceof Promise){void input.catch(()=>{});throw new ClientError('原授权准备必须同步',422);}const grant=this.createGrantAt(input,expected,time),result:unknown=committed(structuredClone(grant));
      if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new ClientError('原授权元数据必须同步提交',422);}return grant;
    }).immediate();},this.now);
  }
  enqueueOwner(input: DispatchInput, expected: PersonalWriteBoundary): DispatchView {
    if(expected===undefined)throw new ClientError("缺少原始出站边界",400);
    return this.vault.withObservedTime(() => this.enqueueAt(input, expected), this.now);
  }
  revokeOwnerGrant(id: string, revision: number, expected: PersonalWriteBoundary): DispatchGrant {
    if(expected===undefined)throw new ClientError("缺少原始出站边界",400);
    return this.vault.withObservedTime(() => this.revokeGrantAt(id, revision, expected), this.now);
  }
  cancelOwner(id: string, revision: number, expected: PersonalWriteBoundary): DispatchView {
    if(expected===undefined)throw new ClientError("缺少原始出站边界",400);
    return this.vault.withObservedTime(() => this.cancelAt(id, revision, expected), this.now);
  }
  /** Trusted restriction-only boundary. An admitted or unknown dispatch can
   * never be settled by a timeout, empty query or local cancellation. */
  cancelPendingOwnerAtomic(id:string,expected:PersonalWriteBoundary,check:(view:DispatchView,time:number)=>void,committed:(view:DispatchView,time:number)=>void):DispatchView{
    if(expected===undefined||typeof check!=='function'||check.constructor.name==='AsyncFunction'||typeof committed!=='function'||committed.constructor.name==='AsyncFunction')throw new ClientError('原取消核验必须同步',422);
    return this.vault.withObservedTime(()=>{const time=this.time(true);return this.db.transaction(()=>{
      this.authority();this.vault.assertOwnerWriteBoundary(expected);const row=this.row(id);this.intent(row);
      if(!['pending','cancelled'].includes(row.state))throw new ClientError('已受理的原意图不能以本地取消结算',409);
      const verify:unknown=check({id:row.id,state:row.state,revision:row.revision},time);
      if(verify!==undefined){if(verify instanceof Promise)void verify.catch(()=>{});throw new ClientError('原取消核验必须同步',422);}
      const view=row.state==='pending'?this.transition(row,'cancelled',time):{id:row.id,state:row.state,revision:row.revision};
      const result:unknown=committed(structuredClone(view),time);
      if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new ClientError('原取消记账必须同步',422);}return view;
    }).immediate();},this.now);
  }
  /** Trusted internal compiler/connector path. Owner HTTP uses createOwnerGrant. */
  createEnqueueAtomic(prepare:()=>{grant:DispatchGrantInput;intent:Omit<DispatchInput,"grantId"|"grantRevision">},committed?:(view:DispatchView)=>void):DispatchView{
    return this.vault.withObservedTime(()=>{const now=this.time();return this.db.transaction(()=>this.createEnqueuePrepared(prepare(),now,committed)).immediate();},this.now);
  }
  /** Internal bounded batch: projections written by prepare share the existing Dispatch transaction and durable clock floor. */
  createEnqueueBatchAtomic(prepare:()=>Array<{grant:DispatchGrantInput;intent:Omit<DispatchInput,"grantId"|"grantRevision">}>):DispatchView[]{
    return this.vault.withObservedTime(()=>{const now=this.time();return this.db.transaction(()=>{
      const values=prepare();
      if(!Array.isArray(values)||values.length>16)throw new ClientError('出站批次必须同步且有界',422);
      return values.map(value=>this.createEnqueuePrepared(value,now));
    }).immediate();},this.now);
  }
  private createEnqueuePrepared(value:{grant:DispatchGrantInput;intent:Omit<DispatchInput,"grantId"|"grantRevision">},now:number,committed?:(view:DispatchView)=>void):DispatchView{
      const binding=value.grant.integrationBinding;
      if(binding?.operation==='task.create'&&this.boundedGoals){const scope=this.grant(binding.scopeGrantId).value.integrationScope;if(scope){const result:unknown=this.boundedGoals.claim(scope,value.intent.payload,now);if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}}}
      const existing=this.db.prepare("SELECT id,object_id,state,revision FROM personal_dispatches WHERE id=?").get(value.intent.id) as DispatchRow|undefined;
      if(existing){const intent=this.intent(existing).value,grant=this.grant(intent.input.grantId).value;const {id:grantId,revision:grantRevision,active,...scope}=grant;
        if(!active||dispatchEffectDigest(scope)!==dispatchEffectDigest(value.grant))return fail("原意图的资料授权范围已变化");
        this.validate(intent,now);
        return this.enqueueAt({...value.intent,grantId,grantRevision},undefined,now);
      }
      const grant=this.createGrantAt(value.grant,undefined,now),view=this.enqueueAt({...value.intent,grantId:grant.id,grantRevision:grant.revision},undefined,now);committed?.(view);
      if(binding?.operation==='task.create'&&this.boundedGoals){
        const scope=this.grant(binding.scopeGrantId).value.integrationScope;
        if(scope&&this.boundedGoals.reservationRequired(scope,value.intent.payload)){
          const row=this.row(view.id),item=this.intent(row);this.reserveBudget(item.value,grant,now);
          this.vault.writeServiceObject('dispatch',row.object_id,item.revision+1,item.value);
        }
      }
      return view;
  }
  createGrant(input: DispatchGrantInput): DispatchGrant {
    return this.vault.withObservedTime(() => this.createGrantAt(input), this.now);
  }
  private createGrantAt(input: DispatchGrantInput, expected?: PersonalWriteBoundary, now = this.time()): DispatchGrant {
    if (!input || !keysOnly(input,["integrationScope","integrationBinding","hostId","connectionId","sessionId","nativeRequestId","spaceId","purpose","recordIds","parameterDigest","expiresAt","maxCalls","maxCostMicros","costUnit","caseBinding","mandateBinding","humanBinding","dataBinding","connectionTrialBinding","deviceInputBinding","acpInvocationBinding","claudeInvocationBinding","opencodeInvocationBinding","openclawInvocationBinding"]) ||
      ![input.hostId,input.connectionId,input.sessionId,input.spaceId].every(identifier) ||
      (input.nativeRequestId !== null && !identifier(input.nativeRequestId)) ||
      typeof input.purpose !== "string" || !input.purpose || input.purpose.length > 100 ||
      !Array.isArray(input.recordIds) || input.recordIds.length > 100 || !input.recordIds.every(identifier) ||
      new Set(input.recordIds).size !== input.recordIds.length || !/^[a-f0-9]{64}$/.test(input.parameterDigest) ||
      !integer(input.expiresAt, now + 1) || !integer(input.maxCalls, 1) || !integer(input.maxCostMicros) || !identifier(input.costUnit)) {
      throw new ClientError("出站授权范围或额度无效");
    }
    return this.db.transaction(() => {
      if(expected!==undefined)this.vault.assertOwnerWriteBoundary(expected);
      this.authority();
      if(input.integrationScope){const scope=input.integrationScope;this.vault.assertOwnerWriteBoundary(scope.expected);this.assertBoundedOwnerTestScope(scope,input);
        const native=scope.namespaceTarget,targetAllowed=native?!scope.workspaces.length&&native.kind==='native_memory_namespace_set'&&identifier(native.targetId)&&keysOnly(native,['kind','targetId','namespaceSetDigest'])&&native.namespaceSetDigest===integrationNamespaceSetDigest(scope.namespaces.filter(n=>n.ownerSystem==='octodesk'))&&scope.operations.every(integrationAllowsNamespaceTarget):scope.workspaces.length>0;
        if(scope.format!=='anyvia.personal.integration-scope/1'||input.integrationBinding||input.parameterDigest!==dispatchEffectDigest(scope)||scope.hostId!==input.hostId||scope.connectionId!==input.connectionId||scope.personalSpaceId!==input.spaceId||scope.independentWorkExpiresAt!==input.expiresAt||!scope.operations.length||!targetAllowed||scope.activatedStrongAuthAt>now||!scope.boundedTestAuthorization&&scope.activatedStrongAuthAt+300000<=now||input.recordIds.length||input.dataBinding)throw new ClientError('原 Personal 集成授权描述无效',422);}
      this.integrationParent(input,now);
      this.validateData(input,now);
      this.validateDeviceInput(input,now);this.validateAcp(input,now);this.validateClaude(input,now);this.validateOpenCode(input,now);this.validateOpenClaw(input,now);this.validateConnectionTrial(input,now);
      if (input.caseBinding !== undefined) {
        const b = input.caseBinding;
        if (!b || typeof b !== "object" || !keysOnly(b, ["caseId", "spaceId", "controlGeneration", "hardConstraintsRevision"]) || !identifier(b.caseId) || b.spaceId !== input.spaceId || !integer(b.controlGeneration,1) || !integer(b.hardConstraintsRevision,1)) throw new ClientError("事项授权绑定无效");
        assertCaseBinding(this.db, this.vault, b, input.dataBinding&&this.dataAccess?.assertRequirementsTransfer?()=>this.dataAccess!.assertRequirementsTransfer!(input.dataBinding!.contextId,input,now):undefined);
      }
      if(input.mandateBinding!==undefined){const binding=input.mandateBinding;if(!binding||!keysOnly(binding,["mandateId","mandateRevision","actionId"])||!identifier(binding.mandateId)||!integer(binding.mandateRevision,1)||!identifier(binding.actionId))throw new ClientError("委托绑定无效");if(!this.mandates)throw new ClientError("有界代表未接通",422);this.mandates.validate(binding,input,now);}
      if(input.humanBinding!==undefined){const b=input.humanBinding;if(!b||!keysOnly(b,["requestId","challengeId"])||!identifier(b.requestId)||!identifier(b.challengeId))throw new ClientError("本人回应绑定无效");if(!this.human)throw new ClientError("本人回应授权服务未接通",422);this.human.validate(input,now);}
      const available = this.vault.recordsByIds(input.spaceId, input.recordIds);
      for (const id of input.recordIds) if (!available.some(r => r.id === id && r.state === "confirmed" && r.purposes.includes(input.purpose))) fail("授权资料未确认、过期或用途不匹配");
      const grant: DispatchGrant = { ...structuredClone(input), id: randomUUID(), revision: 1, active: true };
      this.vault.writeServiceObject("dispatch_grant", grant.id, 1, grant);
      this.vault.writeServiceObject("dispatch_budget", `budget:${grant.id}`, 1,
        { callsReserved: 0, callsSettled: 0, costReservedMicros: 0, costSettledMicros: 0 } satisfies DispatchBudget);
      if(grant.integrationScope?.boundedTestAuthorization){
        if(!this.boundedTestAuthority)throw new HostError('AUTH_REVOKED');const result:unknown=this.boundedTestAuthority.recordScopeGrant(grant);
        if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
      }
      if (grant.caseBinding) { const b = grant.caseBinding; this.db.prepare("INSERT INTO personal_case_grants VALUES(?,?,?,?,?)").run(grant.id,b.caseId,b.spaceId,b.controlGeneration,b.hardConstraintsRevision); }
      this.audit("dispatch.grant_created", grant.id, 1, now); return grant;
    }).immediate();
  }
  revokeGrant(id: string, expectedRevision: number): DispatchGrant {
    return this.vault.withObservedTime(() => this.revokeGrantAt(id, expectedRevision), this.now);
  }
  private revokeGrantAt(id: string, expectedRevision: number, expected?: PersonalWriteBoundary): DispatchGrant {
    const now = this.time(true);
    return this.db.transaction(() => {
      if(expected!==undefined)this.vault.assertOwnerWriteBoundary(expected);
      this.authority(); const item = this.grant(id);
      if (item.value.revision !== expectedRevision) return fail("授权版本已变化");
      const grant = { ...item.value, revision: item.value.revision + 1, active: false };
      this.vault.writeServiceObject("dispatch_grant", id, item.revision + 1, grant);
      const row = this.vault.status();
      const restriction = this.db.prepare("INSERT INTO personal_restrictions(kind,object_id,authority_epoch,created_at) VALUES('dispatch.grant_revoked',?,?,?)")
        .run(id, row.authorityEpoch + 1, now);
      this.db.prepare("UPDATE personal_vault SET authority_epoch=authority_epoch+1, restriction_sequence=?").run(Number(restriction.lastInsertRowid));
      // Pending intents have no reservation. Admitted/unknown work retains its reservation and needs reconciliation.
      this.db.prepare("UPDATE personal_dispatches SET state='cancelled',revision=revision+1,updated_at=? WHERE state='pending'").run(now);
      this.audit("dispatch.grant_revoked", id, grant.revision, now); return grant;
    }).immediate();
  }
  enqueue(input: DispatchInput): DispatchView {
    return this.vault.withObservedTime(() => this.enqueueAt(input), this.now);
  }
  private enqueueAt(input: DispatchInput, expected?: PersonalWriteBoundary, now = this.time()): DispatchView {
    if (!input || !keysOnly(input,["id","grantId","grantRevision","hostId","connectionId","sessionId","nativeRequestId","recordRevisions","expiresAt","maxCostMicros","payload"]) ||
      ![input.id,input.grantId,input.hostId,input.connectionId,input.sessionId].every(identifier) ||
      !integer(input.grantRevision,1) || !integer(input.expiresAt,1) || !integer(input.maxCostMicros) ||
      (input.nativeRequestId !== null && !identifier(input.nativeRequestId)) || !input.recordRevisions ||
      Object.getPrototypeOf(input.recordRevisions) !== Object.prototype || Object.keys(input.recordRevisions).length > 100 ||
      Object.entries(input.recordRevisions).some(([id,rev]) => !identifier(id) || !integer(rev,1))) throw new ClientError("出站意图绑定无效");
    const parameterDigest = dispatchEffectDigest(input.payload), fingerprint = digest(canonical(input));
    return this.db.transaction(() => {
      if(expected!==undefined)this.vault.assertOwnerWriteBoundary(expected);
      this.authority();
      const existing = this.db.prepare("SELECT id,object_id,state,revision FROM personal_dispatches WHERE id=?").get(input.id) as DispatchRow | undefined;
      if (existing) {
        if (this.intent(existing).value.fingerprint !== fingerprint) return fail("相同意图身份的内容不同");
        return { id: existing.id, state: existing.state, revision: existing.revision };
      }
      const status = this.vault.status();
      const binding: PersonalDispatchBinding = { hostId: input.hostId, connectionId: input.connectionId, sessionId: input.sessionId,
        nativeRequestId: input.nativeRequestId, parameterDigest, grantId: input.grantId, grantRevision: input.grantRevision,
        recordRevisions: structuredClone(input.recordRevisions), authorityEpoch: status.authorityEpoch, vaultGeneration: status.vaultGeneration,
        restrictionSequence: status.restrictionSequence, expiresAt: input.expiresAt };
      const intent: Intent = { input: structuredClone(input), fingerprint, binding, payloadErased: false, permit: null, reservation: null, receipt: null };
      this.validate(intent, now);
      const objectId = `dispatch:${input.id}`;
      this.vault.writeServiceObject("dispatch", objectId, 1, intent);
      this.db.prepare("INSERT INTO personal_dispatches(id,object_id,state,revision,admitted_at,updated_at) VALUES(?,?,'pending',1,NULL,?)").run(input.id,objectId,now);
      const grant = this.grant(input.grantId).value;
      if(grant.dataBinding){if(!this.dataAccess)throw new ClientError("资料授权服务未接通",422);this.dataAccess.commitEnqueue(grant.dataBinding.contextId,grant,input.id,now);}
      if(grant.connectionTrialBinding)this.connectionTrials!.commitEnqueue(grant,input.id,now);
      if(grant.humanBinding){if(!this.human)throw new ClientError("本人回应授权服务未接通",422);this.human.commitEnqueue(grant,input,now);}
      if(grant.acpInvocationBinding)this.acpInvocations!.commitEnqueue(grant,input,now);
      if(grant.claudeInvocationBinding)this.claudeInvocations!.commitEnqueue(grant,input,now);
      if(grant.opencodeInvocationBinding)this.opencodeInvocations!.commitEnqueue(grant,input,now);
      if(grant.openclawInvocationBinding)this.openclawInvocations!.commitEnqueue(grant,input,now);
      if(grant.deviceInputBinding)this.deviceInputs!.commitEnqueue(grant,input,now);
      if (grant.caseBinding) this.db.prepare("INSERT INTO personal_case_dispatches VALUES(?,?)").run(input.id,grant.caseBinding.caseId);
      this.audit("dispatch.pending", input.id, 1, now);
      return { id: input.id, state: "pending" as const, revision: 1 };
    }).immediate();
  }
  private validate(intent: Intent, now: number): DispatchGrant {
    const status = this.authority(), b = intent.binding, grant = this.grant(b.grantId).value;
    if(grant.integrationScope)throw new ClientError('集成范围授权只可经原 Personal 命令编译消费',422);
    this.integrationParent(grant,now,intent.input.payload);
    if (intent.payloadErased || b.authorityEpoch !== status.authorityEpoch || b.vaultGeneration !== status.vaultGeneration ||
      b.restrictionSequence !== status.restrictionSequence || b.expiresAt <= now || !grant.active || grant.expiresAt <= now ||
      grant.revision !== b.grantRevision || grant.hostId !== b.hostId || grant.connectionId !== b.connectionId ||
      grant.sessionId !== b.sessionId || grant.nativeRequestId !== b.nativeRequestId || grant.parameterDigest !== b.parameterDigest || dispatchEffectDigest(intent.input.payload) !== b.parameterDigest ||
      b.expiresAt > grant.expiresAt || intent.input.maxCostMicros > grant.maxCostMicros) return fail("出站授权、代次、效果或期限已失效");
    if (grant.caseBinding) {
      assertCaseBinding(this.db, this.vault, grant.caseBinding, grant.dataBinding&&this.dataAccess?.assertRequirementsTransfer?()=>this.dataAccess!.assertRequirementsTransfer!(grant.dataBinding!.contextId,grant,now):undefined);
      const link = this.db.prepare("SELECT * FROM personal_case_grants WHERE grant_id=?").get(grant.id) as {case_id:string;space_id:string;control_generation:number;hard_constraints_revision:number}|undefined;
      if (!link || link.case_id !== grant.caseBinding.caseId || link.space_id !== grant.spaceId || link.control_generation !== grant.caseBinding.controlGeneration || link.hard_constraints_revision !== grant.caseBinding.hardConstraintsRevision) return fail("事项授权关联缺失或变化");
    }
    this.validateDeviceInput(grant,now,intent.input.id);
    if(grant.mandateBinding){if(!this.mandates)throw new ClientError("有界代表未接通",422);this.mandates.validate(grant.mandateBinding,grant,now);}
    if(grant.humanBinding){if(!this.human)throw new ClientError("本人回应授权服务未接通",422);this.human.validate(grant,now,intent.input.id);}
    this.validateData(grant,now);
    this.validateAcp(grant,now,intent.input.id);this.validateClaude(grant,now,intent.input.id);this.validateOpenCode(grant,now,intent.input.id);this.validateOpenClaw(grant,now,intent.input.id);this.validateConnectionTrial(grant,now);
    const boundIds=Object.keys(b.recordRevisions);
    if(boundIds.length!==grant.recordIds.length || grant.recordIds.some(id=>!Object.hasOwn(b.recordRevisions,id))) {
      return fail("出站资料版本集合必须与授权资料范围完整一致");
    }
    const records = new Map(this.vault.recordsByIds(grant.spaceId, boundIds).map(record => [record.id, record]));
    for (const [id,revision] of Object.entries(b.recordRevisions)) {
      const record = records.get(id);
      if (!grant.recordIds.includes(id) || !record || record.revision !== revision || record.state !== "confirmed" ||
        (record.validUntil !== null && record.validUntil <= now) || !record.purposes.includes(grant.purpose)) return fail("出站资料版本或授权范围已失效");
    }
    return grant;
  }
  /** This transaction commit is the revocation/admission linearization point. Never return an old permit on a retry. */
  admit(id: string, host: DispatchHost): { view: DispatchView; permit: DispatchPermit | null } {
    return this.vault.withObservedTime(() => this.admitAt(id, host), this.now);
  }
  /** Successor staging reserves here in its outer Original transaction.
   * Admission reuses that reservation; stop/expiry never refunds it. */
  private reserveBudget(intent:Intent,grant:DispatchGrant,now:number):void {
    const reserve=intent.input.maxCostMicros,parent=this.integrationParent(grant,now,intent.input.payload),budget=this.budget(grant.id),value=budget.value;
    if(intent.reservation){
      if(!parent?.integrationScope||!this.boundedGoals?.reservationRequired(parent.integrationScope,intent.input.payload))fail('只有追加许可可在受理前持有预留');
      if(intent.reservation.calls!==1||intent.reservation.costMicros!==reserve||value.callsReserved<1||value.costReservedMicros<reserve)fail('出站预留不一致');
      if(parent){const b=this.budget(parent.id).value;if(b.callsReserved<1||b.costReservedMicros<reserve)fail('原 Personal 集成预留不一致');}return;
    }
    if(parent){const b=this.budget(parent.id),v=b.value;if(v.callsReserved+v.callsSettled>=parent.maxCalls||v.costReservedMicros+v.costSettledMicros>parent.maxCostMicros-reserve)fail('原 Personal 集成共享额度不足');v.callsReserved++;v.costReservedMicros+=reserve;this.vault.writeServiceObject('dispatch_budget',`budget:${parent.id}`,b.revision+1,v);}
    if(value.callsReserved+value.callsSettled>=grant.maxCalls||value.costReservedMicros+value.costSettledMicros>grant.maxCostMicros-reserve)fail('出站额度不足');
    if(grant.mandateBinding){if(!this.mandates)throw new ClientError('有界代表未接通',422);this.mandates.reserve(grant.mandateBinding,grant,intent.input.id,reserve,now);}
    if(grant.dataBinding)this.dataAccess!.reserve(grant.dataBinding.contextId,grant,intent.input.id,now);
    value.callsReserved++;value.costReservedMicros+=reserve;this.vault.writeServiceObject('dispatch_budget',`budget:${grant.id}`,budget.revision+1,value);
    intent.reservation={calls:1,costMicros:reserve};
  }
  private admitAt(id: string, host: DispatchHost, observedTime?: number): { view: DispatchView; permit: DispatchPermit | null } {
    const now = observedTime ?? this.time();
    return this.db.transaction(() => {
      this.authority(); const row = this.row(id), item = this.intent(row); this.host(item.value,host);
      if (row.state !== "pending") return { view: { id, state: row.state, revision: row.revision }, permit: null };
      if (item.value.binding.expiresAt <= now) return {view:this.transition(row,"cancelled",now),permit:null};
      const grant = this.validate(item.value,now);this.reserveBudget(item.value,grant,now);
      const token = randomBytes(32).toString("base64url"), expiresAt = Math.min(now + 30_000, item.value.binding.expiresAt, grant.expiresAt);
      item.value.permit = { digest: digest(token), expiresAt, consumed: false };
      this.vault.writeServiceObject("dispatch", row.object_id, item.revision + 1, item.value);
      const view = this.transition(row,"admitted",now);
      return { view, permit: { dispatchId: id, token, expiresAt, binding: structuredClone(item.value.binding) } };
    }).immediate();
  }
  /** Only the admitted host receives the payload once. The host must send immediately, outside this transaction. */
  consumePermit(id: string, host: DispatchHost, token: string): { payload: unknown; binding: PersonalDispatchBinding } {
    return this.vault.withObservedTime(() => this.consumePermitAt(id, host, token), this.now);
  }
  private consumePermitAt(id: string, host: DispatchHost, token: string, observedTime?: number): { payload: unknown; binding: PersonalDispatchBinding } {
    const now = observedTime ?? this.time();
    const result = this.db.transaction(() => {
      this.authority(); const row = this.row(id), item = this.intent(row); this.host(item.value,host);
      const permit = item.value.permit;
      if (typeof token !== "string" || token.length > 100 || !permit || row.state !== "admitted" || permit.consumed ||
        !timingSafeEqual(Buffer.from(digest(token),"hex"),Buffer.from(permit.digest,"hex"))) return fail("发送许可无效或已消费");
      // Lock/delete/revoke after admission cannot promise recall; before payload release we can still stop this host.
      try { const grant=this.validate(item.value,now);if(grant.mandateBinding){if(!this.mandates)throw new ClientError("有界代表未接通",422);this.mandates.assertReservation(grant.mandateBinding,grant,id);} } catch {
        this.transition(row,"unknown",now); return null;
      }
      if (permit.expiresAt <= now) { this.transition(row,"unknown",now); return null; }
      permit.consumed = true;
      this.vault.writeServiceObject("dispatch",row.object_id,item.revision+1,item.value);
      this.audit("dispatch.permit_consumed",id,row.revision,now);
      const dataGrant=this.grant(item.value.binding.grantId).value;
      if(dataGrant.dataBinding)this.dataAccess!.consume(dataGrant.dataBinding.contextId,dataGrant,id,now);
      return { payload: structuredClone(item.value.input.payload), binding: structuredClone(item.value.binding) };
    }).immediate();
    if (!result) return fail("许可已失效；保留未知结果与预算，等待源端核对");
    return result;
  }
  /** Synchronous final adapter handoff under the authoritative short transaction. No second consume/reservation. */
  withConsumedDelivery(id:string,host:DispatchHost,binding:PersonalDispatchBinding,write:()=>void):void {
    if(typeof write!=="function"||write.constructor.name==="AsyncFunction")throw new ClientError("Final delivery writer must be synchronous",422);
    this.vault.withObservedTime(()=>{const now=this.time();this.db.transaction(()=>{
      const row=this.row(id),item=this.intent(row);this.host(item.value,host);
      if(!["admitted","unknown"].includes(row.state)||!item.value.permit?.consumed||item.value.permit.expiresAt<=now||dispatchEffectDigest(binding)!==dispatchEffectDigest(item.value.binding))return fail("Final adapter delivery binding expired or changed");
      const grant=this.validate(item.value,now);if(grant.mandateBinding)this.mandates!.assertReservation(grant.mandateBinding,grant,id);
      const result:unknown=write();if(result&&typeof (result as {then?:unknown}).then==="function")throw new ClientError("Final delivery writer must be synchronous",422);
    }).immediate();},this.now);
  }
  /** 同一实际writer同时受若干既有许可约束；没有新的admission、permit或自动重试。 */
  withConsumedDeliveries(deliveries:ReadonlyArray<{id:string;host:DispatchHost;binding:PersonalDispatchBinding}>,write:()=>void):void {
    if(typeof write!=="function"||write.constructor.name==="AsyncFunction")throw new ClientError("Combined delivery writer must be synchronous",422);
    if(!Array.isArray(deliveries)||deliveries.length<1||deliveries.length>4||new Set(deliveries.map(d=>d.id)).size!==deliveries.length)throw new ClientError("Combined delivery requires one to four distinct original dispatches",422);
    this.vault.withObservedTime(()=>{const now=this.time();this.db.transaction(()=>{
      let scope:string|undefined;
      for(const delivery of deliveries){
        const row=this.row(delivery.id),item=this.intent(row);this.host(item.value,delivery.host);
        if(!["admitted","unknown"].includes(row.state)||!item.value.permit?.consumed||item.value.permit.expiresAt<=now||dispatchEffectDigest(delivery.binding)!==dispatchEffectDigest(item.value.binding))return fail("Combined delivery original permit expired or changed");
        const grant=this.validate(item.value,now),binding=item.value.binding,identity=JSON.stringify([binding.authorityEpoch,binding.vaultGeneration,binding.restrictionSequence,grant.spaceId]);
        if(scope!==undefined&&scope!==identity)return fail("Combined delivery cannot cross an authority boundary or space");scope=identity;
        if(grant.mandateBinding)this.mandates!.assertReservation(grant.mandateBinding,grant,delivery.id);
      }
      const result:unknown=write();if(result&&typeof (result as {then?:unknown}).then==="function")throw new ClientError("Combined delivery writer must be synchronous",422);
    }).immediate();},this.now);
  }
  markUnknown(id: string, host: DispatchHost): DispatchView {
    return this.vault.withObservedTime(() => this.markUnknownAt(id, host), this.now);
  }
  private markUnknownAt(id: string, host: DispatchHost, observedTime?: number): DispatchView {
    const now = observedTime ?? this.time();
    return this.db.transaction(() => {
      const row = this.row(id); this.host(this.intent(row).value,host);
      if (row.state !== "admitted") return {id,state:row.state,revision:row.revision};
      return this.transition(row,"unknown",now);
    }).immediate();
  }
  /** Only authoritative native receipts may settle reservations; expiry/disconnect is never not_executed evidence. */
  consumeQueuedAtomic(resolve: () => {dispatchId: string; host: DispatchHost}): {payload: unknown; binding: PersonalDispatchBinding} {
    return this.vault.withObservedTime(() => {
      // Preserve the ordinary entry's outer-transaction prohibition and independently durable clock floor.
      const now = this.time();
      if (resolve.constructor.name === "AsyncFunction") throw new ClientError("资料接收身份必须同步解析", 422);
      const result = this.db.transaction(() => {
        const target = resolve();
        if (!target || typeof (target as {then?: unknown}).then === "function") throw new ClientError("资料接收身份必须同步解析", 422);
        const admitted = this.admitAt(target.dispatchId, target.host, now);
        if (!admitted.permit) return null;
        const consumed = this.consumePermitAt(target.dispatchId, target.host, admitted.permit.token, now);
        this.markUnknownAt(target.dispatchId, target.host, now);
        return consumed;
      }).immediate();
      if (!result) throw new ClientError("此资料包已尝试披露或不再可用，不能自动重复发送", 409);
      return result;
    }, this.now);
  }
  reconcile(id: string, host: DispatchHost, receipt: DispatchReceipt, expected?: PersonalWriteBoundary, verifyEvidence?: () => void): DispatchView {
    return this.vault.withObservedTime(() => this.reconcileAt(id, host, receipt, expected, verifyEvidence), this.now);
  }
  private reconcileAt(id: string, host: DispatchHost, receipt: DispatchReceipt, expected?: PersonalWriteBoundary, verifyEvidence?: () => void): DispatchView {
    const now = this.time();
    if (!receipt || !keysOnly(receipt,["reference","outcome","actualCostMicros"]) || !identifier(receipt.reference) || !["completed","failed","not_executed"].includes(receipt.outcome) ||
      !integer(receipt.actualCostMicros) || (receipt.outcome === "not_executed" && receipt.actualCostMicros !== 0)) throw new ClientError("原生核对证据无效");
    return this.db.transaction(() => {
      if(expected!==undefined)this.vault.assertOwnerWriteBoundary(expected);
      verifyEvidence?.();
      const row = this.row(id), item = this.intent(row); this.host(item.value,host);
      if (item.value.receipt) {
        if (canonical(item.value.receipt) !== canonical(receipt)) return fail("终局回执冲突，须人工核对");
        return {id,state:row.state,revision:row.revision};
      }
      if (!["admitted","unknown"].includes(row.state) || !item.value.reservation) return fail("当前意图没有可核对的受理记录");
      const budget = this.budget(item.value.binding.grantId), value = budget.value, reservation = item.value.reservation;
      const settledGrant=this.historicalGrant(item.value.binding.grantId).value;if(settledGrant.mandateBinding){if(!this.mandates)throw new ClientError("委托共享对账服务未接通",422);this.mandates.settle(settledGrant.mandateBinding,settledGrant,id,receipt,now);}
      if(settledGrant.integrationBinding){const budget=this.budget(settledGrant.integrationBinding.scopeGrantId),b=budget.value;b.callsReserved-=reservation.calls;b.costReservedMicros-=reservation.costMicros;if(receipt.outcome!=='not_executed'){b.callsSettled++;b.costSettledMicros+=receipt.actualCostMicros;}if(Object.values(b).some(n=>!integer(n)))fail('原 Personal 集成共享额度账本不一致');this.vault.writeServiceObject('dispatch_budget',`budget:${settledGrant.integrationBinding.scopeGrantId}`,budget.revision+1,b);}
      value.callsReserved -= reservation.calls; value.costReservedMicros -= reservation.costMicros;
      if (receipt.outcome !== "not_executed") { value.callsSettled++; value.costSettledMicros += receipt.actualCostMicros; }
      if (Object.values(value).some(n => !integer(n))) return fail("额度账本不一致");
      this.vault.writeServiceObject("dispatch_budget",`budget:${item.value.binding.grantId}`,budget.revision+1,value);
      item.value.receipt = structuredClone(receipt);
      this.vault.writeServiceObject("dispatch",row.object_id,item.revision+1,item.value);
      return this.transition(row,receipt.outcome === "completed" ? "acknowledged" : "failed",now);
    }).immediate();
  }
  inspect(id: string): DispatchView {
    const row = this.row(id); this.intent(row);
    return {id,state:row.state,revision:row.revision};
  }
  inspectBudget(grantId: string): DispatchBudget { return structuredClone(this.budget(grantId).value); }
  pending(limit = 20): DispatchView[] {
    this.authority();
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new ClientError("出站批量范围无效");
    return this.db.prepare("SELECT id,state,revision FROM personal_dispatches WHERE state='pending' ORDER BY updated_at,id LIMIT ?").all(limit) as DispatchView[];
  }
  /** A local cancellation is not evidence that an admitted native action stopped. */
  cancel(id: string, expectedRevision: number): DispatchView {
    return this.vault.withObservedTime(() => this.cancelAt(id, expectedRevision), this.now);
  }
  private cancelAt(id: string, expectedRevision: number, expected?: PersonalWriteBoundary): DispatchView {
    const now = this.time(true);
    return this.db.transaction(() => {
      if(expected!==undefined)this.vault.assertOwnerWriteBoundary(expected);
      const row = this.row(id);this.intent(row);
      if (row.revision !== expectedRevision) return fail("意图版本已变化，请重新读取");
      if (row.state === "pending") return this.transition(row,"cancelled",now);
      if (row.state === "admitted") return this.transition(row,"unknown",now);
      return {id,state:row.state,revision:row.revision};
    }).immediate();
  }
}

function assertCaseBinding(db: Database.Database, vault: PersonalDispatchVault, binding: CaseGrantBinding, assertRequirementsTransfer?:()=>void): void {
  const row = db.prepare("SELECT revision,space_id,state,control_generation,hard_constraints_revision,hard_constraints_count FROM personal_cases WHERE id=?").get(binding.caseId) as {revision:number;space_id:string;state:string;control_generation:number;hard_constraints_revision:number;hard_constraints_count:number}|undefined;
  if (!row || row.space_id !== binding.spaceId || !["open","active","waiting"].includes(row.state) || row.control_generation !== binding.controlGeneration || row.hard_constraints_revision !== binding.hardConstraintsRevision) return fail("事项已暂停、接管或限制已变化");
  const authenticated=vault.caseDispatchState(binding.spaceId,binding.caseId);
  if (!authenticated || authenticated.revision!==row.revision || authenticated.state!==row.state ||
    authenticated.controlGeneration!==row.control_generation || authenticated.hardConstraintsRevision!==row.hard_constraints_revision ||
    authenticated.hardConstraintsCount!==row.hard_constraints_count) throw new ClientError("事项授权投影与加密正文不一致",422);
  if (!Number.isSafeInteger(row.hard_constraints_count)||row.hard_constraints_count<0)throw new ClientError("事项硬约束计数损坏",422);
  if(row.hard_constraints_count!==0){if(!assertRequirementsTransfer)throw new ClientError("事项包含尚未编译的硬约束，当前不能创建或执行该事项授权",422);assertRequirementsTransfer();}
}
/** Internal restriction-only SQL boundary. Caller owns the same vault transaction/clock; never a public transaction bypass. */
export function tightenCaseDispatches(db: Database.Database, vault: PersonalDispatchVault & { usesDatabase(db: Database.Database): boolean }, caseId: string, now: number): void {
  if (!vault.usesDatabase(db) || !db.inTransaction || !identifier(caseId) || !integer(now)) throw new ClientError("事项收紧需要已有事务",409);
  const links = db.prepare("SELECT grant_id FROM personal_case_grants WHERE case_id=?").all(caseId) as Array<{grant_id:string}>;
  for (const link of links) {
    const item = vault.readServiceObject<DispatchGrant>("dispatch_grant",link.grant_id);
    if (!item || item.value.caseBinding?.caseId !== caseId) return fail("事项授权关联损坏");
    if (!item.value.active) continue;
    item.value.active=false; item.value.revision++;
    vault.writeServiceObject("dispatch_grant",link.grant_id,item.revision+1,item.value);
    db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('dispatch.case_revoked',?,?,?)").run(link.grant_id,item.value.revision,now);
  }
  const rows = db.prepare("SELECT d.id,d.state,d.revision FROM personal_dispatches d JOIN personal_case_dispatches c ON c.dispatch_id=d.id WHERE c.case_id=? AND d.state IN ('pending','admitted')").all(caseId) as DispatchRow[];
  for (const row of rows) {
    const state = row.state === "pending" ? "cancelled" : "unknown";
    db.prepare("UPDATE personal_dispatches SET state=?,revision=revision+1,updated_at=? WHERE id=?").run(state,now,row.id);
    db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES(?,?,?,?)").run(`dispatch.case_${state}`,row.id,row.revision+1,now);
  }
  // No reservation is released; only existing native reconciliation may settle an admitted/unknown attempt.
}

/** Same deletion transaction as Case tombstone/history wipe; keep bindings/reservations/receipts for reconciliation. */
export function redactCaseDispatchPayloads(db: Database.Database, vault: PersonalDispatchVault & {usesDatabase(db:Database.Database):boolean}, caseId:string, now:number):void {
  if(!vault.usesDatabase(db)||!db.inTransaction||!identifier(caseId)||!integer(now))throw new ClientError("事项删除需已有事务",409);
  const rows=db.prepare("SELECT d.id,d.object_id,d.state,d.revision FROM personal_dispatches d JOIN personal_case_dispatches c ON c.dispatch_id=d.id WHERE c.case_id=?").all(caseId) as DispatchRow[];
  for(const row of rows){
    const item=vault.readServiceObject<Intent>("dispatch",row.object_id);if(!item) return fail("事项派发对象缺失，不能漏清正文");
    if(item.value.payloadErased)continue;
    item.value.input.payload=null;item.value.payloadErased=true;if(item.value.permit)item.value.permit.consumed=true;
    vault.writeServiceObject("dispatch",row.object_id,item.revision+1,item.value);
    const state=row.state==="pending"?"cancelled":row.state==="admitted"?"unknown":row.state;
    db.prepare("UPDATE personal_dispatches SET state=?,revision=revision+1,updated_at=? WHERE id=?").run(state,now,row.id);
    db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('dispatch.case_payload_erased',?,?,?)").run(row.id,row.revision+1,now);
  }
}

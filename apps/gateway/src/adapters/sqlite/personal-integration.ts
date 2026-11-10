import type Database from 'better-sqlite3';
import { HostError } from '@anyvia/contracts/host';
import type { PersonalDispatchBinding } from '@anyvia/contracts/types';
import { decodeIntegrationCommand, INTEGRATION_CONTRACT_VERSION, type IntegrationCommand, type IntegrationPairingInvite } from '@anyvia/contracts/integration';
import {decodeIntegrationHistoryCommand,decodeIntegrationHistoryReceipt as decodeIntegrationReceipt,integrationHistoryReceiptDigest as integrationReceiptDigest,type IntegrationHistoryReceipt as IntegrationReceipt} from '@anyvia/contracts/integration-history';
import { integrationDigest, integrationPayloadDigest, assertMemoryPacket } from '@anyvia/contracts/integration-digest';
import type { IntegrationActor, IntegrationDraft, IntegrationConnectionReference, IntegrationIntentRecord, OriginalIntegrationIntents } from '../../modules/personal/ports/integration.js';
import type { IntegrationOffer } from '../../modules/execution/application/integration-transactions.js';
import { type PersonalDispatch, dispatchEffectDigest, type DispatchGrantInput } from './personal-dispatch.js';
import type { PersonalVault } from './personal-vault.js';
import { integrationBudgetRequirements } from '../../modules/shared/integration-budget.js';
import {integrationSettlement} from '../../modules/shared/integration-settlement.js';
import {migratePersonalIntegrationIndex} from './personal-integration-schema.js';
import type {IntegrationExecutionRefs,IntegrationPersonalReference} from '../../modules/execution/ports/integration.js';
import {ClientError} from '../../modules/shared/client-error.js';
import {integrationNeedsStrongAuthentication} from '../../modules/personal/ports/integration-strong-auth.js';
import {OriginalBoundedOwnerGoals,readBoundedOwnerGoal} from './personal-bounded-owner-goal.js';
import type {BoundedOwnerTestReference} from '../../modules/shared/bounded-owner-test.js';
import {assertBoundedOwnerSuccessorCurrent,readBoundedOwnerSuccessor} from './personal-bounded-owner-successor.js';
export interface IntegrationOriginalPermission {
  claimBoundedTestTask?(actor:IntegrationActor,draft:IntegrationDraft):void;
  assertPairing(actor:IntegrationActor,connection:IntegrationConnectionReference,invite:IntegrationPairingInvite):void;
  assert(actor: IntegrationActor, connection: IntegrationConnectionReference, draft: IntegrationDraft): void;
  /** Compiles Memory disclosure via the original data-access authority, never caller flags. */
  dataGrant(actor: IntegrationActor, connection:IntegrationConnectionReference,draft: IntegrationDraft): Pick<DispatchGrantInput, 'recordIds' | 'purpose' | 'dataBinding'|'integrationBinding'|'caseBinding'>;
  consumeAuthentication?(actor:IntegrationActor,connection:IntegrationConnectionReference,draft:IntegrationDraft,dispatchId:string):void;
}
class ExistingIntegrationIntent extends Error{constructor(readonly record:IntegrationIntentRecord){super('existing integration intent');}}
/** Only metadata indexes live here. Bodies and saga mappings use the original encrypted Personal vault. */
export class PersonalIntegrationIntents implements OriginalIntegrationIntents {
  constructor(private readonly db: Database.Database, private readonly vault: PersonalVault, private readonly dispatch: PersonalDispatch, private readonly permission: IntegrationOriginalPermission, private readonly now: () => number = Date.now) {
    if (!vault.usesDatabase(db) || !dispatch.usesDatabase(db)) throw new Error('Original Personal authority database mismatch');
    dispatch.installBoundedOwnerGoalFence(new OriginalBoundedOwnerGoals(db,vault));
    migratePersonalIntegrationIndex(db);
  }
  private key(tenant: string, actor: string, connection: string, operation: string) { return 'integration:' + integrationDigest([tenant, actor, connection, operation]).slice(7); }
  private object(key: string) { return 'integration-intent:' + key.slice('integration:'.length); }
  private connection(id: string): IntegrationConnectionReference {
    const item = this.vault.readServiceObject<IntegrationConnectionReference>('integration', 'integration-connection:' + integrationDigest(id).slice(7));
    if (!item) throw new HostError('AUTH_REVOKED');
    this.vault.assertIntegrationMemoryMetadata('integration-connection:'+integrationDigest(id).slice(7),item.revision,item.value);
    if(item.value.connectionId!==id)throw new HostError('RESTORE_QUARANTINED');
    return item.value;
  }
  /** Internal immutable metadata lookup for the original Memory compiler.
   * This grants nothing; callers must check the original actor/scope/data
   * authority before exposing a directory result or preparing a disclosure. */
  connectionMetadata(id:string):IntegrationConnectionReference {
    return this.vault.withObservedTime(()=>this.db.transaction(()=>structuredClone(this.connection(id))).immediate());
  }
  /** Original transaction gate for a same-connection new authorization. An
   * absent remote row or an accounting-only projection never clears unknown. */
  assertRenewalClosed(connectionId:string,source?:BoundedOwnerTestReference):void{
    if(source&&readBoundedOwnerSuccessor(this.db,this.vault,connectionId)){
      const successor=assertBoundedOwnerSuccessorCurrent(this.db,this.vault,connectionId,source,this.now()),goal=readBoundedOwnerGoal(this.db,this.vault,connectionId);
      if(!goal||goal.operationId!==successor.intent.permit.original.operationId)throw new HostError('TARGET_CHANGED');
      this.assertHistoryClosed(connectionId,goal);return;
    }
    this.assertHistoryClosed(connectionId);
  }
  /** Once D is registered, only its SAME Original permanent goal may be in
   * flight. Older/other/unknown work remains a renewal blocker. */
  assertBoundedContinuationHistoryClosed(connectionId:string,source:BoundedOwnerTestReference):void{
    const goal=readBoundedOwnerGoal(this.db,this.vault,connectionId);if(goal&&integrationDigest(goal.reference)!==integrationDigest(source))throw new HostError('DELIVERY_UNKNOWN');
    this.assertHistoryClosed(connectionId,goal??undefined);
  }
  private assertHistoryClosed(connectionId:string,allowed?:{operationId:string;inputDigest:string}):void{
    if(!this.db.inTransaction)throw new HostError('AUTH_REVOKED');
    const rows=this.db.prepare('SELECT id FROM personal_integration_operations WHERE connection_id=?').all(connectionId)as Array<{id:string}>;
    for(const row of rows){const r=this.workerRecord(row.id),c=r.command;
      if(allowed&&c.operationId===allowed.operationId){const draft:IntegrationDraft={operationId:c.operationId,connectionId:c.connectionId,workspaceId:c.workspaceId,operation:c.operation,objectId:c.objectId,expectedRevision:c.expectedRevision,payload:c.payload,deadline:c.deadline};if(c.connectionId!==connectionId||c.operation!=='task.create'||integrationDigest(draft)!==allowed.inputDigest)throw new HostError('TARGET_CHANGED');continue;}
      if(c.connectionId!==connectionId||r.state!=='settled'||!r.effectId||!r.receipt||r.receipt.deliveryState==='unknown'||r.receipt.accounting!=='settled'||!['acknowledged','failed'].includes(this.dispatch.inspect(r.key).state))throw new HostError('DELIVERY_UNKNOWN');}
    // Check orphan ciphertexts too; a missing technical index cannot prove
    // there is no earlier operation after a partial restore.
    for(const row of this.db.prepare("SELECT id FROM personal_objects WHERE id GLOB 'integration-intent:*'").all()as Array<{id:string}>){
      const r=this.vault.readServiceObject<IntegrationIntentRecord>('integration',row.id)?.value;if(!r)throw new HostError('RESTORE_QUARANTINED');
      if(r.command.connectionId===connectionId&&!rows.some(x=>x.id===r.key))throw new HostError('RESTORE_QUARANTINED');
    }
  }
  /** Same epoch renewal is a separately confirmed replacement of the live
   * reference, while the immutable parent setup keeps the prior approval. */
  renew(actor:IntegrationActor,connection:IntegrationConnectionReference,invite:IntegrationPairingInvite,parent:IntegrationConnectionReference):void{
    if(!this.db.inTransaction)throw new HostError('AUTH_REVOKED');
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);this.permission.assertPairing(actor,connection,invite);
    const current=this.connection(connection.connectionId);
    if(integrationDigest(current)===integrationDigest(connection))return;
    if(integrationDigest(current)!==integrationDigest(parent)||parent.state!=='active'||connection.state!=='active'||connection.originalScopeRef===parent.originalScopeRef)throw new HostError('FENCE_STALE');
    for(const k of ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','instanceId','authorityEpoch','personalSpaceId','execution']as const)if(integrationDigest(parent[k])!==integrationDigest(connection[k]))throw new HostError('TARGET_CHANGED');
    for(const k of ['operations','workspaces','namespaces','receivers','purposes']as const)if(integrationDigest(parent.approval[k])!==integrationDigest(connection.approval[k]))throw new HostError('AUTH_REVOKED');
    this.assertRenewalClosed(connection.connectionId,actor.boundedTestAuthorization);
    const id='integration-connection:'+integrationDigest(connection.connectionId).slice(7),old=this.vault.readServiceObject<IntegrationConnectionReference>('integration',id)!;
    this.vault.writeServiceObject('integration',id,old.revision+1,connection);this.vault.recordIntegrationMemoryMetadata(id,actor.ownerBoundary);
  }
  /** Internal startup discovery only. An encrypted connection is a fact, not
   * authority: workers still obtain the current Original delegated actor and
   * revalidate its scope/Native approval before each command boundary. */
  workerConnections():Array<{connectionId:string;scopeGrantId:string}>{
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const rows=this.db.prepare("SELECT id,revision FROM personal_objects WHERE id GLOB 'integration-connection:*' ORDER BY id LIMIT 257").all()as Array<{id:string;revision:number}>;
      if(rows.length>256)throw new HostError('CAPACITY_EXHAUSTED');
      return rows.map(row=>{
        const stored=this.vault.readServiceObject<IntegrationConnectionReference>('integration',row.id),value=stored?.value;
        if(!stored||!value||stored.revision!==row.revision||row.id!=='integration-connection:'+integrationDigest(value.connectionId).slice(7))throw new HostError('RESTORE_QUARANTINED');
        this.vault.assertIntegrationMemoryMetadata(row.id,row.revision,value);
        return{connectionId:value.connectionId,scopeGrantId:value.originalScopeRef};
      });
    }).immediate());
  }
  /** A receipt-outbox dispatch key selects an EXISTING Original body. No
   * caller scope filter, missing row or external signature can mint one. */
  workerRecord(key:string):IntegrationIntentRecord{
    if(!/^integration:[a-f0-9]{64}$/.test(key))throw new HostError('INVALID_REQUEST');
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const row=this.db.prepare('SELECT * FROM personal_integration_operations WHERE id=?').get(key)as {id:string;object_id:string;tenant_id:string;actor_id:string;connection_id:string;operation_id:string;state:string;contract_version:string|null;schema_digest:string|null}|undefined;
      const stored=this.vault.readServiceObject<IntegrationIntentRecord>('integration',this.object(key));
      if(!row||!stored)throw new HostError('RESTORE_QUARANTINED');
      const record=stored.value,command=decodeIntegrationHistoryCommand(record.command),state=row.state==='execution_attempted'&&record.state==='staged'?'execution_attempted':record.state;
      if(record.key!==key||row.object_id!==this.object(key)||key!==this.key(command.tenantId,command.actorId,command.connectionId,command.operationId)||record.refs.personalDispatchId!==key||row.tenant_id!==command.tenantId||row.actor_id!==command.actorId||row.connection_id!==command.connectionId||row.operation_id!==command.operationId||row.state!==state||(row.contract_version===null)!==(row.schema_digest===null)||row.contract_version!==null&&(row.contract_version!==command.contractVersion||row.schema_digest!==command.schemaDigest))throw new HostError('RESTORE_QUARANTINED');
      return structuredClone({...record,state});
    }).immediate());
  }
  workerHistory(actor:IntegrationActor,connectionId:string,after:string|null,limit=32):{records:IntegrationIntentRecord[];next:string|null}{
    actor=structuredClone(actor);
    if(!actor.originalScopeGrantId||actor.scope.service||actor.scope.session||!actor.scope.device||!Number.isSafeInteger(limit)||limit<1||limit>64||after!==null&&!/^integration:[a-f0-9]{64}$/.test(after))throw new HostError('AUTH_REVOKED');
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const connection=this.connection(connectionId);
      if(connection.tenantId!==actor.scope.tenant||connection.actorId!==actor.scope.actor||connection.deviceId!==actor.scope.device||connection.originalScopeRef!==actor.originalScopeGrantId)throw new HostError('TENANT_MISMATCH');
      // Page the UNION of ciphertexts and technical references, WITHOUT an
      // unauthenticated tenant/connection SQL filter. Either kind of orphan
      // is an error. Authenticate every page entry before applying scope;
      // a page never decrypts the entire growing operation ledger again.
      const boundary=after===null?'':this.object(after);
      const rows=this.db.prepare("SELECT id object_id FROM personal_objects WHERE id GLOB 'integration-intent:*' AND id>? UNION SELECT object_id FROM personal_integration_operations WHERE object_id>? ORDER BY object_id LIMIT ?").all(boundary,boundary,limit+1)as Array<{object_id:string}>;
      const page=rows.slice(0,limit).map(row=>{
        const references=this.db.prepare('SELECT id FROM personal_integration_operations WHERE object_id=?').all(row.object_id)as Array<{id:string}>;
        if(references.length!==1)throw new HostError('RESTORE_QUARANTINED');
        const record=this.workerRecord(references[0]!.id);if(this.object(record.key)!==row.object_id)throw new HostError('RESTORE_QUARANTINED');return record;
      });
      const records=page.filter(record=>record.command.tenantId===actor.scope.tenant&&record.command.actorId===actor.scope.actor&&record.command.connectionId===connectionId);
      if(records.some(record=>record.command.deviceId!==actor.scope.device))throw new HostError('RESTORE_QUARANTINED');
      return{records,next:rows.length>limit?page.at(-1)!.key:null};
    }).immediate());
  }
  /** Same Original transaction as an explicit UV renewal. Absence of an
   * external attempt is a durable saga fact, never inferred from an empty
   * remote response or a missing Execution effect. */
  assertAuthenticationUnattempted(actor:IntegrationActor,key:string,commandInputDigest:string,allowUnstaged:boolean):boolean {
    if(!this.db.inTransaction)throw new HostError('AUTH_REVOKED');this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
    const row=this.db.prepare('SELECT * FROM personal_integration_operations WHERE id=?').get(key)as {tenant_id:string;actor_id:string;state:string;object_id:string}|undefined;
    const stored=this.vault.readServiceObject<IntegrationIntentRecord>('integration',this.object(key));
    if(!row&&!stored){if(allowUnstaged)return false;throw new HostError('RESTORE_QUARANTINED');}
    if(!row||!stored||row.object_id!==this.object(key)||stored.value.key!==key||row.tenant_id!==actor.scope.tenant||row.actor_id!==actor.scope.actor)throw new HostError('RESTORE_QUARANTINED');
    const record=stored.value,command=decodeIntegrationCommand(record.command);
    if(command.tenantId!==actor.scope.tenant||command.actorId!==actor.scope.actor||command.deviceId!==actor.scope.device||this.key(command.tenantId,command.actorId,command.connectionId,command.operationId)!==key||record.refs.personalDispatchId!==key)throw new HostError('AUTH_REVOKED');
    if(row.state!=='staged'||record.state!=='staged'||record.effectId!==null||record.binding!==null)throw new HostError('DELIVERY_UNKNOWN');
    const draft:IntegrationDraft={operationId:command.operationId,connectionId:command.connectionId,workspaceId:command.workspaceId,operation:command.operation,objectId:command.objectId,expectedRevision:command.expectedRevision,payload:command.payload,deadline:command.deadline};
    if(integrationDigest(draft)!==commandInputDigest)throw new HostError('IDEMPOTENCY_CONFLICT');return true;
  }
  /** Evidence of an original accepted intent, not a replicated permission.
   * The final Dispatch admit/consume/write boundary still runs separately. */
  executionReference(command:IntegrationCommand,refs:IntegrationExecutionRefs):IntegrationPersonalReference {
    command=structuredClone(command);refs=structuredClone(refs);decodeIntegrationCommand(command);
    const key=this.key(command.tenantId,command.actorId,command.connectionId,command.operationId),template={...command,grantRef:'pending-original-personal-grant',payloadDigest:integrationDigest(null)};
    try{
      const reference=this.dispatch.integrationReference(key,{hostId:command.hostId,connectionId:command.connectionId},command.grantRef,dispatchEffectDigest(template),()=>{
      const c=this.connection(command.connectionId);
      const record=this.vault.readServiceObject<IntegrationIntentRecord>('integration',this.object(key))?.value;
      if(!record||record.key!==key||record.state!=='execution_attempted'||record.effectId!==null||integrationDigest(record.command)!==integrationDigest(command)||integrationDigest(record.refs)!==integrationDigest(refs)||integrationDigest(refs)!==integrationDigest({...c.execution,personalDispatchId:key}))throw new HostError('AUTH_REVOKED');
      const scope=this.dispatch.inspectGrant(c.originalScopeRef).integrationScope;
      if(!scope)throw new HostError('AUTH_REVOKED');
      const actor:IntegrationActor={scope:{tenant:c.tenantId,actor:c.actorId,device:c.deviceId,service:false,requestId:command.traceId,observedAt:this.now()},strongAuthAt:scope.activatedStrongAuthAt,ownerBoundary:structuredClone(scope.expected),originalScopeGrantId:c.originalScopeRef,...(scope.boundedTestAuthorization?{boundedTestAuthorization:structuredClone(scope.boundedTestAuthorization)}:{})};
      this.permission.assert(actor,c,command);
      });
      return{kind:'original_personal_dispatch' as const,dispatchId:key,...reference,commandDigest:integrationDigest(command)};
    }catch(error){if(error instanceof ClientError)throw new HostError('AUTH_REVOKED');throw error;}
  }
  /** Internal completion of the strong-authenticated pairing/probe workflow. HTTP cannot write arbitrary bindings. */
  register(actor: IntegrationActor, connection: IntegrationConnectionReference,invite:IntegrationPairingInvite): void {
    if(actor.boundedTestAuthorization)throw new HostError('AUTH_REVOKED');
    this.vault.withObservedTime(time => this.db.transaction(() => {
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      this.permission.assertPairing(actor,connection,invite);
      if (actor.scope.tenant !== connection.tenantId || actor.scope.actor !== connection.actorId || actor.scope.device !== connection.deviceId || actor.strongAuthAt > time || actor.strongAuthAt + 300000 <= time) throw new HostError('AUTH_REVOKED');
      const id = 'integration-connection:' + integrationDigest(connection.connectionId).slice(7), old = this.vault.readServiceObject<IntegrationConnectionReference>('integration', id);
      if(old)this.vault.assertIntegrationMemoryMetadata(id,old.revision,old.value);
      if(old&&integrationDigest(old.value)===integrationDigest(connection))return;
      if (old && BigInt(old.value.connectionEpoch) >= BigInt(connection.connectionEpoch)) throw new HostError('FENCE_STALE');
      this.vault.writeServiceObject('integration', id, (old?.revision ?? 0) + 1, connection);
      this.vault.recordIntegrationMemoryMetadata(id,actor.ownerBoundary);
    }).immediate());
  }
  stageWithCommit(actor:IntegrationActor,draft:IntegrationDraft,commit:()=>void):IntegrationIntentRecord{
    if(commit.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');return this.stage(actor,draft,commit);
  }
  stage(actor: IntegrationActor, draft: IntegrationDraft, commit?:()=>void): IntegrationIntentRecord {
    let prepared:ReturnType<PersonalIntegrationIntents['prepare']>|null=null;
    try{
      // Dispatch owns the outer clock-floor commit and the sole write
      // transaction. Both its original grant/intent and our saga/outbox index
      // commit together; nesting Dispatch in another transaction is forbidden.
      this.dispatch.createEnqueueAtomic(()=>{prepared=this.prepare(actor,draft);return{grant:prepared.grant,intent:prepared.intent};},()=>{
        if(!prepared)throw new HostError('RESTORE_QUARANTINED');
        const {key,object,template,inputDigest,connection:c}=prepared;
        const original=this.vault.readServiceObject<{binding:PersonalDispatchBinding}>('dispatch','dispatch:'+key)!.value;
        const command={...template,grantRef:original.binding.grantId};command.payloadDigest=integrationPayloadDigest(command);
        const record:IntegrationIntentRecord={key,command,refs:{...c.execution,personalDispatchId:key},binding:null,state:'staged',effectId:null};
        this.vault.writeServiceObject('integration',object,1,record);
        this.db.prepare("INSERT INTO personal_integration_operations(id,tenant_id,actor_id,connection_id,operation_id,input_digest,state,object_id,contract_version,schema_digest) VALUES(?,?,?,?,?,?,'staged',?,?,?)").run(key,c.tenantId,c.actorId,c.connectionId,draft.operationId,inputDigest,object,command.contractVersion,command.schemaDigest);
        if(commit&&commit()!==undefined)throw new HostError('CAPABILITY_UNVERIFIED');
      });
    }catch(error){if(error instanceof ExistingIntegrationIntent){if(commit)throw new HostError('DELIVERY_UNKNOWN');return error.record;}throw error;}
    if(!prepared)throw new HostError('RESTORE_QUARANTINED');
    return this.vault.readServiceObject<IntegrationIntentRecord>('integration',this.object(this.key(actor.scope.tenant,actor.scope.actor,draft.connectionId,draft.operationId)))!.value;
  }
  private prepare(actor: IntegrationActor, draft: IntegrationDraft) {
    const now = this.vault.withObservedTime(time=>time,this.now), c = this.connection(draft.connectionId);
    this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
    if(actor.scope.tenant!==c.tenantId||actor.scope.actor!==c.actorId||actor.scope.device!==c.deviceId||actor.originalScopeGrantId&&actor.originalScopeGrantId!==c.originalScopeRef)throw new HostError('AUTH_REVOKED');
    const key = this.key(c.tenantId, c.actorId, c.connectionId, draft.operationId), object = this.object(key);
    const { deadline: _deadline, ...businessInput } = draft;
    void _deadline; // Retry deadlines never renew or replace an original command.
    const inputDigest = integrationDigest({ draft: businessInput, deviceId: c.deviceId, hostId: c.hostId, instanceId: c.instanceId, connectionEpoch: c.connectionEpoch });
    const old = this.db.prepare('SELECT input_digest,state FROM personal_integration_operations WHERE id=?').get(key) as { input_digest: string;state:string } | undefined;
    if(old){
      if(old.input_digest!==inputDigest)throw new HostError('IDEMPOTENCY_CONFLICT');
      const record=this.vault.readServiceObject<IntegrationIntentRecord>('integration',object)?.value;
      if(!record||record.key!==key||record.refs.personalDispatchId!==key)throw new HostError('RESTORE_QUARANTINED');
      const command=decodeIntegrationHistoryCommand(record.command);
      if(command.tenantId!==c.tenantId||command.actorId!==c.actorId||command.deviceId!==c.deviceId||command.connectionId!==c.connectionId||command.operationId!==draft.operationId)throw new HostError('RESTORE_QUARANTINED');
      throw new ExistingIntegrationIntent(old.state==='execution_attempted'&&record.state==='staged'?{...record,state:'execution_attempted'}:record);
    }
    this.permission.assert(actor, c, draft);
    if (actor.scope.tenant !== c.tenantId || actor.scope.actor !== c.actorId || actor.scope.device !== c.deviceId || c.state !== 'active' || draft.deadline <= now || draft.deadline > now + 7200000 || (draft.workspaceId===null?!c.namespaceTarget:!c.manifest.workspaces.some(w => w.id === draft.workspaceId))) throw new HostError('AUTH_REVOKED');
    if (!c.manifest.capabilities.observe.includes(draft.operation) && !c.manifest.capabilities.execute.includes(draft.operation)) throw new HostError('CAPABILITY_UNVERIFIED');
    const payload = draft.payload as { input?: { memoryPackets: Parameters<typeof assertMemoryPacket>[0][] }; packet?: Parameters<typeof assertMemoryPacket>[0]; budget?: { maxCostMicros: string; hardCostCap: boolean } };
    for (const packet of [...(payload.input?.memoryPackets ?? []), ...(payload.packet ? [payload.packet] : [])]) assertMemoryPacket(packet, now);
    const budget=integrationBudgetRequirements(draft.payload);
    if (budget.hardCostCap && c.manifest.capabilities.hardBudget !== 'enforced') throw new HostError('BUDGET_UNENFORCEABLE');
    const template = { ...draft, protocolVersion: 'anyvia.integration/1', contractVersion: INTEGRATION_CONTRACT_VERSION, schemaDigest: c.manifest.schemaDigest, connectionEpoch: c.connectionEpoch, tenantId: c.tenantId, actorId: c.actorId, deviceId: c.deviceId, hostId: c.hostId, octodeskInstanceId: c.instanceId, authorityEpoch: c.authorityEpoch, grantRef: 'pending-original-personal-grant', traceId: actor.scope.requestId, payloadDigest: integrationDigest(null) } as IntegrationCommand;
    decodeIntegrationCommand(template);
    if(actor.boundedTestAuthorization){const claim=this.permission.claimBoundedTestTask;if(typeof claim!=='function'||claim.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');const result:unknown=claim.call(this.permission,actor,draft);if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}}
    const data = this.permission.dataGrant(actor,c,draft), maxCostMicros = Number(budget.maximumCost);
    if(integrationNeedsStrongAuthentication(draft.operation)){
      const consume=this.permission.consumeAuthentication;
      if(typeof consume!=='function'||consume.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
      if(consume.call(this.permission,structuredClone(actor),structuredClone(c),structuredClone(draft),key)!==undefined)throw new HostError('AUTH_REVOKED');
    }
    if (!Number.isSafeInteger(maxCostMicros) || maxCostMicros < 0) throw new HostError('INVALID_REQUEST');
    // Original Dispatch uses its own intent identity. Native object IDs are
    // opaque and remain verbatim in the command, not in Host identifier slots.
    const grant: DispatchGrantInput = { hostId: c.hostId, connectionId: c.connectionId, sessionId: key, nativeRequestId: null, spaceId: c.personalSpaceId, purpose: data.purpose, recordIds: data.recordIds, parameterDigest: dispatchEffectDigest(template), expiresAt: draft.deadline, maxCalls: 1, maxCostMicros, costUnit: 'microusd',...(data.integrationBinding?{integrationBinding:data.integrationBinding}:{}),...(data.caseBinding?{caseBinding:data.caseBinding}:{}), ...(data.dataBinding ? { dataBinding: data.dataBinding } : {}) };
    const revisions = Object.fromEntries(this.vault.recordsByIds(grant.spaceId, grant.recordIds).map(r => [r.id, r.revision]));
    return {key,object,template,inputDigest,connection:c,grant,intent:{id:key,hostId:c.hostId,connectionId:c.connectionId,sessionId:grant.sessionId,nativeRequestId:null,recordRevisions:revisions,expiresAt:draft.deadline,maxCostMicros,payload:template}};
  }
  beginExecution(actor:IntegrationActor,key:string):boolean{
    return this.vault.withObservedTime(time=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      const row=this.db.prepare('SELECT state FROM personal_integration_operations WHERE id=? AND tenant_id=? AND actor_id=?').get(key,actor.scope.tenant,actor.scope.actor) as {state:string}|undefined;
      const stored=this.vault.readServiceObject<IntegrationIntentRecord>('integration',this.object(key)),record=stored?.value;
      if(!row||!stored||!record||record.key!==key||record.command.deviceId!==actor.scope.device)throw new HostError('AUTH_REVOKED');
      if(row.state!=='staged'||record.state!=='staged'||record.effectId!==null)return false;
      const command=decodeIntegrationCommand(record.command),connection=this.connection(command.connectionId);
      if(record.preExecutionEnd)return false;
      // A retained predecessor is queryable but can never be advanced by a
      // successor runtime, including a previously staged orphan.
      const successor=readBoundedOwnerSuccessor(this.db,this.vault,command.connectionId);
      if(successor&&command.operationId===successor.intent.permit.original.operationId)throw new HostError('AUTH_REVOKED');
      // Check expiry before committing the once-call boundary. An already
      // expired preparation must not acquire a false attempted/unknown state.
      if(command.deadline<=time)throw new HostError('AUTH_REVOKED');
      if(command.tenantId!==actor.scope.tenant||command.actorId!==actor.scope.actor||record.refs.personalDispatchId!==key||this.key(command.tenantId,command.actorId,command.connectionId,command.operationId)!==key)throw new HostError('RESTORE_QUARANTINED');
      this.permission.assert(actor,connection,command);
      record.state='execution_attempted';this.vault.writeServiceObject('integration',this.object(key),stored.revision+1,record);
      if(this.db.prepare("UPDATE personal_integration_operations SET state='execution_attempted' WHERE id=? AND state='staged'").run(key).changes!==1)throw new HostError('IDEMPOTENCY_CONFLICT');
      return true;
    }).immediate());
  }
  pending(actor:IntegrationActor,connectionId:string,limit:number):IntegrationIntentRecord[]{
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)throw new HostError('INVALID_REQUEST');
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      const connection=this.connection(connectionId);this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
      if(connection.tenantId!==actor.scope.tenant||connection.actorId!==actor.scope.actor||connection.deviceId!==actor.scope.device||actor.originalScopeGrantId&&actor.originalScopeGrantId!==connection.originalScopeRef)throw new HostError('AUTH_REVOKED');
      const result:IntegrationIntentRecord[]=[];
      const cursor=this.db.prepare('SELECT last_rowid FROM personal_integration_outbox_cursors WHERE tenant_id=? AND actor_id=? AND connection_id=?').get(actor.scope.tenant,actor.scope.actor,connectionId) as {last_rowid:number}|undefined;
      if(cursor&&(!Number.isSafeInteger(cursor.last_rowid)||cursor.last_rowid<0))throw new HostError('RESTORE_QUARANTINED');
      const read=(after:number)=>this.db.prepare("SELECT rowid,id,object_id,state,contract_version,schema_digest FROM personal_integration_operations WHERE state IN ('staged','execution_attempted') AND tenant_id=? AND actor_id=? AND connection_id=? AND rowid>? ORDER BY rowid LIMIT ?").all(actor.scope.tenant,actor.scope.actor,connectionId,after,limit) as Array<{rowid:number;id:string;object_id:string;state:string;contract_version:string|null;schema_digest:string|null}>;
      let rows=read(cursor?.last_rowid??0);if(!rows.length&&cursor?.last_rowid)rows=read(0);
      const successor=readBoundedOwnerSuccessor(this.db,this.vault,connectionId);
      for(const row of rows){
        if(!Number.isSafeInteger(row.rowid)||row.rowid<1)throw new HostError('RESTORE_QUARANTINED');
        const record=this.vault.readServiceObject<IntegrationIntentRecord>('integration',row.object_id)?.value;
        if(!record||record.key!==row.id||this.object(row.id)!==row.object_id||(row.contract_version===null)!==(row.schema_digest===null))throw new HostError('RESTORE_QUARANTINED');
        const command=decodeIntegrationHistoryCommand(record.command);
        if(command.tenantId!==actor.scope.tenant||command.actorId!==actor.scope.actor||command.deviceId!==actor.scope.device||command.connectionId!==connectionId||row.contract_version!==null&&row.contract_version!==command.contractVersion||row.schema_digest!==null&&row.schema_digest!==command.schemaDigest)throw new HostError('RESTORE_QUARANTINED');
        if(row.contract_version===null)this.db.prepare('UPDATE personal_integration_operations SET contract_version=?,schema_digest=? WHERE id=? AND contract_version IS NULL').run(command.contractVersion,command.schemaDigest,row.id);
        const effective=row.state==='execution_attempted'&&record.state==='staged'?{...record,state:'execution_attempted' as const}:record;
        // Reading an intent is not admission. An expired staged grant must not
        // roll back the scan cursor or block query-only recovery of its peers.
        // beginExecution rechecks the original permission for each new effect.
        if(!effective.preExecutionEnd&&command.operationId!==successor?.intent.permit.original.operationId)result.push(effective);
      }
      this.db.prepare('INSERT INTO personal_integration_outbox_cursors VALUES(?,?,?,?) ON CONFLICT(tenant_id,actor_id,connection_id) DO UPDATE SET last_rowid=excluded.last_rowid').run(actor.scope.tenant,actor.scope.actor,connectionId,rows.at(-1)?.rowid??0);
      return result;
    }).immediate());
  }
  recordEffect(key: string, effectId: string): void { this.change(key, record => { if (record.effectId && record.effectId !== effectId) throw new HostError('IDEMPOTENCY_CONFLICT'); record.effectId = effectId;if(['staged','execution_attempted'].includes(record.state))record.state = 'execution_recorded'; }); }
  expirePreparedWithCommit(actorInput:IntegrationActor,connectionId:string,operationId:string,commit:()=>void):IntegrationIntentRecord{
    const actor=structuredClone(actorInput),key=this.key(actor.scope.tenant,actor.scope.actor,connectionId,operationId);
    if(typeof commit!=='function'||commit.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
    let ended:IntegrationIntentRecord|null=null;
    this.dispatch.cancelPendingOwnerAtomic(key,actor.ownerBoundary,(_view,time)=>{
      const record=this.workerRecord(key),command=record.command;
      if(command.connectionId!==connectionId||command.operationId!==operationId||command.deadline>time)throw new HostError('AUTH_REVOKED');
      const draft:IntegrationDraft={operationId:command.operationId,connectionId:command.connectionId,workspaceId:command.workspaceId,operation:command.operation,objectId:command.objectId,expectedRevision:command.expectedRevision,payload:command.payload,deadline:command.deadline};
      this.assertAuthenticationUnattempted(actor,key,integrationDigest(draft),false);
    },(view,time)=>{
      const stored=this.vault.readServiceObject<IntegrationIntentRecord>('integration',this.object(key))!;
      const record=stored.value,digest=integrationDigest(record.command),prior=record.preExecutionEnd;
      if(prior&&(prior.reason!=='deadline_expired'||prior.commandDigest!==digest||prior.observedAt<record.command.deadline||prior.dispatchRevision!==view.revision))throw new HostError('RESTORE_QUARANTINED');
      if(!prior){record.preExecutionEnd={reason:'deadline_expired',observedAt:time,commandDigest:digest,dispatchRevision:view.revision};this.vault.writeServiceObject('integration',this.object(key),stored.revision+1,record);}
      const result:unknown=commit();if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('CAPABILITY_UNVERIFIED');}
      ended=structuredClone(record);
    });
    if(!ended)throw new HostError('RESTORE_QUARANTINED');return ended;
  }
  /** Called only with a receipt read back from Execution's durable effect row.
   * No native content is copied into this minimal Personal accounting index. */
  recordReceipt(key:string,effectId:string,receipt:IntegrationReceipt):void{
    decodeIntegrationReceipt(receipt);const digest=integrationReceiptDigest(receipt),settlement=integrationSettlement(receipt);
    const verifyAndRecord=()=>{
      const old=this.vault.readServiceObject<IntegrationIntentRecord>('integration',this.object(key));if(!old)throw new HostError('DELIVERY_UNKNOWN');const record=old.value,c=record.command;
      if(record.effectId!==effectId||c.contractVersion!==receipt.contractVersion||c.connectionId!==receipt.connectionId||c.connectionEpoch!==receipt.connectionEpoch||c.tenantId!==receipt.tenantId||c.actorId!==receipt.actorId||c.operationId!==receipt.operationId||c.operation!==receipt.operation||c.payloadDigest!==receipt.payloadDigest||c.schemaDigest!==receipt.schemaDigest)throw new HostError('RECEIPT_CONFLICT');
      if(record.receipt){const compared=BigInt(record.receipt.revision)-BigInt(receipt.revision);if(compared>0n)return;if(compared===0n){if(record.receipt.digest!==digest)throw new HostError('RECEIPT_CONFLICT');return;}}
      if(settlement&&!record.binding)throw new HostError('RECEIPT_CONFLICT');
      record.receipt={revision:receipt.revision,digest,deliveryState:receipt.deliveryState,executionState:receipt.executionState,accounting:settlement||record.receipt?.accounting==='settled'?'settled':'pending'};
      if(settlement)record.state='settled';else if(receipt.deliveryState==='unknown')record.state='unknown';
      this.vault.writeServiceObject('integration',this.object(key),old.revision+1,record);this.db.prepare('UPDATE personal_integration_operations SET state=? WHERE id=?').run(record.state,key);
    };
    if(settlement){const c=this.vault.readServiceObject<IntegrationIntentRecord>('integration',this.object(key))?.value.command;if(!c)throw new HostError('DELIVERY_UNKNOWN');this.dispatch.reconcile(key,{hostId:c.hostId,connectionId:c.connectionId},{reference:'integration-receipt:'+effectId,...settlement},undefined,verifyAndRecord);}
    else this.vault.withObservedTime(()=>this.db.transaction(verifyAndRecord).immediate());
  }
  private change(key: string, update: (record: IntegrationIntentRecord) => void): void { this.db.transaction(() => { const id = this.object(key), old = this.vault.readServiceObject<IntegrationIntentRecord>('integration', id); if (!old) throw new HostError('DELIVERY_UNKNOWN'); update(old.value); this.vault.writeServiceObject('integration', id, old.revision + 1, old.value); this.db.prepare('UPDATE personal_integration_operations SET state=? WHERE id=?').run(old.value.state, key); }).immediate(); }
  beforeOffer(offer: IntegrationOffer): void {
    this.assertOriginalIdentity(offer.command);
    const host = { hostId: offer.command.hostId, connectionId: offer.command.connectionId }, result = this.dispatch.admit(offer.dispatchId, host);
    if (!result.permit) throw new HostError('DELIVERY_UNKNOWN');
    const consumed = this.dispatch.consumePermit(offer.dispatchId, host, result.permit.token);
    this.change(offer.dispatchId, record => { if (integrationDigest(record.command)!==integrationDigest(offer.command)||record.effectId&&record.effectId!==offer.effectId) throw new HostError('IDEMPOTENCY_CONFLICT'); record.effectId=offer.effectId;record.binding = consumed.binding; record.state = 'offered'; });
  }
  withFinalDelivery(offer: IntegrationOffer, writer: () => void): void {
    if(typeof writer!=='function'||writer.constructor.name==='AsyncFunction')throw new HostError('INVALID_REQUEST');
    const record = this.vault.readServiceObject<IntegrationIntentRecord>('integration', this.object(offer.dispatchId))?.value;
    if (!record?.binding ||record.effectId!==offer.effectId||integrationDigest(record.command)!==integrationDigest(offer.command)) throw new HostError('AUTH_REVOKED');
    this.dispatch.withConsumedDelivery(offer.dispatchId, { hostId: offer.command.hostId, connectionId: offer.command.connectionId }, record.binding, ()=>{this.assertOriginalIdentity(offer.command);return writer();});
  }
  private assertOriginalIdentity(command:IntegrationCommand):void {
    this.vault.withObservedTime(()=>this.db.transaction(()=>{
    const c=this.connection(command.connectionId),scope=this.dispatch.inspectGrant(c.originalScopeRef).integrationScope;
    if(!scope)throw new HostError('AUTH_REVOKED');
    const actor:IntegrationActor={scope:{tenant:c.tenantId,actor:c.actorId,device:c.deviceId,requestId:command.traceId,observedAt:this.now(),service:false},strongAuthAt:scope.activatedStrongAuthAt,ownerBoundary:structuredClone(scope.expected),originalScopeGrantId:c.originalScopeRef,...(scope.boundedTestAuthorization?{boundedTestAuthorization:structuredClone(scope.boundedTestAuthorization)}:{})};
    this.permission.assert(actor,c,command);
    }).immediate());
  }
  /** Owner recovery reads the original durable saga, never an outbox drain.
   * It returns only identifiers and admission state, not command payloads,
   * credentials or an inferred Native outcome. */
  private assertOriginalOperationIndex():void{
    if(!this.db.inTransaction)throw new HostError('AUTH_REVOKED');
    const objects=this.db.prepare("SELECT id,kind,state FROM personal_objects WHERE id GLOB 'integration-intent:*' ORDER BY id").all()as Array<{id:string;kind:string;state:string}>;
    const rows=this.db.prepare('SELECT * FROM personal_integration_operations ORDER BY object_id').all()as Array<{id:string;object_id:string;tenant_id:string;actor_id:string;connection_id:string;operation_id:string;state:string;contract_version:string|null;schema_digest:string|null}>;
    if(objects.length!==rows.length||objects.some((v,i)=>v.id!==rows[i]!.object_id||v.kind!=='integration'||v.state!=='active'))throw new HostError('RESTORE_QUARANTINED');
    const dispatches=this.db.prepare("SELECT id,object_id FROM personal_dispatches WHERE id GLOB 'integration:*' ORDER BY id").all()as Array<{id:string;object_id:string}>;
    if(dispatches.length!==rows.length||dispatches.some((v,i)=>v.id!==rows[i]!.id||v.object_id!=='dispatch:'+v.id))throw new HostError('RESTORE_QUARANTINED');
    // Authenticate every original body before trusting any index scope filter.
    // Restored projection fields cannot hide an operation under another owner.
    for(const row of rows){const v=this.vault.readServiceObject<IntegrationIntentRecord>('integration',row.object_id)?.value;if(!v)throw new HostError('RESTORE_QUARANTINED');const c=decodeIntegrationHistoryCommand(v.command),state=row.state==='execution_attempted'&&v.state==='staged'?'execution_attempted':v.state;
      if(row.id!==this.key(c.tenantId,c.actorId,c.connectionId,c.operationId)||row.object_id!==this.object(row.id)||v.key!==row.id||v.refs.personalDispatchId!==row.id||row.tenant_id!==c.tenantId||row.actor_id!==c.actorId||row.connection_id!==c.connectionId||row.operation_id!==c.operationId||row.state!==state||(row.contract_version===null)!==(row.schema_digest===null)||row.contract_version!==null&&(row.contract_version!==c.contractVersion||row.schema_digest!==c.schemaDigest))throw new HostError('RESTORE_QUARANTINED');
    }
  }
  assertOwnerControlAdmission(actor:IntegrationActor,connectionId:string,exceptOperationId:string|null=null):void{
    this.assertOriginalOperationIndex();
    let after:string|null=null;
    do{const page=this.ownerHistory(actor,connectionId,after);for(const item of page.items){
      if(item.operationId===exceptOperationId||!['task.','session.','plan.','loop.'].some(prefix=>item.operation.startsWith(prefix))||/\.(get|list|history)$/.test(item.operation))continue;
      const record=this.inspect(actor,connectionId,item.operationId);if(!record)throw new HostError('RESTORE_QUARANTINED');
      if(!record.receipt||record.receipt.deliveryState==='unknown')throw new HostError('DELIVERY_UNKNOWN');
    }after=page.next;}while(after!==null);
  }
  ownerHistory(actor:IntegrationActor,connectionId:string,after:string|null){
    if(actor.originalScopeGrantId||actor.scope.service||!actor.scope.device||!actor.scope.session||after!==null&&!/^integration:[a-f0-9]{64}$/.test(after))throw new HostError('AUTH_REVOKED');
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
      this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);const connection=this.connection(connectionId);
      if(connection.tenantId!==actor.scope.tenant||connection.actorId!==actor.scope.actor||connection.deviceId!==actor.scope.device)throw new HostError('TENANT_MISMATCH');
      const rows=this.db.prepare('SELECT * FROM personal_integration_operations WHERE tenant_id=? AND actor_id=? AND connection_id=? AND id>? ORDER BY id LIMIT 49').all(actor.scope.tenant,actor.scope.actor,connectionId,after??'')as Array<{id:string;tenant_id:string;actor_id:string;connection_id:string;operation_id:string;input_digest:string;state:IntegrationIntentRecord['state'];object_id:string;contract_version:string|null;schema_digest:string|null}>;
      const values=rows.map(row=>{
        const stored=this.vault.readServiceObject<IntegrationIntentRecord>('integration',row.object_id),v=stored?.value;
        if(!v||v.key!==row.id||row.object_id!==this.object(row.id)||(row.contract_version===null)!==(row.schema_digest===null))throw new HostError('RESTORE_QUARANTINED');
        const c=decodeIntegrationHistoryCommand(v.command);
        if(this.key(c.tenantId,c.actorId,c.connectionId,c.operationId)!==row.id||c.tenantId!==actor.scope.tenant||c.actorId!==actor.scope.actor||c.deviceId!==actor.scope.device||c.connectionId!==connectionId||c.operationId!==row.operation_id||row.contract_version!==null&&(row.contract_version!==c.contractVersion||row.schema_digest!==c.schemaDigest)||v.refs.personalDispatchId!==row.id)throw new HostError('RESTORE_QUARANTINED');
        const state=row.state==='execution_attempted'&&v.state==='staged'?'execution_attempted':v.state;
        if(row.state!==state||!['staged','execution_attempted','execution_recorded','offered','unknown','settled'].includes(state)||v.effectId!==null&&typeof v.effectId!=='string')throw new HostError('RESTORE_QUARANTINED');
        return{operationId:c.operationId,operation:c.operation,workspaceId:c.workspaceId,objectId:c.objectId,expectedRevision:c.expectedRevision,deadline:c.deadline,contractVersion:c.contractVersion,state,effectId:v.effectId};
      });
      return{items:values.slice(0,48),next:rows.length>48?rows[47]!.id:null};
    }).immediate());
  }
  inspect(actor: IntegrationActor, connectionId: string, operationId: string): IntegrationIntentRecord | null {
    return this.vault.withObservedTime(()=>this.db.transaction(()=>{
    const connection = this.connection(connectionId); this.vault.assertOwnerWriteBoundary(actor.ownerBoundary);
    if (actor.scope.tenant !== connection.tenantId || actor.scope.actor !== connection.actorId || actor.scope.device!==connection.deviceId||actor.originalScopeGrantId&&actor.originalScopeGrantId!==connection.originalScopeRef) throw new HostError('AUTH_REVOKED');
    const key = this.key(actor.scope.tenant, actor.scope.actor, connectionId, operationId); return this.vault.readServiceObject<IntegrationIntentRecord>('integration', this.object(key))?.value ?? null;
    }).immediate());
  }
}

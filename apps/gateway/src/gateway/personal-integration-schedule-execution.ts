import {HostError,identifier} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationSchedule,IntegrationPayloads} from '@anyvia/contracts/integration';
import type {IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import {integrationHistoryReceiptDigest} from '@anyvia/contracts/integration-history';
import type {IntegrationActor,IntegrationDraft,IntegrationIntentRecord} from '../modules/personal/ports/integration.js';
import type {ScheduleExecution,ScheduleRegistry,ScheduleObservedState,ScheduleProgressQuery,ScheduleProgressObservation,ScheduledOccurrence,TrustedScheduleEvent} from '../modules/execution/application/integration-schedules.js';
import type {IntegrationCommands} from '../modules/personal/application/integration-commands.js';
import type {PersonalIntegrationIntents} from '../adapters/sqlite/personal-integration.js';
import type {PersonalIntegrationIdentities} from '../adapters/sqlite/personal-integration-identities.js';
import type {PersonalIntegrationSchedules,ScheduleReceiptSource} from '../adapters/sqlite/personal-integration-schedules.js';

export interface OriginalSchedulePolicy {
 assertCurrent():void;
 assertReplay(schedule:IntegrationSchedule,replayIntentId:string):void;
 assertEvent(schedule:IntegrationSchedule,event:TrustedScheduleEvent):void;
}
/** Original durable grant, never the five-minute observing browser session.
 * Definition/objectId is the Native connection mapping's logical ID. The
 * separately observed scheduled_tasks.id is retained as nativeScheduleId. */
export class PersonalIntegrationScheduleExecution implements ScheduleExecution {
 private readonly actor:IntegrationActor;
 constructor(actor:IntegrationActor,private readonly connectionId:string,private readonly repository:PersonalIntegrationSchedules,private readonly identities:Pick<PersonalIntegrationIdentities,'assertCurrent'>,private readonly intents:Pick<PersonalIntegrationIntents,'inspect'|'assertAuthenticationUnattempted'|'connectionMetadata'>,private readonly commands:Pick<IntegrationCommands,'prepareWithOriginalCommit'|'continueStaged'|'operation'|'expirePreparedWithOriginalCommit'>,private readonly policy:OriginalSchedulePolicy,private readonly now:()=>number=Date.now){
  this.actor=structuredClone(actor);identifier(connectionId);
  if(!actor.originalScopeGrantId||actor.scope.service||actor.scope.session||!actor.scope.device)throw new HostError('AUTH_REVOKED');
 }
 assertCurrent(schedule:IntegrationSchedule):void{
  this.current();
  if(schedule.scopeGrantRef!==this.actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');
 }
 private currentSource(schedule:IntegrationSchedule):ScheduleReceiptSource{
  this.assertCurrent(schedule);const source=this.repository.source(schedule.scheduleId);
  if(!source||source.scopeGrantId!==schedule.scopeGrantRef||!source.nativeScheduleId)throw new HostError('CAPABILITY_UNVERIFIED');return source;
 }
 private payload(schedule:IntegrationSchedule,occurrence:ScheduledOccurrence):IntegrationPayloads['schedule.fireOccurrence']{
  if(occurrence.scheduleId!==schedule.scheduleId||occurrence.scheduleRevision!==schedule.revision||occurrence.authorityEpoch!==schedule.authorityEpoch||schedule.authority!=='anyvia'||!occurrence.cause)throw new HostError('FENCE_STALE');
  return{scheduleId:schedule.scheduleId,occurrenceId:occurrence.id,authority:'anyvia',authorityEpoch:schedule.authorityEpoch,scheduleRevision:schedule.revision,scheduledAt:occurrence.scheduledAt,expiresAt:occurrence.expiresAt,cause:structuredClone(occurrence.cause)};
 }
 private known(schedule:IntegrationSchedule,occurrence:ScheduledOccurrence):IntegrationIntentRecord|null{
  const record=this.intents.inspect(this.actor,this.connectionId,occurrence.operationId);if(!record)return null;
  if(record.command.operation!=='schedule.fireOccurrence'||record.command.workspaceId!==schedule.target.id||record.command.objectId!==schedule.scheduleId||record.command.expectedRevision!==schedule.revision||integrationDigest(record.command.payload)!==integrationDigest(this.payload(schedule,occurrence)))throw new HostError('IDEMPOTENCY_CONFLICT');return record;
 }
 async prepareHandoff(scheduleInput:IntegrationSchedule,occurrenceInput:ScheduledOccurrence):Promise<void>{
  const schedule=structuredClone(scheduleInput),occurrence=structuredClone(occurrenceInput);this.currentSource(schedule);
  const prior=this.known(schedule,occurrence),time=this.now();
  if(!Number.isSafeInteger(time)||time<0||occurrence.state!=='pending'||time>=occurrence.expiresAt)throw new HostError('AUTH_REVOKED');
  if(occurrence.cause?.kind==='replay')this.assertReplay(schedule,occurrence.cause.replayIntentId);
  // A retry of a committed prepare reuses its exact deadline and bytes. An
  // attempted operation is query-only; it cannot become a new preparation.
  if(prior&&prior.state!=='staged')throw new HostError('DELIVERY_UNKNOWN');
  const connection=this.intents.connectionMetadata(this.connectionId);
  const draft:IntegrationDraft={operationId:occurrence.operationId,connectionId:this.connectionId,workspaceId:schedule.target.id,operation:'schedule.fireOccurrence',objectId:schedule.scheduleId,expectedRevision:schedule.revision,payload:this.payload(schedule,occurrence),deadline:prior?.command.deadline??Math.min(occurrence.expiresAt,time+30000,connection.approval.grantExpiresAt)};
  const commit=(registry:ScheduleRegistry)=>{
   this.assertCurrent(schedule);const current=registry.schedules[schedule.scheduleId],row=current?.occurrences[occurrence.id];
   if(!current||!row||integrationDigest(current.definition)!==integrationDigest(schedule)||!['pending','handoff'].includes(row.state)||integrationDigest({...row,state:'pending'})!==integrationDigest(occurrence))throw new HostError('FENCE_STALE');
   if(this.now()>=row.expiresAt)throw new HostError('AUTH_REVOKED');
   if(row.cause?.kind==='replay')this.assertReplay(schedule,row.cause.replayIntentId);
   row.state='handoff';
  };
  if(prior){
   // The Original operation exists, but has never been attempted. Join only
   // the local handoff to that exact persisted command; never restage it or
   // consume a second grant. This proof is checked inside the same SQL write.
   await this.repository.transaction(registry=>{
    this.intents.assertAuthenticationUnattempted(this.actor,prior.key,integrationDigest(draft),false);commit(registry);
   });
  }else await this.commands.prepareWithOriginalCommit(this.actor,draft,()=>this.repository.withinOriginalTransaction(commit));
  this.assertCurrent(schedule);
 }
 async submit(scheduleInput:IntegrationSchedule,occurrenceInput:ScheduledOccurrence):Promise<'accepted'|'rejected'|'unknown'>{
  const schedule=structuredClone(scheduleInput),occurrence=structuredClone(occurrenceInput),source=this.currentSource(schedule);
  const original=this.known(schedule,occurrence);if(occurrence.state!=='handoff'||!original)throw new HostError('DELIVERY_UNKNOWN');
  const observed=await this.commands.continueStaged(this.actor,this.connectionId,occurrence.operationId);this.assertCurrent(schedule);
  const receipt=observed.receipt;if(!receipt)return'unknown';this.receiptSource(receipt,source,original.command);
  return receipt.deliveryState;
 }
 private receiptSource(receipt:IntegrationHistoryReceipt,source:ScheduleReceiptSource,command:IntegrationIntentRecord['command']):void{
  // Reconciliation checks the original operation epoch, not a later observed
  // schedule epoch. Rotation never rebinds an unknown operation to new work.
  if(receipt.operation!=='schedule.fireOccurrence'||receipt.connectionId!==command.connectionId||receipt.connectionEpoch!==command.connectionEpoch||receipt.operationId!==command.operationId||receipt.payloadDigest!==command.payloadDigest||receipt.nativeIds.scheduleId!==null&&receipt.nativeIds.scheduleId!==source.nativeScheduleId)throw new HostError('RECEIPT_CONFLICT');
 }
 async query(operationId:string):Promise<ScheduleObservedState|null>{
  this.current();
  const original=this.intents.inspect(this.actor,this.connectionId,operationId);if(!original)return null;
  if(original.command.operation!=='schedule.fireOccurrence')throw new HostError('AUTH_REVOKED');
  const payload=original.command.payload as IntegrationPayloads['schedule.fireOccurrence'],source=this.repository.source(payload.scheduleId);
  if(!source||source.scopeGrantId!==this.actor.originalScopeGrantId)throw new HostError('AUTH_REVOKED');
  if(original.preExecutionEnd)return'expired';
  if(original.state==='staged'&&!original.effectId&&this.now()>=original.command.deadline){
   await this.commands.expirePreparedWithOriginalCommit(this.actor,this.connectionId,operationId,()=>this.repository.withinOriginalTransaction(registry=>{
    this.current();const row=registry.schedules[payload.scheduleId]?.occurrences[payload.occurrenceId];
    if(!row||!['handoff','unknown'].includes(row.state)||row.operationId!==operationId||row.scheduleId!==payload.scheduleId||row.scheduleRevision!==payload.scheduleRevision||row.authorityEpoch!==payload.authorityEpoch||row.scheduledAt!==payload.scheduledAt||row.expiresAt!==payload.expiresAt)throw new HostError('FENCE_STALE');
    row.state='expired';row.reason='original_deadline_expired_before_attempt';
   }));return'expired';
  }
  if(original.state==='staged'&&!original.effectId){
   const prepared=await this.repository.transaction(registry=>{
    const record=registry.schedules[payload.scheduleId],row=record&&Object.values(record.occurrences).find(o=>o.operationId===operationId);
    if(!record||!row||!['handoff','unknown'].includes(row.state))throw new HostError('DELIVERY_UNKNOWN');
    this.assertCurrent(record.definition);this.known(record.definition,row);
    const command=original.command,draft:IntegrationDraft={operationId:command.operationId,connectionId:command.connectionId,workspaceId:command.workspaceId,operation:command.operation,objectId:command.objectId,expectedRevision:command.expectedRevision,payload:command.payload,deadline:command.deadline};
    this.intents.assertAuthenticationUnattempted(this.actor,original.key,integrationDigest(draft),false);
    if(this.now()>=row.expiresAt||this.now()>=command.deadline)throw new HostError('AUTH_REVOKED');
    if(row.cause?.kind==='replay')this.assertReplay(record.definition,row.cause.replayIntentId);
    return true;
   });
   // continueStaged durably wins beginExecution BEFORE any external call. A
   // competing worker or a lost response can only query that same operation.
   if(prepared)await this.commands.continueStaged(this.actor,this.connectionId,operationId);
  }
  const receipt=await this.commands.operation(this.actor,this.connectionId,operationId);
  this.current();
  if(integrationDigest(this.intents.inspect(this.actor,this.connectionId,operationId)?.command)!==integrationDigest(original.command))throw new HostError('FENCE_STALE');
  if(!receipt)return'unknown';this.receiptSource(receipt,source,original.command);
  if(receipt.deliveryState==='rejected')return'failed';if(receipt.deliveryState==='unknown')return'unknown';
  // Native schedule occurrences have an Original Run ID; the API operation
  // may finish independently. Only the exact typed occurrence establishes
  // work state, never wrapper executionState or an invented Task ID.
  const entity=receipt.result?.kind==='entity'?receipt.result.entity:null;
  let observed:ScheduleObservedState='unknown';
  if(entity?.entityType==='occurrence'){
   if(entity.id!==payload.occurrenceId||entity.operationId!==operationId||entity.scheduleId!==payload.scheduleId||entity.authorityEpoch!==payload.authorityEpoch||entity.scheduleRevision!==payload.scheduleRevision||entity.scheduledAt!==payload.scheduledAt||entity.expiresAt!==payload.expiresAt||entity.nativeIds.scheduleId!==source.nativeScheduleId||receipt.nativeIds.runId!==null&&receipt.nativeIds.runId!==entity.nativeIds.runId)throw new HostError('RECEIPT_CONFLICT');
   if(['failed','skipped','expired','missed'].includes(entity.state))return'failed';
   if(entity.state==='succeeded'&&entity.nativeIds.runId)return'succeeded';
   observed=entity.state==='running'&&entity.nativeIds.runId?'running':entity.state==='queued'||entity.state==='admitted'?'accepted':'unknown';
  }
  return this.progress(original.command,source,observed);
 }
 private async progress(command:IntegrationIntentRecord['command'],source:ScheduleReceiptSource,fallback:ScheduleObservedState):Promise<ScheduleObservedState>{
  const payload=command.payload as IntegrationPayloads['schedule.fireOccurrence'];
  const captured=await this.repository.transaction(registry=>{
   this.current();const record=registry.schedules[payload.scheduleId],row=record?.occurrences[payload.occurrenceId];
   if(!record||!row||row.operationId!==command.operationId)throw new HostError('FENCE_STALE');
   return{definition:structuredClone(record.definition),row:structuredClone(row)};
  });
  let query=captured.row.progressQuery;const now=this.now();
  if(query?.state==='confirmed'&&now<(query.confirmedAt??query.preparedAt)+5000)return query.observation?.state??fallback;
  if(query?.state==='handoff'){
   const old=this.intents.inspect(this.actor,this.connectionId,query.operationId);
   if(old?.state==='staged'&&!old.effectId&&now>=old.command.deadline){
    await this.commands.expirePreparedWithOriginalCommit(this.actor,this.connectionId,query.operationId,()=>this.repository.withinOriginalTransaction(registry=>{
     this.current();const row=registry.schedules[payload.scheduleId]?.occurrences[payload.occurrenceId],ended=this.intents.inspect(this.actor,this.connectionId,query!.operationId);
     if(!row||row.operationId!==command.operationId||integrationDigest(row.progressQuery??null)!==integrationDigest(query)||!ended?.preExecutionEnd)throw new HostError('FENCE_STALE');
     row.progressQuery={...query!,state:'expired_unattempted',confirmedAt:ended.preExecutionEnd.observedAt,localEnd:structuredClone(ended.preExecutionEnd)};
    }));
    // This read was durably proven never attempted. A fresh history read is
    // a different observation; an attempted/unknown read never reaches here.
    return this.progress(command,source,fallback);
   }
  }
  if(!query||query.state==='confirmed'||query.state==='expired_unattempted'){
   const sequence=(query?.sequence??0)+1;if(!Number.isSafeInteger(sequence))throw new HostError('CAPACITY_EXHAUSTED');
   const next:ScheduleProgressQuery={operationId:'schedule-progress:'+integrationDigest([this.connectionId,command.operationId,sequence]).slice(7),sequence,state:'handoff',preparedAt:now,confirmedAt:null,cursor:query?.nextCursor??null,nextCursor:null,receiptDigest:null,observation:query?.observation??null};
   const connection=this.intents.connectionMetadata(this.connectionId);
   const draft:IntegrationDraft={operationId:next.operationId,connectionId:this.connectionId,workspaceId:command.workspaceId,operation:'schedule.history',objectId:payload.scheduleId,expectedRevision:null,payload:{cursor:next.cursor,limit:100},deadline:Math.min(now+30000,connection.approval.grantExpiresAt)};
   await this.commands.prepareWithOriginalCommit(this.actor,draft,()=>this.repository.withinOriginalTransaction(registry=>{
    this.current();const row=registry.schedules[payload.scheduleId]?.occurrences[payload.occurrenceId];
    if(!row||row.operationId!==command.operationId||integrationDigest(row.progressQuery??null)!==integrationDigest(captured.row.progressQuery??null))throw new HostError('FENCE_STALE');
    row.progressQuery=next;
   }));query=next;
  }
  const pending=this.intents.inspect(this.actor,this.connectionId,query.operationId);
  if(!pending||pending.command.operation!=='schedule.history'||pending.command.objectId!==payload.scheduleId||pending.command.workspaceId!==command.workspaceId||pending.command.expectedRevision!==null||integrationDigest(pending.command.payload)!==integrationDigest({cursor:query.cursor,limit:100}))throw new HostError('RECEIPT_CONFLICT');
  // Same Original once-call boundary. A lost read result never starts another
  // page or null-cursor query under a replacement ID.
  await this.commands.continueStaged(this.actor,this.connectionId,query.operationId);
  const receipt=await this.commands.operation(this.actor,this.connectionId,query.operationId);this.current();
  const accounted=this.intents.inspect(this.actor,this.connectionId,query.operationId);
  if(!receipt||receipt.deliveryState==='unknown'||accounted?.receipt?.accounting!=='settled')return query.observation?.state??fallback;
  if(integrationDigest(accounted.command)!==integrationDigest(pending.command)||accounted.receipt.digest!==integrationHistoryReceiptDigest(receipt))throw new HostError('RECEIPT_CONFLICT');
  let observation:ScheduleProgressObservation|null=query.observation,nextCursor:string|null=null;
  if(receipt.deliveryState==='accepted'&&receipt.result?.kind==='history'){
   nextCursor=receipt.result.cursor;
   const events=receipt.result.events.filter(event=>event.eventId===payload.occurrenceId);
   if(events.length>1)throw new HostError('RECEIPT_CONFLICT');
   const event=events[0];
   if(event){
    if(event.entityId!==payload.scheduleId||event.occurredAt!==payload.scheduledAt||event.nativeIds.scheduleId!==source.nativeScheduleId||!/^([1-9][0-9]*)$/.test(event.revision))throw new HostError('RECEIPT_CONFLICT');
    const states:Record<string,ScheduleObservedState>={queued:'accepted',claimed:'accepted',running:'running',waiting_input:'waiting_input',waiting_approval:'waiting_approval',paused:'paused',unknown:'unknown',reconciling:'unknown',succeeded:'succeeded',failed:'failed',cancelled:'failed',missed:'failed',skipped:'failed',expired:'failed'};
    const state=states[event.kind];if(!state||['running','waiting_input','waiting_approval','paused','succeeded'].includes(state)&&!event.nativeIds.runId)throw new HostError('RECEIPT_CONFLICT');
    const next={eventId:event.eventId,ledgerRevision:event.revision,state,nativeRunId:event.nativeIds.runId};
    if(observation&&observation.ledgerRevision===next.ledgerRevision&&integrationDigest(observation)!==integrationDigest(next))throw new HostError('RECEIPT_CONFLICT');
    if(!observation||BigInt(next.ledgerRevision)>BigInt(observation.ledgerRevision))observation=next;
    nextCursor=null;
   }
  }else if(receipt.deliveryState!=='rejected'&&receipt.executionState!=='failed'&&receipt.executionState!=='cancelled')return query.observation?.state??fallback;
  const final={...query,state:'confirmed' as const,confirmedAt:this.now(),nextCursor,receiptDigest:integrationHistoryReceiptDigest(receipt),observation};
  await this.repository.transaction(registry=>{
   this.current();const row=registry.schedules[payload.scheduleId]?.occurrences[payload.occurrenceId];
   if(!row||row.operationId!==command.operationId||row.progressQuery?.operationId!==query!.operationId)throw new HostError('FENCE_STALE');
   row.progressQuery=structuredClone(final);
  });
  return observation?.state??fallback;
 }
 assertReplay(schedule:IntegrationSchedule,id:string):void{this.assertCurrent(schedule);this.synchronousPolicy(this.policy.assertReplay,[schedule,id]);}
 assertEvent(schedule:IntegrationSchedule,event:TrustedScheduleEvent):void{this.assertCurrent(schedule);this.synchronousPolicy(this.policy.assertEvent,[schedule,event]);}
 private current():void{this.synchronousPolicy(this.policy.assertCurrent,[]);this.identities.assertCurrent(this.actor);}
 private synchronousPolicy<T extends unknown[]>(fn:(...values:T)=>unknown,args:T):void{
  if(typeof fn!=='function'||fn.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
  const result=fn.apply(this.policy,args);if(result!==undefined){if(result!==null&&(typeof result==='object'||typeof result==='function')&&'then' in result&&typeof result.then==='function')void Promise.resolve(result).catch(()=>{});throw new HostError('AUTH_REVOKED');}
 }
}

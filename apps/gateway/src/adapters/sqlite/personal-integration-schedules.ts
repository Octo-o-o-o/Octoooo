import type Database from 'better-sqlite3';
import {types} from 'node:util';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationSchedule,IntegrationEntity} from '@anyvia/contracts/integration';
import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import type {ScheduleRecord,ScheduleRegistry,ScheduleRepository} from '../../modules/execution/application/integration-schedules.js';
import {initialIntegrationScheduleRecord,invalidateUnpreparedScheduleOccurrences} from '../../modules/execution/application/integration-schedules.js';
import type {PersonalVault} from './personal-vault.js';
import {assertPersonalIntegrationSchedules} from './personal-integration-schedule-schema.js';

type Identity={nodeId:string;tenantId:string;actorId:string;deviceId:string;connectionId:string};
type NativeScheduleState=Extract<IntegrationEntity,{entityType:'schedule'}>['state'];
export interface ScheduleReceiptSource {operationId:string;receiptDigest:string;receiptRevision:string;nativeScheduleId:string;connectionEpoch:string;scopeGrantId:string;definitionDigest:string;nativeState:NativeScheduleState}
interface Envelope {format:'anyvia.original.schedule/1';identity:Identity;source:ScheduleReceiptSource;record:ScheduleRecord}
const identity=(a:IntegrationActor,connectionId:string):Identity=>({nodeId:a.ownerBoundary.nodeId,tenantId:a.scope.tenant,actorId:a.scope.actor,deviceId:a.scope.device!,connectionId});
const object=(i:Identity,id:string)=>'integration-schedule:'+integrationDigest([i,id]).slice(7);
function synchronous<T>(action:()=>T):T{
 if(types.isAsyncFunction(action))throw new HostError('INVALID_REQUEST');const result=action();
 if(result!==null&&(typeof result==='object'||typeof result==='function')&&typeof (result as {then?:unknown}).then==='function'){void Promise.resolve(result).catch(()=>{});throw new HostError('INVALID_REQUEST');}
 return result;
}
/** Original ciphertext and Recovery metadata, per Native schedule. The
 * repository owns occurrence bookkeeping, never independent work permission.
 * Definition changes enter only with observed Original command receipts. */
export class PersonalIntegrationSchedules implements ScheduleRepository {
 private readonly actor:IntegrationActor;
 constructor(private readonly db:Database.Database,private readonly vault:PersonalVault,actor:IntegrationActor,private readonly connectionId:string,private readonly assertCurrent:()=>void,private readonly now:()=>number=Date.now){
  this.actor=structuredClone(actor);
  if(!vault.usesDatabase(db)||!actor.scope.device)throw new HostError('TENANT_MISMATCH');assertPersonalIntegrationSchedules(db);
 }
 private current():void{if(types.isAsyncFunction(this.assertCurrent)||synchronous(this.assertCurrent)!==undefined)throw new HostError('AUTH_REVOKED');}
 private read(){
  if(!this.db.inTransaction)throw new HostError('CAPABILITY_UNVERIFIED');this.vault.assertOwnerWriteBoundary(this.actor.ownerBoundary);this.current();assertPersonalIntegrationSchedules(this.db);
  const expected=identity(this.actor,this.connectionId),key=integrationDigest(expected),rows=this.db.prepare("SELECT id,revision FROM personal_objects WHERE id GLOB 'integration-schedule:*' ORDER BY id LIMIT 4097").all() as Array<{id:string;revision:number}>;
  if(rows.length>4096)throw new HostError('CAPACITY_EXHAUSTED');
  const entries=new Map<string,{id:string;revision:number;value:Envelope;digest:string}>();
  for(const row of rows){
   const item=this.vault.readServiceObject<Envelope>('integration',row.id),v=item?.value;
   if(!item||!v||v.format!=='anyvia.original.schedule/1'||!v.identity||!v.source||!v.record||v.record.schemaVersion!==4||item.revision!==row.revision||row.id!==object(v.identity,v.record.definition.scheduleId)||!v.source.nativeScheduleId||v.source.scopeGrantId!==v.record.definition.scopeGrantRef)throw new HostError('RESTORE_QUARANTINED');
   this.vault.assertIntegrationMemoryMetadata(row.id,item.revision,v);
   if(integrationDigest(v.identity)!==key)continue;
   if(entries.has(v.record.definition.scheduleId))throw new HostError('RESTORE_QUARANTINED');
   entries.set(v.record.definition.scheduleId,{id:row.id,revision:row.revision,value:v,digest:integrationDigest(v.record)});
  }
  return{expected,entries};
 }
 /** Caller MUST already be in the Original Dispatch transaction. In
  * particular never call Dispatch from transaction(): it owns its clock. */
 withinOriginalTransaction<T>(action:(registry:ScheduleRegistry)=>T):T{
  const {entries}=this.read();
  const registry:ScheduleRegistry={revision:String([...entries.values()].reduce((sum,e)=>sum+BigInt(e.revision),0n)),schedules:Object.fromEntries([...entries].map(([id,e])=>[id,structuredClone(e.value.record)]))};
  const result=synchronous(()=>action(registry));
  if(Object.keys(registry.schedules).length!==entries.size||[...entries.keys()].some(id=>!registry.schedules[id]))throw new HostError('AUTH_REVOKED');
  for(const [id,record]of Object.entries(registry.schedules)){
   const old=entries.get(id)!;
   if(integrationDigest(record.definition)!==integrationDigest(old.value.record.definition))throw new HostError('AUTH_REVOKED');
   if(integrationDigest(record)===old.digest)continue;
   this.save(old.id,old.revision+1,{...old.value,record});
  }
  this.current();return result;
 }
 async transaction<T>(action:(registry:ScheduleRegistry)=>T):Promise<T>{
  if(types.isAsyncFunction(action))throw new HostError('INVALID_REQUEST');
  return this.vault.withObservedTime(()=>this.db.transaction(()=>this.withinOriginalTransaction(action)).immediate());
 }
 /** Receipt projections join current Original permission checks and all
  * observed definitions in ONE local transaction, with no await or I/O. */
 async observeOriginal<T>(action:()=>T):Promise<T>{
  if(types.isAsyncFunction(action))throw new HostError('INVALID_REQUEST');
  return this.vault.withObservedTime(()=>this.db.transaction(()=>{this.read();const result=synchronous(action);this.read();return result;}).immediate());
 }
 private save(id:string,revision:number,value:Envelope){this.vault.writeServiceObject('integration',id,revision,value);this.vault.recordIntegrationMemoryMetadata(id,this.actor.ownerBoundary);}
 source(id:string):ScheduleReceiptSource|null{return this.vault.withObservedTime(()=>this.db.transaction(()=>structuredClone(this.read().entries.get(id)?.value.source??null)).immediate());}
 /** Internal receipt adapter only; this is not an Owner HTTP mutation. The
  * caller proves the Original operation/receipt before this synchronous write. */
 observeDefinition(definitionInput:IntegrationSchedule,nativeState:NativeScheduleState,sourceInput:ScheduleReceiptSource):void{
  const definition=structuredClone(definitionInput),source=structuredClone(sourceInput);
  this.vault.withObservedTime(()=>this.db.transaction(()=>{
   const {expected,entries}=this.read(),old=entries.get(definition.scheduleId);
   if(entries.size>=4096&&!old)throw new HostError('CAPACITY_EXHAUSTED');
   if(source.scopeGrantId!==definition.scopeGrantRef||source.definitionDigest!==integrationDigest(definition)||source.nativeState!==nativeState||!source.nativeScheduleId||!/^sha256:[a-f0-9]{64}$/.test(source.receiptDigest)||!/^\d+$/.test(source.receiptRevision)||!/^\d+$/.test(source.connectionEpoch))throw new HostError('AUTH_REVOKED');
   if(nativeState==='active'&&!definition.enabled||nativeState==='disabled'&&definition.enabled)throw new HostError('RECEIPT_CONFLICT');
   if(old&&old.value.source.nativeScheduleId!==source.nativeScheduleId)throw new HostError('TARGET_CHANGED');
   if(old&&old.value.source.operationId===source.operationId){
    if(BigInt(source.receiptRevision)<BigInt(old.value.source.receiptRevision))return;
    if(source.receiptRevision===old.value.source.receiptRevision){if(integrationDigest(source)!==integrationDigest(old.value.source))throw new HostError('RECEIPT_CONFLICT');return;}
   }
   if(old&&BigInt(definition.revision)<BigInt(old.value.record.definition.revision))return;
   if(old&&definition.revision===old.value.record.definition.revision&&(integrationDigest(definition)!==integrationDigest(old.value.record.definition)||nativeState!==old.value.source.nativeState))throw new HostError('RECEIPT_CONFLICT');
   if(old&&old.value.record.state==='deleted'&&nativeState!=='deleted')throw new HostError('AUTH_REVOKED');
   const record=old?structuredClone(old.value.record):initialIntegrationScheduleRecord(definition,this.now());
   if(old&&integrationDigest(definition)!==integrationDigest(record.definition)){
    record.definition=definition;record.scanAt=Math.max(record.scanAt,this.now());
    invalidateUnpreparedScheduleOccurrences(record);
    if(definition.trigger.kind==='event'&&old.value.record.definition.trigger.kind==='event'&&BigInt(definition.trigger.effectiveWatermark)<BigInt(record.eventWatermark))throw new HostError('FENCE_STALE');
    record.sourceHealthy=definition.trigger.kind!=='event';
   }
   record.state=nativeState==='deleted'?'deleted':nativeState==='active'?'active':nativeState==='disabled'?'disabled':'fenced';
   if(record.transfer&&record.transfer.state!=='active')record.state='fenced';
   if(record.state!=='active')for(const occurrence of Object.values(record.occurrences))if(occurrence.state==='pending'){occurrence.state='skipped';occurrence.reason='native_schedule_unavailable';}
   // Merge against CURRENT bookkeeping under the Original write transaction.
   // No stale receipt snapshot can replace an unknown occurrence or watermark.
   this.save(object(expected,definition.scheduleId),(old?.revision??0)+1,{format:'anyvia.original.schedule/1',identity:expected,source,record});
   this.current();
  }).immediate());
 }
}

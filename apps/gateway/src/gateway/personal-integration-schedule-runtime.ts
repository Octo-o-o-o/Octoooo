import {randomUUID} from 'node:crypto';
import type Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationActor} from '../modules/personal/ports/integration.js';
import type {IntegrationCommands,IntegrationReceiptObservation} from '../modules/personal/application/integration-commands.js';
import {IntegrationSchedules} from '../modules/execution/application/integration-schedules.js';
import type {PersonalVault} from '../adapters/sqlite/personal-vault.js';
import type {PersonalIntegrationIntents} from '../adapters/sqlite/personal-integration.js';
import type {PersonalIntegrationIdentities} from '../adapters/sqlite/personal-integration-identities.js';
import type {PersonalIntegrationPermissions} from '../adapters/sqlite/personal-integration-permissions.js';
import {PersonalIntegrationSchedules} from '../adapters/sqlite/personal-integration-schedules.js';
import {PersonalIntegrationScheduleExecution} from './personal-integration-schedule-execution.js';
import {INTEGRATION_SCHEDULE_DEFINITION_OPERATIONS,PersonalIntegrationScheduleReceipts} from './personal-integration-schedule-receipts.js';

interface ScheduleRuntimeResources {
 personalDb:Database.Database;personal:PersonalVault;intents:PersonalIntegrationIntents;
 identities:PersonalIntegrationIdentities;permissions:PersonalIntegrationPermissions;commands:IntegrationCommands;
 lifecycle:{assertCurrent():void;run<T>(action:()=>Promise<T>):Promise<T>};
 now?:()=>number;
}
export interface OriginalScheduleWorkerStatus {state:'idle'|'running'|'recovering'|'blocked'|'closed';cycles:number;connections:number;lastCompletedAt:number|null;failures:Array<{connectionId:string|null;code:string}>}

/** One ordinary-runtime worker; it discovers facts from Original ciphertext,
 * then obtains the CURRENT original delegated grant for each cycle. Timers,
 * receipt bodies and Native signatures never create an execution authority. */
export class PersonalIntegrationScheduleRuntime {
 private timer:ReturnType<typeof setInterval>|null=null;
 private busy:Promise<void>|null=null;
 private stopped=false;
 private offset=0;
 private readonly history=new Map<string,{after:string|null;scanned:boolean;pending:Set<string>}>();
 private readonly now:()=>number;
 private statusValue:OriginalScheduleWorkerStatus={state:'idle',cycles:0,connections:0,lastCompletedAt:null,failures:[]};
 constructor(private readonly resources:ScheduleRuntimeResources){
  this.now=resources.now??Date.now;
  if(!resources.personal.usesDatabase(resources.personalDb))throw new HostError('TENANT_MISMATCH');
  resources.commands.attachReceiptObserver(value=>resources.lifecycle.run(()=>this.observe(value)));
 }
 private current():void{
  if(this.stopped)throw new HostError('AUTH_REVOKED');this.resources.lifecycle.assertCurrent();
 }
 private services(actor:IntegrationActor,connectionId:string){
  const {personalDb,personal,intents,identities,permissions,commands}=this.resources;
  const assertCurrent=()=>{this.current();identities.assertCurrent(actor);};
  const repository=new PersonalIntegrationSchedules(personalDb,personal,actor,connectionId,assertCurrent,this.now);
  const execution=new PersonalIntegrationScheduleExecution(actor,connectionId,repository,identities,intents,commands,{
   assertCurrent,
   // SDK42 has no Native once-consumed Anyvia replay admission. An event also
   // needs its original durable registration. Neither may become a time fire.
   assertReplay:()=>{throw new HostError('CAPABILITY_UNVERIFIED');},
   assertEvent:()=>{throw new HostError('CAPABILITY_UNVERIFIED');},
  },this.now);
  const receipts=new PersonalIntegrationScheduleReceipts(repository,identities,intents,permissions,commands,assertCurrent);
  return{repository,receipts,schedules:new IntegrationSchedules(repository,execution,integrationDigest,this.now)};
 }
 private async actor(connectionId:string,scopeGrantId:string):Promise<IntegrationActor>{
  this.current();const {intents,identities}=this.resources,connection=intents.connectionMetadata(connectionId);
  if(connection.state!=='active'||connection.originalScopeRef!==scopeGrantId)throw new HostError('AUTH_REVOKED');
  const actor=await identities.delegatedActor(scopeGrantId,randomUUID());this.current();identities.assertCurrent(actor);
  if(actor.scope.tenant!==connection.tenantId||actor.scope.actor!==connection.actorId||actor.scope.device!==connection.deviceId||actor.originalScopeGrantId!==connection.originalScopeRef)throw new HostError('AUTH_REVOKED');
  return actor;
 }
 private async observe(value:IntegrationReceiptObservation):Promise<void>{
  this.current();const {intents}=this.resources,record=intents.workerRecord(value.dispatchId);
  if(record.effectId!==value.effectId||record.receipt?.digest!==value.receiptDigest||record.receipt.revision!==value.receiptRevision)throw new HostError('RECEIPT_CONFLICT');
  if(!INTEGRATION_SCHEDULE_DEFINITION_OPERATIONS.has(record.command.operation))return;
  // Pending/unknown receipts have already been minimally accounted. They
  // cannot seed an enabled definition or be displayed as executed work.
  if(value.receipt.deliveryState!=='accepted'||value.receipt.executionState!=='succeeded'||!value.receipt.result)return;
  const connection=intents.connectionMetadata(record.command.connectionId),actor=await this.actor(connection.connectionId,connection.originalScopeRef);
  const {receipts}=this.services(actor,connection.connectionId);
  await receipts.observeAccounted(actor,connection.connectionId,record.command.operationId,value.receipt);this.current();
 }
 private async recoverHistory(actor:IntegrationActor,connectionId:string):Promise<boolean>{
  let cursor=this.history.get(connectionId);
  if(!cursor){cursor={after:null,scanned:false,pending:new Set()};this.history.set(connectionId,cursor);}
  const check=async(operationId:string)=>{
   // Observation only. An old create/import is NEVER continued or restaged.
   const receipt=await this.resources.commands.operation(actor,connectionId,operationId);this.current();
   if(!receipt||receipt.deliveryState==='unknown'||receipt.deliveryState==='accepted'&&!['succeeded','failed','cancelled'].includes(receipt.executionState??''))cursor!.pending.add(operationId);
   else cursor!.pending.delete(operationId);
  };
  // Retry a bounded round-robin group of previously unknown observations.
  for(const operationId of [...cursor.pending].slice(0,8)){
   cursor.pending.delete(operationId);
   try{await check(operationId);}catch(error){cursor.pending.add(operationId);throw error;}
  }
  if(!cursor.scanned){
   const page=this.resources.intents.workerHistory(actor,connectionId,cursor.after,16);
   for(const record of page.records)if(INTEGRATION_SCHEDULE_DEFINITION_OPERATIONS.has(record.command.operation)){
    if(cursor.pending.size>=256&&!cursor.pending.has(record.command.operationId))throw new HostError('CAPACITY_EXHAUSTED');
    await check(record.command.operationId);
   }
   cursor.after=page.next;cursor.scanned=page.next===null;
  }
  // The cursor is an optimization, not evidence. A runtime restart deliberately
  // scans retained Original history again; every projection is idempotent and
  // all operation IDs, unknowns and receipts remain in their durable stores.
  return cursor.scanned;
 }
 /** Explicit single-flight pump is shared by the timer and diagnostics.
  * At most four connections advance per cycle, in stable round-robin order. */
 pump():Promise<void>{
  if(this.stopped)return Promise.reject(new HostError('AUTH_REVOKED'));
  if(this.busy)return this.busy;
  const work=this.resources.lifecycle.run(()=>this.cycle());this.busy=work;
  void work.then(()=>{if(this.busy===work)this.busy=null;},()=>{if(this.busy===work)this.busy=null;});return work;
 }
 private async cycle():Promise<void>{
  this.current();this.statusValue={...this.statusValue,state:'running',failures:[],connections:0};
  try{
   const connections=this.resources.intents.workerConnections(),count=Math.min(4,connections.length),start=connections.length?this.offset%connections.length:0;
   for(let i=0;i<count;i++){
    const connection=connections[(start+i)%connections.length]!;
    try{
     const actor=await this.actor(connection.connectionId,connection.scopeGrantId),services=this.services(actor,connection.connectionId);
     const scanned=await this.recoverHistory(actor,connection.connectionId);this.current();
     if(!scanned)continue;
     // Reconcile the exact previous operation before admitting more work.
     // An attempted/unknown operation is never enqueued under a replacement ID.
     await services.schedules.reconcile();this.current();
     await services.schedules.tick();this.current();this.statusValue.connections++;
    }catch(error){this.statusValue.failures.push({connectionId:connection.connectionId,code:error instanceof HostError?error.code:'INTERNAL_ERROR'});}
   }
   this.offset=connections.length?(start+count)%connections.length:0;
  }catch(error){this.statusValue.failures.push({connectionId:null,code:error instanceof HostError?error.code:'INTERNAL_ERROR'});}
  finally{
   const recovering=[...this.history.values()].some(value=>!value.scanned||value.pending.size);
   this.statusValue={...this.statusValue,state:this.stopped?'closed':this.statusValue.failures.length?'blocked':recovering?'recovering':'idle',cycles:this.statusValue.cycles+1,lastCompletedAt:this.now()};
  }
 }
 start():void{
  this.current();if(this.timer)throw new HostError('CAPABILITY_UNVERIFIED');
  this.timer=setInterval(()=>{void this.pump().catch(()=>{});},1000);this.timer.unref();
 }
 status():OriginalScheduleWorkerStatus{return structuredClone(this.statusValue);}
 async close():Promise<void>{
  this.stopped=true;if(this.timer){clearInterval(this.timer);this.timer=null;}
  await this.busy?.catch(()=>{});this.statusValue={...this.statusValue,state:'closed'};
 }
}

import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationHistoryReceipt,integrationHistoryReceiptDigest,type IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import type {IntegrationEntity} from '@anyvia/contracts/integration';
import type {IntegrationActor} from '../modules/personal/ports/integration.js';
import type {IntegrationCommands} from '../modules/personal/application/integration-commands.js';
import type {PersonalIntegrationIntents} from '../adapters/sqlite/personal-integration.js';
import type {PersonalIntegrationIdentities} from '../adapters/sqlite/personal-integration-identities.js';
import type {PersonalIntegrationPermissions} from '../adapters/sqlite/personal-integration-permissions.js';
import type {PersonalIntegrationSchedules} from '../adapters/sqlite/personal-integration-schedules.js';

type ScheduleEntity=Extract<IntegrationEntity,{entityType:'schedule'}>;
export const INTEGRATION_SCHEDULE_DEFINITION_OPERATIONS:ReadonlySet<string>=new Set(['schedule.create','schedule.update','schedule.import','schedule.get','schedule.list','schedule.enable','schedule.disable','schedule.delete']);

/** Reads an actual already-staged Original command through Execution. Neither
 * the Owner nor a worker can submit an unverified entity as a local schedule.
 * In particular accepted/queued receipts and null Native IDs remain pending. */
export class PersonalIntegrationScheduleReceipts {
 constructor(private readonly repository:PersonalIntegrationSchedules,private readonly identities:Pick<PersonalIntegrationIdentities,'assert'|'assertCurrent'>,private readonly intents:Pick<PersonalIntegrationIntents,'inspect'|'connectionMetadata'>,private readonly permissions:Pick<PersonalIntegrationPermissions,'inspectTarget'>,private readonly commands:Pick<IntegrationCommands,'operation'>,private readonly current:()=>void){}
 private assertCurrent(actor:IntegrationActor):void{
  if(this.current.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
  const result:unknown=this.current();
  if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}
  this.identities.assertCurrent(actor);
 }
 async refresh(actorInput:IntegrationActor,connectionId:string,operationId:string):Promise<{observed:number;pending:boolean}>{
  const actor=structuredClone(actorInput);this.assertCurrent(actor);await this.identities.assert(actor,false);this.assertCurrent(actor);
  const receipt=await this.commands.operation(actor,connectionId,operationId);this.assertCurrent(actor);
  return this.observeAccounted(actor,connectionId,operationId,receipt);
 }
 /** Internal receipt-outbox projection. It never calls operation() again;
  * the supplied body must match the SAME already-accounted Original receipt. */
 async observeAccounted(actorInput:IntegrationActor,connectionId:string,operationId:string,receiptInput:IntegrationHistoryReceipt|null):Promise<{observed:number;pending:boolean}>{
  const actor=structuredClone(actorInput);this.assertCurrent(actor);await this.identities.assert(actor,false);this.assertCurrent(actor);
  return this.repository.observeOriginal(()=>{
  const original=this.intents.inspect(actor,connectionId,operationId);
  if(!original||!INTEGRATION_SCHEDULE_DEFINITION_OPERATIONS.has(original.command.operation))throw new HostError('INVALID_REQUEST');
  const connection=this.intents.connectionMetadata(connectionId),command=original.command;
  this.permissions.inspectTarget(actor,connection,command);
  const receipt=receiptInput===null?null:decodeIntegrationHistoryReceipt(structuredClone(receiptInput));
  const accounted=this.intents.inspect(actor,connectionId,operationId);
  if(!accounted||integrationDigest(accounted.command)!==integrationDigest(command))throw new HostError('FENCE_STALE');
  if(!receipt||receipt.deliveryState!=='accepted'||receipt.executionState!=='succeeded'||!receipt.result)return{observed:0,pending:true};
  const digest=integrationHistoryReceiptDigest(receipt);
  if(accounted.receipt?.digest!==digest||accounted.receipt.revision!==receipt.revision||accounted.receipt.accounting!=='settled'||receipt.connectionId!==command.connectionId||receipt.connectionEpoch!==command.connectionEpoch||receipt.operationId!==command.operationId||receipt.operation!==command.operation||receipt.payloadDigest!==command.payloadDigest)throw new HostError('RECEIPT_CONFLICT');
  if(integrationDigest(this.intents.connectionMetadata(connectionId))!==integrationDigest(connection))throw new HostError('FENCE_STALE');
  this.permissions.inspectTarget(actor,connection,command);
  const entities=receipt.result.kind==='entity'?[receipt.result.entity]:receipt.result.kind==='list'?receipt.result.items:null;
  if(!entities||command.operation==='schedule.list'&&receipt.result.kind!=='list'||command.operation!=='schedule.list'&&receipt.result.kind!=='entity')throw new HostError('RECEIPT_CONFLICT');
  let observed=0;
  for(const item of entities){
   if(item.entityType!=='schedule')throw new HostError('RECEIPT_CONFLICT');const entity:ScheduleEntity=item,definition=entity.schedule;
   // The logical ID selects the connection mapping. The physical ID is the
   // actual scheduled_tasks.id and must remain separate, verbatim and stable.
   if(entity.id!==definition.scheduleId||entity.revision!==definition.revision||!entity.nativeIds.scheduleId||receipt.nativeIds.scheduleId!==null&&receipt.nativeIds.scheduleId!==entity.nativeIds.scheduleId||command.objectId!==null&&command.objectId!==entity.id||command.workspaceId!==definition.target.id||definition.scopeGrantRef!==connection.originalScopeRef)throw new HostError('TARGET_CHANGED');
   if((command.operation==='schedule.create'||command.operation==='schedule.update'||command.operation==='schedule.import')&&'schedule' in command.payload&&command.payload.schedule.scheduleId!==entity.id)throw new HostError('TARGET_CHANGED');
   this.assertCurrent(actor);
   // Preflight the observed exact workspace/template/parent grant too; a
   // correctly signed receipt cannot widen the current Original approval.
   this.permissions.inspectTarget(actor,connection,{...command,payload:{schedule:definition}});
   // A definition mirror is also a local data writer. Until it has a fresh
   // Original receiver/use exchange, a Native result cannot persist a Memory
   // packet here merely because its wrapper receipt is valid.
   if(definition.template.input.memoryPackets.length)throw new HostError('CAPABILITY_UNVERIFIED');
   this.repository.observeDefinition(definition,entity.state,{operationId:command.operationId,receiptDigest:digest,receiptRevision:receipt.revision,nativeScheduleId:entity.nativeIds.scheduleId,connectionEpoch:command.connectionEpoch,scopeGrantId:connection.originalScopeRef,definitionDigest:integrationDigest(definition),nativeState:entity.state});
   observed++;
  }
  this.assertCurrent(actor);return{observed,pending:false};
  });
 }
}

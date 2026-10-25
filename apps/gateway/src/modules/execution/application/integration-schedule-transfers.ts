import { HostError, identifier } from '@anyvia/contracts/host';
import type { IntegrationSchedule, IntegrationResult, IntegrationScheduleFence } from '@anyvia/contracts/integration';
import { integrationDigest, integrationScheduleFenceDigest, integrationScheduleRegistryDigest } from '@anyvia/contracts/integration-digest';
import type { ScheduleRepository, ScheduleTransfer, ScheduleTransferPhase, ScheduleRecord } from './integration-schedules.js';
type TransferResult=Extract<NonNullable<IntegrationResult>,{kind:'transfer'}>;
export interface ScheduleTransferNative {
  /** The adapter uses IntegrationCommands; it cannot invoke tools or create work independently. */
  submit(schedule:IntegrationSchedule,transfer:ScheduleTransfer,phase:ScheduleTransferPhase,operationId:string):Promise<TransferResult|null>;
  /** A missing/unknown native operation never permits replay of the handoff. */
  query(schedule:IntegrationSchedule,operationId:string):Promise<TransferResult|null>;
  assertCurrent(schedule:IntegrationSchedule,transferId:string,phase:'begin'|'registry_commit'|ScheduleTransferPhase):void;
}
/** Persistent registry CAS coordinates authorities; the native source owns execution/drain. */
export class IntegrationScheduleTransfers {
  constructor(private readonly repository:ScheduleRepository,private readonly native:ScheduleTransferNative){}
  async begin(scheduleId:string,transferId:string,to:'anyvia'|'octodesk',expectedRevision:string,expectedEpoch:string):Promise<void>{
    identifier(transferId);
    await this.repository.transaction(registry=>{
      const r=this.record(registry.schedules[scheduleId]);this.native.assertCurrent(r.definition,transferId,'begin');
      if(r.transfer){if(r.transfer.transferId===transferId){if(r.transfer.to!==to)throw new HostError('IDEMPOTENCY_CONFLICT');return;}if(r.transfer.state!=='active')throw new HostError('IDEMPOTENCY_CONFLICT');r.transferHistory[r.transfer.transferId]=structuredClone(r.transfer);}
      if(r.transferHistory[transferId])throw new HostError('REPLAY_WINDOW_EXPIRED');
      if(r.definition.revision!==expectedRevision||r.definition.authorityEpoch!==expectedEpoch||r.definition.authority===to||r.state==='deleted')throw new HostError('FENCE_STALE');
      r.transfer={transferId,from:r.definition.authority,to,epoch:expectedEpoch,state:'draining',watermark:null,fenceReceiptDigest:null,registryReceiptDigest:null,sourceBoundary:null,fence:null,steps:{},reason:'draining_existing_occurrences'};
      registry.revision=String(BigInt(registry.revision)+1n);
    });
  }
  private record(value:ScheduleRecord|undefined):ScheduleRecord{if(!value||value.schemaVersion!==4)throw new HostError('INVALID_REQUEST');return value;}
  private async snapshot(id:string){return this.repository.transaction(registry=>structuredClone(this.record(registry.schedules[id])));}
  async advance(id:string):Promise<'draining'|'unknown'|'active'>{
    for(let count=0;count<5;count++){
      const r=await this.snapshot(id),t=r.transfer;if(!t)throw new HostError('INVALID_REQUEST');if(t.state==='active')return'active';
      if(t.reason==='old_candidate_transfer_requires_original_fence_evidence')return'unknown';
      if(t.from==='anyvia'&&!t.sourceBoundary){
        const unresolved=Object.values(r.occurrences).filter(o=>['pending','handoff','accepted','running','unknown'].includes(o.state));
        if(unresolved.length||Object.keys(r.pendingEvents).length)return'draining';
        await this.repository.transaction(registry=>{const current=this.record(registry.schedules[id]),transfer=current.transfer!;if(transfer.transferId!==t.transferId||current.definition.authorityEpoch!==t.epoch||transfer.state!=='draining')throw new HostError('FENCE_STALE');transfer.sourceBoundary={scheduledThrough:current.scanAt,eventWatermark:current.eventWatermark,sourceRevision:current.definition.revision};transfer.reason='source_drain_confirmed';});
        continue;
      }
      const phase:ScheduleTransferPhase=!t.steps.prepare?'prepare':t.steps.prepare.state!=='confirmed'?'prepare':!t.steps.fence||t.steps.fence.state!=='confirmed'?'fence':!t.steps.commit||t.steps.commit.state!=='confirmed'?'commit':'activate';
      if(phase==='commit'&&!t.registryReceiptDigest)await this.commitRegistry(id,t.transferId);
      const result=await this.phase(id,phase);if(!result)return'unknown';
      if(phase==='fence'){
        if(result.state!=='fenced'||result.unresolvedOperationIds.length)return'draining';
      }
      if(phase==='activate'){
        if(result.state!=='active')return'unknown';
        const current=await this.snapshot(id),fence=this.checkedFence(current,result);
        if(result.registryReceiptDigest!==current.transfer!.registryReceiptDigest||current.definition.authorityEpoch!==fence.nextEpoch||current.definition.authority!==fence.to)throw new HostError('FENCE_STALE');
        await this.repository.transaction(registry=>{const record=this.record(registry.schedules[id]),transfer=record.transfer!;if(transfer.transferId!==t.transferId||transfer.state!=='committed')throw new HostError('FENCE_STALE');transfer.state='active';transfer.reason='new_authority_activated';record.state=record.definition.enabled?'active':'disabled';});return'active';
      }
    }
    return'unknown';
  }
  private checkedFence(r:ScheduleRecord,value:TransferResult):IntegrationScheduleFence{
    const t=r.transfer!,fence:IntegrationScheduleFence=Object.fromEntries(['scheduleId','transferId','from','to','previousEpoch','nextEpoch','scheduledThrough','eventWatermark','watermark','sourceRevision','unresolvedOperationIds'].map(k=>[k,value[k as keyof TransferResult]])) as unknown as IntegrationScheduleFence;
    // Source revision belongs to the immutable drain fence. Original Native
    // commit/activation receipts can already have advanced the definition;
    // neither their new revision nor a guessed +1 may rewrite this boundary.
    const sourceRevision=t.fence?.sourceRevision??t.sourceBoundary?.sourceRevision??r.definition.revision;
    if(value.scheduleId!==r.definition.scheduleId||value.transferId!==t.transferId||value.from!==t.from||value.to!==t.to||value.previousEpoch!==t.epoch||value.nextEpoch!==String(BigInt(t.epoch)+1n)||value.sourceRevision!==sourceRevision||value.unresolvedOperationIds.length||value.fenceReceiptDigest!==integrationScheduleFenceDigest(fence))throw new HostError('FENCE_STALE');
    if(t.sourceBoundary){const b=t.sourceBoundary;if(fence.scheduledThrough!==b.scheduledThrough||fence.eventWatermark!==b.eventWatermark||fence.sourceRevision!==b.sourceRevision)throw new HostError('FENCE_STALE');}
    if(t.fence&&integrationDigest(t.fence)!==integrationDigest(fence))throw new HostError('FENCE_STALE');return fence;
  }
  private async phase(id:string,phase:ScheduleTransferPhase):Promise<TransferResult|null>{
    let record=await this.snapshot(id),transfer=record.transfer!;
    this.native.assertCurrent(record.definition,transfer.transferId,phase);
    const previous=transfer.steps[phase];if(previous?.state==='confirmed')return previous.result as TransferResult;
    let fresh=false;
    if(!previous){await this.repository.transaction(registry=>{const current=this.record(registry.schedules[id]),t=current.transfer!;if(t.transferId!==transfer.transferId||t.steps[phase])throw new HostError('FENCE_STALE');t.steps[phase]={operationId:'transfer:'+integrationDigest([id,t.transferId,phase]).slice(7),state:'handoff',result:null};});fresh=true;record=await this.snapshot(id);transfer=record.transfer!;}
    const operationId=transfer.steps[phase]!.operationId;
    let result:TransferResult|null=null;
    try{result=fresh?await this.native.submit(record.definition,transfer,phase,operationId):await this.native.query(record.definition,operationId);}catch{/* Existing handoff is query-only after restart or lost response. */}
    if(!result)return null;
    if(result.transferId!==transfer.transferId||result.scheduleId!==id||result.previousEpoch!==transfer.epoch||result.from!==transfer.from||result.to!==transfer.to)throw new HostError('TARGET_CHANGED');
    if(phase==='commit'||phase==='activate'){this.checkedFence(record,result);if(result.registryReceiptDigest!==transfer.registryReceiptDigest)throw new HostError('FENCE_STALE');}
    const confirmed=phase==='prepare'?result.state==='prepared':phase==='fence'?result.state==='fenced'&&result.unresolvedOperationIds.length===0:phase==='commit'?result.state==='committed':result.state==='active';
    await this.repository.transaction(registry=>{const current=this.record(registry.schedules[id]),t=current.transfer!,step=t.steps[phase]!;if(t.transferId!==transfer.transferId||step.operationId!==operationId)throw new HostError('FENCE_STALE');
      // The confirmed fence and its step commit together. A crash cannot leave
      // a confirmed step without the source boundary needed for registry CAS.
      if(phase==='fence'&&confirmed){const fence=this.checkedFence(current,result);if(current.definition.authorityEpoch!==t.epoch)throw new HostError('FENCE_STALE');t.fence=fence;t.fenceReceiptDigest=result.fenceReceiptDigest;t.watermark=fence.watermark;t.state='fenced';t.reason='old_authority_fenced';current.state='fenced';}
      step.result=structuredClone(result);if(confirmed)step.state='confirmed';if(phase==='prepare'&&confirmed)t.state='prepared';});
    return result;
  }
  private async commitRegistry(id:string,transferId:string):Promise<void>{
    await this.repository.transaction(registry=>{
      const r=this.record(registry.schedules[id]),t=r.transfer!;this.native.assertCurrent(r.definition,transferId,'registry_commit');
      if(t.transferId!==transferId||!t.fence||!t.fenceReceiptDigest||t.fence.unresolvedOperationIds.length||t.state!=='fenced'||r.definition.authority!==t.from||r.definition.authorityEpoch!==t.epoch)throw new HostError('FENCE_STALE');
      t.registryReceiptDigest=integrationScheduleRegistryDigest(t.fence,t.fenceReceiptDigest);t.state='committed';t.reason='registry_cas_committed';
      r.definition.authority=t.to;r.definition.authorityEpoch=t.fence.nextEpoch;r.scanAt=t.fence.scheduledThrough;r.eventWatermark=t.fence.eventWatermark;r.state='fenced';registry.revision=String(BigInt(registry.revision)+1n);
    });
  }
}

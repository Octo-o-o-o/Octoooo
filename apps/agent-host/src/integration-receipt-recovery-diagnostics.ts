import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import type {ReceiptRecoveryTarget} from './integration-receipt-recovery-window.js';

const idFields=['taskId','sessionId','runId','attemptId','planId','loopId','iterationId','approvalId','scheduleId']as const;
type IdField=typeof idFields[number];
export type ReceiptRecoveryDiagnosticPhase='before_journal_read'|'before_receipt_check'|'retained_receipt_checked'|'before_initial_flush'|'after_initial_flush'|'before_native_query'|'native_query_returned'|'native_target_check_passed'|'after_reconcile'|'before_final_flush'|'completed'|'failed';
interface ReceiptMetadata {
  readonly available:boolean;readonly deliveryState:'accepted'|'rejected'|'unknown'|null;
  readonly executionState:string|null;readonly costState:'estimated'|'observed'|'pending_reconciliation'|null;
  readonly billingFinal:boolean|null;readonly revision:string|null;
  readonly taskIdRelation:'missing'|'matches'|'different'|null;readonly runIdRelation:'missing'|'matches'|'different'|null;
  readonly knownNativeIdFields:readonly IdField[];
  /** Only connectionId/operationId/payloadDigest, never the whole binding or authorization. */
  readonly queryIdentityMatches:boolean|null;
  /** Hash of this explicit metadata projection, never a full receipt identity. */
  readonly metadataDigest:string|null;
}
export interface ReceiptRecoveryDiagnostic {
  readonly format:'anyvia.host.receipt-recovery-diagnostic/1';readonly sequence:number;
  readonly phase:ReceiptRecoveryDiagnosticPhase;
  /** Last attempted checkpoint, not the exact throwing function or root cause. */
  readonly lastCheckpoint:ReceiptRecoveryDiagnosticPhase|null;
  readonly targetDigest:string;readonly retained:ReceiptMetadata|null;readonly observed:ReceiptMetadata|null;
  readonly comparison:Readonly<{revisionRelation:'older'|'equal'|'newer'|'unavailable';sameMetadata:boolean;
    sameDeliveryState:boolean;sameExecutionState:boolean;sameSchemaAndVersion:boolean;sameResultDigest:boolean;
    sameEvidenceDigest:boolean;sameReceivedAt:boolean;changedKnownNativeIdFields:readonly IdField[]}>|null;
}
/** Internal trusted, small synchronous sink. Never an untrusted callback or an
 * asynchronous writer; it carries no authority or mutable domain references. */
export type ReceiptRecoveryDiagnosticObserver=(event:ReceiptRecoveryDiagnostic)=>void;

const executionStates=new Set(['queued','running','waiting_input','waiting_approval','pausing','paused','cancelling','cancelled','succeeded','failed','reconciling']);
const deliveryStates=new Set(['accepted','rejected','unknown']);
const costStates=new Set(['estimated','observed','pending_reconciliation']);
const unavailable=():ReceiptMetadata=>Object.freeze({available:false,deliveryState:null,executionState:null,costState:null,billingFinal:null,
  revision:null,taskIdRelation:null,runIdRelation:null,knownNativeIdFields:Object.freeze([]),queryIdentityMatches:null,metadataDigest:null});

function metadata(receipt:IntegrationHistoryReceipt|null,target:ReceiptRecoveryTarget):ReceiptMetadata|null{
  if(receipt===null)return null;
  try{
    if(!deliveryStates.has(receipt.deliveryState)||receipt.executionState!==null&&!executionStates.has(receipt.executionState)||
      !costStates.has(receipt.operationUsage.costState)||typeof receipt.operationUsage.billingFinal!=='boolean'||
      typeof receipt.revision!=='string'||!/^(0|[1-9][0-9]{0,19})$/.test(receipt.revision))return unavailable();
    const ids=Object.fromEntries(idFields.map(k=>[k,receipt.nativeIds[k]]))as Record<IdField,string|null>;
    if(Object.values(ids).some(v=>v!==null&&(typeof v!=='string'||v.length>4096)))return unavailable();
    const relation=(id:string|null,expected:string)=>id===null?'missing':id===expected?'matches':'different';
    const projection={deliveryState:receipt.deliveryState,executionState:receipt.executionState,costState:receipt.operationUsage.costState,
      billingFinal:receipt.operationUsage.billingFinal,revision:receipt.revision,
      taskIdRelation:relation(ids.taskId,target.taskId),runIdRelation:relation(ids.runId,target.runId),
      knownNativeIdFields:idFields.filter(k=>ids[k]!==null),
      queryIdentityMatches:receipt.connectionId===target.connectionId&&receipt.operationId===target.operationId&&receipt.payloadDigest===target.payloadDigest};
    // No result/reason/body, opaque stored row, or full-receipt digest access.
    return Object.freeze({...projection,available:true,knownNativeIdFields:Object.freeze(projection.knownNativeIdFields),metadataDigest:integrationDigest(projection)})as ReceiptMetadata;
  }catch{return unavailable();}
}

export function receiptRecoveryDiagnostic(target:ReceiptRecoveryTarget,phase:ReceiptRecoveryDiagnosticPhase,sequence:number,
  retained:IntegrationHistoryReceipt|null,observed:IntegrationHistoryReceipt|null,lastCheckpoint:ReceiptRecoveryDiagnosticPhase|null=null):ReceiptRecoveryDiagnostic{
  const prior=metadata(retained,target),next=metadata(observed,target);
  let comparison:ReceiptRecoveryDiagnostic['comparison']=null;
  try{if(prior?.available&&next?.available){
    const a=BigInt(prior.revision!),b=BigInt(next.revision!);
    comparison=Object.freeze({revisionRelation:b<a?'older':b>a?'newer':'equal',sameMetadata:prior.metadataDigest===next.metadataDigest,
      sameDeliveryState:prior.deliveryState===next.deliveryState,
      sameExecutionState:retained!.executionState===observed!.executionState,
      sameSchemaAndVersion:retained!.contractVersion===observed!.contractVersion&&retained!.schemaDigest===observed!.schemaDigest,
      sameResultDigest:retained!.resultDigest===observed!.resultDigest,sameEvidenceDigest:retained!.evidenceDigest===observed!.evidenceDigest,
      sameReceivedAt:retained!.receivedAt===observed!.receivedAt,
      changedKnownNativeIdFields:Object.freeze(idFields.filter(k=>retained!.nativeIds[k]!==null&&retained!.nativeIds[k]!==observed!.nativeIds[k]))});
  }}catch{comparison=null;}
  return Object.freeze({format:'anyvia.host.receipt-recovery-diagnostic/1',sequence,phase,lastCheckpoint,targetDigest:integrationDigest(target),retained:prior,observed:next,comparison});
}

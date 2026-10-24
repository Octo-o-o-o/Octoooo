import { HostError } from '@anyvia/contracts/host';
import type { IntegrationHistoryReceipt as IntegrationReceipt } from '@anyvia/contracts/integration-history';

export const integrationReadOperation = /\.(get|list|history|iterations|checkpoints|health|probe|discovery|manifest|read|query|missed|decisionStatus|syncStatus|revocations|transferStatus|recoveryStatus)$/;
/** Billing stays reserved until the authenticated native evidence is final.
 * Read commands have no model execution; this does not settle a referenced run. */
export function integrationSettlement(receipt:IntegrationReceipt):{outcome:'completed'|'failed'|'not_executed';actualCostMicros:number}|null{
  if(receipt.evidenceDigest===null||receipt.deliveryState==='unknown')return null;
  const usage=receipt.operationUsage;
  if(!usage?.billingFinal||usage.costState!=='observed'||usage.observedCostMicros===null||usage.evidenceDigest===null)return null;
  const cost=Number(usage.observedCostMicros);if(!Number.isSafeInteger(cost)||cost<0)throw new HostError('RECEIPT_CONFLICT');
  if(receipt.deliveryState==='rejected'){if(cost!==0)throw new HostError('RECEIPT_CONFLICT');return{outcome:'not_executed',actualCostMicros:0};}
  if(integrationReadOperation.test(receipt.operation)&&receipt.resultDigest!==null)return{outcome:'completed',actualCostMicros:cost};
  if(!['succeeded','failed','cancelled'].includes(receipt.executionState??''))return null;
  return{outcome:receipt.executionState==='succeeded'?'completed':'failed',actualCostMicros:cost};
}

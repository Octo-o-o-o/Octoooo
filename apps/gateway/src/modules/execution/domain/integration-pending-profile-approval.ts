import {closedObject,decimal,HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';

/** Historical metadata intent only. Its absence must be queried in the
 * committing Execution transaction; this value grants no approval/replay. */
export interface IntegrationPendingProfileApproval {digest:string;expectedInstanceRevision:string;expectedCheckoutRevision:string}
export function pendingIntegrationProfileApproval(input:unknown):IntegrationPendingProfileApproval{
  const v=closedObject(input,['digest','expectedInstanceRevision','expectedCheckoutRevision']);
  if(typeof v.digest!=='string'||!/^sha256:[0-9a-f]{64}$/.test(v.digest))throw new HostError('FENCE_STALE');
  const expectedInstanceRevision=decimal(v.expectedInstanceRevision),expectedCheckoutRevision=decimal(v.expectedCheckoutRevision);
  if(BigInt(expectedInstanceRevision)<1n||BigInt(expectedCheckoutRevision)<1n)throw new HostError('FENCE_STALE');
  return{digest:v.digest,expectedInstanceRevision,expectedCheckoutRevision};
}
export const pendingIntegrationProfileAuditId=(actorId:string,hostId:string,input:IntegrationPendingProfileApproval)=>'ip:'+integrationDigest([actorId,hostId,input]).slice(7);

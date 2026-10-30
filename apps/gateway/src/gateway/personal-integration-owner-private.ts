import type {PersonalIntegrationPairingInput} from '@anyvia/contracts/personal-execution';
import type {PersonalIntegrationPairingStatus} from '@anyvia/contracts/personal-execution';

/** Same-origin app-private BFF inputs. SDK44 input/output schemas are unchanged. */
export type PrivatePairingOwnerRequest=
  |{action:'pairing.renewal.get';setupId:string;connectionId:string}
  |{action:'pairing.renewal.prepare';setupId:string;connectionId:string;operationId:string;grantExpiresAt:number;approvalDigest:string;context:unknown;dispositionDigest?:string;confirmed:true}
  |{action:'pairing.renewal.reconcile';setupId:string;connectionId:string;operationId:string;grantExpiresAt:number;approvalDigest:string;context:unknown;dispositionDigest?:string}
  |{action:'pairing.task.get';setupId:string;connectionId:string}
  |{action:'pairing.task.authorize';setupId:string;connectionId:string;input:PersonalIntegrationPairingInput;dispositionDigest:string;confirmed:true};

export interface ApprovedConnectionRenewalStatus {
  kind:'pairing_renewal';setupId:string;connectionId:string;approvalDigest:string;successorSetupId:string|null;
  inputTemplate:Omit<PersonalIntegrationPairingInput,'operationId'|'grantExpiresAt'>|null;blockedReason:string|null;dispositionDigest?:string|null;
}
export interface RenewalRequestDisposition {kind:'pairing_renewal_request';setupId:string;connectionId:string;operationId:string;disposition:'existing'|'unpublished_expired';successorSetupId:string|null}
export type PrivatePairingOwnerResult=ApprovedConnectionRenewalStatus|PersonalIntegrationPairingStatus|RenewalRequestDisposition;

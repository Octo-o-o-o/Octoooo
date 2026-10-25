import type {IntegrationCapabilityManifest,IntegrationPairingApproval,IntegrationPairingInvite} from '@anyvia/contracts/integration';

export interface IntegrationPairingCompletion {
  format:'anyvia.host.integration-pairing-completion/1';
  invite:IntegrationPairingInvite;
  approval:IntegrationPairingApproval;
}
export interface PairingProbeIntent {nonce:string;expiresAt:number}
export interface PairingApprovalIntent {digest:string;expectedInstanceRevision:string|null;expectedCheckoutRevision:string|null}
export interface PairingCompletionProgress {
  file:IntegrationPairingCompletion;
  fileDigest:string;
  phase:'imported'|'probe_requested'|'approval_requested'|'profile_approved'|'activation_requested'|'registering'|'active';
  probe:PairingProbeIntent|null;
  approval:PairingApprovalIntent|null;
  manifest:IntegrationCapabilityManifest|null;
  retiredProbes?:Array<{probe:PairingProbeIntent;approval:PairingApprovalIntent|null;manifest:IntegrationCapabilityManifest|null;observedAt:number;disposition:'expired_no_approval_receipt'}>;
}
export interface PairingDirectoryEvidence {
  challenge:{nonce:string;expiresAt:number}|null;
  probe:{nonce:string;expiresAt:number;digest:string;manifest:IntegrationCapabilityManifest}|null;
  approval:{manifest:IntegrationCapabilityManifest}|null;
  active:boolean;
  instanceRevision:string|null;
  checkoutRevision:string;
}

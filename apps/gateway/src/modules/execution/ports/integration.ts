import type { IntegrationCommand,IntegrationCapabilityManifest,IntegrationNamespaceTarget } from '@anyvia/contracts/integration';
import type {IntegrationConnectionBinding} from '@anyvia/connector-api/integration';

export interface IntegrationExecutionRefs { nodeId: string; instanceId: string; checkoutId: string; spaceId: string; profileId: string; personalDispatchId: string }
export interface IntegrationOffer { effectId: string; dispatchId: string; command: IntegrationCommand; signedTicket: string }
/** References to an already accepted ORIGINAL Personal intent. These do not
 * authorize generic Execution tasks or grant another actor any permission.
 * Actual admission, quotas and final byte release remain Personal Dispatch. */
export interface IntegrationPersonalReference {
  kind:'original_personal_dispatch';dispatchId:string;grantId:string;grantRevision:string;
  scopeGrantId:string;scopeGrantRevision:string;commandDigest:string;
  namespaceTarget?:IntegrationNamespaceTarget;
}
export interface IntegrationPersonalAuthority {
  /** Called before the Execution transaction, never from its pure apply body. */
  reference(command:IntegrationCommand,refs:IntegrationExecutionRefs):IntegrationPersonalReference;
}
export interface IntegrationRegisteredProfile {binding:IntegrationConnectionBinding;manifest:IntegrationCapabilityManifest;manifestDigest:string;nodeGeneration:string;connectorRevision:string;workspaceCheckouts:Record<string,string>;approvedAt:number}
/** Internal Source response admission snapshot from the ORIGINAL Personal
 * identity fence. Never accepted from a transport request or used as a grant. */
export interface IntegrationSourceExecutionIdentity {
  tenantId:string;actorId:string;deviceId:string;deviceGeneration:string;authorityId:string;authorityEpoch:string;
}

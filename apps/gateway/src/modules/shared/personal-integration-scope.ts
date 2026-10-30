import type { IntegrationOperation, IntegrationWorkspace, MemoryNamespace,IntegrationNamespaceTarget } from '@anyvia/contracts/integration';
import type { PersonalWriteBoundary } from '@anyvia/contracts/types';
import type {BoundedOwnerTestReference} from './bounded-owner-test.js';
/** An extension of the original Personal Dispatch grant, never a second ACL DB. */
export interface PersonalIntegrationScope {
  format:'anyvia.personal.integration-scope/1';tenantId:string;actorId:string;deviceId:string;deviceGeneration:string;
  hostId:string;hostPublicKey:string;hostFingerprint:string;instanceId:string;instancePublicKey:string;instanceFingerprint:string;
  connectionId:string;connectionEpoch:string;authorityEpoch:string;personalSpaceId:string;executionSpaceId:string;
  operations:IntegrationOperation[];workspaces:IntegrationWorkspace[];namespaces:MemoryNamespace[];receivers:string[];purposes:string[];
  namespaceTarget?:IntegrationNamespaceTarget;
  boundedTestAuthorization?:BoundedOwnerTestReference;
  expected:PersonalWriteBoundary;activatedStrongAuthAt:number;independentWorkExpiresAt:number;
}
export interface PersonalIntegrationGrantBinding {scopeGrantId:string;scopeGrantRevision:number;operation:IntegrationOperation;workspaceId:string|null;namespaceTarget?:IntegrationNamespaceTarget;tenantId:string;actorId:string;deviceId:string;instanceId:string;connectionEpoch:string;authorityEpoch:string}

import type {MemoryNamespace} from './integration-domain.js';

/** Original identities shared by the closed Native reader and wire codecs. */
export interface IntegrationMemoryCloudSubject {kind:'cloud';serviceInstanceId:string;orgId:string;userId:string;namespace:MemoryNamespace}
export type IntegrationMemoryNativePrincipal={kind:'local_user';localVaultId:string}|{kind:'account_user';serviceInstanceId:string;orgId:string;userId:string};
/** Identity only; Original Memory action ACL and CAS stay with its controller.
 * Kept in this leaf so projection and lifecycle share one acyclic type domain. */
export interface IntegrationMemoryNativeNamespaceSubject {
  kind:'native_memory';instanceId:string;instanceFingerprint:string;
  principal:IntegrationMemoryNativePrincipal;namespace:MemoryNamespace;
}
export interface IntegrationMemoryNativeEntity {kind:'proposal'|'record'|'packet'|'compilation'|'provider_attempt'|'run'|'iteration'|'approval'|'memory_operation'|'artifact_operation'|'result_export'|'artifact_production'|'message_persistence';id:string;revision:string}
export type IntegrationMemoryStatusTransport=
  {kind:'https';endpoint:string}|
  {kind:'host_outbox';connectionId:string;connectionEpoch:string};

export interface IntegrationMemoryOriginalCommandParent {
  effectId:string;origin:{kind:'personal_dispatch';id:string};operationId:string;grantRef:string;authorityEpoch:string;commandDigest:string;bindingDigest:string;
  commandBinding:{contractVersion:string;schemaDigest:string;
    connectionId:string;connectionEpoch:string;tenantId:string;actorId:string;deviceId:string;hostId:string;octodeskInstanceId:string;
    workspaceId:string|null;operationId:string;operation:string;payloadDigest:string;authorityEpoch:string;grantRef:string};
}

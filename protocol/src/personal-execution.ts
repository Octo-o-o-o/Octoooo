import type {PersonalA2AOwnerRequest,PersonalA2AOwnerResult} from './personal-integration-a2a-owner.js';
export type {PersonalA2ACredentialInput,PersonalA2ACredentialView,PersonalA2AOwnerRequest,PersonalA2AOwnerResult} from './personal-integration-a2a-owner.js';
import type {PersonalHostBootstrap} from './host-bootstrap.js';
import type {IntegrationOperation,IntegrationPayloads,IntegrationExecutionState,IntegrationCapabilityManifest,IntegrationReceipt,NativeIds} from './integration.js';
import type {HostIntegrationPairingFile} from './host-integration-pairing-file.js';
import type {PersonalMemoryOwnerRequest,PersonalMemoryOwnerResult} from './personal-integration-memory-owner.js';
export type * from './personal-integration-memory-owner.js';
export interface PersonalExecutionRecoveryStatus {state:'required'|'verified'|'unavailable'|'reconciliation_required';authorityFingerprint:string|null;faultDomain:string|null;watermark:string|null;checkedAt:number|null}
export interface PersonalExecutionTestMode {kind:'bounded_owner_test';active:boolean;windowId:string;hardStopAtMs:number;finalModelReview:'human_required'}
export interface PersonalExecutionStatus {testMode?:PersonalExecutionTestMode;installed:true;engine:'sqlite';origin:string;tenantId:string;actorId:string;deviceId:string;strongAuthenticationRegistered:boolean;recoveryState:PersonalExecutionRecoveryStatus['state'];recovery:PersonalExecutionRecoveryStatus;identityLink:{state:'unlinked'|'active'|'revoked'|'stale';revision:number};executionAuthorized:false}
export interface PersonalExecutionRecoveryRequest {fileName:string;content:string;requestId:string;expiresAt:number}
export interface PersonalHostBootstrapExport {fileName:string;bootstrap:PersonalHostBootstrap}
export interface PersonalExecutionSession {authenticated:true;tenantId:string;actorId:string;deviceId:string;csrf:string;strongAuthAt:number}
export interface PersonalHostIdentity {certificate:string;fingerprint:string;installationId:string;ticketPublicKey:string;address:{host:string;port:number}|null}
export interface PersonalHostStatus {state:'stopped'|'starting'|'listening'|'unavailable'|'not_configured';identity:PersonalHostIdentity|null;reason:string|null;addresses:string[]}
export interface PersonalHostList {observedAt:number;nodes:Array<{nodeId:string;revision:string;os:string;arch:string;keyThumbprint:string;state:'revoked'|'reapproval_required'|'draining'|'online'|'offline';lastSeenAt:number;connectionEpoch:string}>;pending:Array<{pairingId:string;keyThumbprint:string;os:string;arch:string;expiresAt:number}>}
/** Owner's same-origin presentation; it is not a new execution authority. */
export interface PersonalIntegrationDraft {operationId:string;connectionId:string;workspaceId:string|null;operation:IntegrationOperation;objectId:string|null;expectedRevision:string|null;payload:IntegrationPayloads[IntegrationOperation];deadline:number}
/** Pending Native root and lease IDs are allocated by Original command staging. */
export type PersonalIntegrationLoopCreationDraft=Omit<PersonalIntegrationDraft,'operation'|'objectId'|'expectedRevision'|'payload'>&{operation:'loop.create';objectId:null;expectedRevision:null;payload:Omit<IntegrationPayloads['loop.create'],'lease'>&{lease:Omit<IntegrationPayloads['loop.create']['lease'],'rootId'|'leaseId'>}};
export interface PersonalIntegrationPairingInput {operationId:string;hostId:string;manifest:IntegrationCapabilityManifest;instancePublicKey:string;confirmedInstanceFingerprint:string;workspaceId:string|null;namespaceIds:string[];operations:IntegrationOperation[];receivers:string[];purposes:string[];grantExpiresAt:number;maxCalls:number;maxCostMicros:number}
export interface PersonalIntegrationPairingPrepared {kind:'pairing_prepared';setupId:string;operationId:string;connectionId:string;hostId:string;instanceId:string;state:'proposed';grantExpiresAt:number;fileName:string;file:HostIntegrationPairingFile}
export interface PersonalIntegrationPairingStatus {
 kind:'pairing_status';setupId:string;operationId:string;connectionId:string;hostId:string;instanceId:string;workspaceId:string|null;checkoutId:string;profileId:string;revision:number;
 state:'intent'|'proposed'|'completing'|'active';phase:'imported'|'probe_requested'|'approval_requested'|'profile_approved'|'activation_requested'|'registering'|'active'|null;
 grantExpiresAt:number;originalGrantState:'missing'|'active'|'expired'|'revoked'|'stale';probeExpiresAt:number|null;executionAuthorized:false;fileName:string;file:HostIntegrationPairingFile|null;
 contractVersion:string|null;inviteExpiresAt:number|null;recoveryOf:string|null;renewalOf?:string|null;
 recovery:{fenceId:string;fenceRevision:string;fencedAt:number;reason:'precondition_rejected'|'invite_expired';dispositionDigest:string;replacementSetupId:string|null;inputTemplate:Omit<PersonalIntegrationPairingInput,'operationId'|'grantExpiresAt'>}|null;
}
export interface PersonalIntegrationPairingList {kind:'pairing_list';items:PersonalIntegrationPairingStatus[];next:string|null}
export const OWNER_INTEGRATION_CONTROLS=["task.create","task.append","task.steer","task.cancel","session.bind","session.append","session.steer","session.cancel","plan.create","plan.revise","plan.input","plan.run","plan.pause","plan.resume","plan.cancel","loop.create","loop.reviseGoal","loop.start","loop.stepOnce","loop.renewLease","loop.pause","loop.resume","loop.cancel","loop.reviseBudgets"]as const;
export type PersonalIntegrationControlInput={action:'command.submit';draft:PersonalIntegrationDraft}|{action:'loop.create';draft:PersonalIntegrationLoopCreationDraft};
export interface PersonalIntegrationControlIntent {id:string;revision:number;connectionId:string;operationId:string;operation:IntegrationOperation;objectId:string|null;expectedRevision:string|null;state:'prepared'|'attempted'|'known'|'cancelled';createdAt:number;updatedAt:number;authentication:PersonalIntegrationAuthenticationChallenge|null;authenticationReady:boolean;effectId:string|null;preview:string|null}
export type PersonalIntegrationOwnerRequest=PersonalMemoryOwnerRequest|PersonalA2AOwnerRequest
 |{action:'pairing.prepare';input:PersonalIntegrationPairingInput}
 |{action:'pairing.import';setupId:string;file:unknown}
 |{action:'pairing.disposition.import';setupId:string;file:unknown}
 |{action:'pairing.reprepare';setupId:string;input:PersonalIntegrationPairingInput}
 |{action:'pairing.resume'|'pairing.get';setupId:string}
 |{action:'pairing.list';after:string|null}
 |{action:'auth.prepare';draft:PersonalIntegrationDraft}
 |{action:'auth.renew';draft:PersonalIntegrationDraft}
 |{action:'auth.confirm';challengeId:string;proofRef:string}
 |{action:'command.submit';draft:PersonalIntegrationDraft}
 |{action:'control.prepare';input:PersonalIntegrationControlInput}
 |{action:'control.get'|'control.preview';connectionId:string}
 |{action:'control.execute'|'control.cancel'|'control.authenticate'|'control.renewAuthentication';connectionId:string;id:string;expectedRevision:number}
 |{action:'control.reconcile';connectionId:string;id:string}
 |{action:'operation.list';connectionId:string;after:string|null}
 |{action:'operation.get'|'operation.result';connectionId:string;operationId:string};
export interface PersonalIntegrationOperationRecord {operationId:string;operation:IntegrationOperation;workspaceId:string|null;objectId:string|null;expectedRevision:string|null;deadline:number;contractVersion:string;state:'staged'|'execution_attempted'|'execution_recorded'|'offered'|'unknown'|'settled';effectId:string|null}
export interface PersonalIntegrationAuthenticationChallenge {kind:'authentication_challenge';challengeId:string;operationId:string;operation:IntegrationOperation;spaceId:string;workspaceId:string|null;nativeObjectId:string|null;nativeRevision:string|null;commandInputDigest:string;expiresAt:number}
export type PersonalIntegrationOwnerResult=PersonalMemoryOwnerResult|PersonalA2AOwnerResult|PersonalIntegrationAuthenticationChallenge|PersonalIntegrationPairingPrepared|PersonalIntegrationPairingStatus|PersonalIntegrationPairingList
 |{kind:'control_intent';connectionId:string;intent:PersonalIntegrationControlIntent|null}
 |{kind:'operation_history';connectionId:string;items:PersonalIntegrationOperationRecord[];next:string|null}
 |{kind:'operation_result';operationId:string;receipt:IntegrationReceipt|null}
 |{kind:'authentication_confirmed';challengeId:string;state:'prepared'|'verified'|'consumed';assurance:'webauthn_uv';expiresAt:number}
 |{kind:'operation';operationId:string;effectId:string|null;receipt:{revision:string;deliveryState:'accepted'|'rejected'|'unknown';executionState:IntegrationExecutionState|null;nativeIds:NativeIds;reason:string;receivedAt:number;payloadDigest:string}|null};

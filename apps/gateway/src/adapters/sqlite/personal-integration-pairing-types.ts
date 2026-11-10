import {createPublicKey} from 'node:crypto';
import {closedObject,decimal,HostError,identifier} from '@anyvia/contracts/host';
import {integrationVersionForSchema} from '@anyvia/contracts/integration-history';
import {decodeIntegrationCapabilities,INTEGRATION_CONTRACT_VERSION,integrationAllowsNamespaceTarget,type IntegrationCapabilityManifest,type IntegrationOperation,type IntegrationPairingInvite} from '@anyvia/contracts/integration';
import {integrationDigest,integrationKeyFingerprint,integrationNamespaceIdentities,integrationNamespaceSetDigest} from '@anyvia/contracts/integration-digest';
import type {HostIntegrationPairingProposal} from '@anyvia/contracts/host-integration-pairing';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {IntegrationActor} from '../../modules/personal/ports/integration.js';
import type {PersonalIntegrationScope} from '../../modules/shared/personal-integration-scope.js';
import type {IntegrationProfileSelection} from '../../modules/execution/application/integration-host-directory.js';
import type {PairingCompletionProgress} from './personal-integration-pairing-completion-types.js';
import type {IntegrationPendingProfileApproval} from '../../modules/execution/domain/integration-pending-profile-approval.js';

/** Public directory input copied from the actual Native settings. Identity
 * and placement facts below are derived from ORIGINAL enrolled objects. */
export interface IntegrationPairingInput {
  operationId:string;hostId:string;manifest:IntegrationCapabilityManifest;instancePublicKey:string;confirmedInstanceFingerprint:string;
  workspaceId:string|null;namespaceIds:string[];operations:IntegrationOperation[];receivers:string[];purposes:string[];
  grantExpiresAt:number;maxCalls:number;maxCostMicros:number;
}
export interface IntegrationPairingHostFacts {
  hostId:string;nodeGeneration:string;resourceFence:string;trustProfile:string;hostPublicKey:string;hostFingerprint:string;deviceGeneration:string;authorityId:string;authorityEpoch:string;spaceId:string;
}
/** Retained positive history; grants no permission to the predecessor. */
export interface ApprovedIncompletePredecessor {setupId:string;setupDigest:string;approvalDigest:string;closedAuditDigest:string;pendingProfileApproval?:IntegrationPendingProfileApproval}
export interface IntegrationPairingSetup {
  format:'anyvia.original.integration-pairing-setup/1';id:string;revision:number;operationKey:string;inputDigest:string;expected:PersonalWriteBoundary;
  input:IntegrationPairingInput;host:IntegrationPairingHostFacts;profileId:string;selection:IntegrationProfileSelection;scope:PersonalIntegrationScope;
  state:'intent'|'proposed'|'completing'|'active';grantId:string|null;proposal:HostIntegrationPairingProposal|null;proposalIssuedAt?:number;completion?:PairingCompletionProgress;
  /** Linked new Original authorization; never an edit of the old invitation. */
  recoveryOf?:{setupId:string;dispositionDigest:string};
  renewalOf?:{setupId:string;approvalDigest:string;grantId:string;contextDigest:string};
  approvedIncompleteOf?:ApprovedIncompletePredecessor;
  /** Explicit additional permission; old scope and its unknown reservation stay immutable. */
  successorOf?:{permitId:string;intentDigest:string};
}

export function buildIntegrationPairingSetup(actor:IntegrationActor,input:IntegrationPairingInput,host:IntegrationPairingHostFacts,ids:{id:string;connectionId:string;checkoutId:string;profileId:string},time:number,connectionEpoch='1',approvedRenewal=false):IntegrationPairingSetup{
  closedObject(input,['operationId','hostId','manifest','instancePublicKey','confirmedInstanceFingerprint','workspaceId','namespaceIds','operations','receivers','purposes','grantExpiresAt','maxCalls','maxCostMicros']);
  closedObject(host,['hostId','nodeGeneration','resourceFence','trustProfile','hostPublicKey','hostFingerprint','deviceGeneration','authorityId','authorityEpoch','spaceId']);
  for(const value of [input.operationId,input.hostId,host.hostId,host.trustProfile,host.authorityId,host.spaceId,...Object.values(ids)])identifier(value);
  for(const value of [host.nodeGeneration,host.resourceFence,host.deviceGeneration,host.authorityEpoch])decimal(value);
  decimal(connectionEpoch);if(BigInt(connectionEpoch)<1n)throw new HostError('INVALID_REQUEST');
  const manifest=decodeIntegrationCapabilities(input.manifest),nativeKey=createPublicKey(input.instancePublicKey),hostKey=createPublicKey(host.hostPublicKey);
  if(integrationVersionForSchema(manifest.schemaDigest)!==INTEGRATION_CONTRACT_VERSION)throw new HostError('PROTOCOL_INCOMPATIBLE');
  if(host.hostId!==input.hostId||nativeKey.asymmetricKeyType!=='ed25519'||hostKey.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(nativeKey)!==manifest.instanceFingerprint||input.confirmedInstanceFingerprint!==manifest.instanceFingerprint||integrationKeyFingerprint(hostKey)!==host.hostFingerprint)throw new HostError('TARGET_CHANGED');
  if(!Number.isSafeInteger(input.grantExpiresAt)||input.grantExpiresAt<=time||input.grantExpiresAt>time+90*86400000||!Number.isSafeInteger(input.maxCalls)||input.maxCalls<1||!Number.isSafeInteger(input.maxCostMicros)||input.maxCostMicros<0)throw new HostError('INVALID_REQUEST');
  // Native namespace/recipient/purpose values are opaque protocol tokens,
  // not Anyvia Host object IDs. Preserve their exact bytes and legal domain.
  for(const [values,max]of [[input.operations,128],[input.namespaceIds,128],[input.receivers,32],[input.purposes,32]]as const){if(!Array.isArray(values)||values.length>max||new Set(values).size!==values.length||values.some(value=>typeof value!=='string'||!value||Array.from(value).length>256||/\s/u.test(value)||Array.from(value).some(char=>char.codePointAt(0)!<32)))throw new HostError('INVALID_REQUEST');}
  if(!input.operations.length||!approvedRenewal&&!input.purposes.length||input.operations.some(op=>![...manifest.capabilities.observe,...manifest.capabilities.execute].includes(op)))throw new HostError('CAPABILITY_UNVERIFIED');
  const namespaces=manifest.namespaces.filter(n=>n.ownerSystem==='octodesk'&&input.namespaceIds.includes(n.namespaceId));
  if(namespaces.length!==input.namespaceIds.length)throw new HostError('TARGET_CHANGED');
  const workspaces=input.workspaceId===null?[]:manifest.workspaces.filter(w=>w.id===input.workspaceId);
  if(input.workspaceId===null?(manifest.workspaces.length>0||!namespaces.length||input.receivers.length>0||input.operations.some(op=>!integrationAllowsNamespaceTarget(op))):workspaces.length!==1)throw new HostError('TARGET_CHANGED');
  const namespaceTarget=input.workspaceId===null?{kind:'native_memory_namespace_set' as const,targetId:ids.checkoutId,namespaceSetDigest:integrationNamespaceSetDigest(namespaces)}:undefined;
  const binding={connectionId:ids.connectionId,connectionEpoch,tenantId:actor.scope.tenant,actorId:actor.scope.actor,deviceId:actor.scope.device!,hostId:host.hostId,instanceId:manifest.instanceId,instanceFingerprint:manifest.instanceFingerprint,authorityEpoch:host.authorityEpoch,workspaceIdentities:Object.fromEntries(workspaces.map(w=>[w.id,w.canonicalIdentity])),...(namespaceTarget?{namespaceTarget,namespaceIdentities:integrationNamespaceIdentities(namespaces)}:{})};
  const scope:PersonalIntegrationScope={...(actor.boundedTestAuthorization?{boundedTestAuthorization:structuredClone(actor.boundedTestAuthorization)}:{}),format:'anyvia.personal.integration-scope/1',tenantId:actor.scope.tenant,actorId:actor.scope.actor,deviceId:actor.scope.device!,deviceGeneration:host.deviceGeneration,hostId:host.hostId,hostPublicKey:host.hostPublicKey,hostFingerprint:host.hostFingerprint,instanceId:manifest.instanceId,instancePublicKey:input.instancePublicKey,instanceFingerprint:manifest.instanceFingerprint,connectionId:ids.connectionId,connectionEpoch,authorityEpoch:host.authorityEpoch,personalSpaceId:'unified',executionSpaceId:host.spaceId,operations:structuredClone(input.operations),workspaces,namespaces,receivers:structuredClone(input.receivers),purposes:structuredClone(input.purposes),...(namespaceTarget?{namespaceTarget}:{}),expected:structuredClone(actor.ownerBoundary),activatedStrongAuthAt:actor.strongAuthAt,independentWorkExpiresAt:input.grantExpiresAt};
  const operationKey=integrationDigest([actor.scope.tenant,actor.scope.actor,actor.scope.device,input.operationId]);
  return{format:'anyvia.original.integration-pairing-setup/1',id:ids.id,revision:1,operationKey,inputDigest:integrationDigest(input),expected:structuredClone(actor.ownerBoundary),input:structuredClone(input),host:structuredClone(host),profileId:ids.profileId,selection:{binding,connectorRevision:manifest.providerBuild,checkoutId:ids.checkoutId,spaceId:host.spaceId,workspaceId:input.workspaceId},scope,state:'intent',grantId:null,proposal:null};
}
export function integrationPairingInviteBody(value:IntegrationPairingSetup,grantId:string,issuer:{kid:string;publicKey:string;fingerprint:string},strongAuthRef:string,time:number):Omit<IntegrationPairingInvite,'gatewayProof'|'hostProof'>{
  const s=value.scope,m=value.input.manifest;
  return{format:'anyvia.integration.pairing/1',contractVersion:m.contractVersion,schemaDigest:m.schemaDigest,fixturesDigest:m.fixturesDigest,inviteId:value.id,connectionId:s.connectionId,connectionEpoch:s.connectionEpoch,tenantId:s.tenantId,actorId:s.actorId,deviceId:s.deviceId,hostId:s.hostId,hostPublicKey:s.hostPublicKey,hostFingerprint:s.hostFingerprint,gatewayIssuers:[issuer],grantRef:grantId,authorityEpoch:s.authorityEpoch,octodeskInstanceId:s.instanceId,instanceFingerprint:s.instanceFingerprint,workspaces:structuredClone(s.workspaces),namespaces:structuredClone(s.namespaces),...(s.namespaceTarget?{namespaceTarget:structuredClone(s.namespaceTarget)}:{}),operations:structuredClone(s.operations),receivers:structuredClone(s.receivers),purposes:structuredClone(s.purposes),maxGrantExpiresAt:value.input.grantExpiresAt,expiresAt:Math.min(time+600000,value.input.grantExpiresAt),nonce:value.id,strongAuthRef};
}

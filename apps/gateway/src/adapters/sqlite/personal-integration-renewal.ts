import {HostError,closedObject} from '@anyvia/contracts/host';
import {decodeIntegrationCapabilities,type IntegrationCapabilityManifest} from '@anyvia/contracts/integration';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {IntegrationPairingInput,IntegrationPairingSetup} from './personal-integration-pairing-types.js';
import type {DispatchBudget,DispatchGrant} from './personal-dispatch.js';
import type {IntegrationConnectionReference} from '../../modules/personal/ports/integration.js';

export function pairingConnectionReference(v:IntegrationPairingSetup):IntegrationConnectionReference{
  const p=v.completion,s=v.scope;if(!p||!v.grantId)throw new HostError('CAPABILITY_UNVERIFIED');
  return{connectionId:s.connectionId,connectionEpoch:s.connectionEpoch,tenantId:s.tenantId,actorId:s.actorId,deviceId:s.deviceId,hostId:s.hostId,instanceId:s.instanceId,authorityEpoch:s.authorityEpoch,personalSpaceId:s.personalSpaceId,...(s.namespaceTarget?{namespaceTarget:structuredClone(s.namespaceTarget)}:{}),approval:structuredClone(p.file.approval),manifest:structuredClone(p.manifest??v.input.manifest),execution:{nodeId:s.hostId,instanceId:s.instanceId,checkoutId:v.selection.checkoutId,spaceId:v.selection.spaceId,profileId:v.profileId},state:'active',originalScopeRef:v.grantId};
}

export interface NativeConnectionRenewalContext {connectionId:string;previousApprovalDigest:string;previousInviteId:string;previousGrantRef:string;publicManifest:IntegrationCapabilityManifest;expiresAt:number}
export function renewalContext(input:unknown,parent:IntegrationPairingSetup,time:number):NativeConnectionRenewalContext{
  const r=closedObject(structuredClone(input),['connectionId','previousApprovalDigest','previousInviteId','previousGrantRef','publicManifest','expiresAt']),a=parent.completion?.file.approval,m=decodeIntegrationCapabilities(typeof r.publicManifest==='string'?JSON.parse(r.publicManifest):r.publicManifest);
  // Native local review digests are bare hex; SDK digests have a domain
  // prefix. Normalize this public context boundary, retaining the original
  // context bytes and Native's local confirmation binding unchanged.
  const digest=typeof r.previousApprovalDigest==='string'&&/^[a-f0-9]{64}$/.test(r.previousApprovalDigest)?'sha256:'+r.previousApprovalDigest:r.previousApprovalDigest;
  if(!a||r.connectionId!==parent.scope.connectionId||digest!==integrationDigest(a)||r.previousInviteId!==a.inviteId||r.previousGrantRef!==parent.grantId||!Number.isSafeInteger(r.expiresAt)||Number(r.expiresAt)<=time||Number(r.expiresAt)>time+600000||m.instanceId!==parent.scope.instanceId||m.instanceFingerprint!==parent.scope.instanceFingerprint||m.contractVersion!==a.contractVersion||m.schemaDigest!==a.schemaDigest||m.fixturesDigest!==a.fixturesDigest||a.workspaces.some(w=>integrationDigest(m.workspaces.find(x=>x.id===w.id)??null)!==integrationDigest(w)))throw new HostError('TARGET_CHANGED');
  return{...r,publicManifest:m}as unknown as NativeConnectionRenewalContext;
}

/** Renewal is deliberately limited to the existing single-workspace scope.
 * The Native decision, including its narrowing, is the scope ceiling. */
export function approvedRenewalScope(parent:IntegrationPairingSetup,grant:DispatchGrant):Omit<IntegrationPairingInput,'operationId'|'grantExpiresAt'|'maxCalls'|'maxCostMicros'>{
  const p=parent.completion,a=p?.file.approval;
  if(parent.state!=='active'||p?.phase!=='active'||!a||!parent.grantId||grant.id!==parent.grantId||!grant.active||integrationDigest(grant.integrationScope)!==integrationDigest(parent.scope)||!parent.selection.workspaceId||a.workspaces.length!==1||a.namespaces.length||a.purposes.length||a.operations.some(x=>!['connection.probe','connection.health','connection.discovery','connection.modelRoute','operation.get','task.get','task.list','usage.get','task.create','task.cancel'].includes(x))||a.workspaces[0]!.id!==parent.selection.workspaceId||integrationDigest(a.workspaces)!==integrationDigest(parent.scope.workspaces)||a.receivers.some(x=>!parent.input.receivers.includes(x)))throw new HostError('AUTH_REVOKED');
  return{hostId:parent.input.hostId,manifest:structuredClone(p.manifest??parent.input.manifest),instancePublicKey:parent.input.instancePublicKey,confirmedInstanceFingerprint:parent.input.confirmedInstanceFingerprint,workspaceId:parent.selection.workspaceId,namespaceIds:[],operations:structuredClone(a.operations),receivers:structuredClone(a.receivers),purposes:structuredClone(a.purposes)};
}
export function approvedRenewalInput(parent:IntegrationPairingSetup,grant:DispatchGrant,budget:DispatchBudget):Omit<IntegrationPairingInput,'operationId'|'grantExpiresAt'>{
  const scope=approvedRenewalScope(parent,grant);
  if(Object.values(budget).some(x=>!Number.isSafeInteger(x)||x<0))throw new HostError('RESTORE_QUARANTINED');
  const maxCalls=grant.maxCalls-budget.callsReserved-budget.callsSettled,maxCostMicros=grant.maxCostMicros-budget.costReservedMicros-budget.costSettledMicros;
  if(budget.callsReserved||budget.costReservedMicros)throw new HostError('DELIVERY_UNKNOWN');
  if(maxCalls<1||maxCostMicros<0)throw new HostError('CAPACITY_EXHAUSTED');
  return{...scope,maxCalls,maxCostMicros};
}

export function assertApprovedRenewal(parent:IntegrationPairingSetup,child:IntegrationPairingSetup,verifiedRecovery?:IntegrationPairingSetup['recoveryOf']):void{
  const a=parent.completion?.file.approval,r=child.renewalOf;
  if(!a||!r||r.setupId!==parent.id||r.approvalDigest!==integrationDigest(a)||r.grantId!==parent.grantId||parent.state!=='active'||parent.completion?.phase!=='active'||!!child.recoveryOf!==!!verifiedRecovery||child.recoveryOf&&integrationDigest(child.recoveryOf)!==integrationDigest(verifiedRecovery)||child.id===parent.id||integrationDigest(child.host)!==integrationDigest(parent.host)||child.profileId!==parent.profileId||child.selection.checkoutId!==parent.selection.checkoutId||integrationDigest(child.selection.binding)!==integrationDigest(parent.selection.binding))throw new HostError('TARGET_CHANGED');
  for(const key of ['operations','workspaces','namespaces','receivers','purposes']as const)if(integrationDigest(child.scope[key])!==integrationDigest(a[key]))throw new HostError('AUTH_REVOKED');
  for(const key of ['tenantId','actorId','deviceId','deviceGeneration','connectionId','connectionEpoch','hostId','hostPublicKey','hostFingerprint','instanceId','instancePublicKey','instanceFingerprint','authorityEpoch','personalSpaceId','executionSpaceId']as const)if(child.scope[key]!==parent.scope[key])throw new HostError('TARGET_CHANGED');
}

import {createPublicKey} from 'node:crypto';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {verifyIntegrationMemoryAuthorityReceipt,type IntegrationMemoryAuthorityReceipt} from '@anyvia/contracts/integration-memory-authority';
import {assertIntegrationMemoryReceiver,type IntegrationMemoryReceiverRegistration} from '@anyvia/contracts/integration-memory-lifecycle';
import type {PersonalIntegrationScope} from '../../modules/shared/personal-integration-scope.js';
import type {IntegrationConnectionReference} from '../../modules/personal/ports/integration.js';

const equal=(a:unknown,b:unknown)=>integrationDigest(a)===integrationDigest(b);
/** Historical Native r3 fact explicitly approved by the strong Owner, never
 * a fresh SourceUse permission. A's receiver comes from Native's original
 * policy; B's pairing bounds the transport and source namespaces. Actual use
 * must additionally query current Native policy and original DataAccess. */
export function assertOriginalAuthorityReceiver(c:IntegrationConnectionReference,scope:PersonalIntegrationScope,input:IntegrationMemoryReceiverRegistration,proof:IntegrationMemoryAuthorityReceipt,time:number):IntegrationMemoryReceiverRegistration {
  const receipt=verifyIntegrationMemoryAuthorityReceipt(proof,{instanceId:c.instanceId,instanceFingerprint:c.manifest.instanceFingerprint,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,sourceAuthorityId:proof.registration.issuerAuthorityId},createPublicKey(c.approval.publicKey)),registration=receipt.registration,receiver=assertIntegrationMemoryReceiver(input,time);
  if(receipt.state!=='active'||!scope.operations.includes('memory.sourceAuthorityGet')||!c.approval.operations.includes('memory.sourceAuthorityGet')||!registration.receiverRegistrations.some(value=>equal(value,receiver))||registration.sourceNamespaces.some(namespace=>namespace.ownerSystem!=='anyvia'||!scope.namespaces.some(value=>equal(value,namespace))||!c.approval.namespaces.some(value=>equal(value,namespace)))||registration.purposes.some(purpose=>!scope.purposes.includes(purpose)||!c.approval.purposes.includes(purpose))||receiver.purposes.some(purpose=>!registration.purposes.includes(purpose))||!receiver.uses.some(use=>registration.uses.includes(use)))throw new HostError('AUTH_REVOKED');
  if((receiver.subject.kind==='native'||receiver.subject.kind==='native_memory')&&(receiver.subject.instanceId!==c.instanceId||receiver.subject.instanceFingerprint!==c.manifest.instanceFingerprint||receiver.subject.instanceFingerprint!==c.approval.instanceFingerprint))throw new HostError('TARGET_CHANGED');
  if(receiver.binding.kind==='native_host'&&(receiver.binding.hostId!==c.hostId||receiver.binding.connectionId!==c.connectionId||receiver.binding.connectionEpoch!==c.connectionEpoch||receiver.binding.deviceId!==c.deviceId||receiver.binding.hostPublicKeyFingerprint!==c.approval.hostFingerprint))throw new HostError('TARGET_CHANGED');
  return receiver;
}

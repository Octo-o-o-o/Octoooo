import { createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { canonicalHost, HostError } from './host.js';
import {integrationDigest,integrationContentDigest,integrationKeyFingerprint,integrationNamespaceSetDigest} from './integration-canonical.js';
import {integrationAllowsNamespaceTarget} from './integration-domain.js';
export {integrationOpaqueToken,integrationDigest,integrationContentDigest,integrationKeyFingerprint,integrationNamespaceIdentities,integrationNamespaceSetDigest} from './integration-canonical.js';
import { decodeHost2Ticket,decodeIntegrationReceipt, decodeIntegrationPairingApproval, decodeIntegrationPairingInvite, type IntegrationRecoveryStatus, type IntegrationScheduleFence, type IntegrationPairingApproval, type IntegrationPairingInvite, type Host2ExecutionTicket, type IntegrationCommand, type MemoryPacket,type IntegrationReceipt } from './integration.js';

/** Stable receipt identity survives authorized content erasure/minimal queries.
 * Native signatures still cover the whole response; visible result bytes must
 * match their retained source digest. */
export function integrationReceiptDigest(receipt:IntegrationReceipt):string{
  decodeIntegrationReceipt(receipt);
  if(receipt.result!==null&&integrationDigest(receipt.result)!==receipt.resultDigest)throw new HostError('RECEIPT_CONFLICT');
  const {result:_result,reason:_reason,...identity}=receipt;void _result;void _reason;return integrationDigest(identity);
}
export function integrationMinimalReceipt(receipt:IntegrationReceipt):IntegrationReceipt{integrationReceiptDigest(receipt);return{...structuredClone(receipt),result:null,reason:''};}
export function integrationScheduleFenceDigest(value: IntegrationScheduleFence): string {
  if (value.from === value.to || BigInt(value.nextEpoch) !== BigInt(value.previousEpoch) + 1n || new Set(value.unresolvedOperationIds).size !== value.unresolvedOperationIds.length || !Number.isSafeInteger(value.scheduledThrough) || value.scheduledThrough < 0) throw new HostError('INVALID_REQUEST');
  return integrationDigest(Object.fromEntries(['scheduleId','transferId','from','to','previousEpoch','nextEpoch','scheduledThrough','eventWatermark','watermark','sourceRevision','unresolvedOperationIds'].map(k => [k, value[k as keyof IntegrationScheduleFence]])));
}
export function integrationScheduleRegistryDigest(value: IntegrationScheduleFence, fenceReceiptDigest: string): string {
  if (value.unresolvedOperationIds.length || integrationScheduleFenceDigest(value) !== fenceReceiptDigest) throw new HostError('DELIVERY_UNKNOWN');
  return integrationDigest({ format: 'anyvia.schedule.transfer-registry/1', fence: value, fenceReceiptDigest });
}
export function integrationPairingScopeDigest(value: Pick<IntegrationPairingApproval, 'operations' | 'workspaces' | 'namespaces' | 'receivers' | 'purposes'>): string {
  return integrationDigest(Object.fromEntries(['operations','workspaces','namespaces','receivers','purposes'].map(k => [k, value[k as keyof typeof value]])));
}
export function integrationPairingBindingDigest(value: Omit<IntegrationPairingApproval, 'proof' | 'bindingDigest'>): string {
  return integrationDigest(Object.fromEntries(['inviteDigest','connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','instanceFingerprint','hostFingerprint','credentialId','grantRef','grantExpiresAt','scopeDigest'].map(k => [k, value[k as keyof typeof value]])));
}
export function signIntegrationPairingInvite(input: Omit<IntegrationPairingInvite, 'gatewayProof' | 'hostProof'>, gatewayKey: KeyObject, hostKey: KeyObject): IntegrationPairingInvite {
  const bytes = Buffer.from(canonicalHost(input));
  return decodeIntegrationPairingInvite({ ...input, gatewayProof: sign(null, bytes, gatewayKey).toString('base64url'), hostProof: sign(null, bytes, hostKey).toString('base64url') });
}
export function verifyIntegrationPairingInvite(input: unknown, gatewayKeys: ReadonlyMap<string, KeyObject>, hostKey: KeyObject, now: number): IntegrationPairingInvite {
  const invite = decodeIntegrationPairingInvite(input), { gatewayProof, hostProof, ...body } = invite;
  const bytes = Buffer.from(canonicalHost(body));
  if (invite.expiresAt <= now || invite.maxGrantExpiresAt <= now || hostKey.asymmetricKeyType !== 'ed25519' || integrationKeyFingerprint(hostKey) !== invite.hostFingerprint || integrationKeyFingerprint(createPublicKey(invite.hostPublicKey)) !== invite.hostFingerprint || !verify(null, bytes, hostKey, Buffer.from(hostProof, 'base64url'))) throw new HostError('AUTH_REVOKED');
  let signed = false;
  if (!invite.gatewayIssuers.length) throw new HostError('AUTH_REVOKED');
  for (const issuer of invite.gatewayIssuers) {
    const key = gatewayKeys.get(issuer.kid);
    if (!key || key.asymmetricKeyType !== 'ed25519' || integrationKeyFingerprint(key) !== issuer.fingerprint || integrationKeyFingerprint(createPublicKey(issuer.publicKey)) !== issuer.fingerprint) throw new HostError('AUTH_REVOKED');
    signed ||= verify(null, bytes, key, Buffer.from(gatewayProof, 'base64url'));
  }
  if (!signed) throw new HostError('AUTH_REVOKED');
  if(invite.namespaceTarget&&(invite.workspaces.length||invite.namespaceTarget.namespaceSetDigest!==integrationNamespaceSetDigest(invite.namespaces.filter(n=>n.ownerSystem==='octodesk'))||invite.operations.some(op=>!integrationAllowsNamespaceTarget(op))))throw new HostError('AUTH_REVOKED');
  return invite;
}
export function signIntegrationPairingApproval(input: Omit<IntegrationPairingApproval, 'proof' | 'scopeDigest' | 'bindingDigest'>, instanceKey: KeyObject): IntegrationPairingApproval {
  const body = { ...input, scopeDigest: integrationPairingScopeDigest(input) }, value = { ...body, bindingDigest: integrationPairingBindingDigest(body) };
  return decodeIntegrationPairingApproval({ ...value, proof: sign(null, Buffer.from(canonicalHost(value)), instanceKey).toString('base64url') });
}
/** A signed native approval is evidence only. Callers must revalidate the live original Personal grant. */
export function verifyIntegrationPairingApproval(input: unknown, originalInvite: IntegrationPairingInvite, pinnedInstanceKey: KeyObject, originalGrantExpiresAt: number, now: number): IntegrationPairingApproval {
  const approval = decodeIntegrationPairingApproval(input), invite = decodeIntegrationPairingInvite(originalInvite), { proof, ...body } = approval;
  if (pinnedInstanceKey.asymmetricKeyType !== 'ed25519' || integrationKeyFingerprint(pinnedInstanceKey) !== invite.instanceFingerprint || integrationKeyFingerprint(createPublicKey(approval.publicKey)) !== invite.instanceFingerprint || !verify(null, Buffer.from(canonicalHost(body)), pinnedInstanceKey, Buffer.from(proof, 'base64url'))) throw new HostError('AUTH_REVOKED');
  for (const key of ['contractVersion','schemaDigest','fixturesDigest','inviteId','connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','instanceFingerprint','hostFingerprint','grantRef'] as const) if (approval[key] !== invite[key]) throw new HostError('TARGET_CHANGED');
  if (approval.inviteDigest !== integrationDigest(invite) || approval.scopeDigest !== integrationPairingScopeDigest(approval) || approval.bindingDigest !== integrationPairingBindingDigest(approval) || approval.approvedAt > now + 2000 || approval.approvedAt >= invite.expiresAt || approval.grantExpiresAt <= now || approval.grantExpiresAt <= approval.approvedAt || approval.grantExpiresAt > Math.min(invite.maxGrantExpiresAt, originalGrantExpiresAt)) throw new HostError('AUTH_REVOKED');
  for (const key of ['operations','workspaces','namespaces','receivers','purposes'] as const) {
    const requested = new Set(invite[key].map(v => canonicalHost(v))), granted = approval[key].map(v => canonicalHost(v));
    if (new Set(granted).size !== granted.length || granted.some(value => !requested.has(value))) throw new HostError('AUTH_REVOKED');
  }
  if(invite.namespaceTarget&&(approval.workspaces.length||integrationNamespaceSetDigest(approval.namespaces.filter(n=>n.ownerSystem==='octodesk'))!==invite.namespaceTarget.namespaceSetDigest))throw new HostError('TARGET_CHANGED');
  if (!approval.operations.length) throw new HostError('AUTH_REVOKED'); return approval;
}
export function integrationBindingDigest(command: IntegrationCommand): string {
  return integrationDigest(Object.fromEntries(['protocolVersion','contractVersion','schemaDigest','tenantId','actorId','deviceId','hostId','octodeskInstanceId','connectionId','connectionEpoch','workspaceId','objectId','expectedRevision','authorityEpoch','grantRef'].map(name => [name, command[name as keyof IntegrationCommand]])));
}
export function memoryPacketDigest(packet: MemoryPacket): string { const { contentDigest: _digest, ...value } = packet; void _digest; return integrationDigest(value); }
/** Only validates a fresh, authenticated command's evidence shape and age. The
 * producer must read the real recovery and namespace authorities on each poll. */
export function assertIntegrationRecoveryStatus(value:IntegrationRecoveryStatus,now:number):void{
  const fresh=(at:number)=>Number.isSafeInteger(at)&&at<=now+2000&&at>now-60000;
  if(value.recovery.complete!==true||!fresh(value.recovery.observedAt)||new Set(value.namespaceWatermarks.map(w=>canonicalHost(w.namespace))).size!==value.namespaceWatermarks.length||value.namespaceWatermarks.some(w=>!fresh(w.observedAt)))throw new HostError('RESTORE_QUARANTINED');
}
export function assertMemoryPacketWatermarks(packet:MemoryPacket,status:IntegrationRecoveryStatus,now:number):void{
  assertMemoryPacket(packet,now);assertIntegrationRecoveryStatus(status,now);
  for(const record of packet.records){const head=status.namespaceWatermarks.find(w=>canonicalHost(w.namespace)===canonicalHost(record.namespace));if(!head||head.deletionEpoch!==record.deletionEpoch)throw new HostError('AUTH_REVOKED');}
}
export function assertMemoryPacket(packet: MemoryPacket, now: number): void {
  const recordIdentity = (r: MemoryPacket['records'][number]) => canonicalHost([r.ownerSystem, r.namespace.namespaceId, r.recordId, r.revision]);
  const entryIdentity = (e: MemoryPacket['entries'][number]) => canonicalHost([e.ownerSystem, e.namespaceId, e.recordId, e.revision]);
  if (packet.contentDigest !== memoryPacketDigest(packet) || packet.expiresAt <= now || packet.records.length !== packet.entries.length || new Set(packet.records.map(recordIdentity)).size !== packet.records.length || new Set(packet.entries.map(entryIdentity)).size !== packet.entries.length) throw new HostError('AUTH_REVOKED');
  for (const record of packet.records) {
    const entry = packet.entries.find(e => entryIdentity(e) === recordIdentity(record));
    const opaque=(value:unknown)=>typeof value==='string'&&value.length>0&&value.length<=256&&!/\s/.test(value)&&[...value].every(character=>character.charCodeAt(0)>31);
    if(!entry||!opaque(entry.deliveryId)||!opaque(entry.authorizationRef)||record.ownerSystem==='anyvia'&&!opaque(entry.sourceAccessRef)||record.ownerSystem==='octodesk'&&entry.sourceAccessRef!==null)throw new HostError('AUTH_REVOKED');
    if (record.ownerSystem !== record.namespace.ownerSystem || !entry || !entry.allowHostTransfer || !entry.allowModelSend || entry.contentDigest !== record.contentDigest || integrationContentDigest(entry.content) !== entry.contentDigest || record.expiresAt < packet.expiresAt || record.recipient !== packet.recipient || record.purpose !== packet.purpose || record.processingLocation !== packet.processingLocation || BigInt(record.deletionEpoch) > BigInt(packet.deletionEpoch)) throw new HostError('AUTH_REVOKED');
  }
}
/** Transport request IDs, deadlines, and trace IDs never create a new business operation. */
export function integrationPayloadDigest(command: Pick<IntegrationCommand, 'operation' | 'payload' | 'objectId' | 'workspaceId' | 'tenantId' | 'actorId' | 'deviceId' | 'hostId' | 'octodeskInstanceId' | 'connectionId' | 'connectionEpoch' | 'authorityEpoch' | 'expectedRevision' | 'grantRef'>): string {
  return integrationDigest({ operation: command.operation, payload: command.payload, objectId: command.objectId, workspaceId: command.workspaceId, tenantId: command.tenantId, actorId: command.actorId, deviceId: command.deviceId, hostId: command.hostId, octodeskInstanceId: command.octodeskInstanceId, connectionId: command.connectionId, connectionEpoch: command.connectionEpoch, authorityEpoch: command.authorityEpoch, expectedRevision: command.expectedRevision, grantRef: command.grantRef });
}
export function assertIntegrationDigest(command: IntegrationCommand): void { if (integrationPayloadDigest(command) !== command.payloadDigest) throw new HostError('IDEMPOTENCY_CONFLICT'); }
/** Golden capability fixture carries this digest; omit that one self-reference from its digest domain. */
export function integrationFixturesDigest(fixtures: Record<string, unknown>): string {
  const copy = structuredClone(fixtures);
  const golden = copy['golden.json'] as { capabilities?: { fixturesDigest: string } } | undefined;
  if (golden?.capabilities) golden.capabilities.fixturesDigest = 'SELF_REFERENCE_EXCLUDED';
  return integrationDigest(copy);
}
export function signHost2Ticket(ticket: Host2ExecutionTicket, kid: string, key: KeyObject): string {
  decodeHost2Ticket(ticket);
  const payload = Buffer.from(canonicalHost({ kid, ticket })).toString('base64url');
  return payload + '.' + sign(null, Buffer.from(payload), key).toString('base64url');
}
/** Binding check after normal ticket signature verification, against the
 * Native ORIGINAL accepted invitation. It grants no ACL/consent itself. */
export function assertIntegrationNamespaceTicket(ticket:Host2ExecutionTicket,originalInvite:IntegrationPairingInvite):void{
  const t=decodeHost2Ticket(ticket),invite=decodeIntegrationPairingInvite(originalInvite);
  if(t.workspaceId!==null||!t.namespaceTarget||!invite.namespaceTarget||canonicalHost(t.namespaceTarget)!==canonicalHost(invite.namespaceTarget)||invite.namespaceTarget.namespaceSetDigest!==integrationNamespaceSetDigest(invite.namespaces.filter(n=>n.ownerSystem==='octodesk')))throw new HostError('TARGET_CHANGED');
  for(const key of ['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','authorityEpoch'] as const)if(t[key]!==invite[key])throw new HostError('TARGET_CHANGED');
}
export function verifyHost2Ticket(signed: string, keys: ReadonlyMap<string, KeyObject>): Host2ExecutionTicket {
  if (signed.length > 16384) throw new HostError('INVALID_REQUEST');
  const [payload, signature, extra] = signed.split('.');
  if (!payload || !signature || extra !== undefined) throw new HostError('AUTH_REVOKED');
  const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { kid: string; ticket: unknown };
  const key = keys.get(value.kid);
  if (!key || !verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64url'))) throw new HostError('AUTH_REVOKED');
  return decodeHost2Ticket(value.ticket);
}

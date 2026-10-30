import {decodeIntegrationStrongPoll,decodeIntegrationStrongResponse,type IntegrationStrongPoll,type IntegrationStrongResponse} from '@anyvia/contracts/integration-strong-auth';
import {assertNativeStrongBinding,verifyNativeStrongPage,verifyNativeStrongAck} from './integration-strong-transport.js';
import { createConnection, type Socket } from 'node:net';
import { createPrivateKey, createPublicKey, randomUUID, sign, verify, createHash, type KeyObject } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { isAbsolute } from 'node:path';
import { canonicalHost, HostError, parseHostBytes,decimal } from '@anyvia/contracts/host';
import { INTEGRATION_CONTRACT_VERSION,decodeIntegrationCapabilities, decodeIntegrationCommand, decodeIntegrationReceipt, decodeIntegrationEvent, decodeIntegrationSnapshot, decodeIntegrationIpcResponse, requiredIntegrationExtensions, type IntegrationCapabilityManifest, type IntegrationCommand, type IntegrationReceipt, type IntegrationIpcRequest } from '@anyvia/contracts/integration';
import { assertIntegrationDigest,integrationDigest,integrationNamespaceIdentities } from '@anyvia/contracts/integration-digest';
import {decodeIntegrationHistoryReceipt,integrationHistoryMinimalReceipt,integrationVersionForSchema,type IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import type { IntegrationConnector, IntegrationConnectionBinding, IntegrationOperationHandle } from '@anyvia/connector-api/integration';
import {readHostFile} from './private-file.js';
import {decodeIntegrationMemoryPrivateResponse,type IntegrationMemoryPrivatePoll,type IntegrationMemoryPrivateResponse} from '@anyvia/contracts/integration-memory-private-exchange';
import {assertNativePrivateSourcePoll,assertNativePrivateSourceResponse,verifyNativePrivateSourcePage,verifyNativePrivateSourceAck} from './integration-private-source-transport.js';
import {receiptConflict,withReceiptConflictReason} from './integration-receipt-conflict.js';

export interface OctoDeskHostConfiguration {
  provider: 'octodesk'; instance_id: string; connector_revision: string; checkout_id: string; runtime_home: string;
  control_scope: { tenant_id: string }; endpoint: string; credentialFile: string; instancePublicKeyFile: string;
  binding: IntegrationConnectionBinding; schemaDigest: string; fixturesDigest: string;
}
interface Credential { format: 'anyvia.integration.credential/1'; credentialId: string; privateKey: string; expiresAt: number; connectionEpoch: string; connectionId: string; hostId: string }
function pinnedBytes(path: string, secret: boolean): Buffer {
  return readHostFile(path,secret,65536);
}
/** TypeScript's void callback accepts async functions. Runtime admission must
 * finish on this stack before any protected socket write, with no return. */
function synchronousFinalCheck(check:()=>void):void {
  if(Object.prototype.toString.call(check)==='[object AsyncFunction]')throw new HostError('AUTH_REVOKED');
  const outcome:unknown=check();
  if(outcome!==undefined){
    // Observe a rejected genuine Promise from a malformed internal callback;
    // never await it, invoke an arbitrary thenable or continue the write.
    if(outcome instanceof Promise)void outcome.catch(()=>{});
    throw new HostError('AUTH_REVOKED');
  }
}
/** New scoped integration principal; no human-cli token, provider DB or model credential is read. */
export class OctoDeskIntegrationConnector implements IntegrationConnector {
  readonly id: string;
  readonly binding: IntegrationConnectionBinding;
  private readonly key: KeyObject;
  private readonly peerKey: KeyObject;
  private readonly credential: Credential;
  private readonly sockets = new Set<Socket>();
  private stopped = false;
  constructor(readonly config: OctoDeskHostConfiguration, private readonly now: () => number = Date.now,private readonly queryFinalCheck?:()=>void) {
    this.id = config.instance_id; this.binding = Object.freeze(structuredClone(config.binding));
    Object.freeze(this.binding.workspaceIdentities);if(this.binding.namespaceIdentities)Object.freeze(this.binding.namespaceIdentities);if(this.binding.namespaceTarget)Object.freeze(this.binding.namespaceTarget);
    if (config.provider !== 'octodesk' || config.control_scope.tenant_id !== this.binding.tenantId || config.instance_id !== this.binding.instanceId) throw new HostError('TARGET_CHANGED');
    if(this.binding.namespaceTarget&&(this.binding.namespaceTarget.kind!=='native_memory_namespace_set'||this.binding.namespaceTarget.targetId!==config.checkout_id||Object.keys(this.binding.workspaceIdentities).length||!this.binding.namespaceIdentities||integrationDigest(this.binding.namespaceIdentities)!==this.binding.namespaceTarget.namespaceSetDigest)||!this.binding.namespaceTarget&&this.binding.namespaceIdentities)throw new HostError('TARGET_CHANGED');
    if (process.platform === 'win32') { if (!/^\\\\\.\\pipe\\[A-Za-z0-9_.-]+$/.test(config.endpoint)) throw new HostError('INVALID_REQUEST'); }
    else { if (!isAbsolute(config.endpoint)) throw new HostError('INVALID_REQUEST'); const s = lstatSync(config.endpoint); if (!s.isSocket() || s.isSymbolicLink() || s.uid !== process.getuid?.() || s.mode & 0o077 || realpathSync(config.endpoint) !== config.endpoint) throw new HostError('AUTH_REVOKED'); }
    this.credential = JSON.parse(pinnedBytes(config.credentialFile, true).toString('utf8')) as Credential;
    const c = this.credential;
    if (c.format !== 'anyvia.integration.credential/1' || c.connectionEpoch !== this.binding.connectionEpoch || c.connectionId !== this.binding.connectionId || c.hostId !== this.binding.hostId || !Number.isSafeInteger(c.expiresAt)||c.expiresAt<=0) throw new HostError('AUTH_REVOKED');
    this.key = createPrivateKey(c.privateKey); this.peerKey = createPublicKey(pinnedBytes(config.instancePublicKeyFile, false));
    const fingerprint = 'sha256:' + createHash('sha256').update(this.peerKey.export({ format: 'der', type: 'spki' })).digest('hex');
    if (this.key.asymmetricKeyType !== 'ed25519' || this.peerKey.asymmetricKeyType !== 'ed25519' || fingerprint !== this.binding.instanceFingerprint) throw new HostError('TARGET_CHANGED');
  }
  private open(cleanup=false): Promise<Socket> {
    if (this.stopped || !cleanup&&this.credential.expiresAt <= this.now()) return Promise.reject(new HostError('AUTH_REVOKED'));
    return new Promise((resolve, reject) => {
      const socket = createConnection(this.config.endpoint); this.sockets.add(socket);
      socket.setTimeout(10000, () => socket.destroy(new HostError('NODE_UNAVAILABLE')));
      socket.once('close', () => {this.sockets.delete(socket);reject(new HostError('AUTH_REVOKED'));});
      socket.once('error', reject); socket.once('connect', () => { socket.off('error', reject); socket.on('error', () => { /* Per-exchange listener rejects; idle socket is discarded. */ }); resolve(socket); });
    });
  }
  private exchange(socket: Socket, method: IntegrationIpcRequest['method'], body: unknown, finalCheck: () => void = () => {}, keepOpen = false): Promise<unknown> {
    const unsigned = { protocol: 'anyvia.integration.ipc/1' as const, profile: 'anyvia-integration' as const, requestId: randomUUID(), credentialId: this.credential.credentialId, nonce: randomUUID(), issuedAt: this.now(), method, body };
    const wire = Buffer.from(canonicalHost({ ...unsigned, proof: sign(null, Buffer.from(canonicalHost(unsigned)), this.key).toString('base64url') }) + '\n');
    if (wire.length > 1048576) { socket.destroy(); return Promise.reject(new HostError('CAPACITY_EXHAUSTED')); }
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = []; let size = 0, settled = false;
      const cleanup = () => { socket.off('error', fail); socket.off('end', fail); socket.off('close', fail); socket.off('data', onData); };
      const fail = () => { if (!settled) { settled = true; cleanup(); reject(new HostError('DELIVERY_UNKNOWN')); } socket.destroy(); };
      socket.once('error', fail); socket.once('end', fail); socket.once('close', fail);
      const onData = (chunk: Buffer) => {
        if (settled) return; size += chunk.length; if (size > 1048576) return fail(); chunks.push(chunk);
        const all = Buffer.concat(chunks); const end = all.indexOf(10); if (end < 0) return;
        try {
          if (end !== all.length - 1) throw new HostError('INVALID_REQUEST');
          const response = decodeIntegrationIpcResponse(parseHostBytes(all.subarray(0, end)));
          const { proof, ...signed } = response;
          if (response.requestId !== unsigned.requestId || response.requestNonce !== unsigned.nonce || !verify(null, Buffer.from(canonicalHost(signed)), this.peerKey, Buffer.from(proof, 'base64url'))) throw new HostError('AUTH_REVOKED');
          if (response.error) throw new HostError(response.error.code === 'IDEMPOTENCY_CONFLICT' ? 'IDEMPOTENCY_CONFLICT' : 'DELIVERY_UNKNOWN');
          settled = true; cleanup(); resolve(response.result); if (!keepOpen) socket.destroy();
        } catch (e) { settled = true; cleanup(); reject(e); socket.destroy(); }
      };
      socket.on('data', onData);
      try {
        if (this.stopped || method!=='queryOperation'&&this.credential.expiresAt <= this.now() || socket.destroyed || !socket.writable) throw new HostError('AUTH_REVOKED');
        synchronousFinalCheck(finalCheck);
        // No asynchronous hop, reconnect, SDK retry or transparent resend after this final admission.
        socket.write(wire);
      } catch (error) { settled = true; cleanup(); reject(error); socket.destroy(); }
    });
  }
  private check(command: IntegrationCommand): void {
    decodeIntegrationCommand(command); assertIntegrationDigest(command);
    const b = this.binding;
    if (command.schemaDigest !== this.config.schemaDigest || command.connectionId !== b.connectionId || command.connectionEpoch !== b.connectionEpoch || command.tenantId !== b.tenantId || command.actorId !== b.actorId || command.deviceId !== b.deviceId || command.hostId !== b.hostId || command.octodeskInstanceId !== b.instanceId || command.authorityEpoch !== b.authorityEpoch || (command.workspaceId===null?!b.namespaceTarget:!!b.namespaceTarget||!Object.hasOwn(b.workspaceIdentities, command.workspaceId))) throw new HostError('TARGET_CHANGED');
  }
  async probe(): Promise<IntegrationCapabilityManifest> {
    return this.probeSocket(await this.open(), false);
  }
  private async probeSocket(socket: Socket, keepOpen: boolean): Promise<IntegrationCapabilityManifest> {
    const manifest = decodeIntegrationCapabilities(await this.exchange(socket, 'probe', { connectionId: this.binding.connectionId, instanceFingerprint: this.binding.instanceFingerprint }, undefined, keepOpen));
    if (manifest.instanceId !== this.binding.instanceId || manifest.instanceFingerprint !== this.binding.instanceFingerprint || manifest.schemaDigest !== this.config.schemaDigest || manifest.fixturesDigest !== this.config.fixturesDigest) throw new HostError('PROTOCOL_INCOMPATIBLE');
    for (const workspace of manifest.workspaces) if (this.binding.workspaceIdentities[workspace.id] !== undefined && this.binding.workspaceIdentities[workspace.id] !== workspace.canonicalIdentity) throw new HostError('WORKSPACE_CHANGED');
    for(const id of Object.keys(this.binding.workspaceIdentities))if(!manifest.workspaces.some(workspace=>workspace.id===id))throw new HostError('WORKSPACE_CHANGED');
    if(this.binding.namespaceTarget){
      if(manifest.workspaces.length)throw new HostError('TARGET_CHANGED');const actual=integrationNamespaceIdentities(manifest.namespaces.filter(n=>n.ownerSystem==='octodesk'));
      for(const [key,digest]of Object.entries(this.binding.namespaceIdentities!))if(actual[key]!==digest)throw new HostError('TARGET_CHANGED');
    }
    return manifest;
  }
  async prepare(command: IntegrationCommand, signedTicket: string) {
    this.check(command); const socket = await this.open();
    try { const manifest = await this.probeSocket(socket, true);
      if (!manifest.capabilities.execute.includes(command.operation) && !manifest.capabilities.observe.includes(command.operation)) throw new HostError('CAPABILITY_UNVERIFIED');
      if (requiredIntegrationExtensions(command).some(uri => !manifest.extensionUris.includes(uri))) throw new HostError('PROTOCOL_INCOMPATIBLE');
    } catch (error) { socket.destroy(); throw error; }
    let written = false;
    return {
      writeNow: async (finalCheck: () => void): Promise<IntegrationReceipt> => {
        if (written) throw new HostError('DELIVERY_UNKNOWN'); written = true;
        const receipt = decodeIntegrationReceipt(await this.exchange(socket, 'command', { command, signedTicket }, () => { this.check(command); finalCheck(); }));
        this.checkReceipt(command, receipt); return receipt;
      }, discard: () => socket.destroy(),
    };
  }
  private checkReceipt(command: IntegrationOperationHandle, receipt: IntegrationHistoryReceipt): void {
    const expectedSchema=command.schemaDigest??this.config.schemaDigest,expectedVersion=command.contractVersion??integrationVersionForSchema(expectedSchema);
    if (!expectedVersion||receipt.contractVersion!==expectedVersion||receipt.connectionId !== command.connectionId || receipt.connectionEpoch !== command.connectionEpoch || receipt.operation !== command.operation || receipt.operationId !== command.operationId || receipt.payloadDigest !== command.payloadDigest || receipt.tenantId !== command.tenantId || receipt.actorId !== command.actorId || receipt.schemaDigest !== expectedSchema) throw receiptConflict('native_binding_mismatch');
  }
  async queryOperation(command: IntegrationOperationHandle): Promise<IntegrationHistoryReceipt | null> {
    if(this.queryFinalCheck)synchronousFinalCheck(this.queryFinalCheck);
    const b = this.binding;
    if (command.tenantId !== b.tenantId || command.actorId !== b.actorId || command.deviceId !== b.deviceId || command.hostId !== b.hostId || command.octodeskInstanceId !== b.instanceId || command.connectionId !== b.connectionId || BigInt(decimal(command.connectionEpoch))>BigInt(decimal(b.connectionEpoch)) || BigInt(decimal(command.authorityEpoch))>BigInt(decimal(b.authorityEpoch)) || (command.workspaceId===null?!b.namespaceTarget:!!b.namespaceTarget||!Object.hasOwn(b.workspaceIdentities, command.workspaceId))) throw new HostError('TARGET_CHANGED');
    const expectedSchema=command.schemaDigest??this.config.schemaDigest,version=integrationVersionForSchema(expectedSchema);
    if(!version||command.contractVersion!==undefined&&command.contractVersion!==version)throw new HostError('PROTOCOL_INCOMPATIBLE');
    const result = await this.exchange(await this.open(true), 'queryOperation', Object.fromEntries(['connectionId','connectionEpoch','tenantId','actorId','operationId','payloadDigest'].map(k => [k, command[k as keyof IntegrationOperationHandle]])),this.queryFinalCheck);
    if (result === null) return null;
    const receipt = withReceiptConflictReason('native_receipt_integrity',()=>decodeIntegrationHistoryReceipt(result)); this.checkReceipt(command, receipt);
    return receipt.contractVersion!==INTEGRATION_CONTRACT_VERSION||command.connectionEpoch!==b.connectionEpoch||command.authorityEpoch!==b.authorityEpoch||this.credential.expiresAt<=this.now()?withReceiptConflictReason('native_receipt_integrity',()=>integrationHistoryMinimalReceipt(receipt)):receipt;
  }
  async events(cursor: { streamId: string; streamEpoch: string; afterSequence: string }) {
    const result = await this.exchange(await this.open(), 'events', cursor);
    if (!Array.isArray(result) || result.length > 100) throw new HostError('INVALID_REQUEST');
    return result.map(value => { const event = decodeIntegrationEvent(value); if (event.tenantId !== this.binding.tenantId || event.connectionId !== this.binding.connectionId) throw new HostError('TENANT_MISMATCH'); return event; });
  }
  async snapshot(cursor: { snapshotId: string | null; page: number; cursor: string | null }) {
    const page = decodeIntegrationSnapshot(await this.exchange(await this.open(), 'snapshot', cursor));
    if (page.tenantId !== this.binding.tenantId || page.connectionId !== this.binding.connectionId || page.items.some(e => e.tenantId !== this.binding.tenantId || e.connectionId !== this.binding.connectionId)) throw new HostError('TENANT_MISMATCH');
    return page;
  }
  /** Internal authenticated relay only. The original Gateway Source service
   * separately verifies current policy/data rights and persists before ACK. */
  private async privateSourceExchange(method:'privateSourceRequests'|'privateSourceResponse'|'strongRequests'|'strongResponse',body:unknown,finalCheck:()=>void){
    const socket=await this.open();
    try{
      // Authenticate this exact socket before disclosing Source metadata.
      await this.probeSocket(socket,true);
      return await this.exchange(socket,method,body,finalCheck);
    }catch(error){socket.destroy();throw error;}
  }
  async privateSourceRequests(input:IntegrationMemoryPrivatePoll,finalCheck:()=>void){
    const poll=structuredClone(assertNativePrivateSourcePoll(input,this.binding,this.config.schemaDigest));
    const result=await this.privateSourceExchange('privateSourceRequests',poll,()=>{assertNativePrivateSourcePoll(poll,this.binding,this.config.schemaDigest);synchronousFinalCheck(finalCheck);});
    return verifyNativePrivateSourcePage(result,poll,this.binding,this.peerKey,this.config.schemaDigest,this.credential.expiresAt,this.now());
  }
  /** Internal public identity only. Source keys and model credentials never
   * leave their original owners. Rotation/close invalidates the final guard. */
  privateSourceIdentity(){
    const assertCurrent=()=>{if(this.stopped||this.credential.expiresAt<=this.now()+5000)throw new HostError('AUTH_REVOKED');};assertCurrent();
    return{binding:this.binding,schemaDigest:this.config.schemaDigest,instanceKey:this.peerKey,assertCurrent};
  }
  /** Native's body is the exact original signed response, not a caller's
   * replacement request. Native resolves its own durable request journal. */
  async privateSourceResponse(input:IntegrationMemoryPrivateResponse,finalCheck:()=>void){
    const response=structuredClone(decodeIntegrationMemoryPrivateResponse(input));assertNativePrivateSourceResponse(response,this.binding,this.config.schemaDigest);
    const result=await this.privateSourceExchange('privateSourceResponse',response,()=>{assertNativePrivateSourceResponse(response,this.binding,this.config.schemaDigest);synchronousFinalCheck(finalCheck);});
    return verifyNativePrivateSourceAck(result,response,this.binding,this.peerKey,this.config.schemaDigest,this.now());
  }
  strongIdentity(){return this.privateSourceIdentity();}
  async strongRequests(input:IntegrationStrongPoll,finalCheck:()=>void){
    const poll=decodeIntegrationStrongPoll(input);assertNativeStrongBinding(poll,this.binding,this.config.schemaDigest);
    const result=await this.privateSourceExchange('strongRequests',poll,()=>{assertNativeStrongBinding(poll,this.binding,this.config.schemaDigest);synchronousFinalCheck(finalCheck);});
    return verifyNativeStrongPage(result,poll,this.binding,this.peerKey,this.config.schemaDigest,this.credential.expiresAt,this.now());
  }
  async strongResponse(input:IntegrationStrongResponse,finalCheck:()=>void){
    const response=decodeIntegrationStrongResponse(input);assertNativeStrongBinding(response,this.binding,this.config.schemaDigest);
    const result=await this.privateSourceExchange('strongResponse',response,()=>{assertNativeStrongBinding(response,this.binding,this.config.schemaDigest);synchronousFinalCheck(finalCheck);});
    return verifyNativeStrongAck(result,response,this.binding,this.peerKey,this.config.schemaDigest,this.now());
  }
  async close(): Promise<void> { this.stopped = true; for (const socket of this.sockets) socket.destroy(); }
}

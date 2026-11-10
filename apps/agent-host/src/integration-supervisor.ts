import type { KeyObject } from 'node:crypto';
import { HostError } from '@anyvia/contracts/host';
import { decodeIntegrationCommand, type IntegrationCommand } from '@anyvia/contracts/integration';
import type {IntegrationHistoryReceipt} from '@anyvia/contracts/integration-history';
import { assertIntegrationDigest, assertMemoryPacket, integrationBindingDigest, integrationDigest, verifyHost2Ticket } from '@anyvia/contracts/integration-digest';
import type { IntegrationConnector, IntegrationOperationHandle } from '@anyvia/connector-api/integration';
import type { IntegrationHostJournal } from './integration-journal.js';
export interface IntegrationHostContext { tenantId: string; hostId: string; bootId: string; trustedKeys: ReadonlyMap<string, KeyObject>; now(): number; revoked(command: IntegrationCommand): boolean; connector(instanceId: string,connectionId:string): IntegrationConnector }
export class IntegrationHostSupervisor {
  private draining = false;
  private readonly running = new Map<string, Promise<IntegrationHistoryReceipt | null>>();
  constructor(readonly journal: IntegrationHostJournal, private readonly context: IntegrationHostContext) {}
  drain(): void { this.draining = true; }
  resumeAdmission(): void { this.draining = false; }
  status() { return { unresolved: this.journal.unresolved().length, inflight: this.running.size }; }
  async execute(effectId: string, signed: string, input: unknown): Promise<IntegrationHistoryReceipt | null> {
    const command = decodeIntegrationCommand(input), ticket = verifyHost2Ticket(signed, this.context.trustedKeys);
    assertIntegrationDigest(command);
    if (ticket.effectId !== effectId || ticket.tenantId !== this.context.tenantId || ticket.hostId !== this.context.hostId || ticket.commandDigest !== integrationDigest(command) || ticket.bindingDigest !== integrationBindingDigest(command)) throw new HostError('TARGET_CHANGED');
    for (const name of ['tenantId','actorId','deviceId','hostId','connectionId','connectionEpoch','octodeskInstanceId','workspaceId','operationId','grantRef','authorityEpoch'] as const) if (ticket[name] !== command[name]) throw new HostError('TARGET_CHANGED');
    if(command.workspaceId===null&&integrationDigest(ticket.namespaceTarget??null)!==integrationDigest(this.context.connector(command.octodeskInstanceId,command.connectionId).binding.namespaceTarget??null))throw new HostError('TARGET_CHANGED');
    const old = this.journal.receive({ effectId, command, ticket, signedTicket: signed, bootId: this.context.bootId });
    if (old.duplicate) {
      if (this.running.has(effectId)) return this.running.get(effectId)!;
      // Any recovered/handed-off command is query-only, even when native query returns null.
      if (old.entry.phase !== 'received' || old.entry.bootId !== this.context.bootId) return this.reconcile(effectId);
    }
    const run = this.handoff(effectId, command, signed, ticket.expiresAt, ticket.issuedAt);
    this.running.set(effectId, run); try { return await run; } finally { this.running.delete(effectId); }
  }
  private async handoff(effectId: string, command: IntegrationCommand, signed: string, expiresAt: number, issuedAt: number): Promise<IntegrationHistoryReceipt | null> {
    const connector = this.context.connector(command.octodeskInstanceId,command.connectionId), prepared = await connector.prepare(command, signed);
    try {
      const receipt = await prepared.writeNow(() => {
        const now = this.context.now();
        const cleanup = /\.(pause|cancel|revoke|drain|disable|get|list|history|health|probe|decisionStatus|syncStatus|revocations)$/.test(command.operation);
        if (this.draining && !cleanup || this.context.revoked(command) || issuedAt > now + 2000 || expiresAt <= now || command.deadline <= now) throw new HostError('AUTH_REVOKED');
        const payload = command.payload as { input?: { memoryPackets: Parameters<typeof assertMemoryPacket>[0][] }; packet?: Parameters<typeof assertMemoryPacket>[0] };
        for (const packet of [...(payload.input?.memoryPackets ?? []), ...(payload.packet ? [payload.packet] : [])]) assertMemoryPacket(packet, now);
        this.journal.handoff(effectId, this.context.bootId);
      });
      this.journal.record(effectId, receipt); return receipt;
    } catch {
      // A failed write is not negative execution evidence. Preserve its identity and reconcile only.
      return null;
    } finally { prepared.discard(); }
  }
  async reconcile(effectId: string,finalCheck?:()=>void): Promise<IntegrationHistoryReceipt | null> {
    const entry = this.journal.get(effectId); if (!entry) throw new HostError('DELIVERY_UNKNOWN');
    const receipt = await this.context.connector(entry.command.octodeskInstanceId,entry.command.connectionId).queryOperation(entry.command);
    if(finalCheck){if(finalCheck.constructor.name==='AsyncFunction')throw new HostError('AUTH_REVOKED');const result:unknown=finalCheck();if(result!==undefined){if(result instanceof Promise)void result.catch(()=>{});throw new HostError('AUTH_REVOKED');}}
    if (receipt) this.journal.record(effectId, receipt); return receipt?this.journal.get(effectId)!.receipt:null;
  }
  async reconcileHandle(effectId: string, handle: IntegrationOperationHandle): Promise<void> {
    if (handle.hostId !== this.context.hostId || handle.tenantId !== this.context.tenantId) throw new HostError('TENANT_MISMATCH');
    const receipt = await this.context.connector(handle.octodeskInstanceId,handle.connectionId).queryOperation(handle);
    if (receipt) this.journal.recordQuery(effectId, handle, receipt);
  }
}

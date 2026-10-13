import { randomUUID, type KeyObject } from "node:crypto";
import { HOST_PROTOCOL, HostError, type ExecutionTicket, type NativeTarget, type Receipt } from "@anyvia/contracts/host";
import { hostDigest, verifyTicket } from "@anyvia/contracts/host-ticket";
import { requireExecution, type ExecutionConnector, type NativeEvidence, type PreparedNativeWrite } from "@anyvia/connector-api/execution";
import type { HostJournal } from "./journal.js";

export interface WriterExclusion {
  /** Must cover every actual writer and exclude old/nonparticipating processes, not just an acquired file lock. */
  prove(target: NativeTarget): boolean;
  continuity(): boolean;
}
export interface SupervisorContext {
  tenant: string; node: string; nodeGeneration: string; authorityId: string; authorityEpoch: string; bootId: string;
  trustedKeys: ReadonlyMap<string, KeyObject>; writerExclusion: WriterExclusion;
  now(): number; monotonicMs(): number; currentTarget(ticket: ExecutionTicket): boolean; revoked(ticket: ExecutionTicket): boolean;
  connector(ticket: ExecutionTicket): ExecutionConnector;
}
/** All native writes cross this one synchronous final check after the handoff fsync. */
export class HostSupervisor {
  private readonly prepared = new Map<string, PreparedNativeWrite>();
  private readonly live = new Map<string, Promise<Receipt>>();
  private readonly fences = new Map<string, string>();
  private timeCertain = false;
  private serverAt = 0;
  private wallAt = 0;
  private monotonicAt = 0;
  private draining = false;
  constructor(readonly journal: HostJournal, private readonly context: SupervisorContext) {}
  synchronize(serverTime: number): void {
    if (!Number.isSafeInteger(serverTime) || Math.abs(serverTime - this.context.now()) > 2000) throw new HostError("AUTH_REVOKED");
    this.serverAt = serverTime; this.wallAt = this.context.now(); this.monotonicAt = this.context.monotonicMs(); this.timeCertain = true;
  }
  suspend(): void { this.timeCertain = false; for (const prepared of this.prepared.values()) prepared.discard?.(); this.prepared.clear(); }
  drain(): void { this.draining = true; }
  inflight(): number { return this.live.size; }
  resumeAdmission(): void { if (!this.timeCertain || this.journal.unresolved().some(e => e.boot_id !== this.context.bootId)) throw new HostError("DELIVERY_UNKNOWN"); this.draining = false; }
  async prepare(ticket: ExecutionTicket): Promise<{ attempt_id: string; binding_digest: string; prepared_at: number }> {
    if (ticket.target.target_kind === "infrastructure" || this.draining && !["approval", "cancel"].includes(ticket.operation) || !this.context.currentTarget(ticket) || !this.journal.available()) throw new HostError("TARGET_CHANGED");
    const connector = this.context.connector(ticket); requireExecution(connector, ticket.operation);
    const previous = this.fences.get(ticket.target.checkout_id);
    if (previous && BigInt(previous) > BigInt(ticket.target.resource_fence)) throw new HostError("FENCE_STALE");
    const prepared = await connector.prepare(ticket);
    if (prepared.targetDigest !== hostDigest(ticket.target) || !this.context.currentTarget(ticket)) throw new HostError("TARGET_CHANGED");
    const key = `${prepared.targetDigest}:${ticket.operation}`; this.prepared.get(key)?.discard?.();
    if (this.prepared.size >= 16 && !this.prepared.has(key)) { prepared.discard?.(); throw new HostError("CAPACITY_EXHAUSTED"); }
    this.fences.set(ticket.target.checkout_id, ticket.target.resource_fence); this.prepared.set(key, prepared); return { attempt_id: ticket.attempt_id!, binding_digest: prepared.targetDigest, prepared_at: this.context.now() };
  }
  admit(signed: string, payload: unknown, recovered = false): void {
    const ticket = verifyTicket(signed, this.context.trustedKeys); if (ticket.tenant_id !== this.context.tenant || ticket.target.target_kind === "infrastructure" || ticket.target.node_id !== this.context.node || hostDigest(payload) !== ticket.payload_digest) throw new HostError("TENANT_MISMATCH");
    this.journal.receive(ticket, payload, recovered ? "unproven-recovered-frame" : this.context.bootId);
  }
  async execute(signed: string, payload: unknown): Promise<Receipt> {
    const ticket = verifyTicket(signed, this.context.trustedKeys);
    if (ticket.tenant_id !== this.context.tenant || ticket.target.target_kind === "infrastructure" || ticket.target.node_id !== this.context.node) throw new HostError("TENANT_MISMATCH");
    if (hostDigest(payload) !== ticket.payload_digest) throw new HostError("IDEMPOTENCY_CONFLICT");
    const accepted = this.journal.receive(ticket, payload, this.context.bootId);
    if (accepted.duplicate) {
      if (accepted.entry.terminal) return accepted.entry.terminal;
      const live = this.live.get(ticket.effect_id); if (live) return live;
      // Only the current boot may consume its durably admitted, not-yet-handed-off entry.
      if (accepted.entry.phase !== "received" || accepted.entry.boot_id !== this.context.bootId) return this.receipt(ticket, "terminal", "unknown", null);
    }
    this.receipt(ticket, "received", null, null);
    const preparedKey = `${hostDigest(ticket.target)}:${ticket.operation}`, prepared = this.prepared.get(preparedKey); if (!prepared) return this.refuseBeforeHandoff(ticket);
    this.prepared.delete(preparedKey);
    try { this.finalCheck(ticket); } catch { prepared.discard?.(); return this.refuseBeforeHandoff(ticket); }
    if (!this.journal.handoff(ticket.effect_id, this.context.bootId)) { prepared.discard?.(); return this.receipt(ticket, "terminal", "unknown", null); }
    this.receipt(ticket, "handoff_intent", null, null);
    let promise: Promise<NativeEvidence>;
    try {
      // No await, timer, prepare, reconnect, or SDK retry is allowed between this check and writeNow.
      this.finalCheck(ticket); promise = prepared.writeNow(ticket, payload, () => this.finalCheck(ticket));
    } catch { prepared.discard?.(); return this.receipt(ticket, "terminal", "unknown", null); }
    const done = promise.then(evidence => {
      if ((ticket.operation === "append" && !evidence.native_turn_id) || (ticket.operation === "create" && !evidence.native_session_id)) return this.receipt(ticket, "terminal", "unknown", null);
      return this.receipt(ticket, evidence.phase, evidence.outcome, evidence);
    }, () => this.receipt(ticket, "terminal", "unknown", null)).finally(() => this.live.delete(ticket.effect_id));
    this.live.set(ticket.effect_id, done); return done;
  }
  private finalCheck(ticket: ExecutionTicket): void {
    const target = ticket.target; const wall = this.context.now(); const monotonic = this.context.monotonicMs();
    if (!this.timeCertain || this.draining && !["approval", "cancel"].includes(ticket.operation) || target.target_kind === "infrastructure" || target.authority_id !== this.context.authorityId || target.authority_epoch !== this.context.authorityEpoch || target.node_generation !== this.context.nodeGeneration || this.fences.get(target.checkout_id) !== target.resource_fence || this.context.revoked(ticket) || !this.context.currentTarget(ticket)) throw new HostError("AUTH_REVOKED");
    const elapsed = monotonic - this.monotonicAt;
    if (elapsed < 0 || wall < this.wallAt || Math.abs((wall - this.wallAt) - elapsed) > 2000 || Math.max(wall, this.serverAt + elapsed) >= ticket.expires_at || ticket.issued_at < this.serverAt - 2000 || ticket.issued_at > Math.max(wall, this.serverAt + elapsed) + 2000) throw new HostError("AUTH_REVOKED");
    if (ticket.operation !== "cancel" && ticket.operation !== "approval") for (const id of ticket.depends_on) { const dependency = this.journal.get(id); if (!dependency || dependency.ticket.tenant_id !== ticket.tenant_id || dependency.ticket.task_id !== ticket.task_id || dependency.terminal?.outcome !== "completed") throw new HostError("DELIVERY_UNKNOWN"); }
    const entry = this.journal.get(ticket.effect_id); if (!entry || entry.boot_id !== this.context.bootId || entry.terminal || entry.phase === "blocked") throw new HostError("DELIVERY_UNKNOWN");
    if (ticket.operation === "approval" && target.target_kind === "native") {
      const connector = this.context.connector(ticket); const approval = connector.pendingApproval?.(target.native_request_id!); if (!approval || approval.binding.native_request_id !== target.native_request_id || approval.binding.connector_revision !== target.connector_revision || approval.binding.native_session_id !== target.native_session_id || approval.binding.expires_at <= wall) throw new HostError("APPROVAL_STALE");
    }
  }
  private refuseBeforeHandoff(ticket: ExecutionTicket): Receipt {
    const proof = ticket.target.target_kind === "native" && this.context.writerExclusion.prove(ticket.target) && this.context.writerExclusion.continuity();
    return this.receipt(ticket, "terminal", proof ? "not_executed" : "unknown", null);
  }
  private receipt(ticket: ExecutionTicket, phase: Receipt["phase"], outcome: Receipt["outcome"], native: NativeEvidence | null): Receipt {
    const negative = outcome === "not_executed";
    return this.journal.append({ protocol: HOST_PROTOCOL, tenant_id: this.context.tenant, node_id: this.context.node, effect_id: ticket.effect_id, event_id: randomUUID(), binding_digest: ticket.binding_digest, phase, outcome, native_session_id: native?.native_session_id ?? null, native_turn_id: native?.native_turn_id ?? null, native_request_id: native?.native_request_id ?? null, cost: native?.cost ?? (negative ? { state: "confirmed", unit: "microusd", amount: "0" } : { state: "unknown", unit: "microusd", amount: null }), evidence_digest: native?.evidence_digest ?? hostDigest({ effect: ticket.effect_id, phase, outcome }), evidence: { continuity: negative && this.context.writerExclusion.continuity(), all_writers_excluded: negative, permanently_blocked: negative, native_verified: native !== null }, ...(native?.result !== undefined ? { result: native.result, result_digest: hostDigest({ text: native.result }) } : {}) });
  }
  async reconcile(id: string): Promise<Receipt> {
    const entry = this.journal.get(id); if (!entry) throw new HostError("DELIVERY_UNKNOWN"); if (entry.terminal && entry.terminal.outcome !== "unknown") return entry.terminal;
    const connector = this.context.connector(entry.ticket); const proof = await connector.query(entry.ticket);
    if (!proof) throw new HostError("DELIVERY_UNKNOWN"); return this.receipt(entry.ticket, proof.phase, proof.outcome, proof);
  }
  recordNativeEvidence(id: string, evidence: NativeEvidence): Receipt {
    const entry = this.journal.get(id); if (!entry || entry.phase === "received" || entry.phase === "blocked") throw new HostError("DELIVERY_UNKNOWN");
    return this.receipt(entry.ticket, evidence.phase, evidence.outcome, evidence);
  }
  async stop(): Promise<void> { this.drain(); for (const prepared of this.prepared.values()) prepared.discard?.(); this.prepared.clear(); await Promise.allSettled(this.live.values()); }
  status(): { draining: boolean; time_certain: boolean; unresolved: number; inflight: number } { return { draining: this.draining, time_certain: this.timeCertain, unresolved: this.journal.unresolved().length, inflight: this.live.size }; }
}

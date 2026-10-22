import { writeFileSync } from "node:fs";
import type { ExecutionDatabase, StoredEntity, TransactionPlan, TxScope } from "../apps/gateway/src/modules/execution/ports/database.js";
import type { HostDeliveryReader } from "../apps/gateway/src/adapters/host-transport/delivery.js";

type TicketTime = { task: string; operation: string; issued_at: number; expires_at: number };
type PollTime = { requested_at: number; applied_at?: number; business_clock?: number; effects: Map<string, TicketTime> };
const ticketTime = (value: unknown): TicketTime | undefined => {
  if (!value || typeof value !== "object") return;
  const row = value as Record<string, unknown>;
  if (typeof row.task_id !== "string" || typeof row.operation !== "string" || typeof row.issued_at !== "number" || typeof row.expires_at !== "number") return;
  return { task: row.task_id, operation: row.operation, issued_at: row.issued_at, expires_at: row.expires_at };
};
const rejectionRows = (rows: ReadonlyMap<string, StoredEntity[]>) => Object.fromEntries(
  ["tenant", "member", "device", "privateVault", "task", "attempts", "effect", "nodes", "checkouts"].map(name => [name, (rows.get(name) ?? []).slice(0, 8).map(row => Object.fromEntries(
    ["id", "status", "state", "quarantined", "locked", "revoked_at", "credential_generation", "device_generation", "actor_id", "deadline", "attempt_id", "native_session_id", "node_id", "connection_epoch", "lease_until", "generation", "active_attempt", "unresolved", "claim_until"].filter(key => ["string", "number", "boolean"].includes(typeof row[key]) || row[key] === null).map(key => [key, row[key]])
  ))])
);

/** Only --wait-profile. Original apply/SQL/COMMIT/order and errors remain authoritative. */
export class LoadChainEvidence {
  constructor(private readonly unitId?: (plan: object) => string | undefined) {}
  private readonly polls = new WeakMap<TxScope, PollTime>();
  private readonly entries: Array<Record<string, unknown>> = [];
  private overflow = false;
  get complete(): boolean { return !this.overflow; }
  private record(row: Record<string, unknown>): void { if (this.entries.length < 100000) this.entries.push(row); else this.overflow = true; }
  install(database: ExecutionDatabase): void {
    const original = database.transact.bind(database);
    database.transact = async <T>(scope: TxScope, plan: TransactionPlan<T>): Promise<T> => {
      if (plan.apply.constructor.name === "AsyncFunction") return original(scope, plan);
      const requested = Date.now(), poll = this.polls.get(scope), created: Array<TicketTime & { effect: string; applied_at: number; business_clock: number }> = [];
      const submitted: Array<{ task: string; client_request_id: string; applied_at: number; business_clock: number }> = [];
      const observed: TransactionPlan<T> = { ...plan, apply: (rows, time) => {
        const appliedAt = Date.now();
        if (poll) {
          poll.applied_at = appliedAt; poll.business_clock = time;
          for (const effect of rows.get("effects") ?? []) { const timing = ticketTime(effect.ticket); if (timing) poll.effects.set(effect.id, timing); }
        }
        let result: ReturnType<typeof plan.apply>;
        try { result = plan.apply(rows, time); }
        catch (error) {
          // Original rows and code only. A diagnostic failure must never mask
          // the original rejection or retain payloads, credentials or tickets.
          try { this.record({ phase: "original-apply-rejection", tenant: scope.tenant, actor: scope.actor, request: scope.requestId, unit_id: this.unitId?.(observed), requested_at: requested, applied_at: appliedAt, business_clock: time, code: String((error as { code?: string }).code ?? "error"), rows: rejectionRows(rows) }); } catch { /* Observation cannot decide the transaction. */ }
          throw error;
        }
        for (const write of Array.isArray(result?.writes) ? result.writes : []) if (write.table === "effects" && write.expectedRevision === null) { const timing = ticketTime(write.value.ticket); if (timing) created.push({ ...timing, effect: write.value.id, applied_at: appliedAt, business_clock: time }); }
        for (const write of Array.isArray(result?.writes) ? result.writes : []) if (write.table === "tasks" && write.expectedRevision === null && typeof write.value.client_request_id === "string") submitted.push({ task: write.value.id, client_request_id: write.value.client_request_id, applied_at: appliedAt, business_clock: time });
        return result;
      } };
      try {
        const result = await original(scope, observed), returned = Date.now();
        for (const effect of created) this.record({ phase: "authorization-return", tenant: scope.tenant, request: scope.requestId, unit_id: this.unitId?.(observed), requested_at: requested, returned_at: returned, outcome: "committed", ...effect });
        for (const task of submitted) this.record({ phase: "submission-return", tenant: scope.tenant, request: scope.requestId, unit_id: this.unitId?.(observed), requested_at: requested, returned_at: returned, outcome: "committed", ...task });
        return result;
      } catch (error) {
        for (const effect of created) this.record({ phase: "authorization-return", tenant: scope.tenant, request: scope.requestId, unit_id: this.unitId?.(observed), requested_at: requested, returned_at: Date.now(), outcome: "rejected-or-unknown", code: String((error as { code?: string }).code ?? "error"), ...effect });
        for (const task of submitted) this.record({ phase: "submission-return", tenant: scope.tenant, request: scope.requestId, requested_at: requested, returned_at: Date.now(), outcome: "rejected-or-unknown", ...task });
        throw error;
      }
    };
  }
  watchDelivery(delivery: HostDeliveryReader): void {
    const original = delivery.poll.bind(delivery);
    delivery.poll = async (scope, node, epoch, stream, cursor) => {
      const timing: PollTime = { requested_at: Date.now(), effects: new Map() }; this.polls.set(scope, timing);
      try {
        const frames = await original(scope, node, epoch, stream, cursor), returned = Date.now();
        for (const frame of frames) this.record({ phase: "delivery-return", tenant: scope.tenant, node, effect: frame.effect_id, kind: frame.kind, sequence: frame.stream.seq, requested_at: timing.requested_at, applied_at: timing.applied_at, business_clock: timing.business_clock, returned_at: returned, ...timing.effects.get(frame.effect_id) });
        return frames;
      } finally { this.polls.delete(scope); }
    };
  }
  stop(output: string): void {
    writeFileSync(output, JSON.stringify({ scope: "Diagnostic only; original effect creation/apply/COMMIT return and delivery read/apply/return; scalar synthetic IDs/times, no SQL, bodies, signed tickets or credentials", overflow: this.overflow, entries: this.entries }), { mode: 0o600, flag: "wx" });
  }
}

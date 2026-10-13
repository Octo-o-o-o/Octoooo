import { randomUUID } from "node:crypto";
import { HostError, decimal } from "@anyvia/contracts/host";
import type { ExecutionDatabase, TxScope } from "../ports/database.js";
import { ExecutionUnit, increment } from "../domain/transaction.js";
import { settleAttempt } from "../domain/billing.js";

export interface VerifiedCostEvidence { reference: string; effect_id: string; amount_micros: string; unit: "microusd"; source_digest: string; provider: string }
/** Only a configured billing reconciler supplies this evidence; Owner estimates never settle unknown cost. */
export class BillingReconciler {
  constructor(private readonly database: ExecutionDatabase, private readonly verify: (evidence: VerifiedCostEvidence) => Promise<boolean>) {}
  async apply(scope: TxScope, evidence: VerifiedCostEvidence): Promise<void> {
    decimal(evidence.amount_micros); if (evidence.unit !== "microusd" || !scope.service || !await this.verify(evidence)) throw new HostError("AUTH_REVOKED");
    await this.database.transact(scope, { reads: [{ name: "effect", table: "effects", where: { id: evidence.effect_id } }, { name: "attempt", table: "attempts", idsFrom: { read: "effect", field: "ticket.attempt_id" } }, { name: "task", table: "tasks", idsFrom: { read: "effect", field: "ticket.task_id" } }, { name: "effects", table: "effects", idsFrom: { read: "task", field: "required_effect_ids" } }, { name: "budgets", table: "budgets", idsFrom: { read: "attempt", field: "budget_ids" } }, { name: "grants", table: "grants", idsFrom: { read: "attempt", field: "grant_budget_ids" } }, { name: "settlements", table: "receipts", where: { event_id: evidence.reference } }, { name: "streams", table: "streams" }], apply: (rows, time) => {
      const unit = new ExecutionUnit(rows, scope, time), effect = unit.one("effect"), attempt = unit.one("attempt"), task = unit.one("task");
      if (!["completed", "failed", "not_executed"].includes(String(effect.execution))) throw new HostError("DELIVERY_UNKNOWN");
      const old = unit.list("settlements")[0];
      if (old) { if (old.amount_micros !== evidence.amount_micros || old.effect_id !== evidence.effect_id || old.source_digest !== evidence.source_digest || old.provider !== evidence.provider) throw new HostError("RECEIPT_CONFLICT"); return { result: undefined, writes: [] }; }
      if (effect.execution === "not_executed" && BigInt(evidence.amount_micros) !== 0n || effect.billing === "confirmed" && effect.confirmed_cost_micros !== evidence.amount_micros) throw new HostError("RECEIPT_CONFLICT");
      const after = unit.update("effects", effect, { billing: "confirmed", confirmed_cost_micros: evidence.amount_micros });
      const effects = unit.list("effects").map(row => row.id === after.id ? after : row);
      const settled = settleAttempt(unit, attempt, task, effects);
      if (settled && task.billing !== "confirmed") {
        const updated = unit.update("tasks", task, { billing: "confirmed" });
        for (const stream of unit.list("streams").filter(row => row.principal_id === task.actor_id && row.direction === "surface")) { const position = increment(String(stream.position)); unit.update("streams", stream, { position }); unit.insert("events", { id: randomUUID(), revision: "1", stream_id: stream.id, position, event_id: randomUUID(), kind: "task.billing", payload: { id: task.id, revision: updated.revision, billing: "confirmed" }, expires_at: time + 86400000 }); }
      }
      unit.insert("receipts", { id: randomUUID(), revision: "1", event_id: evidence.reference, phase: "billing", outcome: null, ...evidence });
      unit.insert("audit", { id: randomUUID(), revision: "1", actor_id: scope.actor, operation: "billing.reconciled", object_id: effect.id, charge_identity: attempt.charge_identity, evidence_digest: evidence.source_digest, request_id: scope.requestId, at: time });
      return { result: undefined, writes: unit.writes };
    } });
  }
}

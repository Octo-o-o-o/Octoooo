import { HostError, type ExecutionTicket } from "@anyvia/contracts/host";
import type { StoredEntity } from "../ports/database.js";
import type { ExecutionUnit } from "./transaction.js";

/** One charge identity covers every required create/resume/append effect in the attempt. */
export function attemptCost(attempt: StoredEntity, task: StoredEntity, effects: StoredEntity[]): { complete: boolean; amount: bigint; charged: boolean } {
  const ids = task.required_effect_ids as string[];
  if (!ids.length) return { complete: false, amount: 0n, charged: false };
  let amount = 0n, charged = false;
  for (const id of ids) {
    const effect = effects.find(row => row.id === id);
    if (!effect || (effect.ticket as ExecutionTicket).attempt_id !== attempt.id || !["completed", "failed", "not_executed"].includes(String(effect.execution)) || effect.billing !== "confirmed" || typeof effect.confirmed_cost_micros !== "string") return { complete: false, amount, charged };
    const cost = BigInt(effect.confirmed_cost_micros);
    if (cost < 0n || effect.execution === "not_executed" && cost !== 0n) throw new HostError("RECEIPT_CONFLICT");
    amount += cost; charged ||= effect.execution !== "not_executed";
  }
  return { complete: true, amount, charged };
}

/** Physical release and complete fee evidence are independent prerequisites. */
export function settleAttempt(unit: ExecutionUnit, attempt: StoredEntity, task: StoredEntity, effects: StoredEntity[]): boolean {
  const cost = attemptCost(attempt, task, effects);
  if (!attempt.physical_released || !cost.complete) return false;
  if (attempt.billing_settled) return true;
  const reserved = BigInt(String(attempt.cost_reservation));
  for (const [table, ids] of [["budgets", attempt.budget_ids], ["grants", attempt.grant_budget_ids ?? []]] as const) {
    for (const id of ids as string[]) {
      const row = unit.one(table, id);
      if (BigInt(String(row.calls_reserved)) < 1n || BigInt(String(row.cost_reserved_micros)) < reserved) throw new HostError("RECEIPT_CONFLICT");
      unit.update(table, row, { calls_reserved: (BigInt(String(row.calls_reserved)) - 1n).toString(), calls_settled: (BigInt(String(row.calls_settled)) + (cost.charged ? 1n : 0n)).toString(), cost_reserved_micros: (BigInt(String(row.cost_reserved_micros)) - reserved).toString(), cost_settled_micros: (BigInt(String(row.cost_settled_micros)) + cost.amount).toString(), charge_identity: attempt.charge_identity });
    }
  }
  unit.update("attempts", attempt, { physical_released: true, billing_settled: true, unresolved: 0, settled_cost_micros: cost.amount.toString() });
  return true;
}

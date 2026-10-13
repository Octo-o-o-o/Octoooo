import { randomUUID } from "node:crypto";
import { HostError } from "@anyvia/contracts/host";
import type { ExecutionDatabase, ReadSet, TxScope } from "../ports/database.js";
import { ExecutionUnit } from "../domain/transaction.js";

/** A rejected authenticated decision commits only minimal audit metadata.
 * Original business writes are discarded; no success or rejection escapes
 * before the same original database transaction has durably committed. */
export async function auditedDecision<T>(database: ExecutionDatabase, scope: TxScope, reads: ReadSet[], operation: string, apply: (unit: ExecutionUnit) => T): Promise<T> {
  const outcome = await database.transact<{ accepted: true; value: T } | { accepted: false; code: HostError["code"] }>(scope, { reads, apply: (rows, time) => {
    const unit = new ExecutionUnit(rows, scope, time);
    try {
      const value = apply(unit);
      if (value && typeof (value as { then?: unknown }).then === "function") throw new HostError("INVALID_REQUEST");
      return { result: { accepted: true as const, value }, writes: unit.writes };
    } catch (error) {
      if (!(error instanceof HostError)) throw error;
      return { result: { accepted: false as const, code: error.code }, writes: [{ table: "audit" as const, expectedRevision: null, value: { id: randomUUID(), revision: "1", actor_id: scope.actor, operation: operation + ".denied", request_id: scope.requestId, reason: error.code, at: time } }] };
    }
  } });
  if (!outcome.accepted) throw new HostError(outcome.code);
  return outcome.value;
}

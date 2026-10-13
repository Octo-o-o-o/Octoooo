import { randomUUID } from "node:crypto";
import { HostError } from "@anyvia/contracts/host";
import type { ExecutionDatabase, ReadSet, StoredEntity, TxScope } from "../ports/database.js";
import { ExecutionUnit, member, increment } from "../domain/transaction.js";
export interface ScopedVaultKeys { activate(tenant: string, owner: string, vault: string, generation: string): string; lock(tenant: string, owner: string, vault: string): void }
/** A new authenticated member provisions its own vault; no deployment-wide Owner unlock is exposed. */
export class ExecutionVaults {
  constructor(private readonly db: ExecutionDatabase, private readonly keys: ScopedVaultKeys) {}
  private run<T>(scope: TxScope, body: (unit: ExecutionUnit) => T, readOnly = false): Promise<T> { const vault = `private:${scope.actor}`; return this.db.transact({ ...scope, vault }, { readOnly, reads: [{ name: "tenant", table: "tenants", where: { id: scope.tenant } }, { name: "member", table: "memberships", where: { id: scope.actor } }, ...(scope.device ? [{ name: "device", table: "devices", where: { id: scope.device } } as ReadSet] : []), { name: "vault", table: "vaults", where: { id: vault } }], apply: (rows, time) => { const unit = new ExecutionUnit(rows, scope, time); member(unit, !readOnly); const row = unit.list("vault")[0]; if (row && row.owner_id !== scope.actor) throw new HostError("AUTH_REVOKED"); return { result: body(unit), writes: unit.writes }; } }); }
  status(scope: TxScope): Promise<{ exists: boolean; locked: boolean; revision: string | null; generation: string | null }> { return this.run(scope, unit => { const row = unit.list("vault")[0]; return { exists: !!row, locked: row?.locked !== false, revision: row?.revision ?? null, generation: row ? String(row.generation) : null }; }, true); }
  async change(scope: TxScope, operation: "unlock" | "lock" | "rotate", expected: string | null, strongAuthAt: number): Promise<{ locked: boolean; revision: string }> {
    if (!["unlock", "lock", "rotate"].includes(operation) || strongAuthAt > scope.observedAt || strongAuthAt + 300000 <= scope.observedAt) throw new HostError("AUTH_REVOKED");
    const old = await this.run(scope, unit => { const row = unit.list("vault")[0]; if ((row?.revision ?? null) !== expected) throw new HostError("IDEMPOTENCY_CONFLICT"); return row; }, true), id = `private:${scope.actor}`, generation = old ? increment(String(old.generation)) : "1";
    if (operation !== "lock") this.keys.activate(scope.tenant, scope.actor, id, generation); else this.keys.lock(scope.tenant, scope.actor, id);
    try { return await this.run(scope, unit => { const current = unit.list("vault")[0]; if ((current?.revision ?? null) !== expected) throw new HostError("IDEMPOTENCY_CONFLICT"); const fields = { owner_id: scope.actor, authority_id: unit.one("tenant").authority_id, generation, locked: operation === "lock" }; const row: StoredEntity = current ? unit.update("vaults", current, fields) : unit.insert("vaults", { id, revision: "1", ...fields }); unit.insert("audit", { id: randomUUID(), revision: "1", actor_id: scope.actor, operation: `vault.${operation}`, object_id: id, at: unit.time }); return { locked: fields.locked, revision: row.revision }; }); }
    catch (error) { this.keys.lock(scope.tenant, scope.actor, id); throw error; }
  }
}

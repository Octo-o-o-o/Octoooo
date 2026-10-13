import { HostError, type Decimal } from "@anyvia/contracts/host";
import type { ExecutionTable, StoredEntity, TxScope, Write } from "../ports/database.js";

/** Synchronous domain unit; no database, transport, object store, or time singleton. */
export class ExecutionUnit {
  readonly writes: Write[] = [];
  constructor(private readonly rows: ReadonlyMap<string, StoredEntity[]>, readonly scope: TxScope, readonly time: number) {}
  optional(name: string): StoredEntity[] { return this.rows.get(name) ?? []; }
  list<T extends StoredEntity = StoredEntity>(name: string): T[] { const rows = this.rows.get(name); if (!rows) throw new Error(`Undeclared read ${name}`); return rows as T[]; }
  one<T extends StoredEntity = StoredEntity>(name: string, id?: string): T {
    const row = id === undefined ? this.list<T>(name)[0] : this.list<T>(name).find(row => row.id === id);
    if (!row) throw new HostError("AUTH_REVOKED"); return row;
  }
  insert<T extends StoredEntity>(table: ExecutionTable, value: T): T { this.writes.push({ table, value: structuredClone(value), expectedRevision: null }); return value; }
  update<T extends StoredEntity>(table: ExecutionTable, original: T, patch: Partial<T>): T {
    const value = { ...structuredClone(original), ...patch, id: original.id, revision: (BigInt(original.revision) + 1n).toString() } as T;
    this.writes.push({ table, value, expectedRevision: original.revision }); return value;
  }
}
export function member(unit: ExecutionUnit, action = false): StoredEntity {
  const actor = unit.one("member"); const tenant = unit.one("tenant");
  if (tenant.status !== "active" || tenant.quarantined !== false || actor.status !== "active" || actor.id !== unit.scope.actor || (action && actor.role === "viewer")) throw new HostError("AUTH_REVOKED");
  if (unit.scope.device) { const device = unit.one("device"); if (device.user_id !== actor.id || device.revoked_at !== null) throw new HostError("AUTH_REVOKED"); }
  return actor;
}
export function increment(value: Decimal): Decimal { return (BigInt(value) + 1n).toString(); }

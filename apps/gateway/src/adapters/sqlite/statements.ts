import type Database from "better-sqlite3";
/** Caches compiled SQL only. Rows and authorization decisions are never cached. */
export class SqliteStatements {
  private readonly statements = new Map<string, Database.Statement>();
  constructor(private readonly database: Database.Database, private readonly capacity = 64) {
    if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 256) throw new Error("Invalid statement cache capacity");
  }
  prepare(sql: string): Database.Statement {
    const existing = this.statements.get(sql);
    if (existing) {
      if (existing.busy) return this.database.prepare(sql);
      this.statements.delete(sql); this.statements.set(sql, existing); return existing;
    }
    const statement = this.database.prepare(sql);
    if (this.statements.size >= this.capacity) this.statements.delete(this.statements.keys().next().value!);
    this.statements.set(sql, statement); return statement;
  }
  clear(): void { this.statements.clear(); }
}

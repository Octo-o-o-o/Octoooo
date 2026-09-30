import type Database from "better-sqlite3";
import type { UnitOfWork } from "../../modules/shared/ports/unit-of-work.js";

interface Frame { effects: Array<() => void>; unmanaged: boolean }
const coordinators = new WeakMap<Database.Database, SqliteUnitOfWork>();
export function sqliteUnitOfWork(database: Database.Database): SqliteUnitOfWork {
  let coordinator = coordinators.get(database);
  if (!coordinator) { coordinator = new SqliteUnitOfWork(database); coordinators.set(database, coordinator); }
  return coordinator;
}
/** One coordinator per database: nested savepoints cannot publish outer writes. */
export class SqliteUnitOfWork implements UnitOfWork {
  private readonly frames: Frame[] = [];
  constructor(private readonly database: Database.Database) {}
  run<T>(operation: () => T): T {
    if (Object.prototype.toString.call(operation) === "[object AsyncFunction]") throw new Error("UnitOfWork requires a synchronous operation");
    const parent = this.frames.at(-1);
    const frame: Frame = { effects: [], unmanaged: parent?.unmanaged ?? this.database.inTransaction };
    this.frames.push(frame);
    let result: T;
    try {
      result = this.database.transaction(() => {
        const value = operation();
        if (value !== null && (typeof value === "object" || typeof value === "function") && "then" in value) throw new Error("UnitOfWork cannot return a promise or thenable");
        return value;
      })();
    } catch (error) { this.frames.pop(); throw error; }
    this.frames.pop();
    if (parent) parent.effects.push(...frame.effects);
    else {
      const errors: unknown[] = [];
      for (const effect of frame.effects) { try { effect(); } catch (error) { errors.push(error); } }
      if (errors.length) throw new AggregateError(errors, "Transaction committed; after-commit effect failed; do not replay writes");
    }
    return result;
  }
  afterCommit(effect: () => void): void {
    const frame = this.frames.at(-1);
    if (frame?.unmanaged || (!frame && this.database.inTransaction)) throw new Error("Unmanaged outer transaction cannot schedule after-commit effects");
    if (frame) frame.effects.push(effect); else effect();
  }
}

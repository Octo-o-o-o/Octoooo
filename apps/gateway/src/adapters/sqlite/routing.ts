import type { ContextMode, ContextState } from "@anyvia/contracts/types";
import type { Statement } from "better-sqlite3";
import type { RoutingRepository } from "../../modules/routing/ports/repository.js";
type RoutingStorage = Pick<RoutingRepository, "listDevices" | "listEvents" | "runInTransaction"> & { prepareStatement(sql: string): Statement };
export class SqliteRoutingRepository implements RoutingRepository {
  constructor(private readonly store: RoutingStorage) {}
  getContext(): ContextState {
    const row = this.store.prepareStatement("SELECT context, updated_at FROM context_state WHERE singleton = 1").get() as ContextState | undefined;
    if (!row) throw new Error("context 状态不存在");
    return row;
  }
  setContext(context: ContextMode, updatedAt: string): ContextState {
    this.store.prepareStatement("UPDATE context_state SET context = ?, updated_at = ? WHERE singleton = 1").run(context, updatedAt);
    return this.getContext();
  }
  listDevices() { return this.store.listDevices(); }
  listEvents(correlationId: string) { return this.store.listEvents(correlationId); }
  runInTransaction<T>(operation: () => T): T { return this.store.runInTransaction(operation); }
}

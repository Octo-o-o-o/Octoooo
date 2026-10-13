import { ConsistentSync as CoreConsistentSync } from "./modules/sync/application/service.js";
import { SqliteSyncRepository } from "./adapters/sqlite/sync.js";
import type { Store } from "./store.js";
import type { SyncAuthorization, SyncSources, SyncUsage } from "./modules/sync/ports/repository.js";
export type { SyncKind, SyncItem, SyncChange, SnapshotPage, DeltaPage } from "@anyvia/contracts/sync-types";
export { SyncReset } from "./modules/sync/application/service.js";
export class ConsistentSync extends CoreConsistentSync {
  constructor(store: Store, authorization: SyncAuthorization, sources: SyncSources, usage: SyncUsage) {
    super(new SqliteSyncRepository(store), authorization, sources, usage);
  }
}

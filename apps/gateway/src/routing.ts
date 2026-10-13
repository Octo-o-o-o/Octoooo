import { RoutingService as CoreRoutingService } from "./modules/routing/application/service.js";
import { SqliteRoutingRepository } from "./adapters/sqlite/routing.js";
import type { Store } from "./store.js";
import type { EventJournal } from "./events.js";
import type { ProviderRegistry } from "./providers.js";
export * from "./modules/routing/domain/policy.js";
export class RoutingService extends CoreRoutingService {
  constructor(store: Store, journal: EventJournal, providers: ProviderRegistry) {
    super(new SqliteRoutingRepository(store), journal, providers);
  }
}

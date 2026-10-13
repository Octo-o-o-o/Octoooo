import { AgentAttention as AttentionApplication } from "./modules/attention/application/service.js";
import { SqliteAttentionRepository } from "./adapters/sqlite/attention.js";
import type { Store } from "./store.js";
import type { ActivityService } from "./modules/activity/application/service.js";
import type { Activity, EventEnvelope } from "@anyvia/contracts/types";
/** Compatibility constructor; the application receives no database or transport. */
export class AgentAttention extends AttentionApplication {
  constructor(store: Store, activities: ActivityService, deliver: (activity: Activity, event: EventEnvelope) => Promise<void>, onFailure: () => void = () => {}) {
    super(new SqliteAttentionRepository(store), activities, deliver, onFailure);
  }
}

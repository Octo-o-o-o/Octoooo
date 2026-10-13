import { UsageFacts as UsageApplication } from "./modules/usage/application/service.js";
import { SqliteUsageRepository } from "./adapters/sqlite/usage.js";
import type { Store } from "./store.js";
export type { UsageMetric, UsageFact, UsageView } from "@anyvia/contracts/resources";
export { subscriptionUsageProvider, formatUsageValue, usageWindowLabel, usageKey, displayAccountLabel, latestByProviderStamp, aindleUsageInput } from "./modules/usage/domain/facts.js";
export class UsageFacts extends UsageApplication {
  constructor(store: Store) { super(new SqliteUsageRepository(store)); }
}

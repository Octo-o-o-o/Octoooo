import { ActivityService } from "../activity-service.js";
import { RoutingService } from "../routing.js";
import { QueryAuthorization } from "../authorization.js";
import { SourceObservations } from "../source-observations.js";
import { UsageFacts } from "../usage-facts.js";
import { ConsistentSync } from "../sync.js";
import { AgentInput } from "../agent-input.js";
import { defaultSessionRoots, knownClaudeLikeKeys, resolveSessionTitles } from "../adapters/session-scan.js";
import type { GatewayConfig } from "../config.js";
import type { Store } from "../store.js";
import type { EventJournal } from "../events.js";
import type { ProviderRegistry } from "../providers.js";

/** One process-local authority; HTTP/WS adapters share these exact services. */
export function composeServices(config: GatewayConfig, store: Store, journal: EventJournal, providers: ProviderRegistry, restrictedDispatch?: ConstructorParameters<typeof AgentInput>[3]) {
  const activities = new ActivityService(store, journal, providers);
  const routing = new RoutingService(store, journal, providers);
  const authorization = new QueryAuthorization(store, routing);
  const scan = config.sessionScan;
  const observations = new SourceObservations(store, authorization,
    scan ? (pending) => resolveSessionTitles(pending, defaultSessionRoots(scan.home)) : undefined,
    scan?.enabled ? () => knownClaudeLikeKeys(defaultSessionRoots(scan.home)) : undefined);
  const agentInput = new AgentInput(store.database, (id) => {
    const device = store.getDevice(id);
    return device && device.revoked_at === null && authorization.active(id)
      ? `${device.token_hash}:${authorization.fingerprint(id)}` : null;
  }, undefined, restrictedDispatch);
  const usage = new UsageFacts(store);
  usage.importLegacy(store.listQuotaWindows()); usage.compactToLatestSample(); usage.forgetSubscriptionTokens();
  const sync = new ConsistentSync(store, authorization, observations, usage);
  return { activities, routing, authorization, observations, agentInput, usage, sync };
}

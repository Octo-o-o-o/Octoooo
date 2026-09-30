import type { Device } from "../modules/identity/domain/device.js";
import type { DeviceScope } from "@anyvia/contracts/types";
import type { ConsumptionView } from "@anyvia/contracts/resources";
import type { UsageFacts } from "../modules/usage/application/service.js";
import type { SourceObservations } from "../modules/sources/application/service.js";
import type { QueryAuthorization } from "../modules/authorization/application/service.js";
import type { ConsistentSync } from "../modules/sync/application/service.js";
import type { ConsumptionService } from "../modules/consumption/application/service.js";
import { addDays, consumptionActive, consumptionRange } from "../modules/consumption/domain/contract.js";
import { consumptionEligible, consumptionGlanceEligible } from "../modules/consumption/domain/authorization.js";
import { ClientError } from "../modules/shared/client-error.js";

export const resourceReadPaths = ["/v2/sync/snapshot", "/v2/sync/delta", "/v2/consumption/glance", "/v2/consumption", "/v2/owner/consumption", "/v2/usage", "/v2/owner/usage", "/v2/source-observations", "/v2/owner/source-observations"] as const;
interface ResourceReadContext {
  authorize(scope: DeviceScope): Device;
  owner(): void;
  consumptionVersion: string | string[] | undefined;
  authorization: QueryAuthorization;
  sources: SourceObservations;
  usage: UsageFacts;
  sync: ConsistentSync;
  consumption: ConsumptionService<ConsumptionView> | null;
  sourceTasksGranted(id: string): boolean;
}
export function resourceReadHttp(url: URL, context: ResourceReadContext): { body: unknown; protocol?: "1.1.0" | "1.2.0" } {
  if (url.pathname.startsWith("/v2/sync/")) {
    const device = context.authorize("activity:view");
    const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : 50;
    return { protocol: "1.2.0", body: url.pathname.endsWith("snapshot")
      ? context.sync.snapshot(device.id, limit, url.searchParams.get("page") ?? undefined)
      : context.sync.delta(device.id, url.searchParams.get("cursor") ?? "", limit) };
  }
  if (url.pathname === "/v2/consumption/glance") {
    if (context.consumptionVersion !== "1" || [...url.searchParams].length) throw new ClientError("需显式使用消耗概览版本1");
    const device = context.authorize("consumption:glance");
    if (!consumptionGlanceEligible(device, context.authorization.description(device.id).parent_id)) throw new ClientError("当前设备不允许查看消耗概览", 403);
    const facts = (context.consumption?.view({ days: 30 }, key => context.authorization.sourceAllowed(device.id, key)) ?? []).filter(fact => consumptionActive(fact.days));
    const sources = facts.map(fact => ({ tool: fact.tool, today: addDays(fact.to, -1), time_zone: fact.time_zone, observed_at: fact.observed_at, stale: fact.stale,
      partial: fact.requested_range_coverage.cost !== "complete", failed: fact.failure !== null,
      days: Array.from({ length: 30 }, (_, i) => { const date = addDays(fact.from, i), row = fact.days.find(day => day.day === date);
        return { date, tokens: row?.total_tokens ?? null, usd_micro: row?.reference_cost_microusd ?? null }; }) }));
    return { protocol: "1.1.0", body: { schema_version: "consumption-glance/1", configured: context.consumption !== null, sources } };
  }
  if (url.pathname.endsWith("/consumption")) {
    if (context.consumptionVersion !== "1") throw new ClientError("需显式协商消费资源版本1");
    let device: Device | null = null;
    if (url.pathname.includes("/owner/")) context.owner();
    else {
      device = context.authorize("consumption:view");
      if (!consumptionEligible(device, context.authorization.description(device.id).parent_id)) throw new ClientError("当前设备不允许查看AI消耗", 403);
    }
    const range = consumptionRange(url.searchParams);
    const facts = (context.consumption?.view(range, key => device === null || context.authorization.sourceAllowed(device.id, key)) ?? []).filter(fact => consumptionActive(fact.days));
    return { protocol: "1.1.0", body: { schema_version: "consumption/1", configured: context.consumption !== null, facts } };
  }
  let deviceId: string | undefined;
  if (url.pathname.includes("/owner/")) context.owner();
  else deviceId = context.authorize(url.pathname.endsWith("/usage") ? "quota:view" : "activity:view").id;
  if (url.pathname.endsWith("/usage")) return { body: { facts: deviceId === undefined ? context.usage.list() : context.usage.forDevice(deviceId, context.authorization).map(item => item.value), health: deviceId === undefined ? context.usage.healthStatus() : [] } };
  return { body: { observations: context.sources.list(deviceId), ...(deviceId === undefined ? { health: context.sources.health() } : { granted: context.sourceTasksGranted(deviceId) }) } };
}

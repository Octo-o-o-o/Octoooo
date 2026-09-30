import type { IdentityRepository } from "../modules/identity/ports/repository.js";
import type { QueryAuthorization } from "../modules/authorization/application/service.js";
import type { SourceObservations } from "../modules/sources/application/service.js";
import type { UsageFacts } from "../modules/usage/application/service.js";
import { sourceInstanceKey } from "../modules/sources/domain/identity.js";
import { usageKey } from "../modules/usage/domain/facts.js";
import { manageDevice } from "../modules/identity/application/manage-device.js";
import { HttpError, requireObject, assertOnlyKeys } from "./validation.js";

interface ManagementContext {
  owner(): void;
  readJson(): Promise<unknown>;
  devices: Pick<IdentityRepository, "getDevice" | "listDevices" | "runInTransaction">;
  authorization: QueryAuthorization;
  observations: SourceObservations;
  usage: UsageFacts;
  providers: unknown[];
  consumptionKeys(): Array<{ key: string; label: string }>;
  online(): Set<string | undefined>;
  invalidateDevice(id: string): void;
}
export async function managementHttp(method: string, url: URL, context: ManagementContext): Promise<unknown> {
  context.owner();
  const { authorization, observations } = context;
  if (method === "GET" && url.pathname === "/v2/owner/management") {
    const online = context.online();
    const sources = observations.health().map(entry => ({ ...entry, key: sourceInstanceKey(entry.identity), enabled: authorization.enabled("source", entry.identity.source_id) }));
    for (const observation of observations.list()) {
      if (sources.some(entry => entry.key === sourceInstanceKey(observation))) continue;
      const { source_id, instance_id, host_id } = observation;
      sources.push({ identity: { source_id, instance_id, host_id }, status: observation.availability, updated_at: observation.received_at, key: sourceInstanceKey(observation), enabled: authorization.enabled("source", source_id) });
    }
    return { devices: context.devices.listDevices().map(device => ({ ...device, enabled: authorization.enabled("device", device.id), active: authorization.active(device.id), connected: online.has(device.id), authorization: authorization.description(device.id) })),
      providers: context.providers, sources, consumption_keys: context.consumptionKeys(), usage_keys: context.usage.list().map(fact => ({ key: usageKey(fact), label: `${fact.provider} / ${fact.account} / ${fact.window}` })) };
  }
  const match = url.pathname.match(/^\/v2\/owner\/management\/(device|source)\/([^/]+)$/);
  if (method !== "PUT" || match === null) throw new HttpError(404, "管理接口不存在");
  const kind = match[1] as "device" | "source", id = decodeURIComponent(match[2]!);
  const body = requireObject(await context.readJson());
  assertOnlyKeys(body, kind === "device" ? ["enabled", "scopes", "grant", "binding_id", "generation"] : ["enabled"]);
  if (body.enabled !== undefined && typeof body.enabled !== "boolean") throw new HttpError(400, "enabled 必须为布尔值");
  if (kind === "source") {
    if (typeof body.enabled !== "boolean") throw new HttpError(400, "缺少 enabled");
    if (!observations.health().some(entry => entry.identity.source_id === id) && !observations.list().some(entry => entry.source_id === id)) throw new HttpError(404, "来源尚未接入");
    authorization.setEnabled("source", id, body.enabled);
  } else {
    manageDevice(id, body, context.devices, authorization);
    context.invalidateDevice(id);
  }
  return { updated: true };
}

import { ClientError } from "../client-error.js";
import type { DeviceActivityCommands } from "../modules/activity/application/device-commands.js";
import type { ActivityChangedResult } from "../modules/activity/application/service.js";
import type { Device, DeviceScope } from "../types.js";

export const activityHttpEntries = [
  { method: "GET", path: "/v1/activities", actor: "device", scope: "activity:view", useCase: "activity.query" },
  { method: "POST", path: "/v1/activities/:uuid/read", actor: "device", scope: "activity:read", useCase: "activity.markRead" },
  { method: "POST", path: "/v1/activities/:uuid/dismiss", actor: "device", scope: "activity:read", useCase: "activity.dismiss" },
  { method: "POST", path: "/v1/replies", actor: "device", scope: "reply:create", useCase: "activity.recordReply" },
] as const;
export type ActivityHttpRoute = { kind: "inbox" | "reply" } | { kind: "read" | "dismiss"; id: string };
export function activityHttpRoute(method: string, path: string): ActivityHttpRoute | null {
  if (method === "GET" && path === "/v1/activities") return { kind: "inbox" };
  if (method === "POST" && path === "/v1/replies") return { kind: "reply" };
  const match = method === "POST" ? path.match(/^\/v1\/activities\/([0-9a-f-]{36})\/(read|dismiss)$/u) : null;
  return match ? { kind: match[2] as "read" | "dismiss", id: match[1]! } : null;
}
interface ActivityHttpContext {
  authorize(scope: DeviceScope): Device;
  listInbox(id: string): unknown[];
  history(id: string): unknown[];
  readJson(): Promise<unknown>;
  object(value: unknown): Record<string, unknown>;
  onlyKeys(value: Record<string, unknown>, keys: string[]): void;
  text(value: unknown, key: string, limit: number): string;
  uuid(value: unknown, key: string): string | undefined;
  project(deviceId: string, result: ActivityChangedResult): unknown;
}
export async function activityHttp(route: ActivityHttpRoute, url: URL, service: DeviceActivityCommands, context: ActivityHttpContext): Promise<{ status: number; body: unknown }> {
  if (route.kind === "inbox") {
    const device = context.authorize("activity:view"), scope = url.searchParams.get("scope");
    if (scope === null) return { status: 200, body: { activities: context.listInbox(device.id) } };
    if (scope !== "history") throw new ClientError("不支持的 scope，仅支持 history");
    return { status: 200, body: { activities: context.history(device.id) } };
  }
  if (route.kind === "read" || route.kind === "dismiss") {
    const device = context.authorize("activity:read");
    const result = service.change(device.id, route.id, route.kind);
    return { status: 200, body: context.project(device.id, result) };
  }
  const device = context.authorize("reply:create");
  const body = context.object(await context.readJson());
  context.onlyKeys(body, ["text", "activity_id", "request_id"]);
  const text = context.text(body.text, "text", 4_000), activityId = context.uuid(body.activity_id, "activity_id"), requestId = context.uuid(body.request_id, "request_id");
  context.authorize("reply:create");
  const result = service.reply(device.id, { text,
    ...(activityId === undefined ? {} : { activityId }), ...(requestId === undefined ? {} : { requestId }) });
  return { status: 202, body: { reply: result.reply, event: result.event, destination: "test-inbox" } };
}

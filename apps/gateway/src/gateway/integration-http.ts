import type { Device } from "../types.js";
import type { NativePush } from "../modules/push/application/service.js";
import type { FeishuChannel } from "../channels/feishu/channel.js";
import { HttpError, assertOnlyKeys, requireObject } from "./validation.js";

export async function feishuHttp(method: string, context: { owner(): void; readJson(): Promise<unknown>; channel: FeishuChannel | null; configurationError: string | null }): Promise<unknown> {
  context.owner();
  const channel = context.channel;
  if (method === "GET") return channel?.health() ?? { configured: false, enabled: false, failure: context.configurationError };
  if (method !== "POST" || !channel) throw new HttpError(409, "飞书未配置或方法不支持");
  const body = requireObject(await context.readJson());
  assertOnlyKeys(body, ["action", "enabled", "binding", "code", "grant", "id"]);
  if (body.action === "enable" && typeof body.enabled === "boolean") await channel.enable(body.enabled);
  else if (body.action === "approve") channel.approve(body);
  else if (body.action === "abandon_outbox" || body.action === "discard_inbox" || body.action === "acknowledge_gap") channel.recover(body.action, body.id);
  else if (body.action === "revoke" && typeof body.binding === "string") channel.revoke(body.binding);
  else throw new HttpError(400, "飞书管理动作无效");
  return channel.health();
}
export async function pushHttp(method: string, service: NativePush, context: { authorize(): Device; readJson(): Promise<unknown> }): Promise<unknown> {
  const device = context.authorize();
  if (method === "POST") {
    const input = await context.readJson();
    service.register(context.authorize().id, input);
  } else if (method === "DELETE") service.remove(device.id);
  else if (method !== "GET") throw new HttpError(405, "方法不支持");
  return service.status(device.id);
}

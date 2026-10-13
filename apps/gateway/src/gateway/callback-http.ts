import { verifyCallback, type CallbackChannel } from "../callbacks.js";
import type { ActivityService, DeliveryAckResult } from "../modules/activity/application/service.js";
import { HttpError } from "./validation.js";
export async function callbackHttp(method: string, path: string, service: ActivityService, context: {
  secret: string | null;
  cors(channel: string | undefined): void;
  empty(status: number): void;
  reply(status: number, body: unknown): void;
  publish(result: DeliveryAckResult): void;
}): Promise<boolean> {
  const match = path.match(/^\/v1\/callbacks\/(ntfy|mac)\/([0-9a-f-]{36})\/([a-f0-9]{64})$/);
  if (method === "OPTIONS" && match !== null) { context.cors(match[1]); context.empty(204); return true; }
  if (match === null || method !== "POST") return false;
  const channel = match[1] as CallbackChannel, activityId = match[2], signature = match[3];
  if (activityId === undefined || signature === undefined || context.secret === null || !verifyCallback(context.secret, channel, activityId, signature)) throw new HttpError(401, "回调签名无效");
  const result = service.acknowledgeDelivery(activityId, channel === "ntfy" ? "ntfy-mobile" : "mac-notification");
  if (result.changed) context.publish(result);
  context.cors(channel);
  context.reply(200, { activity_id: activityId, delivery_status: result.deliveryStatus, activity_status: result.activity.status });
  return true;
}

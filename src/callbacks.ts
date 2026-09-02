import { createHmac, timingSafeEqual } from "node:crypto";

export type CallbackChannel = "mac" | "ntfy";

export function signCallback(
  secret: string,
  channel: CallbackChannel,
  activityId: string,
): string {
  return createHmac("sha256", secret)
    .update(`${channel}:${activityId}`, "utf8")
    .digest("hex");
}

export function signedCallbackUrl(
  baseUrl: string,
  secret: string,
  channel: CallbackChannel,
  activityId: string,
): string {
  const signature = signCallback(secret, channel, activityId);
  const base = new URL(baseUrl);
  if (!base.pathname.endsWith("/")) {
    base.pathname += "/";
  }
  return new URL(`v1/callbacks/${channel}/${activityId}/${signature}`, base).href;
}

export function verifyCallback(
  secret: string,
  channel: CallbackChannel,
  activityId: string,
  signature: string,
): boolean {
  if (!/^[a-f0-9]{64}$/.test(signature)) return false;
  return timingSafeEqual(
    Buffer.from(signCallback(secret, channel, activityId), "hex"),
    Buffer.from(signature, "hex"),
  );
}

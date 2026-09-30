import { createHash } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import type { ControlMessage } from "./records.js";

export const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export function controlMessageView(row: ControlMessage): Omit<ControlMessage, "identity" | "request_hash" | "device_id"> {
  const { identity: _identity, request_hash: _hash, device_id: _device, ...view } = row;
  void _identity; void _hash; void _device;
  return view;
}
export function controlObject(value: unknown, keys: string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !keys.includes(key))) throw new ApplicationError("控制请求字段无效");
  return value as Record<string, unknown>;
}
export function controlText(value: unknown, limit = 256): string {
  if (typeof value !== "string" || !value.trim() || Buffer.byteLength(value) > limit || value.includes("\0")) throw new ApplicationError("文本为空或超过长度限制");
  return value;
}

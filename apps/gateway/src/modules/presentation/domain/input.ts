import { ApplicationError } from "../../shared/error.js";
export const FORBIDDEN = new Set(["text", "url", "headers", "key", "authorization", "api_key", "speech", "token"]);

export function only(record: Record<string, unknown>, keys: string[]): void {
  for (const key of Object.keys(record)) {
    if (FORBIDDEN.has(key) || !keys.includes(key)) throw new ApplicationError("请求字段无效");
  }
}

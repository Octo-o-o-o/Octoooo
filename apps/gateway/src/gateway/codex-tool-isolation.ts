import { ClientError } from "../modules/shared/client-error.js";
/** Config flags are not a complete native tool-registration allowlist.
 * The pinned 0.162.1 binary separately enables view_image and skill features.
 * Even disabling those flags would not prove absence of other native readers.
 */
export function codexToolIsolation(_features: Readonly<Record<string, unknown>>, _mcp: unknown): false {
  void _features; void _mcp;
  return false;
}
export function assertCodexToolIsolation(): void {
  throw new ClientError("Codex 本地读取工具隔离尚未验证；已拒绝试运行，未发送模型请求", 422);
}

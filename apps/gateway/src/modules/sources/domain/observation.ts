import { validR6Contract } from "@anyvia/contracts/r6";
import { ApplicationError } from "../../shared/error.js";
import type { SourceObservation, SourceStatus, ObservationInput } from "@anyvia/contracts/resources";
/** 来源任务保留近 3 天；超过窗口后任何状态都不再列出。 */
export const SOURCE_HISTORY_MS = 3 * 24 * 60 * 60_000;
/** 任务列表统一排序：待处理 > 进行中 > 已完成 > 其他状态，同级再按观测时间降序。 */
export function sourceTaskRank(status: SourceStatus): number {
  if (status === "needs_attention") return 0;
  if (status === "running") return 1;
  if (status === "completed") return 2;
  return 3;
}
/** 观测新鲜期：等待处理 30 分钟；进行中 5 分钟；其余不因年龄标 stale。 */
export function sourceFreshMs(status: SourceStatus): number | null {
  if (status === "needs_attention") return 30 * 60_000;
  if (status === "running") return 5 * 60_000;
  return null;
}
export function genericObservationTitle(title: string): boolean {
  return /^(来源任务|(Antigravity|Claude Code|Codex|Cursor|Grok|Kimi|GLM|Devin|DeepSeek Harness|CodeBuddy|WorkBuddy|OpenCode|Qwen|Qoder)( 任务| 导出观测)?)$/u.test(title.trim());
}
export function identityText(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9_.:-]{1,256}$/.test(value)) throw new ApplicationError("来源身份无效");
  return value;
}
export function observationInput(value: unknown): ObservationInput {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new ApplicationError("来源观测无效");
  if (!validR6Contract("source-observation-input", value)) throw new ApplicationError("来源观测字段无效");
  const r = value as Record<string, unknown>;
  const keys = ["schema_version", "source_id", "instance_id", "host_id", "native_id", "source_observed_at", "observation_id", "status", "capability", "availability", "reason", "title"];
  if (Object.keys(r).some((key) => !keys.includes(key) && key !== "parent_native_id" && key !== "attention") || r.schema_version !== "1.2.0" || r.capability !== "observe" ||
      !["running", "needs_attention", "idle", "completed", "failed", "unknown"].includes(String(r.status)) ||
      !["healthy", "unconfigured", "authentication_failed", "partial_failure", "unreachable", "stale"].includes(String(r.availability)) ||
      typeof r.title !== "string" || r.title.length > 256 ||
      !(r.reason === null || ["not_loaded", "not_configured", "auth_failed", "partial", "unreachable", "unsupported_event", "expired", "source_failure"].includes(String(r.reason))) ||
      typeof r.source_observed_at !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(r.source_observed_at) || !Number.isFinite(Date.parse(r.source_observed_at))) {
    throw new ApplicationError("来源观测字段无效");
  }
  for (const key of ["source_id", "instance_id", "host_id", "native_id", "observation_id"]) identityText(r[key]);
  const parent = r.parent_native_id === undefined ? undefined : identityText(r.parent_native_id);
  if (parent !== undefined && parent === r.native_id) throw new ApplicationError("来源观测字段无效");
  return {
    ...Object.fromEntries(keys.map((key) => [key, r[key]])),
    source_observed_at: new Date(r.source_observed_at).toISOString(),
    ...(parent ? { parent_native_id: parent } : {}),
    ...(r.attention === undefined ? {} : { attention: r.attention }),
  } as unknown as ObservationInput;
}

function laterIso(left: string, right: string): string {
  return left > right ? left : right;
}

export function rollupParentObservedAt(items: SourceObservation[]): void {
  const latest = new Map<string, string>();
  for (const item of items) {
    const selfKey = `${item.source_id}:${item.native_id}`;
    latest.set(selfKey, laterIso(latest.get(selfKey) ?? "", item.source_observed_at));
    if (!item.parent_native_id) continue;
    const parentKey = `${item.source_id}:${item.parent_native_id}`;
    latest.set(parentKey, laterIso(latest.get(parentKey) ?? "", item.source_observed_at));
  }
  for (const item of items) {
    const next = latest.get(`${item.source_id}:${item.native_id}`);
    if (next && next > item.source_observed_at) item.source_observed_at = next;
  }
}

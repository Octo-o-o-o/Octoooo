import { isAllowedPublicAlias, isRecord, parseIso } from "./parse.js";
import type {
  QuotaConfidence,
  QuotaDirection,
  SignalConfidence,
  TaskState,
  WatchLiteQuota,
  WatchLiteTask,
} from "./types.js";

export type PreviousCache = {
  quota: WatchLiteQuota | null;
  tasks: WatchLiteTask[];
  tasksTrusted: boolean;
  generatedAt: string | null;
  hostSeenAt: string | null;
  lastValidAt: string | null;
  sourceSampledAt: string | null;
  taskSourceSampledAt: string | null;
};

const CONFIDENCE: readonly QuotaConfidence[] = ["live", "cached", "stale", "error", "none", "unknown"];
const DIRECTION: readonly QuotaDirection[] = ["used", "remaining"];
const TASK_STATES: readonly TaskState[] = ["active", "wait", "idle", "done", "fail", "unknown"];
const SIGNAL: readonly SignalConfidence[] = ["direct", "derived", "unknown"];
const SUB_OPAQUE = /^wl-sub-[a-f0-9]{16}$/;
const RUN_OPAQUE = /^wl-run-[a-f0-9]{16}$/;
const WINDOW_LABEL = /^\d+[smhd]$/;

function asConfidence(value: unknown): QuotaConfidence {
  return typeof value === "string" && (CONFIDENCE as readonly string[]).includes(value)
    ? (value as QuotaConfidence)
    : "unknown";
}

function asPct(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0 || value > 100) return null;
  return value;
}

function asWindowMs(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

function asWindowLabel(value: unknown): string | null {
  return typeof value === "string" && WINDOW_LABEL.test(value) ? value : null;
}

function asDirection(value: unknown): QuotaDirection | null {
  return typeof value === "string" && (DIRECTION as readonly string[]).includes(value)
    ? (value as QuotaDirection)
    : null;
}

function asTaskState(value: unknown): TaskState {
  return typeof value === "string" && (TASK_STATES as readonly string[]).includes(value)
    ? (value as TaskState)
    : "unknown";
}

function asSignal(value: unknown): SignalConfidence {
  return typeof value === "string" && (SIGNAL as readonly string[]).includes(value)
    ? (value as SignalConfidence)
    : "unknown";
}

function fallbackTaskAlias(state: TaskState): string {
  if (state === "unknown") return "task-unknown";
  return `task-${state}`;
}

function sanitizeQuota(value: unknown): WatchLiteQuota | null {
  if (!isRecord(value)) return null;
  if (typeof value.opaqueId !== "string" || !SUB_OPAQUE.test(value.opaqueId)) return null;
  const publicAlias =
    typeof value.publicAlias === "string" && isAllowedPublicAlias(value.publicAlias)
      ? value.publicAlias
      : "quota-selected";
  const lastValidPct = asPct(value.lastValidPct);
  const lastValidAt = parseIso(value.lastValidAt);
  const lastValidConfidence =
    value.lastValidConfidence == null ? null : asConfidence(value.lastValidConfidence);
  return {
    opaqueId: value.opaqueId,
    publicAlias,
    pct: asPct(value.pct),
    direction: asDirection(value.direction),
    windowLabel: asWindowLabel(value.windowLabel),
    windowMs: asWindowMs(value.windowMs),
    resetsAt: parseIso(value.resetsAt),
    confidence: asConfidence(value.confidence),
    lastValidPct,
    lastValidAt,
    lastValidConfidence,
    lastValidDirection: asDirection(value.lastValidDirection),
    lastValidWindowLabel: asWindowLabel(value.lastValidWindowLabel),
    lastValidWindowMs: asWindowMs(value.lastValidWindowMs),
    evidenceMissing: value.evidenceMissing === true,
  };
}

function sanitizeTask(value: unknown): WatchLiteTask | null {
  if (!isRecord(value)) return null;
  if (typeof value.opaqueId !== "string" || !RUN_OPAQUE.test(value.opaqueId)) return null;
  const state = asTaskState(value.state);
  const publicAlias =
    typeof value.publicAlias === "string" && isAllowedPublicAlias(value.publicAlias)
      ? value.publicAlias
      : fallbackTaskAlias(state);
  return {
    opaqueId: value.opaqueId,
    publicAlias,
    state,
    stateConfidence: asSignal(value.stateConfidence),
    waitReason: state === "wait" && value.waitReason === "needs_input" ? "needs_input" : null,
    waitIsPermissionApproval: false,
    idleIsSuccess: false,
    lastActivityAt: parseIso(value.lastActivityAt),
  };
}

function taskRecordIdentity(task: WatchLiteTask): string {
  return JSON.stringify([
    task.opaqueId,
    task.publicAlias,
    task.state,
    task.stateConfidence,
    task.waitReason,
    task.waitIsPermissionApproval,
    task.idleIsSuccess,
    task.lastActivityAt,
  ]);
}

function lastActivityMs(value: string | null): number | null {
  if (value == null) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function orderProjectedTasks(tasks: readonly WatchLiteTask[]): WatchLiteTask[] {
  return [...tasks].sort((a, b) => {
    const aMs = lastActivityMs(a.lastActivityAt);
    const bMs = lastActivityMs(b.lastActivityAt);
    if (aMs === null && bMs === null) {
      return a.opaqueId < b.opaqueId ? -1 : a.opaqueId > b.opaqueId ? 1 : 0;
    }
    if (aMs === null) return 1;
    if (bMs === null) return -1;
    if (aMs !== bMs) return bMs - aMs;
    return a.opaqueId < b.opaqueId ? -1 : a.opaqueId > b.opaqueId ? 1 : 0;
  });
}

function uniqueCachedTasks(tasks: readonly WatchLiteTask[]): { trusted: boolean; tasks: WatchLiteTask[] } {
  const identityById = new Map<string, string>();
  const out: WatchLiteTask[] = [];
  for (const task of tasks) {
    const identity = taskRecordIdentity(task);
    const seen = identityById.get(task.opaqueId);
    if (seen === undefined) {
      identityById.set(task.opaqueId, identity);
      out.push(task);
      continue;
    }
    if (seen !== identity) {
      return { trusted: false, tasks: [] };
    }
  }
  return { trusted: true, tasks: orderProjectedTasks(out) };
}

export function parsePreviousCache(value: unknown): PreviousCache | null {
  if (!isRecord(value)) return null;
  const freshness = isRecord(value.freshness) ? value.freshness : null;
  const sanitized = Array.isArray(value.tasks)
    ? value.tasks.flatMap((item) => {
        const task = sanitizeTask(item);
        return task ? [task] : [];
      })
    : [];
  const unique = uniqueCachedTasks(sanitized);
  const quota = sanitizeQuota(value.quota);
  return {
    quota,
    tasks: unique.tasks,
    tasksTrusted: unique.trusted,
    generatedAt: parseIso(freshness?.generatedAt),
    hostSeenAt: parseIso(freshness?.hostSeenAt),
    lastValidAt: parseIso(freshness?.lastValidAt) ?? quota?.lastValidAt ?? null,
    sourceSampledAt: parseIso(freshness?.sourceSampledAt),
    taskSourceSampledAt: parseIso(freshness?.taskSourceSampledAt),
  };
}

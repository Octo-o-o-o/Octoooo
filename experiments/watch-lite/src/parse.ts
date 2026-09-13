import { FIXED_PUBLIC_ALIASES, SNAPSHOT_SCHEMA_V2, type QuotaConfidence, type QuotaDirection } from "./types.js";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 严格带时区日期时间；同时验证日历日期，避免 Date.parse 将越界日期归一化。 */
const STRICT_ISO_OFFSET_DATETIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

export function parseIso(value: unknown): string | null {
  if (typeof value !== "string" || !STRICT_ISO_OFFSET_DATETIME.test(value)) return null;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > days[month - 1]! ||
      Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 ||
      Number(value.slice(17, 19)) > 59) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? value : null;
}

export type ParsedWindow = {
  key: string | null;
  pct: number;
  resetsAt: string | null;
};

export type ParsedSubscription = {
  sourceId: string;
  windows: ParsedWindow[];
  confidence: QuotaConfidence;
};

export type ParsedRun = {
  sourceId: string;
  hostId: string;
  state: "active" | "wait" | "idle" | "done" | "fail";
  stateConfidence: "direct" | "derived";
  waitReason: "needs_input" | null;
  lastActivityAt: string | null;
};

export type ParsedHost = {
  id: string;
  status: "ok" | "stale";
  seenAt: string;
};

export type ParsedSnapshot = {
  generatedAt: string | null;
  hostSeenAt: string | null;
  staleHosts: string[];
  hosts: ParsedHost[];
  knownHostIds: string[];
  freshnessTrusted: boolean;
  hostsTrusted: boolean;
  subscriptions: ParsedSubscription[];
  runs: ParsedRun[];
  runsTrusted: boolean;
};

export type ParseSnapshotResult =
  | { ok: true; snapshot: ParsedSnapshot }
  | { ok: false; error: "invalid_version" | "malformed" | "not_object" };

const CONFIDENCE: readonly QuotaConfidence[] = ["live", "cached", "stale", "error", "none", "unknown"];
const RUN_STATES = ["active", "wait", "idle", "done", "fail"] as const;
const SIGNAL = ["direct", "derived"] as const;
const INITIATORS = ["human", "agent", "machine"] as const;
const HOST_OS = ["darwin", "linux", "win32"] as const;
const HOST_STATUS = ["ok", "stale"] as const;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function asConfidence(value: unknown): QuotaConfidence {
  return typeof value === "string" && (CONFIDENCE as readonly string[]).includes(value)
    ? (value as QuotaConfidence)
    : "unknown";
}

function parsePct(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value < 0 || value > 100) return null;
  return value;
}

function parseWindows(value: unknown): ParsedWindow[] {
  if (!Array.isArray(value)) return [];
  const out: ParsedWindow[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const pct = parsePct(item.pct);
    if (pct === null) continue;
    const key = typeof item.key === "string" && item.key ? item.key : null;
    out.push({ key, pct, resetsAt: parseIso(item.resetsAt) });
  }
  return out;
}

function parseSubscription(value: unknown): ParsedSubscription | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || !value.id) return null;
  return {
    sourceId: value.id,
    windows: parseWindows(value.windows),
    confidence: asConfidence(value.confidence),
  };
}

function parseRun(value: unknown): ParsedRun | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.id)) return null;
  if (!isNonEmptyString(value.hostId)) return null;
  if (!isNonEmptyString(value.tool)) return null;
  if (!isNonEmptyString(value.title)) return null;
  if (typeof value.state !== "string" || !(RUN_STATES as readonly string[]).includes(value.state)) {
    return null;
  }
  const state = value.state as ParsedRun["state"];
  if (typeof value.initiator !== "string" || !(INITIATORS as readonly string[]).includes(value.initiator)) {
    return null;
  }
  if (
    typeof value.initiatorConfidence !== "string" ||
    !(SIGNAL as readonly string[]).includes(value.initiatorConfidence)
  ) {
    return null;
  }
  if (
    typeof value.stateConfidence !== "string" ||
    !(SIGNAL as readonly string[]).includes(value.stateConfidence)
  ) {
    return null;
  }
  const stateConfidence = value.stateConfidence as ParsedRun["stateConfidence"];
  if (state === "wait") {
    if (stateConfidence !== "direct") return null;
    if (value.waitReason !== "needs_input") return null;
  } else if (Object.hasOwn(value, "waitReason") && value.waitReason !== undefined) {
    return null;
  }

  let lastActivityAt: string | null = null;
  if (Object.hasOwn(value, "lastActivityAt") && value.lastActivityAt != null) {
    lastActivityAt = parseIso(value.lastActivityAt);
    if (!lastActivityAt) return null;
  }

  return {
    sourceId: value.id,
    hostId: value.hostId,
    state,
    stateConfidence,
    waitReason: state === "wait" ? "needs_input" : null,
    lastActivityAt,
  };
}

function runRecordIdentity(value: Record<string, unknown>, parsed: ParsedRun): string {
  return JSON.stringify([
    parsed.sourceId,
    parsed.hostId,
    value.tool,
    value.title,
    parsed.state,
    value.initiator,
    value.initiatorConfidence,
    parsed.stateConfidence,
    parsed.waitReason,
    parsed.lastActivityAt,
  ]);
}

function parseRunsCollection(raw: unknown, present: boolean): { trusted: boolean; runs: ParsedRun[] } {
  if (!present || !Array.isArray(raw)) {
    return { trusted: false, runs: [] };
  }
  const runs: ParsedRun[] = [];
  const identityById = new Map<string, string>();
  for (const item of raw) {
    if (!isRecord(item)) {
      return { trusted: false, runs: [] };
    }
    const parsed = parseRun(item);
    if (!parsed) {
      return { trusted: false, runs: [] };
    }
    const identity = runRecordIdentity(item, parsed);
    const seen = identityById.get(parsed.sourceId);
    if (seen === undefined) {
      identityById.set(parsed.sourceId, identity);
      runs.push(parsed);
      continue;
    }
    if (seen !== identity) {
      return { trusted: false, runs: [] };
    }
  }
  return { trusted: true, runs };
}

function parseFreshness(value: unknown): { trusted: boolean; staleHosts: string[] } {
  if (!isRecord(value)) return { trusted: false, staleHosts: [] };
  if (
    typeof value.oldestHostMs !== "number" ||
    !Number.isInteger(value.oldestHostMs) ||
    value.oldestHostMs < 0
  ) {
    return { trusted: false, staleHosts: [] };
  }
  if (!Array.isArray(value.staleHosts)) return { trusted: false, staleHosts: [] };
  const staleHosts: string[] = [];
  for (const id of value.staleHosts) {
    if (!isNonEmptyString(id)) return { trusted: false, staleHosts: [] };
    staleHosts.push(id);
  }
  return { trusted: true, staleHosts };
}

function parseHost(value: unknown): ParsedHost | null {
  if (!isRecord(value)) return null;
  if (!isNonEmptyString(value.id)) return null;
  if (!isNonEmptyString(value.label)) return null;
  if (typeof value.os !== "string" || !(HOST_OS as readonly string[]).includes(value.os)) {
    return null;
  }
  const seenAt = parseIso(value.seenAt);
  if (!seenAt) return null;
  if (typeof value.status !== "string" || !(HOST_STATUS as readonly string[]).includes(value.status)) {
    return null;
  }
  return {
    id: value.id,
    status: value.status as ParsedHost["status"],
    seenAt,
  };
}

function hostRecordIdentity(value: Record<string, unknown>, parsed: ParsedHost): string {
  return JSON.stringify([parsed.id, value.label, value.os, parsed.seenAt, parsed.status]);
}

function latestHostSeenAt(hosts: readonly ParsedHost[]): string | null {
  let bestMs = Number.NEGATIVE_INFINITY;
  let best: string | null = null;
  for (const host of hosts) {
    const ms = Date.parse(host.seenAt);
    if (!Number.isFinite(ms)) continue;
    if (best === null || ms > bestMs || (ms === bestMs && host.seenAt > best)) {
      bestMs = ms;
      best = host.seenAt;
    }
  }
  return best;
}

function parseHostsCollection(
  raw: unknown,
  present: boolean,
): { trusted: boolean; hosts: ParsedHost[] } {
  if (!present || !Array.isArray(raw)) {
    return { trusted: false, hosts: [] };
  }
  const hosts: ParsedHost[] = [];
  const identityById = new Map<string, string>();
  for (const item of raw) {
    if (!isRecord(item)) return { trusted: false, hosts: [] };
    const parsed = parseHost(item);
    if (!parsed) return { trusted: false, hosts: [] };
    const identity = hostRecordIdentity(item, parsed);
    const seen = identityById.get(parsed.id);
    if (seen === undefined) {
      identityById.set(parsed.id, identity);
      hosts.push(parsed);
      continue;
    }
    if (seen !== identity) {
      return { trusted: false, hosts: [] };
    }
  }
  return { trusted: true, hosts };
}

export function parseSnapshot(input: unknown): ParseSnapshotResult {
  if (!isRecord(input)) {
    return { ok: false, error: "not_object" };
  }
  const rec = input;
  if (rec.schema !== SNAPSHOT_SCHEMA_V2) {
    return { ok: false, error: "invalid_version" };
  }

  const parsedFreshness = parseFreshness(rec.freshness);
  const parsedHosts = parseHostsCollection(rec.hosts, Object.hasOwn(rec, "hosts"));
  const hostSeenAt = parsedHosts.trusted ? latestHostSeenAt(parsedHosts.hosts) : null;

  const subscriptions: ParsedSubscription[] = [];
  if (Array.isArray(rec.subscriptions)) {
    for (const item of rec.subscriptions) {
      const parsed = parseSubscription(item);
      if (parsed) subscriptions.push(parsed);
    }
  }

  const parsedRuns = parseRunsCollection(rec.runs, Object.hasOwn(rec, "runs"));

  return {
    ok: true,
    snapshot: {
      generatedAt: parseIso(rec.generatedAt),
      hostSeenAt,
      staleHosts: parsedFreshness.staleHosts,
      hosts: parsedHosts.hosts,
      knownHostIds: parsedHosts.hosts.map((host) => host.id),
      freshnessTrusted: parsedFreshness.trusted,
      hostsTrusted: parsedHosts.trusted,
      subscriptions,
      runs: parsedRuns.runs,
      runsTrusted: parsedRuns.trusted,
    },
  };
}

export type ParsedEvidence = {
  forSourceId: string;
  sampledAt: string;
  direction: QuotaDirection;
  windowDurationMs: number;
  windowKey: string | null;
};

function parseOneEvidence(value: unknown): ParsedEvidence | null {
  if (!isRecord(value)) return null;
  if (value.synthetic !== true) return null;
  if (value.notInSnapshotV2 !== true) return null;
  if (value.kind === "task-source") return null;
  if (value.kind != null && value.kind !== "quota") return null;
  if (typeof value.forSourceId !== "string" || !value.forSourceId) return null;
  const sampledAt = parseIso(value.sampledAt);
  if (!sampledAt) return null;
  if (value.direction !== "used" && value.direction !== "remaining") return null;
  if (typeof value.windowDurationMs !== "number" || !Number.isFinite(value.windowDurationMs) || value.windowDurationMs <= 0) {
    return null;
  }
  return {
    forSourceId: value.forSourceId,
    sampledAt,
    direction: value.direction,
    windowDurationMs: value.windowDurationMs,
    windowKey: typeof value.windowKey === "string" && value.windowKey ? value.windowKey : null,
  };
}

export function parseEvidenceList(value: unknown): ParsedEvidence[] {
  if (value == null) return [];
  const items = Array.isArray(value) ? value : [value];
  const out: ParsedEvidence[] = [];
  for (const item of items) {
    const parsed = parseOneEvidence(item);
    if (parsed) out.push(parsed);
  }
  return out;
}

export function parseTaskSourceSampledAt(value: unknown): string | null {
  if (value == null) return null;
  const items = Array.isArray(value) ? value : [value];
  let chosen: string | null = null;
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item.synthetic !== true) continue;
    if (item.notInSnapshotV2 !== true) continue;
    if (item.kind !== "task-source") continue;
    const sampledAt = parseIso(item.sampledAt);
    if (!sampledAt) continue;
    if (chosen === null) {
      chosen = sampledAt;
      continue;
    }
    if (sampledAt !== chosen) return null;
  }
  return chosen;
}

const SYNTHETIC_ALIAS = /^demo-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isAllowedPublicAlias(value: string): boolean {
  return (FIXED_PUBLIC_ALIASES as readonly string[]).includes(value) || SYNTHETIC_ALIAS.test(value);
}

export function parsePublicAliases(value: unknown): Map<string, string> {
  const out = new Map<string, string>();
  if (!isRecord(value)) return out;
  for (const [sourceId, alias] of Object.entries(value)) {
    if (typeof alias !== "string" || !isAllowedPublicAlias(alias)) continue;
    if (!sourceId) continue;
    out.set(sourceId, alias);
  }
  return out;
}

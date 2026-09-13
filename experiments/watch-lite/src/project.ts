import { countsCurrency, evaluateFreshnessKind, windowLabelFromMs } from "./freshness.js";
import { opaqueId } from "./opaque-id.js";
import {
  parseEvidenceList,
  parseIso,
  parsePublicAliases,
  parseSnapshot,
  parseTaskSourceSampledAt,
  type ParsedEvidence,
  type ParsedHost,
  type ParsedRun,
  type ParsedSubscription,
  type ParsedWindow,
} from "./parse.js";
import { orderProjectedTasks, parsePreviousCache, type PreviousCache } from "./previous-cache.js";
import {
  PROJECTION_SCHEMA_V1,
  SNAPSHOT_SCHEMA_V2,
  type ClockMode,
  type Connectivity,
  type ProjectRequest,
  type QuotaConfidence,
  type WatchLiteProjection,
  type WatchLiteQuota,
  type WatchLiteTask,
} from "./types.js";

function taskAlias(state: ParsedRun["state"], mapped: string | undefined): string {
  if (mapped) return mapped;
  return `task-${state}`;
}

function lastValidSampleIdentity(quota: WatchLiteQuota | null): {
  direction: NonNullable<WatchLiteQuota["direction"]>;
  windowLabel: string;
  windowMs: number;
} | null {
  if (!quota || quota.lastValidPct == null) return null;
  const direction = quota.lastValidDirection ?? (quota.evidenceMissing ? null : quota.direction);
  const windowLabel = quota.lastValidWindowLabel ?? (quota.evidenceMissing ? null : quota.windowLabel);
  const windowMs = quota.lastValidWindowMs ?? (quota.evidenceMissing ? null : quota.windowMs);
  if (direction == null || windowLabel == null || windowMs == null) return null;
  return { direction, windowLabel, windowMs };
}

function copyLastValid(prior: WatchLiteQuota | null): Pick<
  WatchLiteQuota,
  | "lastValidPct"
  | "lastValidAt"
  | "lastValidConfidence"
  | "lastValidDirection"
  | "lastValidWindowLabel"
  | "lastValidWindowMs"
> {
  const identity = lastValidSampleIdentity(prior);
  return {
    lastValidPct: prior?.lastValidPct ?? null,
    lastValidAt: prior?.lastValidAt ?? null,
    lastValidConfidence: prior?.lastValidConfidence ?? prior?.confidence ?? null,
    lastValidDirection: identity?.direction ?? null,
    lastValidWindowLabel: identity?.windowLabel ?? null,
    lastValidWindowMs: identity?.windowMs ?? null,
  };
}

function demoteLive(confidence: QuotaConfidence): QuotaConfidence {
  return confidence === "live" ? "stale" : confidence;
}

function demoteKind(
  kind: ReturnType<typeof evaluateFreshnessKind>,
  usedPrevious: boolean,
  availability: Connectivity,
): ReturnType<typeof evaluateFreshnessKind> {
  if (usedPrevious && kind === "fresh") {
    return availability === "offline" ? "offline" : "stale";
  }
  return kind;
}

function requestedSourceId(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asClockMode(value: unknown): ClockMode {
  return value === "demo" ? "demo" : "real";
}

function asConnectivity(value: unknown): Connectivity {
  return value === "online" || value === "offline" || value === "unknown" ? value : "unknown";
}

function quotaForIdentity(previous: WatchLiteQuota | null, opaque: string): WatchLiteQuota | null {
  if (!previous || previous.opaqueId !== opaque) return null;
  return previous;
}

function unknownConfidence(confidence: QuotaConfidence): QuotaConfidence {
  return confidence === "live" || confidence === "cached" ? "unknown" : confidence;
}

function completeCurrentSample(quota: WatchLiteQuota | null): WatchLiteQuota | null {
  if (!quota || quota.evidenceMissing) return null;
  if (quota.pct == null || quota.direction == null || quota.windowLabel == null || quota.windowMs == null) {
    return null;
  }
  return quota;
}

function bindQuotaFields(args: {
  opaqueId: string;
  publicAlias: string;
  prior: WatchLiteQuota | null;
  replayCompleteCurrent: boolean;
  currentConfidence: QuotaConfidence;
}): WatchLiteQuota {
  const lastValid = copyLastValid(args.prior);
  const current = args.replayCompleteCurrent ? completeCurrentSample(args.prior) : null;
  return {
    opaqueId: args.opaqueId,
    publicAlias: args.publicAlias,
    pct: current?.pct ?? null,
    direction: current?.direction ?? null,
    windowLabel: current?.windowLabel ?? null,
    windowMs: current?.windowMs ?? null,
    resetsAt: current?.resetsAt ?? null,
    confidence: current ? demoteLive(current.confidence) : unknownConfidence(args.currentConfidence),
    ...lastValid,
    evidenceMissing: current == null,
  };
}

function quotaForRequestIdentity(args: {
  sourceId: string | null;
  aliases: Map<string, string>;
  previous: WatchLiteQuota | null;
  replayCompleteCurrent: boolean;
  currentConfidence: QuotaConfidence;
}): WatchLiteQuota | null {
  if (args.sourceId) {
    const opaque = opaqueId("sub", args.sourceId);
    const prior = quotaForIdentity(args.previous, opaque);
    return bindQuotaFields({
      opaqueId: opaque,
      publicAlias: args.aliases.get(args.sourceId) ?? prior?.publicAlias ?? "quota-selected",
      prior,
      replayCompleteCurrent: args.replayCompleteCurrent,
      currentConfidence: args.currentConfidence,
    });
  }
  if (!args.previous) return null;
  return bindQuotaFields({
    opaqueId: args.previous.opaqueId,
    publicAlias: args.previous.publicAlias,
    prior: args.previous,
    replayCompleteCurrent: args.replayCompleteCurrent,
    currentConfidence: args.currentConfidence,
  });
}

function sameQuotaSample(
  prior: WatchLiteQuota | null,
  sample: {
    opaqueId: string;
    direction: NonNullable<WatchLiteQuota["direction"]>;
    windowMs: number;
    windowLabel: string | null;
  },
): boolean {
  if (!prior) return false;
  if (prior.opaqueId !== sample.opaqueId) return false;
  const identity = lastValidSampleIdentity(prior);
  if (!identity) return false;
  if (identity.direction !== sample.direction) return false;
  if (identity.windowMs !== sample.windowMs) return false;
  if (identity.windowLabel !== sample.windowLabel) return false;
  return true;
}

function sameWindowSample(a: ParsedWindow, b: ParsedWindow): boolean {
  return a.key === b.key && a.pct === b.pct && a.resetsAt === b.resetsAt;
}

function uniqueWindowSample(windows: readonly ParsedWindow[]): ParsedWindow | null {
  const first = windows[0];
  if (!first) return null;
  for (const item of windows) {
    if (!sameWindowSample(first, item)) return null;
  }
  return first;
}

function windowSetIdentity(windows: readonly ParsedWindow[]): string {
  const byKey = new Map<string, ParsedWindow[]>();
  for (const window of windows) {
    const key = window.key ?? "";
    const group = byKey.get(key);
    if (group) group.push(window);
    else byKey.set(key, [window]);
  }
  return [...byKey.keys()]
    .sort()
    .map((key) => {
      const unique = uniqueWindowSample(byKey.get(key) ?? []);
      if (!unique) return `${key}:*`;
      return `${key}:${unique.pct}:${unique.resetsAt ?? ""}`;
    })
    .join("|");
}

function subscriptionSampleIdentity(sub: ParsedSubscription): string {
  return `${sub.confidence}|${windowSetIdentity(sub.windows)}`;
}

function uniqueConfidence(items: readonly ParsedSubscription[]): QuotaConfidence {
  const first = items[0]?.confidence ?? "unknown";
  return items.every((item) => item.confidence === first) ? first : "unknown";
}

type SubscriptionIdentity = ParsedSubscription & { identityConflict: boolean };

function uniqueSubscriptionIdentities(
  subscriptions: readonly ParsedSubscription[],
): SubscriptionIdentity[] {
  const order: string[] = [];
  const groups = new Map<string, ParsedSubscription[]>();
  for (const sub of subscriptions) {
    const group = groups.get(sub.sourceId);
    if (!group) {
      order.push(sub.sourceId);
      groups.set(sub.sourceId, [sub]);
    } else {
      group.push(sub);
    }
  }
  return order.map((sourceId) => {
    const group = groups.get(sourceId) as ParsedSubscription[];
    const first = group[0] as ParsedSubscription;
    const token = subscriptionSampleIdentity(first);
    return {
      sourceId,
      windows: first.windows,
      confidence: uniqueConfidence(group),
      identityConflict: group.some((item) => subscriptionSampleIdentity(item) !== token),
    };
  });
}

function bindWindow(sub: ParsedSubscription, evidence: ParsedEvidence): ParsedWindow | null {
  const label = windowLabelFromMs(evidence.windowDurationMs);
  if (evidence.windowKey && label && evidence.windowKey !== label) return null;
  const wanted = evidence.windowKey ?? label;
  if (wanted) {
    const keyed = sub.windows.filter((item) => item.key === wanted);
    if (keyed.length > 0) return uniqueWindowSample(keyed);
  }
  if (sub.windows.length === 1 && (!evidence.windowKey || sub.windows[0]?.key === null)) return uniqueWindowSample(sub.windows);
  return null;
}

function quotaEvidenceIdentity(item: ParsedEvidence, window: ParsedWindow): string {
  const boundKey = window.key ?? windowLabelFromMs(item.windowDurationMs) ?? "";
  return `${item.direction}|${item.windowDurationMs}|${boundKey}|${item.sampledAt}`;
}

function resolveQuotaEvidence(
  sub: ParsedSubscription,
  evidence: ParsedEvidence[],
): { evidence: ParsedEvidence; window: ParsedWindow } | null {
  let chosen: { evidence: ParsedEvidence; window: ParsedWindow } | null = null;
  let identity: string | null = null;
  for (const item of evidence) {
    if (item.forSourceId !== sub.sourceId) continue;
    const window = bindWindow(sub, item);
    if (!window) continue;
    const nextIdentity = quotaEvidenceIdentity(item, window);
    if (identity === null) {
      identity = nextIdentity;
      chosen = { evidence: item, window };
      continue;
    }
    if (nextIdentity !== identity) return null;
  }
  return chosen;
}

function staleHostIdSet(staleHosts: readonly string[], hosts: readonly ParsedHost[]): Set<string> {
  const out = new Set(staleHosts);
  for (const host of hosts) {
    if (host.status !== "ok") out.add(host.id);
  }
  return out;
}

function isCurrentHostRun(
  run: ParsedRun,
  staleHosts: ReadonlySet<string>,
  knownHostIds: ReadonlySet<string>,
  hostsTrusted: boolean,
): boolean {
  if (!run.hostId) return false;
  if (staleHosts.has(run.hostId)) return false;
  if (hostsTrusted && !knownHostIds.has(run.hostId)) return false;
  return true;
}

function emptyProjection(args: {
  nowIso: string;
  clockMode: ClockMode;
  availability: Connectivity;
  version: WatchLiteProjection["input"]["version"];
  error: WatchLiteProjection["input"]["error"];
  usedPrevious: boolean;
  previous: PreviousCache | null;
  generatedAt: string | null;
  hostSeenAt: string | null;
  selectedSourceId: string | null;
  aliases: Map<string, string>;
}): WatchLiteProjection {
  const previous = args.previous;
  const boundQuota = args.selectedSourceId
    ? quotaForIdentity(previous?.quota ?? null, opaqueId("sub", args.selectedSourceId))
    : (previous?.quota ?? null);
  const sameIdentity = args.selectedSourceId == null || boundQuota !== null;
  const quota = quotaForRequestIdentity({
    sourceId: args.selectedSourceId,
    aliases: args.aliases,
    previous: previous?.quota ?? null,
    replayCompleteCurrent: true,
    currentConfidence: "unknown",
  });
  const sourceSampledAt = sameIdentity ? (previous?.sourceSampledAt ?? null) : null;
  const taskSourceSampledAt = previous?.taskSourceSampledAt ?? null;
  const nowMs = Date.parse(args.nowIso);
  const kind = demoteKind(
    evaluateFreshnessKind({
      nowMs,
      sourceSampledAt,
      availability: args.availability,
    }),
    args.usedPrevious,
    args.availability,
  );
  const taskKind = demoteKind(
    evaluateFreshnessKind({
      nowMs,
      sourceSampledAt: taskSourceSampledAt,
      availability: args.availability,
    }),
    args.usedPrevious,
    args.availability,
  );
  const tasksTrusted = previous == null || previous.tasksTrusted;
  const tasks = tasksTrusted ? (previous?.tasks ?? []) : [];
  const countsAre = tasksTrusted ? countsCurrency(taskKind) : "unknown";
  return {
    schema: PROJECTION_SCHEMA_V1,
    demo: true,
    clockMode: args.clockMode,
    evaluatedAt: args.nowIso,
    availability: args.availability,
    input: {
      accepted: false,
      version: args.version,
      error: args.error,
      usedPrevious: args.usedPrevious,
    },
    freshness: {
      kind,
      sourceSampledAt,
      taskSourceSampledAt,
      generatedAt: args.generatedAt,
      hostSeenAt: args.hostSeenAt,
      lastValidAt: quota?.lastValidAt ?? (sameIdentity ? previous?.lastValidAt ?? null : null),
      generatedAtIsNotSourceFresh: true,
      hostSeenIsNotSourceFresh: true,
    },
    quota,
    tasks,
    counts: {
      active: countsAre === "unknown" ? null : countState(tasks, "active"),
      waitingInput: countsAre === "unknown" ? null : countWaiting(tasks),
      countsAre,
    },
  };
}

function countState(tasks: WatchLiteTask[], state: WatchLiteTask["state"]): number {
  return tasks.filter((task) => task.state === state).length;
}

function countWaiting(tasks: WatchLiteTask[]): number {
  return tasks.filter((task) => task.state === "wait" && task.waitReason === "needs_input").length;
}

function projectTasks(runs: ParsedRun[], aliases: Map<string, string>): WatchLiteTask[] {
  return orderProjectedTasks(
    runs.map((run) => ({
      opaqueId: opaqueId("run", run.sourceId),
      publicAlias: taskAlias(run.state, aliases.get(run.sourceId)),
      state: run.state,
      stateConfidence: run.stateConfidence,
      waitReason: run.waitReason,
      waitIsPermissionApproval: false,
      idleIsSuccess: false,
      lastActivityAt: run.lastActivityAt,
    })),
  );
}

function pickSubscription(
  subscriptions: SubscriptionIdentity[],
  evidence: ParsedEvidence[],
  selectedSourceId: string | null,
): SubscriptionIdentity | null {
  if (selectedSourceId) {
    return subscriptions.find((item) => item.sourceId === selectedSourceId) ?? null;
  }
  const evidencedIds = new Set(evidence.map((item) => item.forSourceId));
  const evidenced = subscriptions.filter((item) => evidencedIds.has(item.sourceId));
  if (evidenced.length === 1) return evidenced[0] ?? null;
  if (evidenced.length > 1) return null;
  return subscriptions.length === 1 ? (subscriptions[0] ?? null) : null;
}

function projectQuota(
  sub: SubscriptionIdentity | null,
  evidence: ParsedEvidence[],
  aliases: Map<string, string>,
  previous: WatchLiteQuota | null,
  selectedSourceId: string | null,
): WatchLiteQuota | null {
  if (!sub) {
    if (!selectedSourceId) return null;
    return quotaForRequestIdentity({
      sourceId: selectedSourceId,
      aliases,
      previous,
      replayCompleteCurrent: false,
      currentConfidence: "unknown",
    });
  }
  if (sub.identityConflict) {
    return quotaForRequestIdentity({
      sourceId: sub.sourceId,
      aliases,
      previous,
      replayCompleteCurrent: false,
      currentConfidence: sub.confidence,
    });
  }
  const match = resolveQuotaEvidence(sub, evidence);
  if (!match) {
    return quotaForRequestIdentity({
      sourceId: sub.sourceId,
      aliases,
      previous,
      replayCompleteCurrent: false,
      currentConfidence: sub.confidence,
    });
  }
  const opaque = opaqueId("sub", sub.sourceId);
  const prior = quotaForIdentity(previous, opaque);
  const publicAlias = aliases.get(sub.sourceId) ?? "quota-selected";
  const direction = match.evidence.direction;
  const windowMs = match.evidence.windowDurationMs;
  const windowLabel = windowLabelFromMs(windowMs);
  const reusablePrior = sameQuotaSample(prior, { opaqueId: opaque, direction, windowMs, windowLabel })
    ? prior
    : null;

  const pct = match.window.pct;
  const usablePct = sub.confidence !== "error" && sub.confidence !== "none" ? pct : null;
  const retained = usablePct !== null ? null : copyLastValid(reusablePrior);

  return {
    opaqueId: opaque,
    publicAlias,
    pct: usablePct,
    direction,
    windowLabel,
    windowMs,
    resetsAt: match.window.resetsAt,
    confidence: sub.confidence,
    lastValidPct: usablePct ?? retained?.lastValidPct ?? null,
    lastValidAt: usablePct !== null ? match.evidence.sampledAt : retained?.lastValidAt ?? null,
    lastValidConfidence: usablePct !== null ? sub.confidence : retained?.lastValidConfidence ?? null,
    lastValidDirection: usablePct !== null ? direction : retained?.lastValidDirection ?? null,
    lastValidWindowLabel: usablePct !== null ? windowLabel : retained?.lastValidWindowLabel ?? null,
    lastValidWindowMs: usablePct !== null ? windowMs : retained?.lastValidWindowMs ?? null,
    evidenceMissing: false,
  };
}

export function projectWatchLite(request: ProjectRequest): WatchLiteProjection {
  const clockMode = asClockMode(request.clockMode);
  const availability = asConnectivity(request.connectivity);
  const nowIso = parseIso(request.now) ?? new Date().toISOString();
  const previous = parsePreviousCache(request.previous);
  const aliases = parsePublicAliases(request.publicAliases);
  const selected = requestedSourceId(request.selectedSourceId);
  const parsed = parseSnapshot(request.snapshot);

  if (availability === "offline" && previous) {
    return emptyProjection({
      nowIso,
      clockMode,
      availability,
      version: parsed.ok ? SNAPSHOT_SCHEMA_V2 : parsed.error === "invalid_version" ? "invalid" : "unknown",
      error: parsed.ok ? null : parsed.error,
      usedPrevious: true,
      previous,
      generatedAt: parsed.ok ? parsed.snapshot.generatedAt : previous.generatedAt,
      hostSeenAt: parsed.ok ? parsed.snapshot.hostSeenAt : previous.hostSeenAt,
      selectedSourceId: selected,
      aliases,
    });
  }

  if (!parsed.ok) {
    const version = parsed.error === "invalid_version" ? "invalid" : "unknown";
    return emptyProjection({
      nowIso,
      clockMode,
      availability,
      version,
      error: parsed.error,
      usedPrevious: previous !== null,
      previous,
      generatedAt: previous?.generatedAt ?? null,
      hostSeenAt: previous?.hostSeenAt ?? null,
      selectedSourceId: selected,
      aliases,
    });
  }

  const evidence = parseEvidenceList(request.evidence);
  const taskSourceSampledAt = parseTaskSourceSampledAt(request.evidence);
  const identities = uniqueSubscriptionIdentities(parsed.snapshot.subscriptions);
  const sub = pickSubscription(identities, evidence, selected);
  const quota = projectQuota(sub, evidence, aliases, previous?.quota ?? null, selected);
  const staleHosts = staleHostIdSet(parsed.snapshot.staleHosts, parsed.snapshot.hosts);
  const knownHostIds = new Set(parsed.snapshot.knownHostIds);
  const nowMs = Date.parse(nowIso);
  const sourceSampledAt = quota?.evidenceMissing === false ? quota.lastValidAt : null;
  const kind = evaluateFreshnessKind({
    nowMs,
    sourceSampledAt,
    availability,
  });
  const taskKind = evaluateFreshnessKind({
    nowMs,
    sourceSampledAt: taskSourceSampledAt,
    availability,
  });
  const hostCurrencyTrusted = parsed.snapshot.freshnessTrusted && parsed.snapshot.hostsTrusted;
  let countsAre: WatchLiteProjection["counts"]["countsAre"] =
    parsed.snapshot.runsTrusted && hostCurrencyTrusted ? countsCurrency(taskKind) : "unknown";
  let countableRuns: ParsedRun[];
  if (!parsed.snapshot.runsTrusted) {
    countableRuns = [];
  } else if (countsAre === "current") {
    const currentRuns = parsed.snapshot.runs.filter((run) =>
      isCurrentHostRun(run, staleHosts, knownHostIds, parsed.snapshot.hostsTrusted),
    );
    if (currentRuns.length === 0 && parsed.snapshot.runs.length > 0) {
      countsAre = "historical";
      countableRuns = parsed.snapshot.runs;
    } else {
      countableRuns = currentRuns;
    }
  } else {
    countableRuns = parsed.snapshot.runs;
  }
  const tasks = projectTasks(countableRuns, aliases);

  return {
    schema: PROJECTION_SCHEMA_V1,
    demo: true,
    clockMode,
    evaluatedAt: nowIso,
    availability,
    input: {
      accepted: true,
      version: SNAPSHOT_SCHEMA_V2,
      error: null,
      usedPrevious: false,
    },
    freshness: {
      kind,
      sourceSampledAt,
      taskSourceSampledAt,
      generatedAt: parsed.snapshot.generatedAt,
      hostSeenAt: parsed.snapshot.hostSeenAt,
      lastValidAt: quota?.lastValidAt ?? null,
      generatedAtIsNotSourceFresh: true,
      hostSeenIsNotSourceFresh: true,
    },
    quota,
    tasks,
    counts: {
      active: countsAre === "unknown" ? null : countState(tasks, "active"),
      waitingInput: countsAre === "unknown" ? null : countWaiting(tasks),
      countsAre,
    },
  };
}

export function serializeProjection(projection: WatchLiteProjection): string {
  return JSON.stringify(projection);
}

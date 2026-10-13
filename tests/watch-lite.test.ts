import { readFileSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  FIXED_PUBLIC_ALIASES,
  PROJECTION_SCHEMA_V1,
  opaqueId,
  projectWatchLite,
  serializeProjection,
  windowLabelFromMs,
  type WatchLiteProjection,
} from "../experiments/watch-lite/src/index.js";

import { parseIso } from "../experiments/watch-lite/src/parse.js";

const FIXTURES = join(process.cwd(), "experiments/watch-lite/fixtures");
const DEMO_NOW = "2026-09-05T12:00:00.000Z";

const SECRET_MARKERS = [
  "SECRET_HUB_ID_9f3a",
  "SECRET_HUB_LABEL_home-mac",
  "SECRET_HOST_mbp",
  "SECRET_HOST_LABEL",
  "SECRET_TOKENS",
  "SECRET_SUB_claude-home",
  "SECRET_TOOL_Claude",
  "SECRET_LABEL_Claude Home",
  "SECRET_PLAN_Max",
  "SECRET_RUN_r1",
  "SECRET_TITLE_Aindle Stage 1",
  "SECRET_PROJECT_Aindle",
  "SECRET_DETAIL_waiting question",
  "SECRET_PATH_/Users/wangyixiao/.codex/sessions/abc",
] as const;

const TIME_SECRET_MARKER = "SYNTHETIC_SECRET_MARKER";
const LEAKY_DATETIME = `Thu Jan 01 2026 00:00:00 GMT+0000 (${TIME_SECRET_MARKER})`;
const STRICT_ISO_NO_MS = "2026-09-05T12:00:00Z";
const STRICT_ISO_OFFSET = "2026-09-05T12:00:00.000+08:00";
const STRICT_ISO_OUTPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const REJECTED_DATETIMES = [
  "2026-09-05",
  "2026-09-05 12:00:00",
  "Sep 5 2026",
  "Thu, 01 Jan 2026 00:00:00 GMT",
  LEAKY_DATETIME,
  "2026-09-05T12:00:00",
  " 2026-09-05T12:00:00.000Z",
  "2026-09-05T12:00:00.000Z ",
] as const;

const SOURCE_FREE_TEXT = [
  "hub-src-mini",
  "Mac mini",
  "host-src-mbp",
  "MacBook Pro",
  "sub-src-claude-home",
  "sub-src-codex-personal",
  "Claude · Home",
  "个人 · MBP",
  "run-src-active-1",
  "run-src-wait-1",
  "run-src-idle-1",
  "Aindle Stage 1",
  "Windows agent 骨架",
  "等待提问",
  "Claude · Home · MBP · 16 min",
];

function loadJson(rel: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURES, rel), "utf8"));
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const DEMO_ALIASES = {
  ...(loadJson("aliases/demo.json") as Record<string, string>),
  "sub-src-codex-personal": "demo-quota-b",
};

const LAST_VALID_AT = "2026-09-05T11:58:00.000Z";

const CODEX_QUOTA_EVIDENCE = {
  synthetic: true,
  notInSnapshotV2: true,
  kind: "quota",
  forSourceId: "sub-src-codex-personal",
  sampledAt: LAST_VALID_AT,
  direction: "used" as const,
  windowDurationMs: 18_000_000,
  windowKey: "5h",
};

function projectFresh(overrides: Record<string, unknown> = {}): WatchLiteProjection {
  return projectWatchLite({
    snapshot: loadJson("snapshots/fresh.json"),
    evidence: loadJson("evidence/fresh.json"),
    publicAliases: loadJson("aliases/demo.json"),
    selectedSourceId: "sub-src-claude-home",
    now: DEMO_NOW,
    clockMode: "demo",
    connectivity: "online",
    ...overrides,
  });
}

function projectCodex(overrides: Record<string, unknown> = {}): WatchLiteProjection {
  return projectWatchLite({
    snapshot: loadJson("snapshots/fresh.json"),
    evidence: CODEX_QUOTA_EVIDENCE,
    publicAliases: DEMO_ALIASES,
    selectedSourceId: "sub-src-codex-personal",
    now: DEMO_NOW,
    clockMode: "demo",
    connectivity: "online",
    ...overrides,
  });
}

function snapshotWithoutClaude(): unknown {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
    subscriptions: Array<{ id: string }>;
  };
  snapshot.subscriptions = snapshot.subscriptions.filter((item) => item.id !== "sub-src-claude-home");
  return snapshot;
}

function snapshotEmptySubscriptions(): unknown {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
    subscriptions: unknown[];
    runs: unknown[];
  };
  snapshot.subscriptions = [];
  snapshot.runs = [];
  return snapshot;
}

function snapshotWithClaudeConfidence(confidence: string): unknown {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
    subscriptions: Array<{ id: string; confidence: string }>;
  };
  const sub = snapshot.subscriptions.find((item) => item.id === "sub-src-claude-home");
  if (!sub) throw new Error("missing claude subscription");
  sub.confidence = confidence;
  return snapshot;
}

function projectFreshRuns(runs: unknown, present = true): WatchLiteProjection {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as Record<string, unknown>;
  if (present) snapshot.runs = runs;
  else delete snapshot.runs;
  return projectWatchLite({
    snapshot,
    evidence: loadJson("evidence/fresh.json"),
    publicAliases: loadJson("aliases/demo.json"),
    selectedSourceId: "sub-src-claude-home",
    now: DEMO_NOW,
    clockMode: "demo",
    connectivity: "online",
  });
}

function projectFreshSnapshot(patch: (snapshot: Record<string, unknown>) => void): WatchLiteProjection {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as Record<string, unknown>;
  patch(snapshot);
  return projectWatchLite({
    snapshot,
    evidence: loadJson("evidence/fresh.json"),
    publicAliases: loadJson("aliases/demo.json"),
    selectedSourceId: "sub-src-claude-home",
    now: DEMO_NOW,
    clockMode: "demo",
    connectivity: "online",
  });
}

function projectMissingEvidence(previous: WatchLiteProjection, selectedSourceId: string): WatchLiteProjection {
  return projectWatchLite({
    snapshot: loadJson("snapshots/fresh.json"),
    publicAliases: DEMO_ALIASES,
    selectedSourceId,
    previous,
    now: DEMO_NOW,
    clockMode: "demo",
    connectivity: "online",
  });
}

function markFreshHostStale(snapshot: Record<string, unknown>): void {
  const hosts = snapshot.hosts as Array<{ status: string }>;
  const host = hosts[0];
  if (!host) throw new Error("missing host");
  host.status = "stale";
}

function dualAccountEvidence(): unknown[] {
  return [...(loadJson("evidence/fresh.json") as unknown[]), CODEX_QUOTA_EVIDENCE];
}

function bothOrders(a: unknown, b: unknown): unknown[][] {
  return [
    [a, b],
    [b, a],
  ];
}

function fixtureSubscription(sourceId: string): Record<string, unknown> {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
    subscriptions: Array<Record<string, unknown>>;
  };
  const sub = snapshot.subscriptions.find((item) => item.id === sourceId);
  if (!sub) throw new Error(`missing subscription ${sourceId}`);
  return cloneJson(sub);
}

function withWindowPct(sub: Record<string, unknown>, key: string, pct: number): Record<string, unknown> {
  const copy = cloneJson(sub);
  const windows = copy.windows as Array<{ key: string; pct: number }>;
  const window = windows.find((item) => item.key === key);
  if (!window) throw new Error(`missing window ${key}`);
  window.pct = pct;
  return copy;
}

function replaceSubscriptionRecords(sourceId: string, records: unknown[]): unknown[] {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
    subscriptions: Array<Record<string, unknown>>;
  };
  return snapshot.subscriptions.flatMap((item) => (item.id === sourceId ? records : [item]));
}

function fixtureRun(runId: string): Record<string, unknown> {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
    runs: Array<Record<string, unknown>>;
  };
  const run = snapshot.runs.find((item) => item.id === runId);
  if (!run) throw new Error(`missing run ${runId}`);
  return cloneJson(run);
}

function fixtureHost(hostId: string): Record<string, unknown> {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
    hosts: Array<Record<string, unknown>>;
  };
  const host = snapshot.hosts.find((item) => item.id === hostId);
  if (!host) throw new Error(`missing host ${hostId}`);
  return cloneJson(host);
}

const FROZEN_HOST_SEEN_AT = "2026-09-05T11:59:50.000Z";
const OLDER_HOST_SEEN_AT = "2026-09-05T10:00:00.000Z";

function replaceRunRecords(runId: string, records: unknown[]): unknown[] {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
    runs: Array<Record<string, unknown>>;
  };
  return snapshot.runs.flatMap((item) => (item.id === runId ? records : [item]));
}

function uniqueOpaqueIdCount(projection: WatchLiteProjection): number {
  return new Set(projection.tasks.map((task) => task.opaqueId)).size;
}

function expectUniqueTaskOpaqueIds(projection: WatchLiteProjection): void {
  expect(uniqueOpaqueIdCount(projection)).toBe(projection.tasks.length);
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  const out: T[][] = [];
  items.forEach((item, index) => {
    const rest = items.filter((_, i) => i !== index);
    for (const perm of permutations(rest)) {
      out.push([item, ...perm]);
    }
  });
  return out;
}

function arrangementsWithExactDuplicate<T>(items: readonly T[], extra: T): T[][] {
  return [
    ...permutations(items),
    [extra, ...items],
    [...items.slice(0, 1), extra, ...items.slice(1)],
    [...items, extra],
  ].map((arrangement) => cloneJson(arrangement));
}

function expectNormativeTaskOrder(projection: WatchLiteProjection): void {
  expectUniqueTaskOpaqueIds(projection);
  for (let i = 1; i < projection.tasks.length; i++) {
    const prev = projection.tasks[i - 1];
    const next = projection.tasks[i];
    if (!prev || !next) throw new Error("missing task");
    const prevMs = prev.lastActivityAt == null ? null : Date.parse(prev.lastActivityAt);
    const nextMs = next.lastActivityAt == null ? null : Date.parse(next.lastActivityAt);
    const prevOk = prevMs != null && Number.isFinite(prevMs);
    const nextOk = nextMs != null && Number.isFinite(nextMs);
    if (!prevOk && !nextOk) {
      expect(prev.opaqueId <= next.opaqueId).toBe(true);
      continue;
    }
    if (!prevOk) {
      throw new Error("null lastActivityAt must sort after timestamps");
    }
    if (!nextOk) continue;
    if (prevMs !== nextMs) {
      expect(prevMs).toBeGreaterThan(nextMs as number);
    } else {
      expect(prev.opaqueId < next.opaqueId).toBe(true);
    }
  }
}

function freshSnapshotRuns(): Record<string, unknown>[] {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
    runs: Array<Record<string, unknown>>;
  };
  return snapshot.runs;
}

function fixtureWaitTask(projection: WatchLiteProjection): WatchLiteProjection["tasks"][number] {
  const wait = projection.tasks.find((task) => task.state === "wait");
  if (!wait) throw new Error("missing wait task");
  return cloneJson(wait);
}

function leakyCachedPrevious(base: WatchLiteProjection): Record<string, unknown> {
  const previous = JSON.parse(serializeProjection(base)) as {
    freshness: Record<string, unknown>;
    quota: Record<string, unknown> | null;
    tasks: Array<Record<string, unknown>>;
  };
  previous.freshness = {
    ...previous.freshness,
    sourceSampledAt: LEAKY_DATETIME,
    hostSeenAt: LEAKY_DATETIME,
    generatedAt: LEAKY_DATETIME,
    lastValidAt: LEAKY_DATETIME,
    taskSourceSampledAt: LEAKY_DATETIME,
  };
  if (previous.quota) {
    previous.quota = {
      ...previous.quota,
      lastValidAt: LEAKY_DATETIME,
      resetsAt: LEAKY_DATETIME,
    };
  }
  previous.tasks = previous.tasks.map((task) => ({ ...task, lastActivityAt: LEAKY_DATETIME }));
  return previous;
}

function expectNoTimeSecret(projection: WatchLiteProjection): void {
  const json = serializeProjection(projection);
  expect(json).not.toContain(TIME_SECRET_MARKER);
  expect(json).not.toContain(LEAKY_DATETIME);
  expect(projection.schema).toBe(PROJECTION_SCHEMA_V1);
}

function previousWithExtraWait(
  previous: WatchLiteProjection,
  extra: WatchLiteProjection["tasks"][number],
  at: "start" | "end",
): WatchLiteProjection {
  const tasks = at === "start" ? [extra, ...previous.tasks] : [...previous.tasks, extra];
  return { ...previous, tasks };
}

function projectFreshWithSubscriptions(
  subscriptions: unknown[],
  overrides: Record<string, unknown> = {},
): WatchLiteProjection {
  const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as Record<string, unknown>;
  snapshot.subscriptions = subscriptions;
  return projectWatchLite({
    snapshot,
    evidence: loadJson("evidence/fresh.json"),
    publicAliases: DEMO_ALIASES,
    selectedSourceId: "sub-src-claude-home",
    now: DEMO_NOW,
    clockMode: "demo",
    connectivity: "online",
    ...overrides,
  });
}

const FIVE_H_WINDOW = {
  key: "5h",
  pct: 62,
  resetsAt: "2026-09-05T14:00:00.000Z",
} as const;

const SEVEN_D_WINDOW = {
  key: "7d",
  pct: 41,
  resetsAt: "2026-09-08T12:00:00.000Z",
} as const;

const TASK_SOURCE_FRESH = {
  synthetic: true,
  notInSnapshotV2: true,
  kind: "task-source",
  sampledAt: LAST_VALID_AT,
} as const;

const TASK_SOURCE_OLD = {
  ...TASK_SOURCE_FRESH,
  sampledAt: "2026-09-05T06:00:00.000Z",
} as const;

const CLAUDE_USED_5H = {
  synthetic: true,
  notInSnapshotV2: true,
  kind: "quota",
  forSourceId: "sub-src-claude-home",
  sampledAt: LAST_VALID_AT,
  direction: "used" as const,
  windowDurationMs: 18_000_000,
  windowKey: "5h",
};

const CLAUDE_REMAINING_5H = {
  ...CLAUDE_USED_5H,
  direction: "remaining" as const,
};

const CLAUDE_USED_5H_OLD = {
  ...CLAUDE_USED_5H,
  sampledAt: "2026-09-05T06:00:00.000Z",
};

const CLAUDE_USED_7D = {
  ...CLAUDE_USED_5H,
  windowDurationMs: 604_800_000,
  windowKey: "7d",
};

const CODEX_REMAINING_5H = {
  ...CODEX_QUOTA_EVIDENCE,
  direction: "remaining" as const,
};

function unknownQuota(args: {
  sourceId: string;
  publicAlias: string;
  lastValidPct: number | null;
  lastValidAt: string | null;
  lastValidConfidence: NonNullable<WatchLiteProjection["quota"]>["lastValidConfidence"];
  lastValidDirection?: NonNullable<WatchLiteProjection["quota"]>["lastValidDirection"];
  lastValidWindowLabel?: string | null;
  lastValidWindowMs?: number | null;
}): NonNullable<WatchLiteProjection["quota"]> {
  return {
    opaqueId: opaqueId("sub", args.sourceId),
    publicAlias: args.publicAlias,
    pct: null,
    direction: null,
    windowLabel: null,
    windowMs: null,
    resetsAt: null,
    confidence: "unknown",
    lastValidPct: args.lastValidPct,
    lastValidAt: args.lastValidAt,
    lastValidConfidence: args.lastValidConfidence,
    lastValidDirection: args.lastValidDirection ?? null,
    lastValidWindowLabel: args.lastValidWindowLabel ?? null,
    lastValidWindowMs: args.lastValidWindowMs ?? null,
    evidenceMissing: true,
  };
}

const COMPLETE_WAIT_RUN = {
  id: "run-src-wait-1",
  hostId: "host-src-mbp",
  tool: "Codex",
  title: "Windows agent 骨架",
  state: "wait",
  lastActivityAt: "2026-09-05T11:55:00.000Z",
  initiator: "human",
  initiatorConfidence: "direct",
  stateConfidence: "direct",
  waitReason: "needs_input",
} as const;

function expectSerializedProjection(projection: WatchLiteProjection, expected: WatchLiteProjection): void {
  const json = serializeProjection(projection);
  for (const text of SOURCE_FREE_TEXT) {
    expect(json).not.toContain(text);
  }
  for (const marker of SECRET_MARKERS) {
    expect(json).not.toContain(marker);
  }
  expect(json).not.toContain("SECRET_ROOT_MARKER");
  expect(json).not.toContain("SECRET_QUOTA_FIELD");
  expect(json).not.toContain("SECRET_FRESHNESS_MARKER");
  expect(json).not.toContain("PRIVATE_ACCOUNT_MARKER");
  const parsed = JSON.parse(json) as WatchLiteProjection;
  expect(parsed).toEqual(expected);
  expect(parsed).toEqual(projection);
  if (parsed.quota) {
    expect(parsed.quota.opaqueId).toMatch(/^wl-sub-[a-f0-9]{16}$/);
    expect(
      (FIXED_PUBLIC_ALIASES as readonly string[]).includes(parsed.quota.publicAlias) ||
        /^demo-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(parsed.quota.publicAlias),
    ).toBe(true);
  }
  for (const task of parsed.tasks) {
    expect(task.opaqueId).toMatch(/^wl-run-[a-f0-9]{16}$/);
    expect(
      (FIXED_PUBLIC_ALIASES as readonly string[]).includes(task.publicAlias) ||
        /^demo-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(task.publicAlias),
    ).toBe(true);
  }
  expectUniqueTaskOpaqueIds(parsed);
}

describe("watch-lite projection adapter", () => {
  it("W0-01-positive: v2 whitelist projection is demo-only and does not forward the snapshot", () => {
    const projection = projectFresh();
    expect(projection.schema).toBe(PROJECTION_SCHEMA_V1);
    expect(projection.demo).toBe(true);
    expect(projection.input.accepted).toBe(true);
    expect(projection.input.version).toBe("aindle.snapshot.v2");
    const json = serializeProjection(projection);
    expect(json).not.toContain("\"subscriptions\"");
    expect(json).not.toContain("\"monitorPeriod\"");
    for (const text of SOURCE_FREE_TEXT) {
      expect(json).not.toContain(text);
    }
    expect(projection.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-claude-home"));
    expect(projection.quota?.publicAlias).toBe("demo-quota-a");
    expect(projection.quota?.opaqueId).not.toContain("sub-src-claude-home");
  });

  it("W0-01-negative: unknown version is rejected and does not echo the original object", () => {
    const original = { schema: "aindle.snapshot.v1", title: "keep-me-out", runs: [{ id: "raw" }] };
    const projection = projectWatchLite({ snapshot: original, now: DEMO_NOW, clockMode: "demo" });
    expect(projection.input.accepted).toBe(false);
    expect(projection.input.version).toBe("invalid");
    expect(projection.input.error).toBe("invalid_version");
    const json = serializeProjection(projection);
    expect(json).not.toContain("keep-me-out");
    expect(json).not.toContain("aindle.snapshot.v1");
    expect(json).not.toContain("\"runs\"");
    expect(projection).not.toHaveProperty("title");
  });

  it("W0-02-positive: evidenced window shows percent, direction, and actual unit", () => {
    const projection = projectFresh();
    expect(projection.freshness.kind).toBe("fresh");
    expect(projection.quota?.pct).toBe(62);
    expect(projection.quota?.direction).toBe("used");
    expect(projection.quota?.windowMs).toBe(18_000_000);
    expect(projection.quota?.windowLabel).toBe("5h");
    expect(projection.quota?.evidenceMissing).toBe(false);
    expect(projection.quota?.confidence).toBe("live");
    expect(projection.quota?.lastValidPct).toBe(62);
    expect(projection.quota?.lastValidAt).toBe("2026-09-05T11:58:00.000Z");
    expect(projection.quota?.lastValidDirection).toBe("used");
    expect(projection.quota?.lastValidWindowLabel).toBe("5h");
    expect(projection.quota?.lastValidWindowMs).toBe(18_000_000);
    expect(projection.freshness.sourceSampledAt).toBe("2026-09-05T11:58:00.000Z");
    expect(projection.freshness.taskSourceSampledAt).toBe("2026-09-05T11:58:00.000Z");
    expect(projection.freshness.generatedAt).toBe(DEMO_NOW);
    expect(projection.freshness.generatedAtIsNotSourceFresh).toBe(true);
    expect(projection.counts.countsAre).toBe("current");
    expect(projection.counts.waitingInput).toBe(1);
  });

  it("W0-02-negative: missing direction/time does not display 0 and does not treat generatedAt as source fresh", () => {
    const projection = projectWatchLite({
      snapshot: loadJson("snapshots/unknown.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
      publicAliases: loadJson("aliases/demo.json"),
    });
    expect(projection.input.accepted).toBe(true);
    expect(projection.quota?.pct).toBeNull();
    expect(projection.quota?.direction).toBeNull();
    expect(projection.quota?.windowLabel).toBeNull();
    expect(projection.quota?.evidenceMissing).toBe(true);
    expect(projection.freshness.kind).toBe("unknown");
    expect(projection.freshness.sourceSampledAt).toBeNull();
    expect(projection.freshness.taskSourceSampledAt).toBeNull();
    expect(projection.freshness.generatedAt).toBe(DEMO_NOW);
    expect(projection.freshness.hostSeenAt).toBe("2026-09-05T11:59:50.000Z");
    expect(projection.counts.countsAre).toBe("unknown");
    expect(projection.counts.active).toBeNull();
    expect(projection.counts.waitingInput).toBeNull();
    const json = serializeProjection(projection);
    expect(json).not.toMatch(/"pct":0/);
  });

  it("does not add quota across accounts", () => {
    const projection = projectFresh();
    expect(projection.quota?.pct).toBe(62);
    expect(projection.quota?.pct).not.toBe(143);
    expect(projection.quota?.pct).not.toBe(81);
  });

  it("does not remap a real minute window to 5h or 7d", () => {
    const projection = projectWatchLite({
      snapshot: loadJson("snapshots/minute-window.json"),
      evidence: loadJson("evidence/minute-window.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
      selectedSourceId: "sub-src-codex-minutes",
    });
    expect(windowLabelFromMs(5_400_000)).toBe("90m");
    expect(projection.quota?.windowMs).toBe(5_400_000);
    expect(projection.quota?.windowLabel).toBe("90m");
    expect(projection.quota?.direction).toBe("remaining");
    expect(projection.quota?.pct).toBe(33);
    const json = serializeProjection(projection);
    expect(json).not.toContain("\"5h\"");
    expect(json).not.toContain("\"7d\"");
  });

  it("stale snapshot with current generatedAt stays stale and keeps last valid values", () => {
    const projection = projectWatchLite({
      snapshot: loadJson("snapshots/stale.json"),
      evidence: loadJson("evidence/stale.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.freshness.kind).toBe("stale");
    expect(projection.freshness.generatedAt).toBe(DEMO_NOW);
    expect(projection.freshness.sourceSampledAt).toBe("2026-09-05T06:00:00.000Z");
    expect(projection.quota?.pct).toBe(62);
    expect(projection.quota?.lastValidPct).toBe(62);
    expect(projection.counts.countsAre).toBe("historical");
    expect(projection.counts.waitingInput).toBe(1);
  });

  it("reopening with the same demo clock does not refresh old samples", () => {
    const first = projectWatchLite({
      snapshot: loadJson("snapshots/stale.json"),
      evidence: loadJson("evidence/stale.json"),
      publicAliases: loadJson("aliases/demo.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const second = projectWatchLite({
      snapshot: loadJson("snapshots/stale.json"),
      evidence: loadJson("evidence/stale.json"),
      publicAliases: loadJson("aliases/demo.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(second).toEqual(first);
    expect(second.freshness.kind).toBe("stale");
    const later = projectWatchLite({
      snapshot: loadJson("snapshots/stale.json"),
      evidence: loadJson("evidence/stale.json"),
      publicAliases: loadJson("aliases/demo.json"),
      now: "2026-09-06T12:00:00.000Z",
      clockMode: "real",
      connectivity: "online",
    });
    expect(later.freshness.kind).toBe("stale");
    expect(later.quota?.pct).toBe(62);
    expect(later.freshness.sourceSampledAt).toBe("2026-09-05T06:00:00.000Z");
  });

  it("offline keeps last valid values and does not call them current", () => {
    const previous = projectFresh();
    const projection = projectWatchLite({
      snapshot: null,
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    expect(projection.input.accepted).toBe(false);
    expect(projection.input.usedPrevious).toBe(true);
    expect(projection.freshness.kind).toBe("offline");
    expect(projection.quota?.pct).toBe(62);
    expect(projection.quota?.confidence).toBe("stale");
    expect(projection.counts.countsAre).toBe("historical");
    expect(projection.counts.waitingInput).toBe(1);
    expectUniqueTaskOpaqueIds(projection);
    expectUniqueTaskOpaqueIds(previous);
  });

  it("error input keeps previous values but not live freshness", () => {
    const previous = projectFresh();
    const projection = projectWatchLite({
      snapshot: { schema: "nope" },
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.input.error).toBe("invalid_version");
    expect(projection.quota?.lastValidPct).toBe(62);
    expect(projection.quota?.confidence).not.toBe("live");
    expect(projection.freshness.kind).not.toBe("fresh");
  });

  it("W0-03-positive: keeps direct/derived and uses explicit public aliases", () => {
    const projection = projectFresh();
    const active = projection.tasks.find((task) => task.publicAlias === "demo-task-active");
    const waiting = projection.tasks.find((task) => task.publicAlias === "demo-task-wait");
    const idle = projection.tasks.find((task) => task.publicAlias === "demo-task-idle");
    expect(active?.state).toBe("active");
    expect(active?.stateConfidence).toBe("derived");
    expect(waiting?.state).toBe("wait");
    expect(waiting?.stateConfidence).toBe("direct");
    expect(waiting?.waitReason).toBe("needs_input");
    expect(waiting?.waitIsPermissionApproval).toBe(false);
    expect(idle?.state).toBe("idle");
    expect(idle?.idleIsSuccess).toBe(false);
    expect(projection).not.toHaveProperty("progress");
    expect(JSON.stringify(projection)).not.toMatch(/progressPct|percentComplete|permission approval/i);
    for (const alias of projection.tasks.map((task) => task.publicAlias)) {
      expect(
        (FIXED_PUBLIC_ALIASES as readonly string[]).includes(alias) || /^demo-[a-z0-9-]+$/.test(alias),
      ).toBe(true);
    }
  });

  it("W0-03-negative: secret markers and malformed fields never appear in the serialized projection", () => {
    const secret = projectWatchLite({
      snapshot: loadJson("snapshots/secret.json"),
      evidence: loadJson("evidence/secret.json"),
      publicAliases: loadJson("aliases/secret.json"),
      selectedSourceId: "SECRET_SUB_claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const json = serializeProjection(secret);
    for (const marker of SECRET_MARKERS) {
      expect(json).not.toContain(marker);
    }
    expect(secret.quota?.publicAlias).toBe("demo-quota-a");
    expect(secret.tasks[0]?.publicAlias).toBe("demo-task-wait");

    const malformedInputs: unknown[] = [
      null,
      [],
      "not-json-object",
      12,
      { schema: "aindle.snapshot.v2", subscriptions: null, runs: "nope", generatedAt: 123 },
      {
        schema: "aindle.snapshot.v2",
        generatedAt: DEMO_NOW,
        subscriptions: [{ id: 1, windows: "x", confidence: "live", title: "raw-object-title" }],
        runs: [{ state: "wait", title: "raw-run" }],
      },
    ];
    for (const snapshot of malformedInputs) {
      const projection = projectWatchLite({ snapshot, now: DEMO_NOW, clockMode: "demo" });
      const serialized = serializeProjection(projection);
      expect(serialized).not.toContain("raw-object-title");
      expect(serialized).not.toContain("raw-run");
      expect(projection).not.toHaveProperty("subscriptions");
      expect(projection).not.toHaveProperty("runs");
      expect(projection.schema).toBe(PROJECTION_SCHEMA_V1);
    }
  });

  it("W0-03-negative: synthetic secret in cached time fields does not leak on offline fallback", () => {
    const previous = leakyCachedPrevious(projectFresh());
    const projection = projectWatchLite({
      snapshot: null,
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    expectNoTimeSecret(projection);
    expect(projection.freshness.kind).toBe("offline");
    expect(projection.freshness.sourceSampledAt).toBeNull();
    expect(projection.freshness.hostSeenAt).toBeNull();
    expect(projection.freshness.generatedAt).toBeNull();
    expect(projection.freshness.lastValidAt).toBeNull();
    expect(projection.freshness.taskSourceSampledAt).toBeNull();
    expect(projection.quota?.lastValidAt ?? null).toBeNull();
    expect(projection.quota?.resetsAt ?? null).toBeNull();
    expect(projection.tasks.every((task) => task.lastActivityAt === null)).toBe(true);
  });

  it("W0-03-negative: synthetic secret in cached time fields does not leak on invalid fallback", () => {
    const previous = leakyCachedPrevious(projectFresh());
    const projection = projectWatchLite({
      snapshot: { schema: "not-aindle.snapshot.v2" },
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expectNoTimeSecret(projection);
    expect(projection.input.error).toBe("invalid_version");
    expect(projection.freshness.sourceSampledAt).toBeNull();
    expect(projection.freshness.kind).toBe("unknown");
    expect(projection.freshness.hostSeenAt).toBeNull();
    expect(projection.freshness.generatedAt).toBeNull();
    expect(projection.freshness.lastValidAt).toBeNull();
    expect(projection.freshness.taskSourceSampledAt).toBeNull();
    expect(projection.quota?.lastValidAt ?? null).toBeNull();
    expect(projection.quota?.resetsAt ?? null).toBeNull();
    expect(projection.tasks.every((task) => task.lastActivityAt === null)).toBe(true);
  });

  it("W0-03-negative: synthetic secret in snapshot time fields does not leak", () => {
    const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as {
      generatedAt: string;
      hosts: Array<Record<string, unknown>>;
      runs: Array<Record<string, unknown>>;
      subscriptions: Array<{ windows?: Array<Record<string, unknown>> }>;
    };
    snapshot.generatedAt = LEAKY_DATETIME;
    for (const host of snapshot.hosts) host.seenAt = LEAKY_DATETIME;
    for (const run of snapshot.runs) run.lastActivityAt = LEAKY_DATETIME;
    for (const sub of snapshot.subscriptions) {
      for (const window of sub.windows ?? []) window.resetsAt = LEAKY_DATETIME;
    }
    const evidence = (cloneJson(loadJson("evidence/fresh.json")) as Array<Record<string, unknown>>).map(
      (item) => ({ ...item, sampledAt: LEAKY_DATETIME }),
    );
    const projection = projectWatchLite({
      snapshot,
      evidence,
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: LEAKY_DATETIME,
      clockMode: "demo",
      connectivity: "online",
    });
    expectNoTimeSecret(projection);
    expect(projection.evaluatedAt).toMatch(STRICT_ISO_OUTPUT);
    expect(projection.evaluatedAt).not.toBe(LEAKY_DATETIME);
    expect(projection.freshness.generatedAt).toBeNull();
    expect(projection.freshness.hostSeenAt).toBeNull();
    expect(projection.freshness.sourceSampledAt).toBeNull();
    expect(projection.freshness.kind).toBe("unknown");
    expect(projection.quota?.resetsAt ?? null).toBeNull();
    expect(projection.tasks).toEqual([]);
    expect(projection.input.accepted).toBe(true);
  });

  it("W0-03-positive: strict ISO-8601 without milliseconds or with offset is kept verbatim", () => {
    const noMs = projectFreshSnapshot((snapshot) => {
      snapshot.generatedAt = STRICT_ISO_NO_MS;
      const host = (snapshot.hosts as Array<Record<string, unknown>>)[0];
      if (!host) throw new Error("missing host");
      host.seenAt = STRICT_ISO_NO_MS;
      for (const run of snapshot.runs as Array<Record<string, unknown>>) {
        if (run.id === "run-src-active-1") run.lastActivityAt = STRICT_ISO_NO_MS;
      }
    });
    expect(noMs.freshness.generatedAt).toBe(STRICT_ISO_NO_MS);
    expect(noMs.freshness.hostSeenAt).toBe(STRICT_ISO_NO_MS);
    expect(noMs.tasks.find((task) => task.publicAlias === "demo-task-active")?.lastActivityAt).toBe(
      STRICT_ISO_NO_MS,
    );
    expect(noMs.input.accepted).toBe(true);
    expect(noMs.counts.countsAre).toBe("current");

    const offset = projectFreshSnapshot((snapshot) => {
      snapshot.generatedAt = STRICT_ISO_OFFSET;
      const host = (snapshot.hosts as Array<Record<string, unknown>>)[0];
      if (!host) throw new Error("missing host");
      host.seenAt = STRICT_ISO_OFFSET;
    });
    expect(offset.freshness.generatedAt).toBe(STRICT_ISO_OFFSET);
    expect(offset.freshness.hostSeenAt).toBe(STRICT_ISO_OFFSET);
    expect(offset.input.accepted).toBe(true);
  });

  it("W0-03-negative: non-strict datetime forms are dropped and do not leak", () => {
    for (const value of REJECTED_DATETIMES) {
      const generated = projectFreshSnapshot((snapshot) => {
        snapshot.generatedAt = value;
      });
      expect(generated.freshness.generatedAt).toBeNull();
      expect(generated.input.accepted).toBe(true);
      expect(serializeProjection(generated)).not.toContain(TIME_SECRET_MARKER);

      const clock = projectFresh({ now: value });
      expect(clock.evaluatedAt).toMatch(STRICT_ISO_OUTPUT);
      expect(clock.evaluatedAt).not.toBe(value);
      expect(serializeProjection(clock)).not.toContain(TIME_SECRET_MARKER);
    }
  });

  it("keeps committed Swift fixtures identical to adapter output", () => {
    const fresh = projectFresh();
    const stale = projectWatchLite({
      snapshot: loadJson("snapshots/stale.json"),
      evidence: loadJson("evidence/stale.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const offline = projectWatchLite({
      snapshot: null,
      previous: fresh,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    const unknown = projectWatchLite({
      snapshot: loadJson("snapshots/unknown.json"),
      publicAliases: loadJson("aliases/demo.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(JSON.parse(serializeProjection(fresh))).toEqual(loadJson("projections/fresh.json"));
    expect(JSON.parse(serializeProjection(stale))).toEqual(loadJson("projections/stale.json"));
    expect(JSON.parse(serializeProjection(offline))).toEqual(loadJson("projections/offline.json"));
    expect(JSON.parse(serializeProjection(unknown))).toEqual(loadJson("projections/unknown.json"));
    for (const projection of [fresh, stale, offline, unknown]) {
      expectUniqueTaskOpaqueIds(projection);
    }
  });

  it("exports four demo scenarios with frozen sample times", () => {
    const fresh = projectFresh();
    const stale = projectWatchLite({
      snapshot: loadJson("snapshots/stale.json"),
      evidence: loadJson("evidence/stale.json"),
      publicAliases: loadJson("aliases/demo.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const offline = projectWatchLite({
      snapshot: { schema: "aindle.snapshot.v2", generatedAt: DEMO_NOW, subscriptions: [], runs: [] },
      previous: fresh,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    const unknown = projectWatchLite({
      snapshot: loadJson("snapshots/unknown.json"),
      publicAliases: loadJson("aliases/demo.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(fresh.freshness.kind).toBe("fresh");
    expect(stale.freshness.kind).toBe("stale");
    expect(offline.freshness.kind).toBe("offline");
    expect(unknown.freshness.kind).toBe("unknown");
    expect(fresh.clockMode).toBe("demo");
    expect(stale.counts.countsAre).toBe("historical");
    expect(offline.counts.countsAre).toBe("historical");
    expect(unknown.counts.countsAre).toBe("unknown");
    for (const projection of [fresh, stale, offline, unknown]) {
      expectUniqueTaskOpaqueIds(projection);
    }
  });

  it("W0-B1-negative: last valid quota does not follow a different account", () => {
    const previous = projectFresh();
    const projection = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      evidence: loadJson("evidence/fresh.json"),
      publicAliases: {
        ...(loadJson("aliases/demo.json") as Record<string, string>),
        "sub-src-codex-personal": "demo-quota-b",
      },
      selectedSourceId: "sub-src-codex-personal",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.quota?.publicAlias).toBe("demo-quota-b");
    expect(projection.quota?.pct).toBeNull();
    expect(projection.quota?.lastValidPct).toBeNull();
    expect(projection.quota?.lastValidAt).toBeNull();
    expect(projection.quota?.evidenceMissing).toBe(true);
    expect(projection.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-codex-personal"));
    expect(projection.quota?.opaqueId).not.toBe(previous.quota?.opaqueId);
  });

  it("W0-B1-positive: same account keeps last valid when current evidence is missing", () => {
    const previous = projectFresh();
    const projection = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.quota?.publicAlias).toBe("demo-quota-a");
    expect(projection.quota?.pct).toBeNull();
    expect(projection.quota?.evidenceMissing).toBe(true);
    expect(projection.quota?.lastValidPct).toBe(62);
    expect(projection.quota?.lastValidAt).toBe("2026-09-05T11:58:00.000Z");
    expect(projection.quota?.lastValidDirection).toBe("used");
    expect(projection.quota?.lastValidWindowLabel).toBe("5h");
    expect(projection.quota?.lastValidWindowMs).toBe(18_000_000);
    expect(projection.quota?.direction).toBeNull();
    expect(projection.quota?.windowLabel).toBeNull();
    expect(projection.quota?.windowMs).toBeNull();
    expect(projection.quota?.opaqueId).toBe(previous.quota?.opaqueId);
  });

  it("W0-B1-negative: dual-account snapshot dropping the selected account does not switch quota", () => {
    const previous = projectFresh();
    const projection = projectWatchLite({
      snapshot: snapshotWithoutClaude(),
      evidence: dualAccountEvidence(),
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-claude-home",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const expected: WatchLiteProjection = {
      ...previous,
      freshness: {
        ...previous.freshness,
        kind: "unknown",
        sourceSampledAt: null,
      },
      quota: unknownQuota({
        sourceId: "sub-src-claude-home",
        publicAlias: "demo-quota-a",
        lastValidPct: 62,
        lastValidAt: LAST_VALID_AT,
        lastValidConfidence: "live",
        lastValidDirection: "used",
        lastValidWindowLabel: "5h",
        lastValidWindowMs: 18_000_000,
      }),
      counts: previous.counts,
    };
    expect(projection.quota?.publicAlias).not.toBe("demo-quota-b");
    expect(projection.quota?.pct).not.toBe(81);
    expect(projection.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-claude-home"));
    expectSerializedProjection(projection, expected);
  });

  it("W0-B1-positive: empty subscriptions keep same-identity previous last valid as historical", () => {
    const previous = projectFresh();
    const dirtyPrevious = {
      ...JSON.parse(serializeProjection(previous)),
      SECRET_ROOT: "SECRET_ROOT_MARKER",
      freshness: {
        ...previous.freshness,
        SECRET_FRESHNESS: "SECRET_FRESHNESS_MARKER",
      },
      quota: {
        ...previous.quota,
        extraSecret: "SECRET_QUOTA_FIELD",
      },
    };
    const projection = projectWatchLite({
      snapshot: snapshotEmptySubscriptions(),
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-claude-home",
      previous: dirtyPrevious,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const expected: WatchLiteProjection = {
      schema: PROJECTION_SCHEMA_V1,
      demo: true,
      clockMode: "demo",
      evaluatedAt: DEMO_NOW,
      availability: "online",
      input: {
        accepted: true,
        version: "aindle.snapshot.v2",
        error: null,
        usedPrevious: false,
      },
      freshness: {
        kind: "unknown",
        sourceSampledAt: null,
        taskSourceSampledAt: null,
        generatedAt: DEMO_NOW,
        hostSeenAt: "2026-09-05T11:59:50.000Z",
        lastValidAt: LAST_VALID_AT,
        generatedAtIsNotSourceFresh: true,
        hostSeenIsNotSourceFresh: true,
      },
      quota: unknownQuota({
        sourceId: "sub-src-claude-home",
        publicAlias: "demo-quota-a",
        lastValidPct: 62,
        lastValidAt: LAST_VALID_AT,
        lastValidConfidence: "live",
        lastValidDirection: "used",
        lastValidWindowLabel: "5h",
        lastValidWindowMs: 18_000_000,
      }),
      tasks: [],
      counts: { active: null, waitingInput: null, countsAre: "unknown" },
    };
    expect(projection.quota?.confidence).not.toBe("live");
    expect(projection.freshness.kind).not.toBe("fresh");
    expectSerializedProjection(projection, expected);

    const unselected = projectWatchLite({
      snapshot: snapshotEmptySubscriptions(),
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(unselected.quota).toBeNull();
  });

  it("W0-B1-negative: missing selected account with no previous stays unknown", () => {
    const projection = projectWatchLite({
      snapshot: snapshotWithoutClaude(),
      evidence: dualAccountEvidence(),
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const baseline = projectFresh();
    const expected: WatchLiteProjection = {
      ...baseline,
      freshness: {
        ...baseline.freshness,
        kind: "unknown",
        sourceSampledAt: null,
        lastValidAt: null,
      },
      quota: unknownQuota({
        sourceId: "sub-src-claude-home",
        publicAlias: "demo-quota-a",
        lastValidPct: null,
        lastValidAt: null,
        lastValidConfidence: null,
      }),
    };
    expect(projection.quota?.pct).toBeNull();
    expect(projection.quota?.lastValidPct).toBeNull();
    expect(projection.quota?.publicAlias).not.toBe("demo-quota-b");
    expectSerializedProjection(projection, expected);
  });

  it("W0-B1-negative: previous belonging to another account is discarded", () => {
    const previousOther = projectCodex();
    expect(previousOther.quota?.publicAlias).toBe("demo-quota-b");
    expect(previousOther.quota?.pct).toBe(81);
    const projection = projectWatchLite({
      snapshot: snapshotWithoutClaude(),
      evidence: dualAccountEvidence(),
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-claude-home",
      previous: previousOther,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const baseline = projectFresh();
    const expected: WatchLiteProjection = {
      ...baseline,
      freshness: {
        ...baseline.freshness,
        kind: "unknown",
        sourceSampledAt: null,
        lastValidAt: null,
      },
      quota: unknownQuota({
        sourceId: "sub-src-claude-home",
        publicAlias: "demo-quota-a",
        lastValidPct: null,
        lastValidAt: null,
        lastValidConfidence: null,
      }),
    };
    expect(projection.quota?.opaqueId).not.toBe(previousOther.quota?.opaqueId);
    expect(projection.quota?.lastValidPct).not.toBe(81);
    expect(projection.quota?.pct).not.toBe(81);
    expectSerializedProjection(projection, expected);

    const emptyWithOtherPrevious = projectWatchLite({
      snapshot: snapshotEmptySubscriptions(),
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-claude-home",
      previous: previousOther,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expectSerializedProjection(emptyWithOtherPrevious, {
      schema: PROJECTION_SCHEMA_V1,
      demo: true,
      clockMode: "demo",
      evaluatedAt: DEMO_NOW,
      availability: "online",
      input: {
        accepted: true,
        version: "aindle.snapshot.v2",
        error: null,
        usedPrevious: false,
      },
      freshness: {
        kind: "unknown",
        sourceSampledAt: null,
        taskSourceSampledAt: null,
        generatedAt: DEMO_NOW,
        hostSeenAt: "2026-09-05T11:59:50.000Z",
        lastValidAt: null,
        generatedAtIsNotSourceFresh: true,
        hostSeenIsNotSourceFresh: true,
      },
      quota: unknownQuota({
        sourceId: "sub-src-claude-home",
        publicAlias: "demo-quota-a",
        lastValidPct: null,
        lastValidAt: null,
        lastValidConfidence: null,
      }),
      tasks: [],
      counts: { active: null, waitingInput: null, countsAre: "unknown" },
    });
  });

  it("W0-B1-positive: current same-account snapshot recovers evidenced quota", () => {
    const previous = projectFresh();
    const missing = projectWatchLite({
      snapshot: snapshotEmptySubscriptions(),
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-claude-home",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(missing.quota?.pct).toBeNull();
    expect(missing.quota?.lastValidPct).toBe(62);
    const recovered = projectFresh({ previous: missing });
    expectSerializedProjection(recovered, loadJson("projections/fresh.json") as WatchLiteProjection);
    expect(recovered.quota?.pct).toBe(62);
    expect(recovered.quota?.confidence).toBe("live");
    expect(recovered.quota?.opaqueId).toBe(previous.quota?.opaqueId);
    expect(recovered.quota?.publicAlias).toBe("demo-quota-a");
    expect(recovered.input.usedPrevious).toBe(false);
  });

  it("W0-B2-negative: stale-host waits are not counted as current", () => {
    const snapshot = JSON.parse(JSON.stringify(loadJson("snapshots/fresh.json"))) as {
      freshness: { staleHosts: string[] };
      runs: Array<Record<string, unknown>>;
    };
    snapshot.freshness.staleHosts = ["host-src-stale"];
    const wait = snapshot.runs.find((run) => run.id === "run-src-wait-1");
    if (!wait) throw new Error("missing wait run");
    wait.hostId = "host-src-stale";
    wait.lastActivityAt = "2026-09-05T06:00:00.000Z";
    const projection = projectWatchLite({
      snapshot,
      evidence: loadJson("evidence/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.freshness.kind).toBe("fresh");
    expect(projection.counts.countsAre).toBe("current");
    expect(projection.counts.active).toBe(1);
    expect(projection.counts.waitingInput).toBe(0);
    expect(projection.tasks.some((task) => task.lastActivityAt === "2026-09-05T06:00:00.000Z")).toBe(false);
    const json = serializeProjection(projection);
    expect(json).not.toContain("host-src-stale");
    expect(json).not.toContain("staleHosts");
  });

  it("W0-B2-negative: quota sample time and lastActivityAt do not make task counts current", () => {
    const projection = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      evidence: {
        synthetic: true,
        notInSnapshotV2: true,
        forSourceId: "sub-src-claude-home",
        sampledAt: "2026-09-05T11:58:00.000Z",
        direction: "used",
        windowDurationMs: 18_000_000,
      },
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.freshness.kind).toBe("fresh");
    expect(projection.quota?.pct).toBe(62);
    expect(projection.freshness.sourceSampledAt).toBe("2026-09-05T11:58:00.000Z");
    expect(projection.freshness.taskSourceSampledAt).toBeNull();
    expect(projection.counts.countsAre).toBe("unknown");
    expect(projection.counts.active).toBeNull();
    expect(projection.counts.waitingInput).toBeNull();
    expect(projection.tasks.some((task) => task.lastActivityAt === "2026-09-05T11:57:00.000Z")).toBe(true);
  });

  it("W0-B2-positive: explicit task-source evidence can mark counts current", () => {
    const projection = projectFresh();
    expect(projection.freshness.taskSourceSampledAt).toBe("2026-09-05T11:58:00.000Z");
    expect(projection.freshness.taskSourceSampledAt).not.toBe(
      projection.tasks.find((task) => task.publicAlias === "demo-task-wait")?.lastActivityAt,
    );
    expect(projection.counts.countsAre).toBe("current");
    expect(projection.counts.waitingInput).toBe(1);
  });

  it("W0-B3-positive: 7d evidence binds the 7d window percent", () => {
    const projection = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      evidence: {
        synthetic: true,
        notInSnapshotV2: true,
        forSourceId: "sub-src-claude-home",
        sampledAt: "2026-09-05T11:58:00.000Z",
        direction: "used",
        windowDurationMs: 604_800_000,
      },
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.quota?.pct).toBe(41);
    expect(projection.quota?.windowLabel).toBe("7d");
    expect(projection.quota?.windowMs).toBe(604_800_000);
    expect(projection.quota?.pct).not.toBe(62);
  });

  it("W0-B3-negative: a single explicitly keyed window cannot be relabelled by other-window evidence", () => {
    const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as { subscriptions: Array<{ windows: Array<{ key?: string; pct: number }> }> };
    snapshot.subscriptions[0]!.windows = [{ key: "5h", pct: 62 }];
    const evidence = [{ ...CLAUDE_USED_5H, windowKey: "7d", windowDurationMs: 604_800_000 }, TASK_SOURCE_FRESH];
    const mismatch = projectFresh({ snapshot, evidence });
    expect(mismatch.quota?.pct).toBeNull();
    expect(mismatch.quota?.lastValidPct).toBeNull();
    expect(mismatch.quota?.evidenceMissing).toBe(true);
    const matching = projectFresh({ snapshot, evidence: [CLAUDE_USED_5H, TASK_SOURCE_FRESH] });
    expect(matching.quota?.pct).toBe(62);
    snapshot.subscriptions[0]!.windows = [{ pct: 62 }];
    const unkeyed = projectFresh({ snapshot, evidence });
    expect(unkeyed.quota?.pct).toBe(62);
    expect(unkeyed.quota?.windowLabel).toBe("7d");
  });

  it("W0-B3-negative: unmatched or conflicting window evidence is unknown rather than mixed", () => {
    const unmatched = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      evidence: {
        synthetic: true,
        notInSnapshotV2: true,
        forSourceId: "sub-src-claude-home",
        sampledAt: "2026-09-05T11:58:00.000Z",
        direction: "used",
        windowDurationMs: 12_345,
      },
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(unmatched.quota?.pct).toBeNull();
    expect(unmatched.quota?.windowLabel).toBeNull();
    expect(unmatched.quota?.windowMs).toBeNull();
    expect(unmatched.quota?.evidenceMissing).toBe(true);

    const conflicted = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      evidence: {
        synthetic: true,
        notInSnapshotV2: true,
        forSourceId: "sub-src-claude-home",
        sampledAt: "2026-09-05T11:58:00.000Z",
        direction: "used",
        windowDurationMs: 18_000_000,
        windowKey: "7d",
      },
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(conflicted.quota?.pct).toBeNull();
    expect(conflicted.quota?.windowLabel).toBeNull();
    expect(conflicted.quota?.evidenceMissing).toBe(true);
  });

  it("W0-B3-negative: same-account 5h lastValid is not reused on a 7d error window", () => {
    const previous = projectFresh();
    expect(previous.quota?.windowLabel).toBe("5h");
    expect(previous.quota?.direction).toBe("used");
    expect(previous.quota?.lastValidPct).toBe(62);
    const projection = projectWatchLite({
      snapshot: snapshotWithClaudeConfidence("error"),
      evidence: {
        synthetic: true,
        notInSnapshotV2: true,
        kind: "quota",
        forSourceId: "sub-src-claude-home",
        sampledAt: LAST_VALID_AT,
        direction: "used",
        windowDurationMs: 604_800_000,
        windowKey: "7d",
      },
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.quota?.opaqueId).toBe(previous.quota?.opaqueId);
    expect(projection.quota?.windowLabel).toBe("7d");
    expect(projection.quota?.windowMs).toBe(604_800_000);
    expect(projection.quota?.direction).toBe("used");
    expect(projection.quota?.confidence).toBe("error");
    expect(projection.quota?.evidenceMissing).toBe(false);
    expect(projection.quota?.pct).toBeNull();
    expect(projection.quota?.lastValidPct).toBeNull();
    expect(projection.quota?.lastValidAt).toBeNull();
    expect(projection.quota?.lastValidConfidence).toBeNull();
    expect(projection.quota?.lastValidDirection).toBeNull();
    expect(projection.quota?.lastValidWindowLabel).toBeNull();
    expect(projection.quota?.lastValidWindowMs).toBeNull();
  });

  it("W0-B3-negative: used lastValid is not reused when direction changes to remaining", () => {
    const previous = projectFresh();
    const projection = projectWatchLite({
      snapshot: snapshotWithClaudeConfidence("error"),
      evidence: {
        synthetic: true,
        notInSnapshotV2: true,
        kind: "quota",
        forSourceId: "sub-src-claude-home",
        sampledAt: LAST_VALID_AT,
        direction: "remaining",
        windowDurationMs: 18_000_000,
        windowKey: "5h",
      },
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.quota?.opaqueId).toBe(previous.quota?.opaqueId);
    expect(projection.quota?.windowLabel).toBe("5h");
    expect(projection.quota?.windowMs).toBe(18_000_000);
    expect(projection.quota?.direction).toBe("remaining");
    expect(projection.quota?.confidence).toBe("error");
    expect(projection.quota?.evidenceMissing).toBe(false);
    expect(projection.quota?.pct).toBeNull();
    expect(projection.quota?.lastValidPct).toBeNull();
    expect(projection.quota?.lastValidAt).toBeNull();
    expect(projection.quota?.lastValidDirection).toBeNull();
    expect(projection.quota?.lastValidWindowLabel).toBeNull();
  });

  it("W0-B3-negative: 90m lastValid is not reused on a later 5h error window", () => {
    const previous = projectWatchLite({
      snapshot: loadJson("snapshots/minute-window.json"),
      evidence: loadJson("evidence/minute-window.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
      selectedSourceId: "sub-src-codex-minutes",
    });
    expect(previous.quota?.windowLabel).toBe("90m");
    expect(previous.quota?.windowMs).toBe(5_400_000);
    expect(previous.quota?.direction).toBe("remaining");
    expect(previous.quota?.lastValidPct).toBe(33);
    const snapshot = cloneJson(loadJson("snapshots/minute-window.json")) as {
      subscriptions: Array<{ confidence: string }>;
    };
    const sub = snapshot.subscriptions[0];
    if (!sub) throw new Error("missing minute-window subscription");
    sub.confidence = "error";
    const projection = projectWatchLite({
      snapshot,
      evidence: {
        synthetic: true,
        notInSnapshotV2: true,
        kind: "quota",
        forSourceId: "sub-src-codex-minutes",
        sampledAt: LAST_VALID_AT,
        direction: "remaining",
        windowDurationMs: 18_000_000,
      },
      selectedSourceId: "sub-src-codex-minutes",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.quota?.opaqueId).toBe(previous.quota?.opaqueId);
    expect(projection.quota?.windowLabel).toBe("5h");
    expect(projection.quota?.windowMs).toBe(18_000_000);
    expect(projection.quota?.direction).toBe("remaining");
    expect(projection.quota?.confidence).toBe("error");
    expect(projection.quota?.evidenceMissing).toBe(false);
    expect(projection.quota?.lastValidPct).toBeNull();
    expect(projection.quota?.lastValidAt).toBeNull();
    expect(projection.quota?.lastValidDirection).toBeNull();
    expect(projection.quota?.lastValidWindowLabel).toBeNull();
    expect(projection.quota?.lastValidWindowMs).toBeNull();
  });

  it("W0-B3-positive: same-window error keeps lastValid of that sample identity", () => {
    const previous = projectFresh();
    const projection = projectWatchLite({
      snapshot: snapshotWithClaudeConfidence("error"),
      evidence: loadJson("evidence/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.quota?.opaqueId).toBe(previous.quota?.opaqueId);
    expect(projection.quota?.windowLabel).toBe("5h");
    expect(projection.quota?.windowMs).toBe(18_000_000);
    expect(projection.quota?.direction).toBe("used");
    expect(projection.quota?.confidence).toBe("error");
    expect(projection.quota?.pct).toBeNull();
    expect(projection.quota?.evidenceMissing).toBe(false);
    expect(projection.quota?.lastValidPct).toBe(62);
    expect(projection.quota?.lastValidAt).toBe(LAST_VALID_AT);
    expect(projection.quota?.lastValidConfidence).toBe("live");
    expect(projection.quota?.lastValidDirection).toBe("used");
    expect(projection.quota?.lastValidWindowLabel).toBe("5h");
    expect(projection.quota?.lastValidWindowMs).toBe(18_000_000);
  });

  it("W0-B3-positive: missing evidence keeps lastValid identity across previous → missing → previous", () => {
    const previous = projectFresh();
    const missing = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(missing.quota?.pct).toBeNull();
    expect(missing.quota?.direction).toBeNull();
    expect(missing.quota?.windowLabel).toBeNull();
    expect(missing.quota?.windowMs).toBeNull();
    expect(missing.quota?.evidenceMissing).toBe(true);
    expect(missing.quota?.lastValidPct).toBe(62);
    expect(missing.quota?.lastValidAt).toBe(LAST_VALID_AT);
    expect(missing.quota?.lastValidConfidence).toBe("live");
    expect(missing.quota?.lastValidDirection).toBe("used");
    expect(missing.quota?.lastValidWindowLabel).toBe("5h");
    expect(missing.quota?.lastValidWindowMs).toBe(18_000_000);
    expect(missing.quota?.opaqueId).toBe(previous.quota?.opaqueId);

    const missingAgain = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous: missing,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(missingAgain.quota?.pct).toBeNull();
    expect(missingAgain.quota?.direction).toBeNull();
    expect(missingAgain.quota?.evidenceMissing).toBe(true);
    expect(missingAgain.quota?.lastValidPct).toBe(62);
    expect(missingAgain.quota?.lastValidDirection).toBe("used");
    expect(missingAgain.quota?.lastValidWindowLabel).toBe("5h");
    expect(missingAgain.quota?.lastValidWindowMs).toBe(18_000_000);
    expect(missingAgain.quota?.lastValidAt).toBe(LAST_VALID_AT);
    expect(missingAgain.quota?.lastValidConfidence).toBe("live");

    const offline = projectWatchLite({
      snapshot: null,
      previous: missingAgain,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    expect(offline.input.usedPrevious).toBe(true);
    expect(offline.freshness.kind).toBe("offline");
    expect(offline.quota?.pct).toBeNull();
    expect(offline.quota?.direction).toBeNull();
    expect(offline.quota?.windowLabel).toBeNull();
    expect(offline.quota?.windowMs).toBeNull();
    expect(offline.quota?.evidenceMissing).toBe(true);
    expect(offline.quota?.lastValidPct).toBe(62);
    expect(offline.quota?.lastValidDirection).toBe("used");
    expect(offline.quota?.lastValidWindowLabel).toBe("5h");
    expect(offline.quota?.lastValidWindowMs).toBe(18_000_000);
    expect(offline.quota?.confidence).not.toBe("live");

    const recovered = projectFresh({ previous: missingAgain });
    expect(recovered.quota?.pct).toBe(62);
    expect(recovered.quota?.direction).toBe("used");
    expect(recovered.quota?.windowLabel).toBe("5h");
    expect(recovered.quota?.lastValidDirection).toBe("used");
    expect(recovered.quota?.lastValidWindowLabel).toBe("5h");
    expect(recovered.quota?.evidenceMissing).toBe(false);
    expect(recovered.input.usedPrevious).toBe(false);
  });

  it("W0-B3-negative: missing-evidence lastValid identity is not mixed onto another window or direction", () => {
    const previous = projectFresh();
    const missing = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(missing.quota?.lastValidWindowLabel).toBe("5h");
    expect(missing.quota?.lastValidDirection).toBe("used");

    const onto7d = projectWatchLite({
      snapshot: snapshotWithClaudeConfidence("error"),
      evidence: {
        synthetic: true,
        notInSnapshotV2: true,
        kind: "quota",
        forSourceId: "sub-src-claude-home",
        sampledAt: LAST_VALID_AT,
        direction: "used",
        windowDurationMs: 604_800_000,
        windowKey: "7d",
      },
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous: missing,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(onto7d.quota?.opaqueId).toBe(previous.quota?.opaqueId);
    expect(onto7d.quota?.windowLabel).toBe("7d");
    expect(onto7d.quota?.direction).toBe("used");
    expect(onto7d.quota?.evidenceMissing).toBe(false);
    expect(onto7d.quota?.lastValidPct).toBeNull();
    expect(onto7d.quota?.lastValidDirection).toBeNull();
    expect(onto7d.quota?.lastValidWindowLabel).toBeNull();
    expect(onto7d.quota?.lastValidWindowMs).toBeNull();

    const ontoRemaining = projectWatchLite({
      snapshot: snapshotWithClaudeConfidence("error"),
      evidence: {
        synthetic: true,
        notInSnapshotV2: true,
        kind: "quota",
        forSourceId: "sub-src-claude-home",
        sampledAt: LAST_VALID_AT,
        direction: "remaining",
        windowDurationMs: 18_000_000,
        windowKey: "5h",
      },
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous: missing,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(ontoRemaining.quota?.direction).toBe("remaining");
    expect(ontoRemaining.quota?.windowLabel).toBe("5h");
    expect(ontoRemaining.quota?.lastValidPct).toBeNull();
    expect(ontoRemaining.quota?.lastValidDirection).toBeNull();

    const sameWindowError = projectWatchLite({
      snapshot: snapshotWithClaudeConfidence("error"),
      evidence: loadJson("evidence/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous: missing,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(sameWindowError.quota?.windowLabel).toBe("5h");
    expect(sameWindowError.quota?.direction).toBe("used");
    expect(sameWindowError.quota?.pct).toBeNull();
    expect(sameWindowError.quota?.lastValidPct).toBe(62);
    expect(sameWindowError.quota?.lastValidDirection).toBe("used");
    expect(sameWindowError.quota?.lastValidWindowLabel).toBe("5h");
    expect(sameWindowError.quota?.lastValidWindowMs).toBe(18_000_000);
  });

  it("W0-B3-negative: incomplete lastValid cache does not invent window or direction", () => {
    const previous = projectFresh();
    const incomplete = {
      ...JSON.parse(serializeProjection(previous)),
      quota: {
        ...previous.quota,
        pct: null,
        direction: null,
        windowLabel: null,
        windowMs: null,
        lastValidPct: 62,
        lastValidAt: LAST_VALID_AT,
        lastValidConfidence: "live",
        lastValidDirection: null,
        lastValidWindowLabel: null,
        lastValidWindowMs: null,
        evidenceMissing: true,
      },
    };
    const missing = projectWatchLite({
      snapshot: loadJson("snapshots/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous: incomplete,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(missing.quota?.lastValidPct).toBe(62);
    expect(missing.quota?.lastValidAt).toBe(LAST_VALID_AT);
    expect(missing.quota?.lastValidDirection).toBeNull();
    expect(missing.quota?.lastValidWindowLabel).toBeNull();
    expect(missing.quota?.lastValidWindowMs).toBeNull();
    expect(missing.quota?.direction).toBeNull();
    expect(missing.quota?.windowLabel).toBeNull();

    const ontoSameWindow = projectWatchLite({
      snapshot: snapshotWithClaudeConfidence("error"),
      evidence: loadJson("evidence/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      previous: incomplete,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(ontoSameWindow.quota?.windowLabel).toBe("5h");
    expect(ontoSameWindow.quota?.lastValidPct).toBeNull();
    expect(ontoSameWindow.quota?.lastValidDirection).toBeNull();
  });

  it("W0-B4-negative: offline cache is re-whitelisted and extra fields are dropped", () => {
    const previous = {
      schema: PROJECTION_SCHEMA_V1,
      demo: true,
      clockMode: "demo",
      evaluatedAt: DEMO_NOW,
      availability: "online",
      input: { accepted: true, version: "aindle.snapshot.v2", error: null, usedPrevious: false },
      freshness: {
        kind: "fresh",
        sourceSampledAt: "2026-09-05T11:58:00.000Z",
        taskSourceSampledAt: "2026-09-05T11:58:00.000Z",
        generatedAt: DEMO_NOW,
        hostSeenAt: "2026-09-05T11:59:50.000Z",
        lastValidAt: "2026-09-05T11:58:00.000Z",
        generatedAtIsNotSourceFresh: true,
        hostSeenIsNotSourceFresh: true,
        SECRET_FRESHNESS: "SECRET_FRESHNESS_MARKER",
      },
      quota: {
        opaqueId: opaqueId("sub", "sub-src-claude-home"),
        publicAlias: "PRIVATE_ACCOUNT_MARKER",
        pct: 62,
        direction: "used",
        windowLabel: "5h",
        windowMs: 18_000_000,
        resetsAt: "2026-09-05T14:00:00.000Z",
        confidence: "live",
        lastValidPct: 62,
        lastValidAt: "2026-09-05T11:58:00.000Z",
        lastValidConfidence: "live",
        lastValidDirection: "used",
        lastValidWindowLabel: "5h",
        lastValidWindowMs: 18_000_000,
        evidenceMissing: false,
        extraSecret: "SECRET_QUOTA_FIELD",
      },
      tasks: [
        {
          opaqueId: opaqueId("run", "run-src-wait-1"),
          publicAlias: "PRIVATE_TASK_MARKER",
          state: "wait",
          stateConfidence: "direct",
          waitReason: "needs_input",
          waitIsPermissionApproval: false,
          idleIsSuccess: false,
          lastActivityAt: "2026-09-05T11:55:00.000Z",
          extraSecret: "SECRET_TASK_FIELD",
        },
      ],
      counts: { active: 0, waitingInput: 1, countsAre: "current" },
      SECRET_ROOT: "SECRET_ROOT_MARKER",
    };
    const projection = projectWatchLite({
      snapshot: null,
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    const json = serializeProjection(projection);
    expect(json).not.toContain("PRIVATE_ACCOUNT_MARKER");
    expect(json).not.toContain("PRIVATE_TASK_MARKER");
    expect(json).not.toContain("SECRET_QUOTA_FIELD");
    expect(json).not.toContain("SECRET_TASK_FIELD");
    expect(json).not.toContain("SECRET_ROOT_MARKER");
    expect(json).not.toContain("SECRET_FRESHNESS_MARKER");
    expect(projection.quota?.publicAlias).toBe("quota-selected");
    expect(projection.tasks[0]?.publicAlias).toBe("task-wait");
    expect(projection.quota?.lastValidPct).toBe(62);
    expect(projection.quota?.pct).toBe(62);
    expect(projection.freshness.kind).toBe("offline");
    expect(projection.counts.countsAre).toBe("historical");
    expect(projection).not.toHaveProperty("SECRET_ROOT");
    expect(projection.quota).not.toHaveProperty("extraSecret");
    expect(projection.tasks[0]).not.toHaveProperty("extraSecret");
  });

  it("W0-B4-positive: trusted previous projection still round-trips last valid values", () => {
    const previous = projectFresh();
    const projection = projectWatchLite({
      snapshot: null,
      previous,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    expect(projection.quota?.publicAlias).toBe("demo-quota-a");
    expect(projection.quota?.pct).toBe(62);
    expect(projection.quota?.confidence).toBe("stale");
    expect(projection.counts.waitingInput).toBe(1);
    expect(projection.freshness.taskSourceSampledAt).toBe("2026-09-05T11:58:00.000Z");
  });

  it("W0-B4-negative: malformed previous does not crash", () => {
    const malformed: unknown[] = [
      null,
      [],
      "nope",
      12,
      { quota: "x", tasks: { publicAlias: "PRIVATE_TASK_MARKER" } },
    ];
    for (const previous of malformed) {
      const projection = projectWatchLite({
        snapshot: null,
        previous,
        now: DEMO_NOW,
        clockMode: "demo",
        connectivity: "offline",
      });
      expect(projection.schema).toBe(PROJECTION_SCHEMA_V1);
      const json = serializeProjection(projection);
      expect(json).not.toContain("PRIVATE_TASK_MARKER");
    }
  });

  it("W0-B5-negative: runs null is not a trusted current zero", () => {
    const projection = projectFreshRuns(null);
    expect(projection.input.accepted).toBe(true);
    expect(projection.input.error).toBeNull();
    expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
    expect(projection.quota?.pct).toBe(62);
    expect(projection.tasks).toEqual([]);
    expect(projection.counts.countsAre).toBe("unknown");
    expect(projection.counts.active).toBeNull();
    expect(projection.counts.waitingInput).toBeNull();
  });

  it("W0-B5-negative: missing runs is not a trusted current zero", () => {
    const projection = projectFreshRuns(undefined, false);
    expect(projection.input.accepted).toBe(true);
    expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
    expect(projection.counts.countsAre).toBe("unknown");
    expect(projection.counts.active).toBeNull();
    expect(projection.counts.waitingInput).toBeNull();
    expect(projection.tasks).toEqual([]);
  });

  it("W0-B5-negative: non-array runs is not a trusted current zero", () => {
    const projection = projectFreshRuns("nope");
    const json = serializeProjection(projection);
    expect(json).not.toContain("nope");
    expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
    expect(projection.counts.countsAre).toBe("unknown");
    expect(projection.counts.active).toBeNull();
    expect(projection.counts.waitingInput).toBeNull();
    expect(projection.tasks).toEqual([]);
  });

  it("W0-B5-negative: a bad run entry with task-source evidence is not current", () => {
    const projection = projectFreshRuns([
      { state: "wait", title: "raw-run", waitReason: "needs_input" },
      {
        id: "run-src-wait-1",
        hostId: "host-src-mbp",
        state: "wait",
        waitReason: "needs_input",
        stateConfidence: "direct",
      },
    ]);
    const json = serializeProjection(projection);
    expect(json).not.toContain("raw-run");
    expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
    expect(projection.counts.countsAre).toBe("unknown");
    expect(projection.counts.active).toBeNull();
    expect(projection.counts.waitingInput).toBeNull();
    expect(projection.tasks).toEqual([]);
  });

  it("W0-B5-positive: a legal empty runs array can be trusted current zero", () => {
    const projection = projectFreshRuns([]);
    expect(projection.input.accepted).toBe(true);
    expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
    expect(projection.quota?.pct).toBe(62);
    expect(projection.tasks).toEqual([]);
    expect(projection.counts.countsAre).toBe("current");
    expect(projection.counts.active).toBe(0);
    expect(projection.counts.waitingInput).toBe(0);
  });

  it("W0-B5-negative: id-only wait run is not a trusted current zero", () => {
    const projection = projectFreshRuns([{ id: "run-malformed", state: "wait" }]);
    const json = serializeProjection(projection);
    expect(json).not.toContain("run-malformed");
    expect(projection.input.accepted).toBe(true);
    expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
    expect(projection.tasks).toEqual([]);
    expect(projection.counts.countsAre).toBe("unknown");
    expect(projection.counts.active).toBeNull();
    expect(projection.counts.waitingInput).toBeNull();
  });

  it("W0-B5-negative: missing required Aindle run fields are not trusted current zero", () => {
    const complete = { ...COMPLETE_WAIT_RUN } as Record<string, unknown>;
    const omit = (field: string): Record<string, unknown> => {
      const copy = { ...complete };
      delete copy[field];
      return copy;
    };
    const patch = (fields: Record<string, unknown>): Record<string, unknown> => ({
      ...complete,
      ...fields,
    });
    const cases: unknown[] = [
      omit("hostId"),
      omit("stateConfidence"),
      omit("waitReason"),
      omit("tool"),
      omit("title"),
      omit("initiator"),
      omit("initiatorConfidence"),
      patch({ hostId: 1 }),
      patch({ stateConfidence: 0 }),
      patch({ initiator: 1 }),
      patch({ tool: "" }),
      patch({ stateConfidence: "derived" }),
      patch({ state: "active", waitReason: "needs_input" }),
    ];
    for (const runs of cases) {
      const projection = projectFreshRuns([runs]);
      const json = serializeProjection(projection);
      expect(json).not.toContain("Windows agent 骨架");
      expect(json).not.toContain("run-src-wait-1");
      expect(projection.input.accepted).toBe(true);
      expect(projection.tasks).toEqual([]);
      expect(projection.counts.countsAre).toBe("unknown");
      expect(projection.counts.active).toBeNull();
      expect(projection.counts.waitingInput).toBeNull();
    }
  });

  it("W0-B5-negative: one malformed run untrusts the whole collection", () => {
    const projection = projectFreshRuns([
      COMPLETE_WAIT_RUN,
      { id: "run-malformed", state: "wait" },
    ]);
    const json = serializeProjection(projection);
    expect(json).not.toContain("run-malformed");
    expect(json).not.toContain("Windows agent 骨架");
    expect(projection.tasks).toEqual([]);
    expect(projection.counts.countsAre).toBe("unknown");
    expect(projection.counts.active).toBeNull();
    expect(projection.counts.waitingInput).toBeNull();
  });

  it("W0-B5-positive: schema-complete wait run with fresh task-source remains current", () => {
    const projection = projectFreshRuns([COMPLETE_WAIT_RUN]);
    expect(projection.input.accepted).toBe(true);
    expect(projection.counts.countsAre).toBe("current");
    expect(projection.counts.active).toBe(0);
    expect(projection.counts.waitingInput).toBe(1);
    expect(projection.tasks).toHaveLength(1);
    expect(projection.tasks[0]?.state).toBe("wait");
    expect(projection.tasks[0]?.waitReason).toBe("needs_input");
    expect(projection.tasks[0]?.stateConfidence).toBe("direct");
    const json = serializeProjection(projection);
    expect(json).not.toContain("Windows agent 骨架");
    expect(json).not.toContain("run-src-wait-1");
    expect(json).not.toContain("host-src-mbp");
  });

  it("W0-B1-negative: offline or invalid fallback does not reuse another account", () => {
    const previousA = projectFresh();
    const offlineB = projectWatchLite({
      snapshot: null,
      previous: previousA,
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-codex-personal",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    expect(offlineB.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-codex-personal"));
    expect(offlineB.quota?.opaqueId).not.toBe(previousA.quota?.opaqueId);
    expect(offlineB.quota?.publicAlias).toBe("demo-quota-b");
    expect(offlineB.quota?.publicAlias).not.toBe("demo-quota-a");
    expect(offlineB.quota?.pct).toBeNull();
    expect(offlineB.quota?.lastValidPct).toBeNull();
    expect(offlineB.quota?.lastValidDirection).toBeNull();
    expect(offlineB.quota?.evidenceMissing).toBe(true);
    expect(offlineB.freshness.sourceSampledAt).toBeNull();

    const invalidB = projectWatchLite({
      snapshot: { schema: "nope" },
      previous: previousA,
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-codex-personal",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(invalidB.input.error).toBe("invalid_version");
    expect(invalidB.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-codex-personal"));
    expect(invalidB.quota?.pct).toBeNull();
    expect(invalidB.quota?.lastValidPct).toBeNull();
    expect(invalidB.quota?.publicAlias).not.toBe("demo-quota-a");
  });

  it("W0-B1/B3 matrix: selected A/B/none × fresh → missing-evidence → offline/invalid", () => {
    const freshA = projectFresh();
    const missingA = projectMissingEvidence(freshA, "sub-src-claude-home");
    const idA = opaqueId("sub", "sub-src-claude-home");
    const idB = opaqueId("sub", "sub-src-codex-personal");

    const fallback = (
      previous: WatchLiteProjection,
      selected: string | null,
      mode: "offline" | "invalid",
    ) =>
      projectWatchLite({
        snapshot: mode === "offline" ? null : { schema: "nope" },
        previous,
        publicAliases: DEMO_ALIASES,
        selectedSourceId: selected,
        now: DEMO_NOW,
        clockMode: "demo",
        connectivity: mode === "offline" ? "offline" : "online",
      });

    for (const mode of ["offline", "invalid"] as const) {
      const selectedAFresh = fallback(freshA, "sub-src-claude-home", mode);
      expect(selectedAFresh.quota?.opaqueId).toBe(idA);
      expect(selectedAFresh.quota?.publicAlias).toBe("demo-quota-a");
      expect(selectedAFresh.quota?.pct).toBe(62);
      expect(selectedAFresh.quota?.direction).toBe("used");
      expect(selectedAFresh.quota?.windowLabel).toBe("5h");
      expect(selectedAFresh.quota?.lastValidPct).toBe(62);
      expect(selectedAFresh.quota?.evidenceMissing).toBe(false);

      const selectedBFresh = fallback(freshA, "sub-src-codex-personal", mode);
      expect(selectedBFresh.quota?.opaqueId).toBe(idB);
      expect(selectedBFresh.quota?.publicAlias).toBe("demo-quota-b");
      expect(selectedBFresh.quota?.pct).toBeNull();
      expect(selectedBFresh.quota?.lastValidPct).toBeNull();
      expect(selectedBFresh.quota?.evidenceMissing).toBe(true);

      const unselectedFresh = fallback(freshA, null, mode);
      expect(unselectedFresh.quota?.opaqueId).toBe(idA);
      expect(unselectedFresh.quota?.pct).toBe(62);
      expect(unselectedFresh.quota?.direction).toBe("used");
      expect(unselectedFresh.quota?.lastValidPct).toBe(62);

      const selectedAMissing = fallback(missingA, "sub-src-claude-home", mode);
      expect(selectedAMissing.quota?.opaqueId).toBe(idA);
      expect(selectedAMissing.quota?.pct).toBeNull();
      expect(selectedAMissing.quota?.direction).toBeNull();
      expect(selectedAMissing.quota?.windowLabel).toBeNull();
      expect(selectedAMissing.quota?.evidenceMissing).toBe(true);
      expect(selectedAMissing.quota?.lastValidPct).toBe(62);
      expect(selectedAMissing.quota?.lastValidDirection).toBe("used");
      expect(selectedAMissing.quota?.lastValidWindowLabel).toBe("5h");
      expect(selectedAMissing.quota?.lastValidWindowMs).toBe(18_000_000);

      const selectedBMissing = fallback(missingA, "sub-src-codex-personal", mode);
      expect(selectedBMissing.quota?.opaqueId).toBe(idB);
      expect(selectedBMissing.quota?.pct).toBeNull();
      expect(selectedBMissing.quota?.lastValidPct).toBeNull();

      const unselectedMissing = fallback(missingA, null, mode);
      expect(unselectedMissing.quota?.opaqueId).toBe(idA);
      expect(unselectedMissing.quota?.pct).toBeNull();
      expect(unselectedMissing.quota?.direction).toBeNull();
      expect(unselectedMissing.quota?.lastValidPct).toBe(62);
      expect(unselectedMissing.quota?.lastValidDirection).toBe("used");
      expect(unselectedMissing.quota?.lastValidWindowLabel).toBe("5h");
    }
  });

  it("W0-B2-negative: untrusted freshness/staleHosts cannot fake current counts", () => {
    const untrustedFreshness: unknown[] = [
      null,
      { oldestHostMs: 120000 },
      { oldestHostMs: 120000, staleHosts: null },
      { oldestHostMs: 120000, staleHosts: "host-src-mbp" },
      { oldestHostMs: 120000, staleHosts: 1 },
      { oldestHostMs: 120000, staleHosts: { id: "host-src-mbp" } },
      { oldestHostMs: "120000", staleHosts: [] },
      { oldestHostMs: -1, staleHosts: [] },
      { oldestHostMs: 120000.5, staleHosts: [] },
      { oldestHostMs: 120000, staleHosts: [null] },
      { oldestHostMs: 120000, staleHosts: [1] },
      { oldestHostMs: 120000, staleHosts: [{}] },
      { oldestHostMs: 120000, staleHosts: [""] },
    ];
    for (const freshness of untrustedFreshness) {
      const projection = projectFreshSnapshot((snapshot) => {
        markFreshHostStale(snapshot);
        snapshot.freshness = freshness;
      });
      const json = serializeProjection(projection);
      expect(json).not.toContain("host-src-mbp");
      expect(json).not.toContain("staleHosts");
      expect(projection.input.accepted).toBe(true);
      expect(projection.quota?.pct).toBe(62);
      expect(projection.counts.countsAre).toBe("unknown");
      expect(projection.counts.active).toBeNull();
      expect(projection.counts.waitingInput).toBeNull();
    }

    const missingFreshness = projectFreshSnapshot((snapshot) => {
      markFreshHostStale(snapshot);
      delete snapshot.freshness;
    });
    expect(missingFreshness.counts.countsAre).toBe("unknown");
    expect(missingFreshness.counts.active).toBeNull();
    expect(missingFreshness.counts.waitingInput).toBeNull();
  });

  it("W0-B2-negative: missing or malformed hosts cannot fake current counts", () => {
    const missingHosts = projectFreshSnapshot((snapshot) => {
      delete snapshot.hosts;
    });
    expect(missingHosts.counts.countsAre).toBe("unknown");
    expect(missingHosts.counts.active).toBeNull();
    expect(missingHosts.counts.waitingInput).toBeNull();

    const nullHosts = projectFreshSnapshot((snapshot) => {
      snapshot.hosts = null;
    });
    expect(nullHosts.counts.countsAre).toBe("unknown");
    expect(nullHosts.counts.active).toBeNull();

    const badHosts: unknown[] = ["nope", [{ id: "host-src-mbp" }], [{ status: "stale" }]];
    for (const hosts of badHosts) {
      const projection = projectFreshSnapshot((snapshot) => {
        snapshot.hosts = hosts;
      });
      expect(projection.counts.countsAre).toBe("unknown");
      expect(projection.counts.active).toBeNull();
      expect(projection.counts.waitingInput).toBeNull();
    }
  });

  it("W0-B2-positive: legal empty staleHosts can still mean no stale hosts", () => {
    const legalEmpty = projectFreshSnapshot((snapshot) => {
      snapshot.freshness = { oldestHostMs: 120000, staleHosts: [] };
    });
    expect(legalEmpty.counts.countsAre).toBe("current");
    expect(legalEmpty.counts.active).toBe(1);
    expect(legalEmpty.counts.waitingInput).toBe(1);
    expect(legalEmpty.quota?.pct).toBe(62);
    expect(legalEmpty.quota?.direction).toBe("used");
  });

  it("W0-B2-negative: host status stale is not overridden by empty staleHosts", () => {
    const projection = projectFreshSnapshot((snapshot) => {
      snapshot.freshness = { oldestHostMs: 120000, staleHosts: [] };
      markFreshHostStale(snapshot);
    });
    expect(projection.input.accepted).toBe(true);
    expect(projection.quota?.pct).toBe(62);
    expect(projection.quota?.direction).toBe("used");
    expect(projection.counts.countsAre).toBe("historical");
    expect(projection.counts.countsAre).not.toBe("current");
    expect(projection.counts.active).toBe(1);
    expect(projection.counts.waitingInput).toBe(1);
  });

  it("W0-B2-negative: host status stale is excluded from current even when staleHosts is empty", () => {
    const projection = projectFreshSnapshot((snapshot) => {
      snapshot.freshness = { oldestHostMs: 120000, staleHosts: [] };
      const hosts = snapshot.hosts as Array<Record<string, unknown>>;
      hosts.push({
        id: "host-src-stale",
        label: "Stale Box",
        os: "darwin",
        seenAt: "2026-09-05T11:59:50.000Z",
        status: "stale",
      });
      const runs = snapshot.runs as Array<{ id: string; hostId: string }>;
      const wait = runs.find((run) => run.id === "run-src-wait-1");
      if (!wait) throw new Error("missing wait run");
      wait.hostId = "host-src-stale";
    });
    expect(projection.counts.countsAre).toBe("current");
    expect(projection.counts.active).toBe(1);
    expect(projection.counts.waitingInput).toBe(0);
    expect(projection.quota?.pct).toBe(62);
    const json = serializeProjection(projection);
    expect(json).not.toContain("host-src-stale");
    expect(json).not.toContain("Stale Box");
  });

  it("W0-B2-negative: explicit host error/offline status cannot fake current counts", () => {
    for (const status of ["error", "offline"]) {
      const projection = projectFreshSnapshot((snapshot) => {
        const hosts = snapshot.hosts as Array<{ status: string }>;
        const host = hosts[0];
        if (!host) throw new Error("missing host");
        host.status = status;
      });
      expect(projection.quota?.pct).toBe(62);
      expect(projection.counts.countsAre).toBe("unknown");
      expect(projection.counts.active).toBeNull();
      expect(projection.counts.waitingInput).toBeNull();
    }
  });

  it("W0-B2-positive: legal empty runs stay current zero when a host is stale", () => {
    const snapshot = cloneJson(loadJson("snapshots/fresh.json")) as Record<string, unknown>;
    snapshot.runs = [];
    snapshot.freshness = { oldestHostMs: 120000, staleHosts: [] };
    markFreshHostStale(snapshot);
    const projection = projectWatchLite({
      snapshot,
      evidence: loadJson("evidence/fresh.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    expect(projection.counts.countsAre).toBe("current");
    expect(projection.counts.active).toBe(0);
    expect(projection.counts.waitingInput).toBe(0);
    expect(projection.tasks).toEqual([]);
    expect(projection.quota?.pct).toBe(62);
  });

  it("W0-B3-negative: opposite quota directions for the same sample are unknown in either order", () => {
    for (const quotaPair of bothOrders(CLAUDE_USED_5H, CLAUDE_REMAINING_5H)) {
      const projection = projectFresh({ evidence: [...quotaPair, TASK_SOURCE_FRESH] });
      expect(projection.quota?.pct).toBeNull();
      expect(projection.quota?.direction).toBeNull();
      expect(projection.quota?.windowLabel).toBeNull();
      expect(projection.quota?.evidenceMissing).toBe(true);
      expect(projection.freshness.sourceSampledAt).toBeNull();
      expect(projection.freshness.kind).toBe("unknown");
      expect(projection.counts.countsAre).toBe("current");
      expect(projection.counts.active).toBe(1);
      expect(projection.counts.waitingInput).toBe(1);
    }
  });

  it("W0-B3-negative: opposite quota sample times for the same window are unknown in either order", () => {
    for (const quotaPair of bothOrders(CLAUDE_USED_5H, CLAUDE_USED_5H_OLD)) {
      const projection = projectFresh({ evidence: [...quotaPair, TASK_SOURCE_FRESH] });
      expect(projection.quota?.pct).toBeNull();
      expect(projection.quota?.direction).toBeNull();
      expect(projection.quota?.evidenceMissing).toBe(true);
      expect(projection.freshness.sourceSampledAt).toBeNull();
      expect(projection.freshness.kind).toBe("unknown");
      expect(projection.counts.countsAre).toBe("current");
    }
  });

  it("W0-B3-negative: 5h and 7d evidence for the same source are unknown in either order", () => {
    for (const quotaPair of bothOrders(CLAUDE_USED_5H, CLAUDE_USED_7D)) {
      const projection = projectFresh({ evidence: [...quotaPair, TASK_SOURCE_FRESH] });
      expect(projection.quota?.pct).toBeNull();
      expect(projection.quota?.direction).toBeNull();
      expect(projection.quota?.windowLabel).toBeNull();
      expect(projection.quota?.evidenceMissing).toBe(true);
      expect(projection.counts.countsAre).toBe("current");
    }
  });

  it("W0-B3-positive: exact duplicate quota evidence keeps the unique sample in either order", () => {
    for (const quotaPair of bothOrders(CLAUDE_USED_5H, { ...CLAUDE_USED_5H })) {
      const projection = projectFresh({ evidence: [...quotaPair, TASK_SOURCE_FRESH] });
      expect(projection.quota?.pct).toBe(62);
      expect(projection.quota?.direction).toBe("used");
      expect(projection.quota?.windowLabel).toBe("5h");
      expect(projection.quota?.evidenceMissing).toBe(false);
      expect(projection.freshness.kind).toBe("fresh");
      expect(projection.counts.countsAre).toBe("current");
    }
  });

  it("W0-B3-positive: different sources keep their own quota identity in either evidence order", () => {
    for (const quotaPair of bothOrders(CLAUDE_USED_5H, CODEX_REMAINING_5H)) {
      const evidence = [...quotaPair, TASK_SOURCE_FRESH];
      const selectedA = projectFresh({ evidence, selectedSourceId: "sub-src-claude-home" });
      expect(selectedA.quota?.pct).toBe(62);
      expect(selectedA.quota?.direction).toBe("used");
      expect(selectedA.quota?.windowLabel).toBe("5h");
      expect(selectedA.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-claude-home"));
      expect(selectedA.counts.countsAre).toBe("current");

      const selectedB = projectCodex({ evidence });
      expect(selectedB.quota?.pct).toBe(81);
      expect(selectedB.quota?.direction).toBe("remaining");
      expect(selectedB.quota?.windowLabel).toBe("5h");
      expect(selectedB.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-codex-personal"));
      expect(selectedB.quota?.opaqueId).not.toBe(selectedA.quota?.opaqueId);
    }
  });

  it("W0-B3-positive: a legal single quota sample still displays evidenced percent", () => {
    const projection = projectFresh({ evidence: [CLAUDE_USED_5H, TASK_SOURCE_FRESH] });
    expect(projection.quota?.pct).toBe(62);
    expect(projection.quota?.direction).toBe("used");
    expect(projection.quota?.windowLabel).toBe("5h");
    expect(projection.quota?.evidenceMissing).toBe(false);
    expect(projection.freshness.kind).toBe("fresh");
    expect(projection.counts.countsAre).toBe("current");
  });

  it("W0-B2-negative: opposite task-source sample times are unknown in either order", () => {
    for (const taskPair of bothOrders(TASK_SOURCE_FRESH, TASK_SOURCE_OLD)) {
      const projection = projectFresh({ evidence: [CLAUDE_USED_5H, ...taskPair] });
      expect(projection.quota?.pct).toBe(62);
      expect(projection.quota?.direction).toBe("used");
      expect(projection.freshness.kind).toBe("fresh");
      expect(projection.freshness.sourceSampledAt).toBe(LAST_VALID_AT);
      expect(projection.freshness.taskSourceSampledAt).toBeNull();
      expect(projection.counts.countsAre).toBe("unknown");
      expect(projection.counts.active).toBeNull();
      expect(projection.counts.waitingInput).toBeNull();
    }
  });

  it("W0-B2-positive: exact duplicate task-source evidence keeps the unique sample", () => {
    const projection = projectFresh({
      evidence: [CLAUDE_USED_5H, TASK_SOURCE_FRESH, { ...TASK_SOURCE_FRESH }],
    });
    expect(projection.quota?.pct).toBe(62);
    expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
    expect(projection.counts.countsAre).toBe("current");
    expect(projection.counts.active).toBe(1);
    expect(projection.counts.waitingInput).toBe(1);
  });

  it("W0-B3-negative: duplicate subscription ids with conflicting pct are unknown in either order", () => {
    const claude = fixtureSubscription("sub-src-claude-home");
    const idA = opaqueId("sub", "sub-src-claude-home");
    for (const selected of ["sub-src-claude-home", null] as const) {
      for (const pair of bothOrders(withWindowPct(claude, "5h", 10), withWindowPct(claude, "5h", 90))) {
        const projection = projectFreshWithSubscriptions(
          replaceSubscriptionRecords("sub-src-claude-home", pair),
          { selectedSourceId: selected },
        );
        expect(projection.quota?.opaqueId).toBe(idA);
        expect(projection.quota?.pct).toBeNull();
        expect(projection.quota?.pct).not.toBe(10);
        expect(projection.quota?.pct).not.toBe(90);
        expect(projection.quota?.direction).toBeNull();
        expect(projection.quota?.windowLabel).toBeNull();
        expect(projection.quota?.windowMs).toBeNull();
        expect(projection.quota?.evidenceMissing).toBe(true);
        expect(projection.quota?.lastValidPct).toBeNull();
        expect(projection.freshness.sourceSampledAt).toBeNull();
        expect(projection.freshness.kind).toBe("unknown");
        expect(projection.counts.countsAre).toBe("current");
      }
    }
  });

  it("W0-B3-positive: exact duplicate subscription records keep the unique sample in either order", () => {
    const claude = fixtureSubscription("sub-src-claude-home");
    for (const selected of ["sub-src-claude-home", null] as const) {
      for (const pair of bothOrders(cloneJson(claude), cloneJson(claude))) {
        const projection = projectFreshWithSubscriptions(
          replaceSubscriptionRecords("sub-src-claude-home", pair),
          { selectedSourceId: selected },
        );
        expect(projection.quota?.pct).toBe(62);
        expect(projection.quota?.direction).toBe("used");
        expect(projection.quota?.windowLabel).toBe("5h");
        expect(projection.quota?.windowMs).toBe(18_000_000);
        expect(projection.quota?.evidenceMissing).toBe(false);
        expect(projection.quota?.lastValidPct).toBe(62);
        expect(projection.freshness.kind).toBe("fresh");
        expect(projection.counts.countsAre).toBe("current");
      }
    }
  });

  it("W0-B3-positive: conflicting duplicates of A do not change selected B", () => {
    const claude = fixtureSubscription("sub-src-claude-home");
    const evidence = [CLAUDE_USED_5H, CODEX_REMAINING_5H, TASK_SOURCE_FRESH];
    for (const pair of bothOrders(withWindowPct(claude, "5h", 10), withWindowPct(claude, "5h", 90))) {
      const subscriptions = replaceSubscriptionRecords("sub-src-claude-home", pair);
      const selectedB = projectFreshWithSubscriptions(subscriptions, {
        evidence,
        selectedSourceId: "sub-src-codex-personal",
      });
      expect(selectedB.quota?.pct).toBe(81);
      expect(selectedB.quota?.direction).toBe("remaining");
      expect(selectedB.quota?.windowLabel).toBe("5h");
      expect(selectedB.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-codex-personal"));
      expect(selectedB.quota?.evidenceMissing).toBe(false);

      const selectedA = projectFreshWithSubscriptions(subscriptions, {
        evidence,
        selectedSourceId: "sub-src-claude-home",
      });
      expect(selectedA.quota?.pct).toBeNull();
      expect(selectedA.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-claude-home"));
      expect(selectedA.quota?.evidenceMissing).toBe(true);
    }
  });

  it("W0-B3-positive: conflicting duplicates of B do not change selected A", () => {
    const codex = fixtureSubscription("sub-src-codex-personal");
    const evidence = [CLAUDE_USED_5H, CODEX_REMAINING_5H, TASK_SOURCE_FRESH];
    for (const pair of bothOrders(withWindowPct(codex, "5h", 10), withWindowPct(codex, "5h", 90))) {
      const subscriptions = replaceSubscriptionRecords("sub-src-codex-personal", pair);
      const selectedA = projectFreshWithSubscriptions(subscriptions, {
        evidence,
        selectedSourceId: "sub-src-claude-home",
      });
      expect(selectedA.quota?.pct).toBe(62);
      expect(selectedA.quota?.direction).toBe("used");
      expect(selectedA.quota?.windowLabel).toBe("5h");
      expect(selectedA.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-claude-home"));
      expect(selectedA.quota?.evidenceMissing).toBe(false);

      const selectedB = projectFreshWithSubscriptions(subscriptions, {
        evidence,
        selectedSourceId: "sub-src-codex-personal",
      });
      expect(selectedB.quota?.pct).toBeNull();
      expect(selectedB.quota?.opaqueId).toBe(opaqueId("sub", "sub-src-codex-personal"));
      expect(selectedB.quota?.evidenceMissing).toBe(true);
    }
  });

  it("W0-B3-positive: identical duplicate windows of the same key still bind", () => {
    const claude = fixtureSubscription("sub-src-claude-home");
    claude.windows = [cloneJson(FIVE_H_WINDOW), cloneJson(FIVE_H_WINDOW), cloneJson(SEVEN_D_WINDOW)];
    const projection = projectFreshWithSubscriptions(
      replaceSubscriptionRecords("sub-src-claude-home", [claude]),
    );
    expect(projection.quota?.pct).toBe(62);
    expect(projection.quota?.direction).toBe("used");
    expect(projection.quota?.windowLabel).toBe("5h");
    expect(projection.quota?.resetsAt).toBe(FIVE_H_WINDOW.resetsAt);
    expect(projection.quota?.evidenceMissing).toBe(false);
    expect(projection.freshness.kind).toBe("fresh");
  });

  it("W0-B3-negative: same-key windows with conflicting pct or resetsAt bind unknown", () => {
    const claudePct = fixtureSubscription("sub-src-claude-home");
    claudePct.windows = [
      { ...FIVE_H_WINDOW, pct: 10 },
      { ...FIVE_H_WINDOW, pct: 90 },
      cloneJson(SEVEN_D_WINDOW),
    ];
    const conflictedFiveH = projectFreshWithSubscriptions(
      replaceSubscriptionRecords("sub-src-claude-home", [claudePct]),
    );
    expect(conflictedFiveH.quota?.pct).toBeNull();
    expect(conflictedFiveH.quota?.direction).toBeNull();
    expect(conflictedFiveH.quota?.windowLabel).toBeNull();
    expect(conflictedFiveH.quota?.evidenceMissing).toBe(true);

    const sevenDStillBinds = projectFreshWithSubscriptions(
      replaceSubscriptionRecords("sub-src-claude-home", [claudePct]),
      { evidence: [CLAUDE_USED_7D, TASK_SOURCE_FRESH] },
    );
    expect(sevenDStillBinds.quota?.pct).toBe(41);
    expect(sevenDStillBinds.quota?.windowLabel).toBe("7d");
    expect(sevenDStillBinds.quota?.evidenceMissing).toBe(false);

    const claudeReset = fixtureSubscription("sub-src-claude-home");
    claudeReset.windows = [
      cloneJson(FIVE_H_WINDOW),
      { ...FIVE_H_WINDOW, resetsAt: "2026-09-05T18:00:00.000Z" },
      cloneJson(SEVEN_D_WINDOW),
    ];
    const conflictedResets = projectFreshWithSubscriptions(
      replaceSubscriptionRecords("sub-src-claude-home", [claudeReset]),
    );
    expect(conflictedResets.quota?.pct).toBeNull();
    expect(conflictedResets.quota?.windowLabel).toBeNull();
    expect(conflictedResets.quota?.evidenceMissing).toBe(true);
  });

  it("W0-B3-negative: conflicting current subscription sample is not promoted on replay", () => {
    const claude = fixtureSubscription("sub-src-claude-home");
    const subscriptions = replaceSubscriptionRecords("sub-src-claude-home", [
      withWindowPct(claude, "5h", 10),
      withWindowPct(claude, "5h", 90),
    ]);
    const conflicted = projectFreshWithSubscriptions(subscriptions);
    expect(conflicted.quota?.pct).toBeNull();
    expect(conflicted.quota?.lastValidPct).toBeNull();
    expect(conflicted.quota?.evidenceMissing).toBe(true);

    const previous = projectFresh();
    const conflictedAfterFresh = projectFreshWithSubscriptions(subscriptions, { previous });
    expect(conflictedAfterFresh.quota?.pct).toBeNull();
    expect(conflictedAfterFresh.quota?.direction).toBeNull();
    expect(conflictedAfterFresh.quota?.windowLabel).toBeNull();
    expect(conflictedAfterFresh.quota?.lastValidPct).toBe(62);
    expect(conflictedAfterFresh.quota?.lastValidAt).toBe(LAST_VALID_AT);
    expect(conflictedAfterFresh.quota?.lastValidDirection).toBe("used");
    expect(conflictedAfterFresh.quota?.lastValidWindowLabel).toBe("5h");
    expect(conflictedAfterFresh.quota?.lastValidWindowMs).toBe(18_000_000);
    expect(conflictedAfterFresh.quota?.evidenceMissing).toBe(true);

    const offlineAfterConflict = projectWatchLite({
      snapshot: null,
      previous: conflictedAfterFresh,
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    expect(offlineAfterConflict.quota?.pct).toBeNull();
    expect(offlineAfterConflict.quota?.pct).not.toBe(10);
    expect(offlineAfterConflict.quota?.pct).not.toBe(90);
    expect(offlineAfterConflict.quota?.lastValidPct).toBe(62);
    expect(offlineAfterConflict.quota?.evidenceMissing).toBe(true);

    const missingAfterConflict = projectMissingEvidence(conflictedAfterFresh, "sub-src-claude-home");
    expect(missingAfterConflict.quota?.pct).toBeNull();
    expect(missingAfterConflict.quota?.lastValidPct).toBe(62);
    expect(missingAfterConflict.quota?.lastValidPct).not.toBe(10);
    expect(missingAfterConflict.quota?.lastValidPct).not.toBe(90);

    const offlineFromBareConflict = projectWatchLite({
      snapshot: null,
      previous: conflicted,
      publicAliases: DEMO_ALIASES,
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    expect(offlineFromBareConflict.quota?.pct).toBeNull();
    expect(offlineFromBareConflict.quota?.lastValidPct).toBeNull();
  });

  it("W0-B6-positive: exact duplicate run records keep one current task in either order", () => {
    const wait = fixtureRun("run-src-wait-1");
    const original = replaceRunRecords("run-src-wait-1", [wait]);
    for (const runs of [
      [...original, cloneJson(wait)],
      [cloneJson(wait), ...original],
    ]) {
      const projection = projectFreshRuns(runs);
      expect(projection.input.accepted).toBe(true);
      expect(projection.quota?.pct).toBe(62);
      expect(projection.counts.countsAre).toBe("current");
      expect(projection.counts.active).toBe(1);
      expect(projection.counts.waitingInput).toBe(1);
      expect(projection.tasks).toHaveLength(3);
      expect(uniqueOpaqueIdCount(projection)).toBe(3);
      expect(projection.tasks.filter((task) => task.state === "wait")).toHaveLength(1);
    }
  });

  it("W0-B6-negative: same run id with conflicting state/hostId/lastActivityAt untrusts the collection in either order", () => {
    const wait = fixtureRun("run-src-wait-1");
    const activeConflict = cloneJson(wait);
    activeConflict.state = "active";
    activeConflict.stateConfidence = "derived";
    delete activeConflict.waitReason;
    const hostConflict = cloneJson(wait);
    hostConflict.hostId = "host-src-other";
    const timeConflict = cloneJson(wait);
    timeConflict.lastActivityAt = "2026-09-05T10:00:00.000Z";
    for (const conflict of [activeConflict, hostConflict, timeConflict]) {
      for (const pair of bothOrders(cloneJson(wait), conflict)) {
        const projection = projectFreshRuns(replaceRunRecords("run-src-wait-1", pair));
        expect(projection.input.accepted).toBe(true);
        expect(projection.quota?.pct).toBe(62);
        expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
        expect(projection.counts.countsAre).toBe("unknown");
        expect(projection.counts.active).toBeNull();
        expect(projection.counts.waitingInput).toBeNull();
        expect(projection.tasks).toEqual([]);
        const json = serializeProjection(projection);
        expect(json).not.toContain("run-src-wait-1");
        expect(json).not.toContain("Windows agent 骨架");
        expect(json).not.toContain("host-src-other");
      }
    }
  });

  it("W0-B6-positive: exact duplicate runs on a stale host stay historical once", () => {
    const wait = fixtureRun("run-src-wait-1");
    const original = replaceRunRecords("run-src-wait-1", [wait]);
    for (const runs of [
      [...original, cloneJson(wait)],
      [cloneJson(wait), ...original],
    ]) {
      const projection = projectFreshSnapshot((snapshot) => {
        snapshot.freshness = { oldestHostMs: 120000, staleHosts: [] };
        markFreshHostStale(snapshot);
        snapshot.runs = runs;
      });
      expect(projection.input.accepted).toBe(true);
      expect(projection.quota?.pct).toBe(62);
      expect(projection.counts.countsAre).toBe("historical");
      expect(projection.counts.countsAre).not.toBe("current");
      expect(projection.counts.active).toBe(1);
      expect(projection.counts.waitingInput).toBe(1);
      expect(projection.tasks).toHaveLength(3);
      expect(uniqueOpaqueIdCount(projection)).toBe(3);
    }
  });

  it("W0-B6-negative: conflicting same-id runs on a stale host untrust the collection", () => {
    const wait = fixtureRun("run-src-wait-1");
    const activeConflict = cloneJson(wait);
    activeConflict.state = "active";
    activeConflict.stateConfidence = "derived";
    delete activeConflict.waitReason;
    for (const pair of bothOrders(cloneJson(wait), activeConflict)) {
      const projection = projectFreshSnapshot((snapshot) => {
        snapshot.freshness = { oldestHostMs: 120000, staleHosts: [] };
        markFreshHostStale(snapshot);
        snapshot.runs = replaceRunRecords("run-src-wait-1", pair);
      });
      expect(projection.input.accepted).toBe(true);
      expect(projection.quota?.pct).toBe(62);
      expect(projection.counts.countsAre).toBe("unknown");
      expect(projection.counts.countsAre).not.toBe("historical");
      expect(projection.counts.active).toBeNull();
      expect(projection.counts.waitingInput).toBeNull();
      expect(projection.tasks).toEqual([]);
    }
  });

  it("W0-B6-positive: exact duplicate cached wait task stays unique on offline fallback in either order", () => {
    const previous = projectFresh();
    const wait = fixtureWaitTask(previous);
    for (const at of ["start", "end"] as const) {
      const projection = projectWatchLite({
        snapshot: null,
        previous: previousWithExtraWait(previous, wait, at),
        now: DEMO_NOW,
        clockMode: "demo",
        connectivity: "offline",
      });
      expect(projection.input.usedPrevious).toBe(true);
      expect(projection.freshness.kind).toBe("offline");
      expect(projection.quota?.pct).toBe(62);
      expect(projection.counts.countsAre).toBe("historical");
      expect(projection.counts.active).toBe(1);
      expect(projection.counts.waitingInput).toBe(1);
      expect(projection.tasks).toHaveLength(3);
      expectUniqueTaskOpaqueIds(projection);
      expect(projection.tasks.filter((task) => task.state === "wait")).toHaveLength(1);
    }
  });

  it("W0-B6-positive: exact duplicate cached wait task stays unique on invalid fallback in either order", () => {
    const previous = projectFresh();
    const wait = fixtureWaitTask(previous);
    for (const at of ["start", "end"] as const) {
      const projection = projectWatchLite({
        snapshot: { schema: "nope" },
        previous: previousWithExtraWait(previous, wait, at),
        now: DEMO_NOW,
        clockMode: "demo",
        connectivity: "online",
      });
      expect(projection.input.error).toBe("invalid_version");
      expect(projection.input.usedPrevious).toBe(true);
      expect(projection.quota?.pct).toBe(62);
      expect(projection.counts.countsAre).toBe("historical");
      expect(projection.counts.active).toBe(1);
      expect(projection.counts.waitingInput).toBe(1);
      expect(projection.tasks).toHaveLength(3);
      expectUniqueTaskOpaqueIds(projection);
      expect(projection.tasks.filter((task) => task.state === "wait")).toHaveLength(1);
    }
  });

  it("W0-B6-negative: cached same opaqueId with conflicting state or lastActivityAt untrusts tasks on offline fallback in either order", () => {
    const previous = projectFresh();
    const wait = fixtureWaitTask(previous);
    const stateConflict = { ...cloneJson(wait), state: "active" as const, waitReason: null };
    const timeConflict = { ...cloneJson(wait), lastActivityAt: "2026-09-05T10:00:00.000Z" };
    for (const conflict of [stateConflict, timeConflict]) {
      for (const at of ["start", "end"] as const) {
        const projection = projectWatchLite({
          snapshot: null,
          previous: previousWithExtraWait(previous, conflict, at),
          now: DEMO_NOW,
          clockMode: "demo",
          connectivity: "offline",
        });
        expect(projection.input.usedPrevious).toBe(true);
        expect(projection.freshness.kind).toBe("offline");
        expect(projection.quota?.pct).toBe(62);
        expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
        expect(projection.counts.countsAre).toBe("unknown");
        expect(projection.counts.countsAre).not.toBe("historical");
        expect(projection.counts.active).toBeNull();
        expect(projection.counts.waitingInput).toBeNull();
        expect(projection.tasks).toEqual([]);
        expectUniqueTaskOpaqueIds(projection);
      }
    }
  });

  it("W0-B6-negative: cached same opaqueId with conflicting state or lastActivityAt untrusts tasks on invalid fallback in either order", () => {
    const previous = projectFresh();
    const wait = fixtureWaitTask(previous);
    const stateConflict = { ...cloneJson(wait), state: "active" as const, waitReason: null };
    const timeConflict = { ...cloneJson(wait), lastActivityAt: "2026-09-05T10:00:00.000Z" };
    for (const conflict of [stateConflict, timeConflict]) {
      for (const at of ["start", "end"] as const) {
        const projection = projectWatchLite({
          snapshot: { schema: "nope" },
          previous: previousWithExtraWait(previous, conflict, at),
          now: DEMO_NOW,
          clockMode: "demo",
          connectivity: "online",
        });
        expect(projection.input.error).toBe("invalid_version");
        expect(projection.input.usedPrevious).toBe(true);
        expect(projection.quota?.pct).toBe(62);
        expect(projection.freshness.taskSourceSampledAt).toBe(LAST_VALID_AT);
        expect(projection.counts.countsAre).toBe("unknown");
        expect(projection.counts.active).toBeNull();
        expect(projection.counts.waitingInput).toBeNull();
        expect(projection.tasks).toEqual([]);
        expectUniqueTaskOpaqueIds(projection);
      }
    }
  });

  it("W0-B6-positive: tasks opaqueId stays unique across four fixtures and fresh→offline replay", () => {
    const fresh = projectFresh();
    const stale = projectWatchLite({
      snapshot: loadJson("snapshots/stale.json"),
      evidence: loadJson("evidence/stale.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const offline = projectWatchLite({
      snapshot: null,
      previous: fresh,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    const unknown = projectWatchLite({
      snapshot: loadJson("snapshots/unknown.json"),
      publicAliases: loadJson("aliases/demo.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    for (const projection of [fresh, stale, offline, unknown]) {
      expectUniqueTaskOpaqueIds(projection);
    }
    expect(offline.input.usedPrevious).toBe(true);
    expect(offline.counts.waitingInput).toBe(1);
    expect(offline.tasks).toHaveLength(3);
  });

  it("W0-B6-positive: serialized snapshot projection is byte-identical across run permutations and duplicate placement", () => {
    const original = freshSnapshotRuns();
    const wait = fixtureRun("run-src-wait-1");
    const arrangements = arrangementsWithExactDuplicate(original, wait);
    const serialized = arrangements.map((runs) => serializeProjection(projectFreshRuns(runs)));
    const first = serialized[0];
    expect(typeof first).toBe("string");
    for (const json of serialized) {
      expect(json).toBe(first);
    }
    for (const runs of arrangements) {
      const projection = projectFreshRuns(runs);
      expect(projection.input.accepted).toBe(true);
      expect(projection.counts.countsAre).toBe("current");
      expect(projection.counts.active).toBe(1);
      expect(projection.counts.waitingInput).toBe(1);
      expect(projection.tasks).toHaveLength(3);
      expectNormativeTaskOrder(projection);
    }
  });

  it("W0-B6-positive: serialized fallback projection is byte-identical across cached task permutations and duplicate placement", () => {
    const previous = projectFresh();
    const wait = fixtureWaitTask(previous);
    const arrangements = arrangementsWithExactDuplicate(previous.tasks, wait);
    const fallbacks = [
      { snapshot: null as unknown, connectivity: "offline" as const, kind: "offline" },
      { snapshot: { schema: "nope" } as unknown, connectivity: "online" as const, kind: "invalid" },
    ];
    for (const fallback of fallbacks) {
      const serialized = arrangements.map((tasks) =>
        serializeProjection(
          projectWatchLite({
            snapshot: fallback.snapshot,
            previous: { ...previous, tasks },
            now: DEMO_NOW,
            clockMode: "demo",
            connectivity: fallback.connectivity,
          }),
        ),
      );
      const first = serialized[0];
      expect(typeof first).toBe("string");
      for (const json of serialized) {
        expect(json).toBe(first);
      }
      for (const tasks of arrangements) {
        const projection = projectWatchLite({
          snapshot: fallback.snapshot,
          previous: { ...previous, tasks },
          now: DEMO_NOW,
          clockMode: "demo",
          connectivity: fallback.connectivity,
        });
        expect(projection.input.usedPrevious).toBe(true);
        if (fallback.kind === "offline") {
          expect(projection.freshness.kind).toBe("offline");
        } else {
          expect(projection.input.error).toBe("invalid_version");
        }
        expect(projection.counts.countsAre).toBe("historical");
        expect(projection.counts.active).toBe(1);
        expect(projection.counts.waitingInput).toBe(1);
        expect(projection.tasks).toHaveLength(3);
        expectNormativeTaskOrder(projection);
      }
    }
  });

  it("W0-B6-positive: exact duplicate host records keep hostSeenAt and current counts in either order", () => {
    const host = fixtureHost("host-src-mbp");
    for (const hosts of bothOrders(cloneJson(host), cloneJson(host))) {
      const projection = projectFreshSnapshot((snapshot) => {
        snapshot.hosts = hosts;
      });
      expect(projection.input.accepted).toBe(true);
      expect(projection.quota?.pct).toBe(62);
      expect(projection.freshness.hostSeenAt).toBe(FROZEN_HOST_SEEN_AT);
      expect(projection.freshness.hostSeenIsNotSourceFresh).toBe(true);
      expect(projection.freshness.kind).toBe("fresh");
      expect(projection.counts.countsAre).toBe("current");
      expect(projection.counts.active).toBe(1);
      expect(projection.counts.waitingInput).toBe(1);
    }
  });

  it("W0-B6-negative: same host id with conflicting seenAt or status untrusts hosts in either order", () => {
    const host = fixtureHost("host-src-mbp");
    const seenConflict = cloneJson(host);
    seenConflict.seenAt = OLDER_HOST_SEEN_AT;
    const statusConflict = cloneJson(host);
    statusConflict.status = "stale";
    for (const conflict of [seenConflict, statusConflict]) {
      for (const pair of bothOrders(cloneJson(host), conflict)) {
        const projection = projectFreshSnapshot((snapshot) => {
          snapshot.hosts = pair;
        });
        expect(projection.input.accepted).toBe(true);
        expect(projection.quota?.pct).toBe(62);
        expect(projection.freshness.hostSeenAt).toBeNull();
        expect(projection.freshness.hostSeenIsNotSourceFresh).toBe(true);
        expect(projection.freshness.kind).toBe("fresh");
        expect(projection.freshness.kind).not.toBe("stale");
        expect(projection.counts.countsAre).toBe("unknown");
        expect(projection.counts.active).toBeNull();
        expect(projection.counts.waitingInput).toBeNull();
      }
    }
  });

  it("W0-B6-positive: distinct host ids keep the max seenAt in either order", () => {
    const newer = fixtureHost("host-src-mbp");
    const older = {
      id: "host-src-other",
      label: "Other Box",
      os: "linux",
      seenAt: OLDER_HOST_SEEN_AT,
      status: "ok",
    };
    for (const pair of bothOrders(newer, older)) {
      const projection = projectFreshSnapshot((snapshot) => {
        snapshot.hosts = pair;
      });
      expect(projection.input.accepted).toBe(true);
      expect(projection.quota?.pct).toBe(62);
      expect(projection.freshness.hostSeenAt).toBe(FROZEN_HOST_SEEN_AT);
      expect(projection.freshness.hostSeenAt).not.toBe(OLDER_HOST_SEEN_AT);
      expect(projection.freshness.hostSeenIsNotSourceFresh).toBe(true);
      expect(projection.freshness.kind).toBe("fresh");
      expect(projection.counts.countsAre).toBe("current");
      expect(projection.counts.active).toBe(1);
      expect(projection.counts.waitingInput).toBe(1);
      const json = serializeProjection(projection);
      expect(json).not.toContain("host-src-other");
      expect(json).not.toContain("Other Box");
    }
  });

  it("W0-B3-positive: multiple evidenced subscriptions without selection stay null in either order", () => {
    const claude = fixtureSubscription("sub-src-claude-home");
    const codex = fixtureSubscription("sub-src-codex-personal");
    const evidence = dualAccountEvidence();
    const results: WatchLiteProjection[] = [];
    for (const pair of bothOrders(claude, codex)) {
      const projection = projectFreshWithSubscriptions(pair, {
        selectedSourceId: null,
        evidence,
      });
      results.push(projection);
      expect(projection.quota).toBeNull();
      expect(projection.freshness.sourceSampledAt).toBeNull();
      expect(projection.freshness.hostSeenAt).toBe(FROZEN_HOST_SEEN_AT);
      expect(projection.freshness.hostSeenIsNotSourceFresh).toBe(true);
      expect(projection.counts.countsAre).toBe("current");
      expect(projection.counts.active).toBe(1);
      expect(projection.counts.waitingInput).toBe(1);
    }
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual(results[1]);
  });

  it("W0-B6-positive: four demo fixtures and offline replay keep frozen hostSeenAt", () => {
    const fresh = projectFresh();
    const stale = projectWatchLite({
      snapshot: loadJson("snapshots/stale.json"),
      evidence: loadJson("evidence/stale.json"),
      publicAliases: loadJson("aliases/demo.json"),
      selectedSourceId: "sub-src-claude-home",
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    const offline = projectWatchLite({
      snapshot: null,
      previous: fresh,
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "offline",
    });
    const unknown = projectWatchLite({
      snapshot: loadJson("snapshots/unknown.json"),
      publicAliases: loadJson("aliases/demo.json"),
      now: DEMO_NOW,
      clockMode: "demo",
      connectivity: "online",
    });
    for (const projection of [fresh, stale, offline, unknown]) {
      expect(projection.freshness.hostSeenAt).toBe(FROZEN_HOST_SEEN_AT);
      expect(projection.freshness.hostSeenIsNotSourceFresh).toBe(true);
    }
    expect(JSON.parse(serializeProjection(fresh))).toEqual(loadJson("projections/fresh.json"));
    expect(JSON.parse(serializeProjection(stale))).toEqual(loadJson("projections/stale.json"));
    expect(JSON.parse(serializeProjection(offline))).toEqual(loadJson("projections/offline.json"));
    expect(JSON.parse(serializeProjection(unknown))).toEqual(loadJson("projections/unknown.json"));
  });
});


describe("Watch Lite calendar validation", () => {
  it.each(["2026-02-30T12:00:00Z", "2025-02-29T12:00:00+08:00", "1900-02-29T12:00:00Z", "2026-04-31T12:00:00Z", "2026-09-13T24:00:00Z"])("rejects normalized invalid date %s", value => {
    expect(parseIso(value)).toBeNull();
  });
  it.each(["2024-02-29T12:00:00Z", "2000-02-29T12:00:00+08:00", "2026-09-13T12:00:00.123456789-03:00"])("preserves valid date %s", value => {
    expect(parseIso(value)).toBe(value);
  });
});

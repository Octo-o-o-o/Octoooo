export const SNAPSHOT_SCHEMA_V2 = "aindle.snapshot.v2" as const;
export const PROJECTION_SCHEMA_V1 = "octoooo.watch-lite.projection.v1" as const;

export const FIXED_PUBLIC_ALIASES = [
  "quota-selected",
  "task-active",
  "task-wait",
  "task-idle",
  "task-done",
  "task-fail",
  "task-unknown",
] as const;

export type FixedPublicAlias = (typeof FIXED_PUBLIC_ALIASES)[number];

export type ClockMode = "real" | "demo";
export type Connectivity = "online" | "offline" | "unknown";
export type FreshnessKind = "fresh" | "stale" | "offline" | "unknown";
export type QuotaDirection = "used" | "remaining";
export type QuotaConfidence = "live" | "cached" | "stale" | "error" | "none" | "unknown";
export type TaskState = "active" | "wait" | "idle" | "done" | "fail" | "unknown";
export type SignalConfidence = "direct" | "derived" | "unknown";
export type CountCurrency = "current" | "historical" | "unknown";
export type InputError = "invalid_version" | "malformed" | "not_object" | null;
export type SnapshotVersion = typeof SNAPSHOT_SCHEMA_V2 | "invalid" | "unknown";

export type WatchLiteQuota = {
  opaqueId: string;
  publicAlias: string;
  pct: number | null;
  direction: QuotaDirection | null;
  windowLabel: string | null;
  windowMs: number | null;
  resetsAt: string | null;
  confidence: QuotaConfidence;
  lastValidPct: number | null;
  lastValidAt: string | null;
  lastValidConfidence: QuotaConfidence | null;
  lastValidDirection: QuotaDirection | null;
  lastValidWindowLabel: string | null;
  lastValidWindowMs: number | null;
  evidenceMissing: boolean;
};

export type WatchLiteTask = {
  opaqueId: string;
  publicAlias: string;
  state: TaskState;
  stateConfidence: SignalConfidence;
  waitReason: "needs_input" | null;
  waitIsPermissionApproval: false;
  idleIsSuccess: false;
  lastActivityAt: string | null;
};

export type WatchLiteProjection = {
  schema: typeof PROJECTION_SCHEMA_V1;
  demo: true;
  clockMode: ClockMode;
  evaluatedAt: string;
  availability: Connectivity;
  input: {
    accepted: boolean;
    version: SnapshotVersion;
    error: InputError;
    usedPrevious: boolean;
  };
  freshness: {
    kind: FreshnessKind;
    sourceSampledAt: string | null;
    taskSourceSampledAt: string | null;
    generatedAt: string | null;
    hostSeenAt: string | null;
    lastValidAt: string | null;
    generatedAtIsNotSourceFresh: true;
    hostSeenIsNotSourceFresh: true;
  };
  quota: WatchLiteQuota | null;
  tasks: WatchLiteTask[];
  counts: {
    active: number | null;
    waitingInput: number | null;
    countsAre: CountCurrency;
  };
};

export type ProjectRequest = {
  snapshot: unknown;
  now?: string | null;
  clockMode?: ClockMode;
  previous?: unknown;
  evidence?: unknown;
  publicAliases?: unknown;
  connectivity?: Connectivity;
  selectedSourceId?: string | null;
};

export type FreshnessRules = {
  freshMaxMs: number;
};

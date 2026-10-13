import type {
  Connectivity,
  CountCurrency,
  FreshnessKind,
  FreshnessRules,
} from "./types.js";

export const DEFAULT_FRESHNESS_RULES: FreshnessRules = {
  freshMaxMs: 5 * 60 * 1000,
};

export function evaluateFreshnessKind(args: {
  nowMs: number;
  sourceSampledAt: string | null;
  availability: Connectivity;
  rules?: FreshnessRules;
}): FreshnessKind {
  if (args.availability === "offline") return "offline";
  if (args.sourceSampledAt === null) return "unknown";
  const sampledMs = Date.parse(args.sourceSampledAt);
  if (!Number.isFinite(sampledMs)) return "unknown";
  const age = args.nowMs - sampledMs;
  const freshMaxMs = args.rules?.freshMaxMs ?? DEFAULT_FRESHNESS_RULES.freshMaxMs;
  if (age > freshMaxMs) return "stale";
  if (age < 0) return "stale";
  return "fresh";
}

export function countsCurrency(kind: FreshnessKind): CountCurrency {
  if (kind === "fresh") return "current";
  if (kind === "unknown") return "unknown";
  return "historical";
}

export function windowLabelFromMs(ms: number): string | null {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (ms % day === 0) return `${ms / day}d`;
  if (ms % hour === 0) return `${ms / hour}h`;
  if (ms % minute === 0) return `${ms / minute}m`;
  return `${Math.round(ms / 1000)}s`;
}

export interface AttentionState {
  status: string;
  availability: string;
  episodeId: string | null;
}

export interface AttentionStep {
  state: AttentionState;
  opened: boolean;
  reason: "unchanged" | "baseline" | "entered" | "held" | "left" | "unhealthy";
}

/**
 * 冷启动已有 needs_attention 只建基线。
 * 健康非 attention → 健康 attention 才开周期。
 * unknown/stale 恢复、连续、乱序都不新开。
 */
export function reduceAttention(
  previous: AttentionState | null,
  next: { status: string; availability: string; changed: boolean },
  episodeId: string,
): AttentionStep {
  if (!next.changed) {
    return {
      state: previous ?? { status: next.status, availability: next.availability, episodeId: null },
      opened: false,
      reason: "unchanged",
    };
  }
  if (previous === null) {
    return {
      state: { status: next.status, availability: next.availability, episodeId: null },
      opened: false,
      reason: "baseline",
    };
  }
  const entering = next.status === "needs_attention" && previous.status !== "needs_attention";
  const healthy = next.availability === "healthy" && previous.availability === "healthy";
  if (entering && healthy) {
    return {
      state: { status: next.status, availability: next.availability, episodeId },
      opened: true,
      reason: "entered",
    };
  }
  return {
    state: {
      status: next.status,
      availability: next.availability,
      episodeId: next.status === "needs_attention" ? previous.episodeId : null,
    },
    opened: false,
    reason: entering ? "unhealthy" : next.status === "needs_attention" ? "held" : "left",
  };
}

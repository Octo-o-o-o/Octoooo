import { randomUUID } from "node:crypto";
import type { EventJournal } from "./events.js";
import type { Provider, ProviderRegistry } from "./providers.js";
import type { Store } from "./store.js";
import type {
  Activity,
  ContextMode,
  ContextState,
  EventEnvelope,
} from "./types.js";

export interface RoutingDecision {
  context: ContextMode;
  targets: string[];
  reasons: string[];
}

export interface RecordedRoutingDecision extends RoutingDecision {
  event: EventEnvelope;
}

export interface RoutingExplanation {
  activity_id: string;
  correlation_id: string;
  targets: string[];
  reasons: string[];
  decided_at: string;
}

interface Candidate {
  target: "web-surface" | "mac-notification" | "ntfy-mobile" | "activity-inbox";
  preference: number;
  requiredOutput: string;
  integrationMode?: Provider["integration_mode"];
}

const candidatesByContext: Record<ContextMode, Candidate[]> = {
  home: [
    { target: "web-surface", preference: 100, requiredOutput: "screen-large" },
    {
      target: "mac-notification",
      preference: 90,
      requiredOutput: "notification",
    },
  ],
  away: [
    {
      target: "ntfy-mobile",
      preference: 100,
      requiredOutput: "notification",
      integrationMode: "receiver-only",
    },
  ],
  dnd: [
    { target: "activity-inbox", preference: 100, requiredOutput: "storage" },
  ],
};

const contextConstraint: Record<ContextMode, string> = {
  home: "约束：context=home 仅允许 Web 与 Mac 本地呈现，排除移动推送",
  away: "约束：context=away 排除本地屏幕，只允许 receiver-only 移动推送",
  dnd: "约束：context=dnd 禁止所有外部呈现，只保留 Activity 收件箱",
};

const contextPreference: Record<ContextMode, string> = {
  home: "偏好：屏前优先 Web 大屏，并以 Mac 通知作为同场补充",
  away: "偏好：离开时优先随身的 ntfy 通知",
  dnd: "偏好：勿扰时仅持久化，等待 owner 主动查看",
};

function candidateAllowed(
  candidate: Candidate,
  providers: Map<string, Provider>,
): boolean {
  const provider = providers.get(candidate.target);
  if (
    provider === undefined ||
    !provider.allowlisted ||
    !["high", "medium"].includes(provider.integration_reliability) ||
    !provider.output.includes(candidate.requiredOutput)
  ) {
    return false;
  }
  return (
    candidate.integrationMode === undefined ||
    provider.integration_mode === candidate.integrationMode
  );
}

export function routeActivity(
  context: ContextMode,
  providers: readonly Provider[],
): RoutingDecision {
  const byId = new Map(providers.map((provider) => [provider.id, provider]));
  const eligible = candidatesByContext[context]
    .filter((candidate) => candidateAllowed(candidate, byId))
    .sort((left, right) => right.preference - left.preference);
  const targets = eligible.map((candidate) => candidate.target);

  if (targets.length > 0) {
    return {
      context,
      targets,
      reasons: [
        contextConstraint[context],
        `约束：${targets.join("、")} 通过 devices.yaml allowlist、可靠度与输出能力检查`,
        contextPreference[context],
      ],
    };
  }

  const inbox = candidatesByContext.dnd[0];
  if (inbox !== undefined && candidateAllowed(inbox, byId)) {
    return {
      context,
      targets: [inbox.target],
      reasons: [
        contextConstraint[context],
        "约束：没有候选端点通过 allowlist、可靠度与能力检查",
        "偏好：安全回落到 Activity 收件箱，不做外部推送",
      ],
    };
  }

  return {
    context,
    targets: [],
    reasons: [
      contextConstraint[context],
      "约束：没有候选端点通过检查，且 Activity 收件箱未显式 allowlist",
      "偏好：默认拒绝，不向任何 adapter 投递",
    ],
  };
}

export class RoutingService {
  constructor(
    private readonly store: Store,
    private readonly journal: EventJournal,
    private readonly providers: ProviderRegistry,
  ) {}

  getContext(): ContextState {
    return this.store.getContext();
  }

  setContext(context: ContextMode): { state: ContextState; event: EventEnvelope } {
    this.providers.requireAllowlisted("owner");
    const changedAt = new Date().toISOString();
    const state = this.store.setContext(context, changedAt);
    const event = this.journal.append({
      correlationId: randomUUID(),
      type: "system.context_changed",
      source: { id: "owner", kind: "owner" },
      subject: { kind: "context", id: context },
      security: {
        sourceTrust: "owner",
        actionRisk: "L2",
        sideEffectAllowed: true,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: { context, changed_by: "owner" },
      },
      occurredAt: changedAt,
    });
    return { state, event };
  }

  decide(activity: Activity): RecordedRoutingDecision {
    this.providers.requireAllowlisted("gateway");
    const decision = routeActivity(
      this.store.getContext().context,
      this.providers.inventory.providers,
    );
    const event = this.journal.append({
      correlationId: activity.correlation_id,
      type: "routing.decided",
      source: { id: "gateway", kind: "gateway" },
      subject: { kind: "activity", id: activity.id },
      security: {
        sourceTrust: "owner",
        actionRisk: "L1",
        sideEffectAllowed: false,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: {
          activity_id: activity.id,
          targets: decision.targets,
          reasons: decision.reasons,
        },
      },
    });
    return { ...decision, event };
  }

  why(activity: Activity): RoutingExplanation | null {
    const event = this.store
      .listEvents(activity.correlation_id)
      .reverse()
      .find(
        (candidate) =>
          candidate.type === "routing.decided" &&
          candidate.subject.kind === "activity" &&
          candidate.subject.id === activity.id,
      );
    if (event === undefined || event.payload.kind !== "inline") return null;
    const data = event.payload.data;
    if (
      typeof data !== "object" ||
      data === null ||
      !("targets" in data) ||
      !("reasons" in data) ||
      !Array.isArray(data.targets) ||
      !Array.isArray(data.reasons)
    ) {
      return null;
    }
    return {
      activity_id: activity.id,
      correlation_id: activity.correlation_id,
      targets: data.targets.filter(
        (value): value is string => typeof value === "string",
      ),
      reasons: data.reasons.filter(
        (value): value is string => typeof value === "string",
      ),
      decided_at: event.occurred_at,
    };
  }
}

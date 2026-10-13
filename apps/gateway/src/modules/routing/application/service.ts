import { randomUUID } from "node:crypto";
import type { Activity, PublicDevice, ContextState, ContextMode, EventEnvelope, PresentationCap } from "@anyvia/contracts/types";
import { routeActivity, type ActionPolicy, type RoutingExplanation, type RecordedRoutingDecision } from "../domain/policy.js";
import type { RoutingRepository, RoutingJournal, RoutingProviders } from "../ports/repository.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function presentationMap(value: unknown): Record<string, PresentationCap> {
  if (!isRecord(value)) return {};
  const next: Record<string, PresentationCap> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === "silent" || item === "summary" || item === "full") {
      next[key] = item;
    }
  }
  return next;
}

function actionPolicyMap(value: unknown): Record<string, ActionPolicy> {
  if (!isRecord(value)) return {};
  const next: Record<string, ActionPolicy> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === "draft_only" || item === "none") {
      next[key] = item;
    }
  }
  return next;
}

export class RoutingService {
  // routing.decided 事件不可变：why() 首次计算后按 activity_id 缓存，
  // 消除 sync/广播/历史路径的重复事件重放与 ajv 校验
  private readonly explanationCache = new Map<string, RoutingExplanation | null>();

  constructor(
    private readonly store: RoutingRepository,
    private readonly journal: RoutingJournal,
    private readonly providers: RoutingProviders,
  ) {}

  getContext(): ContextState {
    return this.store.getContext();
  }

  nativePushAllowed(activity: Activity, device: PublicDevice): boolean {
    return this.getContext().context === "away" && device.revoked_at === null &&
      device.scopes.includes("activity:view") && ["mobile", "tablet"].includes(device.form_factor) &&
      device.presentation_cap !== "silent" && activity.presentation_request !== "silent";
  }

  setContext(context: ContextMode): { state: ContextState; event: EventEnvelope } {
    this.providers.requireAllowlisted("owner");
    const changedAt = new Date().toISOString();
    return this.store.runInTransaction(() => {
      const state = this.store.setContext(context, changedAt);
      const event = this.journal.append({
        schemaVersion: "1.0.0",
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
    });
  }

  decide(activity: Activity): RecordedRoutingDecision {
    this.providers.requireAllowlisted("gateway");
    const decision = routeActivity(
      activity,
      this.store.listDevices(),
      this.store.getContext().context,
      this.providers.inventory.providers,
    );
    const event = this.journal.append({
      schemaVersion: "1.1.0",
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
          channels: decision.channels,
          targets: decision.targets,
          presentation_by_target: decision.presentation_by_target,
          action_policy_by_target: decision.action_policy_by_target,
          reasons: decision.reasons,
        },
      },
    });
    return { ...decision, event };
  }

  why(activity: Activity): RoutingExplanation | null {
    const cached = this.explanationCache.get(activity.id);
    if (cached !== undefined) return cached;
    const event = this.store
      .listEvents(activity.correlation_id)
      .reverse()
      .find(
        (candidate) =>
          candidate.type === "routing.decided" &&
          candidate.subject.kind === "activity" &&
          candidate.subject.id === activity.id,
      );
    if (event === undefined || event.payload.kind !== "inline") {
      this.explanationCache.set(activity.id, null);
      return null;
    }
    const data = event.payload.data;
    if (
      !isRecord(data) ||
      !("targets" in data) ||
      !("reasons" in data) ||
      !Array.isArray(data.targets) ||
      !Array.isArray(data.reasons)
    ) {
      this.explanationCache.set(activity.id, null);
      return null;
    }
    const explanation: RoutingExplanation = {
      activity_id: activity.id,
      correlation_id: activity.correlation_id,
      channels: stringArray(data.channels),
      targets: stringArray(data.targets),
      presentation_by_target: presentationMap(data.presentation_by_target),
      action_policy_by_target: actionPolicyMap(data.action_policy_by_target),
      reasons: stringArray(data.reasons),
      decided_at: event.occurred_at,
    };
    this.explanationCache.set(activity.id, explanation);
    return explanation;
  }
}

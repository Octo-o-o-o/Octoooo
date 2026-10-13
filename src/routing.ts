import { randomUUID } from "node:crypto";
import type { EventJournal } from "./events.js";
import type { Provider, ProviderRegistry } from "./providers.js";
import type { Store } from "./store.js";
import type {
  Activity,
  ActivityAction,
  AuthClass,
  ContextMode,
  ContextState,
  Device,
  DeviceTarget,
  EndpointId,
  EventEnvelope,
  Occasion,
  PresentationCap,
  PresentationRequest,
  SensitivityLevel,
  UrgencyLevel,
} from "./types.js";

export type ActionPolicy = "draft_only" | "none";

export interface RoutingActivityInput {
  urgency: UrgencyLevel;
  sensitivity: SensitivityLevel;
  presentation_request: PresentationRequest;
  actions: readonly ActivityAction[];
}

export interface RoutingDeviceInput {
  id: string;
  target: DeviceTarget;
  scopes: readonly string[];
  revoked_at: string | null;
  presentation_cap: PresentationCap;
  auth_class: AuthClass;
  occasion: Occasion;
}

export interface RoutingDecision {
  context: ContextMode;
  channels: string[];
  targets: EndpointId[];
  presentation_by_target: Record<string, PresentationCap>;
  action_policy_by_target: Record<string, ActionPolicy>;
  reasons: string[];
}

export interface RecordedRoutingDecision extends RoutingDecision {
  event: EventEnvelope;
}

export interface RoutingExplanation {
  activity_id: string;
  correlation_id: string;
  channels: string[];
  targets: string[];
  presentation_by_target: Record<string, PresentationCap>;
  action_policy_by_target: Record<string, ActionPolicy>;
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

const channelCap: Record<Candidate["target"], PresentationCap> = {
  "web-surface": "full",
  "mac-notification": "summary",
  "ntfy-mobile": "summary",
  "activity-inbox": "silent",
};

export function presentationCapForChannel(channel: string): PresentationCap | null {
  if (!Object.prototype.hasOwnProperty.call(channelCap, channel)) return null;
  return channelCap[channel as Candidate["target"]];
}

const deviceBackedChannels = new Set<Candidate["target"]>([
  "web-surface",
  "mac-notification",
]);

const PRIVACY_SLOT_CLOSED =
  "约束：privacy_input_to_strong_auth 关闭，不把流量改写到仅强设备";

const REASON_NO_PROVIDER =
  "约束：没有候选端点通过 allowlist、可靠度与能力检查";
const REASON_NO_INBOX =
  "约束：没有候选端点通过检查，且 Activity 收件箱未显式 allowlist";
const REASON_INBOX_RELIABILITY =
  "约束：Activity 收件箱已 allowlist，但 integration_reliability 不在 high、medium，已按可靠度淘汰";
const REASON_INBOX_OUTPUT =
  "约束：Activity 收件箱已 allowlist，但 output 不含 storage，输出能力不足";
const REASON_REQUEST_SILENT =
  "约束：presentation_request=silent，外部 endpoint 不以外部呈现投递";
const REASON_DEVICE_CAP_SILENT =
  "约束：设备 presentation_cap=silent，外部 endpoint 不以外部呈现投递";
const REASON_CHANNEL_CAP_SILENT =
  "约束：通道 presentation_cap=silent，外部 endpoint 不以外部呈现投递";
const REASON_ACTIVITY_UNCHANGED = "约束：事维度未改变候选通道集合";
const REASON_SENSITIVITY_HIGH =
  "约束：sensitivity=high 将弱认证或共享场合的外部呈现封顶为 summary";
const REASON_FALLBACK_INBOX = "偏好：安全回落到 Activity 收件箱，不做外部推送";
const REASON_FALLBACK_NONE = "偏好：默认拒绝，不向任何 adapter 投递";

function allowlistPassedReason(channelIds: readonly string[]): string {
  return `约束：${channelIds.join("、")} 通过 devices.yaml allowlist、可靠度与输出能力检查`;
}

function noViewableDeviceReason(channelIds: readonly string[]): string {
  return `约束：${channelIds.join("、")} 没有已配对、未 revoke、含 activity:view 的设备`;
}

const presentationRank: Record<PresentationCap, number> = {
  silent: 0,
  summary: 1,
  full: 2,
};

function minPresentation(...caps: PresentationCap[]): PresentationCap {
  return caps.reduce((lowest, cap) =>
    presentationRank[cap] < presentationRank[lowest] ? cap : lowest,
  );
}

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

function inboxIneligibleReason(providers: Map<string, Provider>): string {
  const inbox = candidatesByContext.dnd[0];
  const requiredOutput = inbox?.requiredOutput ?? "storage";
  const provider = providers.get("activity-inbox");
  if (provider === undefined || !provider.allowlisted) {
    return REASON_NO_INBOX;
  }
  if (!["high", "medium"].includes(provider.integration_reliability)) {
    return REASON_INBOX_RELIABILITY;
  }
  if (!provider.output.includes(requiredOutput)) {
    return REASON_INBOX_OUTPUT;
  }
  return REASON_INBOX_RELIABILITY;
}

function isViewableDevice(
  device: RoutingDeviceInput,
  channel: Candidate["target"],
): boolean {
  return (
    device.revoked_at === null &&
    device.scopes.includes("activity:view") &&
    device.target === channel
  );
}

function contextPresentationCap(context: ContextMode): PresentationCap {
  if (context === "dnd") return "silent";
  if (context === "away") return "summary";
  return "full";
}

function sensitivityPresentationCap(
  sensitivity: SensitivityLevel,
  channel: Candidate["target"],
  device: RoutingDeviceInput | undefined,
): PresentationCap {
  if (sensitivity !== "high" || channel === "activity-inbox") return "full";
  if (device === undefined) return "summary";
  if (device.auth_class === "weak") return "summary";
  if (device.occasion === "life") return "summary";
  return "full";
}

function urgencyBoost(channel: Candidate["target"], urgency: UrgencyLevel): number {
  if (channel !== "mac-notification" && channel !== "ntfy-mobile") return 0;
  if (urgency === "critical") return 20;
  if (urgency === "high") return 10;
  return 0;
}

function actionPolicyFor(activity: RoutingActivityInput): ActionPolicy {
  return activity.actions.length === 0 ? "none" : "draft_only";
}

function deviceEndpoint(id: string): EndpointId {
  return `device:${id}`;
}

function channelEndpoint(id: string): EndpointId {
  return `channel:${id}`;
}

function capsWithoutSensitivity(
  activity: RoutingActivityInput,
  context: ContextMode,
  channel: Candidate["target"],
  device: RoutingDeviceInput | undefined,
): PresentationCap[] {
  const caps: PresentationCap[] = [
    activity.presentation_request,
    channelCap[channel],
    contextPresentationCap(context),
  ];
  if (device !== undefined) caps.push(device.presentation_cap);
  return caps;
}

function effectivePresentation(
  activity: RoutingActivityInput,
  context: ContextMode,
  channel: Candidate["target"],
  device: RoutingDeviceInput | undefined,
): PresentationCap {
  return minPresentation(
    ...capsWithoutSensitivity(activity, context, channel, device),
    sensitivityPresentationCap(activity.sensitivity, channel, device),
  );
}

function sensitivityLowersExternal(
  activity: RoutingActivityInput,
  context: ContextMode,
  channel: Candidate["target"],
  device: RoutingDeviceInput | undefined,
): boolean {
  if (channel === "activity-inbox") return false;
  const without = minPresentation(
    ...capsWithoutSensitivity(activity, context, channel, device),
  );
  const withSensitivity = effectivePresentation(activity, context, channel, device);
  return presentationRank[withSensitivity] < presentationRank[without];
}

export function routeActivity(
  activity: RoutingActivityInput,
  devices: readonly RoutingDeviceInput[],
  context: ContextMode,
  providers: readonly Provider[],
): RoutingDecision {
  const byId = new Map(providers.map((provider) => [provider.id, provider]));
  const eligible = candidatesByContext[context]
    .map((candidate, index) => ({
      candidate,
      index,
      preference:
        candidate.preference + urgencyBoost(candidate.target, activity.urgency),
    }))
    .filter((entry) => candidateAllowed(entry.candidate, byId))
    .sort(
      (left, right) =>
        right.preference - left.preference || left.index - right.index,
    );

  const channels: string[] = [];
  const targets: EndpointId[] = [];
  const presentation_by_target: Record<string, PresentationCap> = {};
  const action_policy_by_target: Record<string, ActionPolicy> = {};
  const eligibleChannelIds = eligible.map((entry) => entry.candidate.target);
  const missingDeviceChannels: string[] = [];
  let deviceCapSilentRemoved = false;
  let channelCapSilentRemoved = false;
  let sensitivityLoweredExternal = false;

  const addEndpoint = (
    channel: Candidate["target"],
    endpoint: EndpointId,
    presentation: PresentationCap,
    policy: ActionPolicy,
  ): void => {
    if (!channels.includes(channel)) channels.push(channel);
    if (targets.includes(endpoint)) return;
    targets.push(endpoint);
    presentation_by_target[endpoint] = presentation;
    action_policy_by_target[endpoint] = policy;
  };

  for (const { candidate } of eligible) {
    if (deviceBackedChannels.has(candidate.target)) {
      const matched = devices
        .filter((device) => isViewableDevice(device, candidate.target))
        .slice()
        .sort((left, right) => left.id.localeCompare(right.id));
      if (matched.length === 0) {
        missingDeviceChannels.push(candidate.target);
        continue;
      }
      for (const device of matched) {
        if (
          sensitivityLowersExternal(activity, context, candidate.target, device)
        ) {
          sensitivityLoweredExternal = true;
        }
        const presentation = effectivePresentation(
          activity,
          context,
          candidate.target,
          device,
        );
        if (presentation === "silent") {
          if (device.presentation_cap === "silent") deviceCapSilentRemoved = true;
          if (channelCap[candidate.target] === "silent") {
            channelCapSilentRemoved = true;
          }
          continue;
        }
        addEndpoint(
          candidate.target,
          deviceEndpoint(device.id),
          presentation,
          actionPolicyFor(activity),
        );
      }
      continue;
    }

    if (sensitivityLowersExternal(activity, context, candidate.target, undefined)) {
      sensitivityLoweredExternal = true;
    }
    const presentation = effectivePresentation(
      activity,
      context,
      candidate.target,
      undefined,
    );
    if (presentation === "silent" && candidate.target !== "activity-inbox") {
      if (channelCap[candidate.target] === "silent") channelCapSilentRemoved = true;
      continue;
    }
    addEndpoint(
      candidate.target,
      channelEndpoint(candidate.target),
      presentation,
      actionPolicyFor(activity),
    );
  }

  const reasons: string[] = [contextConstraint[context]];
  const appendMatterReason = (): void => {
    if (activity.presentation_request === "silent") {
      reasons.push(REASON_REQUEST_SILENT);
    } else if (sensitivityLoweredExternal) {
      reasons.push(REASON_SENSITIVITY_HIGH);
    } else {
      reasons.push(REASON_ACTIVITY_UNCHANGED);
    }
  };
  const appendEndpointDropReasons = (): void => {
    if (deviceCapSilentRemoved) reasons.push(REASON_DEVICE_CAP_SILENT);
    if (channelCapSilentRemoved) reasons.push(REASON_CHANNEL_CAP_SILENT);
    if (missingDeviceChannels.length > 0) {
      reasons.push(noViewableDeviceReason(missingDeviceChannels));
    }
  };

  if (targets.length === 0) {
    const inbox = candidatesByContext.dnd[0];
    if (inbox !== undefined && candidateAllowed(inbox, byId)) {
      const presentation = effectivePresentation(
        activity,
        context,
        inbox.target,
        undefined,
      );
      addEndpoint(
        inbox.target,
        channelEndpoint(inbox.target),
        presentation,
        actionPolicyFor(activity),
      );
      if (eligibleChannelIds.length === 0) {
        reasons.push(REASON_NO_PROVIDER);
      } else {
        reasons.push(allowlistPassedReason(eligibleChannelIds));
        appendEndpointDropReasons();
      }
      appendMatterReason();
      reasons.push(PRIVACY_SLOT_CLOSED);
      reasons.push(REASON_FALLBACK_INBOX);
      return {
        context,
        channels,
        targets,
        presentation_by_target,
        action_policy_by_target,
        reasons,
      };
    }
    if (eligibleChannelIds.length === 0) {
      reasons.push(inboxIneligibleReason(byId));
    } else {
      reasons.push(allowlistPassedReason(eligibleChannelIds));
      appendEndpointDropReasons();
      reasons.push(inboxIneligibleReason(byId));
    }
    appendMatterReason();
    reasons.push(PRIVACY_SLOT_CLOSED);
    reasons.push(REASON_FALLBACK_NONE);
    return {
      context,
      channels: [],
      targets: [],
      presentation_by_target: {},
      action_policy_by_target: {},
      reasons,
    };
  }

  reasons.push(allowlistPassedReason(channels));
  appendEndpointDropReasons();
  appendMatterReason();
  reasons.push(PRIVACY_SLOT_CLOSED);
  reasons.push(contextPreference[context]);

  return {
    context,
    channels,
    targets,
    presentation_by_target,
    action_policy_by_target,
    reasons,
  };
}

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
    private readonly store: Store,
    private readonly journal: EventJournal,
    private readonly providers: ProviderRegistry,
  ) {}

  getContext(): ContextState {
    return this.store.getContext();
  }

  nativePushAllowed(activity: Activity, device: Device): boolean {
    return this.getContext().context === "away" && device.revoked_at === null &&
      device.scopes.includes("activity:view") && ["mobile", "tablet"].includes(device.form_factor) &&
      device.presentation_cap !== "silent" && activity.presentation_request !== "silent";
  }

  setContext(context: ContextMode): { state: ContextState; event: EventEnvelope } {
    this.providers.requireAllowlisted("owner");
    const changedAt = new Date().toISOString();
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

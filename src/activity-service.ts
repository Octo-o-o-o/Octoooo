import { randomUUID } from "node:crypto";
import { ClientError } from "./client-error.js";
import { validateContract } from "./contracts.js";
import type { EventJournal } from "./events.js";
import type { Store } from "./store.js";
import type {
  Activity,
  DeliveryStatus,
  EventEnvelope,
  ReplyRecord,
} from "./types.js";

export interface CreateActivityInput {
  owner?: string;
  correlationId?: string;
  title: string;
  body: string;
  sourceId: string;
}

export interface ActivityEventResult {
  activity: Activity;
  event: EventEnvelope;
}

export interface ReplyEventResult {
  reply: ReplyRecord;
  event: EventEnvelope;
}

export class ActivityService {
  constructor(
    private readonly store: Store,
    private readonly journal: EventJournal,
  ) {}

  create(input: CreateActivityInput): ActivityEventResult {
    const now = new Date().toISOString();
    const activity: Activity = {
      schema_version: "1.0.0",
      id: randomUUID(),
      owner: input.owner ?? "owner",
      correlation_id: input.correlationId ?? randomUUID(),
      title: input.title,
      body: input.body,
      status: "unread",
      created_at: now,
      updated_at: now,
      read_at: null,
      dismissed_at: null,
      deliveries: [],
    };
    this.assertValid(activity);
    this.store.createActivity(activity);
    const event = this.journal.append({
      correlationId: activity.correlation_id,
      type: "activity.created",
      source: { id: input.sourceId, kind: "source" },
      subject: { kind: "activity", id: activity.id },
      security: {
        sourceTrust: "owner",
        actionRisk: "L1",
        sideEffectAllowed: false,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: activity,
      },
      occurredAt: now,
    });
    return { activity, event };
  }

  list(includeTerminal = false): Activity[] {
    return this.store.listActivities(includeTerminal);
  }

  get(id: string): Activity | null {
    return this.store.getActivity(id);
  }

  markRead(id: string, surfaceId: string): ActivityEventResult {
    const now = new Date().toISOString();
    const activity = this.store.updateActivityStatus(id, "read", now);
    const event = this.journal.append({
      correlationId: activity.correlation_id,
      type: "activity.read",
      source: { id: surfaceId, kind: "surface" },
      subject: { kind: "activity", id },
      security: {
        sourceTrust: "untrusted",
        actionRisk: "L0",
        sideEffectAllowed: false,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: { activity_id: id, status: "read" },
      },
      occurredAt: now,
    });
    return { activity, event };
  }

  dismiss(id: string, surfaceId: string): ActivityEventResult {
    const now = new Date().toISOString();
    const activity = this.store.updateActivityStatus(id, "dismissed", now);
    const event = this.journal.append({
      correlationId: activity.correlation_id,
      type: "activity.dismissed",
      source: { id: surfaceId, kind: "surface" },
      subject: { kind: "activity", id },
      security: {
        sourceTrust: "untrusted",
        actionRisk: "L0",
        sideEffectAllowed: false,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: { activity_id: id, status: "dismissed" },
      },
      occurredAt: now,
    });
    return { activity, event };
  }

  recordDelivery(
    activityId: string,
    surfaceId: string,
    status: DeliveryStatus = "delivered",
  ): ActivityEventResult {
    const activity = this.requireActivity(activityId);
    const now = new Date().toISOString();
    this.store.upsertDelivery(activityId, surfaceId, status, now);
    const event = this.journal.append({
      correlationId: activity.correlation_id,
      type: "activity.delivered",
      source: { id: "gateway", kind: "gateway" },
      subject: { kind: "activity", id: activityId },
      security: {
        sourceTrust: "owner",
        actionRisk: "L1",
        sideEffectAllowed: false,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: { activity_id: activityId, surface_id: surfaceId, status },
      },
      occurredAt: now,
    });
    return { activity: this.requireActivity(activityId), event };
  }

  acknowledgeDelivery(activityId: string, surfaceId: string): ActivityEventResult {
    const activity = this.requireActivity(activityId);
    const now = new Date().toISOString();
    this.store.upsertDelivery(activityId, surfaceId, "acknowledged", now);
    const event = this.journal.append({
      correlationId: activity.correlation_id,
      type: "activity.delivered",
      source: { id: surfaceId, kind: "surface" },
      subject: { kind: "activity", id: activityId },
      security: {
        sourceTrust: "untrusted",
        actionRisk: "L0",
        sideEffectAllowed: false,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: {
          activity_id: activityId,
          surface_id: surfaceId,
          status: "acknowledged",
        },
      },
      occurredAt: now,
    });
    return { activity: this.requireActivity(activityId), event };
  }

  recordReply(input: {
    correlationId: string;
    activityId?: string;
    deviceId: string;
    text: string;
  }): ReplyEventResult {
    const reply: ReplyRecord = {
      id: randomUUID(),
      correlation_id: input.correlationId,
      activity_id: input.activityId ?? null,
      device_id: input.deviceId,
      text: input.text,
      created_at: new Date().toISOString(),
    };
    this.store.recordReply(reply);
    const event = this.journal.append({
      correlationId: reply.correlation_id,
      type: "reply.received",
      source: { id: input.deviceId, kind: "surface" },
      subject: { kind: "reply", id: reply.id },
      security: {
        sourceTrust: "untrusted",
        actionRisk: "L0",
        sideEffectAllowed: false,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: {
          reply_id: reply.id,
          activity_id: reply.activity_id,
          text: reply.text,
          destination: "test-inbox",
        },
      },
      occurredAt: reply.created_at,
    });
    return { reply, event };
  }

  listReplies(): ReplyRecord[] {
    return this.store.listReplies();
  }

  private requireActivity(id: string): Activity {
    const activity = this.store.getActivity(id);
    if (activity === null) {
      throw new ClientError("Activity 不存在");
    }
    return activity;
  }

  private assertValid(activity: Activity): void {
    const validation = validateContract("activity", activity);
    if (!validation.valid) {
      throw new Error(
        `Activity 违反契约: ${validation.errors
          .map((error) => `${error.instancePath} ${error.message ?? "校验失败"}`)
          .join("; ")}`,
      );
    }
  }
}

import { randomUUID } from "node:crypto";
import { ApplicationError } from "../../shared/error.js";
import {
  normalizeActivity11,
  validateActivityAgainstInventory,
} from "@anyvia/contracts";
import type { ActivityJournalPort } from "../ports/journal.js";


import type { ActivityRepositoryPort } from "../ports/repository.js";
import type { OwnerActivityStatusFilter } from "../domain/query.js";
import type {
  Activity,
  ActivityAction,
  DeliveryStatus,
  EventEnvelope,
  PresentationRequest,
  ReplyRecord,
  SensitivityLevel,
  UrgencyLevel,
} from "@anyvia/contracts/types";

export interface CreateActivityInput {
  owner?: string;
  correlationId?: string;
  title: string;
  body: string;
  sourceId: string;
  urgency?: UrgencyLevel;
  sensitivity?: SensitivityLevel;
  presentationRequest?: PresentationRequest;
  actions?: ActivityAction[];
}

export type ActivityCreatedResult = {
  changed: true;
  activity: Activity;
  event: EventEnvelope;
  deliveryStatus?: DeliveryStatus;
};

export type ActivityChangedResult =
  | ActivityCreatedResult
  | {
      changed: false;
      activity: Activity;
      event: null;
    };

export type DeliveryAckResult =
  | {
      changed: true;
      activity: Activity;
      event: EventEnvelope;
      deliveryStatus: DeliveryStatus;
    }
  | {
      changed: false;
      activity: Activity;
      event: null;
      deliveryStatus: DeliveryStatus;
    };

export type ActivityEventResult = ActivityChangedResult | DeliveryAckResult;

export type ReplyEventResult =
  | {
      changed: true;
      reply: ReplyRecord;
      event: EventEnvelope;
    }
  | {
      changed: false;
      reply: ReplyRecord;
      event: null;
    };

export class ActivityService {
  constructor(
    private readonly store: ActivityRepositoryPort,
    private readonly journal: ActivityJournalPort,
    private readonly providers: { readonly inventory: unknown },
  ) {}

  create(input: CreateActivityInput): ActivityCreatedResult {
    if (this.store.inTransaction()) throw new Error("Use createInTransaction inside an outer transaction");
    const result = this.store.runInTransaction(() => this.createInTransaction(input));
    this.publishCreated(result);
    return result;
  }

  /** SQLite-only composition; the caller owns the outer commit and subsequent publication. */
  createInTransaction(input: CreateActivityInput): ActivityCreatedResult {
    if (!this.store.inTransaction()) throw new Error("Activity creation requires a transaction");
    const now = new Date().toISOString();
    const drafted: Record<string, unknown> = {
      schema_version: "1.1.0",
      id: randomUUID(),
      owner: input.owner ?? "owner",
      correlation_id: input.correlationId ?? randomUUID(),
      title: input.title,
      body: input.body,
      source: { id: input.sourceId, kind: "source" },
      status: "unread",
      created_at: now,
      updated_at: now,
      read_at: null,
      dismissed_at: null,
      deliveries: [],
    };
    if (input.urgency !== undefined) drafted.urgency = input.urgency;
    if (input.sensitivity !== undefined) drafted.sensitivity = input.sensitivity;
    if (input.presentationRequest !== undefined) {
      drafted.presentation_request = input.presentationRequest;
    }
    if (input.actions !== undefined) drafted.actions = input.actions;
    const normalized = normalizeActivity11(drafted);
    const validation = validateActivityAgainstInventory(
      normalized,
      this.providers.inventory,
    );
    if (!validation.valid) {
      throw new Error(
        `Activity 违反契约: ${validation.errors
          .map((error) => `${error.instancePath} ${error.message ?? "校验失败"}`)
          .join("; ")}`,
      );
    }
    const activity = normalized as Activity;
    const envelope = this.journal.prepare({
      schemaVersion: "1.1.0",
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
    this.store.createActivity(activity);
    this.store.appendEvent(envelope);
    return { changed: true, activity, event: envelope };
  }

  publishCreated(result: ActivityCreatedResult): void {
    if (this.store.inTransaction()) throw new Error("Activity publication requires the outer commit");
    this.journal.afterSqliteCommit(result.event);
    this.journal.writeJsonl(result.event);
  }

  list(includeTerminal = false): Activity[] {
    return this.store.listActivities(includeTerminal);
  }

  get(id: string): Activity | null {
    return this.store.getActivity(id);
  }

  markRead(id: string, surfaceId: string): ActivityChangedResult {
    return this.applyActivityTerminal(id, surfaceId, "read");
  }

  dismiss(id: string, surfaceId: string): ActivityChangedResult {
    return this.applyActivityTerminal(id, surfaceId, "dismissed");
  }

  recordDelivery(
    activityId: string,
    surfaceId: string,
    status: DeliveryStatus = "delivered",
  ): ActivityChangedResult {
    const activity = this.requireActivity(activityId);
    const now = new Date().toISOString();
    const event = this.journal.prepare({
      schemaVersion: "1.0.0",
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
    this.store.runInTransaction(() => {
      this.store.upsertDelivery(activityId, surfaceId, status, now);
      this.store.appendEvent(event);
    });
    this.store.afterCommit(() => {
      this.journal.afterSqliteCommit(event);
      this.journal.writeJsonl(event);
    });
    return {
      changed: true,
      activity: this.requireActivity(activityId),
      event,
      deliveryStatus: status,
    };
  }

  acknowledgeDelivery(activityId: string, surfaceId: string): DeliveryAckResult {
    this.requireActivity(activityId);
    let envelope: EventEnvelope | null = null;
    const result = this.store.runInTransaction(() => {
      const latest = this.requireActivity(activityId);
      const current = latest.deliveries.find(
        (delivery) => delivery.surface_id === surfaceId,
      );
      if (
        current !== undefined &&
        (current.status === "read" ||
          current.status === "dismissed" ||
          current.status === "acknowledged")
      ) {
        return {
          changed: false as const,
          activity: latest,
          event: null,
          deliveryStatus: current.status,
        };
      }
      const now = new Date().toISOString();
      const prepared = this.journal.prepare({
        schemaVersion: "1.1.0",
        correlationId: latest.correlation_id,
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
      envelope = prepared;
      this.store.upsertDelivery(activityId, surfaceId, "acknowledged", now);
      this.store.appendEvent(prepared);
      const activity = this.requireActivity(activityId);
      const delivery = activity.deliveries.find(
        (item) => item.surface_id === surfaceId,
      );
      if (delivery === undefined) {
        throw new Error("delivery 写入失败");
      }
      return {
        changed: true as const,
        activity,
        event: prepared,
        deliveryStatus: delivery.status,
      };
    });
    if (result.changed && envelope !== null) {
      const committed = envelope;
      this.store.afterCommit(() => {
        this.journal.afterSqliteCommit(committed);
        this.journal.writeJsonl(committed);
      });
    }
    return result;
  }

  recordReply(input: {
    correlationId: string;
    activityId?: string;
    deviceId: string;
    text: string;
    requestId?: string;
  }): ReplyEventResult {
    if (input.requestId !== undefined) {
      const existing = this.store.findReplyByRequestId(input.deviceId, input.requestId);
      if (existing !== null) {
        if (existing.text !== input.text) {
          throw new ApplicationError("同一 request_id 已绑定不同的回发文本", "conflict");
        }
        // 幂等重放：返回既有 reply，不新增行也不新增事件
        return { changed: false, reply: existing, event: null };
      }
    }
    const reply: ReplyRecord = {
      id: randomUUID(),
      correlation_id: input.correlationId,
      activity_id: input.activityId ?? null,
      device_id: input.deviceId,
      text: input.text,
      request_id: input.requestId ?? null,
      created_at: new Date().toISOString(),
    };
    const event = this.journal.prepare({
      schemaVersion: "1.0.0",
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
    this.store.runInTransaction(() => {
      this.store.recordReply(reply);
      this.store.appendEvent(event);
    });
    this.store.afterCommit(() => {
      this.journal.afterSqliteCommit(event);
      try {
        this.journal.writeJsonl(event);
      } catch (error) {
        this.journal.reportExportFailure(error);
      }
    });
    return { changed: true, reply, event };
  }

  listOwner(filter: {
    status: OwnerActivityStatusFilter;
    limit: number;
    cursor: string | null;
  }): { activities: Activity[]; next_cursor: string | null } {
    return this.store.listOwnerActivities(filter);
  }

  listReplies(): ReplyRecord[] {
    return this.store.listReplies();
  }

  private applyActivityTerminal(
    id: string,
    surfaceId: string,
    status: "read" | "dismissed",
  ): ActivityChangedResult {
    const now = new Date().toISOString();
    const current = this.requireActivity(id);
    if (current.status === status) {
      // 幂等：重复 read/dismiss 不再产生事件、广播或时间戳变化
      return { changed: false, activity: current, event: null };
    }
    const envelope = this.journal.prepare({
      schemaVersion: "1.1.0",
      correlationId: current.correlation_id,
      type: status === "read" ? "activity.read" : "activity.dismissed",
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
        data: { activity_id: id, status },
      },
      occurredAt: now,
    });
    const activity = this.store.runInTransaction(() => {
      const updated = this.store.updateActivityStatus(id, status, now);
      for (const delivery of updated.deliveries) {
        if (delivery.status === "failed") continue;
        this.store.upsertDelivery(id, delivery.surface_id, status, now);
      }
      this.store.appendEvent(envelope);
      return this.requireActivity(id);
    });
    this.store.afterCommit(() => {
      this.journal.afterSqliteCommit(envelope);
      this.journal.writeJsonl(envelope);
    });
    return { changed: true, activity, event: envelope };
  }

  private requireActivity(id: string): Activity {
    const activity = this.store.getActivity(id);
    if (activity === null) {
      throw new ApplicationError("Activity 不存在", "invalid");
    }
    return activity;
  }
}

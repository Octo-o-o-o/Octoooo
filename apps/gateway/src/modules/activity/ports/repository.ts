import type { Activity, ActivityDelivery, ActivityStatus, DeliveryStatus, EventEnvelope, ReplyRecord } from "@anyvia/contracts/types";
import type { OwnerActivityStatusFilter } from "../domain/query.js";
export interface ActivityRepositoryPort {
  inTransaction(): boolean;
  runInTransaction<T>(operation: () => T): T;
  afterCommit(effect: () => void): void;
  appendEvent(event: EventEnvelope): void;
  createActivity(activity: Activity): void;
  getActivity(id: string): Activity | null;
  listActivities(includeTerminal?: boolean): Activity[];
  listOwnerActivities(filter: { status: OwnerActivityStatusFilter; limit: number; cursor: string | null }): { activities: Activity[]; next_cursor: string | null };
  updateActivityStatus(id: string, status: ActivityStatus, updatedAt: string): Activity;
  upsertDelivery(activityId: string, surfaceId: string, status: DeliveryStatus, updatedAt: string): ActivityDelivery;
  recordReply(reply: ReplyRecord): void;
  findReplyByRequestId(deviceId: string, requestId: string): ReplyRecord | null;
  listReplies(): ReplyRecord[];
}

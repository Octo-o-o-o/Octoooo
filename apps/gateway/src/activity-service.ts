import { ActivityService as ActivityApplication } from "./modules/activity/application/service.js";
import { ApplicationError } from "./modules/shared/error.js";
import { ClientError } from "./client-error.js";
export type { CreateActivityInput, ActivityCreatedResult, ActivityChangedResult, DeliveryAckResult, ReplyEventResult } from "./modules/activity/application/service.js";
/** Compatibility for existing internal callers that still inspect HTTP-shaped errors. */
export class ActivityService extends ActivityApplication {
  override recordReply(...args: Parameters<ActivityApplication["recordReply"]>): ReturnType<ActivityApplication["recordReply"]> {
    try { return super.recordReply(...args); }
    catch (error) {
      if (error instanceof ApplicationError && !(error instanceof ClientError)) throw new ClientError(error.message, error.code === "conflict" ? 409 : 400);
      throw error;
    }
  }
}

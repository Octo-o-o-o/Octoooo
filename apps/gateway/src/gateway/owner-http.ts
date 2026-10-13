import type { Activity } from "../types.js";
import type { ActivityService } from "../modules/activity/application/service.js";
import type { RoutingService } from "../modules/routing/application/service.js";
import { HttpError, requireObject, assertOnlyKeys, parseContext, parseOwnerStatus, parseOwnerLimit } from "./validation.js";
export async function ownerReadHttp(method: string, url: URL, context: {
  owner(): void;
  preferProtocol(): void;
  readJson(): Promise<unknown>;
  activities: ActivityService;
  routing: RoutingService;
  requireActivity(id: string): Activity;
  policyChanged(): void;
  reply(status: number, body: unknown): void;
}): Promise<boolean> {
  if (url.pathname === "/v1/context" && method === "GET") {
    context.owner();
    context.reply(200, context.routing.getContext());
    return true;
  }

  if (url.pathname === "/v1/context" && method === "POST") {
    context.owner();
    const body = requireObject(await context.readJson());
    assertOnlyKeys(body, ["context"]);
    const result = context.routing.setContext(parseContext(body.context));
    context.policyChanged();
    context.reply(200, {
      context: result.state,
      event_id: result.event.event_id,
    });
    return true;
  }

  const whyMatch = url.pathname.match(
    /^\/v1\/activities\/([0-9a-f-]{36})\/why$/,
  );
  if (method === "GET" && whyMatch !== null) {
    context.owner();
    const activityId = whyMatch[1];
    if (activityId === undefined) {
      throw new HttpError(400, "Activity id 缺失");
    }
    const activity = context.requireActivity(activityId);
    const explanation = context.routing.why(activity);
    if (explanation === null) {
      throw new HttpError(404, "路由决策不存在");
    }
    context.reply(200, explanation);
    return true;
  }

  if (method === "GET" && url.pathname === "/v1/test-inbox") {
    context.owner();
    context.reply(200, { replies: context.activities.listReplies() });
    return true;
  }

  if (method === "GET" && url.pathname === "/v1/owner/activities") {
    context.owner();
    context.preferProtocol();
    const status = parseOwnerStatus(url.searchParams.get("status"));
    const limit = parseOwnerLimit(url.searchParams.get("limit"));
    const cursorParam = url.searchParams.get("cursor");
    const cursor =
      cursorParam === null || cursorParam.length === 0 ? null : cursorParam;
    const result = context.activities.listOwner({ status, limit, cursor });
    context.reply(200, result);
    return true;
  }

  const ownerDetailMatch = url.pathname.match(
    /^\/v1\/owner\/activities\/([0-9a-f-]{36})$/,
  );
  if (method === "GET" && ownerDetailMatch !== null) {
    context.owner();
    context.preferProtocol();
    const activityId = ownerDetailMatch[1];
    if (activityId === undefined) {
      throw new HttpError(400, "Activity id 缺失");
    }
    const activity = context.activities.get(activityId);
    if (activity === null) {
      throw new HttpError(404, "Activity 不存在");
    }
    context.reply(200, { activity });
    return true;
  }

  return false;
}

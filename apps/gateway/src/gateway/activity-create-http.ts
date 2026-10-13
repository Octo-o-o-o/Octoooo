import type { ProtocolVersion } from "../types.js";
import type { CreateActivityInput } from "../modules/activity/application/service.js";
import { HttpError, requireObject, assertOnlyKeys, requireText, optionalUuid, parseUrgency, parseSensitivity, parsePresentationRequest, parseActivityActions } from "./validation.js";
export function activityCreateInput(value: unknown, protocol: ProtocolVersion): CreateActivityInput {
  const body = requireObject(value);
  if (Object.prototype.hasOwnProperty.call(body, "source")) {
    throw new HttpError(400, "source 不可由客户端指定");
  }
  if (protocol === "1.1.0") {
    assertOnlyKeys(body, [
      "title",
      "body",
      "correlation_id",
      "urgency",
      "sensitivity",
      "presentation_request",
      "actions",
    ]);
  } else {
    assertOnlyKeys(body, ["title", "body", "correlation_id"]);
  }
  const title = requireText(body.title, "title", 200);
  const text = requireText(body.body, "body", 10_000);
  const correlationId = optionalUuid(body.correlation_id, "correlation_id");
  const input: CreateActivityInput = {
    title,
    body: text,
    sourceId: "webhook",
    ...(correlationId === undefined ? {} : { correlationId }),
  };
  if (protocol === "1.1.0") {
    if (Object.prototype.hasOwnProperty.call(body, "urgency")) {
      input.urgency = parseUrgency(body.urgency);
    }
    if (Object.prototype.hasOwnProperty.call(body, "sensitivity")) {
      input.sensitivity = parseSensitivity(body.sensitivity);
    }
    if (Object.prototype.hasOwnProperty.call(body, "presentation_request")) {
      input.presentationRequest = parsePresentationRequest(
        body.presentation_request,
      );
    }
    if (Object.prototype.hasOwnProperty.call(body, "actions")) {
      input.actions = parseActivityActions(body.actions);
    }
  }
  return input;
}

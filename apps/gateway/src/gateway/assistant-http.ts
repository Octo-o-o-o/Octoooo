import type { Device } from "../types.js";
import type { AssistantService, AssistantDevice } from "../modules/assistant/application/service.js";
import type { LlmIntentOutcome } from "../assistant-llm.js";
import { assistantIdentityStillValid } from "../assistant-identity.js";
import { AUDIO_MAX_TEXT_LENGTH } from "../modules/voice/domain/audio.js";
import { HttpError, requireObject, assertOnlyKeys, requireUuid, requireText } from "./validation.js";
interface AssistantHttpContext {
  authorize(query: boolean): Device;
  readJson(): Promise<unknown>;
  understand(id: string, text: string): Promise<LlmIntentOutcome | null>;
  current(id: string): Device | null;
  ready(): boolean;
  active(id: string): boolean;
  assistant: AssistantService;
  assistantDevice(device: Device): AssistantDevice;
  log(value: Record<string, unknown>): void;
  remember(device: Device, channel: string, voice: boolean, payload: ReturnType<AssistantService["turn"]> | ReturnType<AssistantService["confirm"]>): void;
  reply(status: number, body: unknown): void;
  hasDeviceId: boolean;
  status(device: Device): unknown;
  ownerStatus(): unknown;
  owner(): void;
}
function parseAssistantChannel(value: unknown): "siri" | "shortcuts" | "watch-siri" | "device" {
  if (value === undefined) return "device";
  if (value === "siri" || value === "shortcuts" || value === "watch-siri" || value === "device") return value;
  throw new HttpError(400, "channel 无效");
}
export async function assistantHttp(method: string, url: URL, context: AssistantHttpContext): Promise<boolean> {
  if (method === "POST" && url.pathname === "/v1/assistant/turns") {
    const device = context.authorize(true);
    const body = requireObject(await context.readJson());
    assertOnlyKeys(body, ["conversation_id", "turn_id", "text", "channel"]);
    const conversationId = requireUuid(body.conversation_id, "conversation_id");
    const turnId = requireUuid(body.turn_id, "turn_id");
    const text = requireText(body.text, "text", AUDIO_MAX_TEXT_LENGTH);
    const channel = parseAssistantChannel(body.channel);
    const llm = await context.understand(device.id, text);
    const current = context.current(device.id);
    if (!assistantIdentityStillValid({
      ready: context.ready(), current, expectedTokenHash: device.token_hash,
      authorizationActive: context.active(device.id),
      requiredScopes: ["activity:view", "quota:view"],
    })) {
      throw new HttpError(401, "设备认证失败");
    }
    const reply = context.assistant.turn(context.assistantDevice(current!), {
      conversationId, turnId, text, ...(llm?.intent ? { intent: llm.intent } : {}),
    });
    context.log({
      event: "voice.turn", channel, device_id: device.id, conversation_id: conversationId, turn_id: turnId,
      intent: reply.intent, status: reply.status, ...(reply.error === undefined ? {} : { code: reply.error.code }),
      ...(reply.replayed === undefined ? {} : { replayed: true }),
      intent_source: llm === null ? "rules" : llm.intent !== null && llm.intent.kind !== "unknown" ? "llm" : "rules_fallback",
      ...(llm === null ? {} : { llm_reason: llm.reason, llm_ms: llm.ms, ...(llm.reason === "http_error" ? { llm_status: llm.status } : {}) }),
    });
    if (reply.status === "failed" && reply.error?.code === "rate_limited") {
      throw new HttpError(429, reply.error.message, { error: { code: "rate_limited" } });
    }
    context.remember(current!, channel, false, reply);
    context.reply(200, reply);
    return true;
  }

  if (method === "POST" && url.pathname === "/v1/assistant/confirmations") {
    const device = context.authorize(false);
    const body = requireObject(await context.readJson());
    assertOnlyKeys(body, ["conversation_id", "turn_id", "confirmation_id", "option", "channel"]);
    const conversationId = requireUuid(body.conversation_id, "conversation_id");
    const turnId = requireUuid(body.turn_id, "turn_id");
    const confirmationId = requireUuid(body.confirmation_id, "confirmation_id");
    if (body.option !== "confirm" && body.option !== "cancel") throw new HttpError(400, "option 必须是 confirm 或 cancel");
    const channel = parseAssistantChannel(body.channel);
    const current = context.current(device.id);
    if (!assistantIdentityStillValid({
      ready: context.ready(), current, expectedTokenHash: device.token_hash,
      authorizationActive: context.active(device.id),
    })) {
      throw new HttpError(401, "设备认证失败");
    }
    const result = context.assistant.confirm(context.assistantDevice(current!), {
      conversationId, turnId, confirmationId, option: body.option,
    });
    context.log({
      event: "voice.confirm", channel, device_id: device.id, conversation_id: conversationId, turn_id: turnId,
      option: body.option, status: result.status,
      ...(result.code === undefined ? {} : { code: result.code }),
      ...(result.duplicate === undefined ? {} : { duplicate: true }),
    });
    context.remember(current!, channel, false, result);
    context.reply(200, result);
    return true;
  }

  if (method === "GET" && url.pathname === "/v1/assistant/status") {
    if (context.hasDeviceId) {
      const device = context.authorize(false);
      context.reply(200, context.status(device));
      return true;
    }
    context.owner();
    context.reply(200, context.ownerStatus());
    return true;
  }

  return false;
}

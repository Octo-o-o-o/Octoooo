import { createHash } from "node:crypto";
import { ClientError } from "../client-error.js";
import { identityText, observationInput, type ObservationInput, type SourceIdentity, type SourceStatus } from "../source-observations.js";

/** Codex / Cursor / Antigravity lifecycle hooks: reads only session/conversation id, event name, tool name/id and terminal status; prompts, tool input and paths are ignored. */
export type HookAgent = "codex" | "cursor" | "antigravity";

const EVENTS: Record<HookAgent, Record<string, SourceStatus>> = {
  codex: {
    userpromptsubmit: "running", pretooluse: "running", posttooluse: "running", posttoolusefailure: "running",
    permissionrequest: "needs_attention", stop: "idle", sessionstart: "idle", sessionend: "unknown",
  },
  cursor: { beforesubmitprompt: "running", pretooluse: "running", posttooluse: "running", posttoolusefailure: "running", sessionend: "unknown", stop: "idle" },
  antigravity: {
    sessionstart: "idle", preinvocation: "running", postinvocation: "idle",
    pretooluse: "running", posttooluse: "running", posttoolusefailure: "running",
    stop: "idle", sessionend: "unknown",
  },
};
const TITLES: Record<HookAgent, string> = { codex: "Codex 任务", cursor: "Cursor 任务", antigravity: "Antigravity 任务" };

export function agentHookObservation(agent: HookAgent, identity: SourceIdentity, input: unknown, observedAt: string, eventId: string): ObservationInput {
  if (identity.source_id !== agent) throw new ClientError("hook 来源不匹配");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ClientError("hook 输入无效");
  const record = input as Record<string, unknown>;
  identityText(eventId);
  // 事件名兼容 PascalCase / camelCase / snake_case 三种写法，以及 Antigravity 的 hookEventName
  const rawEvent = typeof record.hook_event_name === "string"
    ? record.hook_event_name
    : typeof record.hookEventName === "string"
      ? record.hookEventName
      : "";
  const event = rawEvent.replace(/[_-]/gu, "").toLowerCase();
  const map = EVENTS[agent];
  let state = Object.hasOwn(map, event) ? map[event] : undefined;
  if (state === undefined) throw new ClientError("hook 事件不受支持");
  // Cursor / Antigravity stop 携带结束状态：error 记失败，fullyIdle=false 仍保持进行中
  if (agent === "cursor" && state === "idle" && record.status === "error") state = "failed";
  if (agent === "antigravity" && state === "idle") {
    const termination = typeof record.terminationReason === "string" ? record.terminationReason.toUpperCase() : "";
    if (termination === "ERROR" || record.status === "error" || Boolean(record.error)) state = "failed";
    else if (record.fullyIdle === false) state = "running";
  }
  const toolCall = record.toolCall && typeof record.toolCall === "object" && !Array.isArray(record.toolCall)
    ? record.toolCall as Record<string, unknown>
    : null;
  const toolName = typeof record.tool_name === "string"
    ? record.tool_name
    : typeof record.toolName === "string"
      ? record.toolName
      : typeof toolCall?.name === "string"
        ? toolCall.name
        : "";
  const rawToolId = typeof record.tool_use_id === "string"
    ? record.tool_use_id
    : typeof toolCall?.id === "string" && toolCall.id.length > 0
      ? toolCall.id
      : undefined;
  const question = ((agent === "codex" && toolName === "request_user_input") || (agent === "antigravity" && toolName === "ask_question"))
    && ["pretooluse", "posttooluse", "posttoolusefailure"].includes(event);
  if (question && event === "pretooluse") state = "needs_attention";
  const nativeId = identityText(
    agent === "cursor"
      ? record.conversation_id
      : agent === "antigravity"
        ? record.conversationId ?? record.conversation_id ?? record.session_id
        : record.session_id ?? record.thread_id ?? record.conversation_id,
  );
  const rawParent = agent === "antigravity" ? (record.parentConversationId ?? record.parent_conversation_id) : undefined;
  const parentNativeId = typeof rawParent === "string" && rawParent.length > 0 ? identityText(rawParent) : undefined;
  const phase = event === "pretooluse"
    ? "observed"
    : event === "posttooluse" && !(agent === "antigravity" && Boolean(record.error))
      ? "ended"
      : "unknown";
  return observationInput({ schema_version: "1.2.0", ...identity, native_id: nativeId,
    ...(parentNativeId && parentNativeId !== nativeId ? { parent_native_id: parentNativeId } : {}),
    observation_id: createHash("sha256").update(JSON.stringify([identity, eventId])).digest("hex"),
    source_observed_at: observedAt, status: state, capability: "observe", title: TITLES[agent],
    availability: "healthy", reason: state === "failed" ? "source_failure" : null,
    ...(question ? { attention: { kind: "question", phase,
      ...(rawToolId !== undefined ? { tool_use_id: identityText(rawToolId) } : {}) } } : event === "sessionend" ? { attention: { kind: "unclassified", phase: "session_ended" } } : {}) });
}

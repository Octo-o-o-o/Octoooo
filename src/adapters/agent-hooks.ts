import { createHash } from "node:crypto";
import { ClientError } from "../client-error.js";
import { identityText, observationInput, type ObservationInput, type SourceIdentity, type SourceStatus } from "../source-observations.js";

/** Codex / Cursor lifecycle hooks: reads only the session id, event name and Cursor's stop status; prompts, tool input and paths are ignored. */
export type HookAgent = "codex" | "cursor";

const EVENTS: Record<HookAgent, Record<string, SourceStatus>> = {
  codex: {
    userpromptsubmit: "running", pretooluse: "running", posttooluse: "running", posttoolusefailure: "running",
    permissionrequest: "needs_attention", stop: "idle", sessionstart: "idle", sessionend: "unknown",
  },
  cursor: { beforesubmitprompt: "running", pretooluse: "running", posttooluse: "running", posttoolusefailure: "running", sessionend: "unknown", stop: "idle" },
};
const TITLES: Record<HookAgent, string> = { codex: "Codex 任务", cursor: "Cursor 任务" };

export function agentHookObservation(agent: HookAgent, identity: SourceIdentity, input: unknown, observedAt: string, eventId: string): ObservationInput {
  if (identity.source_id !== agent) throw new ClientError("hook 来源不匹配");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ClientError("hook 输入无效");
  const record = input as Record<string, unknown>;
  identityText(eventId);
  // 事件名兼容 PascalCase / camelCase / snake_case 三种写法
  const event = typeof record.hook_event_name === "string" ? record.hook_event_name.replace(/[_-]/gu, "").toLowerCase() : "";
  const map = EVENTS[agent];
  let state = Object.hasOwn(map, event) ? map[event] : undefined;
  if (state === undefined) throw new ClientError("hook 事件不受支持");
  // Cursor stop 携带结束状态：error 记失败，completed/aborted 视为本轮结束
  if (agent === "cursor" && state === "idle" && record.status === "error") state = "failed";
  const question = agent === "codex" && record.tool_name === "request_user_input" && ["pretooluse", "posttooluse", "posttoolusefailure"].includes(event);
  if (question && event === "pretooluse") state = "needs_attention";
  const nativeId = identityText(agent === "cursor" ? record.conversation_id : record.session_id ?? record.thread_id ?? record.conversation_id);
  return observationInput({ schema_version: "1.2.0", ...identity, native_id: nativeId,
    observation_id: createHash("sha256").update(JSON.stringify([identity, eventId])).digest("hex"),
    source_observed_at: observedAt, status: state, capability: "observe", title: TITLES[agent],
    availability: "healthy", reason: state === "failed" ? "source_failure" : null,
    ...(question ? { attention: { kind: "question", phase: event === "pretooluse" ? "observed" : event === "posttooluse" ? "ended" : "unknown",
      ...(typeof record.tool_use_id === "string" ? { tool_use_id: identityText(record.tool_use_id) } : {}) } } : event === "sessionend" ? { attention: { kind: "unclassified", phase: "session_ended" } } : {}) });
}

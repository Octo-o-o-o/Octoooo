import { createHash } from "node:crypto";
import { ClientError } from "../client-error.js";
import { identityText, observationInput, type SourceIdentity, type ObservationInput, type SourceStatus } from "../source-observations.js";

const sources = ["claude-code", "kimi", "glm", "codebuddy", "qoder", "qwen"];
/** Explicitly configured snake_case hook dialects only. Never infer the provider from a model name. */
export function compatibleHookObservation(identity: SourceIdentity, input: unknown, at: string, eventId: string): ObservationInput {
  if (!sources.includes(identity.source_id)) throw new ClientError("hook 来源不匹配");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ClientError("hook 输入无效");
  const r = input as Record<string, unknown>;
  const native = identityText(r.session_id);
  identityText(eventId);
  const event = String(r.hook_event_name);
  const qwen = identity.source_id === "qwen";
  const question = r.tool_name === (qwen ? "ask_user_question" : "AskUserQuestion");
  const plan = r.tool_name === (qwen ? "exit_plan_mode" : "ExitPlanMode");
  let status: SourceStatus;
  let attention: ObservationInput["attention"];
  const tool = typeof r.tool_use_id === "string" ? { tool_use_id: identityText(r.tool_use_id) } : {};
  if (["PreToolUse", "PostToolUse", "PostToolUseFailure"].includes(event)) {
    status = "running";
    if (question || plan) {
      status = event === "PreToolUse" ? "needs_attention" : "running";
      attention = { kind: plan ? "plan" : "question", phase: event === "PreToolUse" ? "observed" : event === "PostToolUse" ? "ended" : "unknown", ...tool };
    }
  } else if (event === "PermissionRequest") {
    status = "needs_attention";
    attention = { kind: "permission", phase: "observed" };
  } else if (["Elicitation", "ElicitationResult"].includes(event) && ["claude-code", "codebuddy"].includes(identity.source_id)) {
    status = event === "Elicitation" ? "needs_attention" : "running";
    attention = { kind: "elicitation", phase: event === "Elicitation" ? "observed" : "ended",
      ...(typeof r.elicitation_id === "string" ? { request_id: identityText(r.elicitation_id) } : {}) };
  } else if (event === "Notification" && ["permission_prompt", "elicitation_dialog", "elicitation_url_dialog", "agent_needs_input"].includes(String(r.notification_type))) {
    status = "needs_attention";
    attention = { kind: ["elicitation_dialog", "elicitation_url_dialog"].includes(String(r.notification_type)) ? "elicitation" : "unclassified", phase: "observed" };
  } else if (["Stop", "SessionStart", "Interrupt"].includes(event) || (event === "Notification" && r.notification_type === "idle_prompt")) status = "idle";
  else if (event === "SessionEnd") { status = "unknown"; attention = { kind: "unclassified", phase: "session_ended" }; }
  else if (["UserPromptSubmit", "TurnStarted", "PermissionResult"].includes(event)) status = "running";
  else if (event === "StopFailure") status = "failed";
  else throw new ClientError("hook 事件不受支持");
  const titles: Record<string, string> = { "claude-code": "Claude Code", kimi: "Kimi", glm: "GLM", codebuddy: "CodeBuddy", qoder: "Qoder", qwen: "Qwen" };
  return observationInput({ schema_version: "1.2.0", ...identity, native_id: native,
    observation_id: createHash("sha256").update(JSON.stringify([identity, eventId])).digest("hex"),
    source_observed_at: at, status, capability: "observe", title: `${titles[identity.source_id]} 任务`,
    availability: "healthy", reason: status === "failed" ? "source_failure" : null, ...(attention ? { attention } : {}) });
}

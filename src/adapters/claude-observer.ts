import { createHash } from "node:crypto";
import { ClientError } from "../client-error.js";
import { identityText, observationInput, type ObservationInput, type SourceIdentity, type SourceStatus } from "../source-observations.js";

/** Consumes hook stdin/export records only; never opens transcript_path or executes hook output. */
export function claudeHookObservation(identity: SourceIdentity, input: unknown, observedAt: string, eventId: string): ObservationInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ClientError("Claude hook 输入无效");
  const record = input as Record<string, unknown>;
  const nativeId = identityText(record.session_id);
  identityText(eventId);
  const event = record.hook_event_name;
  let state: SourceStatus;
  if (["UserPromptSubmit", "PreToolUse", "PostToolUse"].includes(String(event))) state = "running";
  else if (event === "PermissionRequest" || (event === "Notification" && record.notification_type === "permission_prompt")) state = "needs_attention";
  else if (event === "Stop" || event === "SessionStart") state = "idle";
  else if (event === "StopFailure") state = "failed";
  else if (event === "SessionEnd") state = "unknown";
  else throw new ClientError("Claude hook 事件不受支持");
  return observationInput({ schema_version: "1.2.0", ...identity, native_id: nativeId,
    observation_id: createHash("sha256").update(JSON.stringify([identity, eventId])).digest("hex"),
    source_observed_at: observedAt, status: state, capability: "observe", title: "Claude Code 任务",
    availability: "healthy", reason: state === "failed" ? "source_failure" : null });
}

/** A captured stream-json export describes past output, not current session liveness. */
export class ClaudeExportAdapter {
  private stopped = false;
  read(lines: string, identity: SourceIdentity, observedAt: string, captureId: string): ObservationInput[] {
    if (this.stopped) throw new ClientError("Claude export adapter 已停止");
    if (identity.source_id !== "claude-code" || Buffer.byteLength(lines) > 4 * 1024 * 1024) throw new ClientError("Claude export 输入无效");
    identityText(captureId);
    const sessions = new Map<string, ObservationInput>();
    for (const [index, line] of lines.split("\n").entries()) {
      if (!line.trim()) continue;
      const input: unknown = JSON.parse(line);
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new ClientError("Claude export 记录无效");
      const event = input as Record<string, unknown>;
      if (!["system", "assistant", "result"].includes(String(event.type))) throw new ClientError("Claude export 事件不受支持");
      const nativeId = identityText(event.session_id);
      const state: SourceStatus = event.type === "result" ? (event.is_error === true ? "failed" : "completed") : "unknown";
      sessions.set(nativeId, observationInput({ schema_version: "1.2.0", ...identity, native_id: nativeId,
        observation_id: createHash("sha256").update(JSON.stringify([identity, captureId, index])).digest("hex"),
        source_observed_at: observedAt, status: state, capability: "observe", title: "Claude Code 导出观测",
        availability: "healthy", reason: state === "failed" ? "source_failure" : null }));
    }
    return [...sessions.values()];
  }
  stop(): void { this.stopped = true; }
}

import { createHash } from "node:crypto";
import { ClientError } from "../client-error.js";
import { identityText, observationInput, type ObservationInput, type SourceIdentity } from "../source-observations.js";

/** OpenCode v1 bus events; observes only, never calls a reply endpoint. */
export function opencodeAttentionObservation(identity: SourceIdentity, input: unknown, at: string, eventId: string): ObservationInput {
  if (identity.source_id !== "opencode") throw new ClientError("hook 来源不匹配");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new ClientError("事件输入无效");
  const r = input as Record<string, unknown>;
  if (!["permission.asked", "permission.replied", "question.asked", "question.replied", "question.rejected"].includes(String(r.type))) throw new ClientError("hook 事件不受支持");
  if (!r.properties || typeof r.properties !== "object" || Array.isArray(r.properties)) throw new ClientError("事件属性无效");
  const p = r.properties as Record<string, unknown>;
  const asked = String(r.type).endsWith(".asked");
  identityText(eventId);
  return observationInput({ schema_version: "1.2.0", ...identity, native_id: identityText(p.sessionID),
    observation_id: createHash("sha256").update(JSON.stringify([identity, eventId])).digest("hex"),
    source_observed_at: at, status: asked ? "needs_attention" : "running", capability: "observe", title: "OpenCode 任务",
    availability: "healthy", reason: null, attention: { kind: String(r.type).startsWith("question.") ? "question" : "permission",
      phase: asked ? "observed" : "ended", request_id: identityText(asked ? p.id : p.requestID) } });
}

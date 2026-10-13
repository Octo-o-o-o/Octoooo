import { HostError, type EffectOperation, type ExecutionTicket, type TaskSubmission } from "@anyvia/contracts/host";
import type { StoredEntity } from "../../execution/ports/database.js";
import type { ExecutionUnit } from "../../execution/domain/transaction.js";
import { enforcedRuntimeFits } from "../../execution/domain/policy.js";

/** AgentInput remains the owner of create/resume/append and message/action transitions. */
export function authorizeInputEffect(unit: ExecutionUnit, task: StoredEntity, input: TaskSubmission, operation: EffectOperation, origin: StoredEntity): void {
  if (origin.task_id !== task.id || origin.actor_id !== unit.scope.actor || !["queued", "delivered"].includes(String(origin.state))) throw new HostError("AUTH_REVOKED");
  if (!["create", "resume", "append", "steer", "cancel"].includes(operation)) throw new HostError("AUTH_REVOKED");
  if (["create", "resume"].includes(operation) && task.state !== "reserved" || operation === "append" && task.state !== "session_created") throw new HostError("TARGET_CHANGED");
  if (operation === "resume" && (!input.session_id || task.native_session_id === null)) throw new HostError("TARGET_CHANGED");
  if (operation === "create" && task.native_session_id !== null) throw new HostError("TARGET_CHANGED");
  if (operation === "append" && task.native_session_id === null) throw new HostError("TARGET_CHANGED");
  if (input.session_id && task.session_id !== input.session_id) throw new HostError("TARGET_CHANGED");
  if (["create", "resume", "append", "steer"].includes(operation) && !enforcedRuntimeFits(unit.one("instances", String(task.instance_id)), input.resources)) throw new HostError("CAPABILITY_UNVERIFIED");
}
export function inputEvidenceTransition(unit: ExecutionUnit, message: StoredEntity, ticket: ExecutionTicket, evidence: { phase: string; outcome: string | null; native_session_id: string | null; native_turn_id: string | null }): void {
  if (ticket.operation === "create" || ticket.operation === "resume") {
    if ((evidence.phase === "native_accepted" || evidence.outcome === "completed") && evidence.native_session_id) unit.update("agent_messages", message, { state: message.native_turn_id || ["delivered", "completed", "failed", "delivery_unknown"].includes(String(message.state)) ? message.state : "queued", native_session_id: evidence.native_session_id });
    else if (evidence.outcome === "unknown") unit.update("agent_messages", message, { state: "delivery_unknown" });
    return;
  }
  if (ticket.operation === "append") {
    if (evidence.phase === "native_accepted") {
      if (!evidence.native_turn_id || (ticket.target.target_kind !== "native" || evidence.native_session_id !== ticket.target.native_session_id)) throw new HostError("TARGET_CHANGED");
      unit.update("agent_messages", message, { state: "delivered", native_turn_id: evidence.native_turn_id });
    } else if (evidence.phase === "terminal") {
      if (evidence.outcome === "unknown") unit.update("agent_messages", message, { state: "delivery_unknown" });
      else if (evidence.outcome === "not_executed") unit.update("agent_messages", message, { state: "failed", reason: "proven_not_executed", native_session_id: ticket.target.target_kind === "native" ? ticket.target.native_session_id : null });
      else { if (!evidence.native_turn_id || evidence.native_turn_id !== message.native_turn_id) throw new HostError("TARGET_CHANGED"); unit.update("agent_messages", message, { state: evidence.outcome === "completed" ? "completed" : "failed" }); }
    }
  }
}

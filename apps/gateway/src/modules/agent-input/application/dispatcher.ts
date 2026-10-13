import { ApplicationError } from "../../shared/error.js";
import { NativeRejected, UnsupportedCapability, acceptedTurn, matchesTurn, matchesSession, handler, type ControlConnector, type SessionState } from "@anyvia/connector-api";
import type { ControlProject, ControlMessage, Session } from "../domain/records.js";
import type { InputRepositoryPort } from "../ports/repository.js";

interface DispatchContext {
  repository: InputRepositoryPort;
  valid(message: ControlMessage, project: ControlProject): boolean;
  readyToSend(message: ControlMessage, project: ControlProject): boolean;
  adapter(project: ControlProject): ControlConnector;
  checkTarget(project: ControlProject): void;
  dropAdapter(project: ControlProject): void;
}
export class InputDispatcher {
  constructor(private readonly context: DispatchContext) {}
  async dispatch(session: Session): Promise<void> {
    const project = this.context.repository.project(session.project_id);
    if (this.context.repository.blocked(session.id)) return;
    const messages = this.context.repository.queue(session.id);
    for (const message of messages.filter((m) => m.state === "queued")) {
      if (!this.context.valid(message, project)) this.context.repository.update(message.id, "failed", "authorization_changed");
      else if (message.expires_at <= Date.now()) this.context.repository.update(message.id, "expired", "queue_expired");
    }
    const next = messages.find((m) => m.state === "queued" && this.context.valid(m, project) && m.expires_at > Date.now());
    const delivered = messages.filter((m) => m.state === "delivered");
    if (!next && !delivered.length) return;
    const adapter = this.context.adapter(project);
    let current: SessionState;
    try {
      this.context.checkTarget(project);
      if (!session.native_id) {
        if (!next || session.paused || this.context.repository.creationLocked(session.id) || !this.context.readyToSend(next, project)) return;
        const create = handler(adapter, "create");
        this.context.repository.update(next.id, "dispatching", "creating_session");
        try {
          current = await create();
          if (!matchesSession(adapter, current)) throw new ApplicationError("原生会话工作区不匹配");
          session.native_id = current.id;
          if (this.context.repository.commitCreatedSession) this.context.repository.commitCreatedSession(next.id, session.id, current.id);
          else { this.context.repository.bind(session.id, current.id); this.context.repository.update(next.id, "queued"); }
          if (!this.context.readyToSend(next, project)) return;
          if (this.context.repository.restricted(next.device_id) && !(current.policy?.filesystem === "read-only" && current.policy.approval === "never" && current.policy.network === "disabled")) {
            this.context.repository.update(next.id, "failed", "effective_native_policy_unverified"); return;
          }
        } catch (error) {
          this.context.repository.update(next.id, error instanceof NativeRejected ? "failed" : "delivery_unknown", "creation_not_confirmed"); return;
        }
      } else {
        current = await handler(adapter, "inspect")(session.native_id);
        if (!matchesSession(adapter, current, session.native_id)) throw new ApplicationError("原生绑定变化");
      }
      for (const message of delivered) {
        if (!message.native_turn) continue;
        const turn = current.turns.find((item) => item.id === message.native_turn) ?? await handler(adapter, "lookupTurn")(current.id, message.native_turn);
        if (!turn || !matchesTurn(adapter, current.id, turn, message.native_turn)) continue;
        const result = turn.result;
        if (["completed", "failed", "interrupted"].includes(turn.status)) {
          this.context.repository.update(message.id, turn.status === "completed" ? "completed" : "failed", turn.status, turn.id, result);
          if (turn.status !== "completed") { session.paused = 1; this.context.repository.pause(session.id); }
        } else if (result !== undefined) this.context.repository.result(message.id, result);
      }
      if (!next || session.paused || !this.context.readyToSend(next, project)) return;
      if (this.context.repository.restricted(next.device_id) && current.policy?.source !== "create-receipt") {
        this.context.repository.update(next.id, "failed", "existing_session_policy_unverified"); return;
      }
      if (current.availability === "unloaded") {
        if (this.context.repository.restricted(next.device_id)) { this.context.repository.update(next.id, "failed", "existing_session_policy_unverified"); return; }
        // Only sessions already owned by this configured runtime may be resumed.
        current = await handler(adapter, "resume")(session.native_id);
        if (!matchesSession(adapter, current, session.native_id)) throw new ApplicationError("恢复返回不同绑定");
      }
      if (!current.appendable || this.context.repository.hasDelivered(session.id)) {
        this.context.repository.reason(next.id, current.busy ? "waiting_current_turn" : "runtime_state_unknown");
        return;
      }
      this.context.checkTarget(project);
      if (!this.context.readyToSend(next, project)) return;
      const append = handler(adapter, "append");
      this.context.repository.update(next.id, "dispatching", "starting_turn");
      try { const turn = await append(session.native_id, next.text); this.context.repository.update(next.id, "delivered", "native_accepted", acceptedTurn(adapter, session.native_id, turn)); }
      catch (error) { this.context.repository.update(next.id, error instanceof NativeRejected ? "failed" : "delivery_unknown", "append_not_confirmed"); }
    } catch (error) {
      if (next && error instanceof UnsupportedCapability) { this.context.repository.update(next.id, "failed", "unsupported_capability"); return; }
      if (next) this.context.repository.reason(next.id, "runtime_or_workspace_unavailable");
      this.context.dropAdapter(project);
    }
  }
}

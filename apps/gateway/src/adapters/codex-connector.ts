import { realpathSync } from "node:fs";
import { ClientError } from "../client-error.js";
import { CodexControl, type AgentControl, type NativeThread, type NativeTurn } from "./codex-control.js";
import { workspace } from "./codex-target.js";
import type { ControlProject } from "../modules/agent-input/domain/records.js";
import type { ControlConnector, SessionRef, SessionState, TurnState } from "@anyvia/connector-api";

export function codexConnector(project: ControlProject, factory: (endpoint: string) => AgentControl = (endpoint) => new CodexControl(endpoint)): ControlConnector {
  const target = { host: "local", instance: project.endpoint, target: project.id };
  let control: AgentControl | undefined;
  let closed = false;
  const runtime = () => {
    if (closed) throw new ClientError("控制连接已关闭", 503);
    return control ??= factory(project.endpoint);
  };
  const ref = (id: string): SessionRef => ({ ...target, id });
  const turn = (session: string, native: NativeTurn): TurnState => {
    const texts = native.items.filter((item) => item.type === "agentMessage").map((item) => item.text ?? "");
    const missing = ["notLoaded", "summary"].includes(native.itemsView ?? "") && texts.join("").length === 0;
    return { id: native.id, ref: { session: ref(session), id: native.id },
      status: native.status === "inProgress" ? "running" : ["completed", "failed", "interrupted"].includes(native.status) ? native.status as "completed" | "failed" | "interrupted" : "unknown",
      ...(missing ? {} : { result: texts.join("\n").slice(0, 64000) }),
      diagnostic: { id: native.id, status: native.status, itemsView: native.itemsView ?? null } };
  };
  const session = (native: NativeThread): SessionState => ({
    id: native.id, ref: ref(native.id), policy: native.policy,
    availability: ["idle", "active"].includes(native.status.type) ? "loaded" : native.status.type === "notLoaded" ? "unloaded" : "unknown",
    busy: native.status.type === "active", interaction: !!native.status.activeFlags?.length,
    appendable: native.status.type === "idle",
    // A thread summary is not a hydrated result; let lookupTurn fetch the full turn.
    turns: native.turns.filter((item) => !item.itemsView || item.itemsView === "full").map((item) => turn(native.id, item)),
    diagnostic: { id: native.id, cwd: native.cwd, status: native.status },
  });
  return {
    id: "codex", target,
    get humanRequests() { return runtime().humanRequests; },
    get stopped() { return control?.stopped; },
    prepare: async () => {
      const instance = runtime();
      if (!instance.prepare) throw new ClientError("控制实例不支持准备检查", 409);
      return instance.prepare();
    },
    onInvalidated: (listener) => { runtime().onInvalidated?.(listener); },
    capabilities: ["create", "inspect", "resume", "lookupTurn", "append", "steer"],
    handlers: {
      create: async () => session(await runtime().create(project.cwd)),
      inspect: async (id) => session(await runtime().inspect(id)),
      resume: async (id) => session(await runtime().resume(id)),
      lookupTurn: async (id, turnId) => { const found = await runtime().lookupTurn(id, turnId); return found ? turn(id, found) : null; },
      append: async (id, text) => ({ kind: "accepted", turn: { session: ref(id), id: await runtime().append(id, text) } }),
      steer: async (id, turnId, text) => ({ kind: "accepted", turn: { session: ref(id), id: await runtime().steer(id, turnId, text) } }),
    },
    checkTarget() { if (workspace(project.cwd) !== project.workspace) throw new ClientError("工作区路径或分支已变化，需要重新登记", 409); },
    matches(view, expectedId) {
      const native = view.diagnostic as { cwd: string };
      return (!expectedId || view.id === expectedId) && realpathSync(native.cwd) === project.cwd;
    },
    diagnostic(view, result) { return { ...(view.diagnostic as object), turn: result?.diagnostic ?? null }; },
    close() { closed = true; control?.close(); },
  };
}

import { InputRepository } from "../apps/gateway/src/adapters/sqlite/agent-input.js";
import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentInputService, type ControlComposition } from "../src/agent-input/service.js";
import { ConnectorRegistry, handler, type ControlConnector, type SessionState, type TurnState } from "../src/agent-input/port.js";

// Test double only: tickets/jobs have neither filesystem paths nor Codex wire fields.
class TicketRuntime {
  ticket = { key: "ticket-1", phase: "ready", jobs: [] as Array<{ key: string; done: boolean; answer: string }> };
  sent: string[] = [];
  creates = 0;
  loseAck = false;
  gate: (() => Promise<void>) | undefined;
  target = { host: "test-cloud", instance: "account-fixture", target: "board-1" };
  ref() { return { ...this.target, id: this.ticket.key }; }
  job(item: TicketRuntime["ticket"]["jobs"][number]): TurnState {
    return { id: item.key, ref: { session: this.ref(), id: item.key }, status: item.done ? "completed" : "running", result: item.answer, diagnostic: { key: item.key, done: item.done } };
  }
  view(): SessionState {
    return { id: this.ticket.key, ref: this.ref(), availability: this.ticket.phase === "sleeping" ? "unloaded" : "loaded",
      busy: this.ticket.phase === "working", interaction: this.ticket.phase === "question", appendable: this.ticket.phase === "ready",
      turns: this.ticket.jobs.map((job) => this.job(job)), diagnostic: { key: this.ticket.key, phase: this.ticket.phase } };
  }
  complete() { this.ticket.phase = "ready"; for (const job of this.ticket.jobs) { job.done = true; job.answer = "ticket answer"; } }
  connector(): ControlConnector {
    return { id: "ticket-test-double", target: this.target, capabilities: ["create", "inspect", "resume", "lookupTurn", "append"],
      checkTarget() {}, matches: (view, id) => view.ref.target === this.target.target && (!id || view.id === id),
      diagnostic: (view, turn) => ({ ticket: view.diagnostic, job: turn?.diagnostic }), close() {},
      handlers: {
        create: async () => { this.creates++; await this.gate?.(); return this.view(); },
        inspect: async () => this.view(), resume: async () => { this.ticket.phase = "ready"; return this.view(); },
        lookupTurn: async (_id, turn) => this.view().turns.find((job) => job.id === turn) ?? null,
        append: async (_id, text) => {
          this.sent.push(text); this.ticket.phase = "working";
          const job = { key: randomUUID(), done: false, answer: "" }; this.ticket.jobs.push(job);
          if (this.loseAck) throw new Error("effect happened, acknowledgement lost");
          return { kind: "accepted", turn: { session: this.ref(), id: job.key } };
        },
      },
    };
  }
}
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { vi.restoreAllMocks(); for (const stop of cleanup.splice(0)) await stop(); });
function setup() {
  const db = new Database(":memory:"), runtime = new TicketRuntime(), registry = new ConnectorRegistry();
  registry.register("ticket", () => runtime.connector());
  let identity = "binding-1";
  // Storage compatibility projection is internal to this test composition; no public registration is added.
  const project = { id: "board-1", name: "test board", cwd: "", endpoint: "ticket:test", workspace: "revision-1" };
  const composition: ControlComposition = { register: () => project, connect: () => registry.connect("ticket"), label: () => ({ provider: "Ticket fixture", host: "test-cloud" }) };
  const service = new AgentInputService(new InputRepository(db), () => identity, composition); service.register({});
  service.grant({ device_id: "phone", project_id: project.id, steer: true, expires_at: Date.now() + 7 * 86400000 });
  cleanup.push(async () => { await service.stop(); db.close(); });
  const submit = (session?: string, text = "first") => service.submit("phone", { request_id: randomUUID(), ...(session ? { session_id: session } : { project_id: project.id, workspace_revision: project.workspace }), text });
  const tick = async () => { service.tick(); await service.settled(); };
  return { db, runtime, service, project, composition, submit, tick, rebind: () => { identity = "binding-2"; } };
}

describe("neutral connector use cases", () => {
  it("rejects unknown, missing and undeclared handlers without Codex fallback", () => {
    const registry = new ConnectorRegistry(); expect(() => registry.connect("unknown")).toThrow("不支持");
    const runtime = new TicketRuntime();
    registry.register("missing", () => ({ ...runtime.connector(), capabilities: ["steer"] }));
    expect(() => registry.connect("missing")).toThrow("不支持");
    registry.register("extra", () => ({ ...runtime.connector(), capabilities: [] }));
    expect(() => registry.connect("extra")).toThrow("不支持");
    expect(() => handler(runtime.connector(), "steer")).toThrow("不支持");
  });
  it("views, appends, resumes and reads receipts with no cwd and different native shapes", async () => {
    const f = setup(); expect(f.runtime.connector()).not.toHaveProperty("cwd");
    expect(f.service.projects("phone")).toMatchObject([{ provider: "Ticket fixture", host: "test-cloud" }]);
    const first = f.submit(); await f.service.settled();
    expect(f.service.get("phone", first.id).state).toBe("delivered");
    const next = f.submit(first.session_id, "follow-up"); await f.service.settled();
    expect(f.runtime.sent).toEqual(["first"]);
    f.runtime.complete(); f.runtime.ticket.phase = "sleeping"; await f.tick();
    expect(f.service.get("phone", first.id)).toMatchObject({ state: "completed", result: "ticket answer" });
    expect(f.service.get("phone", next.id).state).toBe("delivered");
    expect(f.runtime.creates).toBe(1); expect(f.runtime.sent).toEqual(["first", "follow-up"]);
    expect(f.service.messages("phone", first.session_id).messages).toHaveLength(2);
  });
  it.each(["revoke", "rebind"])("speakable results reauthorize every %s", async change => {
    const f = setup(); const message = f.submit(); await f.service.settled();
    f.runtime.complete(); await f.tick();
    expect(f.service.speakableResults("phone")).toMatchObject([{ messageId: message.id, result: "ticket answer" }]);
    expect(f.service.speakableResults("other")).toEqual([]);
    if (change === "revoke") f.service.grant({ device_id: "phone", project_id: f.project.id, revoke: true }); else f.rebind();
    expect(f.service.speakableResults("phone")).toEqual([]);
  });
  it("provisional submissions and repeated ticks have exactly one writer and creation", async () => {
    const f = setup(); let release!: () => void;
    f.runtime.gate = () => new Promise<void>((resolve) => { release = resolve; });
    const first = f.submit(); await Promise.resolve();
    const next = f.submit(first.session_id, "second");
    for (let i = 0; i < 10; i++) f.service.tick();
    release(); await f.service.settled();
    expect(f.runtime.creates).toBe(1); expect(f.runtime.sent).toEqual(["first"]);
    f.runtime.complete(); await f.tick(); expect(f.service.get("phone", next.id).state).toBe("delivered");
  });
  it("same ID with other text is rejected and unsupported steer preserves the queue", async () => {
    const f = setup(); const body = { request_id: randomUUID(), project_id: f.project.id, workspace_revision: f.project.workspace, text: "first" };
    const first = f.service.submit("phone", body);
    expect(f.service.submit("phone", body).id).toBe(first.id);
    expect(() => f.service.submit("phone", { ...body, text: "different" })).toThrow("不同内容");
    await f.service.settled(); const next = f.submit(first.session_id, "queued"); await f.service.settled();
    await expect(f.service.action("phone", { action_id: randomUUID(), request_id: next.id, revision: next.revision, action: "steer", expected_turn_id: f.service.get("phone", first.id).native_turn })).rejects.toThrow("不支持");
    expect(f.service.get("phone", next.id).state).toBe("queued"); expect(f.runtime.sent).toEqual(["first"]);
    expect(f.service.messages("phone", first.session_id).steer).toBe(false);
  });
  it.each(["revoke", "rebind", "ttl"])("%s across create await prevents input but preserves native binding", async (change) => {
    const f = setup(); let release!: () => void;
    f.runtime.gate = () => new Promise<void>((resolve) => { release = resolve; });
    const message = f.submit(); await Promise.resolve();
    if (change === "revoke") f.service.grant({ device_id: "phone", project_id: f.project.id, revoke: true });
    if (change === "rebind") f.rebind();
    if (change === "ttl") vi.spyOn(Date, "now").mockReturnValue(message.expires_at);
    release(); await f.service.settled();
    expect(f.runtime.sent).toEqual([]); expect(f.runtime.creates).toBe(1);
    expect(f.db.prepare("SELECT native_id FROM agent_sessions").get()).toEqual({ native_id: "ticket-1" });
    if (change === "ttl") expect(f.service.get("phone", message.id).state).toBe("expired");
  });
  it("unknown effect freezes across restart; proven receipt releases the existing queue without replay", async () => {
    const f = setup(); const first = f.submit(); await f.service.settled();
    const next = f.submit(first.session_id, "next"); await f.service.settled();
    // Simulate crash after persisting a known turn and while a later control write is in flight.
    f.db.prepare("UPDATE agent_messages SET state='dispatching' WHERE id=?").run(first.id);
    await f.service.stop();
    const recovered = new AgentInputService(new InputRepository(f.db), () => "binding-1", f.composition);
    try {
      recovered.tick(); await recovered.settled(); expect(recovered.get("phone", first.id).state).toBe("delivery_unknown");
      expect(f.runtime.sent).toEqual(["first"]); f.runtime.complete();
      expect(await recovered.reconcile({ message_id: first.id, action: "inspect" })).toMatchObject({ native: { ticket: { phase: "ready" }, job: { done: true } } });
      await recovered.reconcile({ message_id: first.id, action: "apply" });
      recovered.tick(); await recovered.settled();
      expect(recovered.get("phone", next.id).state).toBe("delivered"); expect(f.runtime.sent).toEqual(["first", "next"]);
    } finally { await recovered.stop(); }
  });
  it("disconnect after an effect is unknown, never an automatic retry", async () => {
    const f = setup(); f.runtime.loseAck = true; const first = f.submit(); await f.service.settled();
    expect(f.service.get("phone", first.id).state).toBe("delivery_unknown");
    f.submit(first.session_id, "blocked"); await f.service.settled(); await f.tick();
    expect(f.runtime.sent).toEqual(["first"]);
    await expect(f.service.reconcile({ message_id: first.id, action: "apply" })).rejects.toThrow("原生轮次");
  });
  it.each(["ttl", "revoke"])("final target validation cannot let %s cross append", async (change) => {
    const f = setup(); const connector = f.runtime.connector.bind(f.runtime); let checks = 0;
    f.runtime.connector = () => ({ ...connector(), checkTarget() {
      if (++checks === 3) {
        if (change === "ttl") vi.spyOn(Date, "now").mockReturnValue(Date.now() + 86400001);
        else f.service.grant({ device_id: "phone", project_id: f.project.id, revoke: true });
      }
    } });
    const first = f.submit(); await f.service.settled(); expect(checks).toBe(3);
    expect(f.runtime.sent).toEqual([]);
    if (change === "ttl") expect(f.service.get("phone", first.id).state).toBe("expired");
  });
  it("a receipt for another session is unknown and cannot release the queue", async () => {
    const f = setup(); const connector = f.runtime.connector.bind(f.runtime);
    f.runtime.connector = () => {
      const result = connector(), append = result.handlers.append!;
      result.handlers.append = async (...args) => { const receipt = await append(...args); receipt.turn.session.id = "foreign"; return receipt; };
      return result;
    };
    const first = f.submit(); await f.service.settled();
    expect(f.service.get("phone", first.id).state).toBe("delivery_unknown");
    f.submit(first.session_id); await f.service.settled(); expect(f.runtime.sent).toEqual(["first"]);
  });
  it("project visibility does not expose another device's body", async () => {
    const f = setup(); const first = f.submit(); await f.service.settled();
    f.service.grant({ device_id: "tablet", project_id: f.project.id, steer: true, expires_at: Date.now() + 10000 });
    expect(f.service.sessions("tablet")).toHaveLength(1);
    expect(f.service.messages("tablet", first.session_id).messages).toEqual([]);
    expect(() => f.service.get("tablet", first.id)).toThrow("不可见");
  });

});

it.each(["host", "instance", "target", "id"] as const)("rejects a foreign normalized session %s before dispatch", async (field) => {
  const f = setup(); const factory = f.runtime.connector.bind(f.runtime);
  f.runtime.connector = () => {
    const connector = factory();
    connector.handlers.create = async () => {
      const view = f.runtime.view(); view.ref[field] = "foreign"; return view;
    };
    // Native-specific checks alone cannot substitute for the neutral reference checks.
    connector.matches = () => true;
    return connector;
  };
  const first = f.submit(); await f.service.settled();
  expect(f.runtime.sent).toEqual([]);
  expect(f.service.get("phone", first.id).state).toBe("delivery_unknown");
});
it("does not bind two dispatcher lanes to the same native session", async () => {
  const f = setup(); const first = f.submit(); await f.service.settled();
  f.runtime.complete(); await f.tick();
  const second = f.submit(undefined, "second project_new"); await f.service.settled();
  expect(f.service.get("phone", first.id).state).toBe("completed");
  expect(f.service.get("phone", second.id).state).toBe("delivery_unknown");
  expect(f.runtime.sent).toEqual(["first"]);
});

it("foreign inspection cannot dispatch, provide reconciliation proof or release unknown", async () => {
  const f = setup(); const first = f.submit(); await f.service.settled();
  f.runtime.complete();
  const original = f.runtime.view.bind(f.runtime);
  f.runtime.view = () => { const view = original(); view.ref.instance = "other-instance"; return view; };
  const next = f.submit(first.session_id, "must remain queued"); await f.service.settled();
  expect(f.runtime.sent).toEqual(["first"]);
  expect(f.service.get("phone", next.id).state).toBe("queued");
  f.db.prepare("UPDATE agent_messages SET state='delivery_unknown' WHERE id=?").run(first.id);
  expect(await f.service.reconcile({ message_id: first.id, action: "inspect" })).toMatchObject({ native: { status: "unavailable" } });
  await expect(f.service.reconcile({ message_id: first.id, action: "apply" })).rejects.toThrow("绑定变化");
  expect(f.service.get("phone", first.id).state).toBe("delivery_unknown");
  expect(f.runtime.sent).toEqual(["first"]);
});

import { PresentationService } from "../apps/gateway/src/modules/presentation/application/service.js";
import { Store } from "../src/store.js";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import Database from "better-sqlite3";
import { Gateway } from "../src/gateway.js";
import { AgentInput } from "../src/agent-input.js";
import { owner, source, r6Gateway } from "./helpers/r6-gateway.js";
import { codexRuntime } from "./helpers/codex-runtime.js";

const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of cleanup.splice(0).reverse()) await close(); });
async function setup() {
  const native = await codexRuntime(); cleanup.push(native.close);
  const f = await r6Gateway(); cleanup.push(f.close);
  const phone = await f.pair("c0-phone");
  const post = async (path: string, body: unknown, device = false) => {
    const response = await f.request(path, device ? phone.token : owner, "POST", body, device ? phone.id : undefined);
    expect(response.status).toBeLessThan(300); return response.json() as Promise<Record<string, unknown>>;
  };
  const project = await post("/v2/agent-control/projects", { name: "C0 fixture", cwd: tmpdir(), endpoint: native.endpoint, exclusive_runtime: true });
  await post("/v2/agent-control/grants", { device_id: phone.id, project_id: project.id, steer: true, expires_at: Date.now() + 60000 });
  const submit = (extra: Record<string, unknown>) => post("/v2/agent-input/requests", { request_id: randomUUID(), text: "fixture input", ...extra }, true);
  const row = (id: unknown) => f.gateway.store.database.prepare("SELECT * FROM agent_messages WHERE id=?").get(id) as { state: string; reason: string };
  return { ...f, native, phone, project, submit, row };
}
function lifecycleGateway(afterStore?: () => void) {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-c0-lifecycle-"));
  const config = { host: "127.0.0.1", port: 0, databasePath: join(directory, "state.sqlite"), eventLogPath: join(directory, "events.jsonl"),
    providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: source, ownerToken: owner, pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null };
  const gateways: Gateway[] = [];
  cleanup.push(async () => { for (const gateway of gateways) await gateway.stop(); rmSync(directory, { recursive: true, force: true }); });
  const create = () => { const gateway = new Gateway(config, afterStore ? { afterStore } : {}); gateways.push(gateway); return gateway; };
  return { create };
}

describe("C0 Gateway autonomous worker and lifecycle", () => {
  it("does not start media side effects before initialization commits", async () => {
    const order: string[] = [];
    const original = Store.prototype.commitInitialization;
    vi.spyOn(Store.prototype, "commitInitialization").mockImplementation(function (this: Store) { order.push("commit"); return original.call(this); });
    vi.spyOn(PresentationService.prototype, "pump").mockImplementation(async () => { order.push("media"); });
    const gateway = lifecycleGateway().create(); await gateway.start();
    expect(order).toEqual(["commit", "media"]);
  });
  it("a failed initialization commit cannot submit queued media", async () => {
    vi.spyOn(Store.prototype, "commitInitialization").mockImplementation(() => { throw new Error("injected commit failure"); });
    const pump = vi.spyOn(PresentationService.prototype, "pump");
    const gateway = lifecycleGateway().create();
    await expect(gateway.start()).rejects.toMatchObject({ cause: { message: "injected commit failure" } });
    expect(pump).not.toHaveBeenCalled();
  });
  it("dispatches queued input after all clients close, without queries or manual ticks", async () => {
    const f = await setup();
    const first = await f.submit({ project_id: f.project.id, workspace_revision: f.project.workspace });
    await vi.waitFor(() => expect(f.row(first.id).state).toBe("delivered"));
    const second = await f.submit({ session_id: first.session_id, text: "second input" });
    expect(f.row(second.id).state).toBe("queued");
    await new Promise<void>((resolve) => { f.phone.socket.once("close", resolve); f.phone.socket.close(); });
    // From here only fixture mutation and SQLite observation; no Gateway method drives progress.
    f.native.complete();
    await vi.waitFor(() => expect(f.row(second.id).state).toBe("delivered"), { timeout: 5000 });
    expect(f.row(first.id).state).toBe("completed");
    expect(f.native.calls.filter((call) => call.method === "turn/start")).toHaveLength(2);
    expect(f.native.violations).toEqual([]);
  });
  it.each(["queued", "dispatching"])("new Gateway instance recovers persisted %s without unsafe replay", async (state) => {
    const f = await setup();
    const first = await f.submit({ project_id: f.project.id, workspace_revision: f.project.workspace });
    await vi.waitFor(() => expect(f.row(first.id).state).toBe("delivered"));
    const next = await f.submit({ session_id: first.session_id, text: "persisted next" });
    const databasePath = f.gateway.store.database.name;
    await f.gateway.stop(); f.native.complete();
    const db = new Database(databasePath);
    db.prepare("UPDATE agent_messages SET state='completed' WHERE id=?").run(first.id);
    db.prepare("UPDATE agent_messages SET state=? WHERE id=?").run(state, next.id);
    db.close();
    const recovered = new Gateway({ host: "127.0.0.1", port: 0, databasePath, eventLogPath: join(dirname(databasePath), "events.jsonl"),
      providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: source, ownerToken: owner, pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null });
    cleanup.push(() => recovered.stop()); await recovered.start();
    const row = () => recovered.store.database.prepare("SELECT state,reason FROM agent_messages WHERE id=?").get(next.id);
    if (state === "queued") {
      await vi.waitFor(() => expect(row()).toMatchObject({ state: "delivered" }), { timeout: 5000 });
      expect(f.native.calls.filter((call) => call.method === "turn/start")).toHaveLength(2);
    } else {
      expect(row()).toEqual({ state: "delivery_unknown", reason: "restart_during_dispatch" });
      await new Promise((resolve) => setTimeout(resolve, 2300));
      expect(f.native.calls.filter((call) => call.method === "turn/start")).toHaveLength(1);
    }
    expect(f.native.violations).toEqual([]);
  });
  it("coalesces concurrent starts and stops; stopped objects require a fresh Gateway", async () => {
    const workerStarts = vi.spyOn(AgentInput.prototype, "start");
    const f = lifecycleGateway(); const gateway = f.create();
    const starts = await Promise.allSettled([gateway.start(), gateway.start()]);
    expect(starts.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
    if (starts[0]!.status === "fulfilled") expect(await gateway.start()).toEqual(starts[0]!.value);
    expect(workerStarts).toHaveBeenCalledTimes(1);
    await Promise.all([gateway.stop(), gateway.stop()]);
    await expect(gateway.start()).rejects.toThrow("已停止");
  });
  it("stop during initialization waits for owned startup and closes its resources", async () => {
    let entered!: () => void, release!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const started = new Promise<void>((resolve) => { entered = resolve; });
    const f = lifecycleGateway(() => { entered(); return waiting; });
    const gateway = f.create(); const starting = gateway.start(); await started;
    const stopping = gateway.stop(); release(); await starting; await stopping;
    expect(() => gateway.address()).toThrow();
    await expect(gateway.start()).rejects.toThrow("已停止");
  });
  it("initialization failure leaves no worker or listener; retry before stop is supported", async () => {
    let fail = false; const starts = vi.spyOn(AgentInput.prototype, "start");
    const f = lifecycleGateway(() => { if (fail) throw new Error("C0 afterStore failure"); });
    const seed = f.create(); await seed.start(); await seed.stop(); starts.mockClear();
    fail = true; const gateway = f.create();
    await expect(gateway.start()).rejects.toThrow();
    expect(() => gateway.address()).toThrow(); expect(starts).not.toHaveBeenCalled();
    fail = false; await gateway.start(); expect(starts).toHaveBeenCalledTimes(1);
  });
  it("failure after worker start stops the timer before persistence rollback", async () => {
    const f = lifecycleGateway(); const seed = f.create(); await seed.start(); await seed.stop();
    const original = AgentInput.prototype.start;
    const stops = vi.spyOn(AgentInput.prototype, "stop");
    vi.spyOn(AgentInput.prototype, "start").mockImplementationOnce(function (this: AgentInput) {
      original.call(this); throw new Error("C0 worker startup failure");
    });
    const gateway = f.create();
    await expect(gateway.start()).rejects.toThrow();
    expect(stops).toHaveBeenCalledTimes(1); expect(() => gateway.address()).toThrow();
    await gateway.start();
  });
  it("stop closes pending native RPC before closing SQLite and preserves unknown", async () => {
    const f = await setup(); f.native.held.add("turn/start");
    const first = await f.submit({ project_id: f.project.id, workspace_revision: f.project.workspace });
    await vi.waitFor(() => expect(f.native.calls.some((call) => call.method === "turn/start")).toBe(true));
    const db = f.gateway.store.database;
    const databasePath = db.name;
    const closed = vi.spyOn(db, "close");
    await f.gateway.stop();
    expect(closed).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(f.native.connected()).toBe(0));
    const stored = new Database(databasePath, { readonly: true });
    try { expect(stored.prepare("SELECT state FROM agent_messages WHERE id=?").get(first.id)).toEqual({ state: "delivery_unknown" }); }
    finally { stored.close(); }
  });
});

import { EventEmitter } from "node:events";
import { expect, test } from "vitest";
import { ExecutionServer, type ExecutionServerDependencies } from "../apps/gateway/src/adapters/host-transport/server.js";
import { HostDirectory } from "../apps/gateway/src/modules/execution/application/host-directory.js";
import { executionFixture, fixtureScope, fixtureTime } from "./multi-device-fixture.js";

test("a heartbeat queued before revoke retires only after the original transaction confirms the newer revoked epoch", async () => {
  const f = await executionFixture(), directory = new HostDirectory(f.database);
  let release!: () => void, entered!: () => void;
  const barrier = new Promise<void>(done => { release = done; }), started = new Promise<void>(done => { entered = done; });
  const original = f.database.transact.bind(f.database);
  f.database.transact = async (scope, plan) => { if (scope.actor === "hub-heartbeat-witness") { entered(); await barrier; } return original(scope, plan); };
  const failures: unknown[] = [], retirements: unknown[] = [], closes: unknown[] = [];
  const socket = new EventEmitter() as EventEmitter & { send(value: string): void; close(code: number, reason: string): void };
  let welcomed!: () => void;
  const welcome = new Promise<void>(done => { welcomed = done; });
  socket.send = () => welcomed(); socket.close = (code, reason) => { closes.push({ code, reason }); socket.emit("close"); };
  const deps = { now: () => fixtureTime, directory: Object.assign(directory, { connect: async () => ({ connection_epoch: "0", stream_id: "down", stream_generation: "1" }) }), controlFailure: (code: string, context: unknown) => failures.push({ code, context }), controlRetirement: (value: unknown) => retirements.push(value) } as unknown as ExecutionServerDependencies;
  const server = new ExecutionServer({} as ConstructorParameters<typeof ExecutionServer>[0], deps);
  try {
    (server as unknown as { attach(socket: unknown, identity: unknown): void }).attach(socket, { tenant: "tenant-a", node: "node-a", generation: "1" });
    socket.emit("message", Buffer.from(JSON.stringify({ cursor: "0" }))); await welcome;
    socket.emit("message", Buffer.from(JSON.stringify({ kind: "heartbeat", connection_epoch: "0" }))); await started;
    const before = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data);
    await directory.revoke(fixtureScope(), "node-a");
    expect(retirements).toEqual([]); release();
    await expect.poll(() => closes.length).toBe(1);
    expect(failures).toEqual([]);
    expect(retirements).toEqual([expect.objectContaining({ tenant: "tenant-a", node: "node-a", kind: "heartbeat", observed_at: fixtureTime, epoch: "0", current_epoch: "1", revoked_at: fixtureTime, reason: "revoked", decided_at: fixtureTime })]);
    const after = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data);
    expect(after.last_seen_at).toBe(before.last_seen_at); expect(after.lease_until).toBe(before.lease_until);
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
  } finally { release(); await server.stop(); await f.close(); }
});

test("heartbeat retirement requires a newer authoritative epoch in the same tenant; future and missing nodes cannot retire", async () => {
  const f = await executionFixture(), directory = new HostDirectory(f.database);
  const scope = { ...fixtureScope(), actor: "hub-heartbeat-witness", device: null, service: true };
  try {
    expect(await directory.heartbeatBatch(scope, [{ node: "node-a", epoch: "1" }, { node: "missing", epoch: "0" }])).toEqual({ accepted: [], retired: [] });
    await expect(directory.heartbeatBatch({ ...scope, tenant: "tenant-other" }, [{ node: "node-a", epoch: "0" }])).rejects.toMatchObject({ code: "TENANT_MISMATCH" });
    const node = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data);
    node.connection_epoch = "2"; f.raw.prepare("UPDATE collaboration_nodes SET data=? WHERE id='node-a'").run(JSON.stringify(node));
    expect(await directory.heartbeatBatch(scope, [{ node: "node-a", epoch: "0" }])).toEqual({ accepted: [], retired: [{ node: "node-a", epoch: "0", current_epoch: "2", revoked_at: null, reason: "replaced", decided_at: fixtureTime }] });
    expect(() => directory.heartbeatBatch({ ...scope, service: false }, [{ node: "node-a", epoch: "0" }])).toThrow();
  } finally { await f.close(); }
});

import Database from "better-sqlite3";
import { AgentInput } from "../src/agent-input.js";
import { sourceIdentityKey } from "../src/source-observations.js";
import type { SourceObservation } from "@anyvia/contracts/resources";
import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { ExternalConnectors } from "../apps/gateway/src/adapters/external-connectors.js";
import { CONNECTOR_PROTOCOL, httpConnector, type ConnectorInstance } from "@anyvia/connector-api/http";
import { handler, type ControlConnector, type SessionState } from "@anyvia/connector-api";
import { startConnectorHost } from "../examples/connector-host/server.mjs";
const token = "synthetic-connector-token-01234567890123456789";
const target = { host: "test-host", instance: "owned-fixture", target: "owned-workspace" };
const instance: ConnectorInstance = { protocol: CONNECTOR_PROTOCOL, id: "external-test", revision: randomUUID(), target, capabilities: ["create", "inspect", "resume", "lookupTurn", "append"] };
const closes: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of closes.splice(0)) await close(); });
async function fixture() {
  let appendCount = 0, closed = false;
  const view: SessionState = { id: "session", ref: { ...target, id: "session" }, availability: "loaded", busy: false, interaction: false, appendable: true, turns: [], diagnostic: {} };
  const connector: ControlConnector = { id: instance.id, target, capabilities: instance.capabilities, handlers: {
    create: async () => view, inspect: async () => view, resume: async () => view, lookupTurn: async () => null,
    append: async () => { appendCount++; return { kind: "accepted", turn: { id: "turn", session: view.ref } }; },
  }, prepare: async () => ({ ready: true }), matches: (value) => value.ref.target === target.target, diagnostic: () => ({}), checkTarget() { if (closed) throw new Error("closed"); }, close() { closed = true; } };
  const host = await startConnectorHost(instance, connector, { token, timeoutMs: 1000 }); closes.push(host.close);
  return { host, count: () => appendCount, closed: () => closed };
}
function registration(endpoint: string) { return [{ key: "fixture", provider: "Fixture", endpoint, tokenEnv: "ANYVIA_CONNECTOR_FIXTURE_TOKEN", instance }]; }
describe("external process connector boundary", () => {
  it("registers a configured pin while denying arbitrary HTTP endpoint or incarnation changes", async () => {
    const f = await fixture(); const registry = new ExternalConnectors(registration(f.host.url), { ANYVIA_CONNECTOR_FIXTURE_TOKEN: token });
    const project = registry.register({ name: "External", endpoint: "connector:fixture", exclusive_runtime: true });
    expect(JSON.stringify(registry)).not.toContain(token); expect(JSON.stringify(project)).not.toContain(token);
    expect(() => registry.register({ name: "External", endpoint: "http://127.0.0.1:1", exclusive_runtime: true })).toThrow();
    expect(() => registry.connect({ ...project, workspace: "different-incarnation" })).toThrow();
    const client = registry.connect(project); expect((await handler(client, "create")()).id).toBe("session");
    expect((await handler(client, "append")("session", "fixture input")).turn.id).toBe("turn"); expect(f.count()).toBe(1); client.close();
  });
  it("adopts only an explicitly pinned observation source, independent of provider display name", async () => {
    const f = await fixture();
    const config = registration(f.host.url).map(row => ({ ...row, sourceIdentity: { source_id: "fixture-source", instance_id: "fixture", host_id: "test-host" } }));
    const registry = new ExternalConnectors(config, { ANYVIA_CONNECTOR_FIXTURE_TOKEN: token });
    const db = new Database(":memory:"), service = new AgentInput(db, () => "identity", undefined, () => false, registry);
    try {
      const project = service.register({ name: "External", endpoint: "connector:fixture", exclusive_runtime: true });
      const observed: SourceObservation = { schema_version: "1.2.0", source_id: "fixture-source", instance_id: "fixture", host_id: "test-host", native_id: "session", observation_id: "observation", source_observed_at: new Date().toISOString(), received_at: new Date().toISOString(), status: "idle", capability: "observe", availability: "healthy", reason: null, title: "fixture session" };
      const input = { project_id: project.id, native_id: "session", source_key: sourceIdentityKey(observed, observed.native_id), title: "fixture session" };
      const wrong = { ...observed, source_id: "codex" };
      await expect(service.adoptObserved({ ...input, source_key: sourceIdentityKey(wrong, wrong.native_id) }, [wrong])).rejects.toThrow("来源身份");
      const otherHost = { ...observed, host_id: "other-host" };
      await expect(service.adoptObserved({ ...input, source_key: sourceIdentityKey(otherHost, otherHost.native_id) }, [otherHost])).rejects.toThrow("来源身份");
      const adopted = await service.adoptObserved(input, [observed]);
      expect(adopted.native_id).toBe("session"); expect(f.count()).toBe(0);
      const noSourcePin = new ExternalConnectors(registration(f.host.url), { ANYVIA_CONNECTOR_FIXTURE_TOKEN: token });
      expect(noSourcePin.acceptsObservation(noSourcePin.register({ name: "Unbound", endpoint: "connector:fixture", exclusive_runtime: true }), observed)).toBe(false);
    } finally { await service.stop(); db.close(); }
  });
  it("authenticates before invocation, rejects browser origins, and memoizes an exact duplicate request", async () => {
    const f = await fixture(); const call = { protocol: CONNECTOR_PROTOCOL, requestId: randomUUID(), instance: instance.id, revision: instance.revision, target, operation: "append", arguments: ["session", "hello"] };
    const request = (body: unknown, secret = token, origin?: string) => fetch(`${f.host.url}/v1/connector/call`, { method: "POST", headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body) });
    expect((await request(call, "wrong")).status).toBe(403); expect((await request(call, token, "http://127.0.0.1:8888")).status).toBe(403); expect(f.count()).toBe(0);
    const first = await request(call), second = await request(call); expect(first.status).toBe(200); expect(await second.json()).toEqual(await first.json()); expect(f.count()).toBe(1);
    expect((await request({ ...call, arguments: ["session", "changed"] })).status).toBe(502); expect(f.count()).toBe(1);
    expect((await request({ ...call, requestId: randomUUID(), revision: "another-boot" })).status).toBe(502); expect(f.count()).toBe(1);
  });
  it("does not advertise unsupported steering or retry after host shutdown", async () => {
    const f = await fixture(); const client = httpConnector(instance, { endpoint: f.host.url, token });
    expect(() => handler(client, "steer")).toThrow(); client.close(); await expect(handler(client, "append")("session", "x")).rejects.toThrow(); expect(f.count()).toBe(0);
  });
});

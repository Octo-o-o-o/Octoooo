import { expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { SOURCE_PROTOCOL, httpSource, sourceHost, type SourceInstance, type SourceBatch } from "@anyvia/connector-api/source-http";
import { ExternalSources } from "../apps/gateway/src/adapters/external-sources.js";
import { startSourceHost } from "../examples/source-host/server.mjs";
import { r6Gateway } from "./helpers/r6-gateway.js";
const token = "synthetic-source-token-012345678901234567890";
const instance: SourceInstance = { protocol: SOURCE_PROTOCOL, id: "external-observer", revision: randomUUID(), identity: { source_id: "external-test", instance_id: "owned-test", host_id: "local-test" }, capabilities: ["observe", "usage"], usage: [{ provider: "external-test", account: "test-account", observer: "provider-api" }] };
function batch(): SourceBatch {
  const now = new Date().toISOString();
  return { observations: [{ schema_version: "1.2.0", ...instance.identity, native_id: "task", observation_id: randomUUID(), source_observed_at: now, status: "running", capability: "observe", availability: "healthy", reason: null, title: "External synthetic task" }], usage: [{ provider: "external-test", account: "test-account", observer: "provider-api", window: "daily", metric: "used_percent", value: 10, observed_at: now, received_at: now, resets_at: null, window_minutes: 1440 }] };
}
function registry(endpoint: string) { return new ExternalSources([{ instance, endpoint, tokenEnv: "ANYVIA_SOURCE_TEST_TOKEN", intervalMs: 1000 }], { ANYVIA_SOURCE_TEST_TOKEN: token }); }
it("authenticates a bounded read-only source host and rejects upgraded or escaped instances", async () => {
  let calls = 0; const input = batch();
  const host = await startSourceHost(instance, async () => { calls++; return input; }, { token });
  const client = httpSource(instance, { endpoint: host.url, token });
  try {
    const url = `${host.url}/v1/source/snapshot?requestId=${randomUUID()}`;
    expect((await fetch(url)).status).toBe(403);
    expect((await fetch(url, { headers: { Authorization: `Bearer ${token}`, Origin: "https://example.test" } })).status).toBe(403); expect(calls).toBe(0);
    const first = client.sample(), same = client.sample(); expect(first).toBe(same); expect(await first).toEqual(input); expect(calls).toBe(1);
    const changed = httpSource({ ...instance, revision: randomUUID() }, { endpoint: host.url, token });
    await expect(changed.sample()).rejects.toThrow("incarnation"); await changed.stop();
    input.observations[0]!.source_id = "another-source"; await expect(client.sample()).rejects.toThrow();
    input.observations = []; input.usage[0]!.account = "another-account"; await expect(client.sample()).rejects.toThrow();
    expect((await fetch(`${host.url}/v1/connector/call`, { method: "POST", headers: { Authorization: `Bearer ${token}` } })).status).toBe(404);
  } finally { await client.stop(); await host.close(); }
});
it("drops a late sample after stop even if a transport ignored abort", async () => {
  let finish!: (value: Response) => void, requestId = "";
  const client = httpSource(instance, { endpoint: "http://127.0.0.1:1", token, fetch: async url => { requestId = new URL(String(url)).searchParams.get("requestId")!; return new Promise(resolve => { finish = resolve; }); } });
  const sample = client.sample(), stopped = client.stop();
  finish(Response.json({ ...batch(), protocol: SOURCE_PROTOCOL, requestId, instance: instance.id, revision: instance.revision }));
  await expect(sample).rejects.toThrow(); await stopped; await expect(client.sample()).rejects.toThrow();
});
it("Gateway owns polling and persists only through authorized source and usage application services", async () => {
  const input = batch(); let calls = 0;
  const host = await startSourceHost(instance, async () => { calls++; return input; }, { token });
  const f = await r6Gateway(undefined, { externalSources: registry(host.url) });
  try {
    await expect.poll(() => f.gateway.observations.list().length).toBe(1);
    expect(f.gateway.observations.list()[0]!.title).toBe(input.observations[0]!.title);
    const usage = await f.request("/v2/owner/management", "r6-contract-owner-token-0123456789");
    expect((await usage.json() as { usage_keys: unknown[] }).usage_keys).toHaveLength(1);
    f.gateway.authorization.setEnabled("source", instance.identity.source_id, false);
    const prior = calls; await new Promise(resolve => setTimeout(resolve, 1100)); expect(calls).toBe(prior);
    expect(JSON.stringify(registry(host.url))).not.toContain(token);
  } finally { await f.close(); await host.close(); }
});
it("host cancellation rejects late output and does not imply control", async () => {
  let complete!: (value: SourceBatch) => void;
  const host = sourceHost(instance, async () => new Promise(resolve => { complete = resolve; }));
  const request = host.snapshot(randomUUID(), new AbortController().signal);
  await Promise.resolve(); const stop = host.stop(); complete(batch()); await expect(request).rejects.toThrow("cancelled"); await stop;
});
it("discards sampling across a disable and re-enable revision even when currently enabled", async () => {
  let complete!: (value: SourceBatch) => void;
  const host = await startSourceHost(instance, async () => new Promise(resolve => { complete = resolve; }), { token });
  let revision = 0, accepted = 0;
  const worker = registry(host.url).start({ enabled: () => true, revision: () => revision, accept: () => { accepted++; }, failed: () => {} });
  try {
    await expect.poll(() => typeof complete).toBe("function"); revision += 2; complete(batch());
    await new Promise(resolve => setTimeout(resolve, 50));
    await worker.stop(); expect(accepted).toBe(0);
  } finally { await worker.stop(); await host.close(); }
});
it("limits response bytes before decoding and rejects undeclared usage authority", async () => {
  const large = httpSource(instance, { endpoint: "http://127.0.0.1:1", token, maxBytes: 1024, fetch: async () => new Response("x".repeat(2048)) });
  await expect(large.sample()).rejects.toThrow("too large"); await large.stop();
  expect(() => registry("https://example.test/with-path")).toThrow();
  expect(() => new ExternalSources([{ instance, endpoint: "http://127.0.0.1:1", tokenEnv: "ANYVIA_SOURCE_TEST_TOKEN" }], { ANYVIA_SOURCE_TEST_TOKEN: token, OCTO_OWNER_TOKEN: token })).toThrow();
});

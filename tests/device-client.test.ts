import { expect, it } from "vitest";
import { DeviceClient } from "../src/client/client.js";
import { SourceConnectors } from "../src/connectors/registry.js";
import { builtinSources } from "../src/adapters/source-connectors.js";
import { r6Gateway } from "./helpers/r6-gateway.js";

it("device SDK consumes real snapshot/delta and cannot request owner/source APIs", async () => {
  const f = await r6Gateway();
  try {
    const device = await f.pair("sdk"); const client = new DeviceClient({ baseUrl: f.url }); client.bind(device);
    await client.sync(); expect(client.cache.cursor).toBeTruthy(); await client.sync();
    await expect(client.request("/v1/owner/activities")).rejects.toThrow("Not a device API");
    await expect(client.request("/v1/events", { method: "POST" })).rejects.toThrow("Not a device API");
    await expect(client.request("/v2/agent-input/../owner/secret")).rejects.toThrow("Not a device API");
    client.bind(null); expect(client.cache.list()).toEqual([]); expect(client.cache.cursor).toBeNull();
  } finally { await f.close(); }
});
it.each([true, false])("ignores a late response across replacement identity (%s)", async (ok) => {
  let finish: (r: Response) => void = () => {};
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: () => new Promise((resolve) => { finish = resolve; }) });
  client.bind({ id: "one", token: "first" }); const request = client.catalog();
  client.bind({ id: "two", token: "second" }); finish(new Response(JSON.stringify({ sessions: [] }), { status: ok ? 200 : 403 }));
  await expect(request).rejects.toThrow("Obsolete"); expect(client.headers().Authorization).toBe("Bearer second");
});
it("rejects off-origin paths and insecure non-loopback gateways", () => {
  expect(() => new DeviceClient({ baseUrl: "http://example.com" })).toThrow("HTTPS");
  const client = new DeviceClient({ baseUrl: "https://example.com" });
  expect(() => client.url("//other.example/path")).toThrow();
  expect(() => client.url("/\\other.example/path")).toThrow();
});
it("registers only real read-only capabilities with an isolated Claude fixture", () => {
  expect(() => builtinSources.handler("claude-hooks", "control")).toThrow();
  const value = builtinSources.handler("claude-hooks", "observe")({ session_id: "test", hook_event_name: "Stop", transcript_path: "/must-not-open" },
    { identity: { source_id: "claude-code", instance_id: "synthetic", host_id: "synthetic" }, observedAt: new Date().toISOString(), eventId: "capture" });
  expect(value.status).toBe("idle"); expect(JSON.stringify(value)).not.toContain("must-not-open");
  expect(() => new SourceConnectors().register({ id: "bad", version: "1", nativeCompatibility: "test", capabilities: ["control"], handlers: {} })).toThrow();
});

it.each([401, 403, 423])("invalidates cached authorization before parsing a non-JSON %s", async (status) => {
  const f = await r6Gateway();
  try {
    const device = await f.pair("non-json"); let denied = false;
    const client = new DeviceClient({ baseUrl: f.url, fetch: (url, init) => denied
      ? Promise.resolve(new Response("Access denied", { status })) : fetch(url, init) });
    client.bind(device); await client.sync(); expect(client.cache.cursor).toBeTruthy(); denied = true;
    await expect(client.catalog()).rejects.toMatchObject({ status });
    expect(client.cache.cursor).toBeNull(); expect(client.cache.list()).toEqual([]);
  } finally { await f.close(); }
});

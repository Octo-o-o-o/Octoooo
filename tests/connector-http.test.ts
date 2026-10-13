import { expect, it } from "vitest";
import { connectorHost, httpConnector, CONNECTOR_PROTOCOL, type ConnectorCall, type ConnectorInstance } from "@anyvia/connector-api/http";
import { NativeRejected, type ControlConnector, type SessionState } from "@anyvia/connector-api";

const instance: ConnectorInstance = { protocol: CONNECTOR_PROTOCOL, id: "isolated-host", revision: "boot-1", target: { host: "fixture", instance: "dedicated", target: "workspace" }, capabilities: ["inspect", "append"] };
const session: SessionState = { id: "s", ref: { ...instance.target, id: "s" }, availability: "loaded", busy: false, interaction: false, appendable: true, turns: [], diagnostic: null };
function fixture() {
  let writes = 0;
  const adapter: ControlConnector = { id: "fixture", target: instance.target, capabilities: instance.capabilities, handlers: {
    inspect: async () => session,
    append: async id => { writes++; return { kind: "accepted", turn: { id: "t", session: { ...instance.target, id } } }; },
  }, checkTarget() {}, matches: () => true, diagnostic: () => null, close() {} };
  const host = connectorHost(instance, adapter);
  const request = (id = "request-1"): ConnectorCall => ({ protocol: CONNECTOR_PROTOCOL, requestId: id, instance: instance.id, revision: instance.revision, target: instance.target, operation: "append", arguments: ["s", "hello"] });
  return { adapter, host, request, writes: () => writes };
}
it("serves an external control instance without importing or writing a core repository", async () => {
  const f = fixture();
  const client = httpConnector(instance, { endpoint: "http://127.0.0.1:19001", token: "fixture-only", fetch: async (_url, options) => {
    expect(options?.credentials).toBe("omit"); expect(options?.redirect).toBe("error");
    return Response.json(await f.host.dispatch(JSON.parse(String(options?.body))));
  } });
  expect(await client.handlers.inspect!("s")).toEqual(session);
  expect(await client.handlers.append!("s", "hello")).toMatchObject({ kind: "accepted", turn: { id: "t" } });
  expect(f.writes()).toBe(1); client.close(); await f.host.stop();
});
it("deduplicates concurrent calls and refuses conflicting IDs or changed incarnations", async () => {
  const f = fixture(); const call = f.request();
  await Promise.all([f.host.dispatch(call), f.host.dispatch(call)]); expect(f.writes()).toBe(1);
  await expect(f.host.dispatch({ ...call, arguments: ["s", "other"] })).rejects.toMatchObject({ code: "target_mismatch" });
  await expect(f.host.dispatch({ ...call, revision: "boot-2" })).rejects.toMatchObject({ code: "target_mismatch" });
  await expect(f.host.dispatch({ ...call, operation: "steer" })).rejects.toMatchObject({ code: "unsupported_capability" });
  await f.host.stop();
});
it("retains lost acknowledgements without redispatch and bounds the host ledger", async () => {
  const f = fixture(); f.adapter.handlers.append = async () => { throw new Error("lost acknowledgement"); };
  const host = connectorHost(instance, f.adapter, 1);
  await expect(host.dispatch(f.request())).rejects.toThrow("lost acknowledgement");
  await expect(host.dispatch(f.request())).rejects.toThrow("lost acknowledgement");
  await expect(host.dispatch(f.request("second"))).rejects.toBeInstanceOf(NativeRejected);
  await host.stop();
});
it.each(["revision", "target", "requestId"])("rejects changed %s in a reply", async field => {
  const f = fixture(); const client = httpConnector(instance, { endpoint: "http://127.0.0.1:19001", token: "fixture-only", fetch: async (_url, options) => {
    const value = await f.host.dispatch(JSON.parse(String(options?.body)));
    return Response.json({ ...value, [field]: "changed" });
  } });
  await expect(client.handlers.inspect!("s")).rejects.toMatchObject({ code: "target_mismatch" });
  client.close(); await f.host.stop();
});
it("limits response bytes and aborts a pending request on close", async () => {
  const large = httpConnector(instance, { endpoint: "http://127.0.0.1:19001", token: "fixture-only", maxBytes: 1024, fetch: async () => new Response("x".repeat(1025)) });
  await expect(large.handlers.inspect!("s")).rejects.toThrow("size limit"); large.close();
  const pending = httpConnector(instance, { endpoint: "http://127.0.0.1:19001", token: "fixture-only", fetch: async (_url, options) => new Promise((_resolve, reject) => options!.signal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true })) });
  const operation = pending.handlers.append!("s", "hello"); pending.close();
  await expect(operation).rejects.toThrow("aborted");
});

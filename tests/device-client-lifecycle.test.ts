import { createServer } from "node:http";
import { expect, it } from "vitest";
import { DeviceClient } from "../packages/client/src/client.js";
import { r6Gateway, source } from "./helpers/r6-gateway.js";

it.each([false, true])("a request deadline covers stalled headers/body (body=%s)", async body => {
  const server = createServer((_request, response) => {
    if (body) { response.writeHead(200, { "content-type": "application/json" }); response.write("{"); }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  try {
    const port = (server.address() as { port: number }).port;
    const client = new DeviceClient({ baseUrl: `http://127.0.0.1:${port}`, requestTimeoutMs: 300 });
    client.bind({ id: "synthetic", token: "synthetic-token" });
    await expect(client.catalog()).rejects.toBeInstanceOf(Error);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
});

it("replacement identity aborts the old transport before new requests can use it", async () => {
  let signal: AbortSignal | undefined;
  const client = new DeviceClient({ baseUrl: "http://127.0.0.1:1111", fetch: async (_url, options) => {
    signal = options!.signal!;
    await new Promise((_resolve, reject) => signal!.addEventListener("abort", () => reject(signal!.reason), { once: true }));
    return Response.json({});
  } });
  client.bind({ id: "one", token: "first" }); const request = client.catalog();
  const rejected = expect(request).rejects.toBeInstanceOf(Error);
  client.bind({ id: "two", token: "second" });
  expect(signal!.aborted).toBe(true); await rejected;
});

it("the sole trailing update during a snapshot converges without another event", async () => {
  const f = await r6Gateway();
  let release!: () => void, arrived!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const received = new Promise<void>(resolve => { arrived = resolve; });
  try {
    const identity = await f.pair("trailing-sync"); let snapshots = 0, deltas = 0;
    const client = new DeviceClient({ baseUrl: f.url, fetch: async (url, options) => {
      const response = await fetch(url, options);
      if (String(url).includes("/sync/snapshot")) { snapshots++; arrived(); await held; }
      if (String(url).includes("/sync/delta")) deltas++;
      return response;
    } });
    client.bind(identity); const first = client.sync(); await received;
    const created = await f.request("/v1/events", source, "POST", { title: "sole trailing update", body: "synthetic", sensitivity: "low" });
    expect(created.status).toBe(201);
    expect(client.sync()).toBe(first); release(); await first;
    expect(client.cache.list().some(item => item.kind === "activity")).toBe(true);
    expect(snapshots).toBe(1); expect(deltas).toBe(1);
  } finally { release(); await f.close(); }
});

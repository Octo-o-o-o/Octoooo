import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { callbackPathAllowed, startCallbackProxy } from "../scripts/callback-proxy.mjs";

const id = "00000000-0000-4000-8000-000000000000";
const signature = "a".repeat(64);
const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

async function fixture() {
  const seen: Array<{ method: string; path: string }> = [];
  const upstream = createServer((request, response) => {
    seen.push({ method: request.method ?? "", path: request.url ?? "" });
    request.resume();
    response.writeHead(request.method === "POST" ? 401 : 204, { "Content-Type": "application/json" }).end(request.method === "POST" ? '{"error":"回调签名无效"}' : "");
  });
  await new Promise<void>((done) => upstream.listen(0, "127.0.0.1", done));
  servers.push(upstream);
  const proxy = await startCallbackProxy({ port: 0, upstream: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}` });
  servers.push(proxy);
  const address = proxy.address() as AddressInfo;
  expect(address.address).toBe("127.0.0.1");
  const request = (method: string, path: string) => fetch(`http://127.0.0.1:${address.port}${path}`, { method, headers: { "Content-Type": "application/json" }, ...(method === "POST" ? { body: "{}" } : {}) });
  return { seen, request };
}

describe("callback proxy", () => {
  it("only allows signed ntfy callback paths", () => {
    expect(callbackPathAllowed("POST", `/v1/callbacks/ntfy/${id}/${signature}`)).toBe(true);
    expect(callbackPathAllowed("OPTIONS", `/v1/callbacks/ntfy/${id}/${signature}`)).toBe(true);
    expect(callbackPathAllowed("GET", `/v1/callbacks/ntfy/${id}/${signature}`)).toBe(false);
    expect(callbackPathAllowed("POST", `/v1/callbacks/mac/${id}/${signature}`)).toBe(false);
    expect(callbackPathAllowed("POST", `/v1/callbacks/ntfy/${id}/${signature}?x=1`)).toBe(false);
    expect(callbackPathAllowed("POST", `/v1/callbacks/ntfy/${id}/${signature}/../../../owner/devices`)).toBe(false);
    expect(callbackPathAllowed("POST", "/v1/events")).toBe(false);
  });

  it("returns 404 without reaching the gateway for owner, source, device and test-inbox routes", async () => {
    const { seen, request } = await fixture();
    for (const [method, path] of [
      ["GET", "/v1/owner/devices"], ["GET", "/v1/devices"], ["GET", "/v1/test-inbox"], ["GET", "/v2/owner/usage"],
      ["GET", "/v2/sync/snapshot"], ["GET", "/health"], ["GET", "/"], ["POST", "/v1/events"], ["POST", "/v2/source-observations"],
      ["POST", `/v1/activities/${id}/read`], ["POST", `/v1/callbacks/mac/${id}/${signature}`], ["POST", `/v1/callbacks/ntfy/${id}/${signature}?x=1`],
      ["GET", `/v1/callbacks/ntfy/${id}/${signature}`],
    ] as const) {
      expect((await request(method, path)).status, `${method} ${path}`).toBe(404);
    }
    expect(seen).toEqual([]);
  });

  it("forwards signed ntfy callbacks and passes the gateway status through", async () => {
    const { seen, request } = await fixture();
    expect((await request("POST", `/v1/callbacks/ntfy/${id}/${signature}`)).status).toBe(401);
    expect((await request("OPTIONS", `/v1/callbacks/ntfy/${id}/${signature}`)).status).toBe(204);
    expect(seen).toEqual([
      { method: "POST", path: `/v1/callbacks/ntfy/${id}/${signature}` },
      { method: "OPTIONS", path: `/v1/callbacks/ntfy/${id}/${signature}` },
    ]);
  });
});

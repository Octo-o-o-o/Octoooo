import { createServer, request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, it, vi } from "vitest";
import { OwnerClient } from "../apps/web/src/owner/client.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";

it.each(["node", "fastify"] as const)("UPGRADE.T01.951 %s intentional cancellation during a real JSON response preserves Owner identity", async transport => {
  const f = await r6Gateway(undefined, { transport }), target = new URL(f.url);
  let held = true, started!: () => void;
  const parsing = new Promise<void>(resolve => { started = resolve; });
  const proxy = createServer((incoming, outgoing) => {
    const delay = held; held = false;
    const upstream = httpRequest({ hostname: target.hostname, port: target.port, path: incoming.url, method: incoming.method,
      headers: { ...incoming.headers, host: target.host } }, response => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      if (!delay) { response.pipe(outgoing); return; }
      let prefix = true;
      response.on("data", (chunk: Buffer) => { if (prefix) { prefix = false; outgoing.write(chunk.subarray(0, 1)); } });
      response.on("error", () => outgoing.destroy());
      // A genuine response prefix is delivered; the fault is delayed remaining transport bytes.
    });
    upstream.on("error", () => outgoing.destroy()); incoming.on("aborted", () => upstream.destroy()); incoming.pipe(upstream);
  });
  await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, client = new OwnerClient(url);
  client.bind(owner); let invalidations = 0; const detach = client.onInvalidated(() => invalidations++);
  const original = Response.prototype.json;
  const observe = vi.spyOn(Response.prototype, "json").mockImplementation(function(this: Response) {
    const result = original.call(this);
    if (this.url.startsWith(url)) started();
    return result;
  });
  const controller = new AbortController();
  try {
    const result = client.request("/v3/owner/personal/vault", { signal: controller.signal }).then(value => ({ value }), error => ({ error }));
    await Promise.race([parsing, new Promise((_, reject) => { setTimeout(() => reject(new Error("JSON parsing barrier not reached")), 5000).unref(); })]);
    controller.abort(); expect(await result).toHaveProperty("error");
    expect(invalidations).toBe(0);
    await expect(client.request("/v3/owner/personal/vault")).resolves.toMatchObject({ initialized: false, state: "locked" });
  } finally {
    controller.abort(); observe.mockRestore(); detach(); client.bind("");
    await new Promise<void>(resolve => { proxy.closeAllConnections(); proxy.close(() => resolve()); }); await f.close();
  }
});

it.each(["node", "fastify"] as const)("UPGRADE.T01.952 %s rebinding aborts real JSON and binary bodies and isolates the old response", async transport => {
 for (const kind of ["json", "binary"] as const) {
  const f = await r6Gateway(undefined, { transport }), target = new URL(f.url);
  let started!: () => void, held = true;
  const parsing = new Promise<void>(resolve => { started = resolve; });
  const proxy = createServer((incoming, outgoing) => {
    const delay = held; held = false;
    const upstream = httpRequest({ hostname: target.hostname, port: target.port, path: incoming.url, method: incoming.method,
      headers: { ...incoming.headers, host: target.host } }, response => {
      outgoing.writeHead(response.statusCode ?? 502, response.headers);
      if (!delay) { response.pipe(outgoing); return; }
      let prefix = true;
      response.on("data", (chunk: Buffer) => { if (prefix) { prefix = false; outgoing.write(chunk.subarray(0, 1)); } });
      response.on("error", () => outgoing.destroy());
    });
    upstream.on("error", () => outgoing.destroy()); incoming.on("aborted", () => upstream.destroy()); incoming.pipe(upstream);
  });
  await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`, client = new OwnerClient(url); client.bind(owner);
  const original = Response.prototype.json;
  const observe = vi.spyOn(Response.prototype, "json").mockImplementation(function(this: Response) {
    const result = original.call(this); if (this.url.startsWith(url)) started(); return result;
  });
  const controller = new AbortController();
  try {
    const result = (kind === "json" ? client.request("/v3/owner/personal/vault", { signal: controller.signal }) : client.downloadPersonalExport("/v3/owner/personal/export-content?spaceId=unified&format=json", { signal: controller.signal }))
      .then(() => "unexpected success", error => error instanceof Error ? error.message : String(error));
    await Promise.race([parsing, new Promise((_, reject) => { setTimeout(() => reject(new Error("Error-body parsing barrier not reached")), 5000).unref(); })]);
    client.bind(owner);
    const reason = await Promise.race([result, new Promise((_, reject) => { setTimeout(() => reject(new Error("Old error body remained active after rebind")), 3000).unref(); })]);
    expect(reason).not.toBe("unexpected success"); expect(reason).not.toBe("请先解锁个人资料库");
    await expect(client.request("/v3/owner/personal/vault")).resolves.toMatchObject({ initialized: false, state: "locked" });
  } finally {
    controller.abort(); observe.mockRestore(); client.bind("");
    await new Promise<void>(resolve => { proxy.closeAllConnections(); proxy.close(() => resolve()); }); await f.close();
  }
 }
});

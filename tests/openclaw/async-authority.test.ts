import assert from "node:assert/strict";
import { test } from "vitest";
import { WebSocketServer } from "ws";
import { OpenClawInvocationRuntimeAdapter, type OpenClawOwnedScope } from "../../apps/gateway/src/adapters/openclaw-invocation-runtime.js";
import { OpenClawGuardedSocket } from "../../apps/gateway/src/adapters/openclaw-guarded-socket.js";

test("asynchronous authority rejects before any write, including delayed callbacks", async () => {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw Error("address");
  let writes = 0;
  server.on("connection", peer => peer.on("message", () => writes++));
  const socket = new OpenClawGuardedSocket(`ws://127.0.0.1:${address.port}/`, () => {}, () => {});
  try {
    await socket.open(new AbortController().signal);
    assert.throws(() => socket.write("{}", () => Promise.reject(Error("rejected authority"))), /async_authority_forbidden/);
    assert.throws(() => socket.write("{}", async write => { await Promise.resolve(); write(); }), /async_authority_forbidden/);
    const runtime = new OpenClawInvocationRuntimeAdapter(() => {});
    const binding = { connectionId: "public", bootId: "boot", socketConnectionId: "socket", deviceId: "device" };
    runtime.attach({ binding, transport: { metadata: () => ({ bootId: "boot", connectionId: "socket", deviceId: "device" }) }, assertCurrent: () => Promise.reject(Error("asynchronous scope")) } as unknown as OpenClawOwnedScope);
    assert.throws(() => runtime.assertBinding(binding as OpenClawOwnedScope["binding"], Date.now()), /async_scope_forbidden/);
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(writes, 0);
  } finally {
    await socket.close();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

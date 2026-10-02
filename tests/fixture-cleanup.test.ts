import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { WebSocket } from "ws";
import { expect, it } from "vitest";
import { closeFixtureSocket } from "./helpers/fixture-socket.js";

it("fixture cleanup closes an unfinished WebSocket handshake without an unhandled error", async () => {
  const server = createServer();
  let peer: Duplex | undefined;
  const upgrade = new Promise<void>(resolve => server.once("upgrade", (_, socket) => { peer = socket; resolve(); }));
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const socket = new WebSocket(`ws://127.0.0.1:${(server.address() as AddressInfo).port}`);
  try {
    await upgrade;
    expect(socket.readyState).toBe(WebSocket.CONNECTING);
    await closeFixtureSocket(socket);
    expect(socket.readyState).toBe(WebSocket.CLOSED);
    await closeFixtureSocket(socket);
  } finally {
    socket.terminate(); peer?.destroy();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

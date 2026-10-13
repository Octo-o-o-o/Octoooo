import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { CodexControl } from "../src/adapters/codex-control.js";
const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const close of cleanup.splice(0)) await close(); });
async function fixture(reply: (method: string, params: Record<string, unknown>) => unknown) {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise<void>((resolve) => server.once("listening", resolve));
  server.on("connection", (socket) => socket.on("message", (wire) => {
    const message = JSON.parse(wire.toString()) as { id?: number; method: string; params?: Record<string, unknown> };
    if (message.id !== undefined) socket.send(JSON.stringify({ id: message.id, result: message.method === "initialize" ? {} : reply(message.method, message.params ?? {}) }));
  }));
  const control = new CodexControl(`ws://127.0.0.1:${(server.address() as { port: number }).port}/`);
  cleanup.push(async () => { control.close(); for (const socket of server.clients) socket.terminate(); await new Promise<void>((resolve) => server.close(() => resolve())); });
  return control;
}
describe("Codex control wire contract", () => {
  it("reads thread metadata without requiring turns and follows the native pagination cursor", async () => {
    const seen: unknown[] = [];
    const control = await fixture((method, params) => {
      if (method === "thread/read") return { thread: { id: "thread", cwd: "/tmp", status: { type: "idle" } } };
      seen.push(params.cursor);
      return params.cursor ? { data: [{ id: "older", status: "completed", itemsView: "full", items: [{ type: "agentMessage", text: "full result" }] }], nextCursor: null }
        : { data: [{ id: "newer", status: "completed", itemsView: "full", items: [] }], nextCursor: "opaque-page-2" };
    });
    expect((await control.inspect("thread")).turns).toEqual([]);
    expect(await control.lookupTurn("thread", "older")).toMatchObject({ id: "older", items: [{ text: "full result" }] });
    expect(seen).toEqual([undefined, "opaque-page-2"]);
  });
  it("rejects repeated pagination cursors instead of looping or claiming absence", async () => {
    const control = await fixture(() => ({ data: [], nextCursor: "same" }));
    await expect(control.lookupTurn("thread", "missing")).rejects.toThrow("分页未完成");
  });
  it("does not accept a summary as a fully hydrated turn result", async () => {
    const control = await fixture(() => ({ data: [{ id: "turn", status: "completed", itemsView: "summary", items: [] }], nextCursor: null }));
    await expect(control.lookupTurn("thread", "turn")).rejects.toThrow("尚未加载");
  });
});

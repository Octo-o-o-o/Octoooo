import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { CodexControl, NativeRejected } from "../src/adapters/codex-control.js";
import { CodexWebSocketReadTransport } from "../src/adapters/codex-read-transport.js";
import { codexRuntime } from "./helpers/codex-runtime.js";
const cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close(); });
async function setup() {
  const native = await codexRuntime(); cleanup.push(native.close);
  const control = new CodexControl(native.endpoint); cleanup.push(() => control.close());
  return { native, control };
}
describe("C0 strict protocol and shutdown", () => {
  it("fixture rejects pre-initialize calls, duplicate initialize, and full-history reads", async () => {
    const native = await codexRuntime(); cleanup.push(native.close);
    const socket = new WebSocket(native.endpoint); cleanup.push(() => socket.terminate());
    await new Promise<void>((resolve) => socket.once("open", resolve));
    let id = 0;
    const call = (method: string, params: unknown) => new Promise<Record<string, unknown>>((resolve) => {
      socket.once("message", (data) => resolve(JSON.parse(data.toString()) as Record<string, unknown>));
      socket.send(JSON.stringify({ id: ++id, method, params }));
    });
    expect(await call("thread/read", { threadId: "x", includeTurns: false })).toHaveProperty("error");
    expect(await call("initialize", { clientInfo: { name: "test", version: "1" } })).toHaveProperty("result");
    expect(await call("thread/read", { threadId: "x", includeTurns: false })).toHaveProperty("error");
    socket.send(JSON.stringify({ method: "initialized" }));
    expect(await call("initialize", { clientInfo: {} })).toHaveProperty("error");
    native.threads.set("x", { id: "x", cwd: "/tmp", status: { type: "idle" }, turns: [] });
    expect(await call("thread/read", { threadId: "x", includeTurns: true })).toHaveProperty("error");
  });
  it("read observer leaves all reverse requests unanswered and keeps matching client response separate", async () => {
    const { native } = await setup(); native.reverseRequests();
    native.threads.set("observed", { id: "observed", cwd: "/tmp", status: { type: "idle" }, turns: [] });
    const observer = new CodexWebSocketReadTransport(native.endpoint); cleanup.push(() => observer.close());
    expect(await observer.request("thread/read", { threadId: "observed", includeTurns: false }, AbortSignal.timeout(1000)))
      .toMatchObject({ thread: { id: "observed" } });
    // A second round trip is a barrier: the server has consumed all preceding client frames.
    await observer.request("thread/read", { threadId: "observed", includeTurns: false }, AbortSignal.timeout(1000));
    expect(native.replies).toEqual([]);
    await expect(observer.request("turn/start" as "thread/read", { threadId: "observed", includeTurns: false }, AbortSignal.timeout(1000))).rejects.toThrow("禁止");
    expect(native.calls.every((call) => ["initialize", "initialized", "thread/read"].includes(call.method!))).toBe(true);
  });
  it("control handles notifications and same-ID reverse requests without granting permission", async () => {
    const { native, control } = await setup(); native.reverseRequests();
    const thread = await control.create("/tmp");
    expect((await control.inspect(thread.id)).id).toBe(thread.id);
    await vi.waitFor(() => expect(native.replies).toHaveLength(2));
    expect(native.replies.every((reply) => (reply.error as { code: number }).code === -32601)).toBe(true);
    expect(native.violations).toEqual([]);
  });
  it.each(["initialize", "thread/start", "thread/read", "thread/resume", "thread/turns/list", "turn/start", "turn/steer"])("preserves explicit rejection during %s", async (method) => {
    const { native, control } = await setup();
    if (method === "initialize") {
      native.errors.set(method, -32600);
      await expect(control.create("/tmp")).rejects.toBeInstanceOf(NativeRejected);
      expect(native.calls.map((call) => call.method)).toEqual(["initialize"]); return;
    }
    const thread = await control.create("/tmp"); native.errors.set(method, -32600);
    const run = () => {
      switch (method) {
        case "thread/start": return control.create("/tmp");
        case "thread/read": return control.inspect(thread.id);
        case "thread/resume": return control.resume(thread.id);
        case "thread/turns/list": return control.lookupTurn(thread.id, "missing");
        case "turn/steer": return control.steer(thread.id, "expected", "fixture");
        default: return control.append(thread.id, "fixture");
      }
    };
    await expect(run()).rejects.toBeInstanceOf(NativeRejected);
    expect(native.violations).toEqual([]);
  });
  it.each(["initialize", "turn/start"])("close rejects pending %s immediately and cannot reopen a closed control", async (method) => {
    const { native, control } = await setup(); native.held.add(method);
    const threadId = method === "initialize" ? "none" : (await control.create("/tmp")).id;
    const pending = control.append(threadId, "fixture");
    const rejected = expect(pending).rejects.toThrow(/中断|关闭|离线/);
    await vi.waitFor(() => expect(native.calls.some((call) => call.method === method)).toBe(true));
    control.close(); control.close(); await rejected;
    await expect(control.inspect(threadId)).rejects.toThrow(/中断|关闭|离线/);
    await vi.waitFor(() => expect(native.connected()).toBe(0));
  });
  it("follows all pages and rejects summary, cyclic cursor and malformed pages", async () => {
    const { native, control } = await setup(); const thread = await control.create("/tmp");
    native.pages((params) => params.cursor === "last" ? { data: [{ id: "old", status: "completed", itemsView: "full", items: [{ type: "agentMessage", text: "complete" }] }], nextCursor: null }
      : { data: [], nextCursor: params.cursor ? "last" : "middle" });
    expect(await control.lookupTurn(thread.id, "old")).toMatchObject({ items: [{ text: "complete" }] });
    expect(native.calls.filter((call) => call.method === "thread/turns/list").map((call) => call.params?.cursor)).toEqual([undefined, "middle", "last"]);
    native.pages(() => ({ data: [{ id: "old", status: "completed", itemsView: "summary", items: [{ type: "agentMessage", text: "truncated" }] }], nextCursor: null }));
    await expect(control.lookupTurn(thread.id, "old")).rejects.toThrow("尚未加载");
    native.pages(() => ({ data: [], nextCursor: "loop" }));
    await expect(control.lookupTurn(thread.id, "old")).rejects.toThrow("分页未完成");
    native.pages(() => ({ data: "invalid" }));
    await expect(control.lookupTurn(thread.id, "old")).rejects.toThrow("列表无效");
    expect(native.violations).toEqual([]);
  });
});

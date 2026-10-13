import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { CodexControl, codexPolicy } from "../src/adapters/codex-control.js";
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
  it("keeps an accepted turn pending while native history is not materialized", async () => {
    const server = new WebSocketServer({host:"127.0.0.1",port:0});
    await new Promise<void>(resolve=>server.once("listening",resolve));
    let reads=0;
    server.on("connection",socket=>socket.on("message",wire=>{
      const v=JSON.parse(wire.toString());if(v.id===undefined)return;
      if(v.method==="thread/turns/list" && reads++===0) socket.send(JSON.stringify({id:v.id,error:{code:-32600,message:"thread abc-123 is not materialized yet; thread/turns/list is unavailable before first user message"}}));
      else socket.send(JSON.stringify({id:v.id,result:v.method==="initialize"?{}:{data:[{id:"turn",status:"completed",items:[{type:"agentMessage",text:"done"}],itemsView:"full"}],nextCursor:null}}));
    }));
    const control=new CodexControl(`ws://127.0.0.1:${(server.address() as {port:number}).port}/`);
    cleanup.push(async()=>{control.close();for(const socket of server.clients)socket.terminate();await new Promise<void>(resolve=>server.close(()=>resolve()));});
    expect(await control.lookupTurn("abc-123","turn")).toBeNull();
    expect(await control.lookupTurn("abc-123","turn")).toMatchObject({id:"turn",status:"completed"});
  });
  it("normalizes effective top-level policy without claiming external-tool safety", () => {
    expect(codexPolicy({sandbox:{type:"readOnly"},approvalPolicy:"never"},"create-receipt"))
      .toEqual({filesystem:"read-only",approval:"never",network:"disabled",externalTools:"unverified",source:"create-receipt"});
    expect(codexPolicy({sandbox:{type:"workspaceWrite",networkAccess:true},approvalPolicy:"on-request"},"resume-receipt"))
      .toMatchObject({filesystem:"workspace-write",approval:"interactive",network:"enabled"});
    expect(codexPolicy({},"resume-receipt")).toMatchObject({filesystem:"unknown",approval:"unknown",network:"unknown"});
  });
  it("rejects reverse requests without consuming a same-ID client response", async () => {
    const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const replies: unknown[] = [];
    server.on("connection", (socket) => socket.on("message", (wire) => {
      const message = JSON.parse(wire.toString()) as { id?: number; method?: string; error?: unknown };
      if (message.method === "initialize") socket.send(JSON.stringify({ id: message.id, result: {} }));
      else if (message.method === "thread/read") {
        socket.send(JSON.stringify({method:"turn/completed",params:{threadId:"thread"}}));
        socket.send(JSON.stringify({method:"item/agentMessage/delta",params:{threadId:"thread"}}));
        socket.send(JSON.stringify({ id: message.id, method: "item/commandExecution/requestApproval", params: {} }));
        socket.send(JSON.stringify({ id: "unknown-request", method: "future/permission/request", params: {} }));
      } else if (!message.method) {
        replies.push(message);
        if (replies.length === 2) socket.send(JSON.stringify({ id: 2, result: { thread: { id: "thread", cwd: "/tmp", status: { type: "idle" } } } }));
      }
    }));
    const control = new CodexControl(`ws://127.0.0.1:${(server.address() as { port: number }).port}/`);
    cleanup.push(async () => { control.close(); for (const socket of server.clients) socket.terminate(); await new Promise<void>((resolve) => server.close(() => resolve())); });
    const invalidations:string[]=[]; control.onInvalidated(id=>invalidations.push(id));
    expect(await control.inspect("thread")).toMatchObject({ id: "thread", status: { type: "idle" } });
    expect(invalidations).toEqual(["thread"]);
    expect(replies).toEqual([
      { id: 2, error: { code: -32601, message: "Use the native approval interface" } },
      { id: "unknown-request", error: { code: -32601, message: "Use the native approval interface" } },
    ]);
  });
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

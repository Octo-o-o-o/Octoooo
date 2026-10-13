import { randomUUID } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import type { NativeThread, NativeTurn } from "../../src/adapters/codex-control.js";

type Wire = { id?: number | string; method?: string; params?: Record<string, unknown>; error?: unknown; result?: unknown };
/** Independently authored subset of the 0.153.3 protocol; never executes a model. */
export async function codexRuntime(options: { effectivePolicy?: boolean } = {}) {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const calls: Wire[] = [], replies: Wire[] = [], violations: string[] = [];
  const threads = new Map<string, NativeThread>();
  const held = new Set<string>();
  const errors = new Map<string, number>();
  let reverse = false;
  let page: ((params: Record<string, unknown>) => unknown) | undefined;
  const allowed: Record<string, string[]> = {
    initialize: ["clientInfo", "capabilities"], "thread/start": ["cwd", "sandbox", "approvalPolicy"],
    "thread/read": ["threadId", "includeTurns"], "thread/resume": ["threadId"],
    "thread/turns/list": ["threadId", "limit", "itemsView", "sortDirection", "cursor"],
    "turn/start": ["threadId", "input"], "turn/steer": ["threadId", "expectedTurnId", "input"],
  };
  server.on("connection", (socket) => {
    let initialized = false, ready = false;
    socket.on("message", (data) => {
      const message = JSON.parse(data.toString()) as Wire;
      if (!message.method) { replies.push(message); return; }
      calls.push(message);
      const { method, id } = message, params = message.params ?? {};
      const fail = (reason: string, code = -32600) => {
        violations.push(reason);
        socket.send(JSON.stringify({ id, error: { code, message: reason } }));
      };
      if (method === "initialized") {
        if (!initialized || ready || id !== undefined) { fail("invalid initialized notification"); return; }
        ready = true; return;
      }
      if (id === undefined || !allowed[method] || Object.keys(params).some((key) => !allowed[method]!.includes(key))) { fail("unsupported method/fields"); return; }
      if (method !== "initialize" && !ready) { fail("not initialized"); return; }
      if (held.has(method)) return;
      if (errors.has(method)) { socket.send(JSON.stringify({ id, error: { code: errors.get(method), message: "injected rejection" } })); return; }
      let result: unknown;
      if (method === "initialize") {
        if (initialized || !params.clientInfo) { fail("invalid initialize"); return; }
        initialized = true; result = { userAgent: "codex/0.153.3 fixture" };
      } else if (method === "thread/start") {
        if (typeof params.cwd !== "string" || params.sandbox !== "read-only" || params.approvalPolicy !== "never") { fail("unsafe creation policy"); return; }
        const thread: NativeThread = { id: randomUUID(), cwd: params.cwd, status: { type: "idle" }, turns: [] };
        threads.set(thread.id, thread); result = { thread, ...(options.effectivePolicy ? { sandbox: {type:"readOnly",networkAccess:false},approvalPolicy:"never" } : {}) };
      } else {
        const thread = threads.get(String(params.threadId));
        if (!thread) { fail("thread not loaded"); return; }
        if (method === "thread/read") {
          if (params.includeTurns !== false) { fail("full history forbidden"); return; }
          result = { thread: { ...thread, turns: [] } };
        } else if (method === "thread/resume") {
          thread.status = { type: "idle" }; result = { thread: { ...thread, turns: [] } };
        } else if (method === "thread/turns/list") {
          if (params.itemsView !== "full" || params.limit !== 32 || params.sortDirection !== "desc") { fail("invalid bounded full read"); return; }
          result = page ? page(params) : { data: thread.turns.map((turn) => ({ ...turn, itemsView: "full" })), nextCursor: null };
        } else {
          const input = params.input as Array<Record<string, unknown>>;
          if (!Array.isArray(input) || input.length !== 1 || input[0]?.type !== "text" || typeof input[0].text !== "string" || !Array.isArray(input[0].text_elements)) { fail("invalid text input"); return; }
          if (method === "turn/start") {
            if (thread.status.type !== "idle") { fail("busy"); return; }
            const turn: NativeTurn = { id: randomUUID(), status: "inProgress", items: [] };
            thread.status = { type: "active" }; thread.turns.push(turn); result = { turn };
          } else {
            if (thread.status.type !== "active" || thread.turns.at(-1)?.id !== params.expectedTurnId) { fail("turn mismatch"); return; }
            result = { turnId: params.expectedTurnId };
          }
        }
      }
      if (reverse && method === "thread/read") {
        socket.send(JSON.stringify({ method: "thread/status/changed", params: { threadId: params.threadId } }));
        socket.send(JSON.stringify({ id, method: "item/commandExecution/requestApproval", params: {} }));
        socket.send(JSON.stringify({ id: "server-string-id", method: "future/permission/request", params: {} }));
      }
      socket.send(JSON.stringify({ id, result }));
    });
  });
  return {
    endpoint: `ws://127.0.0.1:${(server.address() as { port: number }).port}/`, server, calls, replies, violations, threads, held, errors,
    reverseRequests: () => { reverse = true; }, pages: (fn: typeof page) => { page = fn; },
    complete: () => { for (const thread of threads.values()) { thread.status = { type: "idle" }; for (const turn of thread.turns) { turn.status = "completed"; turn.items = [{ type: "agentMessage", text: "fixture completed" }]; } } },
    close: async () => { for (const client of server.clients) client.terminate(); await new Promise<void>((resolve) => server.close(() => resolve())); },
    connected: () => [...server.clients].filter((client) => client.readyState === WebSocket.OPEN).length,
  };
}

import { WebSocket } from "ws";
import { ClientError } from "../client-error.js";
import type { CodexReadTransport } from "./codex-observer.js";

/** Existing endpoints only; experimental app-server WebSocket transport is opt-in. */
export class CodexWebSocketReadTransport implements CodexReadTransport {
  private readonly socket: WebSocket;
  private readonly ready: Promise<void>;
  private nextId = 0;
  private closed = false;
  private failure = new ClientError("Codex 只读连接已关闭", 503);
  private readonly pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  constructor(endpoint: string, credential?: string) {
    const url = new URL(endpoint);
    if (url.username || url.password || url.search || url.hash ||
        (url.protocol !== "wss:" && !(url.protocol === "ws:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)))) {
      throw new ClientError("Codex 只读端点必须使用 TLS 或本机连接");
    }
    this.socket = new WebSocket(url, { maxPayload: 1024 * 1024, handshakeTimeout: 5000,
      ...(credential === undefined ? {} : { headers: { Authorization: `Bearer ${credential}` } }) });
    this.socket.on("message", (wire) => {
      try {
        const message = JSON.parse(wire.toString()) as { id?: number | string; method?: string; result?: unknown; error?: unknown };
        if (message.method) {
          if (message.id !== undefined) this.socket.send(JSON.stringify({ id: message.id, error: { code: -32601, message: "Read-only observer does not handle server requests" } }));
          return;
        }
        if (typeof message.id !== "number") return;
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error !== undefined) pending.reject(new ClientError("Codex 只读请求失败"));
        else pending.resolve(message.result);
      } catch { this.close(); }
    });
    this.socket.on("unexpected-response", (_request, response) => {
      if (response.statusCode === 401 || response.statusCode === 403) this.failure = new ClientError("Codex 只读端点认证失败", response.statusCode);
      response.resume(); this.close();
    });
    this.socket.on("error", () => this.close());
    this.socket.on("close", () => this.close());
    this.ready = new Promise<void>((resolve, reject) => {
      this.socket.once("open", resolve);
      this.socket.once("error", () => reject(this.failure));
      this.socket.once("close", () => reject(this.failure));
    }).then(async () => {
      await this.rpc("initialize", { clientInfo: { name: "octoooo_observer", version: "0.1.0" } }, AbortSignal.timeout(5000));
      this.socket.send(JSON.stringify({ method: "initialized", params: {} }));
    });
    void this.ready.catch(() => this.close());
  }
  private rpc(method: string, params: unknown, signal: AbortSignal): Promise<unknown> {
    if (signal.aborted || this.closed) return Promise.reject(new ClientError("Codex 只读请求已取消"));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const abort = () => { this.pending.delete(id); reject(new ClientError("Codex 只读请求已取消")); };
      signal.addEventListener("abort", abort, { once: true });
      const cleanup = () => signal.removeEventListener("abort", abort);
      this.pending.set(id, { resolve: (value) => { cleanup(); resolve(value); }, reject: (error) => { cleanup(); reject(error); } });
      this.socket.send(JSON.stringify({ id, method, params }), (error) => {
        if (error) { this.pending.delete(id); cleanup(); reject(new ClientError("Codex 只读请求发送失败")); }
      });
    });
  }
  async request(method: "thread/read", params: { threadId: string; includeTurns: false }, signal: AbortSignal): Promise<unknown> {
    if (method !== "thread/read" || params.includeTurns !== false) throw new ClientError("禁止非只读 Codex 请求");
    await this.ready;
    return this.rpc(method, params, signal);
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const pending of this.pending.values()) pending.reject(this.failure);
    this.pending.clear(); this.socket.terminate();
  }
}

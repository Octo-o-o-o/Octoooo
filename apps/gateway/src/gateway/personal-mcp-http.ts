import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import { z } from "zod";
import type {PersonalProductBridge} from '../adapters/sqlite/personal-product-bridge.js';
import {registerProductMcp} from './personal-product-mcp.js';
import type { McpIdentityPort } from "../modules/shared/mcp-identity.js";
import type { PersonalMcpConsumer, McpDeliveryTicket } from "../adapters/sqlite/personal-mcp-consumer.js";

export interface PersonalMcpHttpConfig {
  resource: string;
  issuer: string;
  allowedOrigins?: string[];
}
const maxBodyBytes = 32 * 1024;
const maxResponseBytes = 256 * 1024;
const identifier = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/);

function readBody(request: IncomingMessage, signal: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []; let length = 0;
    const timer = setTimeout(() => finish(new Error("request_timeout")), 15_000);
    const finish = (error?: Error) => {
      clearTimeout(timer); request.off("data", data); request.off("end", end);
      request.off("error", errorHandler); request.off("aborted", aborted);
      signal.removeEventListener("abort", aborted);
      if (error) { request.pause(); reject(error); } else resolve(Buffer.concat(chunks, length));
    };
    const data = (value: Buffer) => { length += value.length; if (length > maxBodyBytes) finish(new Error("request_too_large")); else chunks.push(value); };
    const end = () => finish();
    const errorHandler = () => finish(new Error("request_failed"));
    const aborted = () => finish(new Error("request_aborted"));
    request.on("data", data); request.once("end", end); request.once("error", errorHandler); request.once("aborted", aborted);
    signal.addEventListener("abort", aborted, {once: true}); if (signal.aborted) aborted();
  });
}

/** Both HTTP engines use this adapter before their ordinary JSON/CORS handlers. */
export class PersonalMcpHttpRuntime {
  private readonly resource: URL;
  private readonly origins: ReadonlySet<string>;
  private readonly active = new Map<string, number>();
  private readonly rates = new Map<string, {until: number; count: number}>();
  private readonly inFlight = new Set<AbortController>();
  private readonly unsubscribe: () => void;
  private disposed = false;
  constructor(private identity: McpIdentityPort, private consumer: PersonalMcpConsumer, private config: PersonalMcpHttpConfig, private products?: PersonalProductBridge) {
    this.resource = new URL(config.resource);
    this.origins = new Set(config.allowedOrigins ?? []);
    if (this.origins.size > 32 || [...this.origins].some(value => new URL(value).origin !== value)) throw new Error("MCP origins must be exact configured origins");
    this.unsubscribe = identity.onInvalidated(() => { for (const controller of this.inFlight) controller.abort(); });
  }
  dispose(): void { this.disposed = true; this.unsubscribe(); this.products?.dispose(); for (const controller of this.inFlight) controller.abort(); this.rates.clear(); }
  private reply(response: ServerResponse, status: number, error: string): void {
    response.statusCode = status; response.setHeader("Content-Type", "application/json");
    // Rejections must not leave an unbounded unread request occupying a keep-alive connection.
    response.setHeader("Connection", "close");
    response.end(JSON.stringify({error}));
  }
  private rate(request: IncomingMessage): boolean {
    const now = Date.now(), ip = request.socket.remoteAddress ?? "unknown";
    for (const [key, entry] of this.rates) if (entry.until <= now) this.rates.delete(key);
    let entry = this.rates.get(ip);
    if (!entry) { if (this.rates.size >= 256) return false; entry = {until: now + 60_000, count: 0}; this.rates.set(ip, entry); }
    return ++entry.count <= 120;
  }
  async handle(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
    const path = new URL(request.url ?? "/", this.resource.origin);
    if (path.pathname !== this.resource.pathname) return false;
    response.setHeader("Cache-Control", "no-store"); response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("X-Content-Type-Options", "nosniff");
    if (this.disposed) { this.reply(response, 503, "mcp_unavailable"); return true; }
    const counts = new Map<string, number>();
    for (let i = 0; i < request.rawHeaders.length; i += 2) { const name = request.rawHeaders[i]!.toLowerCase(); counts.set(name, (counts.get(name) ?? 0) + 1); }
    if (["host", "authorization", "origin", "mcp-protocol-version", "mcp-method", "mcp-name", "content-type"].some(name => (counts.get(name) ?? 0) > 1)) { this.reply(response, 400, "ambiguous_headers"); return true; }
    if (request.headers.host !== this.resource.host || path.search || path.origin !== this.resource.origin) { this.reply(response, 403, "invalid_resource"); return true; }
    const origin = request.headers.origin;
    if (origin && (typeof origin !== "string" || !this.origins.has(origin))) { this.reply(response, 403, "invalid_origin"); return true; }
    if (origin) { response.setHeader("Access-Control-Allow-Origin", origin); response.setHeader("Vary", "Origin"); response.setHeader("Access-Control-Expose-Headers", "WWW-Authenticate, MCP-Protocol-Version"); }
    if (!this.rate(request)) { this.reply(response, 429, "rate_limited"); return true; }
    if (request.method === "OPTIONS") {
      if (!origin) { this.reply(response, 403, "invalid_origin"); return true; }
      response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
      response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id");
      response.statusCode = 204; response.end(); return true;
    }
    if (request.method !== "POST") { response.setHeader("Allow", "POST, OPTIONS"); this.reply(response, 405, "method_not_allowed"); return true; }
    let auth: ReturnType<McpIdentityPort["authenticateBearer"]>;
    try { auth = this.identity.authenticateBearer(request.headers.authorization, this.config.resource, "data:read"); }
    catch {
      const metadata = `${this.resource.origin}/.well-known/oauth-protected-resource${this.resource.pathname}`;
      response.setHeader("WWW-Authenticate", `Bearer resource_metadata="${metadata}", scope="data:read"`);
      this.reply(response, 401, "invalid_token"); return true;
    }
    const key = auth.snapshot.installationId;
    if (this.inFlight.size >= 32 || (this.active.get(key) ?? 0) >= 4) { this.reply(response, 429, "concurrency_limited"); return true; }
    if (!/^application\/json(?:\s*;.*)?$/i.test(request.headers["content-type"] ?? "")) { this.reply(response, 415, "json_required"); return true; }
    const controller = new AbortController(); this.inFlight.add(controller); this.active.set(key, (this.active.get(key) ?? 0) + 1);
    const close = () => controller.abort(); response.once("close", close);
    const tickets:McpDeliveryTicket[]=[];
    const productTickets:string[]=[];
    const handler = createMcpHandler(() => {
      const server = new McpServer({name: "anyvia-authorized-data", version: "1.0.0"});
      if(this.products)registerProductMcp(server,this.products,this.identity,auth.handle,controller.signal,productTickets);
      server.registerTool("anyvia_take_authorized_context", {
        title: "领取用户已授权并排队的资料包",
        description: "One-time disclosure of an exact Owner-queued context. Requires separate processing and recipient grants. Does not search the vault or control an Agent. A failed/lost response cannot be retried to disclose again.",
        inputSchema: z.object({spaceId: identifier, contextId: identifier}).strict(),
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false},
      }, input => {
        try {
          if (controller.signal.aborted) throw new Error("cancelled");
          if(tickets.length>=32)throw new Error("delivery_limit");
          const delivery = this.consumer.take(auth.handle, input);tickets.push(delivery.ticket);
          return {content: [{type: "text" as const, text: JSON.stringify(delivery.payload)}]};
        } catch { return {isError: true, content: [{type: "text" as const, text: "授权、版本或一次性资料包不可用；请在 Anyvia 核对，勿自动重试。"}]}; }
      });
      server.registerTool("anyvia_report_context_use", {
        description:"Report received or used for the exact context consumed by this installation. Requires explicit receipt:write OAuth consent. This statement is not proof of task completion and never refunds unknown dispatch budget.",
        inputSchema:z.object({spaceId:identifier,contextId:identifier,clientReceiptId:identifier,payloadDigest:z.string().regex(/^[a-f0-9]{64}$/),report:z.enum(["received","used"])}).strict(),
        annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
      },input=>{try{if(controller.signal.aborted)throw new Error("cancelled");return {content:[{type:"text" as const,text:JSON.stringify(this.consumer.report(auth.handle,input))}]};}catch{return {isError:true,content:[{type:"text" as const,text:"声明权限或精确资料包不可用；未改变派发预算或事项完成状态。"}]};}});
      server.registerTool("anyvia_propose_memory_candidate",{
        description:"Propose a bounded unapproved memory candidate. Requires explicit memory:propose OAuth consent AND an exact Owner candidate permission. Cannot approve, edit existing records, claim Owner provenance or choose arbitrary purpose/source.",
        inputSchema:z.object({spaceId:identifier,grantId:z.string().uuid(),eventId:z.string().uuid(),kind:z.enum(["fact","preference","direction","observation","context","case_requirement"]),semanticKey:z.string().min(1).max(200),text:z.string().min(1).max(16384)}).strict(),
        annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true,openWorldHint:false},
      },input=>{try{if(controller.signal.aborted)throw new Error("cancelled");return {content:[{type:"text" as const,text:JSON.stringify(this.consumer.propose(auth.handle,input))}]};}catch{return {isError:true,content:[{type:"text" as const,text:"候选提交权限、来源或预算不可用；没有自动批准任何资料。"}]};}});
      return server;
    }, {legacy: "stateless", responseMode: "json", maxSubscriptions: 0, keepAliveMs: 0, maxRequestBodySize: maxBodyBytes});
    try {
      const body = await readBody(request, controller.signal);
      if (controller.signal.aborted) throw new Error("cancelled");
      const headers = new Headers();
      for (const [name, value] of Object.entries(request.headers)) if (typeof value === "string" && !["host", "content-length", "connection"].includes(name)) headers.set(name, value);
      const result = await handler.fetch(new Request(this.config.resource, {method: "POST", headers, body: new Uint8Array(body), signal: controller.signal}));
      const chunks: Uint8Array[] = []; let length = 0;
      const reader = result.body?.getReader();
      if (reader) for (;;) {
        const next = await reader.read(); if (next.done) break;
        length += next.value.byteLength;
        if (length > maxResponseBytes) { await reader.cancel(); throw new Error("response_too_large"); }
        chunks.push(next.value);
      }
      const bytes = Buffer.concat(chunks, length);
      if (controller.signal.aborted || response.destroyed) throw new Error("cancelled");
      this.consumer.beforeWrite(auth.handle,tickets);
      this.products?.beforeWrite(auth.handle,productTickets);
      // No asynchronous step between this current-authority check and the local socket handoff.
      response.statusCode = result.status;
      response.setHeader("Content-Type", result.headers.get("content-type") ?? "application/json");
      const version = result.headers.get("mcp-protocol-version"); if (version) response.setHeader("MCP-Protocol-Version", version);
      response.end(bytes);
    } catch (error) {
      if (!response.destroyed && !response.headersSent) {
        response.setHeader("Connection", "close");
        this.reply(response, error instanceof Error && error.message === "request_too_large" ? 413 : 409, "request_not_delivered_check_owner_receipt");
      }
    } finally {
      this.consumer.discard(tickets);
      this.products?.discard(productTickets);
      response.off("close", close); this.inFlight.delete(controller);
      const remaining = (this.active.get(key) ?? 1) - 1; if (remaining) this.active.set(key, remaining); else this.active.delete(key);
      await handler.close();
    }
    return true;
  }
}

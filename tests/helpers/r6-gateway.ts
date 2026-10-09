import { closeFixtureSocket } from "./fixture-socket.js";
import type { NativePushConfig, PushSender } from "../../src/native-push.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { Gateway } from "../../src/gateway.js";
import type { GatewayConfig } from "../../src/config.js";
import type { DeviceScope, DeviceTarget } from "../../src/types.js";
export const owner = "r6-contract-owner-token-0123456789";
export const source = "r6-contract-source-token-0123456789";
export class Inbox {
  readonly messages: Array<Record<string, unknown>> = [];
  private readonly listeners = new Set<() => void>();
  constructor(socket: WebSocket) { socket.on("message", (data) => { this.messages.push(JSON.parse(data.toString()) as Record<string, unknown>); for (const listener of this.listeners) listener(); }); }
  next(type: string): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.listeners.delete(check); reject(new Error(`等待 ${type} 超时`)); }, 3000);
      const check = () => { const index = this.messages.findIndex((message) => message.type === type); if (index < 0) return;
        clearTimeout(timer); this.listeners.delete(check); resolve(this.messages.splice(index, 1)[0]!); };
      this.listeners.add(check); check();
    });
  }
}
export async function r6Gateway(stt?: GatewayConfig["stt"], push: { personalWebAuthn?: GatewayConfig["personalWebAuthn"]; personalLocalUnlock?: boolean; transport?: "node" | "fastify"; feishu?: GatewayConfig["feishu"]; feishuFactory?: NonNullable<ConstructorParameters<typeof Gateway>[1]>["feishuFactory"]; externalSources?: GatewayConfig["externalSources"]; config?: NativePushConfig; sender?: PushSender; ingress?: GatewayConfig["deviceIngress"]; llm?: GatewayConfig["assistantLlm"]; allowedOrigins?: string[] } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "octoooo-r6-contract-"));
  const gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(directory, "state.sqlite"), eventLogPath: join(directory, "events.jsonl"),
    personalLocalUnlock: push.personalLocalUnlock ?? false,
    ...(push.personalWebAuthn ? {personalWebAuthn:push.personalWebAuthn} : {}),
    providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: source, ownerToken: owner,
    ...(push.feishu ? { feishu: push.feishu } : {}), externalSources: push.externalSources, allowedOrigins: push.allowedOrigins ?? [], pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null, ...(push.ingress ? { deviceIngress: push.ingress } : {}), ...(push.llm ? { assistantLlm: push.llm } : {}), ...(stt === undefined ? {} : { stt }), ...(push.config === undefined ? {} : { nativePush: push.config }) }, { ...(push.feishuFactory ? { feishuFactory: push.feishuFactory } : {}), ...(push.sender === undefined ? {} : { pushSender: push.sender }), ...(push.transport ? { transport: push.transport } : {}) });
  const address = await gateway.start(); const sockets: WebSocket[] = [];
  async function request(path: string, token: string, method = "GET", body?: unknown, deviceId?: string) {
    return fetch(`${address.url}${path}`, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json",
      "Octoooo-Protocol-Version": "1.1.0", ...(deviceId === undefined ? {} : { "x-octo-device-id": deviceId }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  }
  async function pair(id: string, scopes: DeviceScope[] = ["activity:view", "activity:read", "reply:create", "quota:view"], profile?: Record<string, string>, target: DeviceTarget = "web-surface") {
    const socket = new WebSocket(address.url.replace("http", "ws") + "/ws"); sockets.push(socket); const inbox = new Inbox(socket); await inbox.next("hello");
    socket.send(JSON.stringify({ type: "pair.request", device_id: id, label: id, protocol_version: "1.1.0", capabilities: ["device_profile", "presentation_tiers"] }));
    const challenge = await inbox.next("pairing.required");
    const approved = await request(`/v1/pairings/${String(challenge.code)}/approve`, owner, "POST", { role: "surface", target, scopes, ...(profile === undefined ? {} : { profile }) });
    if (!approved.ok) throw new Error(`配对失败 ${approved.status}`);
    const { token } = await approved.json() as { token: string }; await inbox.next("pairing.approved");
    socket.send(JSON.stringify({ type: "auth", device_id: id, token, protocol_version: "1.1.0", capabilities: ["device_profile", "presentation_tiers"] }));
    await inbox.next("auth.ok"); const sync = await inbox.next("sync");
    return { id, token, socket, inbox, sync };
  }
  async function reconnect(id: string, token: string) {
    const socket = new WebSocket(address.url.replace("http", "ws") + "/ws"); sockets.push(socket); const inbox = new Inbox(socket);
    await inbox.next("hello");
    socket.send(JSON.stringify({ type: "auth", device_id: id, token, protocol_version: "1.1.0", capabilities: ["device_profile", "presentation_tiers"] }));
    await inbox.next("auth.ok"); const sync = await inbox.next("sync");
    return { id, token, socket, inbox, sync };
  }
  return { url: address.url, gateway, request, pair, reconnect, close: async () => { try { await Promise.all(sockets.splice(0).map(closeFixtureSocket)); } finally { await gateway.stop(); rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } } };
}

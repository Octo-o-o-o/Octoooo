import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { Gateway } from "../../src/gateway.js";
import { parseCodexBarCost } from "../../src/consumption/codexbar.js";
import type { ConsumptionConfig } from "../../src/consumption/config.js";
import type { ConsumptionReader } from "../../src/consumption/service.js";
import { Inbox, owner, source } from "./r6-gateway.js";

export const consumptionConfig: ConsumptionConfig = { executable: "/synthetic/reader", sha256: "a".repeat(64),
  sourceRoots: [], rootsIdentity: "fixture", sourceEnvironment: { HOME: "/synthetic", CODEX_HOME: "/synthetic/codex", CLAUDE_CONFIG_DIR: "/synthetic/claude" },
  providers: ["codex", "claude"], sourceIdentity: "synthetic-dataset", timeZone: "UTC", intervalMs: 300000, timeoutMs: 1000, staleMs: 900000 };
export function costFixture(tool: string = "codex", now = Date.now()) {
  return parseCodexBarCost([{ provider: tool, source: "local", currencyCode: "USD", provenance: "listPriceEstimate",
    historyDays: 90, updatedAt: new Date(now).toISOString(),
    coverage: { priced: 1, unpriced: 1, unmetered: 0, estimated: 0 },
    daily: [{ date: new Date(now).toISOString().slice(0,10), inputTokens: 100, outputTokens: 10, cacheReadTokens: 50,
      cacheCreationTokens: 20, totalTokens: tool === "claude" ? 180 : 110, totalCost: 0.12 }],
  }], tool, "UTC", now);
}
export const consumptionReader: ConsumptionReader = { verify: async () => "fixture", identity: async () => "fixture",
  read: async (_config, tool) => costFixture(tool) };
export async function consumptionGateway(allowedOrigins: string[] = [], webRoot?: string) {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-consumption-"));
  const gateway = new Gateway({ host: "127.0.0.1", port: 0, databasePath: join(directory,"state.sqlite"),
    eventLogPath: join(directory,"events.jsonl"), providerInventoryPath: join(process.cwd(),"devices.yaml"),
    sourceToken: source, ownerToken: owner, pairingTtlMs:60000, maxBodyBytes:32768, callback:null, ntfy:null,
    consumption: consumptionConfig, allowedOrigins, ...(webRoot === undefined ? {} : { webRoot }) }, { consumptionReader });
  const { url } = await gateway.start(); const sockets: WebSocket[] = [];
  async function request(path: string, token = owner, id?: string, method = "GET", body?: unknown, modern = true) {
    return fetch(url+path, { method, headers: { Authorization: `Bearer ${token}`, "Content-Type":"application/json",
      "Octoooo-Protocol-Version":"1.1.0", ...(modern ? { "Octoooo-Consumption-Version":"1" } : {}),
      ...(id ? { "X-Octo-Device-Id":id } : {}) }, ...(body === undefined ? {} : { body:JSON.stringify(body) }) });
  }
  async function pair(id: string, options: { modern?: boolean; scopes?: string[]; profile?: Record<string,string> } = {}) {
    const modern = options.modern !== false;
    const caps = ["device_profile","presentation_tiers", ...(modern ? ["consumption_v1"] : [])];
    const socket = new WebSocket(url.replace("http","ws") + (modern ? "/ws?consumption=1" : "/ws"));
    sockets.push(socket); const inbox = new Inbox(socket); const hello = await inbox.next("hello");
    socket.send(JSON.stringify({type:"pair.request",device_id:id,label:id,protocol_version:"1.1.0",capabilities:caps}));
    const challenge = await inbox.next("pairing.required");
    const response = await request(`/v1/pairings/${challenge.code}/approve`,owner,undefined,"POST",{
      role:"surface",target:"web-surface",scopes:options.scopes ?? ["activity:view","quota:view","consumption:view"],
      profile:options.profile ?? {form_factor:"computer",occasion:"work",presentation_cap:"full",auth_class:"strong"},
    });
    if (!response.ok) return { id, token:"", socket, inbox, status:response.status, hello, auth: null };
    const {token} = await response.json() as {token:string}; await inbox.next("pairing.approved");
    socket.send(JSON.stringify({type:"auth",device_id:id,token,protocol_version:"1.1.0",capabilities:caps}));
    const auth = await inbox.next("auth.ok");
    return { id, token, socket, inbox, status:response.status, hello, auth };
  }
  return {url,gateway,request,pair,close:async()=>{for(const socket of sockets)socket.terminate();await gateway.stop();rmSync(directory,{recursive:true,force:true});}};
}

import { it, expect } from "vitest";
import { createServer } from "node:https";
import { request } from "node:http";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { HOST_PROTOCOL, HOST_ENCODING, type ExecutionTicket } from "@anyvia/contracts/host";
import { hostDigest, signTicket, verifyTicket } from "../protocol/src/host-ticket.js";
import { HostJournal } from "../apps/agent-host/src/journal.js";
import { HostModelBroker } from "../apps/agent-host/src/model-broker.js";
import { localTls } from "../scripts/multi-device-local-infra.js";

it("A17 broker forwards credentials only after durable handoff, binds scope, denies redirects and preserves the execution deadline after ticket expiry", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-model-broker-")); let now = 1000000, calls = 0, correctCredential = false;
  const secret = randomBytes(32).toString("hex"), tls = await localTls(directory), keys = generateKeyPairSync("ed25519");
  const upstream = createServer({ key: tls.key, cert: tls.cert }, (req, res) => { req.resume(); req.once("end", () => { calls++; correctCredential = req.headers["x-api-key"] === secret; if (req.url === "/v1/redirect") { res.writeHead(302, { location: "https://invalid.test/", "x-provider-secret": secret }); res.end(); } else { res.writeHead(200, { "content-type": "application/json", "x-provider-secret": secret }); res.end('{"ok":true}'); } }); });
  await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve)); const port = (upstream.address() as { port: number }).port;
  const binding = { protocol: HOST_PROTOCOL, encoding: HOST_ENCODING, tenant_id: "tenant-a", task_id: "task-a", attempt_id: "attempt-a", effect_id: "effect-a", origin: { kind: "agent_input" as const, id: "message-a", action_id: null }, operation: "append" as const, suboperation_index: "0", target: { target_kind: "native" as const, authority_id: "authority-a", authority_epoch: "1", authorization_scope: "agent_input:default:alice", authorization_revision: "1", node_id: "node-a", node_generation: "1", instance_id: "instance-a", connector_revision: "connector-a", checkout_id: "checkout-a", checkout_generation: "1", resource_fence: "1", native_session_id: "session-a", native_request_id: null }, authorization_refs: [{ id: "grant-a", scope: "agent_input:default:alice", revision: "1" }], depends_on: [], required_for_completion: true, payload_ref: "message-a", payload_digest: hostDigest({ text: "synthetic" }), execution_limits: { expires_at: now + 60000, resources: { cpu_millis: "1000", memory_bytes: "1048576", gpu_slots: "0", processes: "8", disk_bytes: "1048576", bandwidth_bytes: "1048576" } } };
  const original: ExecutionTicket = { ...binding, binding_digest: hostDigest(binding), issued_at: now, expires_at: now + 10000 };
  const ticket = verifyTicket(signTicket(original, "fixture-key", keys.privateKey), new Map([["fixture-key", keys.publicKey]]));
  const journal = new HostJournal(new Database(join(directory, "journal.sqlite")), { tenant: "tenant-a", node: "node-a" }); journal.receive(ticket, { text: "synthetic" }, "boot-test");
  const broker = new HostModelBroker({ tenant: "tenant-a", actor: "alice", spaces: ["default"], instance: "instance-a", checkout: "checkout-a", revision: "connector-a", origin: `https://127.0.0.1:${port}`, secret, authentication: "x-api-key", paths: ["/v1/messages", "/v1/redirect"], maxRequests: 3, maxRequestBytes: 4096, maxResponseBytes: 4096, ca: readFileSync(join(directory, "ca.crt")) }, value => { const entry = journal.get(value.effect_id); return entry?.phase === "handoff_intent" && hostDigest(entry.ticket) === hostDigest(value); }, () => now);
  const endpoint = await broker.start();
  const call = (path: string, token = broker.token) => new Promise<{ status: number; body: string; secretHeader: boolean }>((resolve, reject) => { const req = request(new URL(path, endpoint), { method: "POST", headers: { "x-api-key": token, "content-type": "application/json" } }, res => { let body = ""; res.on("data", bytes => { body += bytes; }); res.once("end", () => resolve({ status: res.statusCode!, body, secretHeader: Object.hasOwn(res.headers, "x-provider-secret") })); }); req.once("error", reject); req.end('{"model":"synthetic"}'); });
  try {
    expect(() => broker.activate(ticket)).toThrow("AUTH_REVOKED"); expect((await call("/v1/messages")).status).toBe(403); expect(calls).toBe(0);
    journal.handoff(ticket.effect_id, "boot-test"); broker.activate(ticket);
    expect((await call("/v1/messages", "0".repeat(64))).status).toBe(403); expect((await call("/v1/other")).status).toBe(403); expect(calls).toBe(0);
    const first = await call("/v1/messages"); expect(first.status).toBe(200); expect(first.secretHeader).toBe(false); expect(correctCredential).toBe(true); expect(first.body.includes(secret)).toBe(false);
    now += 10001; expect((await call("/v1/messages")).status).toBe(200);
    expect(() => broker.activate({ ...ticket, tenant_id: "tenant-b" })).toThrow("AUTH_REVOKED"); expect(() => broker.activate({ ...ticket, operation: "cancel" })).toThrow("AUTH_REVOKED");
    expect((await call("/v1/redirect")).status).toBe(403); expect(calls).toBe(3); expect((await call("/v1/messages")).status).toBe(502); expect(calls).toBe(3);
    now = ticket.execution_limits!.expires_at; expect((await call("/v1/messages")).status).toBe(403); expect(calls).toBe(3);
  } finally { await broker.close(); upstream.closeAllConnections(); await new Promise<void>(resolve => upstream.close(() => resolve())); journal.close(); rmSync(directory, { recursive: true, force: true }); }
}, 30000);

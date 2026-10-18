import { test, expect } from "vitest";
import { createServer } from "node:https";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { localTls } from "../scripts/multi-device-local-infra.js";
import { HostModelBroker } from "../apps/agent-host/src/model-broker.js";
import type { HostJournal } from "../apps/agent-host/src/journal.js";
import { hostDigest } from "../protocol/src/host-ticket.js";
import type { OpenCodeHostHttp } from "../apps/agent-host/src/opencode-http.js";
import { OpenCodeHostConnector } from "../apps/agent-host/src/opencode-connector.js";
import { openCodeTestBinary } from "./helpers/native-provider-binaries.js";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";

test.skipIf(process.platform !== "darwin" || process.arch !== "arm64")("official second-provider Host original create/append through protected Host broker and local TLS model fixture", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-opencode-broker-")), tls = await localTls(directory), vendorSecret = randomBytes(32).toString("hex");
  const paths: string[] = []; let calls = 0, credentialMatched = false; const model = createServer({ key: tls.key, cert: tls.cert }, (request, response) => {
    paths.push(request.url ?? ""); let bytes = 0; request.on("data", (chunk: Buffer) => { bytes += chunk.length; }); request.on("end", () => {
      if (new URL(request.url!, "http://localhost").pathname !== "/v1/messages" || request.method !== "POST" || bytes > 1048576) { response.writeHead(400); response.end(); return; } calls++; credentialMatched = request.headers["x-api-key"] === vendorSecret;
      response.writeHead(200, { "content-type": "text/event-stream" });
      const frames = [
        ["message_start", { type: "message_start", message: { id: "msg_controlled", type: "message", role: "assistant", content: [], model: "claude-haiku-4-5-20251001", stop_reason: null, stop_sequence: null, usage: { input_tokens: 2, output_tokens: 0 } } }],
        ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
        ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "SECOND PROVIDER LOCAL FIXTURE" } }],
        ["content_block_stop", { type: "content_block_stop", index: 0 }],
        ["message_delta", { type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } }],
        ["message_stop", { type: "message_stop" }]
      ]; for (const [event, data] of frames) response.write("event: " + event + "\ndata: " + JSON.stringify(data) + "\n\n"); response.end();
    });
  });
  await new Promise<void>(resolve => model.listen(0, "127.0.0.1", resolve)); const port = (model.address() as { port: number }).port;
  const journalReference: { current?: HostJournal } = {};
  const broker = new HostModelBroker({ tenant: "tenant-a", actor: "alice", spaces: ["default"], instance: "instance-a", checkout: "checkout-a", revision: "connector-1", origin: `https://127.0.0.1:${port}`, secret: vendorSecret, authentication: "x-api-key", paths: ["/v1/messages"], maxRequests: 4, maxRequestBytes: 1048576, maxResponseBytes: 1048576, ca: tls.ca }, ticket => { const entry = journalReference.current?.get(ticket.effect_id); return !!entry && entry.phase !== "received" && entry.phase !== "blocked" && !entry.terminal && hostDigest(entry.ticket) === hostDigest(ticket); }, () => fixtureTime);
  const endpoint = await broker.start();
  let connector: OpenCodeHostConnector | undefined;
  const f = await loopFixture(undefined, false, false, (temporary, f) => {
    const instance = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_instances WHERE id='instance-a'").get() as { data: string }).data); instance.provider = "opencode"; f.raw.prepare("UPDATE collaboration_instances SET data=? WHERE id='instance-a'").run(JSON.stringify(instance));
    const profile = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_profiles WHERE id='profile-a'").get() as { data: string }).data); profile.providers = ["opencode"]; f.raw.prepare("UPDATE collaboration_profiles SET data=? WHERE id='profile-a'").run(JSON.stringify(profile));
    const provider = join(temporary, "controlled-provider.json"); writeFileSync(provider, JSON.stringify({ model: "anthropic/claude-haiku-4-5-20251001", provider: { anthropic: { npm: "@ai-sdk/anthropic", options: { baseURL: "http://127.0.0.1:" + port + "/v1" }, models: { "claude-haiku-4-5-20251001": { limit: { context: 200000, output: 4096 } } } } } }), { mode: 0o600 });
    const binary = openCodeTestBinary(), cwd = join(temporary, "runtime", "workspace"); mkdirSync(cwd, { mode: 0o700 });
    return connector = new OpenCodeHostConnector({ provider: "opencode", executable: binary, executable_digest: "sha256:" + createHash("sha256").update(readFileSync(binary)).digest("hex"), cwd, runtime_home: join(temporary, "runtime"), instance_id: "instance-a", connector_revision: "connector-1", checkout_id: "checkout-a", control_scope: { tenant_id: "tenant-a", actor_id: "alice", space_ids: ["default"] }, model_target: { providerID: "anthropic", id: "claude-haiku-4-5-20251001", variant: "default" }, provider_configuration: provider, model_broker: { endpoint, token: broker.token, identity: hostDigest("isolated-broker-policy"), lease: broker } });
  });
  journalReference.current = f.journal;
  try {
    await (connector as unknown as { ready: Promise<OpenCodeHostHttp> }).ready;
    const task = await f.transactions.submitTask(fixtureScope(), submission("second-provider-" + randomUUID()));
    // Gateway completion is committed before the Host consumes its receipt ACK.
    // Keep both requirements inside the original deadline instead of racing ACK delivery.
    await expect.poll(async () => {
      const state = (await f.transactions.taskDetail(fixtureScope(), task.id)).task.state;
      return state === "failed" || (state === "completed" && f.journal.pendingReceipts().length === 0);
    }, { timeout: 30000, interval: 100 }).toBe(true);
    const detail = await f.transactions.taskDetail(fixtureScope(), task.id);
    if (detail.task.state === "failed") { const http = await (connector as unknown as { ready: Promise<OpenCodeHostHttp> }).ready; const history = await http.read("v2.session.history", { sessionID: detail.task.native_session_id!, after: "0", limit: "100" }); const failures = (history.value as { data: Array<{ type: string; data: { error?: unknown } }> }).data.filter(event => event.type === "session.next.step.failed").map(event => event.data.error); const endpoint = http as unknown as { port: number; authorization: string }; const probe = await fetch("http://127.0.0.1:" + endpoint.port + "/config", { headers: { authorization: endpoint.authorization } }); const config = await probe.json() as { model?: string; provider?: { anthropic?: { options?: { baseURL?: string } } } }; throw new Error("Controlled native fixture failure: " + JSON.stringify({ calls, paths, failures, configStatus: probe.status, configuredModel: config.model, modelEndpoint: config.provider?.anthropic?.options?.baseURL })); }
    expect(detail.task.state).toBe("completed");
    expect((await f.transactions.taskDetail(fixtureScope(), task.id)).result).toContain("SECOND PROVIDER LOCAL FIXTURE"); expect(calls).toBe(1); expect(credentialMatched).toBe(true);
    expect(readFileSync(join(f.temporary, "runtime", "opencode.json"), "utf8").includes(vendorSecret)).toBe(false);
    const effects = f.raw.prepare("SELECT operation FROM collaboration_effects").all() as Array<{ operation: string }>; expect(effects.map(row => row.operation).sort()).toEqual(["append", "create"]); expect(f.journal.pendingReceipts()).toEqual([]);
  } finally { await f.close(); await broker.close(); model.closeAllConnections(); await new Promise<void>(resolve => model.close(() => resolve())); rmSync(directory, { recursive: true, force: true }); }
}, 45000);

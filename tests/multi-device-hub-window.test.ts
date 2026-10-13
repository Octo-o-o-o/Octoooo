import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { HostFrameAssembler } from "@anyvia/contracts/host-frames";
import { performance } from "node:perf_hooks";
import type { ExecutionTicket, HostEnvelope, Receipt } from "@anyvia/contracts/host";
import { hostDigest } from "@anyvia/contracts/host-ticket";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";

test("unacknowledged TLS envelopes have a bounded wire window, then replay the same effect until a durable ACK", async () => {
  const f = await loopFixture(); await f.scheduler.stop(); await f.transport.stop();
  const ws = new WebSocket(`${f.origin.replace("https:", "wss:")}/v1/execution/host/ws`, { cert: readFileSync(join(f.temporary, "client.crt")), key: readFileSync(join(f.temporary, "client.key")), ca: readFileSync(join(f.temporary, "ca.crt")) });
  const assembler = new HostFrameAssembler(), frames: HostEnvelope[] = []; let epoch = "", firstAt = 0;
  ws.on("message", bytes => {
    const decoded = assembler.accept(Buffer.from(bytes.toString()), Date.now()) as Record<string, unknown> | null; if (!decoded) return;
    if (decoded.kind === "welcome") epoch = String(decoded.connection_epoch);
    else if (decoded.kind === "prepare") { const draft = decoded.draft as ExecutionTicket; ws.send(JSON.stringify({ kind: "prepare.result", request_id: decoded.request_id, connection_epoch: epoch, result: { attempt_id: draft.attempt_id, binding_digest: hostDigest(draft.target), prepared_at: fixtureTime } })); }
    else if (decoded.protocol === "anyvia.host/1" && ["execute", "gap"].includes(String(decoded.kind))) { if (!frames.length) firstAt = performance.now(); frames.push(decoded as unknown as HostEnvelope); }
  });
  try {
    await new Promise<void>((resolve, reject) => { ws.once("open", resolve); ws.once("error", reject); });
    ws.send(JSON.stringify({ protocol: "anyvia.host/1", node_id: "node-a", tenant_id: "tenant-a", node_generation: "1", boot_id: randomUUID(), host_version: "fixture", manifest_digest: hostDigest("manifest-a"), cursor: "0", stream_id: null, stream_generation: null }));
    await expect.poll(() => epoch, { timeout: 3000 }).not.toBe("");
    const task = await f.transactions.submitTask(fixtureScope(), submission("lost-wire-ack")); await f.transactions.reservePlacement(fixtureScope(), task.id, "wire-worker");
    const draft = await f.transactions.taskPreparation(fixtureScope(), task.id), ready = await f.server.requestPrepare("tenant-a", "node-a", draft);
    await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", ready);
    await expect.poll(() => frames.length, { timeout: 3000 }).toBe(1);
    for (let i = 0; i < 10; i++) f.server.wake("tenant-a", "node-a");
    await new Promise(resolve => setTimeout(resolve, 300)); expect(frames).toHaveLength(1);
    expect(f.raw.prepare("SELECT durable_ack FROM collaboration_deliveries").get()).toEqual({ durable_ack: 0 });
    const first = frames[0]!;
    const observations: Receipt[] = (["received", "handoff_intent", "native_accepted"] as const).map((phase, i) => ({ protocol: "anyvia.host/1", tenant_id: "tenant-a", node_id: "node-a", effect_id: first.effect_id, event_id: `window-create-${i}`, binding_digest: first.digest, journal_seq: String(i + 1), phase, outcome: null, native_session_id: "window-native-session", native_turn_id: null, native_request_id: null, cost: { state: "unknown", unit: "microusd", amount: null }, evidence_digest: hostDigest(phase), evidence: { continuity: false, all_writers_excluded: false, permanently_blocked: false, native_verified: phase === "native_accepted" } }));
    await f.transactions.applyNativeEvidence(fixtureScope(), observations, "node-a");
    const append = await f.transactions.taskPreparation(fixtureScope(), task.id), appendReady = await f.server.requestPrepare("tenant-a", "node-a", append);
    await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "append", appendReady);
    f.server.wake("tenant-a", "node-a");
    await expect.poll(() => frames.some(frame => frame.stream.seq === "2"), { timeout: 3000 }).toBe(true);
    await new Promise(resolve => setTimeout(resolve, Math.max(0, firstAt + 1020 - performance.now())));
    f.server.wake("tenant-a", "node-a");
    await expect.poll(() => frames.filter(frame => frame.stream.seq === "1").length, { timeout: 180, interval: 20 }).toBeGreaterThanOrEqual(2);
    expect(frames.find((frame, i) => i > 0 && frame.stream.seq === "1")).toEqual(first);
    // The newer slot cannot postpone retransmission of the earlier durable hole.
    ws.send(JSON.stringify({ kind: "ack", connection_epoch: epoch, seq: "2" }));
    await expect.poll(() => f.raw.prepare("SELECT durable_ack FROM collaboration_deliveries ORDER BY position").all(), { timeout: 3000 }).toEqual([{ durable_ack: 1 }, { durable_ack: 1 }]);
    const count = frames.length; await new Promise(resolve => setTimeout(resolve, 1400)); expect(frames).toHaveLength(count);
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 2 });
  } finally { ws.terminate(); await f.close(); }
}, 15000);

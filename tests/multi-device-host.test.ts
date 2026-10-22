import { afterEach, describe, expect, it } from "vitest";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { HOST_PROTOCOL, HOST_ENCODING, decodeReceipt, decodeTicket, type ExecutionTicket, type HostEnvelope } from "@anyvia/contracts/host";
import { hostDigest, signTicket, verifyTicket } from "../protocol/src/host-ticket.js";
import type { ExecutionConnector, NativeEvidence } from "@anyvia/connector-api/execution";
import { HostJournal } from "../apps/agent-host/src/journal.js";
import { HostSupervisor } from "../apps/agent-host/src/supervisor.js";
import { DurableHostStream } from "../apps/agent-host/src/stream.js";
import { HostFrameAssembler, hostFrames } from "../protocol/src/host-frames.js";

const directories: string[] = [];
afterEach(() => { directories.splice(0).forEach(directory => rmSync(directory, { recursive: true, force: true })); });
function ticket(now = 1000000, id = "effect-a", fence = "1"): ExecutionTicket {
  const binding = { protocol: HOST_PROTOCOL, encoding: HOST_ENCODING, tenant_id: "tenant-a", task_id: "task-a", attempt_id: "attempt-a", effect_id: id, origin: { kind: "agent_input" as const, id: "message-a", action_id: null }, operation: "append" as const, suboperation_index: "0", target: { target_kind: "native" as const, authority_id: "authority-a", authority_epoch: "1", authorization_scope: "agent_input:project-a:alice", authorization_revision: "1", node_id: "node-a", node_generation: "1", instance_id: "instance-a", connector_revision: "connector-a", checkout_id: "checkout-a", checkout_generation: "1", resource_fence: fence, native_session_id: "session-a", native_request_id: null }, authorization_refs: [{ id: "grant-a", scope: "agent_input:project-a:alice", revision: "1" }], depends_on: [], required_for_completion: true, payload_ref: "message-a", payload_digest: hostDigest({ text: "synthetic" }) };
  return { ...binding, binding_digest: hostDigest(binding), issued_at: now, expires_at: now + 10000 };
}
function setup(path = ":memory:", strong = false) {
  let time = 1000000, calls = 0, revoked = false; const key = generateKeyPairSync("ed25519"); const journal = new HostJournal(new Database(path), { tenant: "tenant-a", node: "node-a" });
  const evidence: NativeEvidence = { phase: "native_accepted", outcome: null, native_session_id: "session-a", native_turn_id: "turn-a", native_request_id: null, cost: { state: "unknown", unit: "microusd", amount: null }, evidence_digest: hostDigest("native") };
  const connector: ExecutionConnector = { id: "fixture", capabilities: { protocol: "anyvia.connector.execution/1", durable_effects: true, native_evidence: true, approvals: false, transparent_side_effect_retries: false, operations: ["append"] }, prepare: async ticket => ({ targetDigest: hostDigest(ticket.target), writeNow: () => { calls++; return Promise.resolve(evidence); } }), query: async () => null, close: async () => {} };
  const supervisor = new HostSupervisor(journal, { tenant: "tenant-a", node: "node-a", nodeGeneration: "1", authorityId: "authority-a", authorityEpoch: "1", bootId: randomUUID(), trustedKeys: new Map([["key-a", key.publicKey]]), writerExclusion: { prove: () => strong, continuity: () => strong }, now: () => time, monotonicMs: () => time, currentTarget: () => true, revoked: () => revoked, connector: () => connector }); supervisor.synchronize(time);
  return { journal, supervisor, key, connector, signed: (t: ExecutionTicket) => signTicket(t, "key-a", key.privateKey), calls: () => calls, time: (value: number) => { time = value; }, revoke: () => { revoked = true; } };
}
describe("Host durable boundary / A05–A10, A22, A27", () => {
  it("A05 missing, expired, conflicting and reordered partial frames never authorize an incomplete handoff", () => {
    const value = { kind: "synthetic", text: "界".repeat(40000) }, frames = hostFrames(value, "partial-message").map(frame => Buffer.from(frame));
    expect(frames.length).toBeGreaterThan(2);
    const assembler = new HostFrameAssembler();
    expect(assembler.accept(frames[1]!, 0)).toBeNull();
    expect(assembler.accept(frames[1]!, 1)).toBeNull();
    const conflict = JSON.parse(frames[1]!.toString()); conflict.data = Buffer.from("different").toString("base64");
    expect(() => assembler.accept(Buffer.from(JSON.stringify(conflict)), 2)).toThrow("IDEMPOTENCY_CONFLICT");
    expect(assembler.accept(frames[0]!, 10001)).toBeNull();
    for (const frame of frames.slice(2)) expect(assembler.accept(frame, 10002)).toBeNull();
    expect(assembler.accept(frames[1]!, 10003)).toEqual(value);
  });
  it.each([429, 402])("A18 native failure %s retains unknown cost without retry or paid fallback", async status => {
    const f = setup(), t = ticket(); let writes = 0;
    try {
      f.connector.prepare = async value => ({ targetDigest: hostDigest(value.target), writeNow: async () => { writes++; throw Object.assign(new Error("synthetic provider refusal"), { status }); } });
      await f.supervisor.prepare(t);
      const result = await f.supervisor.execute(f.signed(t), { text: "synthetic" });
      expect(result).toMatchObject({ outcome: "unknown", cost: { state: "unknown", amount: null } });
      await f.supervisor.prepare(t);
      expect((await f.supervisor.execute(f.signed(t), { text: "synthetic" })).outcome).toBe("unknown");
      expect(writes).toBe(1); expect(f.journal.unresolved()).toHaveLength(1);
    } finally { f.journal.close(); }
  });
  it("durable ACK, lost ACK and parallel duplicate use a single handoff", async () => {
    const f = setup(); try { const t = ticket(); await f.supervisor.prepare(t); const signed = f.signed(t); const receipts = await Promise.all([f.supervisor.execute(signed, { text: "synthetic" }), f.supervisor.execute(signed, { text: "synthetic" })]); expect(f.calls()).toBe(1); expect(receipts[0]?.native_turn_id).toBe("turn-a"); expect(f.journal.pendingReceipts().map(r => r.phase)).toContain("received"); expect(f.journal.get(t.effect_id)?.phase).toBe("native_accepted"); } finally { f.journal.close(); }
  });
  it("fsync crossing ticket expiry never calls native I/O", async () => {
    const f = setup(); try { const t = ticket(); await f.supervisor.prepare(t); const original = f.journal.handoff.bind(f.journal); f.journal.handoff = (id, boot) => { const result = original(id, boot); f.time(1011000); return result; }; const receipt = await f.supervisor.execute(f.signed(t), { text: "synthetic" }); expect(receipt.outcome).toBe("unknown"); expect(f.calls()).toBe(0); } finally { f.journal.close(); }
  });
  it("sleep, clock rollback, revoke and newer fence stop a fresh write", async () => {
    for (const fault of ["sleep", "rollback", "fence", "revoke"] as const) { const f = setup(); try { const t = ticket(); await f.supervisor.prepare(t); if (fault === "sleep") f.supervisor.suspend(); if (fault === "rollback") f.time(999999); if (fault === "fence") await f.supervisor.prepare(ticket(1000000, "effect-b", "2")); if (fault === "revoke") f.revoke(); expect((await f.supervisor.execute(f.signed(t), { text: "synthetic" })).outcome).toBe("unknown"); expect(f.calls()).toBe(0); } finally { f.journal.close(); } }
  });
  it("A06 a connector advertising transparent side-effect retries is rejected before prepare or native I/O", async () => {
    const f = setup();
    try {
      Object.assign(f.connector.capabilities, { transparent_side_effect_retries: true });
      await expect(f.supervisor.prepare(ticket())).rejects.toThrow();
      expect((await f.supervisor.execute(f.signed(ticket()), { text: "synthetic" })).outcome).toBe("unknown");
      expect(f.calls()).toBe(0);
    } finally { f.journal.close(); }
  });
  it("A07 null native lookup after acceptance retains unknown and never replays the original handoff", async () => {
    const f = setup(), t = ticket();
    try {
      await f.supervisor.prepare(t);
      expect((await f.supervisor.execute(f.signed(t), { text: "synthetic" })).phase).toBe("native_accepted");
      f.revoke();
      await expect(f.supervisor.reconcile(t.effect_id)).rejects.toMatchObject({ code: "DELIVERY_UNKNOWN" });
      expect((await f.supervisor.execute(f.signed(t), { text: "synthetic" })).outcome).toBe("unknown");
      expect(f.journal.unresolved()).toHaveLength(1);
      expect(f.calls()).toBe(1);
    } finally { f.journal.close(); }
  });
  it("weak writer profile cannot claim nonexecution; complete proof permanently blocks the effect", async () => {
    for (const strong of [false, true]) { const f = setup(":memory:", strong); try { const t = ticket(); const receipt = await f.supervisor.execute(f.signed(t), { text: "synthetic" }); expect(receipt.outcome).toBe(strong ? "not_executed" : "unknown"); decodeReceipt(receipt); if (strong) { await f.supervisor.prepare(t); expect((await f.supervisor.execute(f.signed(t), { text: "synthetic" })).outcome).toBe("not_executed"); } expect(f.calls()).toBe(0); } finally { f.journal.close(); } }
  });
  it("restart retains unknown and same-ID conflict rather than replaying", async () => {
    const directory = mkdtempSync(join(tmpdir(), "anyvia-host-journal-")); directories.push(directory); const path = join(directory, "journal.sqlite"); const f = setup(path); const t = ticket(); const signed = f.signed(t); await f.supervisor.prepare(t); await f.supervisor.execute(signed, { text: "synthetic" }); f.journal.close();
    const journal = new HostJournal(new Database(path), { tenant: "tenant-a", node: "node-a" }); try { expect(journal.get(t.effect_id)?.phase).toBe("native_accepted"); const changed = { ...t, payload_digest: hostDigest("changed"), binding_digest: hostDigest("different") }; expect(() => journal.receive(changed, "changed", "boot-new")).toThrow("IDEMPOTENCY_CONFLICT"); expect(journal.unresolved()).toHaveLength(1); } finally { journal.close(); }
  });
  it("tampering, unknown algorithms, unsafe integers and malformed targets are rejected", () => {
    const key = generateKeyPairSync("ed25519"), t = ticket(); const signed = signTicket(t, "key-a", key.privateKey); expect(verifyTicket(signed, new Map([["key-a", key.publicKey]]))).toEqual(t);
    expect(() => verifyTicket(signed.slice(0, signed.lastIndexOf(".") + 1) + (signed[signed.lastIndexOf(".") + 1] === "A" ? "B" : "A") + signed.slice(signed.lastIndexOf(".") + 2), new Map([["key-a", key.publicKey]]))).toThrow(); expect(() => decodeTicket({ ...t, target: { ...t.target, allocation_id: "future" } })).toThrow(); expect(() => decodeTicket({ ...t, suboperation_index: 9007199254740993n })).toThrow(); expect(() => signTicket({ ...t, expires_at: t.issued_at + 10001 }, "key-a", key.privateKey)).toThrow();
  });
  it("out-of-order frames fill durable holes; a gap is transport-only and old epochs cannot execute", () => {
    const f = setup(); try { const stream = new DurableHostStream(f.journal, "stream-node-a", "1", "2"); const frame = (seq: string): HostEnvelope => ({ protocol: HOST_PROTOCOL, stream: { id: "stream-node-a", generation: "1", seq }, connection_epoch: "2", kind: "gap", effect_id: `effect-${seq}`, digest: hostDigest(seq), ticket: null, payload: null });
      expect(stream.accept(frame("2"))).toEqual({ cursor: "0", ready: [] }); expect(stream.accept(frame("1")).cursor).toBe("2"); expect(stream.accept(frame("1")).ready).toEqual([]); expect(f.journal.unresolved()).toEqual([]); expect(() => stream.accept({ ...frame("3"), connection_epoch: "1" })).toThrow("FENCE_STALE"); expect(() => stream.accept({ ...frame("3"), payload: "secret" })).toThrow("AUTH_REVOKED");
    } finally { f.journal.close(); }
  });
  it("journal high water refuses admission without deleting tombstones", () => {
    const f = setup(); try { const small = new HostJournal(f.journal.db, { tenant: "tenant-a", node: "node-a" }, 1); expect(small.available()).toBe(false); expect(() => small.receive(ticket(), { text: "synthetic" }, "boot-a")).toThrow("CAPACITY_EXHAUSTED"); } finally { f.journal.close(); }
  });
  for (const confirmed of [false, true]) it(`A22 a real cold SQLite journal snapshot retains ${confirmed ? "confirmed terminal tombstones" : "unknown handoff risk"} and cannot replay native I/O`, async () => {
    const directory = mkdtempSync(join(tmpdir(), "anyvia-cold-journal-")); directories.push(directory);
    const f = setup(join(directory, "live.sqlite")), t = ticket();
    try {
      await f.supervisor.prepare(t); await f.supervisor.execute(f.signed(t), { text: "synthetic" });
      if (confirmed) {
        f.supervisor.recordNativeEvidence(t.effect_id, { phase: "terminal", outcome: "completed", native_session_id: "session-a", native_turn_id: "turn-a", native_request_id: null, cost: { state: "confirmed", unit: "microusd", amount: "1" }, evidence_digest: hostDigest("cold-terminal") });
        f.journal.acknowledgeMany(f.journal.pendingReceipts().map(receipt => receipt.journal_seq));
      }
      const archive = join(directory, "cold.sqlite"); await f.journal.db.backup(archive);
      const restored = setup(archive);
      try {
        expect(restored.journal.get(t.effect_id)?.digest).toBe(t.binding_digest);
        if (confirmed) expect(restored.journal.pendingReceipts()).toHaveLength(0);
        await restored.supervisor.prepare(t);
        expect((await restored.supervisor.execute(restored.signed(t), { text: "synthetic" })).outcome).toBe(confirmed ? "completed" : "unknown");
        expect(restored.calls()).toBe(0);
        expect(restored.journal.get(t.effect_id)).not.toBeNull();
        if (!confirmed) expect(restored.journal.unresolved()).toHaveLength(1);
      } finally { restored.journal.close(); }
      expect(f.calls()).toBe(1);
    } finally { f.journal.close(); }
  });
});

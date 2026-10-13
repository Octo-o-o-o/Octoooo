import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { HOST_PROTOCOL, decodeTicket, canonicalHost, type Receipt } from "@anyvia/contracts/host";
import { schemaValidatorFor } from "../protocol/src/schema-runtime.js";
import { verifyTicket } from "../protocol/src/host-ticket.js";
import { executionFixture, fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";
import { hostDigest } from "../protocol/src/host-ticket.js";
import { ScopedPayloadEncryption, ScopedKeyring } from "../apps/gateway/src/adapters/scoped-vault.js";

it("published ticket schema and runtime preserve old tickets; business resource/deadline bounds are inside the original signed binding", async () => {
  const f = await executionFixture(); try {
    const input = submission("signed-business-limits"), task = await f.transactions.submitTask(fixtureScope(), input), placement = await f.transactions.reservePlacement(fixtureScope(), task.id, "worker-limits", [], undefined, true), draft = placement.preparation!;
    const authorized = await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, draft.operation, { attempt_id: draft.attempt_id!, binding_digest: hostDigest(draft.target), prepared_at: fixtureTime });
    const ticket = verifyTicket(authorized.ticket, new Map([["key-a", f.signing.publicKey]])), validate = schemaValidatorFor("urn:octoooo:schema:host:ticket:1");
    expect(validate(ticket)).toBe(true); expect(ticket.execution_limits?.resources).toEqual(input.resources); expect(ticket.execution_limits?.expires_at).toBe(input.deadline); expect(ticket.expires_at - ticket.issued_at).toBe(10000);
    const legacy = { ...ticket }; delete legacy.execution_limits; expect(validate(legacy)).toBe(true); expect(decodeTicket(legacy)).toEqual(legacy);
    for (const resources of [{ ...input.resources, memory_bytes: "-1" }, { ...input.resources, extra: "1" }]) { const invalid = { ...ticket, execution_limits: { ...ticket.execution_limits!, resources } }; expect(validate(invalid)).toBe(false); expect(() => decodeTicket(invalid)).toThrow(); }
    expect(() => decodeTicket({ ...ticket, execution_limits: { ...ticket.execution_limits!, expires_at: ticket.expires_at - 1 } })).toThrow();
    const [header, , signature] = authorized.ticket.split("."); const altered = { ...ticket, execution_limits: { ...ticket.execution_limits!, resources: { ...input.resources, memory_bytes: "1099511627776" } } }; expect(() => verifyTicket(`${header}.${Buffer.from(canonicalHost(altered)).toString("base64url")}.${signature}`, new Map([["key-a", f.signing.publicKey]]))).toThrow("AUTH_REVOKED");
  } finally { await f.close(); }
});

it("A08 a reservation draft creates no effect and cannot bypass a later grant revocation", async () => {
  const f = await executionFixture(), scope = fixtureScope();
  try {
    const task = await f.transactions.submitTask(scope, submission("atomic-prepare"));
    const placed = await f.transactions.reservePlacement(scope, task.id, "draft-worker", [], undefined, true);
    expect(placed.preparation).toEqual(await f.transactions.taskPreparation(scope, task.id));
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
    const grant = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_grants WHERE tenant_id=? AND id='grant-a'").get(scope.tenant) as { data: string }).data);
    await f.transactions.revokeAccess(scope, "grant-a", grant.revision);
    await expect(f.transactions.authorizeAndRecordDelivery(scope, task.id, placed.preparation!.operation, { attempt_id: placed.preparation!.attempt_id!, binding_digest: hostDigest(placed.preparation!.target), prepared_at: fixtureTime })).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
  } finally { await f.close(); }
});

it("A17 an enforced runtime cannot reserve a task whose declared limits cannot contain that runtime; rejection creates no effect or risk reservation", async () => {
  const f = await executionFixture(); try {
    const limits = { cpu_millis: "500", memory_bytes: "134217728", gpu_slots: "0", processes: "32", disk_bytes: "8388608", bandwidth_bytes: "0" };
    await f.database.transact(fixtureScope(), { reads: [{ name: "instance", table: "instances", where: { id: "instance-a" } }], apply: rows => ({ result: undefined, writes: [{ table: "instances", expectedRevision: "1", value: { ...rows.get("instance")![0]!, revision: "2", resource_enforcement: { format: "anyvia.runtime.resource-enforcement/1", profile: "linux-uid-cgroup-landlock", limits, launcher_digest: hostDigest("launcher"), network: "none" } } }] }) });
    const task = await f.transactions.submitTask(fixtureScope(), submission("runtime-small")); const result = await f.transactions.reservePlacement(fixtureScope(), task.id, "bounded-worker"); expect(result.state).toBe("waiting_placement");
    const row = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(task.id) as { data: string }).data); expect(row.exclusions["node-a"]).toBe("RUNTIME_RESOURCE_BOUND_UNSUPPORTED"); expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 }); expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_attempts").get()).toEqual({ n: 0 }); expect(JSON.parse((f.raw.prepare("SELECT data FROM collaboration_budgets WHERE id='budget-a'").get() as { data: string }).data).calls_reserved).toBe("0");
    const supported = await f.transactions.submitTask(fixtureScope(), { ...submission("runtime-fit"), resources: limits }); const placed = await f.transactions.reservePlacement(fixtureScope(), supported.id, "bounded-worker", [], undefined, true); expect(placed.state).toBe("reserved");
    await f.database.transact(fixtureScope(), { reads: [{ name: "instance", table: "instances", where: { id: "instance-a" } }], apply: rows => ({ result: undefined, writes: [{ table: "instances", expectedRevision: "2", value: { ...rows.get("instance")![0]!, revision: "3", resource_enforcement: { format: "anyvia.runtime.resource-enforcement/1", profile: "linux-uid-cgroup-landlock", limits: { ...limits, processes: "33" }, launcher_digest: hostDigest("launcher"), network: "none" } } }] }) });
    const draft = placed.preparation!; await expect(f.transactions.authorizeAndRecordDelivery(fixtureScope(), supported.id, draft.operation, { attempt_id: draft.attempt_id!, binding_digest: hostDigest(draft.target), prepared_at: fixtureTime })).rejects.toMatchObject({ code: "CAPABILITY_UNVERIFIED" }); expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
  } finally { await f.close(); }
});

describe("complete execution transactions", () => {
  it("commits one original identity; rejects different values and cross-tenant references", async () => {
    const f = await executionFixture(); try {
      const a = await f.transactions.submitTask(fixtureScope(), submission()); expect(await f.transactions.submitTask(fixtureScope(), submission())).toEqual(a);
      await expect(f.transactions.submitTask(fixtureScope(), { ...submission(), text: "changed" })).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
      await expect(f.transactions.submitTask(fixtureScope("tenant-b"), submission())).rejects.toMatchObject({ code: "TENANT_MISMATCH" });
      expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_agent_messages").get()).toEqual({ n: 1 });
      expect(JSON.stringify(f.raw.prepare("SELECT data FROM collaboration_tasks").all())).not.toContain("synthetic prompt");
    } finally { await f.close(); }
  });
  it("reserves capacity once under concurrent scheduler calls and keeps create distinct from append", async () => {
    const f = await executionFixture(); try {
      const task = await f.transactions.submitTask(fixtureScope(), submission());
      await Promise.all([f.transactions.reservePlacement(fixtureScope(), task.id, "worker-a"), f.transactions.reservePlacement(fixtureScope(), task.id, "worker-b")]);
      expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_attempts").get()).toEqual({ n: 1 });
      const b = await f.transactions.nativeBinding(fixtureScope(), task.id); const placed = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(task.id) as { data: string }).data);
      const create = await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", { attempt_id: placed.attempt_id, binding_digest: hostDigest(b), prepared_at: fixtureTime });
      await expect(f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", { attempt_id: placed.attempt_id, binding_digest: hostDigest(b), prepared_at: fixtureTime })).rejects.toBeDefined();
      const effect = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_effects WHERE id=?").get(create.effect_id) as { data: string }).data);
      const receipt: Receipt = { protocol: HOST_PROTOCOL, tenant_id: "tenant-a", node_id: "node-a", effect_id: create.effect_id, event_id: "event-create", binding_digest: effect.binding_digest, journal_seq: "1", phase: "native_accepted", outcome: null, native_session_id: "native-1", native_turn_id: null, native_request_id: null, cost: { state: "unknown", unit: "microusd", amount: null }, evidence_digest: hostDigest("create-proof"), evidence: { continuity: false, all_writers_excluded: false, permanently_blocked: false, native_verified: true } };
      const observations: Receipt[] = [{ ...receipt, event_id: "event-received", journal_seq: "1", phase: "received", evidence: { ...receipt.evidence, native_verified: false } }, { ...receipt, event_id: "event-intent", journal_seq: "2", phase: "handoff_intent", evidence: { ...receipt.evidence, native_verified: false } }, { ...receipt, journal_seq: "3" }];
      const created = await f.transactions.applyNativeEvidence(fixtureScope(), observations, "node-a"); expect(created.state).toBe("session_created"); expect(created.native_session_id).toBe("native-1"); expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_receipts").get()).toEqual({ n: 3 });
      const staleResume = await f.transactions.taskPreparation(fixtureScope(), task.id, "resume"); await expect(f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "resume", { attempt_id: staleResume.attempt_id!, binding_digest: hostDigest(staleResume.target), prepared_at: fixtureTime })).rejects.toMatchObject({ code: "TARGET_CHANGED" });
      expect(await f.transactions.applyNativeEvidence(fixtureScope(), observations, "node-a")).toEqual(created);
      await expect(f.transactions.applyNativeEvidence(fixtureScope(), [{ ...observations[0]!, effect_id: "another-effect" }, receipt], "node-a")).rejects.toMatchObject({ code: "TARGET_CHANGED" });
      await expect(f.transactions.applyNativeEvidence(fixtureScope(), [{ ...receipt, event_id: "illegal-transition" }, receipt], "node-a")).rejects.toMatchObject({ code: "INVALID_REQUEST" });
      const message = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_agent_messages").get() as { data: string }).data); expect(message.state).toBe("queued");
      const appendTarget = await f.transactions.nativeBinding(fixtureScope(), task.id);
      const append = await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "append", { attempt_id: placed.attempt_id, binding_digest: hostDigest(appendTarget), prepared_at: fixtureTime }); expect(append.effect_id).not.toBe(create.effect_id);
      const appended = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_agent_messages").get() as { data: string }).data); expect(appended.state).toBe("dispatching");
    } finally { await f.close(); }
  });
  it("rolls back origin, audit and stream together; rejects thenable SQLite callbacks", async () => {
    const f = await executionFixture(); try {
      f.raw.exec("CREATE TRIGGER fail_audit BEFORE INSERT ON collaboration_audit BEGIN SELECT RAISE(ABORT,'injected'); END;");
      await expect(f.transactions.submitTask(fixtureScope(), submission())).rejects.toThrow("injected");
      for (const table of ["tasks", "agent_messages", "events", "streams"]) expect(f.raw.prepare(`SELECT count(*) AS n FROM collaboration_${table}`).get()).toEqual({ n: 0 });
      await expect(f.database.transact(fixtureScope(), { reads: [], apply: (async () => ({ result: 1, writes: [] })) as never })).rejects.toMatchObject({ code: "INVALID_REQUEST" });
    } finally { await f.close(); }
  });
  it("holds unknown resource and billing reservations; rejects unenforceable cost caps", async () => {
    const f = await executionFixture(); try {
      await expect(f.transactions.submitTask(fixtureScope(), { ...submission(), hard_cost_cap: true })).rejects.toMatchObject({ code: "BUDGET_UNENFORCEABLE" });
      const task = await f.transactions.submitTask(fixtureScope(), submission()); await f.transactions.reservePlacement(fixtureScope(), task.id, "worker-a");
      const budget = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_budgets").get() as { data: string }).data); expect(budget.cost_reserved_micros).toBe("1000");
      const binding = await f.transactions.nativeBinding(fixtureScope(), task.id); const placed = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(task.id) as { data: string }).data);
      await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", { attempt_id: placed.attempt_id, binding_digest: hostDigest(binding), prepared_at: fixtureTime });
      await f.transactions.cancelTask(fixtureScope(), task.id); const after = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_budgets").get() as { data: string }).data); expect(after).toEqual(budget);
      expect((await f.transactions.listTasks(fixtureScope()))[0]?.reason).toBe("native_stop_not_confirmed");
    } finally { await f.close(); }
  });
  it("cannot relabel ciphertext, unlock another vault or confuse null with absent fields", () => {
    const keyring = new ScopedKeyring(); keyring.unlock({ id: "key-1", tenant: "a", owner: "alice", vault: "private:alice", authorizationGeneration: "1", key: randomBytes(32) });
    const encryption = new ScopedPayloadEncryption(keyring); const scope = { tenant: "a", owner: "alice", vault: "private:alice", object: "object-a", revision: "1" };
    const envelope = encryption.seal(scope, { parameter: null }); expect(encryption.open(scope, envelope)).toEqual({ parameter: null });
    expect(() => encryption.open({ ...scope, owner: "bob" }, envelope)).toThrow(); expect(() => encryption.open({ ...scope, revision: "2" }, envelope)).toThrow();
    expect(hostDigest({ x: null })).not.toBe(hostDigest({})); expect(() => hostDigest({ x: undefined })).toThrow(); keyring.close();
  });
});

 it("A08 scheduler claim lives in the original attempt; other workers wait, expiry changes no effect identity", async () => {
  const f = await executionFixture(); try {
    const scope = fixtureScope(), task = await f.transactions.submitTask(scope, submission("claimed-task"));
    await f.transactions.reservePlacement(scope, task.id, "claim-worker-a");
    await expect(f.transactions.taskPreparation(scope, task.id, undefined, "claim-worker-a", "999999")).rejects.toMatchObject({ code: "TARGET_CHANGED" });
    await expect(f.transactions.taskPreparation(scope, task.id, undefined, "claim-worker-b")).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    const first = await f.transactions.taskPreparation(scope, task.id, undefined, "claim-worker-a");
    const takeover = await f.transactions.taskPreparation({ ...scope, observedAt: scope.observedAt + 15001 }, task.id, undefined, "claim-worker-b");
    expect(takeover.attempt_id).toBe(first.attempt_id); expect(takeover.target).toEqual(first.target);
    expect((f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get() as { n: number }).n).toBe(0);
  } finally { await f.close(); }
});

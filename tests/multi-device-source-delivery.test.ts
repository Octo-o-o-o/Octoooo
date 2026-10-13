import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { executionFixture, fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";
import { ExecutionSources } from "../apps/gateway/src/modules/execution/application/sources.js";
import { ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import { HostDeliveryReader } from "../apps/gateway/src/adapters/host-transport/delivery.js";
import { hostDigest } from "../protocol/src/host-ticket.js";

it("A10/A15/A28 explicitly supplied source remains encrypted and withdrawal replaces a committed payload with a non-execution gap", async () => {
  const f = await executionFixture();
  try {
    const encryption = new ScopedPayloadEncryption(f.keys), sources = new ExecutionSources(f.database, encryption), text = "private synthetic source text", input = { id: "source-a", space_id: "default", name: "Explicit source", text, readers: ["alice"], recipients: ["alice"], trust_domains: ["local-a"] };
    const source = await sources.create(fixtureScope(), input); expect(await sources.create(fixtureScope(), input)).toEqual(source);
    const data = (f.raw.prepare("SELECT data FROM collaboration_sources").get() as { data: string }).data; expect(data).not.toContain(text); expect((await sources.list(fixtureScope()))[0]).not.toHaveProperty("payload");
    const task = await f.transactions.submitTask(fixtureScope(), { ...submission(), source_refs: [source] }); await f.transactions.reservePlacement(fixtureScope(), task.id, "worker");
    const stored = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(task.id) as { data: string }).data);
    await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", { attempt_id: stored.attempt_id, binding_digest: hostDigest(await f.transactions.nativeBinding(fixtureScope(), task.id)), prepared_at: fixtureTime });
    const stream = f.raw.prepare("SELECT id FROM collaboration_streams WHERE direction='down'").get() as { id: string }, reader = new HostDeliveryReader(f.database, encryption), scope = { ...fixtureScope(), actor: "node-a", device: null, service: true };
    expect((await reader.poll(scope, "node-a", "0", stream.id, "0"))[0]!.payload).toMatchObject({ text: expect.stringContaining(text) });
    await sources.consent(fixtureScope(), source.id, source.revision, { readers: ["alice"], recipients: ["alice"], trust_domains: [] });
    const frame = (await reader.poll(scope, "node-a", "0", stream.id, "0"))[0]!; expect(frame.kind).toBe("gap"); expect(frame.payload).toBeNull(); expect(frame.ticket).toBeNull();
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_receipts").get()).toEqual({ n: 0 });
    expect(createHash("sha256").update(data).digest("hex")).toHaveLength(64);
  } finally { await f.close(); }
});

it("A30 original task transaction rechecks a session that was revoked after transport authentication", async () => {
  const f = await executionFixture(); try {
    const scope = { ...fixtureScope(), session: { id: "fixture-session", generation: "1" } };
    await f.transactions.submitTask(scope, submission());
    await f.database.transact(fixtureScope(), { reads: [{ name: "session", table: "auth_sessions", where: { id: "fixture-session" } }], apply: rows => ({ result: undefined, writes: [{ table: "auth_sessions", expectedRevision: "1", value: { ...rows.get("session")![0]!, revision: "2", state: "revoked" } }] }) });
    await expect(f.transactions.submitTask(scope, submission("revoked"))).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_tasks").get()).toEqual({ n: 1 });
  } finally { await f.close(); }
});

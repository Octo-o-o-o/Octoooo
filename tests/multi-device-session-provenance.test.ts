import { expect, test } from "vitest";
import { hostDigest } from "../protocol/src/host-ticket.js";
import { CollaborationService } from "../apps/gateway/src/modules/execution/application/collaboration.js";
import { ExecutionSources } from "../apps/gateway/src/modules/execution/application/sources.js";
import { ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import { executionFixture, fixtureScope, submission } from "./multi-device-fixture.js";

test("session-wide provenance prevents private continuation behind an existing append controller and later disclosure through an older turn", async () => {
  const f = await executionFixture();
  try {
    const root = await f.transactions.submitTask(fixtureScope(), submission());
    await f.database.transact(fixtureScope(), { reads: [{ name: "root", table: "tasks", where: { id: root.id } }], apply: rows => { const old = rows.get("root")![0]!; return { result: undefined, writes: [{ table: "tasks", expectedRevision: old.revision, value: { ...old, revision: "2", state: "completed", native_session_id: "synthetic-shared-native", node_id: "node-a", instance_id: "instance-a", checkout_id: "checkout-a" } }] }; } });
    const sharing = new CollaborationService(f.database, hostDigest, { append: async () => { throw new Error("Not used"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) });
    const share = await sharing.share(fixtureScope(), root.id, "bob", true, false, true);
    await expect(f.transactions.submitTask(fixtureScope(), { ...submission("private-text"), session_id: root.id })).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    await new ExecutionSources(f.database, new ScopedPayloadEncryption(f.keys)).create(fixtureScope(), { id: "later-private", space_id: "default", name: "Later private", text: "private synthetic context", readers: ["alice"], recipients: ["alice"], trust_domains: ["local-a"] });
    const continuation = { ...submission("private-source-continuation"), session_id: root.id, source_refs: [{ id: "later-private", revision: "1" }] };
    await expect(f.transactions.submitTask(fixtureScope(), { ...continuation, recipients: ["alice", "bob"] })).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    await sharing.revokeShare(fixtureScope(), share.id); await f.transactions.submitTask(fixtureScope(), continuation);
    await expect(sharing.share(fixtureScope(), root.id, "bob", true, false, true)).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    const stored = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(root.id) as { data: string }).data); expect(stored.session_source_refs).toEqual([{ id: "later-private", revision: "1" }]);
  } finally { await f.close(); }
});

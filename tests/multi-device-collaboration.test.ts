import { ExecutionSources } from "../apps/gateway/src/modules/execution/application/sources.js";
import { ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import { describe, expect, it } from "vitest";
import { hostDigest } from "../protocol/src/host-ticket.js";
import { CollaborationService } from "../apps/gateway/src/modules/execution/application/collaboration.js";
import { ArtifactService } from "../apps/gateway/src/modules/execution/application/artifacts.js";
import { executionFixture, fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";
import { ExecutionSnapshotAssembler } from "../packages/client/src/execution.js";
import type { NativeApproval, TaskProjection } from "@anyvia/contracts/host";
import { projection } from "../apps/gateway/src/modules/execution/application/transactions.js";
import { loadProjection } from "../apps/web/src/execution/projection.js";

it("A13.A31 one authorized workspace view matches the original reads, removes private payloads and refuses a different member", async () => {
  const f = await executionFixture(); try {
    const sources = new ExecutionSources(f.database, new ScopedPayloadEncryption(f.keys));
    await sources.create(fixtureScope(), { id: "workspace-private-source", space_id: "default", name: "Synthetic private source", text: "Synthetic private body", readers: ["alice"], recipients: ["alice"], trust_domains: ["local-a"] });
    const original = { directory: await f.transactions.directory(fixtureScope()), approvals: await f.transactions.approvals(fixtureScope()), sources: await sources.list(fixtureScope()) };
    const view = await f.transactions.workspaceView(fixtureScope()); expect(view).toEqual(original);
    expect(JSON.stringify(view)).not.toContain("enrollment_key"); expect(JSON.stringify(view)).not.toContain("local_root_ref"); expect(JSON.stringify(view)).not.toContain("Synthetic private body"); expect(JSON.stringify(view)).not.toContain("request_digest");
    expect((await f.transactions.workspaceView({ ...fixtureScope("tenant-a", "bob"), device: null })).sources).toEqual([]);
    const collaboration = new CollaborationService(f.database, hostDigest, { append: async () => { throw new Error("not used"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) });
    const snapshot = await collaboration.snapshot(fixtureScope(), row => projection(row, "alice")), page = await collaboration.snapshotPage(fixtureScope(), snapshot.snapshot_id, 0);
    const cursor = { stream: page.stream_id, generation: page.authorization_generation, cursor: page.base_seq };
    await f.transactions.submitTask(fixtureScope(), submission("combined-view-delta"));
    const next = await f.transactions.workspaceView(fixtureScope(), cursor);
    expect(next.delta).toEqual(await collaboration.delta(fixtureScope(), cursor.stream, cursor.generation, cursor.cursor));
    expect({ directory: next.directory, approvals: next.approvals, sources: next.sources }).toEqual(original);
    const taskView = await f.transactions.workspaceView(fixtureScope(), cursor, true);
    expect(taskView.directory).toEqual({ nodes: [], instances: [], checkouts: [], profiles: original.directory.profiles });
    expect(taskView.sources).toEqual(original.sources); expect(taskView.approvals).toEqual(original.approvals); expect(taskView.delta).toEqual(next.delta);
    await expect(f.transactions.workspaceView({ ...fixtureScope(), actor: "not-a-member", device: null }, cursor, true)).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    await expect(f.transactions.workspaceView({ ...fixtureScope("tenant-a", "bob"), device: null }, cursor)).rejects.toMatchObject({ code: "CURSOR_EXPIRED" });
    await expect(f.transactions.workspaceView(fixtureScope(), { ...cursor, generation: "stale" })).rejects.toMatchObject({ code: "CURSOR_EXPIRED" });
    await expect(f.transactions.workspaceView({ ...fixtureScope(), actor: "not-a-member", device: null })).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    expect((f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get() as { n: number }).n).toBe(0);
  } finally { await f.close(); }
});

it("A31 Surface drains full delta pages in one refresh and replaces accumulated pages when the principal changes", async () => {
  const f = await executionFixture(); try {
    const service = new CollaborationService(f.database, hostDigest, { append: async () => { throw new Error("not used"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) });
    let scope = fixtureScope(), switchAfterFirst = false, deltaCalls = 0;
    const request = async <T,>(path: string): Promise<T> => {
      if (path === "snapshots") return await service.snapshot(scope, row => projection(row, scope.actor)) as T;
      if (path.startsWith("snapshots/")) { const parts = path.split("/"); return await service.snapshotPage(scope, parts[1]!, Number(parts[3])) as T; }
      const parameters = new URL(path, "https://fixture.local/").searchParams;
      const value = await service.delta(scope, parameters.get("stream")!, parameters.get("generation")!, parameters.get("cursor")!); deltaCalls++;
      if (switchAfterFirst && deltaCalls === 1) scope = { ...fixtureScope("tenant-a", "bob"), device: null };
      return value as T;
    };
    const empty = await loadProjection(request, null, false), ids = new Set<string>();
    for (let index = 0; index < 151; index++) ids.add((await f.transactions.submitTask(fixtureScope(), submission(`delta-drain-${index}`))).id);
    const complete = await loadProjection(request, empty, false);
    expect(new Set(complete.items.map(task => task.id))).toEqual(ids); expect(complete.items.map(task => task.id)).toEqual([...ids].reverse()); expect(deltaCalls).toBe(2); expect(complete.cursor).toBe("151");
    deltaCalls = 0; switchAfterFirst = true;
    const reauthorized = await loadProjection(request, empty, false);
    expect(reauthorized.items).toEqual([]); expect(reauthorized.stream).not.toBe(empty.stream);
  } finally { await f.close(); }
});

it("A31 legacy task without a cost estimate remains unknown-cost in an authorized consistent snapshot without rewriting history", async () => {
  const f = await executionFixture(); try {
    const task = await f.transactions.submitTask(fixtureScope(), submission("legacy-estimate"));
    const old = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(task.id) as { data: string }).data);
    delete old.estimated_cost_micros;
    const bytes = JSON.stringify(old); f.raw.prepare("UPDATE collaboration_tasks SET data=? WHERE id=?").run(bytes, task.id);
    const service = new CollaborationService(f.database, hostDigest, { append: async () => { throw new Error("not used"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) });
    const snapshot = await service.snapshot(fixtureScope(), row => projection(row, "alice"));
    const page = await service.snapshotPage(fixtureScope(), snapshot.snapshot_id, 0);
    expect(page.items[0]!.estimated_cost_micros).toBeNull(); expect(hostDigest(page.items)).toBe(page.digest);
    expect((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(task.id) as { data: string }).data).toBe(bytes);
    expect((f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get() as { n: number }).n).toBe(0);
    await expect(service.snapshotPage({ ...fixtureScope("tenant-a", "bob"), device: null }, snapshot.snapshot_id, 0)).rejects.toMatchObject({ code: "CURSOR_EXPIRED" });
  } finally { await f.close(); }
});

it("A31 full shared-history snapshot exceeds 1000 rows without a silent hole; each page reauthorizes and the client installs all pages atomically", async () => {
  const f = await executionFixture(); try {
    const root = await f.transactions.submitTask(fixtureScope(), submission("snapshot-history-root"));
    const prior = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(root.id) as { data: string }).data);
    // Explicit historical projection fixtures, not claimed native executions.
    await f.database.transact(fixtureScope(), { reads: [], apply: () => ({ result: undefined, writes: Array.from({ length: 1001 }, (_, i) => ({ table: "tasks" as const, expectedRevision: null, value: { ...prior, id: `history-${String(i).padStart(4, "0")}`, revision: "1", client_request_id: `history-${i}`, session_root_id: root.id, input: { ...prior.input, client_request_id: `history-${i}` } } })) }) });
    const collaboration = new CollaborationService(f.database, hostDigest, { append: async () => ({ sequence: "1", digest: hostDigest("anchor") }), read: async () => ({ complete: true, sequence: "1", records: [] }) });
    const share = await collaboration.share(fixtureScope(), root.id, "bob", true, false, false);
    for (let i = 0; i < 1001; i++) await collaboration.share(fixtureScope(), `history-${String(i).padStart(4, "0")}`, "bob", true, false, false);
    const bob = { ...fixtureScope("tenant-a", "bob"), device: null }, snapshot = await collaboration.snapshot(bob, task => projection(task, "bob"), "all"); expect(snapshot.pages).toBe(11);
    const assembler = new ExecutionSnapshotAssembler<TaskProjection>(); let count = 0;
    for (let index = snapshot.pages - 1; index >= 0; index--) { const page = await collaboration.snapshotPage(bob, snapshot.snapshot_id, index); count += page.items.length; const accepted = assembler.accept(page, (items, digest) => hostDigest(items) === digest); if (index) { expect(accepted.complete).toBe(false); expect(assembler.value()).toEqual([]); } else expect(accepted.complete).toBe(true); }
    expect(count).toBe(1002); expect(new Set(assembler.value().map(task => task.id)).size).toBe(1002);
    const current = await collaboration.snapshot(bob, task => projection(task, "bob")); const first = await collaboration.snapshotPage(bob, current.snapshot_id, 0); expect(first.items.length).toBe(100);
    await collaboration.revokeShare(fixtureScope(), share.id); await expect(collaboration.snapshotPage(bob, current.snapshot_id, 1)).rejects.toMatchObject({ code: "CURSOR_EXPIRED" });
  } finally { await f.close(); }
});

it("A31 snapshot body/base sequence use one cut; a later committed task appears once in deltas and a different principal cannot borrow that cursor", async () => {
  const f = await executionFixture(); try {
    await f.transactions.submitTask(fixtureScope(), submission("before-snapshot")); const collaboration = new CollaborationService(f.database, hostDigest, { append: async () => ({ sequence: "1", digest: hostDigest("anchor") }), read: async () => ({ complete: true, sequence: "1", records: [] }) });
    const snapshot = await collaboration.snapshot(fixtureScope(), task => projection(task, "alice")); const later = await f.transactions.submitTask(fixtureScope(), submission("after-snapshot")); const page = await collaboration.snapshotPage(fixtureScope(), snapshot.snapshot_id, 0);
    expect(page.items).toHaveLength(1); expect(page.items.some(item => item.id === later.id)).toBe(false);
    const delta = await collaboration.delta(fixtureScope(), page.stream_id, page.authorization_generation, page.base_seq); expect(delta.events.some(event => JSON.stringify(event.payload).includes(later.id))).toBe(true);
    await expect(collaboration.delta({ ...fixtureScope("tenant-a", "bob"), device: null }, page.stream_id, page.authorization_generation, page.base_seq)).rejects.toMatchObject({ code: "CURSOR_EXPIRED" });
    await expect(collaboration.snapshotPage({ ...fixtureScope("tenant-a", "bob"), device: null }, snapshot.snapshot_id, 0)).rejects.toMatchObject({ code: "CURSOR_EXPIRED" });
  } finally { await f.close(); }
});

describe("disclosure / approval / snapshot / restoration", () => {
  it("read access and administrator role do not grant disclosure; revocation blocks artifacts", async () => {
    const f = await executionFixture(); try {
      await new ExecutionSources(f.database, new ScopedPayloadEncryption(f.keys)).create(fixtureScope(), { id: "private-source", space_id: "default", name: "Private source", text: "synthetic text", readers: ["alice"], recipients: ["alice"], trust_domains: ["local-a"] });
      const input = { ...submission(), source_refs: [{ id: "private-source", revision: "1" }], recipients: ["alice", "bob"] }; await expect(f.transactions.submitTask(fixtureScope(), input)).rejects.toMatchObject({ code: "AUTH_REVOKED" });
      const task = await f.transactions.submitTask(fixtureScope(), { ...input, recipients: ["alice"] });
      const collaboration = new CollaborationService(f.database, hostDigest, { append: async () => ({ sequence: "1", digest: hostDigest("anchor") }), read: async () => ({ complete: true, sequence: "1", records: [] }) });
      await expect(collaboration.share(fixtureScope(), task.id, "bob", true, true, true)).rejects.toMatchObject({ code: "AUTH_REVOKED" });
      const bytes = Buffer.from("synthetic result"); const objects = new Map<string, Uint8Array>(); const artifacts = new ArtifactService(f.database, { stage: async (_, id, bytes) => { objects.set(id, bytes); return { key: id, bytes: String(bytes.length), digest: hostDigest(Array.from(bytes)) }; }, get: async key => objects.get(key)!, erase: async key => { objects.delete(key); } });
      const artifact = await artifacts.commit(fixtureScope(), task.id, bytes, hostDigest(Array.from(bytes)), "text/plain"); expect(Buffer.from(await artifacts.download(fixtureScope(), artifact.id)).toString()).toBe("synthetic result");
      await collaboration.deleteSource(fixtureScope(), "private-source"); await expect(artifacts.download(fixtureScope(), artifact.id)).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    } finally { await f.close(); }
  });
  it("native request revision and exact option survive competing human decisions; model consent is refused", async () => {
    const f = await executionFixture(); try {
      const task = await f.transactions.submitTask(fixtureScope(), submission()); await f.transactions.reservePlacement(fixtureScope(), task.id, "worker-a");
      await f.database.transact(fixtureScope(), { reads: [{ name: "task", table: "tasks", where: { id: task.id } }], apply: rows => { const row = rows.get("task")![0]!; return { result: undefined, writes: [{ table: "tasks", value: { ...row, revision: "3", native_session_id: "native-a" }, expectedRevision: row.revision }] }; } });
      const options: NativeApproval["options"] = [{ id: "once", label: "仅一次", kind: "allow_once" }, { id: "deny", label: "拒绝", kind: "reject_once" }]; const params = { command: "synthetic read" };
      const native: NativeApproval = { id: "approval-a", binding: { tenant_id: "tenant-a", node_id: "node-a", instance_id: "instance-a", connector_revision: "connector-1", checkout_id: "checkout-a", native_session_id: "native-a", native_turn_id: "turn-a", native_request_id: "request-native-a", request_revision: "1", action: "execute", parameter_digest: hostDigest(params), options_digest: hostDigest(options), expires_at: fixtureTime + 300000 }, parameters: params, options, evidence_digest: hostDigest("auth-native-request") };
      await f.transactions.recordNativeApproval(fixtureScope(), task.id, native, "node-a");
      const sibling = { ...native, id: "approval-sibling", binding: { ...native.binding, native_request_id: "request-sibling" } };
      await f.transactions.recordNativeApproval(fixtureScope(), task.id, sibling, "node-a");
      const decide = { id: "approval-a", revision: "1", request_revision: "1", option_id: "once", strong_auth_at: fixtureTime, human: false };
      for (const confidence of [0, 0.99, 1]) await expect(f.transactions.decideApproval(fixtureScope(), { ...decide, ...{ confidence } })).rejects.toMatchObject({ code: "APPROVAL_EXPIRED" });
      const denied = f.raw.prepare("SELECT data FROM collaboration_audit WHERE operation='approval.decide.denied'").all() as Array<{ data: string }>;
      expect(denied).toHaveLength(3); expect(denied.every(row => JSON.parse(row.data).reason === "APPROVAL_EXPIRED" && !row.data.includes("confidence"))).toBe(true);
      const races = await Promise.allSettled([f.transactions.decideApproval(fixtureScope(), { ...decide, human: true }), f.transactions.decideApproval(fixtureScope(), { ...decide, option_id: "deny", human: true })]); expect(races.filter(row => row.status === "fulfilled")).toHaveLength(1); const rows = await f.transactions.approvals(fixtureScope()); expect(rows[0]?.state).toBe("decision_recorded"); expect(rows[0]?.native_ack).toBeNull();
      await expect(f.transactions.clearNativeApproval(fixtureScope(), task.id, { id: native.id, request_revision: "2", parameter_digest: native.binding.parameter_digest, options_digest: native.binding.options_digest }, "node-a")).rejects.toMatchObject({ code: "APPROVAL_STALE" });
      await f.database.transact(fixtureScope(), { reads: [{ name: "vault", table: "vaults", where: { id: "private:alice" } }], apply: rows => { const row = rows.get("vault")![0]!; return { result: undefined, writes: [{ table: "vaults", value: { ...row, revision: (BigInt(row.revision) + 1n).toString(), locked: true }, expectedRevision: row.revision }] }; } });
      const cleared = { id: native.id, request_revision: "1", parameter_digest: native.binding.parameter_digest, options_digest: native.binding.options_digest };
      await f.transactions.clearNativeApproval(fixtureScope(), task.id, cleared, "node-a");
      const row = (id: string) => JSON.parse((f.raw.prepare("SELECT data FROM collaboration_approvals WHERE id=?").get(id) as { data: string }).data);
      expect(row(native.id).state).toBe("cancelled"); expect(row(sibling.id).state).toBe("pending"); expect((await f.transactions.listTasks(fixtureScope()))[0]!.state).toBe("awaiting_approval");
      await f.transactions.clearNativeApproval(fixtureScope(), task.id, { ...cleared, id: sibling.id }, "node-a"); expect((await f.transactions.listTasks(fixtureScope()))[0]!.state).toBe("running");
      await expect(f.transactions.decideApproval(fixtureScope(), { ...decide, human: true })).rejects.toMatchObject({ code: "APPROVAL_STALE" });
    } finally { await f.close(); }
  });
  it("snapshot body and watermark share a view; mid-pagination authorization change invalidates every page", async () => {
    const f = await executionFixture(); try {
      await f.transactions.submitTask(fixtureScope(), submission()); const service = new CollaborationService(f.database, hostDigest, { append: async () => { throw new Error("not used"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) });
      const project = (row: Record<string, unknown>) => ({ id: String(row.id), state: String(row.state) }) as TaskProjection;
      const snapshot = await service.snapshot(fixtureScope(), project); const page = await service.snapshotPage(fixtureScope(), snapshot.snapshot_id, 0); expect(page.base_seq).toBe("1"); expect(page.items).toHaveLength(1);
      await f.transactions.submitTask(fixtureScope(), submission("client-after")); expect((await service.snapshotPage(fixtureScope(), snapshot.snapshot_id, 0)).items).toHaveLength(1); expect((await service.delta(fixtureScope(), page.stream_id, page.authorization_generation, page.base_seq)).events).toHaveLength(1);
      await f.transactions.revokeAccess(fixtureScope(), "grant-a", "1"); await expect(service.snapshotPage(fixtureScope(), snapshot.snapshot_id, 0)).rejects.toMatchObject({ code: "CURSOR_EXPIRED" });
      const assembler = new ExecutionSnapshotAssembler<TaskProjection>(); const partial = { ...page, pages: 2 }; expect(assembler.accept(partial, () => true)).toEqual({ complete: false, cursor: null }); expect(assembler.value()).toEqual([]); expect(() => assembler.accept({ ...partial, page: 1, authorization_generation: "2" }, () => true)).toThrow("CURSOR_EXPIRED"); expect(assembler.value()).toEqual([]);
    } finally { await f.close(); }
  });
  it("a rejected future-time action leaves a durable scoped clock floor", async () => {
    const f = await executionFixture(); try { await expect(f.database.transact({ ...fixtureScope(), observedAt: fixtureTime + 100 }, { reads: [], apply: () => { throw new Error("injected"); } })).rejects.toThrow("injected"); await expect(f.transactions.submitTask(fixtureScope(), submission())).rejects.toMatchObject({ code: "AUTH_REVOKED" }); } finally { await f.close(); }
  });
});

it("A15/A31 a new reader's snapshot includes explicitly shared history with its own stream and revocation invalidates pages", async () => {
  const f = await executionFixture(); try {
    const task = await f.transactions.submitTask(fixtureScope(), submission()), service = new CollaborationService(f.database, hostDigest, { append: async () => { throw new Error("not used"); }, read: async () => ({ complete: false, sequence: "0", records: [] }) });
    const share = await service.share(fixtureScope(), task.id, "bob", true, false, false), bob = { ...fixtureScope("tenant-a", "bob"), device: null }, project = (row: Record<string, unknown>) => ({ id: String(row.id), state: String(row.state) }) as TaskProjection;
    const snapshot = await service.snapshot(bob, project), page = await service.snapshotPage(bob, snapshot.snapshot_id, 0); expect(page.items.map(row => row.id)).toContain(task.id); expect(page.stream_id).not.toBe((f.raw.prepare("SELECT id FROM collaboration_streams WHERE principal_id='alice'").get() as { id: string }).id);
    await service.revokeShare(fixtureScope(), share.id); await expect(service.snapshotPage(bob, snapshot.snapshot_id, 0)).rejects.toMatchObject({ code: "CURSOR_EXPIRED" });
  } finally { await f.close(); }
});

it("history pagination retains every task sharing one creation time and remains private to the current actor", async () => {
  const f = await executionFixture(); try {
    const ids = new Set<string>(); for (let index = 0; index < 150; index++) ids.add((await f.transactions.submitTask(fixtureScope(), submission(`history-${index}`))).id);
    const first = await f.transactions.taskHistory(fixtureScope(), null); expect(first.items).toHaveLength(100); expect(first.next).not.toBeNull();
    const second = await f.transactions.taskHistory(fixtureScope(), first.next); expect(second.items).toHaveLength(50); expect(second.next).toBeNull(); expect(new Set([...first.items, ...second.items].map(task => task.id))).toEqual(ids);
    expect((await f.transactions.taskHistory({ ...fixtureScope("tenant-a", "bob"), device: null }, first.next)).items).toEqual([]);
    await expect(f.transactions.taskHistory(fixtureScope(), "not-a-history-cursor")).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  } finally { await f.close(); }
});

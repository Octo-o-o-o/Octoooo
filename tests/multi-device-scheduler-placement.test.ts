import { hostDigest } from "@anyvia/contracts/host-ticket";
import { test, expect } from "vitest";
import { ExecutionScheduler } from "../apps/gateway/src/modules/execution/application/scheduler.js";
import { executionFixture, fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";
import type { Write } from "../apps/gateway/src/modules/execution/ports/database.js";

test("A08 placement sees an idle checkout after four occupied candidates and keeps original reservation authority", async () => {
  const f = await executionFixture();
  const scope = fixtureScope();
  const nodes = ["node-a", "node-1", "node-2", "node-3", "node-4"];
  const scheduler = new ExecutionScheduler(f.database, f.transactions, { prepare: async () => { throw new Error("No synthetic native I/O in placement vector"); } }, [scope.tenant], "placement-worker", () => fixtureTime);
  try {
    await f.database.transact(scope, { reads: [{ name: "nodes", table: "nodes" }, { name: "instances", table: "instances" }, { name: "checkouts", table: "checkouts" }, { name: "profile", table: "profiles" }, { name: "grant", table: "grants" }], apply: rows => {
      const writes: Write[] = [];
      for (let i = 1; i <= 4; i++) for (const [table, name, id] of [["nodes", "nodes", `node-${i}`], ["instances", "instances", `instance-${i}`], ["checkouts", "checkouts", `checkout-${i}`]] as const) writes.push({ table, value: { ...rows.get(name)![0]!, id, revision: "1", ...(table === "nodes" ? { enrollment_key: `placement-public-${i}` } : { node_id: `node-${i}` }) }, expectedRevision: null });
      const profile = rows.get("profile")![0]!, grant = rows.get("grant")![0]!;
      writes.push({ table: "profiles", value: { ...profile, revision: "2", node_pool: nodes }, expectedRevision: "1" }, { table: "grants", value: { ...grant, revision: "2", resources: ["*"] }, expectedRevision: "1" });
      return { result: undefined, writes };
    } });
    for (let i = 0; i < 4; i++) {
      const task = await f.transactions.submitTask(scope, { ...submission(`busy-${i}`), target: { mode: "fixed", node_id: nodes[i]!, instance_id: i ? `instance-${i}` : "instance-a", checkout_id: i ? `checkout-${i}` : "checkout-a" } });
      await f.transactions.reservePlacement(scope, task.id, "other-worker");
    }
    const task = await f.transactions.submitTask(scope, submission("idle-candidate")); scheduler.start(); scheduler.wake(scope.tenant);
    await expect.poll(() => f.raw.prepare("SELECT data FROM collaboration_tasks WHERE tenant_id=? AND id=?").get(scope.tenant, task.id), { timeout: 1000 }).toSatisfy((row: { data: string }) => JSON.parse(row.data).state === "reserved");
    const placed = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE tenant_id=? AND id=?").get(scope.tenant, task.id) as { data: string }).data);
    expect(placed.node_id).toBe("node-4"); expect(placed.checkout_id).toBe("checkout-4");
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_attempts").get()).toEqual({ n: 5 });
  } finally { await scheduler.stop(); await f.close(); }
});

test("A16 an aged large task lacking account isolation cannot reserve backfill ahead of an eligible small task", async () => {
  const f = await executionFixture(); let scheduler: ExecutionScheduler | undefined;
  try {
    const original = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_instances WHERE id='instance-a'").get() as { data: string }).data);
    await f.database.transact(fixtureScope(), { reads: [], apply: () => ({ result: undefined, writes: [
      { table: "instances", value: { ...original, revision: "2", account_owner: "bob" }, expectedRevision: "1" },
      { table: "instances", value: { ...original, id: "instance-b", revision: "1", account_owner: "alice" }, expectedRevision: null }
    ] }) });
    const large = await f.transactions.submitTask(fixtureScope(), { ...submission("unavailable-aged-account"), target: { mode: "fixed", node_id: "node-a", instance_id: "instance-a", checkout_id: "checkout-a" }, resources: { ...submission().resources, cpu_millis: "4000" } });
    const small = await f.transactions.submitTask(fixtureScope(), submission("eligible-backfill-account"));
    const now = fixtureTime + 300001;
    await f.database.transact({ ...fixtureScope(), observedAt: now }, { reads: [{ name: "node", table: "nodes", where: { id: "node-a" } }], apply: rows => ({ result: undefined, writes: [{ table: "nodes", expectedRevision: "1", value: { ...rows.get("node")![0]!, revision: "2", last_seen_at: now } }] }) });
    scheduler = new ExecutionScheduler(f.database, f.transactions, { prepare: async (_tenant, _node, draft) => ({ attempt_id: draft.attempt_id!, binding_digest: hostDigest(draft.target), prepared_at: now }) }, ["tenant-a"], "fair-account-worker", () => now);
    await scheduler["tickTenant"]("tenant-a", true);
    await expect.poll(() => JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(small.id) as { data: string }).data).state).toBe("dispatching");
    expect(JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(large.id) as { data: string }).data).state).toBe("waiting_placement");
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 1 });
  } finally { await scheduler?.stop(); await f.close(); }
});

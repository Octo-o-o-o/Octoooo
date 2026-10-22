import assert from "node:assert/strict";
import { HostError } from "@anyvia/contracts/host";
import { ExecutionScheduler } from "../apps/gateway/src/modules/execution/application/scheduler.js";
import type { ExecutionTransactions } from "../apps/gateway/src/modules/execution/application/transactions.js";
import type { ExecutionDatabase } from "../apps/gateway/src/modules/execution/ports/database.js";
import { fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";

export const backfillScenarios = ["eligible", "not-aged", "over-capacity", "expired", "unapproved-pool"] as const;

/** Actual original reservations, not a fabricated scheduler hint or resource counter. */
export async function assertOriginalBoundedBackfill(database: ExecutionDatabase, transactions: ExecutionTransactions, tenant: string, scenario: typeof backfillScenarios[number]): Promise<void> {
  let now = fixtureTime;
  const scope = () => fixtureScope(tenant, "alice", now);
  const scheduler = new ExecutionScheduler(database, transactions, { prepare: async () => { throw new HostError("NODE_UNAVAILABLE"); } }, [tenant], "fair-original-worker", () => now);
  const tick = () => (scheduler as unknown as { tickTenant(tenant: string, scan: boolean): Promise<void> }).tickTenant(tenant, true);
  const snapshot = () => database.transact(scope(), { readOnly: true, reads: [
    { name: "tasks", table: "tasks" }, { name: "attempts", table: "attempts" },
    { name: "effects", table: "effects" }, { name: "nodes", table: "nodes", ids: ["node-a"] }
  ], apply: rows => ({ result: Object.fromEntries(rows), writes: [] }) });
  try {
    const holder = await transactions.submitTask(scope(), submission("running-holder"));
    await transactions.reservePlacement(scope(), holder.id, "original-worker");
    await database.transact(scope(), { reads: [{ name: "checkout", table: "checkouts", ids: ["checkout-a"] }, { name: "grant", table: "grants", ids: ["grant-a"] }, { name: "profile", table: "profiles", ids: ["profile-a"] }], apply: rows => ({ result: undefined, writes: [
      { table: "checkouts", expectedRevision: null, value: { ...rows.get("checkout")![0]!, id: "checkout-b", revision: "1", active_attempt: null } },
      { table: "grants", expectedRevision: rows.get("grant")![0]!.revision, value: { ...rows.get("grant")![0]!, revision: (BigInt(rows.get("grant")![0]!.revision) + 1n).toString(), resources: ["node-a", "checkout-a", "checkout-b"] } },
      { table: "profiles", expectedRevision: null, value: { ...rows.get("profile")![0]!, id: "profile-large", revision: "1", node_pool: scenario === "unapproved-pool" ? ["excluded-node"] : ["node-a"] } }
    ] }) });
    const large = await transactions.submitTask(scope(), { ...submission("large-waiter"), profile_id: "profile-large", deadline: fixtureTime + (scenario === "expired" ? 100000 : 1800000), resources: { ...submission().resources, cpu_millis: scenario === "over-capacity" ? "8000" : "4000" } });
    const small = [];
    for (let index = 0; index < 12; index++) small.push(await transactions.submitTask(scope(), submission(`small-flood-${index}`)));
    now += scenario === "not-aged" ? 299999 : 300001;
    await database.transact(scope(), { reads: [{ name: "node", table: "nodes", ids: ["node-a"] }], apply: rows => ({ result: undefined, writes: [{ table: "nodes", expectedRevision: rows.get("node")![0]!.revision, value: { ...rows.get("node")![0]!, revision: (BigInt(rows.get("node")![0]!.revision) + 1n).toString(), last_seen_at: now } }] }) });
    for (let turn = 0; turn < 3; turn++) await tick();
    let rows = await snapshot();
    const state = (id: string) => rows.tasks!.find(task => task.id === id)!.state;
    assert.equal(state(large.id), "waiting_placement");
    assert.equal(rows.effects!.length, 0);
    if (scenario !== "eligible") {
      assert.equal(small.filter(task => state(task.id) === "reserved").length, 1);
      return;
    }
    assert.deepEqual(small.map(task => state(task.id)), Array(12).fill("waiting_placement"));
    assert.equal(rows.attempts!.length, 1);
    await transactions.cancelTask(scope(), holder.id);
    await tick();
    rows = await snapshot();
    assert.equal(state(large.id), "reserved");
    assert(small.every(task => state(task.id) === "waiting_placement"));
    assert.equal((rows.nodes![0]!.used as { cpu_millis: string }).cpu_millis, "4000");
    assert.equal(rows.effects!.length, 0);
  } finally { await scheduler.stop(); }
}

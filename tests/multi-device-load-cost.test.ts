import { expect, test } from "vitest";
import { LoadControlCost, LoadOccupancy } from "../scripts/multi-device-load-cost.js";
import type { PostgresExecutionDatabase } from "../apps/gateway/src/adapters/postgres/execution.js";
import type { TransactionPlan, TxScope } from "../apps/gateway/src/modules/execution/ports/database.js";
import { matchCostPopulation } from "../scripts/multi-device-load-population.js";

test("slot accounting partitions concurrent calls across boundaries without counting queue wait", () => {
  let at = 100;
  const counter = new LoadOccupancy(() => at);
  const first = counter.enter("authority"); at = 110;
  const second = counter.enter("authority"); at = 120;
  const before = counter.snapshot();
  expect(before.authority).toMatchObject({ active: 2, started: 2, completed: 0, area_ms: 30 });
  at = 125; first(); at = 130; second(); at = 140;
  const after = counter.snapshot();
  expect(after.authority).toMatchObject({ active: 0, started: 2, completed: 2, area_ms: 45 });
  expect(after.authority!.area_ms - before.authority!.area_ms).toBe(15);
  expect(before.authority!.area_ms).toBe(30);
  expect(() => first()).toThrow("Duplicate observation completion");
});

test("population states require a continuous borrowed slot and exact original SQL ID", () => {
  const call = { pid: 101, slot_id: "gateway.slot1", lane: "authority", call_id: "10.1" };
  const before = [{ replica: 0, at: 90, calls: [call] }], after = [{ replica: 0, at: 120, calls: [call] }];
  const states = [{ pid: 101, call_id: "10.1", state: "idle in transaction", wait_event_type: "Client", wait_event: "ClientRead", blockers: [] }];
  expect(matchCostPopulation(before, after, states, 100, 110)).toHaveLength(1);
  expect(matchCostPopulation(before, [{ ...after[0]!, at: 105 }], states, 100, 110)).toHaveLength(0);
  expect(matchCostPopulation(before, [{ ...after[0]!, calls: [{ ...call, slot_id: "gateway.slot2" }] }], states, 100, 110)).toHaveLength(0);
  expect(matchCostPopulation(before, after, [{ ...states[0]!, call_id: "10.2" }], 100, 110)).toHaveLength(0);
});

test("population comments preserve original SQL calls, releases, callback connect and rejection", async () => {
  const statements: string[] = [], failure = new Error("original transport failure");
  let released = 0, callbackConnects = 0;
  const cost = new LoadControlCost(true);
  const client = { processID: 101, release: () => { released++; }, query: async (sql: string) => {
    statements.push(sql); expect(cost.activeCalls()[0]?.slot_id).toBeTruthy();
    if (sql.includes("FAIL")) throw failure;
    return { rows: [{ value: "original" }] };
  } };
  const fake = {
    pool: { connect: (callback?: (error: null, connection: typeof client) => void) => {
      client.release = () => { released++; };
      if (callback) { callbackConnects++; callback(null, client); return; }
      return Promise.resolve(client);
    } },
    withAuthoritySlot: async <T>(run: () => Promise<T>) => run(),
    withLeaseSlot: async <T>(run: () => Promise<T>) => run(),
    groupedUnits: async () => {},
    borrowedTransaction: async (_scope: TxScope, plan: TransactionPlan<string>) => {
      const connection = (await fake.pool.connect())!;
      try { return (await connection.query(plan.reads.length ? "FAIL" : "BEGIN; SELECT 1; COMMIT")).rows[0]!.value; }
      finally { connection.release(); }
    },
    transact: async (scope: TxScope, plan: TransactionPlan<string>) => fake.withAuthoritySlot(() => fake.borrowedTransaction(scope, plan))
  };
  cost.install(fake as unknown as PostgresExecutionDatabase);
  const scope: TxScope = { tenant: "tenant-a", actor: "scheduler", device: null, requestId: "original", observedAt: 1, service: true };
  const plan: TransactionPlan<string> = { readOnly: true, reads: [], apply: () => ({ result: "unused", writes: [] }) };
  expect(await fake.transact(scope, plan)).toBe("original");
  await expect(fake.transact(scope, { ...plan, reads: [{ name: "node", table: "nodes" }] })).rejects.toBe(failure);
  expect(statements.map(sql => sql.replace(/^\/\*anyvia_cost:[0-9.]+\*\/ /, ""))).toEqual(["BEGIN; SELECT 1; COMMIT", "FAIL"]);
  expect(released).toBe(2); expect(cost.activeCalls()).toHaveLength(0);
  fake.pool.connect(() => {}); expect(callbackConnects).toBe(1);
});

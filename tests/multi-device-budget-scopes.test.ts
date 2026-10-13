import { test, expect } from "vitest";
import { executionFixture, fixtureScope, submission } from "./multi-device-fixture.js";
import { ExecutionManagement } from "../apps/gateway/src/modules/execution/application/management.js";

test("A18/A19 tenant and space caps share the original attempt charge; administrator cannot raise the tenant allowance", async () => {
  const f = await executionFixture(), management = new ExecutionManagement(f.database);
  try {
    await management.budget(fixtureScope(), { actor_id: "alice", scope_kind: "tenant", revision: "1", max_calls: "1000", max_cost_micros: "500" });
    const first = await f.transactions.submitTask(fixtureScope(), submission()); await expect(f.transactions.reservePlacement(fixtureScope(), first.id, "worker")).rejects.toMatchObject({ code: "QUOTA_EXHAUSTED" });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_attempts").get()).toEqual({ n: 0 });
    const bob = { ...fixtureScope("tenant-a", "bob"), device: null }; await expect(management.budget(bob, { actor_id: "bob", scope_kind: "tenant", revision: "2", max_calls: "1000", max_cost_micros: "1000000" })).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    await management.budget(fixtureScope(), { actor_id: "alice", scope_kind: "tenant", revision: "2", max_calls: "1000", max_cost_micros: "1000000" });
    await management.budget(fixtureScope(), { actor_id: "alice", scope_kind: "space", space_id: "default", revision: "1", max_calls: "1000", max_cost_micros: "500" }); await expect(f.transactions.reservePlacement(fixtureScope(), first.id, "worker")).rejects.toMatchObject({ code: "QUOTA_EXHAUSTED" });
    await management.budget(fixtureScope(), { actor_id: "alice", scope_kind: "space", space_id: "default", revision: "2", max_calls: "1000", max_cost_micros: "1000000" }); await f.transactions.reservePlacement(fixtureScope(), first.id, "worker");
    const attempt = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_attempts").get() as { data: string }).data); expect(attempt.budget_ids).toHaveLength(4); expect(new Set(attempt.budget_ids).size).toBe(4);
    for (const id of ["scope:tenant", "scope:space:default"]) expect(JSON.parse((f.raw.prepare("SELECT data FROM collaboration_budgets WHERE id=?").get(id) as { data: string }).data).cost_reserved_micros).toBe("1000");
    await expect(management.budget(fixtureScope(), { actor_id: "alice", scope_kind: "tenant", revision: "4", max_calls: "1000", max_cost_micros: "1" })).rejects.toMatchObject({ code: "QUOTA_EXHAUSTED" });
  } finally { await f.close(); }
});

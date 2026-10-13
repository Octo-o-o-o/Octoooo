import { expect, it } from "vitest";
import { checkDag } from "../apps/gateway/src/modules/execution/domain/policy.js";
import { ExecutionSources } from "../apps/gateway/src/modules/execution/application/sources.js";
import { ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import { executionFixture, fixtureScope, submission } from "./multi-device-fixture.js";
import type { StoredEntity } from "../apps/gateway/src/modules/execution/ports/database.js";

const graph = (n: number): StoredEntity[] => Array.from({ length: n }, (_, i) => ({ id: `task-${i}`, revision: "1", root_id: i ? "task-0" : null, predecessor_ids: i ? [`task-${i - 1}`] : [], state: "completed" }));

it("A19 rejects a cyclic predecessor graph and a predecessor from another root", () => {
  const rows = graph(3), input = { ...submission(), root_id: "task-0", predecessor_ids: ["task-2"] };
  rows[1]!.predecessor_ids = ["task-2"];
  expect(() => checkDag(rows, input)).toThrow("INVALID_REQUEST");
  expect(() => checkDag(graph(3), { ...input, predecessor_ids: ["foreign-root"] })).toThrow("AUTH_REVOKED");
});
it("A19 enforces depth 16, 64 total tasks, 128 edges and 8 active children", () => {
  expect(() => checkDag(graph(15), { ...submission(), root_id: "task-0", predecessor_ids: ["task-14"] })).not.toThrow();
  expect(() => checkDag(graph(16), { ...submission(), root_id: "task-0", predecessor_ids: ["task-15"] })).toThrow("QUOTA_EXHAUSTED");
  expect(() => checkDag(graph(64), { ...submission(), root_id: "task-0" })).toThrow("QUOTA_EXHAUSTED");
  const edges = graph(18); for (let i = 1; i < edges.length; i++) edges[i]!.predecessor_ids = Array.from({ length: i }, (_, j) => `task-${j}`);
  expect(() => checkDag(edges, { ...submission(), root_id: "task-0" })).toThrow("QUOTA_EXHAUSTED");
  const active = graph(9); for (let i = 1; i < active.length; i++) active[i]!.state = "running";
  expect(() => checkDag(active, { ...submission(), root_id: "task-0" })).toThrow("QUOTA_EXHAUSTED");
});
it("A19 an unknown predecessor keeps its original child waiting without an effect or resource reservation", async () => {
  const f = await executionFixture();
  try {
    const root = await f.transactions.submitTask(fixtureScope(), submission("dag-root"));
    await f.database.transact(fixtureScope(), { reads: [{ name: "root", table: "tasks", ids: [root.id] }], apply: rows => ({ result: undefined, writes: [{ table: "tasks", expectedRevision: "1", value: { ...rows.get("root")![0]!, revision: "2", state: "unknown", execution: "unknown" } }] }) });
    const child = await f.transactions.submitTask(fixtureScope(), { ...submission("dag-child"), root_id: root.id, predecessor_ids: [root.id] });
    expect(await f.transactions.reservePlacement(fixtureScope(), child.id, "worker")).toMatchObject({ id: child.id, state: "waiting_dependency", reason: "predecessor_unknown" });
    for (const table of ["attempts", "effects"]) expect(f.raw.prepare(`SELECT count(*) AS n FROM collaboration_${table}`).get()).toEqual({ n: 0 });
    expect(JSON.parse((f.raw.prepare("SELECT data FROM collaboration_budgets WHERE id=?").get(`root:${root.id}`) as { data: string }).data).calls_reserved).toBe("0");
  } finally { await f.close(); }
});
for (const dimension of ["calls", "cost"] as const) it(`A19 original root ${dimension} budget blocks placement atomically`, async () => {
  const f = await executionFixture();
  try {
    const root = await f.transactions.submitTask(fixtureScope(), submission("budget-root"));
    await f.database.transact(fixtureScope(), { reads: [{ name: "budget", table: "budgets", ids: [`root:${root.id}`] }], apply: rows => ({ result: undefined, writes: [{ table: "budgets", expectedRevision: "1", value: { ...rows.get("budget")![0]!, revision: "2", ...(dimension === "calls" ? { max_calls: "0" } : { max_cost_micros: "999" }) } }] }) });
    await expect(f.transactions.reservePlacement(fixtureScope(), root.id, "worker")).rejects.toMatchObject({ code: "QUOTA_EXHAUSTED" });
    for (const table of ["attempts", "effects"]) expect(f.raw.prepare(`SELECT count(*) AS n FROM collaboration_${table}`).get()).toEqual({ n: 0 });
    expect(JSON.parse((f.raw.prepare("SELECT data FROM collaboration_checkouts").get() as { data: string }).data).active_attempt).toBeNull();
  } finally { await f.close(); }
});
it("A19 predecessor provenance restricts a child's recipients and execution trust domain even when omitted by the child", async () => {
  const f = await executionFixture();
  try {
    const sources = new ExecutionSources(f.database, new ScopedPayloadEncryption(f.keys));
    const source = await sources.create(fixtureScope(), { id: "dag-private", space_id: "default", name: "Private prerequisite", text: "private fixture", readers: ["alice"], recipients: ["alice"], trust_domains: ["local-a"] });
    const root = await f.transactions.submitTask(fixtureScope(), { ...submission("private-root"), source_refs: [source] });
    await f.database.transact(fixtureScope(), { reads: [{ name: "profile", table: "profiles", ids: ["profile-a"] }], apply: rows => ({ result: undefined, writes: [{ table: "profiles", expectedRevision: "1", value: { ...rows.get("profile")![0]!, revision: "2", trust_domains: ["local-a", "foreign-domain"] } }] }) });
    for (const fields of [{ recipients: ["alice", "bob"] }, { trust_domains: ["foreign-domain"] }]) {
      await expect(f.transactions.submitTask(fixtureScope(), { ...submission("private-child"), root_id: root.id, predecessor_ids: [root.id], ...fields })).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    }
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_tasks").get()).toEqual({ n: 1 });
    const allowed = await f.transactions.submitTask(fixtureScope(), { ...submission("allowed-child"), root_id: root.id, predecessor_ids: [root.id] });
    const stored = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(allowed.id) as { data: string }).data);
    expect(stored.input.source_refs).toEqual([source]);
  } finally { await f.close(); }
});

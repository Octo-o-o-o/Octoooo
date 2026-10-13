import { expect, it } from "vitest";
import { HOST_PROTOCOL, type Receipt } from "@anyvia/contracts/host";
import { hostDigest } from "../protocol/src/host-ticket.js";
import { BillingReconciler } from "../apps/gateway/src/modules/execution/application/billing.js";
import { executionFixture, fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";

it("keeps a completed append's reservation until create's late fee is proven and settles exactly once", async () => {
  const f = await executionFixture();
  try {
    const task = await f.transactions.submitTask(fixtureScope(), submission());
    await f.transactions.reservePlacement(fixtureScope(), task.id, "worker");
    const stored = (table: string, id: string) => JSON.parse((f.raw.prepare(`SELECT data FROM collaboration_${table} WHERE id=?`).get(id) as { data: string }).data);
    const attempt = stored("tasks", task.id).attempt_id;
    const authorize = async (operation: "create" | "append") => f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, operation, { attempt_id: attempt, binding_digest: hostDigest(await f.transactions.nativeBinding(fixtureScope(), task.id)), prepared_at: fixtureTime });
    const receipt = (effect: string, cost: Receipt["cost"], operation: string): Receipt => ({ protocol: HOST_PROTOCOL, tenant_id: "tenant-a", node_id: "node-a", effect_id: effect, event_id: `terminal-${operation}`, binding_digest: stored("effects", effect).binding_digest, journal_seq: operation === "create" ? "1" : "2", phase: "terminal", outcome: "completed", native_session_id: "session-a", native_turn_id: operation === "append" ? "turn-a" : null, native_request_id: null, cost, evidence_digest: hostDigest(operation), evidence: { continuity: false, all_writers_excluded: false, permanently_blocked: false, native_verified: true } });
    const created = await authorize("create");
    await f.transactions.applyNativeEvidence(fixtureScope(), receipt(created.effect_id, { state: "unknown", unit: "microusd", amount: null }, "create"), "node-a");
    const appended = await authorize("append");
    const accepted = receipt(appended.effect_id, { state: "unknown", unit: "microusd", amount: null }, "append");
    await f.transactions.applyNativeEvidence(fixtureScope(), { ...accepted, event_id: "accepted-append", phase: "native_accepted", outcome: null }, "node-a");
    const completed = await f.transactions.applyNativeEvidence(fixtureScope(), receipt(appended.effect_id, { state: "confirmed", unit: "microusd", amount: "10" }, "append"), "node-a");
    expect(completed.state).toBe("completed"); expect(completed.billing).toBe("pending");
    expect(stored("attempts", attempt)).toMatchObject({ physical_released: true, billing_settled: false, unresolved: 1 });
    expect(stored("budgets", "budget-a").cost_reserved_micros).toBe("1000");
    const reconciler = new BillingReconciler(f.database, async proof => proof.provider === "pinned-fixture");
    const scope = { ...fixtureScope(), actor: "billing-service", device: null, service: true };
    const evidence = { reference: "invoice-create", effect_id: created.effect_id, amount_micros: "5", unit: "microusd" as const, source_digest: hostDigest("invoice"), provider: "pinned-fixture" };
    await expect(reconciler.apply(scope, { ...evidence, provider: "untrusted" })).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    await reconciler.apply(scope, evidence); await reconciler.apply(scope, evidence); await reconciler.apply(scope, { ...evidence, reference: "invoice-copy" });
    expect(stored("budgets", "budget-a")).toMatchObject({ calls_reserved: "0", calls_settled: "1", cost_reserved_micros: "0", cost_settled_micros: "15" });
    expect(stored("grants", "grant-a").cost_settled_micros).toBe("15"); expect(stored("tasks", task.id).billing).toBe("confirmed");
    await expect(reconciler.apply(scope, { ...evidence, reference: "invoice-changed", amount_micros: "6" })).rejects.toMatchObject({ code: "RECEIPT_CONFLICT" });
  } finally { await f.close(); }
});

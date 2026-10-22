import { expect, it } from "vitest";
import { fairSelection, type FairCandidate, type FairCredit } from "../apps/gateway/src/modules/execution/domain/fairness.js";
it("A16 weighted actors progress under a frozen clock and an aged large request blocks unbounded backfill", () => {
  const candidate = (actor: string): FairCandidate => ({ id: actor, tenant: "tenant", space: "space", actor, createdAt: 1, priority: 0, slotSeconds: 30, eligible: true, large: false });
  let credits: FairCredit[] = [{ key: "actor:tenant:space:alice", deficit: 0, weight: 2, lastSelected: 0, reservedFor: null }]; const counts = { alice: 0, bob: 0 };
  for (let i = 0; i < 60; i++) { const result = fairSelection([candidate("alice"), candidate("bob")], credits, 1000); credits = result.credits; counts[result.selected!.actor as "alice" | "bob"]++; }
  expect(counts).toEqual({ alice: 40, bob: 20 });
  const large = { ...candidate("alice"), id: "large", createdAt: 1, eligible: false, large: true }; expect(fairSelection([large, candidate("bob")], [], 300002).selected).toBeNull(); expect(fairSelection([{ ...large, eligible: true }, candidate("bob")], [], 300002).selected?.id).toBe("large");
});

it("A16 a long cold-tenant task accrues real slot credit while a hot tenant keeps offering small tasks", () => {
  let credits: FairCredit[] = [];
  const cold: FairCandidate = { id: "cold-long", tenant: "cold", space: "space", actor: "alice", createdAt: 1, priority: 0, slotSeconds: 3600, eligible: true, large: false };
  let selectedCold = false, hotProgress = 0;
  for (let turn = 0; turn < 240; turn++) {
    const hot = { ...cold, id: `hot-${turn}`, tenant: "hot", actor: "bob", slotSeconds: 1, priority: 1 as const };
    const next = fairSelection([hot, cold], credits, 1000);
    credits = next.credits;
    if (next.selected?.id === cold.id) { selectedCold = true; break; }
    if (next.selected?.id === hot.id) hotProgress++;
  }
  expect(selectedCold).toBe(true);
  expect(hotProgress).toBeGreaterThan(0);
});

it("A16 a low-priority task ages ahead of continuously fresh high-priority inputs after one minute", () => {
  const old: FairCandidate = { id: "old-low", tenant: "tenant", space: "space", actor: "alice", createdAt: 1, priority: 0, slotSeconds: 1, eligible: true, large: false };
  let credits: FairCredit[] = [];
  for (let at = 1000; at <= 61000; at += 1000) {
    const next = fairSelection([old, { ...old, id: `fresh-high-${at}`, createdAt: at, priority: 1 }], credits, at);
    credits = next.credits;
    if (at < 61000) expect(next.selected?.id).toBe(`fresh-high-${at}`);
    else expect(next.selected?.id).toBe(old.id);
  }
});

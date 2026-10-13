import { expect, it } from "vitest";
import { fairSelection, type FairCandidate, type FairCredit } from "../apps/gateway/src/modules/execution/domain/fairness.js";
it("A16 weighted actors progress under a frozen clock and an aged large request blocks unbounded backfill", () => {
  const candidate = (actor: string): FairCandidate => ({ id: actor, tenant: "tenant", space: "space", actor, createdAt: 1, priority: 0, slotSeconds: 30, eligible: true, large: false });
  let credits: FairCredit[] = [{ key: "actor:tenant:space:alice", deficit: 0, weight: 2, lastSelected: 0, reservedFor: null }]; const counts = { alice: 0, bob: 0 };
  for (let i = 0; i < 60; i++) { const result = fairSelection([candidate("alice"), candidate("bob")], credits, 1000); credits = result.credits; counts[result.selected!.actor as "alice" | "bob"]++; }
  expect(counts).toEqual({ alice: 40, bob: 20 });
  const large = { ...candidate("alice"), id: "large", createdAt: 1, eligible: false, large: true }; expect(fairSelection([large, candidate("bob")], [], 300002).selected).toBeNull(); expect(fairSelection([{ ...large, eligible: true }, candidate("bob")], [], 300002).selected?.id).toBe("large");
});

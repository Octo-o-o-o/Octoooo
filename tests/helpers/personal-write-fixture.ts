import type { PersonalWriteBoundary, PersonalVaultStatus } from "@anyvia/contracts/types";
/** Synthetic test fixture snapshot only. Every caller explicitly supplies expected at its write callsite.
 * Never wraps request(), retries a rejected write, or supplies authority to a missing-boundary negative test. */
export function fixtureBoundary(fixture: { gateway: unknown }): PersonalWriteBoundary {
  const status = (fixture.gateway as { personal: { status(): PersonalVaultStatus } }).personal.status();
  return { nodeId: status.nodeId ?? "uninitialized-synthetic-fixture", authorityEpoch: status.authorityEpoch,
    vaultGeneration: status.vaultGeneration, restrictionSequence: status.restrictionSequence };
}

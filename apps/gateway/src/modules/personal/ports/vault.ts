import type { PersonalRecord, PersonalVaultStatus } from "@anyvia/contracts/types";

/** Narrow encrypted storage port used by the durable dispatch service. */
export interface PersonalDispatchVault {
  withObservedTime<T>(action: (effectiveTime: number, wallTime: number) => T, clock?: () => number): T;
  status(): PersonalVaultStatus;
  records(spaceId: string, query?: string, includeInactive?: boolean): PersonalRecord[];
  recordsByIds(spaceId: string, ids: string[]): PersonalRecord[];
  readServiceObject<T>(kind: "dispatch" | "dispatch_grant" | "dispatch_budget", id: string): { revision: number; value: T } | null;
  writeServiceObject(kind: "dispatch" | "dispatch_grant" | "dispatch_budget", id: string, revision: number, value: unknown): void;
}

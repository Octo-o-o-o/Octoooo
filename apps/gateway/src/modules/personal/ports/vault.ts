import type { PersonalRecord, PersonalVaultStatus, PersonalWriteBoundary } from "@anyvia/contracts/types";

/** Narrow encrypted storage port used by the durable dispatch service. */
export interface PersonalDispatchVault {
  withObservedTime<T>(action: (effectiveTime: number, wallTime: number) => T, clock?: () => number): T;
  status(): PersonalVaultStatus;
  assertOwnerWriteBoundary(expected: PersonalWriteBoundary): void;
  caseDispatchState(spaceId:string,id:string): {id:string;spaceId:string;revision:number;state:string;controlGeneration:number;hardConstraintsRevision:number;hardConstraintsCount:number}|null;
  records(spaceId: string, query?: string, includeInactive?: boolean): PersonalRecord[];
  recordsByIds(spaceId: string, ids: string[]): PersonalRecord[];
  readServiceObject<T>(kind: "dispatch" | "dispatch_grant" | "dispatch_budget", id: string): { revision: number; value: T } | null;
  writeServiceObject(kind: "dispatch" | "dispatch_grant" | "dispatch_budget", id: string, revision: number, value: unknown): void;
}

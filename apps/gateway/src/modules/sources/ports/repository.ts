import type { SourceHealth, SourceObservation, SourceStatus } from "@anyvia/contracts/resources";
import type { SourceIdentity } from "../domain/identity.js";
export interface SourceRow { key: string; observation: SourceObservation }
export interface SourceRepository {
  transaction<T>(operation: () => T): T;
  healthStatus(key: string): SourceHealth | undefined;
  setHealth(key: string, identity: SourceIdentity, status: SourceHealth, observedAt: string): boolean;
  health(): Array<{ identity: SourceIdentity; status: SourceHealth; updated_at: string }>;
  syncAvailable(): boolean;
  changed(key: string): void;
  setHook(key: string, observedAt: number, status: SourceStatus): void;
  pruneHooks(before: number): void;
  hook(key: string): { observed_at: number; status: SourceStatus } | undefined;
  observation(id: string): SourceObservation | undefined;
  current(key: string): SourceObservation | undefined;
  insert(key: string, observation: SourceObservation): void;
  setCurrent(key: string, id: string): void;
  legacyAttention(transition: string, observation: SourceObservation): void;
  history(key: string): SourceObservation[];
  observedStatus(version: string, key: string): SourceStatus | null;
  currentRows(): SourceRow[];
  healthRows(): SourceRow[];
  attentionAvailable(): boolean;
  pendingAttention(key: string, after: string): string | undefined;
  attentionState(id: string): string | undefined;
}
export interface SourceAuthorization {
  enabled(kind: "source", id: string): boolean;
  sourceObservationAllowed(device: string, keys: string[]): boolean;
}

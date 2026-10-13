import type { Activity, PublicDevice, PresentationCap } from "@anyvia/contracts/types";
import type { SourceObservation, UsageView } from "@anyvia/contracts/resources";
import type { SyncKind, SyncChange } from "@anyvia/contracts/sync-types";
import type { UsageAuthorization } from "../../usage/ports/repository.js";
import type { CursorRow, SnapshotRow } from "../domain/records.js";
export interface SyncRepository {
  listActivities(includeTerminal: boolean): Activity[];
  getDevice(id: string): PublicDevice | null;
  getActivity(id: string): Activity | null;
  runInTransaction<T>(operation: () => T): T;
  timedProjections(): Array<{ kind: SyncKind; id: string; digest: string }>;
  upsertTimedProjection(kind: SyncKind, id: string, digest: string): void;
  removeTimedProjection(kind: SyncKind, id: string): void;
  watermark(): number;
  prune(now: string): void;
  insertCursor(row: CursorRow): void;
  cursor(token: string): CursorRow | undefined;
  snapshot(id: string | null): SnapshotRow | undefined;
  insertSnapshot(row: SnapshotRow): void;
  changes(position: number, limit: number): SyncChange[];
}
export interface SyncAuthorization extends UsageAuthorization {
  fingerprint(id: string): string;
  cap(id: string, activity: Activity): PresentationCap | null;
  project(id: string, activity: Activity): Activity | null;
}
export interface SyncSources { list(deviceId?: string, now?: number): SourceObservation[] }
export interface SyncUsage {
  list(now?: number): UsageView[];
  forDevice(id: string, authorization: UsageAuthorization, now?: number): Array<{ id: string; value: UsageView }>;
}

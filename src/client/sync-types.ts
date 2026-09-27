export type SyncKind = "activity" | "source" | "usage";
export interface SyncItem { kind: SyncKind; id: string; value: unknown }
export interface SyncChange { sequence: number; kind: SyncKind; id: string; operation: "upsert" | "remove"; value?: unknown }
export interface SnapshotPage {
  schema_version: "1.2.0"; snapshot_id: string; authorization: string; watermark: number;
  offset: number; total: number; items: SyncItem[]; complete: boolean;
  next_page: string | null; cursor: string | null; expires_at: string;
}
export interface DeltaPage {
  schema_version: "1.2.0"; authorization: string; from: number; through: number;
  changes: SyncChange[]; cursor: string; has_more: boolean;
}

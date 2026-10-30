export interface CursorRow {
  token: string; device_id: string; fingerprint: string; kind: "snapshot" | "delta";
  snapshot_id: string | null; position: number; expires_at: string; visible_json: string;
}
export interface SnapshotRow { id: string; device_id: string; fingerprint: string; watermark: number; items_json: string; expires_at: string; item_count?: number; authorization_revision?: number; policy_revision?: number }

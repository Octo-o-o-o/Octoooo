import type { DeltaPage, SnapshotPage, SyncItem } from "./sync-types.js";

/** Stores projected values only. Call invalidate immediately on 401/403/resync_required or binding changes. */
export class SyncCache {
  private epoch = 0;
  private values = new Map<string, SyncItem>();
  private pending: { id: string; authorization: string; total: number; watermark: number; items: SyncItem[] } | null = null;
  private committedCursor: string | null = null;
  private fingerprint: string | null = null;
  private sequence = 0;
  begin(): number { this.invalidate(); return this.epoch; }
  invalidate(): void {
    this.epoch += 1; this.values.clear(); this.pending = null;
    this.committedCursor = null; this.fingerprint = null; this.sequence = 0;
  }
  get cursor(): string | null { return this.committedCursor; }
  list(): SyncItem[] { return [...this.values.values()]; }
  acceptSnapshot(epoch: number, page: SnapshotPage): boolean {
    if (epoch !== this.epoch || this.committedCursor !== null) return false;
    if (page.schema_version !== "1.2.0" || !Number.isSafeInteger(page.total) || page.total < 0 ||
        !Number.isSafeInteger(page.offset) || page.offset < 0 || !Number.isSafeInteger(page.watermark) || page.watermark < 0 ||
        Date.parse(page.expires_at) <= Date.now() || !Number.isFinite(Date.parse(page.expires_at))) return this.fail();
    if (this.pending === null) {
      if (page.offset !== 0) return this.fail();
      this.pending = { id: page.snapshot_id, authorization: page.authorization, total: page.total, watermark: page.watermark, items: [] };
    }
    const pending = this.pending;
    if (page.snapshot_id !== pending.id || page.authorization !== pending.authorization || page.total !== pending.total ||
        page.watermark !== pending.watermark || page.offset !== pending.items.length || page.offset + page.items.length > page.total ||
        (page.complete ? page.next_page !== null || !page.cursor : page.cursor !== null || !page.next_page || page.items.length === 0)) return this.fail();
    const keys = new Set(pending.items.map((item) => `${item.kind}:${item.id}`));
    for (const item of page.items) {
      const key = `${item.kind}:${item.id}`;
      if (!this.validItem(item) || keys.has(key)) return this.fail();
      keys.add(key); pending.items.push(structuredClone(item));
    }
    if (page.complete) {
      if (pending.items.length !== pending.total) return this.fail();
      this.values = new Map(pending.items.map((item) => [`${item.kind}:${item.id}`, item]));
      this.committedCursor = page.cursor; this.fingerprint = pending.authorization;
      this.sequence = pending.watermark; this.pending = null;
    }
    return true;
  }
  acceptDelta(epoch: number, requestedCursor: string, page: DeltaPage): boolean {
    if (epoch !== this.epoch || requestedCursor !== this.committedCursor) return false;
    if (page.schema_version !== "1.2.0" || page.authorization !== this.fingerprint || page.from !== this.sequence ||
        !Number.isSafeInteger(page.through) || page.through < page.from || !page.cursor) return this.fail();
    const values = new Map(this.values); let previous = page.from;
    for (const change of page.changes) {
      if (!Number.isSafeInteger(change.sequence) || change.sequence <= previous || change.sequence > page.through ||
          !["activity", "source", "usage"].includes(change.kind) || typeof change.id !== "string" ||
          !["upsert", "remove"].includes(change.operation)) return this.fail();
      previous = change.sequence; const key = `${change.kind}:${change.id}`;
      if (change.operation === "remove") values.delete(key);
      else {
        const item = { kind: change.kind, id: change.id, value: change.value };
        if (!this.validItem(item)) return this.fail();
        values.set(key, structuredClone(item));
      }
    }
    this.values = values; this.sequence = page.through; this.committedCursor = page.cursor;
    return true;
  }
  private validItem(item: SyncItem): boolean {
    return ["activity", "source", "usage"].includes(item.kind) && typeof item.id === "string" &&
      item.id.length > 0 && item.value !== null && typeof item.value === "object" && !Array.isArray(item.value);
  }
  private fail(): false { this.invalidate(); return false; }
}

export interface Projection {
  title?: string;
  body?: string;
  status?: string;
  read_at?: string | null;
  provider?: string;
  account?: string;
  account_label?: string;
  window?: string;
  window_minutes?: number;
  resets_at?: string;
  metric?: string;
  value?: number | null;
  observed_at?: string;
  source_observed_at?: string;
  received_at?: string;
  stale?: boolean;
  availability?: string;
  source_id?: string;
  source?: string;
  native_id?: string;
  parent_native_id?: string;
}
export interface SyncItem { kind: string; id: string; value: Projection; }
export interface SnapshotPage {
  schema_version: string;
  snapshot_id: string;
  authorization: string;
  watermark: number;
  offset: number;
  total: number;
  items: SyncItem[];
  complete: boolean;
  next_page: string | null;
  cursor: string | null;
  expires_at: string;
}
export interface SyncChange { sequence: number; operation: string; kind: string; id: string; value?: Projection; }
export interface DeltaPage { schema_version: string; authorization: string; from: number; through: number; changes: SyncChange[]; cursor: string; has_more: boolean; }
export function itemKey(item: SyncItem): string { return `${item.kind}:${item.id}`; }
export function copyItem(item: SyncItem): SyncItem { return JSON.parse(JSON.stringify(item)) as SyncItem; }
export class SyncCache {
  epoch: number = 0;
  cursor: string | null = null;
  authorization: string | null = null;
  sequence: number = 0;
  private values: Map<string, SyncItem> = new Map();
  private pending: SnapshotPage | null = null;
  private staged: SyncItem[] = [];
  private stagedKeys: Set<string> = new Set();
  items(): SyncItem[] { return Array.from(this.values.values()).map((item: SyncItem): SyncItem => copyItem(item)); }
  invalidate(): number {
    this.epoch++; this.cursor = null; this.authorization = null; this.sequence = 0;
    this.values.clear(); this.pending = null; this.staged = []; this.stagedKeys.clear(); return this.epoch;
  }
  private fail(): boolean { this.invalidate(); return false; }
  private valid(item: SyncItem): boolean {
    return ['activity', 'source', 'usage'].includes(item.kind) && typeof item.id === 'string' && item.id.length > 0 &&
      typeof item.value === 'object' && item.value !== null && !Array.isArray(item.value);
  }
  snapshot(page: SnapshotPage, epoch: number, now: number = Date.now()): boolean {
    if (epoch !== this.epoch || this.cursor !== null) return false;
    if (page.schema_version !== '1.2.0' || !Number.isSafeInteger(page.total) || page.total < 0 ||
      !Number.isSafeInteger(page.offset) || page.offset < 0 || !Number.isSafeInteger(page.watermark) || page.watermark < 0 ||
      !Number.isFinite(Date.parse(page.expires_at)) || Date.parse(page.expires_at) <= now || !Array.isArray(page.items)) return this.fail();
    if (this.pending === null) { if (page.offset !== 0) return this.fail(); this.pending = page; }
    const p = this.pending;
    if (p.snapshot_id !== page.snapshot_id || p.authorization !== page.authorization || p.total !== page.total ||
      p.watermark !== page.watermark || page.offset !== this.staged.length || page.offset + page.items.length > page.total) return this.fail();
    if (page.complete) {
      if (page.next_page !== null || typeof page.cursor !== 'string' || page.cursor.length === 0) return this.fail();
    } else if (page.cursor !== null || typeof page.next_page !== 'string' || page.next_page.length === 0 || page.items.length === 0) return this.fail();
    const keys = this.stagedKeys;
    for (const item of page.items) {
      const key = itemKey(item);
      if (!this.valid(item) || keys.has(key)) return this.fail();
      keys.add(key); this.staged.push(copyItem(item));
    }
    if (page.complete) {
      if (this.staged.length !== page.total) return this.fail();
      this.values.clear(); this.staged.forEach((item: SyncItem): void => { this.values.set(itemKey(item), item); });
      this.cursor = page.cursor; this.authorization = page.authorization; this.sequence = page.watermark;
      this.pending = null; this.staged = []; this.stagedKeys.clear();
    }
    return true;
  }
  delta(page: DeltaPage, epoch: number, requested: string): boolean {
    if (epoch !== this.epoch || requested !== this.cursor) return false;
    if (page.schema_version !== '1.2.0' || page.authorization !== this.authorization || page.from !== this.sequence ||
      !Number.isSafeInteger(page.through) || page.through < page.from || typeof page.cursor !== 'string' || page.cursor.length === 0 || !Array.isArray(page.changes)) return this.fail();
    const next = new Map<string, SyncItem>(this.values); let previous = page.from;
    for (const change of page.changes) {
      if (!Number.isSafeInteger(change.sequence) || change.sequence <= previous || change.sequence > page.through ||
        !['activity', 'source', 'usage'].includes(change.kind) || typeof change.id !== 'string' || change.id.length === 0) return this.fail();
      previous = change.sequence; const key = `${change.kind}:${change.id}`;
      if (change.operation === 'remove') next.delete(key);
      else if (change.operation === 'upsert' && change.value !== undefined) {
        const item: SyncItem = { kind: change.kind, id: change.id, value: change.value };
        if (!this.valid(item)) return this.fail(); next.set(key, copyItem(item));
      } else return this.fail();
    }
    this.values = next; this.cursor = page.cursor; this.sequence = page.through; return true;
  }
}
export function usageLabel(item: SyncItem): string {
  const value = item.value.value;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return '未知';
  const window = String(item.value.window ?? '');
  if (window.startsWith('money:')) return `${window.endsWith(':usd') ? '$' : '¥'}${value.toFixed(2)}`;
  const metric = item.value.metric ?? 'used_percent';
  if (metric === 'token_count') {
    const n = Math.round(value);
    if (n >= 10000) {
      const wan = n / 10000;
      const text = wan >= 100 ? String(Math.round(wan)) : wan.toFixed(1).replace(/\.0$/, '');
      return `${text} 万 token`;
    }
    return `${n} token`;
  }
  if (metric === 'used_percent') return `已用 ${Math.round(value * 10) / 10}%`;
  return '未知';
}
export function usageStale(item: SyncItem, now: number = Date.now()): boolean {
  const observed = item.value.observed_at === undefined ? NaN : Date.parse(item.value.observed_at);
  return item.value.stale === true || !Number.isFinite(observed) || now < observed || now - observed > 300000;
}

import { SurfaceState } from './SurfaceClient';
import { SyncItem, usageLabel } from './SyncCache';
export interface GT3Request { type: string; request_id: string; page: number; snapshot?: string; }
export interface GT3Row { id: string; kind: string; title: string; value: number | null; observed_at: string | null; usage_label?: string; }
export interface GT3Page {
  schema: string; type: string; request_id: string; snapshot: string; page: number; pages: number;
  total: number; rows: GT3Row[]; connected: boolean; expires_at: number;
}
export class GT3Protocol {
  private snapshot: string = '';
  private serial: number = 0;
  private rows: GT3Row[] = [];
  private signature: string = '';
  private connected: boolean = false;
  receipts: number = 0;
  update(state: SurfaceState): void {
    const rows: GT3Row[] = state.connected ? state.items.map((item: SyncItem): GT3Row => {
      const usage = item.kind === 'usage';
      return { id: item.id, kind: item.kind, title: usage ? '订阅用量' : (item.kind === 'activity' ? '有事项待查看' : '来源状态'),
        usage_label: usage ? usageLabel(item) : undefined,
        value: usage && (item.value.metric ?? 'used_percent') === 'used_percent' && typeof item.value.value === 'number' && Number.isFinite(item.value.value) && item.value.value >= 0 ? item.value.value : null,
        observed_at: usage ? (item.value.observed_at ?? null) : (item.value.source_observed_at ?? null) };
    }) : [];
    const signature = JSON.stringify(rows) + String(state.connected);
    if (signature !== this.signature) {
      this.signature = signature; this.rows = rows; this.connected = state.connected;
      this.serial++; this.snapshot = `${Date.now()}-${this.serial}`;
    }
  }
  respond(request: GT3Request, now: number = Date.now()): GT3Page | null {
    if (request.type === 'receipt') { if (request.snapshot === this.snapshot) this.receipts++; return null; }
    if (request.type !== 'view.request' || typeof request.request_id !== 'string' || request.request_id.length < 1 || request.request_id.length > 80 ||
      !Number.isInteger(request.page) || request.page < 0) throw new Error('Unsupported read-only request');
    const pages = Math.max(1, Math.ceil(this.rows.length / 3));
    if (request.page >= pages || (request.page > 0 && request.snapshot !== this.snapshot)) throw new Error('Snapshot changed; restart at page zero');
    return { schema: 'octoooo.gt3.v1', type: 'view.page', request_id: request.request_id, snapshot: this.snapshot,
      page: request.page, pages: pages, total: this.rows.length, rows: this.rows.slice(request.page * 3, request.page * 3 + 3),
      connected: this.connected, expires_at: now + 30000 };
  }
  headline(): GT3Row[] { return this.rows.slice(0, 3); }
  notice(): [string, string] {
    if (!this.connected) return ['Octoooo', '伴机未连接，手表只显示过期或空状态'];
    if (this.rows.length === 0) return ['Octoooo', '已连接 · 暂无事项'];
    const first = this.rows[0];
    const extra = this.rows.length > 1 ? ` · 另有${this.rows.length - 1}项` : '';
    const value = first.usage_label !== undefined ? `${first.title} ${first.usage_label}` : first.value === null ? first.title : `${first.title} ${String(first.value)}%`;
    return ['Octoooo', `${value}${extra}`];
  }
}

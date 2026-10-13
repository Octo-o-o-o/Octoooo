import { validR6Contract } from "@anyvia/contracts/browser";

type Item = { kind: string; id: string; value: Record<string, unknown> };
type Snapshot = { schema_version: string; snapshot_id: string; authorization: string; watermark: number; offset: number;
  total: number; items: Item[]; complete: boolean; next_page: string | null; cursor: string | null; expires_at: string };
type Delta = { authorization: string; from: number; through: number; cursor: string;
  changes: Array<{ sequence: number; kind: string; id: string; operation: string; value?: Record<string, unknown> }> };

/** Small read-only example, not a gateway/client SDK. Inputs must already be server-authorized projections. */
export class Replica {
  epoch = 0;
  items: Item[] = [];
  cursor: string | null = null;
  private pending: Snapshot | null = null;
  private authorization: string | null = null;
  private sequence = 0;
  invalidate(): false {
    this.epoch++; this.items = []; this.cursor = null; this.pending = null; this.authorization = null; this.sequence = 0;
    return false;
  }
  snapshot(value: unknown, epoch: number, now: number): boolean {
    if (epoch !== this.epoch || this.cursor !== null) return false;
    if (!validR6Contract("snapshot-page", value)) return this.invalidate();
    const page = value as Snapshot;
    if (Date.parse(page.expires_at) <= now) return this.invalidate();
    const prior = this.pending;
    if ((!prior && page.offset !== 0) || (prior && (page.snapshot_id !== prior.snapshot_id || page.authorization !== prior.authorization ||
      page.watermark !== prior.watermark || page.total !== prior.total || page.offset !== prior.items.length)) ||
      page.offset + page.items.length > page.total || (page.complete
        ? page.next_page !== null || !page.cursor || page.offset + page.items.length !== page.total
        : page.cursor !== null || !page.next_page || page.items.length === 0)) return this.invalidate();
    const all = [...(prior?.items ?? []), ...page.items];
    if (new Set(all.map((item) => `${item.kind}:${item.id}`)).size !== all.length) return this.invalidate();
    if (page.complete) {
      this.items = structuredClone(all); this.cursor = page.cursor; this.authorization = page.authorization;
      this.sequence = page.watermark; this.pending = null;
    } else this.pending = { ...structuredClone(page), items: structuredClone(all) };
    return true;
  }
  delta(value: unknown, epoch: number, requestedCursor: string | null): boolean {
    if (epoch !== this.epoch || requestedCursor !== this.cursor || !requestedCursor) return false;
    if (!validR6Contract("delta-page", value)) return this.invalidate();
    const page = value as Delta;
    if (page.authorization !== this.authorization || page.from !== this.sequence || page.through < page.from) return this.invalidate();
    const next = new Map(this.items.map((item) => [`${item.kind}:${item.id}`, item]));
    let previous = page.from;
    for (const change of page.changes) {
      if (change.sequence <= previous || change.sequence > page.through) return this.invalidate();
      previous = change.sequence;
      const key = `${change.kind}:${change.id}`;
      if (change.operation === "remove") next.delete(key);
      else next.set(key, { kind: change.kind, id: change.id, value: structuredClone(change.value!) });
    }
    this.items = [...next.values()]; this.sequence = page.through; this.cursor = page.cursor;
    return true;
  }
}

import { randomUUID } from "node:crypto";
import type { Store } from "../../store.js";
import { DELIVERY_UUID, SourceDeliveryError, type SourceDeliveryReceipt } from "@anyvia/contracts/source-delivery";
import type { SourceDeliveryRepository, DeliveryRow } from "../../modules/source-delivery/ports/repository.js";
interface SqlRow { source_id: string; delivery_id: string; payload_digest: string; activity_id: string; accepted_at: string; receiver_epoch: string; event_id: string; state: DeliveryRow["state"] }
export function sourceDeliveryDeviceCredentialExists(store: Store, digest: string): boolean {
  return !!store.database.prepare("SELECT 1 FROM devices WHERE token_hash=? LIMIT 1").get(digest);
}
function row(r: SqlRow): DeliveryRow {
  return { receipt: { protocol: "anyvia.source-delivery/1", sourceId: r.source_id, deliveryId: r.delivery_id,
    payloadDigest: r.payload_digest, activityId: r.activity_id, acceptedAt: r.accepted_at, receiverEpoch: r.receiver_epoch, status: "accepted" }, eventId: r.event_id, state: r.state };
}
export class SqliteSourceDeliveryRepository implements SourceDeliveryRepository {
  private readonly db;
  constructor(private readonly store: Store) {
    this.db = store.database;
    const receiverExists = !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='source_delivery_receiver'").get();
    const ledgerExists = !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='source_deliveries'").get();
    if (ledgerExists && !receiverExists) throw new SourceDeliveryError("history_unavailable");
    if (receiverExists) this.epoch();
    this.store.runInTransaction(() => {
    this.db.exec(`CREATE TABLE IF NOT EXISTS source_delivery_receiver (id INTEGER PRIMARY KEY CHECK(id=1), epoch TEXT NOT NULL, available INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS source_deliveries (source_id TEXT NOT NULL, delivery_id TEXT NOT NULL, payload_digest TEXT NOT NULL,
      activity_id TEXT NOT NULL, accepted_at TEXT NOT NULL, receiver_epoch TEXT NOT NULL, event_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('pending','sending','published','unknown')), PRIMARY KEY(source_id,delivery_id));
      CREATE INDEX IF NOT EXISTS source_deliveries_pending ON source_deliveries(state);`);
    if (!receiverExists) this.db.prepare("INSERT INTO source_delivery_receiver VALUES (1,?,1)").run(randomUUID());
    if (receiverExists && !ledgerExists) this.db.prepare("UPDATE source_delivery_receiver SET available=0").run();
    this.db.prepare("UPDATE source_deliveries SET state='unknown' WHERE state='sending'").run();
    });
  }
  transaction<T>(f: () => T): T { try { return this.store.runInTransaction(f); } catch (error) { if (error instanceof SourceDeliveryError) throw error; throw new SourceDeliveryError("history_unavailable"); } }
  epoch() { const r = this.db.prepare("SELECT epoch,available FROM source_delivery_receiver WHERE id=1").get() as { epoch: string; available: number } | undefined;
    if (!r || !DELIVERY_UUID.test(r.epoch) || (r.available !== 0 && r.available !== 1)) throw new SourceDeliveryError("history_unavailable"); return { epoch: r.epoch, available: r.available === 1 }; }
  find(source: string, id: string): DeliveryRow | null { const r = this.db.prepare("SELECT * FROM source_deliveries WHERE source_id=? AND delivery_id=?").get(source,id) as SqlRow | undefined; return r ? row(r) : null; }
  count(): number { return (this.db.prepare("SELECT count(*) AS n FROM source_deliveries").get() as { n: number }).n; }
  insert(r: SourceDeliveryReceipt, eventId: string): void { this.db.prepare("INSERT INTO source_deliveries VALUES (?,?,?,?,?,?,?,'pending')").run(r.sourceId,r.deliveryId,r.payloadDigest,r.activityId,r.acceptedAt,r.receiverEpoch,eventId); }
  pending(excludedSources: readonly string[] = []): DeliveryRow[] {
    const exclusion = excludedSources.length ? ` AND source_id NOT IN (${excludedSources.map(() => "?").join(",")})` : "";
    return (this.db.prepare(`SELECT * FROM source_deliveries WHERE state='pending'${exclusion} ORDER BY rowid LIMIT 64`).all(...excludedSources) as SqlRow[]).map(row);
  }
  claim(source: string, id: string): boolean { return this.db.prepare("UPDATE source_deliveries SET state='sending' WHERE source_id=? AND delivery_id=? AND state='pending'").run(source,id).changes === 1; }
  finish(source: string, id: string, state: "published" | "unknown"): void { this.db.prepare("UPDATE source_deliveries SET state=? WHERE source_id=? AND delivery_id=? AND state='sending'").run(state,source,id); }
  event(id: string) { return this.store.getEvent(id); }
}

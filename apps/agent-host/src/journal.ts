import type Database from "better-sqlite3";
import { statSync } from "node:fs";
import { HostError, canonicalHost, decimal, type ExecutionTicket, type Receipt } from "@anyvia/contracts/host";

export interface InboxEntry { effect_id: string; digest: string; phase: Receipt["phase"] | "blocked"; ticket: ExecutionTicket; payload: unknown; boot_id: string; terminal: Receipt | null }
/** FULL synchronous transactions make the durable ACK follow actual journal commit. */
export class HostJournal {
  constructor(readonly db: Database.Database, readonly identity: { tenant: string; node: string }, readonly maxBytes = 1073741824) {
    db.pragma("journal_mode=WAL"); db.pragma("synchronous=FULL"); db.pragma("foreign_keys=ON");
    db.exec(`CREATE TABLE IF NOT EXISTS identity(singleton INTEGER PRIMARY KEY CHECK(singleton=1),tenant TEXT NOT NULL,node TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS inbox(effect_id TEXT PRIMARY KEY,digest TEXT NOT NULL,phase TEXT NOT NULL,ticket TEXT NOT NULL,payload TEXT NOT NULL,boot_id TEXT NOT NULL,terminal TEXT);
      CREATE TABLE IF NOT EXISTS journal(seq INTEGER PRIMARY KEY,receipt TEXT NOT NULL,acknowledged INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS cursor(stream_id TEXT PRIMARY KEY,generation TEXT NOT NULL,seq TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS stream_frames(stream_id TEXT NOT NULL,seq TEXT NOT NULL,digest TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(stream_id,seq));
      CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY,data TEXT NOT NULL,acknowledged INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS meta(singleton INTEGER PRIMARY KEY CHECK(singleton=1),next_seq INTEGER NOT NULL,quarantined INTEGER NOT NULL);
      INSERT OR IGNORE INTO meta VALUES(1,1,0);`);
    const old = db.prepare("SELECT tenant,node FROM identity WHERE singleton=1").get() as { tenant: string; node: string } | undefined;
    if (old && (old.tenant !== identity.tenant || old.node !== identity.node)) throw new HostError("TENANT_MISMATCH");
    if (!old) db.prepare("INSERT INTO identity VALUES(1,?,?)").run(identity.tenant, identity.node);
    const check = db.pragma("quick_check", { simple: true }); if (check !== "ok") throw new HostError("RESTORE_QUARANTINED");
  }
  available(): boolean { const wal = this.db.name && this.db.name !== ":memory:" ? (() => { try { return statSync(`${this.db.name}-wal`).size; } catch { return 0; } })() : 0; return wal + Number(this.db.pragma("page_count", { simple: true })) * Number(this.db.pragma("page_size", { simple: true })) < this.maxBytes * 0.9 && (this.db.prepare("SELECT quarantined FROM meta").get() as { quarantined: number }).quarantined === 0; }
  stats(): { journal_bytes: number; unresolved: number; pending_receipts: number } { let wal = 0; try { if (this.db.name !== ":memory:") wal = statSync(`${this.db.name}-wal`).size; } catch { /* An absent WAL contributes zero. */ } const counts = this.db.prepare("SELECT (SELECT count(*) FROM inbox WHERE terminal IS NULL) AS unresolved,(SELECT count(*) FROM journal WHERE acknowledged=0) AS pending_receipts").get() as { unresolved: number; pending_receipts: number }; return { journal_bytes: wal + Number(this.db.pragma("page_count", { simple: true })) * Number(this.db.pragma("page_size", { simple: true })), ...counts }; }
  quarantine(): void { this.db.prepare("UPDATE meta SET quarantined=1").run(); }
  get(id: string): InboxEntry | null {
    const row = this.db.prepare("SELECT * FROM inbox WHERE effect_id=?").get(id) as { effect_id: string; digest: string; phase: InboxEntry["phase"]; ticket: string; payload: string; boot_id: string; terminal: string | null } | undefined;
    return row ? { ...row, ticket: JSON.parse(row.ticket) as ExecutionTicket, payload: JSON.parse(row.payload) as unknown, terminal: row.terminal ? JSON.parse(row.terminal) as Receipt : null } : null;
  }
  receive(ticket: ExecutionTicket, payload: unknown, bootId: string): { entry: InboxEntry; duplicate: boolean } {
    if (ticket.tenant_id !== this.identity.tenant || ticket.target.target_kind === "infrastructure" || ticket.target.node_id !== this.identity.node) throw new HostError("TENANT_MISMATCH");
    return this.db.transaction(() => {
      const old = this.get(ticket.effect_id); if (old) { if (old.digest !== ticket.binding_digest || canonicalHost(old.ticket) !== canonicalHost(ticket)) throw new HostError("IDEMPOTENCY_CONFLICT"); return { entry: old, duplicate: true }; }
      if (!this.available() || (this.db.prepare("SELECT count(*) AS n FROM inbox WHERE terminal IS NULL").get() as { n: number }).n >= (["approval", "cancel"].includes(ticket.operation) ? 16 : 12)) throw new HostError("CAPACITY_EXHAUSTED");
      this.db.prepare("INSERT INTO inbox VALUES(?,?,'received',?,?,?,NULL)").run(ticket.effect_id, ticket.binding_digest, canonicalHost(ticket), canonicalHost(payload), bootId);
      return { entry: this.get(ticket.effect_id)!, duplicate: false };
    }).immediate();
  }
  handoff(id: string, bootId: string): boolean { return this.db.transaction(() => this.db.prepare("UPDATE inbox SET phase='handoff_intent' WHERE effect_id=? AND phase='received' AND boot_id=?").run(id, bootId).changes === 1).immediate(); }
  append(receipt: Omit<Receipt, "journal_seq">): Receipt {
    try { return this.db.transaction(() => {
      const row = this.db.prepare("SELECT next_seq FROM meta").get() as { next_seq: number }; if (!Number.isSafeInteger(row.next_seq)) throw new HostError("CAPACITY_EXHAUSTED");
      const complete: Receipt = { ...receipt, journal_seq: String(row.next_seq) }; const entry = this.get(receipt.effect_id); if (!entry || entry.digest !== receipt.binding_digest) throw new HostError("TARGET_CHANGED");
      if (receipt.phase === "terminal" && receipt.outcome !== "unknown" && entry.terminal) { const comparable = (value: Partial<Receipt>) => canonicalHost(Object.fromEntries(Object.entries(value).filter(([key]) => !["journal_seq", "event_id"].includes(key)))); if (comparable(entry.terminal) !== comparable(receipt)) { this.quarantine(); throw new HostError("RECEIPT_CONFLICT"); } return entry.terminal; }
      this.db.prepare("UPDATE meta SET next_seq=next_seq+1").run(); this.db.prepare("INSERT INTO journal(seq,receipt) VALUES(?,?)").run(row.next_seq, canonicalHost(complete));
      if (receipt.phase !== "received" && !entry.terminal) this.db.prepare("UPDATE inbox SET phase=?,terminal=coalesce(?,terminal) WHERE effect_id=?").run(receipt.phase, receipt.phase === "terminal" && receipt.outcome !== "unknown" ? canonicalHost(complete) : null, receipt.effect_id);
      return complete;
    }).immediate(); } catch (error) { if (error instanceof HostError && error.code === "RECEIPT_CONFLICT") this.quarantine(); throw error; }
  }
  queueNotification(id: string, value: unknown): void { const data = canonicalHost(value); this.db.transaction(() => { const old = this.db.prepare("SELECT data FROM notifications WHERE id=?").get(id) as { data: string } | undefined; if (old) { if (old.data !== data) throw new HostError("IDEMPOTENCY_CONFLICT"); return; } if (!this.available()) throw new HostError("CAPACITY_EXHAUSTED"); this.db.prepare("INSERT INTO notifications(id,data) VALUES(?,?)").run(id,data); }).immediate(); }
  pendingNotifications(): Array<{ id: string; value: unknown }> { return (this.db.prepare("SELECT id,data FROM notifications WHERE acknowledged=0 LIMIT 16").all() as Array<{ id: string; data: string }>).map(row => ({ id: row.id, value: JSON.parse(row.data) })); }
  acknowledgeMany(sequences: string[]): void { if (!sequences.length || sequences.length > 16) throw new HostError("INVALID_REQUEST"); this.db.transaction(() => { for (const sequence of sequences) this.acknowledge(sequence); }).immediate(); }
  acknowledgeNotification(id: string): void { this.db.prepare("UPDATE notifications SET acknowledged=1 WHERE id=?").run(id); }
  pendingReceipts(limit = 100): Receipt[] { return (this.db.prepare("SELECT receipt FROM journal WHERE acknowledged=0 ORDER BY seq LIMIT ?").all(limit) as Array<{ receipt: string }>).map(row => JSON.parse(row.receipt) as Receipt); }
  acknowledge(sequence: string): void { const value = BigInt(decimal(sequence)); if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new HostError("INVALID_REQUEST"); this.db.prepare("UPDATE journal SET acknowledged=1 WHERE seq=?").run(Number(value)); }
  unresolved(): InboxEntry[] { return (this.db.prepare("SELECT effect_id FROM inbox WHERE terminal IS NULL").all() as Array<{ effect_id: string }>).map(row => this.get(row.effect_id)!); }
  close(): void { this.db.close(); }
}

import Database from "better-sqlite3";
import type { PersonalRecord } from "@anyvia/contracts/types";

export const personalSearchDefaultBudget = 512 * 1024 * 1024;
export class PersonalSearchBudgetError extends Error { constructor() { super("Personal search memory budget exhausted"); } }
export interface PersonalSearchHit { id: string; revision: number; updated: number }
export interface PersonalSearchOptions { budgetBytes?: number; batchSize?: number }

/** Derived plaintext never touches a file. No vault key, authority or record payload is retained here. */
export class PersonalSearchIndex {
  private readonly db: Database.Database;
  private closed = false;
  private allocatedBytes = 0;
  private inBatch = false;
  private readonly insertRecord: Database.Statement;
  constructor(readonly budgetBytes = personalSearchDefaultBudget) {
    if (!Number.isSafeInteger(budgetBytes) || budgetBytes < 64 * 1024 || budgetBytes > personalSearchDefaultBudget) throw new Error("Invalid personal search budget");
    this.db = new Database(":memory:");
    try {
      this.db.pragma("temp_store = MEMORY");
      const compile = this.db.pragma("compile_options") as Array<{ compile_options: string }>;
      if (compile.some(row => row.compile_options === "TEMP_STORE=0")) throw new Error("SQLite cannot guarantee memory-only temporary storage");
      this.db.pragma("page_size = 4096");
      // Persistent page allocation is bounded independently of the conservative transient reservation.
      this.db.pragma(`max_page_count = ${Math.floor(budgetBytes / 4096 / 2)}`);
      this.db.exec(`CREATE TABLE docs(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,updated INTEGER NOT NULL,expires INTEGER,haystack TEXT NOT NULL);
        CREATE INDEX docs_order ON docs(updated DESC,id ASC);
        CREATE VIRTUAL TABLE terms USING fts5(haystack,content='docs',content_rowid='rowid',tokenize='trigram',detail=none);
        CREATE TRIGGER docs_terms AFTER INSERT ON docs BEGIN INSERT INTO terms(rowid,haystack) VALUES(NEW.rowid,NEW.haystack); END;`);
      if ((this.db.pragma("database_list") as Array<{ file: string }>).some(row => row.file !== "")) throw new Error("Personal search storage is not memory-only");
      this.insertRecord = this.db.prepare("INSERT INTO docs(id,revision,updated,expires,haystack) VALUES(?,?,?,?,?)");
      this.measure();
    } catch (error) {
      this.db.close();
      if (error && typeof error === "object" && "code" in error && error.code === "SQLITE_FULL") throw new PersonalSearchBudgetError();
      throw error;
    }
  }
  static transientBytes(record: PersonalRecord): number { return Buffer.byteLength(`${record.text}\n${record.semanticKey}`, "utf8") * 48 + 4096; }
  batch(action: () => void): void {
    if (this.closed || this.inBatch) throw new Error("Invalid search batch");
    try { this.db.transaction(() => { this.inBatch = true; try { action(); } finally { this.inBatch = false; } })(); }
    catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "SQLITE_FULL") throw new PersonalSearchBudgetError();
      throw error;
    }
    finally { this.measure(); }
    if (this.reservedBytes() > this.budgetBytes) throw new PersonalSearchBudgetError();
  }
  private measure(): void { this.allocatedBytes = Number(this.db.pragma("page_count", { simple: true })) * 4096; }
  append(record: PersonalRecord): void {
    if (this.closed) throw new Error("Personal search index closed");
    const haystack = `${record.text}\n${record.semanticKey}`.toLowerCase();
    // Covers term expansion and native allocation headroom; measured pages are checked as well.
    const cost = PersonalSearchIndex.transientBytes(record);
    if (this.reservedBytes() + cost > this.budgetBytes) throw new PersonalSearchBudgetError();
    try {
      this.insertRecord.run(record.id, record.revision, record.updatedAt, record.validUntil, haystack);
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "SQLITE_FULL") throw new PersonalSearchBudgetError();
      throw error;
    }
    if (!this.inBatch) this.measure();
    if (this.reservedBytes() > this.budgetBytes) throw new PersonalSearchBudgetError();
  }
  search(query: string, limit: number, includeInactive: boolean, time: number, after: PersonalSearchHit | null): PersonalSearchHit[] {
    const trigram = Array.from(query).length >= 3;
    const where = `(? OR d.expires IS NULL OR d.expires>?) AND (? IS NULL OR d.updated<? OR (d.updated=? AND d.id>?))`;
    const args = [includeInactive ? 1 : 0, time, after?.updated ?? null, after?.updated ?? null, after?.updated ?? null, after?.id ?? ""];
    const tail = " ORDER BY d.updated DESC,d.id ASC LIMIT ?";
    if (trigram) return this.db.prepare(`SELECT d.id,d.revision,d.updated FROM terms JOIN docs d ON d.rowid=terms.rowid
      WHERE terms MATCH ? AND instr(d.haystack,?)>0 AND ${where}${tail}`).all(`"${Array.from(query).slice(0, 3).join("").replaceAll('"', '""')}"`, query, ...args, limit) as PersonalSearchHit[];
    return this.db.prepare(`SELECT d.id,d.revision,d.updated FROM docs d WHERE (?='' OR instr(d.haystack,?)>0) AND ${where}${tail}`)
      .all(query, query, ...args, limit) as PersonalSearchHit[];
  }
  bytes(): number { return this.closed ? 0 : this.allocatedBytes; }
  reservedBytes(): number { return this.bytes() * 2; }
  close(): void { if (!this.closed) { this.closed = true; this.db.close(); } }
}

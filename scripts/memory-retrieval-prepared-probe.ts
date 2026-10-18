import { probeContainsIdentifier, probeIdentifiers, probeTerms, type ProbeDocument } from "./memory-retrieval-probe.js";

/** Offline fixed-allowed-set coverage probe. Public algorithm only; no Vault authority.
 * Whole source fields remain available. Shared term postings avoid retaining a
 * second full haystack and an independent string Set for every document.
 * This is NOT the shared-budget/lifecycle product adapter required by P1. */
export class PreparedCoverageProbe {
  private rows: ProbeDocument[] = [];
  private postings = new Map<string, Uint32Array>();
  private reservation = 0;
  private closed = false;
  constructor(documents: readonly ProbeDocument[], readonly budgetBytes = 512 * 1024 * 1024) {
    if (!Number.isSafeInteger(budgetBytes) || budgetBytes < 65536 || budgetBytes > 512 * 1024 * 1024) throw new Error("invalid_budget");
    const build = this.build(documents);
    while (!build.next().done) { /* synchronous compatibility probe */ }
  }
  /** Offline preparation yields between complete documents/compaction batches.
   * No queryable object escapes before preparation finishes. */
  static async prepare(documents: readonly ProbeDocument[], budgetBytes = 512 * 1024 * 1024) {
    const probe = new PreparedCoverageProbe([], budgetBytes);
    const build = probe.build(documents);
    while (!build.next().done) await new Promise<void>(resolve => setImmediate(resolve));
    return probe;
  }
  private *build(documents: readonly ProbeDocument[]): Generator<void> {
    // Capture every declared field before the first asynchronous yield. Caller
    // mutation must neither change a later row nor bypass whole-corpus validation.
    if (documents.length > 10000) throw new Error("unsupported_corpus");
    const snapshot = documents.map(source => Object.freeze({ id: source.id, text: source.text,
      semanticKey: source.semanticKey, updatedAt: source.updatedAt }));
    if (new Set(snapshot.map(d => d.id)).size !== snapshot.length || snapshot.some(d =>
      typeof d.id !== "string" || !d.id || d.id.length > 128 ||
      typeof d.semanticKey !== "string" || !d.semanticKey.trim() || d.semanticKey.length > 200 ||
      typeof d.text !== "string" || !d.text.trim() || Buffer.byteLength(d.text) > 65536 ||
      !Number.isSafeInteger(d.updatedAt) || d.updatedAt < 0)) throw new Error("unsupported_corpus");
    // Account for the complete captured projection before yielding or tokenizing.
    this.reservation = snapshot.reduce((sum, d) => sum + 512 + 2 * (d.text.length + d.semanticKey.length + d.id.length), 0);
    if (this.reservation > this.budgetBytes) { this.close(); throw new Error("budget_limited"); }
    const building = new Map<string, number[]>();
    try {
      for (const doc of snapshot) {
        const inputBytes = Buffer.byteLength(doc.text) + Buffer.byteLength(doc.semanticKey) + Buffer.byteLength(doc.id);
        // Preserve the preparation headroom check before normalization/tokenization.
        if (this.reservation + inputBytes * 256 + 4096 > this.budgetBytes) throw new Error("budget_limited");
        const index = this.rows.length;
        this.rows.push(doc);
        for (const word of new Set(probeTerms(`${doc.text}\n${doc.semanticKey}`))) {
          const existing = building.get(word);
          // Covers both Map nodes during compaction, UTF-16 key storage and
          // number[] plus Uint32Array overlap. An estimate, not an RSS promise.
          const additional = (existing ? 0 : 256 + word.length * 2) + 16;
          if (this.reservation + additional > this.budgetBytes) throw new Error("budget_limited");
          this.reservation += additional;
          if (existing) existing.push(index); else building.set(word, [index]);
        }
        yield;
      }
      let compacted = 0;
      for (const [word, indexes] of building) {
        this.postings.set(word, Uint32Array.from(indexes));
        if (++compacted % 128 === 0) yield;
      }
    } catch (error) { this.close(); throw error; }
    finally { building.clear(); }
  }
  rank(query: string): ProbeDocument[] {
    if (this.closed) throw new Error("probe_closed");
    if (query.length > 200 || query.includes("\0") || !query.trim()) throw new Error("unsupported_query");
    const exact = probeIdentifiers(query), terms = [...new Set(probeTerms(query))];
    if (!terms.length) return [];
    const counts = new Uint16Array(this.rows.length);
    for (const word of terms) for (const index of this.postings.get(word) ?? []) counts[index] = counts[index]! + 1;
    return this.rows.map((doc, index) => ({ doc, score: counts[index]! / terms.length }))
      .filter(row => row.score > 0 && exact.every(id =>
        probeContainsIdentifier(row.doc.text, id) || probeContainsIdentifier(row.doc.semanticKey, id)))
      .sort((a, b) => b.score - a.score || b.doc.updatedAt - a.doc.updatedAt ||
        (a.doc.id < b.doc.id ? -1 : a.doc.id > b.doc.id ? 1 : 0)).slice(0, 40).slice(0, 5).map(row => row.doc);
  }
  reservedBytes() { return this.reservation; }
  close() { this.closed = true; this.rows = []; this.postings.clear(); this.reservation = 0; }
}

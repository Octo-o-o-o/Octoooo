import Database from "better-sqlite3";

/** Offline diagnostic only. Callers supply an already authorized, single-scope snapshot.
 * No Vault/HTTP registration, private-source reader, persistent index or model calls. */
export interface ProbeDocument { id: string; text: string; semanticKey: string; updatedAt: number }
export type ProbeMode = "B0" | "B1" | "B2";
export const probeConfiguration = Object.freeze({
  version: "local-provenance-probe-v1", tokenizer: "Intl.Segmenter-zh-word-NFC-lower-v1",
  k: 5, candidateLimit: 40, maxQueryLength: 200, maxSourceBytes: 65536,
  maxBytes: 16384, relevanceLabels: "unknown-except-historical-source-references",
  tokenBudgetVerified: false, productAdoption: false,
});
const segmenter = new Intl.Segmenter("zh", { granularity: "word" });
export function probeTerms(text: string): string[] {
  return [...segmenter.segment(text.normalize("NFC").toLowerCase())]
    .filter(part => part.isWordLike).map(part => part.segment);
}
export function probeIdentifiers(query: string): string[] {
  // Exact spelling survives tokenization; no NFKC, synonym expansion or prefix match.
  return query.match(/(?<![A-Za-z0-9_.-])(?:[vV]?\d+(?:\.\d+)+|[A-Z]{2,}-\d+|[a-f0-9]{40,64})(?![A-Za-z0-9_.-])/g) ?? [];
}
export function probeContainsIdentifier(text: string, identifier: string): boolean {
  let at = text.indexOf(identifier);
  while (at !== -1) {
    const before = text[at - 1], after = text[at + identifier.length];
    if ((!before || !/[A-Za-z0-9_.-]/.test(before)) && (!after || !/[A-Za-z0-9_.-]/.test(after))) return true;
    at = text.indexOf(identifier, at + identifier.length);
  }
  return false;
}
const recent = (a: ProbeDocument, b: ProbeDocument) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const haystack = (doc: ProbeDocument) => `${doc.text}\n${doc.semanticKey}`;
const encodeTerm = (term: string) => `t${Buffer.from(term, "utf8").toString("hex")}`;
export function probeRank(documents: readonly ProbeDocument[], query: string, mode: ProbeMode,
  options: { maxDocuments?: number } = {}): ProbeDocument[] {
  if (query.length > probeConfiguration.maxQueryLength || query.includes("\0") || !query.trim()) throw new Error("unsupported_query");
  const maxDocuments = options.maxDocuments ?? 500;
  if (!Number.isSafeInteger(maxDocuments) || maxDocuments < 1 || maxDocuments > 10000) throw new Error("invalid_corpus_limit");
  if (documents.length > maxDocuments || new Set(documents.map(doc => doc.id)).size !== documents.length ||
    documents.some(doc => Buffer.byteLength(doc.text, "utf8") > probeConfiguration.maxSourceBytes)) throw new Error("unsupported_corpus");
  const docs = [...documents];
  if (mode === "B0") return docs.filter(doc => haystack(doc).toLowerCase().includes(query.toLowerCase())).sort(recent).slice(0, 5);
  const exact = probeIdentifiers(query);
  const allowed = docs.filter(doc => exact.every(identifier => probeContainsIdentifier(haystack(doc), identifier)));
  const terms = [...new Set(probeTerms(query))];
  if (!terms.length) return [];
  if (mode === "B1") {
    return allowed.map(doc => {
      const words = new Set(probeTerms(haystack(doc)));
      return { doc, coverage: terms.filter(term => words.has(term)).length / terms.length };
    }).filter(hit => hit.coverage > 0).sort((a, b) => b.coverage - a.coverage || recent(a.doc, b.doc))
      .slice(0, probeConfiguration.candidateLimit).slice(0, 5).map(hit => hit.doc);
  }
  const db = new Database(":memory:");
  try {
    db.pragma("temp_store = MEMORY");
    db.exec("CREATE VIRTUAL TABLE terms USING fts5(id UNINDEXED, words, updated UNINDEXED)");
    const insert = db.prepare("INSERT INTO terms(id,words,updated) VALUES(?,?,?)");
    db.transaction(() => { for (const doc of allowed) insert.run(doc.id, probeTerms(haystack(doc)).map(encodeTerm).join(" "), doc.updatedAt); })();
    const byId = new Map(allowed.map(doc => [doc.id, doc]));
    const rows = db.prepare("SELECT id,bm25(terms) AS score FROM terms WHERE terms MATCH ? ORDER BY score ASC,updated DESC,id ASC LIMIT ?")
      .all(terms.map(term => `"${encodeTerm(term)}"`).join(" OR "), probeConfiguration.candidateLimit) as Array<{ id: string; score: number }>;
    return rows.sort((a, b) => a.score - b.score || recent(byId.get(a.id)!, byId.get(b.id)!)).slice(0, 5).map(row => byId.get(row.id)!);
  } finally { db.close(); }
}

/** Necessary byte-ceiling diagnostic, not DataAccess.compile or a verified token budget.
 * Complete fields only: oversized optional sources are omitted and reported, never sliced. */
export function probePack(documents: readonly ProbeDocument[], maxBytes: number = probeConfiguration.maxBytes) {
  const baseBytes = Buffer.byteLength(JSON.stringify({ version: 1, records: [] }), "utf8");
  if (!Number.isSafeInteger(maxBytes) || maxBytes < baseBytes || maxBytes > 16384) throw new Error("invalid_budget");
  const records: Array<{ id: string; values: { text: string; semanticKey: string } }> = [], omitted: string[] = [];
  for (const doc of documents) {
    const record = { id: doc.id, values: { text: doc.text, semanticKey: doc.semanticKey } };
    if (Buffer.byteLength(JSON.stringify({ version: 1, records: [...records, record] }), "utf8") > maxBytes) omitted.push(doc.id);
    else records.push(record);
  }
  return { records, omitted, bytes: Buffer.byteLength(JSON.stringify({ version: 1, records }), "utf8"), tokenBudgetVerified: false as const };
}

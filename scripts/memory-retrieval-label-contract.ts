import { createHash } from "node:crypto";
import { validateLocalLabel, type LocalLabel } from "./memory-retrieval-evaluation.js";

/** Local evaluation protocol only. These spans are never a product compile format. */
export interface LabelSpan { readonly id: string; readonly start: number; readonly end: number; readonly text: string }
export interface LabelCatalog { readonly sourceSha256: string; readonly spans: readonly LabelSpan[] }
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const spanId = (hash: string, start: number, end: number) => `s${hash.slice(0, 12)}_${start}_${end}`;

/** Partition without normalization, gaps or overlaps. Short final tails are joined
 * into the previous span; all accepted evidence still meets the original 6..300 bound. */
export function buildLabelCatalog(source: string): LabelCatalog {
  if (source.length < 6 || Buffer.byteLength(source) > 65536) throw new Error("unsupported_label_source");
  const hash = sha256(source), ranges: Array<[number, number]> = [];
  let start = 0;
  while (start < source.length) {
    let end = Math.min(start + 220, source.length);
    const newline = source.lastIndexOf("\n", end - 1);
    if (newline >= start + 100) end = newline + 1;
    if (end < source.length && /[\uD800-\uDBFF]/.test(source[end - 1]!)) end--;
    if (source.length - end < 6) end = source.length;
    ranges.push([start, end]); start = end;
  }
  return Object.freeze({ sourceSha256: hash, spans: Object.freeze(ranges.map(([from, to]) => Object.freeze({
    id: spanId(hash, from, to), start: from, end: to, text: source.slice(from, to),
  }))) });
}

/** A model selects source-local addresses, never supplies a repaired quotation.
 * Verify the whole catalog and current source before resolving exact evidence. */
export function resolveLabelSpans(source: string, catalog: LabelCatalog, ids: unknown): string[] {
  const hash = sha256(source);
  if (hash !== catalog.sourceSha256 || !Array.isArray(ids) || ids.length < 1 || ids.length > 3 ||
    ids.some(id => typeof id !== "string") || new Set(ids).size !== ids.length) throw new Error("invalid_label_binding");
  let end = 0;
  for (const span of catalog.spans) {
    if (!Number.isSafeInteger(span.start) || !Number.isSafeInteger(span.end) || span.start !== end ||
      span.end > source.length || span.end - span.start < 6 || span.end - span.start > 300 ||
      span.text !== source.slice(span.start, span.end) || span.id !== spanId(hash, span.start, span.end))
      throw new Error("invalid_label_catalog");
    end = span.end;
  }
  if (end !== source.length) throw new Error("invalid_label_catalog");
  const byId = new Map(catalog.spans.map(span => [span.id, span]));
  return ids.map(id => { const span = byId.get(id); if (!span) throw new Error("unknown_label_span"); return span.text; });
}

export function validateAnchoredLabel(source: string, catalog: LabelCatalog, raw: unknown): LocalLabel {
  if (!raw || typeof raw !== "object") return { state: "unjudged", reason: "invalid_shape" };
  const value = raw as Record<string, unknown>;
  if (value.sourceSha256 !== catalog.sourceSha256) return { state: "unjudged", reason: "source_binding_mismatch" };
  try {
    const quotes = resolveLabelSpans(source, catalog, value.evidenceIds);
    // Keep the original exact-quote, grade, certainty and rationale acceptance rules.
    return validateLocalLabel(source, { grade: value.grade, certainty: value.certainty, rationale: value.rationale, quotes });
  } catch { return { state: "unjudged", reason: "invalid_source_span_evidence" }; }
}

export function anchoredLabelSchema(catalog: LabelCatalog) {
  return { type: "object", additionalProperties: false, required: ["sourceSha256", "grade", "certainty", "evidenceIds", "rationale"], properties: {
    sourceSha256: { type: "string", enum: [catalog.sourceSha256] },
    grade: { enum: [0, 1, 2, null] }, certainty: { type: "string", enum: ["sure", "uncertain"] },
    evidenceIds: { type: "array", minItems: 1, maxItems: 3, uniqueItems: true, items: { type: "string", enum: catalog.spans.map(span => span.id) } },
    rationale: { type: "string", minLength: 1, maxLength: 180 },
  } };
}

/** Fail closed even when a local model ignores its requested JSON schema.
 * A sample audit establishes an information need, never source relevance/truth. */
export function validateSampleAudit(source: string, query: string, catalog: LabelCatalog, raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const value = raw as Record<string, unknown>;
  const fields = ["sourceSha256", "decision", "intent", "temporalNeed", "certainty", "evidenceIds", "rationale"];
  if (Object.keys(value).length !== fields.length || fields.some(f => !Object.hasOwn(value, f)) ||
    !["eligible", "context_missing", "not_retrieval", "uncertain"].includes(value.decision as string) ||
    !["find_source", "inspect_compare", "status_fact", "implement_from_material", "external_project_inquiry", "other"].includes(value.intent as string) ||
    !["original_time", "material_replay", "unspecified"].includes(value.temporalNeed as string) ||
    !["sure", "uncertain"].includes(value.certainty as string) ||
    typeof value.rationale !== "string" || !value.rationale.trim() || value.rationale.length > 180 ||
    !source.startsWith(`ORIGINAL_QUERY\n${query}\n\nPRE_QUERY_CONTEXT\n`)) return false;
  const label = validateAnchoredLabel(source, catalog, { ...value, grade: 0, certainty: "sure" });
  const start = "ORIGINAL_QUERY\n".length, end = start + query.length;
  return label.state === "judged" && (value.evidenceIds as string[]).some(id => {
    const span = catalog.spans.find(s => s.id === id);
    return span && span.start < end && span.end > start;
  });
}

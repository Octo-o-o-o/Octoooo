export const SOURCE_DELIVERY_PROTOCOL = "anyvia.source-delivery/1";
export const DELIVERY_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
export const SOURCE_DELIVERY_ERRORS = {
  invalid_request: 400, authentication_failed: 401, scope_denied: 403, source_disabled: 403,
  delivery_not_found: 404, idempotency_conflict: 409, receiver_epoch_mismatch: 409,
  acceptance_expired: 410, payload_too_large: 413, unsupported_media_type: 415,
  unsupported_protocol: 422, rate_limited: 429, history_unavailable: 503,
  temporarily_unavailable: 503, capacity_exhausted: 503,
} as const;
export class SourceDeliveryError extends Error {
  constructor(readonly code: keyof typeof SOURCE_DELIVERY_ERRORS) { super(code); }
  get status(): number { return SOURCE_DELIVERY_ERRORS[this.code]; }
}
export interface SourceDeliveryRequest {
  protocol: typeof SOURCE_DELIVERY_PROTOCOL;
  sourceRef: string; createdAt: string; acceptBefore: string;
  notice: { title: string; body: string; urgency: "low" | "normal" | "high" | "critical";
    sensitivity: "low" | "high"; presentation_request: "silent" | "summary" | "full"; actions: [] };
}
export interface SourceDeliveryReceipt {
  protocol: typeof SOURCE_DELIVERY_PROTOCOL; sourceId: string; receiverEpoch: string; deliveryId: string;
  payloadDigest: string; activityId: string; acceptedAt: string; status: "accepted";
}
function invalid(): never { throw new SourceDeliveryError("invalid_request"); }
function unicode(s: string): void { if (/[\uD800-\uDFFF]/u.test(s)) invalid(); }
/** Duplicate keys are rejected before JSON.parse can discard evidence. */
export function strictSourceJson(bytes: Uint8Array): unknown {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return invalid(); }
  let i = 0;
  const ws = () => { while (/[\t\n\r ]/u.test(text[i] ?? "x")) i++; };
  const str = (): string => {
    if (text[i] !== '"') return invalid();
    const start = i++;
    while (i < text.length) {
      const ch = text[i++];
      if (ch === "\\") { i++; continue; }
      if (ch === '"') {
        let s: unknown; try { s = JSON.parse(text.slice(start, i)); } catch { return invalid(); }
        if (typeof s !== "string") return invalid(); unicode(s); return s;
      }
    }
    return invalid();
  };
  const value = (depth: number): unknown => {
    if (depth > 16) return invalid(); ws();
    if (text[i] === '"') return str();
    if (text[i] === "{") {
      i++; ws(); const obj: Record<string, unknown> = Object.create(null), keys = new Set<string>();
      if (text[i] === "}") { i++; return obj; }
      for (;;) {
        ws(); const key = str(); if (keys.has(key)) return invalid(); keys.add(key); ws();
        if (text[i++] !== ":") return invalid(); obj[key] = value(depth + 1); ws();
        const c = text[i++]; if (c === "}") return obj; if (c !== ",") return invalid();
      }
    }
    if (text[i] === "[") {
      i++; ws(); const arr: unknown[] = []; if (text[i] === "]") { i++; return arr; }
      for (;;) { arr.push(value(depth + 1)); ws(); const c = text[i++]; if (c === "]") return arr; if (c !== ",") return invalid(); }
    }
    const token = /^(?:null|true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/u.exec(text.slice(i));
    if (!token) return invalid(); i += token[0].length;
    const v: unknown = JSON.parse(token[0]); if (typeof v === "number" && !Number.isFinite(v)) return invalid(); return v;
  };
  const result = value(0); ws(); if (i !== text.length) return invalid(); return result;
}
function closed(v: unknown, keys: string[]): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return invalid();
  const o = v as Record<string, unknown>;
  if (Object.keys(o).length !== keys.length || keys.some(k => !Object.hasOwn(o, k))) return invalid(); return o;
}
function string(v: unknown, max: number): string {
  if (typeof v !== "string" || [...v].length < 1 || [...v].length > max) return invalid(); unicode(v); return v;
}
function time(v: unknown): string {
  if (typeof v !== "string" || !UTC_TIME.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString() !== v) return invalid(); return v;
}
function member(v: unknown, values: string[]): void { if (typeof v !== "string" || !values.includes(v)) invalid(); }
export function validateSourceDelivery(value: unknown): SourceDeliveryRequest {
  const o = closed(value, ["protocol", "sourceRef", "createdAt", "acceptBefore", "notice"]);
  if (typeof o.protocol !== "string") return invalid();
  if (o.protocol !== SOURCE_DELIVERY_PROTOCOL) throw new SourceDeliveryError("unsupported_protocol");
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(string(o.sourceRef, 128))) return invalid();
  const start = Date.parse(time(o.createdAt)), end = Date.parse(time(o.acceptBefore));
  if (end <= start || end - start > 86_400_000) return invalid();
  const n = closed(o.notice, ["title", "body", "urgency", "sensitivity", "presentation_request", "actions"]);
  string(n.title, 200); string(n.body, 10000); member(n.urgency, ["low", "normal", "high", "critical"]);
  member(n.sensitivity, ["low", "high"]); member(n.presentation_request, ["silent", "summary", "full"]);
  if (!Array.isArray(n.actions) || n.actions.length !== 0) return invalid(); return value as SourceDeliveryRequest;
}
/** RFC 8785 Appendix A: ECMAScript primitives and recursive UTF-16 key ordering. */
export function sourceDeliveryJcs(v: unknown): string {
  if (v === null || typeof v === "boolean") return JSON.stringify(v);
  if (typeof v === "string") { unicode(v); return JSON.stringify(v); }
  if (typeof v === "number") { if (!Number.isFinite(v)) return invalid(); return JSON.stringify(v); }
  if (Array.isArray(v)) return `[${v.map(sourceDeliveryJcs).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().map(k => `${sourceDeliveryJcs(k)}:${sourceDeliveryJcs((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return invalid();
}

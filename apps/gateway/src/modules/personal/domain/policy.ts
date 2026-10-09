import type { PersonalRecord, PersonalRecordInput } from "@anyvia/contracts/types";
import { ClientError } from "../../shared/client-error.js";

const kinds = new Set(["fact", "preference", "direction", "observation", "context", "case_requirement"]);
const actors = new Set(["owner", "external_agent", "representative", "model"]);
export function validatePersonalRecord(value: PersonalRecordInput, now: number): void {
  if (!value || typeof value !== "object" || !kinds.has(value.kind) ||
    typeof value.spaceId !== "string" || !value.spaceId ||
    typeof value.semanticKey !== "string" || !value.semanticKey.trim() || value.semanticKey.length > 200 ||
    typeof value.text !== "string" || !value.text.trim() || new TextEncoder().encode(value.text).length > 64 * 1024 ||
    !Array.isArray(value.purposes) || !value.purposes.length || value.purposes.length > 20 ||
    value.purposes.some(p => typeof p !== "string" || !p.trim() || p.length > 100) ||
    (value.caseId !== null && (typeof value.caseId !== "string" || !value.caseId || value.caseId.length > 200)) ||
    (value.validUntil !== null && (!Number.isSafeInteger(value.validUntil) || value.validUntil <= now))) {
    throw new ClientError("资料内容、范围或有效期无效");
  }
  const source = value.source;
  if (!source || !actors.has(source.actor) || typeof source.namespace !== "string" || !source.namespace || source.namespace.length > 200 ||
    typeof source.eventId !== "string" || !source.eventId || source.eventId.length > 200 ||
    !Number.isSafeInteger(source.revision) || source.revision < 1 || !Array.isArray(source.derivedFrom) || source.derivedFrom.length > 100 ||
    source.derivedFrom.some(id => typeof id !== "string" || id.length > 200)) throw new ClientError("资料来源无效");
  if (value.kind === "context" && value.validUntil === null) throw new ClientError("短期情境需要有效期");
  if (value.kind === "case_requirement" && value.caseId === null) throw new ClientError("事项要求需要事项范围");
}

/** Explicit current requirements override background; observations never override owner preferences. */
export function selectPersonalContext(records: PersonalRecord[], purpose: string, caseId: string | null, now: number): PersonalRecord[] {
  const eligible = records.filter(r => r.state === "confirmed" && r.purposes.includes(purpose) &&
    (r.validUntil === null || r.validUntil > now) && (r.caseId === null || r.caseId === caseId));
  const rank = (r: PersonalRecord): number => r.kind === "case_requirement" ? 5 : r.kind === "context" ? 4 :
    r.source.actor === "owner" && r.kind !== "observation" ? 3 : r.kind === "observation" ? 1 : 2;
  const groups = new Map<string, { rank: number; records: PersonalRecord[] }>();
  for (const r of eligible) {
    const priority = rank(r), group = groups.get(r.semanticKey);
    if (!group || priority > group.rank) groups.set(r.semanticKey, { rank: priority, records: [r] });
    else if (priority === group.rank) group.records.push(r);
  }
  return [...groups.values()].flatMap(group => group.records);
}

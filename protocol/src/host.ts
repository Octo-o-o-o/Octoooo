import { strictSourceJson } from "./source-delivery.js";

export const HOST_PROTOCOL = "anyvia.host/1" as const;
export const HOST_ENCODING = "anyvia-json/1" as const;
export const HOST_LIMITS = Object.freeze({ frameBytes: 65536, messageBytes: 1048576, inflight: 16, bufferBytes: 4194304, heartbeatMs: 25000, staleMs: 75000, pollMs: 25000, ticketMs: 10000, journalBytes: 1073741824 });
export type Decimal = string;
export type HostErrorCode = "AUTH_REVOKED" | "TENANT_MISMATCH" | "PROTOCOL_INCOMPATIBLE" | "CAPABILITY_UNVERIFIED" | "TARGET_CHANGED" | "WORKSPACE_CHANGED" | "FENCE_STALE" | "NODE_UNAVAILABLE" | "CAPACITY_EXHAUSTED" | "QUOTA_EXHAUSTED" | "BUDGET_UNENFORCEABLE" | "IDEMPOTENCY_CONFLICT" | "RECEIPT_CONFLICT" | "DELIVERY_UNKNOWN" | "APPROVAL_EXPIRED" | "APPROVAL_STALE" | "CURSOR_EXPIRED" | "REPLAY_WINDOW_EXPIRED" | "RESTORE_QUARANTINED" | "INVALID_REQUEST";
export class HostError extends Error { constructor(readonly code: HostErrorCode) { super(code); this.name = "HostError"; } }
export interface AuthorityBinding { authority_id: string; authority_epoch: Decimal; authorization_scope: string; authorization_revision: Decimal }
export interface NativeTarget extends AuthorityBinding { target_kind: "native"; node_id: string; node_generation: Decimal; instance_id: string; connector_revision: string; checkout_id: string; checkout_generation: Decimal; resource_fence: Decimal; native_session_id: string | null; native_request_id: string | null }
export interface WorkspaceTarget extends AuthorityBinding { target_kind: "workspace"; node_id: string; node_generation: Decimal; root_id: string; repository_id: string; checkout_id: string; relative_path: string; resource_fence: Decimal }
export interface InfrastructureTarget extends AuthorityBinding { target_kind: "infrastructure"; service_principal: string; allocation_id: string; cloud_account: string; region: string; specification_digest: string; resource_incarnation: string }
export type EffectTarget = NativeTarget | WorkspaceTarget | InfrastructureTarget;
export type EffectOperation = "create" | "resume" | "append" | "steer" | "approval" | "cancel" | "checkout_create" | "patch_export" | "vm_create" | "vm_hard_stop" | "vm_delete";
export interface OriginRef { kind: "agent_input" | "personal_dispatch"; id: string; action_id: string | null }
export interface AuthorizationRef { id: string; scope: string; revision: Decimal }
/** Transport epochs and stream sequence are deliberately outside this signed value. */
export interface ExecutionTicket {
  protocol: typeof HOST_PROTOCOL; encoding: typeof HOST_ENCODING; tenant_id: string; task_id: string; attempt_id: string | null;
  effect_id: string; origin: OriginRef; operation: EffectOperation; suboperation_index: Decimal;
  target: EffectTarget; authorization_refs: AuthorizationRef[]; depends_on: string[]; required_for_completion: boolean;
  payload_ref: string; payload_digest: string; binding_digest: string; issued_at: number; expires_at: number;
  execution_limits?: { expires_at: number; resources: ResourceVector };
}
export interface Receipt {
  protocol: typeof HOST_PROTOCOL; tenant_id: string; node_id: string; effect_id: string; event_id: string; binding_digest: string; journal_seq: Decimal;
  phase: "received" | "handoff_intent" | "native_accepted" | "terminal";
  outcome: "completed" | "failed" | "not_executed" | "unknown" | null;
  native_session_id: string | null; native_turn_id: string | null; native_request_id: string | null;
  cost: { state: "unknown" | "partial" | "confirmed"; unit: "microusd"; amount: Decimal | null };
  evidence_digest: string; evidence: { continuity: boolean; all_writers_excluded: boolean; permanently_blocked: boolean; native_verified: boolean };
  result?: string;
  result_digest?: string;
}
export interface StreamRef { id: string; generation: Decimal; seq: Decimal }
export interface HostEnvelope { protocol: typeof HOST_PROTOCOL; stream: StreamRef; connection_epoch: Decimal; kind: "execute" | "gap"; effect_id: string; digest: string; ticket: string | null; payload: unknown }
export interface HostHandshake { protocol: typeof HOST_PROTOCOL; node_id: string; tenant_id: string; node_generation: Decimal; boot_id: string; host_version: string; manifest_digest: string; cursor: Decimal; stream_id: string | null; stream_generation: Decimal | null; telemetry?: boolean }
export interface HostStats { format: "anyvia.host.stats/1"; at: number; rss_bytes: number; uptime_ms: number; cpu_user_micros: number; cpu_system_micros: number; journal_bytes: number; unresolved: number; pending_receipts: number; inflight: number }
export function decodeHostStats(value: unknown): HostStats { const v = closedObject(value, ["format", "at", "rss_bytes", "uptime_ms", "cpu_user_micros", "cpu_system_micros", "journal_bytes", "unresolved", "pending_receipts", "inflight"]); if (v.format !== "anyvia.host.stats/1" || Object.entries(v).some(([key, n]) => key !== "format" && (!Number.isSafeInteger(n) || Number(n) < 0))) throw new HostError("INVALID_REQUEST"); return v as unknown as HostStats; }
export interface ApprovalBinding { tenant_id: string; node_id: string; instance_id: string; connector_revision: string; checkout_id: string; native_session_id: string; native_turn_id: string; native_request_id: string; request_revision: Decimal; action: string; parameter_digest: string; options_digest: string; expires_at: number }
export interface NativeApproval { id: string; binding: ApprovalBinding; parameters: unknown; options: Array<{ id: string; label: string; kind: "allow_once" | "allow_always" | "reject_once" | "reject_always" | "cancel" }>; evidence_digest: string }
export interface ResourceVector { cpu_millis: Decimal; memory_bytes: Decimal; gpu_slots: Decimal; processes: Decimal; disk_bytes: Decimal; bandwidth_bytes: Decimal }
export interface TaskSubmission {
  client_request_id: string; space_id: string; text: string; profile_id: string; target: { mode: "auto" } | { mode: "fixed"; node_id: string; instance_id: string; checkout_id: string };
  resources: ResourceVector; deadline: number; max_cost_micros: Decimal; hard_cost_cap: boolean; source_refs: Array<{ id: string; revision: Decimal }>;
  recipients: string[]; trust_domains: string[]; root_id: string | null; predecessor_ids: string[]; session_id: string | null;
  root_budget_micros?: Decimal;
}
export interface TaskProjection { id: string; state: string; revision: Decimal; node_id: string | null; instance_id: string | null; checkout_id: string | null; native_session_id: string | null; reason: string; execution: string; billing: string; estimated_cost_micros: Decimal | null; artifacts: Array<{ id: string; bytes: Decimal; digest: string }>; approval_ids: string[]; profile_id: string; space_id: string; can_share: boolean }
export interface SnapshotPage<T> { snapshot_id: string; stream_id: string; stream_generation: Decimal; authorization_generation: Decimal; authority_id: string; base_seq: Decimal; page: number; pages: number; digest: string; items: T[] }

export function decimal(value: unknown): Decimal {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(value) || BigInt(value) > 9223372036854775807n) throw new HostError("INVALID_REQUEST");
  return value;
}
export function identifier(value: unknown): string {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value)) throw new HostError("INVALID_REQUEST"); return value;
}
export function closedObject(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new HostError("INVALID_REQUEST");
  const result = value as Record<string, unknown>;
  if (Object.keys(result).length !== keys.length || keys.some(key => !Object.hasOwn(result, key))) throw new HostError("INVALID_REQUEST");
  return result;
}
export function canonicalHost(value: unknown, depth = 0): string {
  if (depth > 24) throw new HostError("INVALID_REQUEST");
  if (value === null || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "string") { if (/[\uD800-\uDFFF]/u.test(value)) throw new HostError("INVALID_REQUEST"); return JSON.stringify(value); }
  if (typeof value === "number" && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)) && !Object.is(value, -0)) return String(value);
  if (Array.isArray(value)) { if (value.length > 4096 || Array.from({ length: value.length }, (_, i) => i).some(i => !Object.hasOwn(value, i))) throw new HostError("INVALID_REQUEST"); return `[${value.map(item => canonicalHost(item, depth + 1)).join(",")}]`; }
  if (value && typeof value === "object" && [null, Object.prototype].includes(Object.getPrototypeOf(value))) return `{${Object.keys(value).sort().map(key => `${canonicalHost(key)}:${canonicalHost((value as Record<string, unknown>)[key], depth + 1)}`).join(",")}}`;
  throw new HostError("INVALID_REQUEST");
}
const digest = (v: unknown): string => { if (typeof v !== "string" || !/^sha256:[a-f0-9]{64}$/.test(v)) throw new HostError("INVALID_REQUEST"); return v; };
const time = (v: unknown): number => { if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) throw new HostError("INVALID_REQUEST"); return v; };
const nullableId = (v: unknown): void => { if (v !== null) identifier(v); };
export function decodeTarget(value: unknown): EffectTarget {
  if (!value || typeof value !== "object") throw new HostError("INVALID_REQUEST");
  const kind = (value as { target_kind: unknown }).target_kind;
  const base = ["target_kind", "authority_id", "authority_epoch", "authorization_scope", "authorization_revision"];
  const names = kind === "native" ? ["node_id", "node_generation", "instance_id", "connector_revision", "checkout_id", "checkout_generation", "resource_fence", "native_session_id", "native_request_id"] : kind === "workspace" ? ["node_id", "node_generation", "root_id", "repository_id", "checkout_id", "relative_path", "resource_fence"] : kind === "infrastructure" ? ["service_principal", "allocation_id", "cloud_account", "region", "specification_digest", "resource_incarnation"] : null;
  if (!names) throw new HostError("INVALID_REQUEST"); const r = closedObject(value, [...base, ...names]);
  identifier(r.authority_id); identifier(r.authorization_scope); decimal(r.authority_epoch); decimal(r.authorization_revision);
  for (const key of names) {
    if (key === "relative_path") { if (typeof r[key] !== "string" || r[key]!.length > 1024 || /(?:^|[\\/])\.\.(?:[\\/]|$)|^[\\/]|:|\0|%/u.test(r[key] as string)) throw new HostError("INVALID_REQUEST"); }
    else if (key.endsWith("_digest")) digest(r[key]);
    else if (["node_generation", "checkout_generation", "resource_fence"].includes(key)) decimal(r[key]);
    else if (key.startsWith("native_")) nullableId(r[key]); else identifier(r[key]);
  }
  return value as EffectTarget;
}
export function decodeTicket(value: unknown): ExecutionTicket {
  const r = closedObject(value, ["protocol", "encoding", "tenant_id", "task_id", "attempt_id", "effect_id", "origin", "operation", "suboperation_index", "target", "authorization_refs", "depends_on", "required_for_completion", "payload_ref", "payload_digest", "binding_digest", "issued_at", "expires_at", ...(value && typeof value === "object" && Object.hasOwn(value, "execution_limits") ? ["execution_limits"] : [])]);
  if (r.protocol !== HOST_PROTOCOL || r.encoding !== HOST_ENCODING) throw new HostError("PROTOCOL_INCOMPATIBLE");
  for (const key of ["tenant_id", "task_id", "effect_id", "payload_ref"]) identifier(r[key]); nullableId(r.attempt_id); decimal(r.suboperation_index);
  const origin = closedObject(r.origin, ["kind", "id", "action_id"]); identifier(origin.id); nullableId(origin.action_id);
  if (!["agent_input", "personal_dispatch"].includes(String(origin.kind))) throw new HostError("INVALID_REQUEST");
  const target = decodeTarget(r.target);
  if (r.execution_limits !== undefined) {
    const limits = closedObject(r.execution_limits, ["expires_at", "resources"]);
    if (target.target_kind !== "native" || !Number.isSafeInteger(limits.expires_at) || Number(limits.expires_at) <= Number(r.issued_at) || Number(limits.expires_at) < Number(r.expires_at)) throw new HostError("INVALID_REQUEST");
    const resources = closedObject(limits.resources, ["cpu_millis", "memory_bytes", "gpu_slots", "processes", "disk_bytes", "bandwidth_bytes"]); Object.values(resources).forEach(decimal);
  }
  if (!Array.isArray(r.authorization_refs) || r.authorization_refs.length < 1 || r.authorization_refs.length > 4) throw new HostError("INVALID_REQUEST");
  const ids = new Set<string>();
  for (const value of r.authorization_refs) { const ref = closedObject(value, ["id", "scope", "revision"]); const id = identifier(ref.id); if (ids.has(id) || ref.scope !== target.authorization_scope) throw new HostError("INVALID_REQUEST"); ids.add(id); identifier(ref.scope); decimal(ref.revision); }
  if (!Array.isArray(r.depends_on) || r.depends_on.length > 16) throw new HostError("INVALID_REQUEST"); r.depends_on.forEach(identifier);
  if (typeof r.required_for_completion !== "boolean") throw new HostError("INVALID_REQUEST");
  const op = String(r.operation);
  if (!(target.target_kind === "native" ? ["create", "resume", "append", "steer", "approval", "cancel"] : target.target_kind === "workspace" ? ["checkout_create", "patch_export"] : ["vm_create", "vm_hard_stop", "vm_delete"]).includes(op)) throw new HostError("INVALID_REQUEST");
  if (origin.kind === "agent_input" && target.target_kind !== "native") throw new HostError("INVALID_REQUEST");
  digest(r.payload_digest); digest(r.binding_digest);
  if (time(r.expires_at) <= time(r.issued_at) || (r.expires_at as number) - (r.issued_at as number) > HOST_LIMITS.ticketMs) throw new HostError("INVALID_REQUEST");
  if (target.target_kind === "native" && op !== "create" && target.native_session_id === null) throw new HostError("INVALID_REQUEST");
  canonicalHost(value); return value as ExecutionTicket;
}
export function decodeReceipt(value: unknown): Receipt {
  const keys = ["protocol", "tenant_id", "node_id", "effect_id", "event_id", "binding_digest", "journal_seq", "phase", "outcome", "native_session_id", "native_turn_id", "native_request_id", "cost", "evidence_digest", "evidence"];
  if (value && typeof value === "object" && Object.hasOwn(value, "result")) keys.push("result", "result_digest"); const r = closedObject(value, keys);
  if (r.result !== undefined) digest(r.result_digest);
  if (r.result !== undefined && (typeof r.result !== "string" || new TextEncoder().encode(r.result).length > 65536)) throw new HostError("CAPACITY_EXHAUSTED");
  if (r.protocol !== HOST_PROTOCOL) throw new HostError("PROTOCOL_INCOMPATIBLE");
  for (const key of ["tenant_id", "node_id", "effect_id", "event_id"]) identifier(r[key]); decimal(r.journal_seq); digest(r.binding_digest); digest(r.evidence_digest);
  for (const key of ["native_session_id", "native_turn_id", "native_request_id"]) nullableId(r[key]);
  if (!["received", "handoff_intent", "native_accepted", "terminal"].includes(String(r.phase))) throw new HostError("INVALID_REQUEST");
  if (r.phase !== "terminal" && r.outcome !== null) throw new HostError("INVALID_REQUEST");
  if (r.phase === "terminal" && !["completed", "failed", "not_executed", "unknown"].includes(String(r.outcome))) throw new HostError("INVALID_REQUEST");
  const cost = closedObject(r.cost, ["state", "unit", "amount"]);
  if (cost.unit !== "microusd" || !["unknown", "partial", "confirmed"].includes(String(cost.state)) || (cost.state === "confirmed" && cost.amount === null) || (cost.state === "unknown" && cost.amount !== null)) throw new HostError("INVALID_REQUEST"); if (cost.amount !== null) decimal(cost.amount);
  const proof = closedObject(r.evidence, ["continuity", "all_writers_excluded", "permanently_blocked", "native_verified"]); if (Object.values(proof).some(v => typeof v !== "boolean")) throw new HostError("INVALID_REQUEST");
  if (r.outcome === "not_executed" && (!proof.continuity || !proof.all_writers_excluded || !proof.permanently_blocked || cost.state !== "confirmed" || cost.amount !== "0")) throw new HostError("DELIVERY_UNKNOWN");
  if ((r.phase === "native_accepted" || r.outcome === "completed" || r.outcome === "failed") && !proof.native_verified) throw new HostError("DELIVERY_UNKNOWN");
  canonicalHost(value); return value as Receipt;
}
export function decodeSubmission(value: unknown): TaskSubmission {
  const keys = ["client_request_id", "space_id", "text", "profile_id", "target", "resources", "deadline", "max_cost_micros", "hard_cost_cap", "source_refs", "recipients", "trust_domains", "root_id", "predecessor_ids", "session_id"];
  if (value && typeof value === "object" && Object.hasOwn(value, "root_budget_micros")) keys.push("root_budget_micros");
  const r = closedObject(value, keys); for (const key of ["client_request_id", "space_id", "profile_id"]) identifier(r[key]); nullableId(r.root_id); nullableId(r.session_id);
  if (typeof r.text !== "string" || !r.text.trim() || new TextEncoder().encode(r.text).length > 65536 || typeof r.hard_cost_cap !== "boolean") throw new HostError("INVALID_REQUEST");
  decimal(r.max_cost_micros); if (r.root_budget_micros !== undefined) decimal(r.root_budget_micros); time(r.deadline);
  const rawTarget = r.target as Record<string, unknown>; const target = closedObject(rawTarget, rawTarget?.mode === "auto" ? ["mode"] : ["mode", "node_id", "instance_id", "checkout_id"]);
  if (target.mode !== "auto" && target.mode !== "fixed") throw new HostError("INVALID_REQUEST"); if (target.mode === "fixed") for (const key of ["node_id", "instance_id", "checkout_id"]) identifier(target[key]);
  const vector = closedObject(r.resources, ["cpu_millis", "memory_bytes", "gpu_slots", "processes", "disk_bytes", "bandwidth_bytes"]); Object.values(vector).forEach(decimal);
  for (const key of ["recipients", "trust_domains", "predecessor_ids"]) { if (!Array.isArray(r[key]) || (r[key] as unknown[]).length > 64 || new Set(r[key] as unknown[]).size !== (r[key] as unknown[]).length) throw new HostError("INVALID_REQUEST"); (r[key] as unknown[]).forEach(identifier); }
  if (!Array.isArray(r.source_refs) || r.source_refs.length > 64) throw new HostError("INVALID_REQUEST"); const ids = new Set<string>(); for (const item of r.source_refs) { const ref = closedObject(item, ["id", "revision"]); const id = identifier(ref.id); if (ids.has(id)) throw new HostError("INVALID_REQUEST"); ids.add(id); decimal(ref.revision); }
  canonicalHost(value); return value as TaskSubmission;
}
export function parseHostBytes(bytes: Uint8Array): unknown { if (bytes.length > HOST_LIMITS.messageBytes) throw new HostError("CAPACITY_EXHAUSTED"); try { return strictSourceJson(bytes); } catch { throw new HostError("INVALID_REQUEST"); } }

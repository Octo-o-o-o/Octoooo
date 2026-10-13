import { HostError, canonicalHost, decimal, type EffectTarget, type NativeTarget, type ResourceVector, type TaskSubmission } from "@anyvia/contracts/host";
import type { StoredEntity } from "../ports/database.js";
import type { ExecutionUnit } from "./transaction.js";

export const resourceKeys = ["cpu_millis", "memory_bytes", "gpu_slots", "processes", "disk_bytes", "bandwidth_bytes"] as const;
export const emptyResources = (): ResourceVector => ({ cpu_millis: "0", memory_bytes: "0", gpu_slots: "0", processes: "0", disk_bytes: "0", bandwidth_bytes: "0" });
export function resources(v: ResourceVector): void { if (!v || Object.keys(v).length !== resourceKeys.length) throw new HostError("INVALID_REQUEST"); resourceKeys.forEach(key => decimal(v[key])); }
export function resourceFits(capacity: ResourceVector, used: ResourceVector, requested: ResourceVector): boolean { return resourceKeys.every(key => BigInt(used[key]) + BigInt(requested[key]) <= BigInt(capacity[key])); }
export function enforcedRuntimeFits(instance: StoredEntity, requested: ResourceVector): boolean {
  const enforcement = instance.resource_enforcement as { limits: ResourceVector } | undefined; if (!enforcement) return true;
  resources(enforcement.limits); return requested.gpu_slots === "0" && resourceKeys.every(key => BigInt(enforcement.limits[key]) <= BigInt(requested[key]));
}
export function resourceSum(a: ResourceVector, b: ResourceVector, release = false): ResourceVector {
  const result = emptyResources(); for (const key of resourceKeys) { const value = BigInt(a[key]) + (release ? -BigInt(b[key]) : BigInt(b[key])); if (value < 0n || value > 9223372036854775807n) throw new HostError("QUOTA_EXHAUSTED"); result[key] = value.toString(); } return result;
}
export function validateSubmission(input: TaskSubmission, time: number): void {
  resources(input.resources); decimal(input.max_cost_micros); if (input.root_budget_micros !== undefined) { decimal(input.root_budget_micros); if (BigInt(input.root_budget_micros) < BigInt(input.max_cost_micros)) throw new HostError("QUOTA_EXHAUSTED"); }
  if (typeof input.text !== "string" || !input.text.trim() || new TextEncoder().encode(input.text).byteLength > 65536 || !Number.isSafeInteger(input.deadline) || input.deadline <= time || input.deadline > time + 7200000 || typeof input.hard_cost_cap !== "boolean") throw new HostError("INVALID_REQUEST");
  if (!input.target || !["auto", "fixed"].includes(input.target.mode) || !Array.isArray(input.source_refs) || input.source_refs.length > 64 || !Array.isArray(input.recipients) || input.recipients.length < 1 || input.recipients.length > 64 || !Array.isArray(input.trust_domains) || !input.trust_domains.length || input.trust_domains.length > 16 || !Array.isArray(input.predecessor_ids) || input.predecessor_ids.length > 64) throw new HostError("INVALID_REQUEST");
  canonicalHost(input);
}
export interface GrantEntity extends StoredEntity { actor_id: string; space_id: string; scope: string; active: boolean; expires_at: number; operations: string[]; resources: string[]; max_calls: string; calls_reserved: string; calls_settled: string; max_cost_micros: string; cost_reserved_micros: string; cost_settled_micros: string; effect_id: string | null }
export function authorizedGrants(unit: ExecutionUnit, operation: string, space: string, target: EffectTarget | null): GrantEntity[] {
  const applicable = unit.list<GrantEntity>("grants").filter(grant => grant.actor_id === unit.scope.actor && grant.space_id === space && grant.active && grant.expires_at > unit.time && grant.operations.includes(operation) && (!target || grant.resources.includes("*") || grant.resources.includes(target.target_kind === "infrastructure" ? target.allocation_id : target.node_id)));
  if (!applicable.length) throw new HostError("AUTH_REVOKED"); return applicable;
}
export function nativeGrantIntersection(unit: ExecutionUnit, space: string, target: NativeTarget, accountOwner: string): GrantEntity[] {
  const obligations = [{ operation: "agent.invoke", resource: target.node_id }, { operation: "node.use", resource: target.node_id }, { operation: "workspace.write", resource: target.checkout_id }, ...(accountOwner === unit.scope.actor ? [] : [{ operation: "account.delegate", resource: accountOwner }])];
  const grants = unit.list<GrantEntity>("grants").filter(g => g.actor_id === unit.scope.actor && g.space_id === space && g.scope === target.authorization_scope && g.active && g.expires_at > unit.time);
  const result = new Map<string, GrantEntity>(); for (const obligation of obligations) { const grant = grants.find(g => g.operations.includes(obligation.operation) && (g.resources.includes("*") || g.resources.includes(obligation.resource))); if (!grant) throw new HostError("AUTH_REVOKED"); result.set(grant.id, grant); } if (result.size > 4) throw new HostError("AUTH_REVOKED"); return [...result.values()];
}
export function enforceDisclosure(unit: ExecutionUnit, refs: TaskSubmission["source_refs"], recipients: string[], trustDomains: string[], requireRead = true): void {
  for (const ref of refs) {
    const source = unit.one("sources", ref.id);
    if (source.state !== "active" || source.revision !== ref.revision || requireRead && (source.readers as string[]).includes(unit.scope.actor) === false || recipients.some(id => !(source.recipients as string[]).includes(id)) || trustDomains.some(id => !(source.trust_domains as string[]).includes(id))) throw new HostError("AUTH_REVOKED");
  }
}
export function checkDag(tasks: StoredEntity[], input: TaskSubmission): void {
  if (!input.root_id) { if (input.predecessor_ids.length) throw new HostError("INVALID_REQUEST"); return; }
  const root = tasks.find(t => t.id === input.root_id); if (!root) throw new HostError("AUTH_REVOKED");
  const tree = tasks.filter(t => t.id === input.root_id || t.root_id === input.root_id);
  if (tree.length >= 64 || tree.reduce((count, row) => count + (row.predecessor_ids as string[]).length, 0) + input.predecessor_ids.length > 128) throw new HostError("QUOTA_EXHAUSTED");
  const map = new Map(tree.map(row => [row.id, row])); const active = new Set<string>();
  function depth(id: string): number { if (active.has(id)) throw new HostError("INVALID_REQUEST"); const task = map.get(id); if (!task) throw new HostError("AUTH_REVOKED"); active.add(id); const result = 1 + Math.max(0, ...(task.predecessor_ids as string[]).map(depth)); active.delete(id); return result; }
  if (input.predecessor_ids.some(id => depth(id) >= 16) || tree.filter(t => ["reserved", "dispatching", "running"].includes(String(t.state))).length >= 8) throw new HostError("QUOTA_EXHAUSTED");
}

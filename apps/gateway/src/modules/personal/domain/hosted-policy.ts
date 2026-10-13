import type { StoredEntity } from "../../execution/ports/database.js";

/** Every provider policy consumed by Create is bound by its original effect. */
export function infrastructurePayload(allocation: StoredEntity, operation: "vm_create" | "vm_hard_stop" | "vm_delete") {
  const request = allocation.request as { cloud_account: string; region: string; specification_digest: string; max_cost_micros: string; deadline: number; delete_volumes: boolean; service_principal: string };
  return { operation, request_id: (allocation.requests as Record<string, string>)[operation]!, allocation_id: allocation.id, resource_id: allocation.resource_id, incarnation: allocation.incarnation, delete_volumes: request.delete_volumes, ...(operation === "vm_create" ? { create_policy: { cloud_account: request.cloud_account, region: request.region, specification_digest: request.specification_digest, max_cost_micros: request.max_cost_micros, hard_cost_cap: allocation.requires_hard_cost_bound === true }, native_expiry: { hard_stop_at: request.deadline, hard_stop_request_id: (allocation.requests as Record<string, string>).vm_hard_stop!, service_principal: request.service_principal, responsibility_generation: String(allocation.responsibility_generation) } } : {}) };
}

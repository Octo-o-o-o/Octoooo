import { HostError, canonicalHost, closedObject, decimal, identifier } from "@anyvia/contracts/host";
import { hostDigest } from "@anyvia/contracts/host-ticket";
import type { StoredEntity } from "../../modules/execution/ports/database.js";
import { infrastructurePayload } from "../../modules/personal/domain/hosted-policy.js";
export { infrastructurePayload } from "../../modules/personal/domain/hosted-policy.js";

/** Installed atomically by the provider's Create operation. It is not a
 * reusable execution ticket and grants no create, restart, extension or delete. */
export interface NativeExpiryEvidence {
  format: "anyvia.iaas.native-expiry/1"; allocation_id: string; incarnation: string;
  hard_stop_at: number; hard_stop_request_id: string; service_principal: string;
  responsibility_generation: string; non_extendable: true; billing_stop_enforced: true;
  evidence_digest: string;
}
export function verifyNativeExpiry(value: unknown, allocation: StoredEntity): NativeExpiryEvidence {
  const v = closedObject(value, ["format", "allocation_id", "incarnation", "hard_stop_at", "hard_stop_request_id", "service_principal", "responsibility_generation", "non_extendable", "billing_stop_enforced", "evidence_digest"]);
  const expected = infrastructurePayload(allocation, "vm_create").native_expiry!;
  [v.allocation_id, v.incarnation, v.hard_stop_request_id, v.service_principal].forEach(identifier); decimal(v.responsibility_generation);
  const { evidence_digest, ...statement } = v;
  if (v.format !== "anyvia.iaas.native-expiry/1" || v.allocation_id !== allocation.id || v.incarnation !== allocation.incarnation || !Number.isSafeInteger(v.hard_stop_at) || v.hard_stop_at !== expected.hard_stop_at || v.hard_stop_request_id !== expected.hard_stop_request_id || v.service_principal !== expected.service_principal || v.responsibility_generation !== expected.responsibility_generation || v.non_extendable !== true || v.billing_stop_enforced !== true || evidence_digest !== hostDigest(statement)) throw new HostError("CAPABILITY_UNVERIFIED");
  canonicalHost(statement); return v as unknown as NativeExpiryEvidence;
}

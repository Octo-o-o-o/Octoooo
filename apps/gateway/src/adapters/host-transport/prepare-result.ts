import { HostError, type ExecutionTicket } from "@anyvia/contracts/host";
import { hostDigest } from "@anyvia/contracts/host-ticket";

/** The Host wall clock is a different clock domain. A fresh, correlated
 * response proves preparation happened after this server-issued challenge.
 * Use that earlier timestamp as the conservative freshness bound; a Host
 * timestamp cannot extend the original five-second authorization window. */
export function preparationResult(draft: ExecutionTicket, result: { attempt_id: string; binding_digest: string; prepared_at: number }): typeof result {
  if (!result || Object.keys(result).sort().join(",") !== "attempt_id,binding_digest,prepared_at" || result.attempt_id !== draft.attempt_id || result.binding_digest !== hostDigest(draft.target) || !Number.isSafeInteger(result.prepared_at) || result.prepared_at < 0 || !Number.isSafeInteger(draft.issued_at) || draft.issued_at < 0) throw new HostError("FENCE_STALE");
  return { attempt_id: result.attempt_id, binding_digest: result.binding_digest, prepared_at: draft.issued_at };
}

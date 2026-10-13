import { HostError, type EffectOperation, type EffectTarget } from "@anyvia/contracts/host";
import type { StoredEntity } from "../../execution/ports/database.js";
import type { ExecutionUnit } from "../../execution/domain/transaction.js";

/** PersonalDispatch owns bounded workspace/infrastructure and exact native approval effects. */
export function authorizePersonalEffect(unit: ExecutionUnit, task: StoredEntity, target: EffectTarget, operation: EffectOperation, dispatch: StoredEntity): void {
  if (dispatch.task_id !== task.id || dispatch.actor_id !== unit.scope.actor || !["pending", "admitted"].includes(String(dispatch.state))) throw new HostError("AUTH_REVOKED");
  if (!["approval", "checkout_create", "patch_export", "vm_create", "vm_hard_stop", "vm_delete"].includes(operation)) throw new HostError("AUTH_REVOKED");
  if (dispatch.vault_id !== null) { const vault = unit.one("vaults", String(dispatch.vault_id)); if (vault.locked || vault.owner_id !== unit.scope.actor || vault.authority_id !== target.authority_id) throw new HostError("AUTH_REVOKED"); }
  if (operation === "approval") {
    const approval = unit.one("approvals", String(dispatch.approval_id));
    if (approval.state !== "decision_recorded" || target.target_kind !== "native" || target.native_request_id !== approval.native_request_id || approval.expires_at as number <= unit.time) throw new HostError("APPROVAL_STALE");
  }
}

import type { StoredEntity } from "../ports/database.js";
export function shareAllows(share: StoredEntity, task: StoredEntity, now: number, purpose: "history" | "artifacts" = "history"): boolean {
  if (share.state !== "active" || Number(share.expires_at) <= now || share[purpose] !== true) return false;
  if (share.task_id === task.id) return true;
  return share.future === true && share.session_root_id === (task.session_root_id ?? task.id) && Number(task.created_at) >= Number(share.shared_at);
}

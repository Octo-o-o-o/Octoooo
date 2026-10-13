import { createHash } from "node:crypto";
import type { SourceObservation } from "@anyvia/contracts/resources";
export interface SourceIdentity { source_id: string; instance_id: string; host_id: string }
export function sourceIdentityKey(value: SourceIdentity, nativeId: string): string {
  return createHash("sha256").update(JSON.stringify([value.source_id, value.instance_id, value.host_id, nativeId])).digest("hex");
}
/** 归一化来源身份 key：授权它即授权该 source/instance/host 下的全部任务，包括之后新出现的任务。 */
export function attentionTransitionKey(value: SourceObservation): string {
  return createHash("sha256").update(JSON.stringify([value.source_id, value.instance_id, value.host_id, value.native_id, value.observation_id])).digest("hex");
}
export function sourceInstanceKey(value: SourceIdentity): string {
  return sourceIdentityKey(value, "");
}

import type { PersonalWriteBoundary } from "@anyvia/contracts/types";
import { assertOnlyKeys, HttpError, requireObject, requireText } from "./validation.js";
export function parsePersonalWriteBoundary(value: unknown): PersonalWriteBoundary {
  const raw = requireObject(value); assertOnlyKeys(raw, ["nodeId", "authorityEpoch", "vaultGeneration", "restrictionSequence"]);
  const nodeId = requireText(raw.nodeId, "expected.nodeId", 200);
  for (const key of ["authorityEpoch", "vaultGeneration", "restrictionSequence"] as const)
    if (!Number.isSafeInteger(raw[key]) || (raw[key] as number) < 0) throw new HttpError(400, "原始个人资料写入边界无效");
  return { nodeId, authorityEpoch: raw.authorityEpoch as number, vaultGeneration: raw.vaultGeneration as number, restrictionSequence: raw.restrictionSequence as number };
}

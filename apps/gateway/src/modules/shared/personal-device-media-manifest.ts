import {createHash} from "node:crypto";
import type {PersonalDeviceMediaManifest, PersonalDeviceMediaPart, PersonalDeviceMediaPolicy} from "./personal-device-media-types.js";
const id = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const keys = (value: Record<string, unknown>, allowed: string) => Object.keys(value).sort().join(",") === allowed;
function reject(): never {throw new Error("invalid_media_manifest");}
/** Structural normalization only. Caller must resolve original Owner policy inside business TX. */
export function parseDeviceMediaManifest(input: unknown, policy: PersonalDeviceMediaPolicy | null): {manifest: PersonalDeviceMediaManifest; digest: string; totalBytes: number} {
  if (!policy || !object(input) || !keys(input,"draftId,draftRevision,parts,version") || input.version !== 1 || !id(input.draftId) || !Number.isSafeInteger(input.draftRevision) || (input.draftRevision as number) < 1 || !Array.isArray(input.parts)) reject();
  const limit = policy.upload;
  if (!Number.isSafeInteger(limit.maxItems) || limit.maxItems < 1 || limit.maxItems > 8 || !Number.isSafeInteger(limit.maxItemBytes) || limit.maxItemBytes < 1 || limit.maxItemBytes > 16 * 1024 * 1024 || !Number.isSafeInteger(limit.maxTotalBytes) || limit.maxTotalBytes < 1 || limit.maxTotalBytes > 32 * 1024 * 1024 || input.parts.length < 1 || input.parts.length > limit.maxItems) reject();
  const seen = new Set<string>(); const parts: PersonalDeviceMediaPart[] = []; let totalBytes = 0;
  for (const raw of input.parts) {
    if (!object(raw) || !keys(raw,"byteLength,id,kind,mimeType,revision,sha256") || !id(raw.id) || seen.has(raw.id) || !Number.isSafeInteger(raw.revision) || (raw.revision as number) < 1 || !Number.isSafeInteger(raw.byteLength) || (raw.byteLength as number) < 1 || (raw.byteLength as number) > limit.maxItemBytes || typeof raw.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(raw.sha256)) reject();
    if (!(raw.kind === "image" && (raw.mimeType === "image/jpeg" || raw.mimeType === "image/png") || raw.kind === "audio" && raw.mimeType === "audio/wav") || !limit.mimeTypes.includes(raw.mimeType as PersonalDeviceMediaPart["mimeType"])) reject();
    totalBytes += raw.byteLength as number; if (totalBytes > limit.maxTotalBytes) reject(); seen.add(raw.id);
    parts.push({kind: raw.kind as PersonalDeviceMediaPart["kind"], id: raw.id, revision: raw.revision as number, mimeType: raw.mimeType as PersonalDeviceMediaPart["mimeType"], byteLength: raw.byteLength as number, sha256: raw.sha256});
  }
  const manifest: PersonalDeviceMediaManifest = {version: 1, draftId: input.draftId, draftRevision: input.draftRevision as number, parts};
  return {manifest, totalBytes, digest: createHash("sha256").update(JSON.stringify(["anyvia-device-media/1", manifest])).digest("hex")};
}

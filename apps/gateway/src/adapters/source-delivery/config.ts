import { createHash, timingSafeEqual } from "node:crypto";
import { lstatSync } from "../../windows-private-fs.js";
import { readRegularFileBuffer } from "../../private-fs.js";
import { strictSourceJson, SourceDeliveryError } from "@anyvia/contracts/source-delivery";
export interface SourceDeliveryConfig { sources: Array<{ sourceId: string; tokenSha256: string; enabled: boolean }> }
export function validateSourceDeliveryConfig(value: unknown): SourceDeliveryConfig {
  const v = value as SourceDeliveryConfig;
  if (!v || typeof v !== "object" || Object.keys(v).join() !== "sources" || !Array.isArray(v.sources) || v.sources.length < 1 || v.sources.length > 32) throw new Error("invalid source-delivery configuration");
  const ids = new Set<string>(), hashes = new Set<string>();
  for (const s of v.sources) {
    if (!s || typeof s !== "object" || Object.keys(s).sort().join() !== "enabled,sourceId,tokenSha256" ||
      typeof s.sourceId !== "string" || !/^[a-z0-9][a-z0-9-]{1,62}$/u.test(s.sourceId) ||
      typeof s.tokenSha256 !== "string" || !/^[0-9a-f]{64}$/u.test(s.tokenSha256) || typeof s.enabled !== "boolean" || ids.has(s.sourceId) || hashes.has(s.tokenSha256)) throw new Error("invalid source-delivery configuration");
    ids.add(s.sourceId); hashes.add(s.tokenSha256);
  }
  return v;
}
export function sourceDeliveryConfigFile(file: string | undefined): SourceDeliveryConfig | undefined {
  if (file === undefined) return undefined;
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 65536 || (stat.mode & 0o077) !== 0 || (process.getuid && stat.uid !== process.getuid())) throw new Error("source-delivery config must be a private regular file");
  return validateSourceDeliveryConfig(strictSourceJson(readRegularFileBuffer(file)));
}
export function sourceDeliveryIdentity(config: SourceDeliveryConfig, authorization: string | undefined): string {
  const token = /^Bearer ([A-Za-z0-9_-]{43,})$/u.exec(authorization ?? "")?.[1];
  if (!token || token.length > 512 || Buffer.from(token, "base64url").length < 32) throw new SourceDeliveryError("authentication_failed");
  const hash = createHash("sha256").update(token).digest();
  let found: SourceDeliveryConfig["sources"][number] | undefined;
  for (const entry of config.sources) if (timingSafeEqual(hash, Buffer.from(entry.tokenSha256, "hex"))) found = entry;
  if (!found) throw new SourceDeliveryError("authentication_failed");
  if (!found.enabled) throw new SourceDeliveryError("source_disabled"); return found.sourceId;
}

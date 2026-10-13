import { createPrivateKey, createPublicKey, randomUUID } from "node:crypto";
import { openSync, closeSync, fstatSync, readFileSync, writeFileSync, fsyncSync, renameSync, constants, existsSync, realpathSync } from "node:fs";
import { join, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { HostError, identifier, canonicalHost } from "@anyvia/contracts/host";
import type { RecoveryAnchor } from "../../modules/execution/ports/security.js";
import { FileRecoveryAnchor, type CurrentAnchorPointer } from "./recovery-anchor.js";
export interface LocalRecoveryConfiguration { mode: "local_test_authority"; directory: string; signing_key: string; public_key: string; pointers: string }
function privateBytes(path: string): Buffer { const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0)); try { const stat = fstatSync(fd); if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16 * 1048576 || process.platform !== "win32" && (stat.mode & 0o077)) throw new HostError("RESTORE_QUARANTINED"); return readFileSync(fd); } finally { closeSync(fd); } }
/** Local conformance authority is outside the business archive; independent deployment-admin protection is not inferred. */
export function localRecoveryAnchor(config: LocalRecoveryConfiguration, businessHome: string): RecoveryAnchor {
  const business = realpathSync(resolve(businessHome)); const inside = (path: string) => { const relation = relative(business, realpathSync(resolve(path))); return relation === "" || !isAbsolute(relation) && relation !== ".." && !relation.startsWith(`..${sep}`); };
  if (config.mode !== "local_test_authority" || [config.directory, config.signing_key, config.public_key, config.pointers].some(path => !isAbsolute(path) || inside(path))) throw new HostError("RESTORE_QUARANTINED");
  const pointer = (tenant: string): string => { identifier(tenant); return join(config.pointers, `${tenant}.json`); };
  return new FileRecoveryAnchor(config.directory, createPrivateKey(privateBytes(config.signing_key)), createPublicKey(privateBytes(config.public_key)), async tenant => existsSync(pointer(tenant)) ? JSON.parse(privateBytes(pointer(tenant)).toString("utf8")) as CurrentAnchorPointer : null, async (tenant, value) => {
    const path = pointer(tenant), current = JSON.parse(privateBytes(path).toString("utf8")) as CurrentAnchorPointer; if (BigInt(value.sequence) !== BigInt(current.sequence) + 1n) throw new HostError("RESTORE_QUARANTINED");
    const temporary = `${path}.${randomUUID()}.tmp`, fd = openSync(temporary, "wx", 0o600); try { writeFileSync(fd, canonicalHost(value) + "\n"); fsyncSync(fd); } finally { closeSync(fd); } renameSync(temporary, path); if (process.platform !== "win32") { const parent = openSync(dirname(path), "r"); try { fsyncSync(parent); } finally { closeSync(parent); } }
  });
}

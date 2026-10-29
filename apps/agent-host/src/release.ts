import { createHash, verify, createPublicKey, type KeyObject } from "node:crypto";
import { readFileSync, lstatSync, readdirSync } from "node:fs";
import { resolve, relative, join } from "node:path";
import { canonicalHost, HostError } from "@anyvia/contracts/host";

export interface HostRelease { format: "anyvia.host.release/1"; version: string; minimum_secure_version: string; os: string; arch: string; node_abi: string; schema_versions: number[]; protocol: string; issued_at: number; expires_at: number; signing: string; platform_signing: string; published: boolean; files: Array<{ path: string; digest: string }>; node_digest?: string; platform_identity?: { executable: string; publisher: string; signature?: string } }
function version(value: string): { numbers: number[]; prerelease: string[] } {
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([a-zA-Z0-9.-]+))?$/.exec(value);
  if (!match || value.length > 100) throw new HostError("PROTOCOL_INCOMPATIBLE");
  const numbers = match.slice(1, 4).map(Number), prerelease = match[4]?.split(".") ?? [];
  if (numbers.some(n => !Number.isSafeInteger(n)) ||
      prerelease.some(part => !part || /^[0-9]+$/.test(part) && !/^(0|[1-9][0-9]*)$/.test(part))) {
    throw new HostError("PROTOCOL_INCOMPATIBLE");
  }
  return { numbers, prerelease };
}
export function olderHostVersion(a: string, b: string): boolean {
  const leftVersion = version(a), rightVersion = version(b);
  for (let i = 0; i < 3; i++) {
    if (leftVersion.numbers[i]! < rightVersion.numbers[i]!) return true;
    if (leftVersion.numbers[i]! > rightVersion.numbers[i]!) return false;
  }
  if (!leftVersion.prerelease.length || !rightVersion.prerelease.length) {
    return leftVersion.prerelease.length > 0 && !rightVersion.prerelease.length;
  }
  for (let i = 0; i < Math.max(leftVersion.prerelease.length, rightVersion.prerelease.length); i++) {
    const left = leftVersion.prerelease[i], right = rightVersion.prerelease[i];
    if (left === right) continue;
    if (left === undefined) return true;
    if (right === undefined) return false;
    const leftNumeric = /^[0-9]+$/.test(left), rightNumeric = /^[0-9]+$/.test(right);
    if (leftNumeric && rightNumeric) return BigInt(left) < BigInt(right);
    if (leftNumeric !== rightNumeric) return leftNumeric;
    return left < right;
  }
  return false;
}
export function verifyHostRelease(packageRoot: string, envelope: { manifest: HostRelease; signature: string }, trustedRoot: KeyObject, minimum: string, revokedDigests: ReadonlySet<string>, schema: number, now = Date.now()): HostRelease {
  const manifest = envelope.manifest; if (trustedRoot.asymmetricKeyType !== "ed25519" || !verify(null, Buffer.from(canonicalHost(manifest)), trustedRoot, Buffer.from(envelope.signature, "base64url")) || manifest.format !== "anyvia.host.release/1" || manifest.expires_at <= now || manifest.issued_at > now || olderHostVersion(manifest.version, minimum) || olderHostVersion(manifest.version, manifest.minimum_secure_version) || manifest.os !== process.platform || manifest.arch !== process.arch || manifest.node_abi !== process.versions.modules || !manifest.schema_versions.includes(schema) || manifest.protocol !== "anyvia.host/1") throw new HostError("PROTOCOL_INCOMPATIBLE");
  const root = resolve(packageRoot); const expected = new Set<string>();
  for (const file of manifest.files) { if (expected.has(file.path) || file.path.includes("\\") || file.path.split("/").some(part => !part || part === ".." || part === ".")) throw new HostError("PROTOCOL_INCOMPATIBLE"); expected.add(file.path); const path = resolve(root, file.path); if (relative(root, path).startsWith("..") || lstatSync(path).isSymbolicLink() || !lstatSync(path).isFile()) throw new HostError("PROTOCOL_INCOMPATIBLE"); const digest = `sha256:${createHash("sha256").update(readFileSync(path)).digest("hex")}`; if (digest !== file.digest || revokedDigests.has(digest)) throw new HostError("PROTOCOL_INCOMPATIBLE"); }
  function walk(directory: string): string[] { return readdirSync(directory, { withFileTypes: true }).flatMap(entry => { const path = join(directory, entry.name); if (entry.isSymbolicLink()) throw new HostError("PROTOCOL_INCOMPATIBLE"); return entry.isDirectory() ? walk(path) : [relative(root, path).replaceAll("\\", "/")]; }); }
  if (walk(root).some(path => !expected.has(path))) throw new HostError("PROTOCOL_INCOMPATIBLE"); return manifest;
}

export interface HostReleasePolicy { format: "anyvia.host.policy/1"; sequence: string; minimum_secure_version: string; revoked_digests: string[]; issued_at: number; expires_at: number }
export function verifyReleasePolicy(envelope: { policy: HostReleasePolicy; signature: string }, root: KeyObject, prior: { sequence: string; minimum: string }, now = Date.now()): HostReleasePolicy {
  const p = envelope.policy;
  if (root.asymmetricKeyType !== "ed25519" || !verify(null, Buffer.from(canonicalHost(p)), root, Buffer.from(envelope.signature, "base64url")) || p.format !== "anyvia.host.policy/1" || !/^(0|[1-9][0-9]*)$/.test(p.sequence) || BigInt(p.sequence) < BigInt(prior.sequence) || !Number.isSafeInteger(p.issued_at) || !Number.isSafeInteger(p.expires_at) || p.issued_at > now || p.expires_at <= now || olderHostVersion(p.minimum_secure_version, prior.minimum) || !Array.isArray(p.revoked_digests) || p.revoked_digests.length > 100000 || p.revoked_digests.some(digest => !/^sha256:[0-9a-f]{64}$/.test(digest)) || new Set(p.revoked_digests).size !== p.revoked_digests.length) throw new HostError("PROTOCOL_INCOMPATIBLE");
  return p;
}
export interface HostRootTransition { format: "anyvia.host.root-transition/1"; sequence: string; previous_digest: string; next_root: string; next_digest: string; minimum_secure_version: string; expires_at: number }
export function verifyRootTransition(envelope: { transition: HostRootTransition; old_signature: string; new_signature: string }, root: KeyObject, sequence: string, minimum: string, now = Date.now()): KeyObject {
  const t = envelope.transition, next = createPublicKey(t.next_root), digest = (key: KeyObject) => "sha256:" + createHash("sha256").update(key.export({ format: "der", type: "spki" })).digest("hex"), bytes = Buffer.from(canonicalHost(t));
  if (t.format !== "anyvia.host.root-transition/1" || !/^(0|[1-9][0-9]*)$/.test(t.sequence) || BigInt(t.sequence) <= BigInt(sequence) || t.previous_digest !== digest(root) || t.next_digest !== digest(next) || next.asymmetricKeyType !== "ed25519" || root.asymmetricKeyType !== "ed25519" || !Number.isSafeInteger(t.expires_at) || t.expires_at <= now || olderHostVersion(t.minimum_secure_version, minimum) || !verify(null, bytes, root, Buffer.from(envelope.old_signature, "base64url")) || !verify(null, bytes, next, Buffer.from(envelope.new_signature, "base64url"))) throw new HostError("AUTH_REVOKED");
  return next;
}

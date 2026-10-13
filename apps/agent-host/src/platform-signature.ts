import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { resolve, relative } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPublicKey, verify } from "node:crypto";
import { HostError } from "@anyvia/contracts/host";
import type { HostRelease } from "./release.js";

/** Publisher identity is covered by the separately pinned release root. A label
 * in a manifest is never evidence of an OS signature. */
export function verifyPlatformSignature(root: string, manifest: HostRelease): void {
  const identity = manifest.platform_identity;
  if (!identity || manifest.platform_signing !== "verified" || !identity.publisher || !identity.executable || relative(resolve(root), resolve(root, identity.executable)).startsWith("..") || !manifest.files.some(file => file.path === identity.executable)) throw new HostError("PROTOCOL_INCOMPATIBLE");
  const executable = resolve(root, identity.executable);
  try {
    if (process.platform === "darwin") {
      if (!/^[A-Z0-9]{10}$/.test(identity.publisher)) throw new HostError("AUTH_REVOKED");
      execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", executable], { timeout: 15000, stdio: "pipe" });
      // codesign writes identity details to stderr; inspect a bounded result from spawnSync.
      const checked = spawnSync("/usr/bin/codesign", ["--display", "--verbose=4", executable], { timeout: 15000, maxBuffer: 65536, encoding: "utf8" });
      if (checked.status !== 0 || !new RegExp("^TeamIdentifier=" + identity.publisher + "$", "m").test(checked.stdout + checked.stderr)) throw new HostError("AUTH_REVOKED");
      execFileSync("/usr/sbin/spctl", ["--assess", "--type", "execute", executable], { timeout: 20000, stdio: "pipe" });
    } else if (process.platform === "win32") {
      if (!/^[0-9A-F]{40,64}$/.test(identity.publisher)) throw new HostError("AUTH_REVOKED");
      const script = "$s=Get-AuthenticodeSignature -LiteralPath $args[0]; if($s.Status -ne 'Valid' -or $s.SignerCertificate.Thumbprint -ne $args[1]){exit 1}";
      const directory = mkdtempSync(join(tmpdir(), "anyvia-signature-check-")), path = join(directory, "verify.ps1");
      try { writeFileSync(path, script, { mode: 0o600, flag: "wx" }); execFileSync("pwsh", ["-NoProfile", "-NonInteractive", "-File", path, executable, identity.publisher], { timeout: 20000, stdio: "pipe" }); } finally { rmSync(directory, { recursive: true }); }
    } else if (process.platform === "linux") {
      const publisher = createPublicKey(identity.publisher); if (publisher.asymmetricKeyType !== "ed25519" || !identity.signature || !verify(null, readFileSync(executable), publisher, Buffer.from(identity.signature, "base64url"))) throw new HostError("AUTH_REVOKED");
    } else throw new HostError("CAPABILITY_UNVERIFIED");
  } catch { throw new HostError("PROTOCOL_INCOMPATIBLE"); }
}

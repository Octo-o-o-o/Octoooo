import { expect, it } from "vitest";
import { generateKeyPairSync, sign, createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { canonicalHost } from "@anyvia/contracts/host";
import { olderHostVersion } from "../apps/agent-host/src/release.js";
import { installHost, upgradeHost, readInstallation, applyHostPolicy, rollbackHost, rotateHostRoot, recoverHostRoot } from "../apps/agent-host/src/installer.js";

it.each([
  ["1.2.3", "1.2.3", false],
  ["1.9.9", "2.0.0", true], ["2.0.0", "1.9.9", false],
  ["1.2.9", "1.3.0", true], ["1.3.0", "1.2.9", false],
  ["1.2.3", "1.2.4", true], ["1.2.4", "1.2.3", false],
  ["1.0.0-alpha", "1.0.0", true], ["1.0.0", "1.0.0-alpha", false],
  ["1.0.0-alpha", "1.0.0-alpha.1", true], ["1.0.0-alpha.1", "1.0.0-alpha", false],
  ["1.0.0-1", "1.0.0-alpha", true], ["1.0.0-alpha", "1.0.0-1", false],
  ["1.0.0-alpha", "1.0.0-beta", true], ["1.0.0-beta", "1.0.0-alpha", false],
  ["1.0.0-9007199254740992", "1.0.0-9007199254740993", true],
  ["1.0.0-9007199254740993", "1.0.0-9007199254740992", false],
  ["1.0.0-alpha.1", "1.0.0-alpha.1", false],
] as const)("preserves Host security version ordering: %s < %s is %s", (left, right, expected) => {
  expect(olderHostVersion(left, right)).toBe(expected);
});

it.each(["01.0.0", "1.01.0", "1.0.01", "1.0.0-01", "1.0.0-alpha..1", "1.0.0-",
  "9007199254740992.0.0", "v1.0.0", "1.0", "1.0.0+build", `1.0.0-${"a".repeat(95)}`])(
  "rejects incompatible Host version %s in either comparison position", value => {
    expect(() => olderHostVersion(value, "1.0.0")).toThrow("PROTOCOL_INCOMPATIBLE");
    expect(() => olderHostVersion("1.0.0", value)).toThrow("PROTOCOL_INCOMPATIBLE");
  },
);

it("A27 prereleases respect security floors and an upgrade cannot silently change its signing root", async () => {
  expect(olderHostVersion("1.0.0-local.1", "1.0.0")).toBe(true); expect(olderHostVersion("1.0.0-local.10", "1.0.0-local.2")).toBe(false); expect(olderHostVersion("1.0.1", "1.0.0")).toBe(false);
  const directory = mkdtempSync(join(tmpdir(), "anyvia-release-vector-")), first = generateKeyPairSync("ed25519"), other = generateKeyPairSync("ed25519");
  try {
    const home = join(directory, "home"), root = join(directory, "installed"), config = join(directory, "config.json"); mkdirSync(home); writeFileSync(config, JSON.stringify({ format: "anyvia.agent-host/1", home })); const original = join(home, "retained-journal"); writeFileSync(original, "owned evidence");
    const candidate = (name: string, key: typeof first, version: string) => { const packageRoot = join(directory, name); mkdirSync(packageRoot); const bytes = "synthetic release bytes"; writeFileSync(join(packageRoot, "main.js"), bytes); const manifest = { format: "anyvia.host.release/1", version, minimum_secure_version: "0.1.0-0", os: process.platform, arch: process.arch, node_abi: process.versions.modules, schema_versions: [1], protocol: "anyvia.host/1", issued_at: Date.now(), expires_at: Date.now() + 60000, signing: "local_test_key", platform_signing: "NOT_RUN", published: false, files: [{ path: "main.js", digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}` }] }; const path = join(directory, `${name}.json`), trusted = join(directory, `${name}.pub`); writeFileSync(path, JSON.stringify({ manifest, signature: sign(null, Buffer.from(canonicalHost(manifest)), key.privateKey).toString("base64url") })); writeFileSync(trusted, key.publicKey.export({ format: "pem", type: "spki" })); return { package: packageRoot, manifest: path, trusted_root: trusted, allow_local_test_signature: true }; };
    const installed = await installHost({ ...candidate("first", first, "0.1.0-local.1"), root, runtime_home: home, config, node: process.execPath });
    await expect(upgradeHost(root, candidate("switched", other, "0.2.0-local.1"))).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    const upgraded = await upgradeHost(root, candidate("valid", first, "0.2.0-local.1")); expect(upgraded.previous).toBe(installed.current); expect(readFileSync(original, "utf8")).toBe("owned evidence");
    expect((await rollbackHost(root)).current).toBe(installed.current); expect((await rollbackHost(root)).current).toBe(upgraded.current);
    const policy = { format: "anyvia.host.policy/1", sequence: "1", minimum_secure_version: "0.2.0-local.1", revoked_digests: [], issued_at: Date.now(), expires_at: Date.now() + 60000 }, policyPath = join(directory, "policy.json"); writeFileSync(policyPath, JSON.stringify({ policy, signature: sign(null, Buffer.from(canonicalHost(policy)), first.privateKey).toString("base64url") })); await applyHostPolicy(root, policyPath); await expect(rollbackHost(root)).rejects.toMatchObject({ code: "PROTOCOL_INCOMPATIBLE" });
    const prior = readInstallation(root), keyDigest = (key: typeof first.publicKey) => "sha256:" + createHash("sha256").update(key.export({ format: "der", type: "spki" })).digest("hex"), transition = { format: "anyvia.host.root-transition/1", sequence: "1", previous_digest: keyDigest(first.publicKey), next_root: String(other.publicKey.export({ format: "pem", type: "spki" })), next_digest: keyDigest(other.publicKey), minimum_secure_version: "0.2.0-local.1", expires_at: Date.now() + 60000 }, transitionPath = join(directory, "transition.json"), bytes = Buffer.from(canonicalHost(transition)); writeFileSync(transitionPath, JSON.stringify({ transition, old_signature: sign(null, bytes, first.privateKey).toString("base64url"), new_signature: sign(null, bytes, other.privateKey).toString("base64url") }));
    await rotateHostRoot(root, transitionPath); writeFileSync(join(root, "installation.json"), canonicalHost(prior)); expect(() => readInstallation(root)).toThrow("RESTORE_QUARANTINED"); expect((await recoverHostRoot(root)).trusted_root_digest).toBe(keyDigest(other.publicKey)); expect(readFileSync(original, "utf8")).toBe("owned evidence");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

import { createPublicKey, randomUUID, createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, openSync, fsyncSync, closeSync, renameSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve, relative, basename } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { HostError, canonicalHost } from "@anyvia/contracts/host";
import { verifyReleasePolicy, verifyRootTransition, verifyHostRelease, olderHostVersion, type HostRelease } from "./release.js";
import { verifyPlatformSignature } from "./platform-signature.js";
import { hostControl } from "./control.js";
import { RemoteHostSecurity, publicKeyDigest, type HostSecurityFloor, type RootTransitionEnvelope } from "./security-anchor.js";
import { windowsArgument } from "./windows-native-process.js";
const exec = promisify(execFile);
export interface Installation { format: "anyvia.host.installation/1"; id: string; root: string; runtime_home: string; config: string; node: string; node_digest: string; current: string; previous: string | null; service_registered: boolean; service_path: string; minimum_version: string; schema: number; trusted_root_digest: string; local_test_installation: boolean; policy_sequence?: string; revoked_digests?: string[]; root_sequence?: string; security_authority?: string; security_host_id?: string }
function atomic(path: string, value: unknown) { const temporary = `${path}.${randomUUID()}.tmp`, fd = openSync(temporary, "wx", 0o600); try { writeFileSync(fd, canonicalHost(value) + "\n"); fsyncSync(fd); } finally { closeSync(fd); } renameSync(temporary, path); if (process.platform !== "win32") { const parent = openSync(resolve(path, ".."), "r"); try { fsyncSync(parent); } finally { closeSync(parent); } } }
export async function installHost(input: { root: string; package: string; manifest: string; trusted_root: string; runtime_home: string; config: string; node: string; allow_local_test_signature: boolean; security_authority?: string }): Promise<Installation> {
  if (![input.root, input.package, input.manifest, input.trusted_root, input.runtime_home, input.config, input.node].every(isAbsolute) || existsSync(input.root)) throw new HostError("INVALID_REQUEST");
  input = { ...input, node: realpathSync(input.node) };
  const envelope = JSON.parse(readFileSync(input.manifest, "utf8")) as { manifest: HostRelease; signature: string }; if (!input.allow_local_test_signature && envelope.manifest.platform_signing !== "verified") throw new HostError("PROTOCOL_INCOMPATIBLE");
  const nodeDigest = "sha256:" + createHash("sha256").update(readFileSync(input.node)).digest("hex");
  if (!input.allow_local_test_signature) { verifyPlatformSignature(input.package, envelope.manifest); if (envelope.manifest.node_digest !== nodeDigest) throw new HostError("TARGET_CHANGED"); }
  const trust = createPublicKey(readFileSync(input.trusted_root)); verifyHostRelease(input.package, envelope, trust, input.allow_local_test_signature ? "0.1.0-0" : "0.1.0", new Set(), 1); const config = JSON.parse(readFileSync(input.config, "utf8")); if (config.home !== input.runtime_home || config.format !== "anyvia.agent-host/1") throw new HostError("AUTH_REVOKED");
  if (!input.allow_local_test_signature && !input.security_authority) throw new HostError("CAPABILITY_UNVERIFIED");
  const anchor = input.security_authority ? new RemoteHostSecurity(input.security_authority, input.root, input.runtime_home) : null;
  if (anchor) await anchor.advance({ format: "anyvia.host.security-floor/1", host_id: anchor.config.host_id, sequence: "0", root_key: String(trust.export({ format: "pem", type: "spki" })), root_digest: publicKeyDigest(String(trust.export({ format: "pem", type: "spki" }))), root_sequence: "0", policy_sequence: "0", minimum_version: envelope.manifest.minimum_secure_version, revoked_digests: [] });
  mkdirSync(input.root, { mode: 0o700 }); const identity = randomUUID(), directory = join(input.root, "versions", envelope.manifest.version); mkdirSync(join(input.root, "versions")); cpSync(input.package, directory, { recursive: true }); verifyHostRelease(directory, envelope, trust, envelope.manifest.minimum_secure_version, new Set(), 1); mkdirSync(join(input.root, "manifests")); writeFileSync(join(input.root, "manifests", `${envelope.manifest.version}.json`), canonicalHost(envelope), { mode: 0o600, flag: "wx" }); writeFileSync(join(input.root, "trust-root.pub"), trust.export({ format: "pem", type: "spki" }), { mode: 0o600, flag: "wx" });
  const installed: Installation = { format: "anyvia.host.installation/1", id: identity, root: input.root, runtime_home: input.runtime_home, config: input.config, node: input.node, node_digest: nodeDigest, current: directory, previous: null, service_registered: false, service_path: join(input.root, process.platform === "darwin" ? "host.plist" : process.platform === "win32" ? "host-task.ps1" : `anyvia-host-${identity}.service`), minimum_version: envelope.manifest.minimum_secure_version, schema: 1, trusted_root_digest: `sha256:${createHash("sha256").update(trust.export({ format: "der", type: "spki" })).digest("hex")}`, local_test_installation: input.allow_local_test_signature };
  if (input.security_authority && anchor) { installed.security_authority = input.security_authority; installed.security_host_id = anchor.config.host_id; }
  atomic(join(input.root, "installation.json"), installed); return installed;
}
export function readInstallation(root: string): Installation { const installation = JSON.parse(readFileSync(join(root, "installation.json"), "utf8")) as Installation; if (!isAbsolute(root) || installation.format !== "anyvia.host.installation/1" || resolve(root) !== installation.root || relative(join(root, "versions"), installation.current).startsWith("..")) throw new HostError("AUTH_REVOKED"); const key = createPublicKey(readFileSync(join(root, "trust-root.pub"))); if ("sha256:" + createHash("sha256").update(key.export({ format: "der", type: "spki" })).digest("hex") !== installation.trusted_root_digest) throw new HostError("RESTORE_QUARANTINED"); if ("sha256:" + createHash("sha256").update(readFileSync(installation.node)).digest("hex") !== installation.node_digest) throw new HostError("TARGET_CHANGED"); return installation; }
export async function upgradeHost(root: string, candidate: { package: string; manifest: string; trusted_root: string; allow_local_test_signature: boolean }): Promise<Installation> {
  const installed = readInstallation(root);
  await assertInstalledSecurity(installed);
  const trust = createPublicKey(readFileSync(candidate.trusted_root)); if (`sha256:${createHash("sha256").update(trust.export({ format: "der", type: "spki" })).digest("hex")}` !== installed.trusted_root_digest || installed.local_test_installation !== candidate.allow_local_test_signature) throw new HostError("AUTH_REVOKED");
  const envelope = JSON.parse(readFileSync(candidate.manifest, "utf8")); if (!candidate.allow_local_test_signature && envelope.manifest.platform_signing !== "verified") throw new HostError("PROTOCOL_INCOMPATIBLE"); verifyHostRelease(candidate.package, envelope, trust, installed.minimum_version, new Set(installed.revoked_digests ?? []), installed.schema);
 if (!candidate.allow_local_test_signature) { verifyPlatformSignature(candidate.package, envelope.manifest); if (envelope.manifest.node_digest !== installed.node_digest) throw new HostError("TARGET_CHANGED"); }
 if (installed.service_registered) { const status = await hostControl(installed.runtime_home, JSON.parse(readFileSync(installed.config, "utf8")).transport.hello.node_id, "drain"); if (status.unresolved !== 0 || status.inflight !== 0) throw new HostError("DELIVERY_UNKNOWN"); await unregisterService(installed); }
  const directory = join(root, "versions", envelope.manifest.version); if (existsSync(directory)) throw new HostError("IDEMPOTENCY_CONFLICT"); cpSync(candidate.package, directory, { recursive: true }); verifyHostRelease(directory, envelope, trust, installed.minimum_version, new Set(installed.revoked_digests ?? []), installed.schema); writeFileSync(join(root, "manifests", `${envelope.manifest.version}.json`), canonicalHost(envelope), { mode: 0o600, flag: "wx" }); const next = { ...installed, previous: installed.current, current: directory, service_registered: false, minimum_version: olderHostVersion(installed.minimum_version, envelope.manifest.minimum_secure_version) ? envelope.manifest.minimum_secure_version : installed.minimum_version }; await advanceInstalledSecurity(next); atomic(join(root, "installation.json"), next); return next;
}
const xml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
export async function registerService(installed: Installation): Promise<void> {
  await assertInstalledSecurity(installed);
  const manifest = JSON.parse(readFileSync(join(installed.root, "manifests", basename(installed.current) + ".json"), "utf8")); verifyHostRelease(installed.current, manifest, createPublicKey(readFileSync(join(installed.root, "trust-root.pub"))), installed.minimum_version, new Set(installed.revoked_digests ?? []), installed.schema);
  if ("sha256:" + createHash("sha256").update(readFileSync(installed.node)).digest("hex") !== installed.node_digest) throw new HostError("TARGET_CHANGED");
  if (!installed.local_test_installation) verifyPlatformSignature(installed.current, manifest.manifest);
  const label = `com.anyvia.agent-host.${installed.id}`; const entry = join(installed.current, "dist/main.js");
  if (process.platform === "darwin") { writeFileSync(installed.service_path, `<?xml version="1.0"?><plist version="1.0"><dict><key>Label</key><string>${label}</string><key>ProgramArguments</key><array>${[installed.node, entry, "run", installed.config, "--installation-root", installed.root].map(v => `<string>${xml(v)}</string>`).join("")}</array><key>RunAtLoad</key><true/><key>KeepAlive</key><false/><key>WorkingDirectory</key><string>${xml(installed.runtime_home)}</string><key>StandardOutPath</key><string>${xml(join(installed.runtime_home, "service.log"))}</string><key>StandardErrorPath</key><string>${xml(join(installed.runtime_home, "service-error.log"))}</string></dict></plist>`, { mode: 0o600 }); await exec("/bin/launchctl", ["bootstrap", `gui/${process.getuid!()}`, installed.service_path], { timeout: 15000 }); }
  else if (process.platform === "linux") { if ([installed.node, entry, installed.config, installed.root].some(v => /[\n%"\\]/u.test(v))) throw new HostError("INVALID_REQUEST"); writeFileSync(installed.service_path, `[Unit]\nDescription=Anyvia isolated Agent Host ${installed.id}\n[Service]\nExecStart="${installed.node}" "${entry}" run "${installed.config}" --installation-root "${installed.root}"\nRestart=no\nNoNewPrivileges=true\nPrivateTmp=true\n[Install]\nWantedBy=default.target\n`, { mode: 0o600 }); await exec("systemctl", ["--user", "link", installed.service_path], { timeout: 15000 }); await exec("systemctl", ["--user", "start", basename(installed.service_path)], { timeout: 15000 }); }
  else if (process.platform === "win32") { const escape = (v: string) => `'${v.replaceAll("'", "''")}'`; const script = `$ErrorActionPreference='Stop'\n$action=New-ScheduledTaskAction -Execute ${escape(installed.node)} -Argument ${escape(windowsArgument(entry) + " run " + windowsArgument(installed.config) + " --installation-root " + windowsArgument(installed.root))}\nRegister-ScheduledTask -TaskName ${escape(label)} -Action $action -Trigger (New-ScheduledTaskTrigger -AtLogOn) -RunLevel Limited | Out-Null\nStart-ScheduledTask -TaskName ${escape(label)}\n`; writeFileSync(installed.service_path, script, { mode: 0o600 }); await exec("pwsh", ["-NoProfile", "-File", installed.service_path], { timeout: 15000 }); } else throw new HostError("CAPABILITY_UNVERIFIED");
  atomic(join(installed.root, "installation.json"), { ...installed, service_registered: true });
}
export async function unregisterService(installed: Installation): Promise<void> {
  const node = JSON.parse(readFileSync(installed.config, "utf8")).transport.hello.node_id; const status = await hostControl(installed.runtime_home, node, "drain"); if (status.unresolved !== 0 || status.inflight !== 0) throw new HostError("DELIVERY_UNKNOWN"); await hostControl(installed.runtime_home, node, "stop");
  if ("sha256:" + createHash("sha256").update(readFileSync(installed.node)).digest("hex") !== installed.node_digest) throw new HostError("TARGET_CHANGED");
  const label = `com.anyvia.agent-host.${installed.id}`; if (process.platform === "darwin") await exec("/bin/launchctl", ["bootout", `gui/${process.getuid!()}/${label}`], { timeout: 15000 });
  else if (process.platform === "linux") { await exec("systemctl", ["--user", "stop", basename(installed.service_path)], { timeout: 15000 }); await exec("systemctl", ["--user", "disable", basename(installed.service_path)], { timeout: 15000 }); }
  else if (process.platform === "win32") await exec("pwsh", ["-NoProfile", "-Command", `Unregister-ScheduledTask -TaskName '${label}' -Confirm:$false`], { timeout: 15000 });
  atomic(join(installed.root, "installation.json"), { ...installed, service_registered: false, uninstalled_at: Date.now(), retained: [installed.runtime_home, installed.current, installed.previous] });
}
export function installationDigest(installed: Installation): string { return `sha256:${createHash("sha256").update(canonicalHost(installed)).digest("hex")}`; }


export async function applyHostPolicy(root: string, envelopePath: string): Promise<Installation> {
  const installed = readInstallation(root), trust = createPublicKey(readFileSync(join(root, "trust-root.pub")));
  const envelope = JSON.parse(readFileSync(envelopePath, "utf8")), policy = verifyReleasePolicy(envelope, trust, { sequence: installed.policy_sequence ?? "0", minimum: installed.minimum_version });
  if (policy.sequence === installed.policy_sequence && (policy.minimum_secure_version !== installed.minimum_version || canonicalHost(policy.revoked_digests) !== canonicalHost(installed.revoked_digests))) throw new HostError("IDEMPOTENCY_CONFLICT");
  const next = { ...installed, policy_sequence: policy.sequence, minimum_version: policy.minimum_secure_version, revoked_digests: policy.revoked_digests };
  await advanceInstalledSecurity(next); atomic(join(root, "release-policy.json"), envelope); atomic(join(root, "installation.json"), next); return next;
}
export async function rollbackHost(root: string): Promise<Installation> {
  const installed = readInstallation(root); if (!installed.previous) throw new HostError("PROTOCOL_INCOMPATIBLE");
  await assertInstalledSecurity(installed);
  const trust = createPublicKey(readFileSync(join(root, "trust-root.pub"))), version = basename(installed.previous), envelope = JSON.parse(readFileSync(join(root, "manifests", version + ".json"), "utf8"));
  verifyHostRelease(installed.previous, envelope, trust, installed.minimum_version, new Set(installed.revoked_digests ?? []), installed.schema);
  if (installed.service_registered) { const status = await hostControl(installed.runtime_home, JSON.parse(readFileSync(installed.config, "utf8")).transport.hello.node_id, "drain"); if (status.unresolved || status.inflight) throw new HostError("DELIVERY_UNKNOWN"); await unregisterService(installed); }
  const next = { ...installed, current: installed.previous, previous: installed.current, service_registered: false }; atomic(join(root, "installation.json"), next); return next;
}
export async function rotateHostRoot(root: string, envelopePath: string): Promise<Installation> {
  const installed = readInstallation(root); if (installed.service_registered) throw new HostError("DELIVERY_UNKNOWN");
  const trust = createPublicKey(readFileSync(join(root, "trust-root.pub"))), envelope = JSON.parse(readFileSync(envelopePath, "utf8")), nextRoot = verifyRootTransition(envelope, trust, installed.root_sequence ?? "0", installed.minimum_version);
  // Installing the transition never blesses packages signed by the previous root.
  const next = { ...installed, root_sequence: envelope.transition.sequence, trusted_root_digest: "sha256:" + createHash("sha256").update(nextRoot.export({ format: "der", type: "spki" })).digest("hex"), minimum_version: envelope.transition.minimum_secure_version };
  atomic(join(root, "root-transition.json"), { envelope, previous_root: trust.export({ format: "pem", type: "spki" }), previous_installation: installed }); await advanceInstalledSecurity(next, String(nextRoot.export({ format: "pem", type: "spki" })), envelope); const temporary = join(root, "trust-root." + randomUUID() + ".tmp"); writeFileSync(temporary, nextRoot.export({ format: "pem", type: "spki" }), { mode: 0o600, flag: "wx" }); const fd = openSync(temporary, "r+"); try { fsyncSync(fd); } finally { closeSync(fd); } renameSync(temporary, join(root, "trust-root.pub")); atomic(join(root, "installation.json"), next); return next;
}
export async function recoverHostRoot(root: string): Promise<Installation> {
  if (!isAbsolute(root)) throw new HostError("AUTH_REVOKED");
  const pending = JSON.parse(readFileSync(join(root, "root-transition.json"), "utf8")), current = JSON.parse(readFileSync(join(root, "installation.json"), "utf8")) as Installation, prior = pending.previous_installation as Installation;
  if (current.service_registered || current.root !== resolve(root) || prior.root !== current.root || prior.id !== current.id || current.trusted_root_digest !== prior.trusted_root_digest || canonicalHost(current) !== canonicalHost(prior)) throw new HostError("RESTORE_QUARANTINED");
  const old = createPublicKey(pending.previous_root); if ("sha256:" + createHash("sha256").update(old.export({ format: "der", type: "spki" })).digest("hex") !== current.trusted_root_digest) throw new HostError("AUTH_REVOKED");
  const nextRoot = verifyRootTransition(pending.envelope, old, current.root_sequence ?? "0", current.minimum_version), next = { ...current, root_sequence: pending.envelope.transition.sequence, trusted_root_digest: "sha256:" + createHash("sha256").update(nextRoot.export({ format: "der", type: "spki" })).digest("hex"), minimum_version: pending.envelope.transition.minimum_secure_version };
  const actual = createPublicKey(readFileSync(join(root, "trust-root.pub"))), actualDigest = "sha256:" + createHash("sha256").update(actual.export({ format: "der", type: "spki" })).digest("hex");
  if (actualDigest !== next.trusted_root_digest && actualDigest !== current.trusted_root_digest) throw new HostError("RESTORE_QUARANTINED");
  await advanceInstalledSecurity(next, String(nextRoot.export({ format: "pem", type: "spki" })), pending.envelope);
  const temporary = join(root, "trust-root." + randomUUID() + ".tmp"); writeFileSync(temporary, nextRoot.export({ format: "pem", type: "spki" }), { flag: "wx", mode: 0o600 }); const fd = openSync(temporary, "r+"); try { fsyncSync(fd); } finally { closeSync(fd); } renameSync(temporary, join(root, "trust-root.pub")); atomic(join(root, "installation.json"), next); return readInstallation(root);
}

function anchorFor(installed: Installation): RemoteHostSecurity | null {
  if (!installed.security_authority) { if (!installed.local_test_installation) throw new HostError("RESTORE_QUARANTINED"); return null; }
  const anchor = new RemoteHostSecurity(installed.security_authority, installed.root, installed.runtime_home); if (anchor.config.host_id !== installed.security_host_id) throw new HostError("RESTORE_QUARANTINED"); return anchor;
}
async function advanceInstalledSecurity(installed: Installation, rootKey = readFileSync(join(installed.root, "trust-root.pub"), "utf8"), transition?: RootTransitionEnvelope): Promise<void> {
  const anchor = anchorFor(installed); if (!anchor) return;
  const floor: HostSecurityFloor = { format: "anyvia.host.security-floor/1", host_id: anchor.config.host_id, sequence: "0", root_key: rootKey, root_digest: installed.trusted_root_digest, root_sequence: installed.root_sequence ?? "0", policy_sequence: installed.policy_sequence ?? "0", minimum_version: installed.minimum_version, revoked_digests: installed.revoked_digests ?? [] };
  await anchor.advance(floor, transition);
}
export async function assertInstalledSecurity(installed: Installation): Promise<void> {
  const anchor = anchorFor(installed); if (!anchor) return;
  const floor = await anchor.read(); if (!floor || floor.root_digest !== installed.trusted_root_digest || floor.root_sequence !== (installed.root_sequence ?? "0") || floor.policy_sequence !== (installed.policy_sequence ?? "0") || olderHostVersion(installed.minimum_version, floor.minimum_version) || floor.revoked_digests.some(digest => !(installed.revoked_digests ?? []).includes(digest))) throw new HostError("RESTORE_QUARANTINED");
  const envelope = JSON.parse(readFileSync(join(installed.root, "manifests", basename(installed.current) + ".json"), "utf8")); verifyHostRelease(installed.current, envelope, createPublicKey(floor.root_key), floor.minimum_version, new Set(floor.revoked_digests), installed.schema);
}

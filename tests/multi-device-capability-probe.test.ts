import { test, expect } from "vitest";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { fixtureScope } from "./multi-device-fixture.js";
import { probeHost } from "../apps/agent-host/src/probe.js";
import { hostDigest } from "../protocol/src/host-ticket.js";

test("A12 authenticated Host probe precedes manifest approval; a Surface boolean cannot attest native capability", async () => {
  const f = await loopFixture(), directory = f.server["deps"].directory;
  try {
    const root = realpathSync(f.temporary), parent = join(root, "planned"); mkdirSync(parent, { mode: 0o700 });
    const peer = { node: "node-a", generation: "1", certificateThumbprint: JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data).certificate_thumbprint };
    const scope = fixtureScope(); const nonce = await directory.beginCapabilityProbe(scope, "node-a"); expect(nonce.nonce).toBeTruthy();
    const sha = (path: string) => "sha256:" + createHash("sha256").update(readFileSync(path)).digest("hex"), git = realpathSync(execFileSync(process.platform === "win32" ? "where.exe" : "which", ["git"], { encoding: "utf8" }).trim().split(/\r?\n/)[0]!);
    const report = await probeHost({ format: "anyvia.agent-host/1", instances: [{ provider: "codex", executable: process.execPath, executable_digest: sha(process.execPath), args: [resolve("tests/fixtures/multi-device/native-rpc.cjs")], cwd: root, runtime_home: join(root, "runtime"), instance_id: "probed-instance", connector_revision: "probe-connector-1", checkout_id: "probed-checkout", model: null, control_scope: { tenant_id: "tenant-a", actor_id: "alice", space_ids: ["default"] } }], workspaces: [{ root_id: "probe-root", repository_id: "probe-repository", checkout_id: "probed-checkout", repository: resolve("."), checkout_parent: parent, checkout: join(parent, "isolated"), commit: execFileSync(git, ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(), home: root, git_executable: git, git_digest: sha(git) }], transport: { gateway: f.origin + "/", ca: join(root, "ca.crt"), cert: join(root, "client.crt"), key: join(root, "client.key"), proxy: null, hello: { protocol: "anyvia.host/1", tenant_id: "tenant-a", node_id: "node-a", node_generation: "1", boot_id: "probe-only", host_version: "fixture", manifest_digest: hostDigest("unused"), stream_id: null, stream_generation: null, cursor: "0" } } });
    expect(report.recorded).toBe(true); const node = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data), probe = node.capability_probe;
    const selected = { digest: probe.digest, instance: { ...probe.instances[0], manifest_digest: probe.digest }, checkout: probe.checkouts[0] };
    await expect(directory.approveManifest(scope, "node-a", { ...selected, instance: { ...selected.instance, executable_digest: hostDigest("different-binary") } })).rejects.toMatchObject({ code: "CAPABILITY_UNVERIFIED" });
    await directory.approveManifest(scope, "node-a", selected); expect((await f.transactions.directory(scope)).instances.some(instance => instance.id === "probed-instance" && instance.manifest_approved)).toBe(true);
    await expect(directory.recordCapabilityProbe({ ...scope, actor: "node-a", device: null, service: true }, peer, { nonce: nonce.nonce, digest: probe.digest, instances: probe.instances, checkouts: probe.checkouts })).rejects.toMatchObject({ code: "CAPABILITY_UNVERIFIED" });
  } finally { await f.close(); }
}, 30000);

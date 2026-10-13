import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { randomBytes, createHash } from "node:crypto";
import assert from "node:assert/strict";
import { localTls } from "./multi-device-local-infra.js";
const exec = promisify(execFile);
async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-multi-device-linux-broker.ts --output <new-private-directory> --image <existing-linux-test-image> --host-package <current-built-local-package> --seed <integer> --timeout-seconds <30..180>\nActual NativeRpcConnector + signed tickets + UID/cgroup/Landlock/network namespace + Unix broker + local TLS synthetic model. Required namespace capabilities are confined to this unique local container and removed before task execution. No cloud, real provider, global install or image pull.\n"); return; }
  const arg = (name: string) => { const at = process.argv.indexOf(name); if (at < 0 || !process.argv[at + 1]) throw new Error("INVALID_INPUT"); return process.argv[at + 1]!; };
  const output = arg("--output"), image = arg("--image"), host = arg("--host-package"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds")); if (!isAbsolute(output) || !isAbsolute(host) || !Number.isSafeInteger(seed) || !Number.isSafeInteger(seconds) || seconds < 30 || seconds > 180 || !/^[a-zA-Z0-9_./:@-]{1,200}$/.test(image)) throw new Error("INVALID_INPUT");
  mkdirSync(output, { mode: 0o700 }); await localTls(output); const name = "anyvia-md-broker-" + randomBytes(6).toString("hex"), started = Date.now();
  const imageId = (await exec("docker", ["image", "inspect", image, "--format", "{{.Id}}"], { timeout: 10000 })).stdout.trim(); if (!/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error("IMAGE_ID_INVALID");
  const argv = ["run", "--rm", "--pull=never", "--name", name, "--label", `anyvia.task=${name}`, "--network", "none", "--read-only", "--cpus", "0.5", "--memory", "256m", "--memory-swap", "256m", "--pids-limit", "64", "--cap-drop", "ALL", ...["SETUID", "SETGID", "DAC_OVERRIDE", "SYS_ADMIN", "NET_ADMIN"].flatMap(cap => ["--cap-add", cap]), "--security-opt", "no-new-privileges", "--security-opt", "seccomp=unconfined", "--tmpfs", "/case:rw,exec,size=268435456,mode=0755", "--tmpfs", "/control:rw,mode=0700", "--tmpfs", "/task:rw,size=8388608,uid=1001,gid=1001,mode=0700", "--mount", `type=bind,src=${resolve(".")},dst=/repo,readonly`, "--mount", `type=bind,src=${host},dst=/host-package,readonly`, "--mount", `type=bind,src=${output},dst=/tls,readonly`, "--mount", `type=bind,src=${output},dst=/out`, "--entrypoint", "/bin/sh", imageId, "/repo/tests/fixtures/multi-device/linux-native-broker.sh"];
  let code = 0;
  try {
    try { const result = await exec("docker", argv, { timeout: seconds * 1000, maxBuffer: 65536 }); writeFileSync(join(output, "container.log"), result.stdout + result.stderr, { mode: 0o600 }); } catch (error) { const value = error as { code?: number; stdout?: string; stderr?: string }; code = value.code ?? -1; writeFileSync(join(output, "container.log"), (value.stdout ?? "") + (value.stderr ?? ""), { mode: 0o600 }); }
    assert.equal(code, 0); const result = JSON.parse(readFileSync(join(output, "result.json"), "utf8")); assert.equal(result.status, "PASS");
    assert.equal((await exec("docker", ["ps", "-a", "--filter", `name=^/${name}$`, "--format", "{{.ID}}"], { timeout: 10000 })).stdout.trim(), "");
    writeFileSync(join(output, "results.json"), JSON.stringify({ ...result, seed, image: imageId, started_at: started, ended_at: Date.now(), source_digest: "sha256:" + createHash("sha256").update(readFileSync("apps/agent-host/native/linux-worker.c")).digest("hex"), native_source_digest: "sha256:" + createHash("sha256").update(readFileSync(join(host, "dist/native-rpc.js"))).digest("hex"), cleanup_verified: true }, null, 2), { mode: 0o600 }); process.stdout.write(JSON.stringify({ status: "PASS", output, real_provider: "NOT_RUN" }) + "\n");
  } finally {
    const existing = (await exec("docker", ["ps", "-a", "--filter", `name=^/${name}$`, "--format", "{{.ID}}"], { timeout: 10000 })).stdout.trim(); if (existing) { const identity = JSON.parse((await exec("docker", ["inspect", name, "--format", '{"id":{{json .Id}},"task":{{json (index .Config.Labels "anyvia.task")}}}'], { timeout: 10000 })).stdout); assert(identity.task === name && /^[a-f0-9]{64}$/.test(identity.id), "FIXTURE_OWNERSHIP_UNVERIFIED"); await exec("docker", ["rm", "-f", "-v", identity.id], { timeout: 15000 }); }
  }
}
void main().catch(() => { process.stderr.write('{"status":"FAIL","error":"linux_native_broker_boundary_or_cleanup_failed"}\n'); process.exitCode = 1; });

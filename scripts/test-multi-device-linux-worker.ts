import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes, createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, resolve, join } from "node:path";
import assert from "node:assert/strict";
const exec = promisify(execFile);
async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-multi-device-linux-worker.ts --output <new-private-directory> --image <existing-linux-test-image> --seed <integer> --timeout-seconds <30..180>\nCompiles the pinned launcher and executes real UID/Landlock/seccomp/cgroup/tmpfs vectors in eight uniquely labelled local containers. No image pull, service install, cloud or provider. Missing kernel controls fail the positive case.\n"); return; }
  const arg = (name: string) => { const index = process.argv.indexOf(name); if (index < 0 || !process.argv[index + 1]) throw new Error("INVALID_RUNNER_INPUT"); return process.argv[index + 1]!; };
  const output = arg("--output"), image = arg("--image"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds"));
  if (!isAbsolute(output) || !Number.isSafeInteger(seed) || !Number.isSafeInteger(seconds) || seconds < 30 || seconds > 180 || !/^[a-zA-Z0-9_./:@-]{1,200}$/.test(image)) throw new Error("INVALID_RUNNER_INPUT");
  mkdirSync(output, { mode: 0o700 }); const started = Date.now(), deadline = started + seconds * 1000, results: unknown[] = [];
  const imageId = (await exec("docker", ["image", "inspect", image, "--format", "{{.Id}}"], { timeout: 10000 })).stdout.trim(); if (!/^sha256:[a-f0-9]{64}$/.test(imageId)) throw new Error("IMAGE_ID_INVALID");
  let active: string | undefined;
  try {
    for (const scenario of ["positive", "runtime-resources", "runtime-memory", "wrong-uid", "cpu-overrun", "memory-overrun", "processes-overrun", "disk-overrun"]) {
      const name = "anyvia-md-worker-" + randomBytes(6).toString("hex"); active = name;
      const argv = ["run", ...(scenario === "runtime-memory" ? [] : ["--rm"]), "--pull=never", "--name", name, "--label", `anyvia.task=${name}`, "--network", "none", "--read-only", "--cpus", "0.5", "--memory", "128m", "--memory-swap", "128m", "--pids-limit", "32", "--cap-drop", "ALL", "--cap-add", "SETUID", "--cap-add", "SETGID", "--cap-add", "DAC_OVERRIDE", "--security-opt", "no-new-privileges", "--security-opt", "seccomp=unconfined", "--tmpfs", "/case:rw,exec,mode=0755", "--tmpfs", "/control:rw,mode=0700", "--tmpfs", "/task:rw,size=8388608,uid=1001,gid=1001,mode=0700", "--mount", `type=bind,src=${resolve(".")},dst=/repo,readonly`, "--entrypoint", "/bin/sh", imageId, "/repo/tests/fixtures/multi-device/linux-worker.sh", scenario];
      let code = 0, stdout = "", stderr = "";
      try { const result = await exec("docker", argv, { timeout: Math.max(1, Math.min(20000, deadline - Date.now())), maxBuffer: 65536 }); stdout = result.stdout; stderr = result.stderr; } catch (error) { const e = error as { code?: number; stdout?: string; stderr?: string }; code = e.code ?? -1; stdout = e.stdout ?? ""; stderr = e.stderr ?? ""; }
      writeFileSync(join(output, scenario + ".log"), stdout + stderr, { mode: 0o600, flag: "wx" });
      if (scenario === "positive") { assert.equal(code, 0); const result = JSON.parse(stdout); assert.equal(result.uid, 1001); assert.equal(result.gid, 1001); assert(Object.values(result).every(value => value === true || value === 1001)); results.push({ scenario, status: "PASS", result }); }
      else if (scenario === "runtime-resources") { assert.equal(code, 0); const result = JSON.parse(stdout); assert.equal(result.uid, 1001); for (const field of ["cpu_throttled", "disk_enforced", "processes_enforced"]) assert.equal(result[field], true); results.push({ scenario, status: "PASS", result, scope: "actual finite local cgroup/tmpfs pressure; GPU/bandwidth/VM tenancy not tested" }); }
      else if (scenario === "runtime-memory") {
        assert.equal(code, 137); const result = JSON.parse(stdout.trim()); assert.equal(result.pressure, "memory"); assert.equal(result.uid, 1001);
        const state = JSON.parse((await exec("docker", ["inspect", name, "--format", '{"id":{{json .Id}},"task":{{json (index .Config.Labels "anyvia.task")}},"oom_killed":{{json .State.OOMKilled}}}'], { timeout: 10000 })).stdout);
        assert.equal(state.task, name); assert.match(state.id, /^[a-f0-9]{64}$/); assert.equal(state.oom_killed, true);
        await exec("docker", ["rm", "-v", state.id], { timeout: 15000 });
        results.push({ scenario, status: "PASS", actual_exit_code: code, oom_killed: true, result, scope: "actual local 128 MiB cgroup kills only this test container; not a VM tenancy proof" });
      }
      else { assert.equal(code, 125); assert.equal(stdout.trim(), ""); assert.match(stderr, /anyvia_worker_boundary_unavailable/); results.push({ scenario, status: "PASS", actual_exit_code: code, task_started: false }); }
      assert.equal((await exec("docker", ["ps", "-a", "--filter", `name=^/${name}$`, "--format", "{{.ID}}"], { timeout: 10000 })).stdout.trim(), ""); active = undefined;
    }
    if (Date.now() > deadline) throw new Error("FIXTURE_TIMEOUT");
    writeFileSync(join(output, "results.json"), JSON.stringify({ status: "PASS", seed, started_at: started, ended_at: Date.now(), image: imageId, source_digest: "sha256:" + createHash("sha256").update(readFileSync("apps/agent-host/native/linux-worker.c")).digest("hex"), results, real_provider: "NOT_RUN", VM_tenancy_attestation: "NOT_RUN", resource_cleanup_verified: true }, null, 2), { mode: 0o600 }); process.stdout.write(JSON.stringify({ status: "PASS", checks: results.length, output }) + "\n");
  } finally {
    if (active) { const existing = (await exec("docker", ["ps", "-a", "--filter", `name=^/${active}$`, "--format", "{{.ID}}"], { timeout: 10000 })).stdout.trim(); if (existing) { const found = JSON.parse((await exec("docker", ["inspect", active, "--format", '{"id":{{json .Id}},"task":{{json (index .Config.Labels "anyvia.task")}}}'], { timeout: 10000 })).stdout); assert(found.task === active && /^[a-f0-9]{64}$/.test(found.id), "FIXTURE_OWNERSHIP_UNVERIFIED"); await exec("docker", ["rm", "-f", "-v", found.id], { timeout: 15000 }); } }
  }
}
void main().catch(() => { process.stderr.write('{"status":"FAIL","reason":"linux_kernel_boundary_or_cleanup_failed"}\n'); process.exitCode = 1; });

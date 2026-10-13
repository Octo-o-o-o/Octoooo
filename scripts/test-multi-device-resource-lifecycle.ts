import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import assert from "node:assert/strict";
import { OwnedPostgresResources } from "./multi-device-owned-postgres.js";

const exec = promisify(execFile);
async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-multi-device-resource-lifecycle.ts --output <new-private-directory> --seed <integer> --timeout-seconds <30..300>\nActual local Docker tests: normal forced cleanup, startup failure, shared volume refusal and recovery. Creates only labelled fixtures; preserves all unrelated resources and logs.\n"); return; }
  const arg = (name: string) => process.argv[process.argv.indexOf(name) + 1]!, output = arg("--output"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds"));
  if (!isAbsolute(output) || !Number.isSafeInteger(seed) || !Number.isSafeInteger(seconds) || seconds < 30 || seconds > 300) throw new Error("INVALID_RUNNER_INPUT"); mkdirSync(output, { mode: 0o700 });
  const resources: OwnedPostgresResources[] = [], results: unknown[] = [], other: string[] = [], cleanupFailures: unknown[] = [];
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; for (const resource of resources) void resource.close().catch(() => {}); }, seconds * 1000);
  try {
    for (const scenario of ["normal", "startup-failure", "foreign-reference"] as const) {
      if (timedOut) throw new Error("FIXTURE_TIMEOUT");
      const directory = join(output, scenario); mkdirSync(directory, { mode: 0o700 });
      const resource = new OwnedPostgresResources(`anyvia-md-pg-${randomBytes(6).toString("hex")}`, directory); resources.push(resource); await resource.prepare(); resource.launching();
      const argv = ["run", "-d", "--rm", "--name", resource.name, "--label", `anyvia.task=${resource.name}`, ...resource.mountArgs(), "--entrypoint", scenario === "startup-failure" ? "/does-not-exist" : "/bin/sleep", "postgres:17.11-alpine", "120"];
      if (scenario === "startup-failure") { await assert.rejects(() => exec("docker", argv, { timeout: 10000 })); await resource.close(); }
      else {
        await exec("docker", argv, { timeout: 10000 }); await resource.capture();
        if (scenario === "foreign-reference") {
          const name = `${resource.name}-other`; other.push(name);
          await exec("docker", ["run", "-d", "--rm", "--name", name, "--label", `anyvia.task=${name}`, ...resource.mountArgs(), "--entrypoint", "/bin/sleep", "postgres:17.11-alpine", "120"], { timeout: 10000 });
          await assert.rejects(() => resource.close(), /FIXTURE_VOLUME_HAS_OTHER_REFERENCES/);
          assert.equal(JSON.parse(readFileSync(join(directory, "recovery.json"), "utf8")).state, "cleanup_failed");
          assert((await exec("docker", ["ps", "--filter", `name=^/${name}$`, "--format", "{{.ID}}"], { timeout: 10000 })).stdout.trim());
          const label = (await exec("docker", ["inspect", name, "--format", '{{index .Config.Labels "anyvia.task"}}'], { timeout: 10000 })).stdout.trim(); assert.equal(label, name);
          await exec("docker", ["rm", "-f", "-v", name], { timeout: 10000 }); other.splice(other.indexOf(name), 1);
          await OwnedPostgresResources.restore(directory).close();
        } else await resource.close();
      }
      const recovery = JSON.parse(readFileSync(join(directory, "recovery.json"), "utf8")); assert.equal(recovery.state, "cleaned"); assert.deepEqual(recovery.residual_resources, []);
      assert.equal((await exec("docker", ["volume", "ls", "--filter", `name=^${resource.volume}$`, "--format", "{{.Name}}"], { timeout: 10000 })).stdout.trim(), "");
      results.push({ scenario, status: "PASS", container_id: recovery.container_id, volume_ids: recovery.volume_ids, cleanup_verified: true });
    }
    if (timedOut) throw new Error("FIXTURE_TIMEOUT");
  } finally {
    clearTimeout(timer); const failures = cleanupFailures;
    for (const name of other) {
      try { const label = (await exec("docker", ["inspect", name, "--format", '{{index .Config.Labels "anyvia.task"}}'], { timeout: 10000 })).stdout.trim(); assert.equal(label, name, "FIXTURE_CONTAINER_OWNERSHIP_UNVERIFIED"); await exec("docker", ["rm", "-f", "-v", name], { timeout: 10000 }); } catch (error) { failures.push(error); }
    }
    for (const resource of resources) { try { await resource.close(); } catch (error) { failures.push(error); } }

  }
  if (cleanupFailures.length) throw new AggregateError(cleanupFailures, "FIXTURE_CLEANUP_INCOMPLETE");
  if (timedOut) throw new Error("FIXTURE_TIMEOUT");
  writeFileSync(join(output, "results.json"), JSON.stringify({ status: "PASS", seed, results }, null, 2)); process.stdout.write(JSON.stringify({ status: "PASS", tests: results.length, output }) + "\n");
}
void main().catch(() => { process.stderr.write('{"status":"FAIL","error":"fixture_lifecycle_or_identity_check_failed"}\n'); process.exitCode = 1; });

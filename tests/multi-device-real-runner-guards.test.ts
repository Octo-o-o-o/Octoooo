import { test, expect } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "node:http";
import { publicTlsFixture } from "./w13-public-tls-fixture.js";
const exec = promisify(execFile);

test("real-runner missing authorization, scope, soak prerequisites and live locks reject before any request", async () => {
  const root = mkdtempSync(join(tmpdir(), "anyvia-real-runner-guards-")); let requests = 0;
  const server = createServer((_request, response) => { requests++; response.end(); }); await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `https://127.0.0.1:${(server.address() as { port: number }).port}`, session = join(root, "session.json"), ca = join(root, "ca.crt");
  writeFileSync(session, JSON.stringify({ cookie: "synthetic", csrf: "synthetic" }), { mode: 0o600 }); writeFileSync(ca, publicTlsFixture("localhost").cert);
  const targets = [{ provider: "codex", os: "darwin", profile_id: "p", node_id: "n", instance_id: "i1", checkout_id: "c" }, { provider: "opencode", os: "linux", profile_id: "p", node_id: "n2", instance_id: "i2", checkout_id: "c2" }];
  const plan = { format: "anyvia.real-test/1", origin, tenant: "synthetic", actor: "synthetic", device: "synthetic", session_file: session, ca, space: "synthetic", trust_domains: ["synthetic"], targets, per_task_cost_micros: "1", interval_seconds: 30 };
  // These private loopback fixtures test rejection only, never grant account access.
  const authorization = { format: "anyvia.real-test.authorization/1", task_id: "synthetic-negative-vector", explicitly_authorized_by_user: true, paid_resources_authorized: true, origin, tenant: "synthetic", actor: "synthetic", device: "synthetic", target_instances: ["i1", "i2"], modes: ["providers", "soak"], max_calls: 2, max_cost_micros: "2", expires_at: Date.now() + 60000 };
  let index = 0;
  const run = async (changes: Record<string, unknown>, mode = "providers", expected = "current_explicit_authorization_missing_or_scope_mismatch", inputPlan = plan, lock = false) => {
    const base = join(root, String(index++)), output = join(base, "output"); mkdirSync(base, { mode: 0o700 });
    const pp = join(base, "plan.json"), ap = join(base, "authorization.json"); writeFileSync(pp, JSON.stringify(inputPlan), { mode: 0o600 }); writeFileSync(ap, JSON.stringify({ ...authorization, ...changes }), { mode: 0o600 });
    if (lock) { mkdirSync(output, { mode: 0o700 }); writeFileSync(join(output, "runner.lock"), "retained-owner", { mode: 0o600 }); }
    let stderr: string; try { await exec(process.execPath, ["--import", "tsx", resolve("scripts/test-multi-device-real.ts"), "--mode", mode, "--plan", pp, "--authorization", ap, "--output", output, "--seed", "20261013", "--timeout-seconds", mode === "soak" ? "259500" : "30", ...(lock ? ["--resume"] : [])], { cwd: resolve("."), timeout: 5000 }); throw Error("guard unexpectedly allowed execution"); } catch (error) { stderr = String((error as { stderr?: string }).stderr ?? ""); }
    expect(stderr).toContain(expected); expect(requests).toBe(0);
  };
  try {
    for (const change of [{ explicitly_authorized_by_user: false }, { paid_resources_authorized: false }, { expires_at: Date.now() - 1 }, { actor: "different" }, { target_instances: ["i1"] }, { max_cost_micros: "1" }, { modes: [] }]) await run(change);
    await run({}, "providers", undefined, { ...plan, targets: [targets[0]!] });
    await run({}, "soak", "three_os_two_provider_soak_prerequisite_missing");
    await run({}, "providers", "EEXIST", plan, true);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); rmSync(root, { recursive: true }); }
}, 30000);

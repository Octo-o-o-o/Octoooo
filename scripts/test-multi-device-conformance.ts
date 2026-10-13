import { spawn } from "node:child_process";
import { mkdirSync, openSync, closeSync, writeFileSync, readdirSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";

async function main(): Promise<void> {
  if (process.argv.includes("--help")) {
    process.stdout.write("tsx scripts/test-multi-device-conformance.ts --output <new-absolute-directory> --seed <integer> --timeout-seconds <60..1800> [--postgres]\nRuns the local synthetic protocol/domain vectors under a private HOME and optional real isolated PostgreSQL conformance. Native-provider/account, OS service, HA, full load and 72-hour evidence remain separate. No real account is selected. Each child uses closed stdin, a process-group deadline and a unique retained log. Interrupted commands are not restarted. On Windows the child group is stopped with taskkill /T. Restore/cleanup records belong to the PostgreSQL child; preserve them after failure.\n"); return;
  }
  const arg = (name: string) => { const at = process.argv.indexOf(name); if (at < 0 || !process.argv[at + 1]) throw new Error("Missing " + name); return process.argv[at + 1]!; };
  const output = arg("--output"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds"));
  if (!isAbsolute(output) || !Number.isSafeInteger(seed) || !Number.isSafeInteger(seconds) || seconds < 60 || seconds > 1800) throw new Error("Invalid bounded runner input");
  mkdirSync(output, { mode: 0o700 }); const home = join(output, "test-home"); mkdirSync(home, { mode: 0o700 });
  const resource = "local-conformance-" + randomUUID(), started = Date.now(), deadline = started + seconds * 1000;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:OCTO_|ANYVIA_|OPENAI_|ANTHROPIC_|AWS_|AZURE_|GOOGLE_|GEMINI_|GCP_|CLAUDE_|CODEX_|OPENCODE_|OPENCLAW_|GH_TOKEN$|GITHUB_TOKEN$|SSH_AUTH_SOCK$|NODE_OPTIONS$|DOTENV_)/iu.test(key)));
  Object.assign(env, { HOME: home, USERPROFILE: home, CI: "true" });
  const results: Array<{ id: string; argv: string[]; started_at: number; ended_at: number; exit_code: number | null; timeout: boolean; log: string }> = [];
  const run = async (id: string, argv: string[]) => {
    const log = join(output, id + ".log"), fd = openSync(log, "wx", 0o600), at = Date.now();
    if (at >= deadline) { closeSync(fd); throw new Error("Runner deadline before next child"); }
    const child = spawn(process.execPath, [resolve("node_modules/tsx/dist/cli.mjs"), ...argv], { cwd: resolve("."), env, detached: process.platform !== "win32", stdio: ["ignore", fd, fd] }); closeSync(fd);
    let timeout = false;
    const killGroup = () => { if (!child.pid) return; if (process.platform === "win32") { const killer = spawn("taskkill.exe", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); killer.on("error", () => {}); } else { try { process.kill(-child.pid, "SIGKILL"); } catch { /* Already exited. */ } } };
    const interrupt = () => { timeout = true; killGroup(); }, timer = setTimeout(interrupt, deadline - at);
    process.once("SIGTERM", interrupt); process.once("SIGINT", interrupt);
    const code = await new Promise<number | null>((resolveCode, reject) => { child.once("exit", resolveCode); child.once("error", reject); }).finally(() => { clearTimeout(timer); process.off("SIGTERM", interrupt); process.off("SIGINT", interrupt); });
    results.push({ id, argv, started_at: at, ended_at: Date.now(), exit_code: code, timeout, log });
    writeFileSync(join(output, "recovery.json"), JSON.stringify({ resource, pid: child.pid, state: "child_exited", results, postgres_cleanup: "Inspect postgres/recovery.json; never prune unknown resources" }, null, 2), { mode: 0o600 });
    if (code !== 0 || timeout) throw new Error(id + " failed; retain original output and recovery identities");
  };
  try {
    const files = readdirSync("tests").filter(name => /^multi-device-.*\.test\.ts$/u.test(name) && name !== "multi-device-opencode-host.test.ts").sort().map(name => "tests/" + name);
    await run("vectors", ["node_modules/vitest/vitest.mjs", "run", "--project", "node", "--maxWorkers=2", ...files, "--reporter=default", "--reporter=json", "--outputFile=" + join(output, "vectors.json")]);
    if (process.argv.includes("--postgres")) await run("postgres", ["scripts/test-multi-device-postgres.ts", "--output", join(output, "postgres"), "--seed", String(seed), "--timeout-seconds", String(Math.max(30, Math.min(300, Math.floor((deadline - Date.now()) / 1000))))]);
    writeFileSync(join(output, "results.json"), JSON.stringify({ format: "anyvia.local-conformance/1", status: "PASS", resource, seed, seed_scope: "fixture selection; cryptographic keys and OS timing remain nondeterministic", started_at: started, ended_at: Date.now(), results, full_acceptance: "NOT_RUN", excluded_native_provider: "Run test-multi-device-real with separately authorized exact devices/accounts", owned_cleanup: "Children exited; test HOME and evidence retained" }, null, 2), { mode: 0o600 });
    process.stdout.write(JSON.stringify({ status: "PASS", output, checks: results.length, full_acceptance: "NOT_RUN" }) + "\n");
  } catch (error) { writeFileSync(join(output, "results.json"), JSON.stringify({ status: "FAIL", resource, seed, results, reason: error instanceof Error ? error.message : "unknown", full_acceptance: "NOT_RUN" }, null, 2), { mode: 0o600 }); process.exitCode = 1; }
}
void main().catch(error => { process.stderr.write(JSON.stringify({ status: "FAIL", reason: error instanceof Error ? error.message : "invalid_local_prerequisites" }) + "\n"); process.exitCode = 1; });

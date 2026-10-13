import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { localPostgres } from "./multi-device-local-infra.js";
const exec = promisify(execFile);
async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-multi-device-wal.ts --output <new-private-directory> --seed <integer> --timeout-seconds <90..180>\nMeasures PostgreSQL pg_test_fsync in one uniquely owned local disk volume; keeps durable WAL enabled and changes no daily database. This is storage diagnostic evidence, not SLO acceptance.\n"); return; }
  const arg = (name: string) => process.argv[process.argv.indexOf(name) + 1]!, output = arg("--output"), seed = Number(arg("--seed")), seconds = Number(arg("--timeout-seconds")); if (!isAbsolute(output) || !Number.isSafeInteger(seed) || !Number.isSafeInteger(seconds) || seconds < 90 || seconds > 180) throw Error("Private absolute evidence directory required"); mkdirSync(output, { mode: 0o700 });
  const infra = await localPostgres(output, seconds);
  try { const result = await exec("docker", ["exec", infra.name, "pg_test_fsync", "-s", "2", "-f", "/var/lib/postgresql/data/anyvia-fsync-profile"], { timeout: 60000, maxBuffer: 65536 }); writeFileSync(join(output, "fsync.txt"), result.stdout + result.stderr, { mode: 0o600 }); writeFileSync(join(output, "results.json"), JSON.stringify({ status: "MEASURED", seed, scope: "owned local disk volume only; not SLO acceptance", started_at: Date.now(), result: "fsync.txt" })); }
  finally { await infra.close(); }
}
void main().catch(() => { process.exitCode = 1; });

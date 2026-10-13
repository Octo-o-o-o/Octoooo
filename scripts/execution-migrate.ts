import { verifyCleanupCapability, type CleanupProofConfiguration } from "../apps/gateway/src/adapters/hosted-execution/cleanup-proof.js";
import { readFileSync, existsSync } from "node:fs";
import { isAbsolute } from "node:path";
import { Pool } from "pg";
import { HostError } from "../protocol/src/host.js";
import { freezeExecution, exportFrozenExecution, activateExecution } from "../apps/gateway/src/adapters/exclusive-migration.js";
import { RemoteRecoveryAnchor } from "../apps/gateway/src/adapters/host-transport/remote-recovery.js";
import { exportExecution, importExecution, createMigrationSqlite } from "../apps/gateway/src/adapters/execution-migration.js";
import { fetchHandoffExclusion } from "../apps/gateway/src/adapters/handoff-exclusion.js";
import { recoveryFile } from "../apps/gateway/src/adapters/host-transport/remote-recovery.js";
async function main() {
  const [command, path] = process.argv.slice(2); if (command === "--help") { process.stdout.write("tsx scripts/execution-migrate.ts export|export-frozen|import-quarantined|freeze|activate|cutback <absolute-private-input.json>\nInput: engine, path or connection_file, archive, tenants. A PostgreSQL target needs a pre-created current schema and a constrained migration role. New SQLite targets are initialized only if absent. Exports are consistent snapshots, not writer exclusion. Activation/cutback require a fresh authority-signed handoff, complete live remote recovery anchors, and currently verified cloud cleanup permissions. No PID is killed. The input explicitly selects source/target and role; the independent recovery authority and cloud cleanup capability must authorize a separate exclusive handoff.\n"); return; }
  if (!path || !isAbsolute(path)) throw new HostError("AUTH_REVOKED"); const input = JSON.parse(recoveryFile(path, true).toString()); if (!isAbsolute(input.archive) || !["sqlite", "postgres"].includes(input.engine) || !["export", "export-frozen", "import-quarantined", "freeze", "activate", "cutback"].includes(command ?? "")) throw new HostError("INVALID_REQUEST");
  const pool = input.engine === "postgres" ? new Pool({ connectionString: readFileSync(input.connection_file, "utf8").trim(), max: 1, connectionTimeoutMillis: 5000 }) : null;
  try { if (input.engine === "sqlite" && command === "import-quarantined") { if (existsSync(input.path)) throw new HostError("IDEMPOTENCY_CONFLICT"); createMigrationSqlite(input.path); } const store = pool ? { engine: "postgres" as const, pool } : { engine: "sqlite" as const, path: input.path }; let result: unknown;
    if (command === "freeze") result = await freezeExecution(store, input.tenant, input.application_roles ?? input.application_role);
    else if (command === "export-frozen") result = await exportFrozenExecution(store, input.tenants, input.archive);
    else if (command === "export") result = await exportExecution(store, input.tenants, input.archive);
    else if (command === "import-quarantined") result = await importExecution(store, input.archive);
    else {
      if (!input.recovery || input.recovery.kind !== "https_authority" || !input.handoff_probe || !isAbsolute(input.handoff_file) || !isAbsolute(input.authority_key)) throw new HostError("RESTORE_QUARANTINED");
      const anchor = new RemoteRecoveryAnchor(input.recovery);
      const handoff = JSON.parse(recoveryFile(input.handoff_file, true).toString());
      try { result = await activateExecution(store, input.archive, handoff, input.authority_key, async (allocation, incarnation, service) => { const config = (input.cleanup_probes as CleanupProofConfiguration[] ?? []).find(probe => probe.service === service); if (!config) throw new HostError("CAPABILITY_UNVERIFIED"); return verifyCleanupCapability(config, input.tenant, allocation, incarnation, handoff.authorization); }, anchor, a => fetchHandoffExclusion(input.handoff_probe, a, input.authority_key)); }
      finally { anchor.close(); }
    } process.stdout.write(JSON.stringify(command === "export" || command === "export-frozen" ? { archive: input.archive, state: "consistent_backup", activated: false } : result) + "\n"); } finally { await pool?.end(); }
}
void main().catch(error => { process.stderr.write(JSON.stringify({ error: error instanceof HostError ? error.code : "MIGRATION_FAILED", action: "preserve_source_and_partial_target_no_cutover" }) + "\n"); process.exitCode = 1; });

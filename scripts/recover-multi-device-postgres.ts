import { isAbsolute } from "node:path";
import { OwnedPostgresResources } from "./multi-device-owned-postgres.js";
import { LocalSyncReplica } from "./multi-device-sync-replica.js";

async function main() {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/recover-multi-device-postgres.ts --output <existing-private-fixture-directory>\nChecks recorded IDs, live task labels and every container reference. Removes only that fixture's container and volume, then verifies absence. Never prunes or guesses historical anonymous volume ownership.\n"); return; }
  const index = process.argv.indexOf("--output"), output = process.argv[index + 1]; if (index < 0 || !output || !isAbsolute(output)) throw new Error("FIXTURE_RECOVERY_INVALID");
  const resource = OwnedPostgresResources.restore(output), replica = LocalSyncReplica.restore(output, resource.name); await replica?.closeStandby(); await resource.close(); await replica?.closeNetwork(); process.stdout.write(JSON.stringify({ status: "CLEANED", name: resource.name, volume_ids: [resource.volume, ...(replica ? [replica.resource.volume] : [])], verified_absent: true }) + "\n");
}
void main().catch(() => { process.stderr.write('{"status":"FAIL","error":"resource_identity_or_cleanup_unverified"}\n'); process.exitCode = 1; });

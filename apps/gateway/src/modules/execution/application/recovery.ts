import { HostError, canonicalHost } from "@anyvia/contracts/host";
import type { ExecutionDatabase, StoredEntity, TxScope, Write } from "../ports/database.js";
import type { RecoveryAnchor } from "../ports/security.js";

export interface RecoveryAuthorization { principal: string; authority_id: string; old_issuers_disabled: boolean; old_writers_excluded: boolean; membership_history_complete: boolean; deletion_history_complete: boolean }
/** Restoring a backup never reactivates its Owner, grants, devices, or old pending effects. */
export class ExecutionRecovery {
  constructor(private readonly database: ExecutionDatabase, private readonly anchor: RecoveryAnchor, private readonly authorizeRecoverySubject: (scope: TxScope) => Promise<RecoveryAuthorization | null>) {}
  async quarantineAndRestore(scope: TxScope): Promise<{ state: "quarantined"; incomplete: string[] }> {
    if (!scope.service) throw new HostError("AUTH_REVOKED"); const authorization = await this.authorizeRecoverySubject(scope); if (!authorization || authorization.principal !== scope.actor) throw new HostError("AUTH_REVOKED"); const anchor = await this.anchor.read(scope.tenant);
    const incomplete: string[] = [];
    if (!anchor.complete || !authorization.membership_history_complete) incomplete.push("membership_history"); if (!anchor.complete || !authorization.deletion_history_complete) incomplete.push("deletion_history"); if (!authorization.old_issuers_disabled) incomplete.push("old_issuer_exclusion"); if (!authorization.old_writers_excluded) incomplete.push("old_writer_exclusion");
    return this.database.transact({ ...scope, recoveryAuthorization: true }, { reads: [{ name: "tenant", table: "tenants", where: { id: scope.tenant } }, { name: "memberships", table: "memberships" }, { name: "grants", table: "grants" }, { name: "devices", table: "devices" }, { name: "tasks", table: "tasks" }, { name: "sources", table: "sources" }, { name: "artifacts", table: "artifacts" }, { name: "streams", table: "streams" }, { name: "vaults", table: "vaults" }], apply: rows => {
      const writes: Write[] = []; const update = (table: Write["table"], row: StoredEntity, changes: Record<string, unknown>) => writes.push({ table, expectedRevision: row.revision, value: { ...row, ...changes, revision: (BigInt(row.revision) + 1n).toString() } });
      const tenant = rows.get("tenant")![0]; if (!tenant) throw new HostError("TENANT_MISMATCH"); update("tenants", tenant, { quarantined: true, authority_id: authorization.authority_id, recovery_watermark: anchor.sequence });
      const revoked = new Set(anchor.records.filter(row => (row.value as { kind?: string }).kind === "membership_revoked").map(row => (row.value as { user_id: string }).user_id));
      const deleted = new Set(anchor.records.filter(row => (row.value as { kind?: string }).kind === "content_deleted").map(row => (row.value as { object_id: string }).object_id));
      for (const row of rows.get("memberships")!) update("memberships", row, { status: revoked.has(row.id) ? "revoked" : "historical_inactive" });
      for (const row of rows.get("grants")!) update("grants", row, { active: false, recovered_historical: true });
      for (const row of rows.get("devices")!) update("devices", row, { revoked_at: scope.observedAt, credential_generation: (BigInt(String(row.credential_generation)) + 1n).toString() });
      for (const row of rows.get("tasks")!) if (!["completed", "failed", "cancelled", "expired"].includes(String(row.state))) update("tasks", row, { state: "unknown", reason: "restored_history_requires_reconciliation" });
      for (const row of rows.get("sources")!) update("sources", row, { state: deleted.has(row.id) ? "deleted" : incomplete.includes("deletion_history") ? "quarantined" : row.state, ...(deleted.has(row.id) ? { body: null, payload: null, request_digest: null } : {}) });
      for (const row of rows.get("artifacts")!) update("artifacts", row, { state: deleted.has(row.id) || (row.source_refs as Array<{ id: string }>).some(ref => deleted.has(ref.id)) ? "deleted" : "quarantined" });
      for (const row of rows.get("streams")!) update("streams", row, { authorization_generation: (BigInt(String(row.authorization_generation)) + 1n).toString() });
      for (const row of rows.get("vaults")!) update("vaults", row, { locked: true, generation: (BigInt(String(row.generation)) + 1n).toString() });
      return { result: { state: "quarantined" as const, incomplete }, writes };
    } });
  }
}
export interface MigrationManifest { format: "anyvia.migration/1"; source_authority: string; target_authority: string; schema: number; tables: Array<{ table: string; count: number; digest: string }>; unresolved_effects: string[]; cleanup_obligations: Array<{ allocation: string; incarnation: string; service: string; completed: boolean }>; member_watermark: string; deletion_watermark: string; frozen: boolean }
/** Switching or switching back always requires a new exclusive handoff, even with the same data bytes. */
export function migrationSwitchAllowed(manifest: MigrationManifest, evidence: { all_tables_verified: boolean; old_writer_excluded: boolean; source_credentials_disabled: boolean; target_read_only_verified: boolean; cleanup_capability: Array<{ allocation: string; incarnation: string; service: string; api_operation_verified: boolean }> }): void {
  canonicalHost(manifest); if (manifest.format !== "anyvia.migration/1" || !manifest.frozen || !manifest.member_watermark || !manifest.deletion_watermark || !evidence.all_tables_verified || !evidence.old_writer_excluded || !evidence.source_credentials_disabled || !evidence.target_read_only_verified) throw new HostError("RESTORE_QUARANTINED");
  for (const obligation of manifest.cleanup_obligations) if (!obligation.completed && !evidence.cleanup_capability.some(capability => capability.allocation === obligation.allocation && capability.incarnation === obligation.incarnation && capability.service === obligation.service && capability.api_operation_verified)) throw new HostError("AUTH_REVOKED");
}

import { generateKeyPairSync, randomBytes } from "node:crypto";
import Database from "better-sqlite3";
import { hostDigest, signTicket } from "../protocol/src/host-ticket.js";
import { emptyResources } from "../apps/gateway/src/modules/execution/domain/policy.js";
import { ExecutionTransactions } from "../apps/gateway/src/modules/execution/application/transactions.js";
import { SqliteExecutionDatabase } from "../apps/gateway/src/adapters/sqlite/execution.js";
import { ScopedKeyring, ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import type { ExecutionDatabase, StoredEntity, TxScope, Write } from "../apps/gateway/src/modules/execution/ports/database.js";
import type { TaskSubmission } from "@anyvia/contracts/host";

export const fixtureTime = 1907452800000;
export const fixtureScope = (tenant = "tenant-a", actor = "alice", at = fixtureTime): TxScope => ({ tenant, actor, device: "device-a", requestId: "request-a", observedAt: at, service: false });
export async function seedExecution(database: ExecutionDatabase, tenant = "tenant-a", at = fixtureTime): Promise<void> {
  const entity = (id: string, fields: Record<string, unknown>): StoredEntity => ({ id, revision: "1", ...fields });
  const writes: Write[] = [];
  const add = (table: Write["table"], id: string, fields: Record<string, unknown>) => writes.push({ table, value: entity(id, fields), expectedRevision: null });
  add("tenants", tenant, { status: "active", authority_id: "authority-a", authority_epoch: "1", quarantined: false });
  add("memberships", "alice", { user_id: "alice", status: "active", role: "owner" });
  add("memberships", "bob", { user_id: "bob", status: "active", role: "admin" });
  add("spaces", "default", { owner_id: "alice", members: ["alice", "bob"] });
  add("devices", "device-a", { user_id: "alice", credential_generation: "1", revoked_at: null });
  const capacity = { cpu_millis: "4000", memory_bytes: "8589934592", gpu_slots: "1", processes: "100", disk_bytes: "10737418240", bandwidth_bytes: "104857600" };
  add("nodes", "node-a", { owner_id: "alice", generation: "1", connection_epoch: "0", enrollment_key: "public-fixture-a", approved_capacity: capacity, used: emptyResources(), resource_fence: "0", trust_profile: "owned-runtime", revoked_at: null, draining: false, last_seen_at: at, manifest_digest: hostDigest("manifest-a"), boot_id: null });
  add("instances", "instance-a", { node_id: "node-a", account_owner: "alice", connector_revision: "connector-1", provider: "fixture", manifest_approved: true, capability_verified: true, manifest_digest: hostDigest("manifest-a"), operations: ["create", "resume", "append", "cancel"], cost_score: 0 });
  add("checkouts", "checkout-a", { node_id: "node-a", space_id: "default", generation: "1", active_attempt: null, mode: "isolated", local_root_ref: "private-root", base_commit: "fixture-commit", local_fingerprint: hostDigest("empty"), locality_score: 0 });
  add("profiles", "profile-a", { context_trace_complete: true, space_id: "default", members: ["alice"], node_pool: ["node-a"], providers: ["fixture"], trust_profiles: ["owned-runtime"], trust_domains: ["local-a"], cost_enforceable: false, price_upper_bound_micros: null, hosted: false });
  add("grants", "grant-a", { actor_id: "alice", space_id: "default", scope: "agent_input:default:alice", active: true, expires_at: at + 3600000, operations: ["agent.invoke", "node.use", "session.append", "workspace.write", "approval.decide"], resources: ["node-a", "checkout-a"], max_calls: "100", calls_reserved: "0", calls_settled: "0", max_cost_micros: "1000000", cost_reserved_micros: "0", cost_settled_micros: "0", effect_id: null, one_time: false });
  add("budgets", "budget-a", { owner_id: "alice", max_calls: "100", calls_reserved: "0", calls_settled: "0", max_cost_micros: "1000000", cost_reserved_micros: "0", cost_settled_micros: "0" });
  for (const [id, kind, space] of [["scope:tenant", "tenant", null], ["scope:space:default", "space", "default"]] as const) add("budgets", id, { owner_id: "alice", root_id: null, scope_kind: kind, space_id: space, max_calls: "1000", max_cost_micros: "10000000", calls_reserved: "0", calls_settled: "0", cost_reserved_micros: "0", cost_settled_micros: "0" });
  add("auth_sessions", "fixture-session", { user_id: "alice", device_id: "device-a", token_digest: "fixture-digest", state: "active", refresh_generation: "1", expires_at: at + 3600000, device_generation: "1" });
  add("vaults", "private:alice", { owner_id: "alice", authority_id: "authority-a", generation: "1", locked: false });
  await database.transact({ ...fixtureScope(tenant, "alice", at), device: null, service: true }, { reads: [], apply: () => ({ result: undefined, writes }) });
}
export async function executionFixture(path = ":memory:",at=fixtureTime) {
  const raw = new Database(path); const database = new SqliteExecutionDatabase(raw, { migrate: true }); raw.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES('tenant-a','authority-a',0)").run();
  await seedExecution(database,'tenant-a',at); const keys = new ScopedKeyring(); keys.unlock({ id: "key-1", tenant: "tenant-a", owner: "alice", vault: "private:alice", authorizationGeneration: "1", key: randomBytes(32) });
  const signing = generateKeyPairSync("ed25519"); const signer = { digest: hostDigest, sign: (ticket: Parameters<typeof signTicket>[0]) => signTicket(ticket, "key-a", signing.privateKey) };
  const transactions = new ExecutionTransactions(database, new ScopedPayloadEncryption(keys), signer);
  return { raw, database, transactions, keys, signing, signer, close: async () => { keys.close(); await database.close(); } };
}
export function submission(client = "client-a"): TaskSubmission { return { client_request_id: client, space_id: "default", text: "synthetic prompt", profile_id: "profile-a", target: { mode: "auto" }, resources: { cpu_millis: "1000", memory_bytes: "1073741824", gpu_slots: "0", processes: "2", disk_bytes: "1048576", bandwidth_bytes: "1024" }, deadline: fixtureTime + 1800000, max_cost_micros: "1000", hard_cost_cap: false, source_refs: [], recipients: ["alice"], trust_domains: ["local-a"], root_id: null, predecessor_ids: [], session_id: null }; }

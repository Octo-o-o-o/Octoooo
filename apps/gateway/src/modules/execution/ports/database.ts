import type { Decimal } from "@anyvia/contracts/host";

export type ExecutionTable = "tenants" | "memberships" | "spaces" | "devices" | "nodes" | "instances" | "checkouts" | "profiles" | "grants" | "budgets" | "tasks" | "attempts" | "agent_messages" | "agent_actions" | "personal_dispatches" | "effects" | "effect_authorizations" | "deliveries" | "receipts" | "integration_receipt_outbox" | "integration_query_cursors" | "approvals" | "sources" | "artifacts" | "artifact_uploads" | "allocations" | "cleanup_obligations" | "streams" | "events" | "snapshots" | "audit" | "deletions" | "vaults" | "vault_objects" | "fairness" | "identities" | "auth_sessions" | "pairings" | "invitations" | "session_shares" | "host_prepares" | "scheduler_workers";
export interface StoredEntity { id: string; revision: Decimal; [key: string]: unknown }
export interface ReadSet { name: string; table: ExecutionTable; where?: Record<string, string | number | null>; after?: Record<string, string | number>; before?: Record<string, string | number>; seek?: { at: number; id: string }; ids?: string[]; idsFrom?: { read: string | string[]; field: string | string[]; prefix?: string; column?: string }; limit?: number; truncate?: boolean; descending?: boolean; order?: "id" | "created_at" | "position" }
export interface Write { table: ExecutionTable; value: StoredEntity; expectedRevision: Decimal | null }
export interface TxScope { tenant: string; actor: string; device: string | null; requestId: string; observedAt: number; service: boolean; vault?: string; session?: { id: string; generation: string }; recoveryAuthorization?: boolean; hostEvidence?: { effect: string; node: string; generation: string } }
/** apply is synchronous and may only use the declared, transaction-consistent rows. */
export interface TransactionPlan<T> { reads: ReadSet[]; apply(rows: ReadonlyMap<string, StoredEntity[]>, time: number): { result: T; writes: Write[] }; readOnly?: boolean; metadataOnly?: boolean }
export interface ExecutionDatabase {
  readonly engine: "sqlite" | "postgres";
  /** Technical scan coordination only: no effect, authorization or budget writes. */
  schedulerLease?: { touch(tenant: string, worker: string, observedAt: number): Promise<{ time: number; peers: string[] }>; release(tenant: string, worker: string): Promise<void> };
  transact<T>(scope: TxScope, plan: TransactionPlan<T>): Promise<T>;
  /** ORIGINAL synchronous reader for the last transport byte boundary. It
   * supports readOnly plans only and returns no Promise. It grants nothing;
   * the same declared domain checks run again against current original rows.
   * A backend without this guarantee must reject that protected write. */
  readCurrent?<T>(scope:TxScope,plan:TransactionPlan<T>):T;
  close(): Promise<void>;
}
export class CommitUnknown extends Error { constructor(readonly requestId: string) { super("COMMIT_UNKNOWN: query the original request identity before continuing"); } }

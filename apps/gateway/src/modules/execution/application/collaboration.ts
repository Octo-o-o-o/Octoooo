import { randomUUID } from "node:crypto";
import { HostError, canonicalHost, type SnapshotPage, type TaskSubmission, type TaskProjection } from "@anyvia/contracts/host";
import type { ExecutionDatabase, ReadSet, StoredEntity, TxScope } from "../ports/database.js";
import type { RecoveryAnchor, TicketSigner } from "../ports/security.js";
import { ExecutionUnit, member, increment } from "../domain/transaction.js";
import { shareAllows } from "../domain/sharing.js";
import { enforceDisclosure } from "../domain/policy.js";

export interface ProjectionCursor { stream: string; generation: string; cursor: string }
export function deltaReads({ stream, cursor }: ProjectionCursor): ReadSet[] {
  return [{ name: "stream", table: "streams", where: { id: stream } }, { name: "events", table: "events", where: { stream_id: stream }, after: { position: cursor }, limit: 100, truncate: true, order: "position" }];
}
export function deltaRows(unit: ExecutionUnit, { generation, cursor }: ProjectionCursor): { events: StoredEntity[]; next: string } {
  member(unit); const stream = unit.one("stream"); if (stream.principal_id !== unit.scope.actor || stream.direction !== "surface" || stream.authorization_generation !== generation || BigInt(cursor) > BigInt(String(stream.position))) throw new HostError("CURSOR_EXPIRED");
  const events = unit.list("events").filter(row => BigInt(String(row.position)) > BigInt(cursor) && row.expires_at as number > unit.time).sort((a, b) => BigInt(String(a.position)) < BigInt(String(b.position)) ? -1 : 1).slice(0, 100);
  if (!events.length && BigInt(cursor) < BigInt(String(stream.position))) throw new HostError("CURSOR_EXPIRED");
  let sequence = BigInt(cursor); for (const event of events) { if (BigInt(String(event.position)) !== sequence + 1n) throw new HostError("CURSOR_EXPIRED"); sequence++; } return { events, next: sequence.toString() };
}

export class CollaborationService {
  constructor(private readonly database: ExecutionDatabase, private readonly digest: TicketSigner["digest"], private readonly anchor: RecoveryAnchor) {}
  private run<T>(scope: TxScope, reads: ReadSet[], body: (unit: ExecutionUnit) => T, readOnly = false): Promise<T> {
    return this.database.transact(scope, { reads: [{ name: "tenant", table: "tenants", where: { id: scope.tenant } }, { name: "member", table: "memberships", where: { id: scope.actor } }, ...(scope.device ? [{ name: "device", table: "devices", where: { id: scope.device } } as ReadSet] : []), ...reads], readOnly, apply: (rows, time) => { const unit = new ExecutionUnit(rows, scope, time); return { result: body(unit), writes: unit.writes }; } });
  }
  share(scope: TxScope, taskId: string, recipient: string, history: boolean, artifacts: boolean, append: boolean, expiresAt?: number, future = false): Promise<StoredEntity> {
    return this.run(scope, [{ name: "task", table: "tasks", where: { id: taskId } }, { name: "sessionRoot", table: "tasks", idsFrom: { read: "task", field: "session_root_id" } }, { name: "recipient", table: "memberships", where: { id: recipient } }, { name: "sources", table: "sources", idsFrom: { read: ["task", "sessionRoot"], field: ["input.source_refs.id", "session_source_refs.id"] } }, { name: "shares", table: "session_shares", where: { task_id: taskId, recipient_id: recipient } }, { name: "streams", table: "streams", where: { principal_id: recipient, direction: "surface" } }], unit => {
      member(unit, true); const task = unit.one("task"), memberRow = unit.one("recipient"); if (task.context_trace_complete !== true) throw new HostError("AUTH_REVOKED"); if (task.actor_id !== scope.actor || memberRow.status !== "active") throw new HostError("AUTH_REVOKED");
      const input = task.input as TaskSubmission; enforceDisclosure(unit, input.source_refs, [recipient], input.trust_domains);
      const root = unit.list("sessionRoot")[0]; if (root) enforceDisclosure(unit, (root.session_source_refs ?? (root.input as TaskSubmission).source_refs) as TaskSubmission["source_refs"], [recipient], input.trust_domains);
      const expiry = expiresAt ?? unit.time + 30 * 86400000; if (!Number.isSafeInteger(expiry) || expiry <= unit.time || expiry > unit.time + 30 * 86400000 || [history, artifacts, append, future].some(value => typeof value !== "boolean") || !history && !artifacts && !append && !future) throw new HostError("INVALID_REQUEST");
      const old = unit.list("shares")[0]; const fields = { task_id: taskId, session_root_id: root?.id ?? task.id, recipient_id: recipient, state: "active", history, artifacts, append, future, shared_at: old?.shared_at ?? unit.time, source_refs: input.source_refs, owner_id: scope.actor, expires_at: expiry };
      const shared = old ? unit.update("session_shares", old, fields) : unit.insert("session_shares", { id: randomUUID(), revision: "1", ...fields });
      const priorStream = unit.list("streams")[0], position = increment(String(priorStream?.position ?? "0"));
      const stream = priorStream ? unit.update("streams", priorStream, { position, authorization_generation: increment(String(priorStream.authorization_generation)) }) : unit.insert("streams", { id: randomUUID(), revision: "1", principal_id: recipient, direction: "surface", generation: "1", position, authorization_generation: "1", authority_id: unit.one("tenant").authority_id });
      unit.insert("events", { id: randomUUID(), revision: "1", event_id: randomUUID(), stream_id: stream.id, position, kind: "task.shared", payload: { id: taskId, share_id: shared.id }, expires_at: unit.time + 30 * 86400000 }); return shared;
    });
  }
  revokeShare(scope: TxScope, shareId: string): Promise<void> {
    return this.run(scope, [{ name: "share", table: "session_shares", where: { id: shareId } }, { name: "streams", table: "streams" }], unit => { member(unit, true); const share = unit.one("share"); if (share.owner_id !== scope.actor) throw new HostError("AUTH_REVOKED"); unit.update("session_shares", share, { state: "revoked" }); for (const stream of unit.list("streams")) if (stream.principal_id === share.recipient_id) unit.update("streams", stream, { authorization_generation: increment(String(stream.authorization_generation)) }); });
  }
  async snapshot(scope: TxScope, project: (task: StoredEntity) => TaskProjection, view: "all" | "recent" = "all"): Promise<{ snapshot_id: string; pages: number }> {
    if (!["all", "recent"].includes(view)) throw new HostError("INVALID_REQUEST");
    return this.run(scope, [{ name: "tasks", table: "tasks", where: { actor_id: scope.actor }, limit: view === "recent" ? 1000 : 10000, truncate: view === "recent", descending: view === "recent", order: view === "recent" ? "created_at" : "id" }, { name: "shares", table: "session_shares", where: { recipient_id: scope.actor, state: "active" } }, { name: "shared", table: "tasks", idsFrom: { read: "shares", field: "session_root_id", column: "session_root_id" }, limit: view === "recent" ? 1000 : 10000, truncate: view === "recent", descending: true, order: "created_at" }, { name: "sharedRoots", table: "tasks", idsFrom: { read: "shared", field: "session_root_id" } }, { name: "sources", table: "sources", idsFrom: { read: ["shared", "sharedRoots"], field: ["input.source_refs.id", "session_source_refs.id"] } }, { name: "streams", table: "streams", where: { principal_id: scope.actor, direction: "surface" } }], unit => {
      member(unit); const tenant = unit.one("tenant"); const stream = unit.list("streams")[0] ?? unit.insert("streams", { id: randomUUID(), revision: "1", principal_id: scope.actor, direction: "surface", generation: "1", position: "0", authorization_generation: "1", authority_id: tenant.authority_id }); const shared = unit.list("shared").filter(task => unit.list("shares").some(share => shareAllows(share, task, unit.time))).filter(task => { try { const input = task.input as TaskSubmission; enforceDisclosure(unit, [...input.source_refs, ...((unit.list("sharedRoots").find(root => root.id === task.session_root_id)?.session_source_refs ?? []) as TaskSubmission["source_refs"])], [scope.actor], input.trust_domains, false); return true; } catch { return false; } }); const items = [...new Map([...unit.list("tasks"), ...shared].map(task => [task.id, task])).values()].map(project); const pages = Math.max(1, Math.ceil(items.length / 100)); const id = randomUUID();
      const materialized: Array<SnapshotPage<TaskProjection>> = [];
      for (let page = 0; page < pages; page++) { const chunk = items.slice(page * 100, page * 100 + 100); materialized.push({ snapshot_id: id, stream_id: stream.id, stream_generation: String(stream.generation), authorization_generation: String(stream.authorization_generation), authority_id: String(tenant.authority_id), base_seq: String(stream.position), page, pages, digest: this.digest(chunk), items: chunk }); }
      if (Buffer.byteLength(canonicalHost(materialized)) > 16 * 1048576) throw new HostError("CAPACITY_EXHAUSTED");
      unit.insert("snapshots", { id, revision: "1", principal_id: scope.actor, stream_id: stream.id, materialized, generation: stream.authorization_generation, authority_id: tenant.authority_id, expires_at: unit.time + 60000 }); return { snapshot_id: id, pages };
    });
  }
  async snapshotPage(scope: TxScope, id: string, page: number): Promise<SnapshotPage<TaskProjection>> {
    const prepared = await this.run(scope, [{ name: "snapshot", table: "snapshots", where: { id } }], unit => { member(unit); const snapshot = unit.one("snapshot"); if (snapshot.principal_id !== scope.actor || Number(snapshot.expires_at) <= unit.time || !Number.isSafeInteger(page) || page < 0) throw new HostError("CURSOR_EXPIRED"); const selected = (snapshot.materialized as Array<SnapshotPage<TaskProjection>>)[page]; if (!selected) throw new HostError("INVALID_REQUEST"); return { revision: snapshot.revision, ids: selected.items.map(task => task.id) }; }, true);
    return this.run(scope, [{ name: "snapshot", table: "snapshots", where: { id } }, { name: "streams", table: "streams", where: { principal_id: scope.actor, direction: "surface" } }, { name: "tasks", table: "tasks", ids: prepared.ids }, { name: "roots", table: "tasks", idsFrom: { read: "tasks", field: "session_root_id" } }, { name: "shares", table: "session_shares", where: { recipient_id: scope.actor, state: "active" }, idsFrom: { read: "tasks", field: "session_root_id", column: "session_root_id" } }, { name: "sources", table: "sources", idsFrom: { read: ["tasks", "roots"], field: ["input.source_refs.id", "session_source_refs.id"] } }], unit => {
      member(unit); const snapshot = unit.one("snapshot"), stream = unit.one("streams"); if (snapshot.revision !== prepared.revision || snapshot.principal_id !== scope.actor || snapshot.expires_at as number <= unit.time || snapshot.generation !== stream.authorization_generation || snapshot.authority_id !== unit.one("tenant").authority_id) throw new HostError("CURSOR_EXPIRED"); const pages = snapshot.materialized as Array<SnapshotPage<TaskProjection>>; if (!Number.isSafeInteger(page) || page < 0 || page >= pages.length) throw new HostError("INVALID_REQUEST"); for (const task of unit.list("tasks")) if (task.actor_id !== scope.actor) { if (!unit.list("shares").some(share => shareAllows(share, task, unit.time))) throw new HostError("CURSOR_EXPIRED"); const input = task.input as TaskSubmission; const root = unit.list("roots").find(root => root.id === task.session_root_id); try { enforceDisclosure(unit, [...input.source_refs, ...((root?.session_source_refs ?? []) as TaskSubmission["source_refs"])], [scope.actor], input.trust_domains, false); } catch { throw new HostError("CURSOR_EXPIRED"); } } if (unit.list("tasks").length !== prepared.ids.length) throw new HostError("CURSOR_EXPIRED"); return pages[page]!;
    }, true);
  }
  delta(scope: TxScope, streamId: string, generation: string, cursor: string): Promise<{ events: StoredEntity[]; next: string }> {
    const position = { stream: streamId, generation, cursor };
    return this.run(scope, deltaReads(position), unit => deltaRows(unit, position), true);
  }
  async deleteSource(scope: TxScope, id: string): Promise<{ state: string; deletion_id: string }> {
    const newId = randomUUID();
    const deletion = await this.run(scope, [{ name: "source", table: "sources", where: { id } }, { name: "deletions", table: "deletions", where: { object_id: id } }, { name: "streams", table: "streams" }], unit => {
      member(unit, true); const source = unit.one("source"); if (source.owner_id !== scope.actor) throw new HostError("AUTH_REVOKED");
      if (source.state === "deleted") { const old = unit.list("deletions").find(row => row.id === source.deletion_id); if (!old) throw new HostError("RESTORE_QUARANTINED"); return old; }
      unit.update("sources", source, { state: "deleted", body: null, payload: null, request_digest: null, deletion_id: newId });
      const record = unit.insert("deletions", { id: newId, revision: "1", object_id: id, state: "pending_anchor", position: source.revision, at: unit.time });
      for (const stream of unit.list("streams")) unit.update("streams", stream, { authorization_generation: increment(String(stream.authorization_generation)) }); return record;
    });
    if (deletion.state === "confirmed") return { state: "confirmed", deletion_id: deletion.id };
    const ack = await this.anchor.append(scope.tenant, deletion.id, { kind: "content_deleted", object_id: id, version_range: "all" });
    await this.run(scope, [{ name: "deletion", table: "deletions", where: { id: deletion.id } }], unit => { const current = unit.one("deletion"); if (current.state !== "confirmed") unit.update("deletions", current, { state: "confirmed", anchor_sequence: ack.sequence, anchor_digest: ack.digest }); }); return { state: "confirmed", deletion_id: deletion.id };
  }
  async removeMember(scope: TxScope, id: string): Promise<void> {
    const revokeId = randomUUID();
    const stableRevoke = await this.run(scope, [{ name: "target", table: "memberships", where: { id } }, { name: "grants", table: "grants", where: { actor_id: id } }, { name: "devices", table: "devices", where: { user_id: id } }, { name: "streams", table: "streams", where: { principal_id: id } }, { name: "nodes", table: "nodes" }], unit => {
      const actor = member(unit, true); if (actor.role !== "owner" || id === scope.actor) throw new HostError("AUTH_REVOKED"); const target = unit.one("target"); if (target.status === "revoked" && target.revocation_id) return String(target.revocation_id); unit.update("memberships", target, { status: "revoked", recovery_watermark_pending: true, revocation_id: revokeId }); for (const grant of unit.list("grants")) unit.update("grants", grant, { active: false }); for (const device of unit.list("devices")) unit.update("devices", device, { revoked_at: unit.time, credential_generation: increment(String(device.credential_generation)) }); for (const stream of unit.list("streams")) unit.update("streams", stream, { authorization_generation: increment(String(stream.authorization_generation)) }); for (const node of unit.list("nodes")) unit.update("nodes", node, { ...(node.owner_id === id ? { revoked_at: unit.time, generation: increment(String(node.generation)), draining: true } : {}), connection_epoch: increment(String(node.connection_epoch)) }); return revokeId;
    });
    const ack = await this.anchor.append(scope.tenant, stableRevoke, { kind: "membership_revoked", user_id: id });
    await this.run(scope, [{ name: "target", table: "memberships", where: { id } }], unit => { const target = unit.one("target"); if (target.revocation_id !== stableRevoke || target.status !== "revoked") throw new HostError("RESTORE_QUARANTINED"); if (target.recovery_watermark_pending) unit.update("memberships", target, { recovery_watermark_pending: false, revocation_watermark: ack.sequence }); });
  }
}

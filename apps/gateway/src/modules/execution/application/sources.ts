import { randomUUID, createHash } from "node:crypto";
import { HostError, identifier, canonicalHost } from "@anyvia/contracts/host";
import type { ExecutionDatabase, ReadSet, StoredEntity, TxScope } from "../ports/database.js";
import type { PayloadEncryption } from "../ports/security.js";
import { ExecutionUnit, member, increment } from "../domain/transaction.js";

export interface ExplicitSourceInput { id: string; space_id: string; name: string; text: string; readers: string[]; recipients: string[]; trust_domains: string[] }
/** Explicitly supplied text has independent read and disclosure consent; the original local directory is never uploaded. */
export function sourceMetadata(row: StoredEntity): StoredEntity { const safe = { ...row }; delete safe.payload; delete safe.request_digest; return safe; }
export class ExecutionSources {
  constructor(private readonly db: ExecutionDatabase, private readonly encryption: PayloadEncryption) {}
  private run<T>(scope: TxScope, reads: ReadSet[], body: (unit: ExecutionUnit) => T, readOnly = false): Promise<T> { return this.db.transact(scope, { readOnly, reads: [{ name: "tenant", table: "tenants", where: { id: scope.tenant } }, { name: "member", table: "memberships", where: { id: scope.actor } }, { name: "vault", table: "vaults", where: { id: `private:${scope.actor}` } }, ...(scope.device ? [{ name: "device", table: "devices", where: { id: scope.device } } as ReadSet] : []), ...reads], apply: (rows, time) => { const unit = new ExecutionUnit(rows, scope, time); member(unit, !readOnly); return { result: body(unit), writes: unit.writes }; } }); }
  list(scope: TxScope): Promise<StoredEntity[]> { return this.run(scope, [{ name: "sources", table: "sources", where: { owner_id: scope.actor, state: "active" }, limit: 1000 }], unit => unit.list("sources").map(sourceMetadata), true); }
  create(scope: TxScope, input: ExplicitSourceInput): Promise<{ id: string; revision: string }> {
    identifier(input.id); identifier(input.space_id); if (!input.name || input.name.length > 120 || Buffer.byteLength(input.text) > 65536) throw new HostError("INVALID_REQUEST");
    for (const values of [input.readers, input.recipients, input.trust_domains]) { if (!Array.isArray(values) || !values.length || values.length > 64 || new Set(values).size !== values.length) throw new HostError("INVALID_REQUEST"); values.forEach(identifier); }
    return this.run(scope, [{ name: "space", table: "spaces", where: { id: input.space_id } }, { name: "members", table: "memberships", ids: [...input.readers, ...input.recipients] }, { name: "existing", table: "sources", where: { id: input.id } }], unit => {
      const space = unit.one("space"); if (!(space.members as string[]).includes(scope.actor) || !input.readers.includes(scope.actor) || !input.recipients.includes(scope.actor) || [...input.readers, ...input.recipients].some(id => !unit.list("members").some(row => row.id === id && row.status === "active")) || unit.one("vault").locked !== false) throw new HostError("AUTH_REVOKED");
      const digest = `sha256:${createHash("sha256").update(canonicalHost(input)).digest("hex")}`, old = unit.list("existing")[0]; if (old) { if (old.state !== "active" || old.owner_id !== scope.actor || old.request_digest !== digest) throw new HostError("IDEMPOTENCY_CONFLICT"); return { id: old.id, revision: old.revision }; }
      const payload = this.encryption.seal({ tenant: scope.tenant, owner: scope.actor, vault: `private:${scope.actor}`, object: `${input.id}:content`, revision: "1" }, { text: input.text });
      unit.insert("sources", { id: input.id, revision: "1", owner_id: scope.actor, space_id: input.space_id, state: "active", name: input.name, readers: input.readers, recipients: input.recipients, trust_domains: input.trust_domains, payload, content_revision: "1", request_digest: digest });
      unit.insert("audit", { id: randomUUID(), revision: "1", actor_id: scope.actor, operation: "source.explicit_upload", object_id: input.id, at: unit.time }); return { id: input.id, revision: "1" };
    });
  }
  consent(scope: TxScope, id: string, revision: string, input: Pick<ExplicitSourceInput, "readers" | "recipients" | "trust_domains">): Promise<{ id: string; revision: string }> {
    identifier(id); for (const values of [input.readers, input.recipients, input.trust_domains]) { if (!Array.isArray(values) || values.length > 64 || new Set(values).size !== values.length) throw new HostError("INVALID_REQUEST"); values.forEach(identifier); }
    return this.run(scope, [{ name: "source", table: "sources", where: { id } }, { name: "members", table: "memberships", ids: [...input.readers, ...input.recipients] }, { name: "streams", table: "streams" }], unit => {
      const source = unit.one("source"); if (source.owner_id !== scope.actor || source.state !== "active" || source.revision !== revision || !input.readers.includes(scope.actor) || !input.recipients.includes(scope.actor) || [...input.readers, ...input.recipients].some(id => !unit.list("members").some(row => row.id === id && row.status === "active"))) throw new HostError("AUTH_REVOKED");
      const updated = unit.update("sources", source, { readers: input.readers, recipients: input.recipients, trust_domains: input.trust_domains }); for (const stream of unit.list("streams")) unit.update("streams", stream, { authorization_generation: increment(String(stream.authorization_generation)) });
      unit.insert("audit", { id: randomUUID(), revision: "1", actor_id: scope.actor, operation: "source.disclosure_consent", object_id: id, at: unit.time }); return { id, revision: updated.revision };
    });
  }
}

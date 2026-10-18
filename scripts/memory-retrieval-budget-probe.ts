import Database from "better-sqlite3";
import { createHash, randomUUID } from "node:crypto";
import type { PersonalWriteBoundary, PersonalRecord } from "@anyvia/contracts/types";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { PersonalDataAccess } from "../apps/gateway/src/adapters/sqlite/personal-data-access.js";
import type { DataCompiledContext, DataGrantInput, PersonalDataField } from "../apps/gateway/src/adapters/sqlite/data-access-types.js";
import type { ProbeDocument } from "./memory-retrieval-probe.js";
import { preparePersonalContextBudget, type PersonalContextBudget } from "../apps/gateway/src/adapters/personal-context-budget.js";

let preparedBudget: Promise<PersonalContextBudget> | undefined;

export const compilerProbeConfiguration = Object.freeze({
  version: "full-field-compiler-token-replay-v3-shared-identities", fields: ["text", "semanticKey", "kind", "validUntil"],
  maxBytes: 16384, maxTokens: 2000, maxRecords: 5, tokenBudgetVerified: true, relevanceLabels: false,
  runtimeCapability: false, projection: "isolated-evaluation-fixture-not-owner-confirmation",
});

/** Check both the expected effect and equality with the encrypted ledger, not just
 * the SQL counters used by receipts. Exported for corruption-regression probes. */
export function assertProbeAccounting(db: Database.Database, vault: PersonalVault, spaceId: string,
  processorId: string, recipientId: string, bytes: number): void {
  const counters = ["uses_reserved", "bytes_reserved", "uses_consumed", "bytes_consumed"] as const;
  for (const [grantId, expected] of [[processorId, [0, 0, 1, bytes]], [recipientId, [0, 0, 0, 0]]] as const) {
    const row = db.prepare("SELECT uses_reserved,bytes_reserved,uses_consumed,bytes_consumed FROM personal_data_budget WHERE grant_id=?")
      .get(grantId) as Record<typeof counters[number], number> | undefined;
    const encrypted = vault.readCaseObject<Record<typeof counters[number], number> & { grantId: string }>(spaceId, `data-budget:${grantId}`);
    if (!row || !encrypted || encrypted.value.grantId !== grantId ||
      counters.some((field, index) => row[field] !== expected[index] || encrypted.value[field] !== row[field]))
      throw new Error("compiler_accounting_disagreement");
  }
}

/** Offline only. A fresh in-memory Vault/Case and local fixture grants measure the real
 * compiler envelope and accounting. No HTTP, dispatch, model, source reader or disk DB.
 * This verifies bytes and fixed o200k tokens, never real Owner acceptance. */
export async function prepareProbeCompiler(documents: readonly ProbeDocument[], options: { hardConstraints?: string[] } = {}) {
  if (documents.length > 500 || new Set(documents.map(d => d.id)).size !== documents.length ||
    documents.some(d => !d.id || !d.text.trim() || Buffer.byteLength(d.text) > 65536 || !d.semanticKey.trim() || d.semanticKey.length > 200))
    throw new Error("unsupported_corpus");
  const budget = await (preparedBudget ??= preparePersonalContextBudget());
  const db = new Database(":memory:"), now = Date.now(), vault = new PersonalVault(db, () => now);
  let closed = false;
  const close = () => { if (!closed) { closed = true; vault.dispose(); db.close(); } };
  try {
    db.pragma("temp_store = MEMORY");
    await vault.initialize(randomUUID());
    const boundary = (): PersonalWriteBoundary => {
      const s = vault.status();
      return { nodeId: s.nodeId!, authorityEpoch: s.authorityEpoch, vaultGeneration: s.vaultGeneration, restrictionSequence: s.restrictionSequence };
    };
    const spaceId = "unified", purpose = "local-evaluation";
    const c = new PersonalCases(db, vault).create({ clientId: randomUUID(), spaceId,
      rawStatement: "Isolated local compiler byte-budget replay", expectations: [], hardConstraints: [...(options.hardConstraints ?? [])],
    }, "owner", boundary());
    const records = documents.map(d => {
      const candidate = vault.saveRecord({ spaceId, caseId: null, kind: "fact", semanticKey: d.semanticKey, text: d.text,
        purposes: [purpose], validUntil: null, source: { namespace: "offline-document-projection", eventId: randomUUID(), revision: 1, actor: "model", derivedFrom: [] } });
      return { doc: { ...d }, record: vault.confirmRecord(spaceId, candidate.id, candidate.revision) };
    });
    const fields: PersonalDataField[] = ["text", "semanticKey", "kind", "validUntil"];
    const payload = (selected: PersonalRecord[]): DataCompiledContext["payload"] => ({
      version: 1, purpose, caseRequirements: { id: c.id, revision: c.revision, controlGeneration: c.controlGeneration,
        hardConstraintsRevision: c.hardConstraintsRevision, values: { hardConstraints: c.hardConstraints } },
      effect: "requirements_transfer_only", records: [...selected].sort((a, b) => a.id.localeCompare(b.id)).map(r => ({
        id: r.id, revision: r.revision, values: Object.fromEntries([...fields].sort().map(f => [f, r[f]])),
      })),
    });
    const bytes = (selected: PersonalRecord[]) => Buffer.byteLength(JSON.stringify(payload(selected)));
    const fixtureBinding = createHash("sha256").update(JSON.stringify({ caseId: c.id,
      records: records.map(row => [row.doc.id, row.record.id, row.record.revision]) })).digest("hex");
    const byId = new Map(records.map(row => [row.doc.id, row]));
    const compile = (ids: readonly string[], limits: { maxBytes?: number; maxTokens?: number } = {}) => {
    if (closed) throw new Error("compiler_fixture_closed");
    if (ids.length > 5 || new Set(ids).size !== ids.length || ids.some(id => !byId.has(id))) throw new Error("unsupported_selection");
    const maxBytes = limits.maxBytes ?? compilerProbeConfiguration.maxBytes;
    const maxTokens = limits.maxTokens ?? compilerProbeConfiguration.maxTokens;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 16384 ||
      !Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > 2000) throw new Error("invalid_budget");
    const measure = (selected: PersonalRecord[]) => budget.measure(payload(selected), { maxBytes, maxTokens });
    const mandatory = measure([]);
    if (mandatory.state !== "within_budget") return { state: "mandatory_budget_rejected" as const, selected: [] as string[],
      omitted: [...ids], mandatoryBytes: bytes([]), bytes: null, tokens: null, reason: mandatory.state,
      tokenizer: budget.fingerprint, tokenBudgetVerified: true as const, fixtureBinding };
    const selected: typeof records = [], omitted: string[] = [], omissionReasons: Record<string, string> = {};
    for (const id of ids) {
      const row = byId.get(id)!;
      const result = measure([...selected, row].map(r => r.record));
      if (result.state !== "within_budget") { omitted.push(row.doc.id); omissionReasons[row.doc.id] = result.state; }
      else selected.push(row);
    }
    // These are new synthetic local identities in this temporary ledger; they confer no
    // authority in a real Vault. The fixture never enqueues or discloses a compiled package.
    const data = new PersonalDataAccess(db, vault, { resolve(id) { return {
      id, revision: 1, locality: "local", providerId: "offline-probe", installationId: "offline-probe", hostKeyId: "offline-probe",
      hostId: "offline-probe", connectionId: "offline-probe", sessionId: "offline-probe", audience: "personal-data",
    }; } });
    const revisions = Object.fromEntries(selected.map(r => [r.record.id, r.record.revision]));
    const caseRequirements = { revision: c.revision, fields: ["hardConstraints" as const] };
    const grant = (kind: DataGrantInput["kind"]) => data.create({ clientId: randomUUID(), kind, spaceId, caseId: c.id,
      principalId: kind === "processor_read" ? "anyvia.local.compiler" : "offline.recipient", processingPurpose: purpose,
      recordRevisions: revisions, fields: selected.length ? fields : [], caseRequirements, expiresAt: now + 60000, maxUses: 1, maxBytes,
    }, boundary());
    const processor = grant("processor_read"), recipient = grant("recipient_disclosure");
    const receipt = data.compile({ clientId: randomUUID(), spaceId, caseId: c.id, processorGrantId: processor.id,
      disclosureGrantId: recipient.id, recipientId: recipient.principalId, processingPurpose: purpose, recordRevisions: revisions,
      fields: selected.length ? fields : [], caseRequirements, expiresAt: now + 50000, maxBytes,
    }, boundary());
    const actual = vault.readCaseObject<DataCompiledContext>(spaceId, `data-context:${receipt.id}`)!.value;
    if (JSON.stringify(actual.payload) !== JSON.stringify(payload(selected.map(r => r.record))) || receipt.byteLength !== bytes(selected.map(r => r.record)))
      throw new Error("compiler_payload_disagreement");
    const actualBudget = budget.measure(actual.payload, { maxBytes, maxTokens });
    if (actualBudget.state !== "within_budget") throw new Error("compiler_token_budget_disagreement");
    assertProbeAccounting(db, vault, spaceId, processor.id, recipient.id, receipt.byteLength);
    if ((db.pragma("database_list") as Array<{ file: string }>).some(r => r.file !== "")) throw new Error("compiler_storage_disagreement");
    return { state: "compiled" as const, selected: selected.map(r => r.doc.id), omitted, omissionReasons, bytes: receipt.byteLength, tokens: actualBudget.tokens,
      mandatoryBytes: bytes([]), fullFieldsVerified: true as const, accountingVerified: true as const,
      memoryOnlyVerified: true as const, tokenizer: budget.fingerprint, tokenBudgetVerified: true as const, fixtureBinding };
    };
    return { compile, close, fixtureBinding };
  } catch (error) { close(); throw error; }
}

/** Convenience single-package wrapper. Paired B0/B1/B2 evaluations must prepare
 * one compiler per query and reuse it, so actual Case/source UUID token costs match. */
export async function compileProbePack(documents: readonly ProbeDocument[], options: {
  maxBytes?: number; maxTokens?: number; hardConstraints?: string[];
} = {}) {
  if (documents.length > 5) throw new Error("unsupported_corpus");
  const compiler = await prepareProbeCompiler(documents, options);
  try { return compiler.compile(documents.map(doc => doc.id), options); }
  finally { compiler.close(); }
}

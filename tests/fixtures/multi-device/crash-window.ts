import { readFileSync, openSync, fsyncSync, closeSync, appendFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createPrivateKey, createPublicKey, randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { HostError, type ExecutionTicket } from "@anyvia/contracts/host";
import { hostDigest, signTicket } from "@anyvia/contracts/host-ticket";
import type { ExecutionConnector, NativeEvidence } from "@anyvia/connector-api/execution";
import { SqliteExecutionDatabase } from "../../../apps/gateway/src/adapters/sqlite/execution.js";
import { ExecutionTransactions } from "../../../apps/gateway/src/modules/execution/application/transactions.js";
import { ScopedKeyring, ScopedPayloadEncryption } from "../../../apps/gateway/src/adapters/scoped-vault.js";
import { HostJournal } from "../../../apps/agent-host/src/journal.js";
import { HostSupervisor } from "../../../apps/agent-host/src/supervisor.js";
import { fixtureScope, fixtureTime, submission } from "../../multi-device-fixture.js";

const [role, home] = process.argv.slice(2) as [string, string], config = JSON.parse(readFileSync(join(home, "config.json"), "utf8"));
const waiting = new Map<string, () => void>(), requests = new Map<string, { resolve(value: unknown): void; reject(error: Error): void }>();
process.on("message", raw => { const message = raw as { kind: string; id: string; value: unknown; error?: string; stage: string }; if (message.kind === "continue") { waiting.get(message.stage)?.(); waiting.delete(message.stage); } if (message.kind === "reply") { const item = requests.get(message.id); requests.delete(message.id); if (message.error) item?.reject(new HostError("NODE_UNAVAILABLE")); else item?.resolve(message.value); } });
const checkpoint = (stage: string) => new Promise<void>(resolve => { waiting.set(stage, resolve); process.send?.({ kind: "stage", stage }); });
const rpc = (operation: string, input: unknown) => new Promise<unknown>((resolve, reject) => { const id = randomUUID(); requests.set(id, { resolve, reject }); process.send?.({ kind: "request", id, operation, input }); });
if (role === "gateway") {
  const database = new SqliteExecutionDatabase(new Database(join(home, "business.sqlite"))), keys = new ScopedKeyring(); keys.unlock({ id: "key-1", tenant: "tenant-a", owner: "alice", vault: "private:alice", authorizationGeneration: "1", key: Buffer.from(config.vault_key, "base64") });
  const signing = createPrivateKey(config.signing_key), transactions = new ExecutionTransactions(database, new ScopedPayloadEncryption(keys), { digest: hostDigest, sign: ticket => signTicket(ticket, "key-a", signing) });
  const run = async () => { try {
    const task = await transactions.submitTask(fixtureScope(), submission("crash-original")); await checkpoint("L1");
    const reserved = await transactions.reservePlacement(fixtureScope(), task.id, "crash-worker", [], undefined, true); await checkpoint("L2");
    const prepare = await rpc("prepare", reserved.preparation) as { attempt_id: string; binding_digest: string; prepared_at: number };
    const authorized = await transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", prepare); await checkpoint("L3");
    const receipt = await rpc("execute", authorized) as Parameters<ExecutionTransactions["applyNativeEvidence"]>[1]; await transactions.applyNativeEvidence(fixtureScope(), receipt, "node-a"); await checkpoint("L5");
    process.send?.({ kind: "done", state: "session_created" });
  } catch (error) { process.send?.({ kind: "done", state: "conservative-stop", error: error instanceof HostError ? error.code : "fixture-error" }); } };
  process.on("message", raw => { if ((raw as { kind: string }).kind === "run") void run(); });
  process.once("SIGTERM", () => { keys.close(); void database.close().finally(() => process.exit(0)); }); process.send?.({ kind: "ready" });
} else {
  const journal = new HostJournal(new Database(join(home, "host.sqlite")), { tenant: "tenant-a", node: "node-a" }), nativePath = join(home, "native.jsonl");
  const query = async (ticket: ExecutionTicket): Promise<NativeEvidence | null> => { const rows = existsSync(nativePath) ? readFileSync(nativePath, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : []; const row = rows.find(row => row.effect === ticket.effect_id && row.binding === ticket.binding_digest); return row?.evidence ?? null; };
  const connector: ExecutionConnector = { id: "fixture", capabilities: { protocol: "anyvia.connector.execution/1", durable_effects: true, native_evidence: true, approvals: false, transparent_side_effect_retries: false, operations: ["create"] }, prepare: async ticket => ({ targetDigest: hostDigest(ticket.target), writeNow: (authorized, _payload, finalCheck) => {
    const evidence: NativeEvidence = { phase: "terminal", outcome: "completed", native_session_id: "crash-native-session", native_turn_id: null, native_request_id: null, evidence_digest: hostDigest({ effect: authorized.effect_id, session: "crash-native-session" }), cost: { state: "unknown", unit: "microusd", amount: null } };
    finalCheck?.(); const fd = openSync(nativePath, "a", 0o600); try { appendFileSync(fd, JSON.stringify({ effect: authorized.effect_id, binding: authorized.binding_digest, evidence }) + "\n"); fsyncSync(fd); } finally { closeSync(fd); }
    return checkpoint("L4").then(() => evidence);
  } }), query, close: async () => {} };
  const supervisor = new HostSupervisor(journal, { tenant: "tenant-a", node: "node-a", nodeGeneration: "1", authorityId: "authority-a", authorityEpoch: "1", bootId: randomUUID(), trustedKeys: new Map([["key-a", createPublicKey(config.signing_key)]]), writerExclusion: { prove: () => false, continuity: () => false }, now: () => fixtureTime, monotonicMs: () => fixtureTime, currentTarget: () => true, revoked: () => false, connector: () => connector }); supervisor.synchronize(fixtureTime);
  process.on("message", raw => { const message = raw as { kind: string; id: string; operation: string; input: { ticket: string; payload: unknown }; effect: string }; if (message.kind !== "request") return;
    void (async () => { try { const value = message.operation === "prepare" ? await supervisor.prepare(message.input as unknown as ExecutionTicket) : message.operation === "reconcile" ? await supervisor.reconcile(message.effect) : await supervisor.execute(message.input.ticket, message.input.payload); process.send?.({ kind: "reply", id: message.id, value }); } catch (error) { process.send?.({ kind: "reply", id: message.id, error: error instanceof HostError ? error.code : "fixture-error" }); } })();
  });
  process.once("SIGTERM", () => { journal.close(); process.exit(0); }); process.send?.({ kind: "ready" });
}

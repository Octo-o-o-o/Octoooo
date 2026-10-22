import { expect, test } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NativeRpcConnector } from "../apps/agent-host/src/native-rpc.js";
import { hostDigest, verifyTicket } from "../protocol/src/host-ticket.js";
import type { NativeEvidence } from "@anyvia/connector-api/execution";
import { executionFixture, fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";

test("same-read native response/notifications retain the result and terminal evidence survives a process restart without replay", async () => {
  const home = mkdtempSync(join(tmpdir(), "anyvia-native-evidence-")), f = await executionFixture();
  const config = { provider: "codex" as const, executable: process.execPath, executable_digest: `sha256:${createHash("sha256").update(readFileSync(process.execPath)).digest("hex")}`, args: [resolve("tests/fixtures/multi-device/native-rpc.cjs"), "--same-chunk"], cwd: home, runtime_home: home, instance_id: "instance-a", connector_revision: "connector-1", checkout_id: "checkout-a", model: null }; let connector = new NativeRpcConnector(config);
  try {
    const task = await f.transactions.submitTask(fixtureScope(), submission()); await f.transactions.reservePlacement(fixtureScope(), task.id, "native-test");
    const row = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks WHERE id=?").get(task.id) as { data: string }).data);
    const create = await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "create", { attempt_id: row.attempt_id, binding_digest: hostDigest(await f.transactions.nativeBinding(fixtureScope(), task.id)), prepared_at: fixtureTime });
    const createTicket = verifyTicket(create.ticket, new Map([["key-a", f.signing.publicKey]])), creation = await (await connector.prepare(createTicket)).writeNow(createTicket, create.payload);
    await f.transactions.applyNativeEvidence(fixtureScope(), { ...creation, protocol: "anyvia.host/1", tenant_id: "tenant-a", node_id: "node-a", effect_id: create.effect_id, binding_digest: createTicket.binding_digest, event_id: randomUUID(), journal_seq: "1", evidence: { continuity: false, all_writers_excluded: false, permanently_blocked: false, native_verified: true } }, "node-a");
    const append = await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, "append", { attempt_id: row.attempt_id, binding_digest: hostDigest(await f.transactions.nativeBinding(fixtureScope(), task.id)), prepared_at: fixtureTime });
    const ticket = verifyTicket(append.ticket, new Map([["key-a", f.signing.publicKey]]));
    const terminal = new Promise<NativeEvidence>((resolve, reject) => { const timer = setTimeout(() => reject(new Error("Same-read terminal notification missing")), 2000); connector.onEvidence = (_, evidence) => { clearTimeout(timer); resolve(evidence); }; });
    const accepted = await (await connector.prepare(ticket)).writeNow(ticket, append.payload); expect(accepted.phase).toBe("native_accepted"); const completed = await terminal; expect(completed.result).toBe("同一读取里的合成结果。"); expect(completed.outcome).toBe("completed");
    expect(await connector.query({ ...ticket, effect_id: randomUUID(), binding_digest: hostDigest("same-session-different-effect") })).toBeNull();
    await connector.close(); connector = new NativeRpcConnector(config); expect(await connector.query(ticket)).toEqual(completed);
    await expect(connector.query({ ...ticket, binding_digest: hostDigest("other-binding") })).rejects.toMatchObject({ code: "TARGET_CHANGED" });
    await connector.close(); connector = new NativeRpcConnector({ ...config, control_scope: { tenant_id: "tenant-a", actor_id: "alice", space_ids: ["default"] } });
    await expect(connector.query({ ...ticket, tenant_id: "tenant-b" })).rejects.toMatchObject({ code: "AUTH_REVOKED" });
  } finally { await connector.close(); await f.close(); rmSync(home, { recursive: true, force: true }); }
});

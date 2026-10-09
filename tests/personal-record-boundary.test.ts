import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { request as httpRequest, type IncomingMessage, type ClientRequest } from "node:http";
import { expect, it, vi } from "vitest";
import type { PersonalRecordInput, PersonalWriteBoundary } from "@anyvia/contracts/types";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";

const base = "/v3/owner/personal/";
const input = (eventId: string = randomUUID()): PersonalRecordInput => ({ spaceId: "unified", kind: "fact", semanticKey: eventId,
  text: "Original public fixture", purposes: ["reply"], validUntil: null, caseId: null,
  source: { namespace: "boundary-review", eventId, revision: 1, actor: "external_agent", derivedFrom: [] } });
const captured = (vault: PersonalVault): PersonalWriteBoundary => {
  const s = vault.status(); return { nodeId: s.nodeId!, authorityEpoch: s.authorityEpoch, vaultGeneration: s.vaultGeneration, restrictionSequence: s.restrictionSequence };
};

it.each(["node", "fastify"] as const)("UPGRADE.T02.460 real %s record writes require exact original boundary", async transport => {
  const f = await r6Gateway(undefined, { transport });
  try {
    await f.request(base + "vault", owner, "POST", { action: "initialize", passphrase: "public-record-boundary-fixture" });
    const vault = (f.gateway as unknown as { personal: PersonalVault }).personal;
    // Explicit synchronous fixture seed, not a helper that alters HTTP request bodies.
    const record = vault.saveRecord(input()), expected = captured(vault);
    const invalid: [unknown, number][] = [[undefined, 400], [null, 400], [{ ...expected, extra: true }, 400],
      [{ ...expected, authorityEpoch: -1 }, 400], [{ ...expected, vaultGeneration: 1.5 }, 400],
      [{ ...expected, nodeId: "foreign-node" }, 409], [{ ...expected, authorityEpoch: expected.authorityEpoch + 1 }, 409],
      [{ ...expected, vaultGeneration: expected.vaultGeneration + 1 }, 409], [{ ...expected, restrictionSequence: expected.restrictionSequence + 1 }, 409]];
    for (const [boundary, status] of invalid) {
      expect((await f.request(base + "records", owner, "POST", { record: input(), expected: boundary })).status).toBe(status);
      expect((await f.request(base + "records", owner, "POST", { record: { ...input(record.source.eventId), text: "Must not edit" }, edit: { id: record.id, revision: 1 }, expected: boundary })).status).toBe(status);
      for (const action of ["confirm", "delete"])
        expect((await f.request(base + "record-actions", owner, "POST", { action, spaceId: "unified", id: record.id, revision: 1, expected: boundary })).status).toBe(status);
    }
    expect(vault.records("unified", "", true)).toMatchObject([{ id: record.id, revision: 1, state: "candidate", text: record.text }]);
    expect(vault.recordHistory("unified", record.id).entries).toHaveLength(1);
  } finally { await f.close(); }
});

for (const transport of ["node", "fastify"] as const) for (const operation of ["create", "update", "confirm", "delete"] as const) {
  it(`UPGRADE.T02.461 real ${transport} missing-boundary slow ${operation} body cannot cross lock/unlock`, async () => {
    await slowBody(transport, operation, false);
  });
  it(`UPGRADE.T02.462 real ${transport} captured stale-boundary slow ${operation} body cannot cross lock/unlock`, async () => {
    await slowBody(transport, operation, true);
  });
}
async function slowBody(transport: "node" | "fastify", operation: "create" | "update" | "confirm" | "delete", withBoundary: boolean) {
  const f = await r6Gateway(undefined, { transport }); let pending: ClientRequest | undefined, restore: (() => void) | undefined;
  try {
    const passphrase = "public-delayed-record-body-fixture";
    expect((await f.request(base + "vault", owner, "POST", { action: "initialize", passphrase })).status).toBe(200);
    const vault = (f.gateway as unknown as { personal: PersonalVault }).personal, record = vault.saveRecord(input()), expected = captured(vault);
    const path = base + (["create", "update"].includes(operation) ? "records" : "record-actions");
    const body = operation === "create" ? { record: input() } : operation === "update"
      ? { record: { ...input(record.source.eventId), text: "Late old edit" }, edit: { id: record.id, revision: 1 } }
      : { action: operation, spaceId: "unified", id: record.id, revision: 1 };
    const bytes = Buffer.from(JSON.stringify({ ...body, ...(withBoundary ? { expected } : {}) }));
    let entered!: () => void; const reading = new Promise<void>(resolve => { entered = resolve; });
    const protocol = (f.gateway as unknown as { protocol: { readJson(request: IncomingMessage, max?: number): Promise<unknown> } }).protocol;
    const original = protocol.readJson;
    const spy = vi.spyOn(protocol, "readJson").mockImplementation(function (request, max) { if (request.url === path) entered(); return original.call(protocol, request, max); });
    restore = () => spy.mockRestore();
    const response = new Promise<number>((resolve, reject) => {
      pending = httpRequest(new URL(path, f.url), { method: "POST", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Content-Length": bytes.length, "Octoooo-Protocol-Version": "1.1.0" } }, result => {
        result.resume(); result.once("end", () => resolve(result.statusCode!));
      });
      pending.once("error", reject); pending.write(bytes.subarray(0, -1));
    });
    await reading;
    expect((await f.request(base + "vault", owner, "POST", { action: "lock" })).status).toBe(200);
    await new Promise(resolve => setTimeout(resolve, 1100));
    expect((await f.request(base + "vault", owner, "POST", { action: "unlock", passphrase })).status).toBe(200);
    pending!.end(bytes.subarray(-1));
    expect(await response).toBe(withBoundary ? 409 : 400);
    expect(vault.records("unified", "", true)).toMatchObject([{ id: record.id, revision: 1, state: "candidate", text: record.text }]);
    expect(vault.recordHistory("unified", record.id).entries).toHaveLength(1);
  } finally { pending?.destroy(); restore?.(); await f.close(); }
}

it("UPGRADE.T02.463 Owner domain entry rejects missing and stale boundaries independently of HTTP", async () => {
  const db = new Database(":memory:"), vault = new PersonalVault(db);
  try {
    await vault.initialize("public-domain-boundary-fixture"); const expected = captured(vault), record = vault.saveRecord(input());
    for (const boundary of [undefined, { ...expected, restrictionSequence: expected.restrictionSequence + 1 }]) {
      expect(() => vault.saveOwnerRecord(input(), boundary as unknown as PersonalWriteBoundary)).toThrow();
      expect(() => vault.saveOwnerRecord(input(record.source.eventId), boundary as unknown as PersonalWriteBoundary, { id: record.id, revision: 1 })).toThrow();
      expect(() => vault.confirmOwnerRecord("unified", record.id, 1, boundary as unknown as PersonalWriteBoundary)).toThrow();
      expect(() => vault.deleteOwnerRecord("unified", record.id, 1, boundary as unknown as PersonalWriteBoundary)).toThrow();
    }
    expect(vault.records("unified", "", true)).toHaveLength(1); expect(vault.recordHistory("unified", record.id).entries).toHaveLength(1);
  } finally { vault.dispose(); db.close(); }
});

it("UPGRADE.T02.464 current-boundary writes retain revision CAS, atomic audit rollback and source suppression", async () => {
  const db = new Database(":memory:"), vault = new PersonalVault(db);
  try {
    await vault.initialize("public-domain-boundary-positive"); const expected = captured(vault), original = input();
    const record = vault.saveOwnerRecord(original, expected);
    db.exec("CREATE TRIGGER boundary_fail_audit BEFORE INSERT ON personal_audit WHEN NEW.operation='record.owner_confirmed' BEGIN SELECT RAISE(ABORT,'boundary audit rollback'); END");
    expect(() => vault.confirmOwnerRecord("unified", record.id, 1, expected)).toThrow("boundary audit rollback");
    expect(vault.recordHistory("unified", record.id).entries).toHaveLength(1); db.exec("DROP TRIGGER boundary_fail_audit");
    const confirmed = vault.confirmOwnerRecord("unified", record.id, 1, expected); expect(confirmed.revision).toBe(2);
    expect(() => vault.deleteOwnerRecord("unified", record.id, 1, expected)).toThrow("变化");
    vault.deleteOwnerRecord("unified", record.id, 2, expected);
    expect(() => vault.saveOwnerRecord(original, captured(vault))).toThrow("旧来源");
  } finally { vault.dispose(); db.close(); }
});

it("UPGRADE.T02.465 all Owner boundary reads occur inside the business transaction", async () => {
  const db = new Database(":memory:"), vault = new PersonalVault(db);
  try {
    await vault.initialize("public-domain-transaction-check"); const snapshot = captured(vault);
    let checked = 0;
    const expected = { ...snapshot, get nodeId() { expect(db.inTransaction).toBe(true); checked++; return snapshot.nodeId; } };
    const record = vault.saveOwnerRecord(input(), expected);
    vault.confirmOwnerRecord("unified", record.id, 1, expected);
    vault.deleteOwnerRecord("unified", record.id, 2, expected);
    expect(checked).toBeGreaterThanOrEqual(3);
  } finally { vault.dispose(); db.close(); }
});

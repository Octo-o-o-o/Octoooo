import { expect, it } from "vitest";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { executionFixture, fixtureScope, fixtureTime, seedExecution } from "./multi-device-fixture.js";
import { ScopedPayloadEncryption } from "../apps/gateway/src/adapters/scoped-vault.js";
import { PrivateScopedKeyStore } from "../apps/gateway/src/adapters/scoped-key-store.js";
import { ExecutionVaults } from "../apps/gateway/src/modules/execution/application/vaults.js";

it("A29 scoped real key-file rotation preserves old AEAD and another tenant's unlock; revoked membership cannot unlock", async () => {
  const f = await executionFixture(), directory = mkdtempSync(join(tmpdir(), "anyvia-scoped-keys-"));
  try {
    f.raw.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES('tenant-b','authority-a',0)").run(); await seedExecution(f.database, "tenant-b");
    const key = f.keys.acquire({ tenant: "tenant-a", owner: "alice", vault: "private:alice", object: "source", revision: "1" }), file = join(directory, "keys.json"); writeFileSync(file, JSON.stringify([{ ...key, key: key.key.toString("base64") }]), { mode: 0o600 });
    const service = new ExecutionVaults(f.database, new PrivateScopedKeyStore(file, f.keys)), encryption = new ScopedPayloadEncryption(f.keys), scope = { tenant: "tenant-a", owner: "alice", vault: "private:alice", object: "source", revision: "1" }, ciphertext = encryption.seal(scope, { text: "old synthetic value" });
    expect((await service.change(fixtureScope(), "rotate", "1", fixtureTime)).locked).toBe(false); expect(encryption.open(scope, ciphertext)).toEqual({ text: "old synthetic value" });
    await service.change(fixtureScope("tenant-b"), "unlock", "1", fixtureTime); const otherScope = { ...scope, tenant: "tenant-b" }, other = encryption.seal(otherScope, "other tenant");
    await service.change(fixtureScope(), "lock", "2", fixtureTime); expect(() => encryption.open(scope, ciphertext)).toThrow("AUTH_REVOKED"); expect(encryption.open(otherScope, other)).toBe("other tenant");
    await f.database.transact(fixtureScope(), { reads: [{ name: "member", table: "memberships", where: { id: "alice" } }], apply: rows => ({ result: undefined, writes: [{ table: "memberships", expectedRevision: "1", value: { ...rows.get("member")![0]!, revision: "2", status: "revoked" } }] }) }); await expect(service.change(fixtureScope(), "unlock", "3", fixtureTime)).rejects.toMatchObject({ code: "AUTH_REVOKED" });
  } finally { await f.close(); rmSync(directory, { recursive: true, force: true }); }
});

import Database from "better-sqlite3";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { Gateway } from "../src/gateway.js";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";

it.each(["node", "fastify"] as const)("UPGRADE.T01.440 real %s Owner identity survives token replacement and restart without storing a credential-derived identity", async transport => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-owner-identity-"));
  const firstToken = "identity-owner-first-public-fixture", nextToken = "identity-owner-next-public-fixture";
  const config = { host: "127.0.0.1", port: 0, databasePath: join(directory, "state.sqlite"), eventLogPath: join(directory, "events.jsonl"),
    providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: "identity-source-public-fixture", ownerToken: firstToken,
    pairingTtlMs: 60000, maxBodyBytes: 32768, callback: null, ntfy: null };
  let gateway = new Gateway(config, { transport });
  try {
    let { url } = await gateway.start();
    const request = (token: string, body?: unknown) => fetch(url + "/v3/owner/personal/vault", { method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    expect(await (await request(firstToken)).json()).toMatchObject({ nodeId: null, ownerId: null });
    const initialized = await request(firstToken, { action: "initialize", passphrase: "public-owner-identity-recovery" });
    expect(initialized.status).toBe(200); const before = await initialized.json() as { nodeId: string; ownerId: string; vaultGeneration: number };
    expect(before.ownerId).toBe("owner"); expect(before.nodeId).toMatch(/^[a-f0-9-]{36}$/);
    await gateway.stop(); gateway = new Gateway({ ...config, ownerToken: nextToken }, { transport }); ({ url } = await gateway.start());
    expect((await request(firstToken)).status).toBe(401);
    const after = await (await request(nextToken)).json() as typeof before;
    expect(after).toMatchObject({ nodeId: before.nodeId, ownerId: before.ownerId, state: "locked" });
    expect(after.vaultGeneration).toBeGreaterThan(before.vaultGeneration);
    expect((await request(config.sourceToken)).status).toBe(401);
  } finally { await gateway.stop(); rmSync(directory, { recursive: true, force: true }); }
});

it("UPGRADE.T02.441 corrupted persisted owner cannot relabel an unlocked vault or revive its in-memory key", async () => {
  const db = new Database(":memory:"), vault = new PersonalVault(db);
  try {
    await vault.initialize("public-owner-corruption-recovery");
    db.prepare("UPDATE personal_vault SET owner_id=?").run("another-owner");
    expect(() => vault.status()).toThrow("本人身份");
    db.prepare("UPDATE personal_vault SET owner_id='owner'").run();
    expect(vault.status()).toMatchObject({ ownerId: "owner", state: "locked" });
    expect(() => vault.spaces()).toThrow("解锁");
  } finally { db.prepare("UPDATE personal_vault SET owner_id='owner'").run(); vault.dispose(); db.close(); }
});

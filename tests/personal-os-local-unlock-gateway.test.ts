import { request as httpRequest, type ClientRequest } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import type Database from "better-sqlite3";
import { expect, it } from "vitest";
import { OSLocalUnlockService, type OSProvider } from "../apps/gateway/src/adapters/sqlite/personal-os-local-unlock.js";
import type { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";

it.each(["node", "fastify"] as const)("UPGRADE.T02.526 %s real HTTP disconnect invalidates unlock before a late synthetic OS key returns", async transport => {
  const f = await r6Gateway(undefined, { transport });
  let request: ClientRequest | undefined, release: (() => void) | undefined;
  const keys = new Map<string, Buffer>();
  try {
    const runtime = f.gateway as unknown as { personal: PersonalVault; personalLocalUnlock: OSLocalUnlockService };
    const vault = runtime.personal, db = (vault as unknown as { db: Database.Database }).db;
    await vault.initialize("synthetic-http-cancellation-recovery-phrase");
    let entered!: () => void, receivedSignal: AbortSignal | undefined;
    const waiting = new Promise<void>(resolve => { entered = resolve; });
    const provider: OSProvider = {
      id: "macos-data-protection", availability: () => "available",
      store: async (binding, key) => { keys.set(binding.registrationId, Buffer.from(key)); },
      load: async (binding, signal) => {
        receivedSignal = signal; entered();
        await new Promise<void>(resolve => { release = resolve; }); // Deliberately ignores cancellation to test late publication.
        return Buffer.from(keys.get(binding.registrationId)!);
      },
      remove: async () => "retained",
    };
    const service = new OSLocalUnlockService(db, vault, provider, true);
    runtime.personalLocalUnlock = service;
    const nodeId = vault.status().nodeId!;
    await service.enable(0, vault.status().vaultGeneration, nodeId);
    vault.lock(); await delay(1100);
    const body = Buffer.from(JSON.stringify({ action: "use", expectedRevision: 1, expectedVaultGeneration: vault.status().vaultGeneration, expectedNodeId: nodeId }));
    const socketEnded = new Promise<void>((resolve, reject) => {
      request = httpRequest(new URL("/v3/owner/personal/local-unlock", f.url), { method: "POST", headers: {
        Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Content-Length": body.length, "Octoooo-Protocol-Version": "1.1.0",
      } }, response => { response.resume(); reject(new Error(`Unexpected completed unlock response: ${response.statusCode}`)); });
      request.once("error", () => resolve()); request.end(body);
    });
    void socketEnded.catch(() => {});
    await waiting;
    expect(vault.status().state).toBe("unlocking");
    request!.destroy(); await socketEnded;
    await expect.poll(() => receivedSignal?.aborted).toBe(true);
    expect(vault.status().state).toBe("locked");
    release!();
    await expect.poll(() => (service as unknown as { current: AbortController | null }).current).toBeNull();
    expect(vault.status().state).toBe("locked");
    expect(db.prepare("SELECT count(*) n FROM personal_audit WHERE operation='vault.local_unlocked'").get()).toEqual({ n: 0 });
  } finally {
    release?.(); request?.destroy(); await f.close(); for (const key of keys.values()) key.fill(0);
  }
});

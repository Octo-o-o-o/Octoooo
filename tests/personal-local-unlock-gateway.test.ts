import { expect, it } from "vitest";
import { validOwnerHttpContract } from "@anyvia/contracts/owner";
import type { PersonalLocalUnlockStatus, PersonalVaultStatus } from "@anyvia/contracts/types";
import { OwnerClient } from "../apps/web/src/owner/client.js";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";

const api = "/v3/owner/personal/", phrase = "synthetic-local-http-recovery-phrase";
it.each(["node", "fastify"] as const)("UPGRADE.T01.950 %s local-unlock is off by default and never accepts source/device authority", async transport => {
  const f = await r6Gateway(undefined, { transport });
  try {
    const initialized = await f.request(api + "vault", owner, "POST", { action: "initialize", passphrase: phrase });
    const vault = await initialized.json() as PersonalVaultStatus;
    const setting = await (await f.request(api + "local-unlock", owner)).json() as PersonalLocalUnlockStatus;
    expect(validOwnerHttpContract("personal-local-unlock", setting)).toBe(true);
    expect(setting).toMatchObject({ enabled: false, availability: "unavailable", revision: 0 });
    const body = { action: "enable", expectedNodeId: vault.nodeId, expectedRevision: 0, expectedVaultGeneration: vault.vaultGeneration };
    expect((await f.request(api + "local-unlock", owner, "POST", body)).status).toBe(503);
    const device = await f.pair("local-unlock-boundary");
    for (const token of [source, device.token, "wrong-token"]) {
      expect((await f.request(api + "local-unlock", token)).status).toBe(401);
      expect((await f.request(api + "local-unlock", token, "POST", body)).status).toBe(401);
    }
    expect((await f.request(api + "local-unlock", owner, "POST", { ...body, passphrase: phrase })).status).toBe(400);
    expect((await f.request(api + "local-unlock", owner, "POST", { ...body, expectedRevision: "0" })).status).toBe(400);
    expect((await f.request(api + "local-unlock", owner, "POST", { ...body, action: "revoke" })).status).toBe(200);
  } finally { await f.close(); }
});

it.skipIf(process.platform !== "win32").each(["node", "fastify"] as const)("UPGRADE.T02.950 %s real HTTP DPAPI enable/use/revoke and stale revisions", { timeout: 60_000 }, async transport => {
  const f = await r6Gateway(undefined, { transport, personalLocalUnlock: true });
  const client = new OwnerClient(f.url); client.bind(owner);
  const status = () => client.request<PersonalVaultStatus>(api + "vault");
  const settings = () => client.request<PersonalLocalUnlockStatus>(api + "local-unlock");
  let expectedNodeId: string;
  const change = (action: string, revision: number, generation: number) => client.request<PersonalLocalUnlockStatus>(api + "local-unlock", {
    method: "POST", body: JSON.stringify({ action, expectedNodeId, expectedRevision: revision, expectedVaultGeneration: generation }),
  });
  try {
    await client.request(api + "vault", { method: "POST", body: JSON.stringify({ action: "initialize", passphrase: phrase }) });
    const first = await status(); expectedNodeId = first.nodeId!;
    expect(await settings()).toMatchObject({ availability: "available", enabled: false });
    const enabled = await change("enable", 0, first.vaultGeneration);
    expect(enabled).toMatchObject({ enabled: true, revision: 1, location: "gateway-node", requiresExplicitAction: true });
    expect(validOwnerHttpContract("personal-local-unlock", enabled)).toBe(true);
    await expect(change("revoke", 0, first.vaultGeneration)).rejects.toThrow("变化");
    await client.request(api + "vault", { method: "POST", body: JSON.stringify({ action: "lock" }) });
    const locked = await status();
    await expect(change("use", 1, first.vaultGeneration)).rejects.toThrow("变化");
    // Initialization and a subsequent real unlock share the production throttle.
    await new Promise(resolve => setTimeout(resolve, 1100));
    expect(await change("use", 1, locked.vaultGeneration)).toMatchObject({ enabled: true, revision: 1 });
    expect((await status()).state).toBe("unlocked");
    const revoked = await change("revoke", 1, (await status()).vaultGeneration);
    expect(revoked).toMatchObject({ enabled: false, revision: 2, materialRetained: false });
    expect((await status()).state).toBe("locked");
    await expect(change("use", 2, (await status()).vaultGeneration)).rejects.toThrow("未启用");
    expect(await settings()).toEqual(revoked);
  } finally { client.bind(""); await f.close(); }
});

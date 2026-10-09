import { randomUUID } from "node:crypto";
import { request as httpRequest, type IncomingMessage, type ClientRequest } from "node:http";
import { expect, it, vi } from "vitest";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";

it.each(["node", "fastify"] as const)("UPGRADE.T03.427 real %s rejects missing, malformed and stale Case boundaries without changing history", async transport => {
  const f = await r6Gateway(undefined, { transport }), base = "/v3/owner/personal/";
  try {
    expect((await f.request(base + "vault", owner, "POST", { action: "initialize", passphrase: "public-case-invalid-boundaries" })).status).toBe(200);
    const { nodeId, authorityEpoch, vaultGeneration, restrictionSequence } = await (await f.request(base + "vault", owner)).json();
    const expected = { nodeId, authorityEpoch, vaultGeneration, restrictionSequence };
    const input = { clientId: randomUUID(), spaceId: "unified", rawStatement: "Unchanged original", expectations: [], hardConstraints: [] };
    const created = await f.request(base + "cases", owner, "POST", { ...input, expected });
    expect(created.status).toBe(200); const c = await created.json() as { id: string };
    const invalid: [unknown, number][] = [[undefined, 400], [null, 400], [{ ...expected, extra: true }, 400],
      [{ ...expected, vaultGeneration: -1 }, 400], [{ ...expected, authorityEpoch: 1.5 }, 400],
      [{ ...expected, nodeId: "another-node" }, 409], [{ ...expected, authorityEpoch: authorityEpoch + 1 }, 409],
      [{ ...expected, vaultGeneration: vaultGeneration + 1 }, 409], [{ ...expected, restrictionSequence: restrictionSequence + 1 }, 409]];
    for (const [boundary, status] of invalid) {
      expect((await f.request(base + "cases", owner, "POST", { ...input, clientId: randomUUID(), expected: boundary })).status).toBe(status);
      for (const action of ["amend", "pause", "takeover", "resume", "delete"]) {
        const body = { expected: boundary, action, spaceId: "unified", id: c.id, revision: 1,
          ...(action === "amend" ? { input: { statement: "Must not commit", expectations: [], hardConstraints: [] } } : action === "delete" ? {} : { reason: "Must not commit" }) };
        expect((await f.request(base + "case-actions", owner, "POST", body)).status).toBe(status);
      }
    }
    expect(await (await f.request(base + `cases?spaceId=unified&id=${c.id}`, owner)).json()).toMatchObject({ revision: 1, state: "open", rawStatement: input.rawStatement });
    const history = await (await f.request(base + `case-history?spaceId=unified&id=${c.id}`, owner)).json() as { entries: unknown[] };
    expect(history.entries).toHaveLength(1);
    expect(await (await f.request(base + "cases?spaceId=unified", owner)).json()).toMatchObject({ cases: [{ id: c.id }] });
  } finally { await f.close(); }
});

it.each(["node", "fastify"] as const)("UPGRADE.T03.425 real %s delayed Case body cannot cross lock and unlock", async transport => {
  const f = await r6Gateway(undefined, { transport }), base = "/v3/owner/personal/";
  let pending: ClientRequest | undefined, restore: (() => void) | undefined;
  try {
    const phrase = "public-case-boundary-recovery";
    expect((await f.request(base + "vault", owner, "POST", { action: "initialize", passphrase: phrase })).status).toBe(200);
    const {nodeId,authorityEpoch,vaultGeneration,restrictionSequence} = await (await f.request(base + "vault", owner)).json();
    const expected = {nodeId,authorityEpoch,vaultGeneration,restrictionSequence};
    let entered!: () => void;
    const reading = new Promise<void>(done => { entered = done; });
    const protocol = (f.gateway as unknown as { protocol: { readJson(request: IncomingMessage, max?: number): Promise<unknown> } }).protocol;
    const original = protocol.readJson;
    const spy = vi.spyOn(protocol, "readJson").mockImplementation(function (request, max) {
      if (request.url === base + "cases") entered();
      return original.call(protocol, request, max);
    });
    restore = () => spy.mockRestore();
    const bytes = Buffer.from(JSON.stringify({ expected, clientId: randomUUID(), spaceId: "unified", rawStatement: "Late old request", expectations: [], hardConstraints: [] }));
    const response = new Promise<number>((done, reject) => {
      pending = httpRequest(new URL(base + "cases", f.url), { method: "POST", headers: {
        Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Content-Length": bytes.length, "Octoooo-Protocol-Version": "1.1.0",
      } }, result => { result.resume(); result.once("end", () => done(result.statusCode!)); });
      pending.once("error", reject); pending.write(bytes.subarray(0, -1));
    });
    await reading;
    expect((await f.request(base + "vault", owner, "POST", { action: "lock" })).status).toBe(200);
    await new Promise(done => setTimeout(done, 1100));
    expect((await f.request(base + "vault", owner, "POST", { action: "unlock", passphrase: phrase })).status).toBe(200);
    pending!.end(bytes.subarray(-1));
    expect(await response).toBe(409);
    expect(await (await f.request(base + "cases?spaceId=unified", owner)).json()).toMatchObject({ cases: [] });
  } finally { pending?.destroy(); restore?.(); await f.close(); }
});

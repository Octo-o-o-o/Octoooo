import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type Database from "better-sqlite3";
import { request as httpRequest, type ClientRequest, type IncomingMessage } from "node:http";
import { expect, it, vi } from "vitest";
import type { PersonalWriteBoundary } from "@anyvia/contracts/types";
import type { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import type { PersonalAttachments } from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";
import { type PersonalDispatch, dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { OwnerClient } from "../apps/web/src/owner/client.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";

const base = "/v3/owner/personal/", phrase = "public-owner-boundary-fixture";
const runtime = (f: Awaited<ReturnType<typeof r6Gateway>>) => f.gateway as unknown as { personal: PersonalVault; personalAttachments: PersonalAttachments };
const snapshot = (vault: PersonalVault): PersonalWriteBoundary => {
  const s = vault.status(); return { nodeId: s.nodeId!, authorityEpoch: s.authorityEpoch, vaultGeneration: s.vaultGeneration, restrictionSequence: s.restrictionSequence };
};
const attachment = () => ({ spaceId: "unified", fileName: "public.bin", mimeType: "application/octet-stream", byteLength: 1, uploadId: randomUUID() });
async function initialize(f: Awaited<ReturnType<typeof r6Gateway>>) {
  expect((await f.request(base + "vault", owner, "POST", { action: "initialize", passphrase: phrase })).status).toBe(200);
  await delay(1100); // Respect the real unlock throttle; never disable it for the race fixture.
}

for (const transport of ["node", "fastify"] as const) {
  for (const route of ["spaces", "attachments"] as const) for (const supplied of [false, true]) {
    it(`UPGRADE.T02.466 ${transport} slow ${route} original body boundary supplied=${supplied}`, async () => {
      const f = await r6Gateway(undefined, { transport }); let pending: ClientRequest | undefined; let restore: (() => void) | undefined;
      try {
        await initialize(f); const { personal: vault, personalAttachments: attachments } = runtime(f), expected = snapshot(vault);
        const path = base + route, body = route === "spaces" ? { name: "Late forbidden space" } : attachment();
        const bytes = Buffer.from(JSON.stringify({ ...body, ...(supplied ? { expected } : {}) }));
        const protocol = (f.gateway as unknown as { protocol: { readJson(request: IncomingMessage, max?: number): Promise<unknown> } }).protocol;
        let entered!: () => void; const reading = new Promise<void>(resolve => { entered = resolve; }), original = protocol.readJson;
        const spy = vi.spyOn(protocol, "readJson").mockImplementation(function (request, max) { if (request.url === path) entered(); return original.call(protocol, request, max); });
        restore = () => spy.mockRestore();
        const response = new Promise<number>((resolve, reject) => {
          pending = httpRequest(new URL(path, f.url), { method: "POST", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Content-Length": bytes.length, "Octoooo-Protocol-Version": "1.1.0" } }, result => { result.resume(); result.once("end", () => resolve(result.statusCode!)); });
          pending.once("error", reject); pending.write(bytes.subarray(0, -1));
        });
        void response.catch(() => {}); // Cleanup may close an outstanding socket after an earlier assertion; retain rejection for await below.
        await reading; vault.lock(); await vault.unlock(phrase); pending!.end(bytes.subarray(-1));
        expect(await response).toBe(supplied ? 409 : 400);
        expect(vault.spaces().some(s => s.name === "Late forbidden space")).toBe(false);
        expect(attachments.list("unified").attachments).toHaveLength(0);
      } finally { pending?.destroy(); restore?.(); await f.close(); }
    });
  }
  it(`UPGRADE.T02.467 ${transport} attachment PUT cannot refresh an old upload session with a new header`, async () => {
    const f = await r6Gateway(undefined, { transport });
    try {
      await initialize(f); const { personal: vault, personalAttachments: service } = runtime(f);
      const session = service.prepareUpload(attachment()); vault.lock(); await vault.unlock(phrase);
      const response = await fetch(`${f.url}${base}attachment-content?spaceId=unified&id=${session.id}&revision=1`, { method: "PUT", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "Octoooo-Protocol-Version": "1.1.0", "X-Anyvia-Personal-Boundary": JSON.stringify(snapshot(vault)) }, body: new Uint8Array([7]) });
      expect(response.status).toBe(409); await response.arrayBuffer();
      expect(service.list("unified").attachments[0]?.state).toBe("pending");
    } finally { await f.close(); }
  });
  it(`UPGRADE.T02.468 ${transport} PUT missing/malformed/stale header rejected, current bound upload succeeds`, async () => {
    const f = await r6Gateway(undefined, { transport });
    try {
      await initialize(f); const { personal: vault, personalAttachments: service } = runtime(f), expected = snapshot(vault), session = service.prepareUpload(attachment());
      const url = `${f.url}${base}attachment-content?spaceId=unified&id=${session.id}&revision=1`;
      for (const [header, code] of [[undefined, 400], ["not-json", 400], ["x".repeat(1025), 400], [JSON.stringify({ ...expected, extra: 1 }), 400], [JSON.stringify({ ...expected, nodeId: "foreign" }), 409]] as const) {
        const result = await fetch(url, { method: "PUT", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "Octoooo-Protocol-Version": "1.1.0", ...(header === undefined ? {} : { "X-Anyvia-Personal-Boundary": header }) }, body: new Uint8Array([7]) });
        expect(result.status).toBe(code); await result.arrayBuffer();
      }
      const result = await fetch(url, { method: "PUT", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "Octoooo-Protocol-Version": "1.1.0", "X-Anyvia-Personal-Boundary": JSON.stringify(expected) }, body: new Uint8Array([7]) });
      expect(result.status).toBe(200); await result.arrayBuffer(); expect(service.list("unified").attachments[0]?.state).toBe("ready");
    } finally { await f.close(); }
  });
  it(`UPGRADE.T02.469 ${transport} local unlock binds intended node before unavailable provider or locked checks`, async () => {
    const f = await r6Gateway(undefined, { transport });
    try {
      await initialize(f); const { personal: vault } = runtime(f); vault.lock();
      for (const action of ["enable", "use", "revoke"]) {
        const body = { action, expectedRevision: 0, expectedVaultGeneration: vault.status().vaultGeneration };
        expect((await f.request(base + "local-unlock", owner, "POST", body)).status).toBe(400);
        expect((await f.request(base + "local-unlock", owner, "POST", { ...body, expectedNodeId: "foreign-node" })).status).toBe(409);
      }
      expect((await f.request(base + "local-unlock", owner, "POST", { action: "revoke", expectedRevision: 0, expectedVaultGeneration: vault.status().vaultGeneration, expectedNodeId: vault.status().nodeId })).status).toBe(200);
      expect(vault.status().state).toBe("locked");
    } finally { await f.close(); }
  });
  it(`UPGRADE.T02.482 ${transport} real OwnerClient PUT and boundary CORS allowlist`, async () => {
    const origin = "https://owner-boundary.example", f = await r6Gateway(undefined, { transport, allowedOrigins: [origin] });
    try {
      await initialize(f); const { personal: vault, personalAttachments: service } = runtime(f), session = service.prepareUpload(attachment());
      const path = `${base}attachment-content?spaceId=unified&id=${session.id}&revision=1`;
      const preflight = await fetch(f.url + path, { method: "OPTIONS", headers: { Origin: origin, "Access-Control-Request-Method": "PUT", "Access-Control-Request-Headers": "authorization,content-type,x-anyvia-personal-boundary" } });
      expect(preflight.status).toBe(204); expect(preflight.headers.get("access-control-allow-headers")?.toLowerCase()).toContain("x-anyvia-personal-boundary");
      const client = new OwnerClient(f.url); client.bind(owner);
      const result = await client.request<{ state: string }>(path, { method: "PUT", body: new Uint8Array([7]), headers: { "X-Anyvia-Personal-Boundary": JSON.stringify(snapshot(vault)), Authorization: "Bearer not-authorized" } });
      expect(result.state).toBe("ready");
    } finally { await f.close(); }
  });
  it(`UPGRADE.T02.483 ${transport} dispatch JSON requires original boundary without changing budget`, async () => {
    const f = await r6Gateway(undefined, { transport });
    try {
      await initialize(f); const { personal: vault } = runtime(f), service = (f.gateway as unknown as { personalDispatch: PersonalDispatch }).personalDispatch;
      const payload = { instruction: "public synthetic instruction" }, expected = snapshot(vault), expiresAt = Date.now() + 60000;
      const grantInput = { hostId: "public-host", connectionId: "public-connection", sessionId: "public-session", nativeRequestId: "public-request", spaceId: "unified", purpose: "reply", recordIds: [], parameterDigest: dispatchEffectDigest(payload), expiresAt, maxCalls: 1, maxCostMicros: 1, costUnit: "synthetic" };
      const grant = service.createGrant(grantInput), intent = { id: randomUUID(), grantId: grant.id, grantRevision: grant.revision, hostId: grantInput.hostId, connectionId: grantInput.connectionId, sessionId: grantInput.sessionId, nativeRequestId: grantInput.nativeRequestId, recordRevisions: {}, expiresAt, maxCostMicros: 1, payload };
      const dispatch = service.enqueue(intent), before = service.inspectBudget(grant.id);
      for (const [boundary, code] of [[undefined, 400], [{ ...expected, nodeId: "foreign" }, 409]] as const) {
        for (const [path, body] of [["dispatch-grants", { action: "create", grant: grantInput }], ["dispatch-grants", { action: "revoke", id: grant.id, revision: grant.revision }], ["dispatches", { action: "enqueue", intent: { ...intent, id: randomUUID() } }], ["dispatches", { action: "cancel", id: dispatch.id, revision: dispatch.revision }]] as const)
          expect((await f.request(base + path, owner, "POST", { ...body, expected: boundary })).status).toBe(code);
      }
      expect(service.inspectBudget(grant.id)).toEqual(before); expect(service.inspect(dispatch.id).state).toBe("pending");
      expect((await f.request(base + "dispatches", owner, "POST", { action: "cancel", id: dispatch.id, revision: dispatch.revision, expected })).status).toBe(200);
      expect((await f.request(base + "dispatch-grants", owner, "POST", { action: "revoke", id: grant.id, revision: grant.revision, expected })).status).toBe(200);
      const current = snapshot(vault), created = await f.request(base + "dispatch-grants", owner, "POST", { action: "create", grant: grantInput, expected: current });
      expect(created.status).toBe(201); const next = await created.json() as { id: string; revision: number };
      expect((await f.request(base + "dispatches", owner, "POST", { action: "enqueue", intent: { ...intent, id: randomUUID(), grantId: next.id, grantRevision: next.revision }, expected: current })).status).toBe(202);
    } finally { await f.close(); }
  });
}

it("UPGRADE.T02.480 attachment Owner claim and final commit validate original request inside each business transaction", async () => {
  const f = await r6Gateway();
  try {
    await initialize(f); const { personal: vault, personalAttachments: service } = runtime(f);
    const session = service.prepareUpload(attachment()), frozen = snapshot(vault), db = (vault as unknown as { db: { inTransaction: boolean } }).db;
    let checked = 0; const expected = { ...frozen, get nodeId() { expect(db.inTransaction).toBe(true); checked++; return frozen.nodeId; } };
    const result = await service.uploadOwner("unified", session.id, 1, (async function* () { yield new Uint8Array([1]); })(), expected);
    expect(result.state).toBe("ready"); expect(checked).toBeGreaterThanOrEqual(3);
  } finally { await f.close(); }
});

it("UPGRADE.T02.481 upload stream cannot finish after locked/unlocked generation changes", async () => {
  const f = await r6Gateway();
  try {
    await initialize(f); const { personal: vault, personalAttachments: service } = runtime(f);
    const session = service.prepareUpload(attachment()), expected = snapshot(vault);
    let unlocking: ReturnType<PersonalVault["unlock"]> | undefined;
    await expect(service.uploadOwner("unified", session.id, 1, (async function* () { vault.lock(); unlocking = vault.unlock(phrase); await unlocking; yield new Uint8Array([1]); })(), expected)).rejects.toThrow();
    expect(unlocking).toBeDefined(); await unlocking;
    expect(vault.status().vaultGeneration).toBeGreaterThan(expected.vaultGeneration);
    expect(service.list("unified").attachments[0]?.state).toBe("pending");
  } finally { await f.close(); }
});

it("UPGRADE.T02.484 legacy pending encrypted metadata without boundary cannot be upgraded by a fresh request", async () => {
  const f = await r6Gateway();
  try {
    await initialize(f); const { personal: vault, personalAttachments: service } = runtime(f), input = attachment(), session = service.prepareUpload(input);
    const metadata = vault.attachmentRead<Record<string, unknown>>(session.id, "unified"); delete metadata.uploadBoundary;
    const db = (vault as unknown as { db: Database.Database }).db;
    vault.withObservedTime(() => db.transaction(() => vault.attachmentWrite(session.id, "unified", 1, metadata)).immediate());
    expect(service.list("unified").attachments[0]?.id).toBe(session.id);
    expect(() => service.prepareUpload(input)).toThrow("失效");
    await expect(service.uploadOwner("unified", session.id, 1, (async function* () { yield new Uint8Array([1]); })(), snapshot(vault))).rejects.toThrow("失效");
    expect(vault.attachmentRead<Record<string, unknown>>(session.id, "unified")).not.toHaveProperty("uploadBoundary");
  } finally { await f.close(); }
});

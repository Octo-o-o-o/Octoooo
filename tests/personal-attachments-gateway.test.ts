import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { expect, it, vi } from "vitest";
import { validOwnerHttpContract } from "@anyvia/contracts/owner";
import type { PersonalAttachment, PersonalAttachmentList, PersonalAttachmentLinks, PersonalRecord } from "@anyvia/contracts/types";
import { owner, source, r6Gateway } from "./helpers/r6-gateway.js";
import { OwnerClient } from "../apps/web/src/owner/client.js";
import { PersonalAttachments } from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";

it.each(["node", "fastify"] as const)("UPGRADE.T02.900 %s streams authentic attachments through the Owner boundary", { timeout: 60_000 }, async transport => {
  const f = await r6Gateway(undefined, { transport }), api = "/v3/owner/personal/";
  const bytes = randomBytes(1024 * 1024 + 117), uploadId = randomUUID();
  const input = { spaceId: "unified", fileName: "中文原件.bin", mimeType: "application/octet-stream", byteLength: bytes.length, uploadId };
  const prepare = () => f.request(api + "attachments", owner, "POST", { ...input, expected: fixtureBoundary(f) });
  const location = (item: PersonalAttachment) => api + "attachment-content?" + new URLSearchParams({ spaceId: item.spaceId, id: item.id, revision: String(item.revision) });
  const raw = (path: string, token: string, body?: Buffer) => fetch(f.url + path, { method: body ? "PUT" : "GET", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "X-Anyvia-Personal-Boundary": JSON.stringify(fixtureBoundary(f)), "Octoooo-Protocol-Version": "1.1.0" }, ...(body ? { body: new Uint8Array(body) } : {}) });
  try {
    expect((await prepare()).status).toBe(423);
    expect((await f.request(api + "vault", owner, "POST", { action: "initialize", passphrase: "attachment-http-recovery-phrase" })).status).toBe(200);
    const response = await prepare(); expect(response.status).toBe(201);
    const pending = await response.json() as PersonalAttachment;
    expect(validOwnerHttpContract("personal-attachment", pending)).toBe(true); expect(pending.state).toBe("pending");
    expect((await raw(location(pending), source, bytes)).status).toBe(401);
    const uploaded = await raw(location(pending), owner, bytes); expect(uploaded.status).toBe(200);
    const ready = await uploaded.json() as PersonalAttachment;
    expect(validOwnerHttpContract("personal-attachment", ready)).toBe(true);
    expect(ready).toMatchObject({ id: pending.id, state: "ready", sha256: createHash("sha256").update(bytes).digest("hex") });
    // A lost upload ACK is reconciled by the same intent, never by overwriting the committed file.
    expect(await (await prepare()).json()).toEqual(ready);
    expect((await raw(location(ready), owner, bytes)).status).toBe(409);
    expect((await f.request(api + "attachments", owner, "POST", { expected: fixtureBoundary(f),  ...input, fileName: "changed.bin" })).status).toBe(409);
    const downloaded = await raw(location(ready), owner);
    expect(downloaded.status).toBe(200); expect(downloaded.headers.get("cache-control")).toContain("no-store");
    expect(downloaded.headers.get("content-disposition")).toContain("attachment;");
    expect(downloaded.headers.get("x-content-type-options")).toBe("nosniff");
    expect(downloaded.headers.get("content-length")).toBe(String(bytes.length));
    expect(Buffer.from(await downloaded.arrayBuffer())).toEqual(bytes);
    const client = new OwnerClient(f.url); client.bind(owner);
    const oldIdentityStream = await client.downloadAttachment(location(ready), { signal: new AbortController().signal });
    client.bind("");
    // Even the first unread chunk must not survive an Owner identity change.
    await expect(oldIdentityStream.body!.getReader().read()).rejects.toThrow();
    const listed = await (await f.request(api + "attachments?spaceId=unified", owner)).json() as PersonalAttachmentList;
    expect(validOwnerHttpContract("personal-attachments", listed)).toBe(true); expect(listed.attachments.map(a => a.id)).toEqual([ready.id]);
    expect((await raw(location(ready).replace("spaceId=unified", "spaceId=not-owned"), owner)).status).toBe(404);
    const recordInput = { spaceId: "unified", kind: "fact", semanticKey: "原始凭证", text: "附件保留原始材料", purposes: ["delivery"], validUntil: null, caseId: null,
      source: { namespace: "attachments-http", eventId: "linked-record", revision: 1, actor: "owner", derivedFrom: [] } };
    const record = await (await f.request(api + "records", owner, "POST", { expected: fixtureBoundary(f),  record: recordInput })).json() as PersonalRecord;
    const linkBody = { action: "link", spaceId: "unified", id: ready.id, revision: ready.revision, recordId: record.id, recordRevision: record.revision };
    const linksPath = api + "attachment-links?" + new URLSearchParams({ spaceId: "unified", id: ready.id, revision: String(ready.revision) });
    expect((await f.request(linksPath, source)).status).toBe(401);
    expect((await f.request(api + "attachment-links", source, "POST", { ...linkBody, expected: fixtureBoundary(f) })).status).toBe(401);
    const linked = await f.request(api + "attachment-links", owner, "POST", { ...linkBody, expected: fixtureBoundary(f) });
    expect(linked.status).toBe(200);
    const links = await linked.json() as PersonalAttachmentLinks;
    expect(validOwnerHttpContract("personal-attachment-links", links)).toBe(true);
    expect(links.links).toEqual([{ recordId: record.id, recordRevision: record.revision, semanticKey: record.semanticKey, kind: record.kind, state: record.state }]);
    expect(await (await f.request(linksPath, owner)).json()).toEqual(links);
    expect((await f.request(api + "attachment-links", owner, "POST", { expected: fixtureBoundary(f),  ...linkBody, recordRevision: record.revision + 1 })).status).toBe(409);
    expect((await f.request(api + "attachment-links", owner, "POST", { expected: fixtureBoundary(f),  ...linkBody, recordRevision: "1" })).status).toBe(400);
    expect((await f.request(linksPath + "&limit=51", owner)).status).toBe(400);
    const edited = await (await f.request(api + "records", owner, "POST", { expected: fixtureBoundary(f),  record: { ...recordInput, text: "已更正凭证说明", semanticKey: "当前凭证标题" }, edit: { id: record.id, revision: record.revision } })).json() as PersonalRecord;
    expect((await f.request(api + "attachment-links", owner, "POST", { expected: fixtureBoundary(f),  ...linkBody, action: "unlink" })).status).toBe(409);
    const currentLinks = await (await f.request(linksPath, owner)).json() as PersonalAttachmentLinks;
    expect(currentLinks.links[0]).toMatchObject({ recordRevision: edited.revision, semanticKey: "当前凭证标题" });
    const unlinked = await f.request(api + "attachment-links", owner, "POST", { expected: fixtureBoundary(f),  ...linkBody, action: "unlink", recordRevision: edited.revision });
    expect(unlinked.status).toBe(200); expect((await unlinked.json() as PersonalAttachmentLinks).links).toEqual([]);
    const independent = await raw(location(ready), owner); expect(independent.status).toBe(200); expect(Buffer.from(await independent.arrayBuffer())).toEqual(bytes);
    expect((await f.request(api + "record-actions", owner, "POST", { expected: fixtureBoundary(f),  action: "delete", spaceId: "unified", id: edited.id, revision: edited.revision })).status).toBe(200);
    const retained = await raw(location(ready), owner); expect(retained.status).toBe(200); await retained.body!.cancel();
    const deleted = await f.request(api + "attachment-actions", owner, "POST", { expected: fixtureBoundary(f),  action: "delete", spaceId: ready.spaceId, id: ready.id, revision: ready.revision });
    expect(deleted.status).toBe(200); expect(validOwnerHttpContract("personal-attachment-deletion", await deleted.json())).toBe(true);
    expect((await raw(location(ready), owner)).status).toBe(404);
    expect((await f.request(api + "vault", owner, "POST", { action: "lock" })).status).toBe(200);
    expect((await f.request(api + "attachments?spaceId=unified", owner)).status).toBe(423);
  } finally { await f.close(); }
});

it("UPGRADE.T02.901 rejects malformed and truncated attachment uploads without publishing a ready file", { timeout: 30_000 }, async () => {
  const f = await r6Gateway(), api = "/v3/owner/personal/";
  try {
    await f.request(api + "vault", owner, "POST", { action: "initialize", passphrase: "attachment-fault-recovery-phrase" });
    const input = { spaceId: "unified", fileName: "source.txt", mimeType: "text/plain", byteLength: 100, uploadId: randomUUID() };
    for (const patch of [{ fileName: "../outside.txt" }, { fileName: "bad\r\nname" }, { mimeType: "text/html\r\nx: y" }, { byteLength: 1073741825 }]) {
      expect((await f.request(api + "attachments", owner, "POST", { expected: fixtureBoundary(f),  ...input, ...patch })).status).toBeGreaterThanOrEqual(400);
    }
    const prepared = await f.request(api + "attachments", owner, "POST", { ...input, expected: fixtureBoundary(f) }), pending = await prepared.json() as PersonalAttachment;
    expect(prepared.status).toBe(201);
    const path = api + "attachment-content?" + new URLSearchParams({ spaceId: "unified", id: pending.id, revision: "1" });
    expect((await f.request(path, owner, "PUT", { pretending: "binary" })).status).toBe(415);
    const short = await fetch(f.url + path, { method: "PUT", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "X-Anyvia-Personal-Boundary": JSON.stringify(fixtureBoundary(f)) }, body: new Uint8Array([1, 2, 3]) });
    expect(short.status).toBeGreaterThanOrEqual(400); expect(short.status).toBeLessThan(500);
    const list = await (await f.request(api + "attachments?spaceId=unified", owner)).json() as PersonalAttachmentList;
    expect(list.attachments).toHaveLength(1); expect(list.attachments[0]?.state).toBe("pending");
    expect((await f.request(path, owner)).status).toBe(409);
  } finally { await f.close(); }
});

it.each(["node", "fastify"] as const)("UPGRADE.T02.903 %s closes a stalled upload socket after delivering the lock rejection", { timeout: 30_000 }, async transport => {
  const f = await r6Gateway(undefined, { transport }), api = "/v3/owner/personal/";
  const upload = vi.spyOn(PersonalAttachments.prototype, "upload");
  let request: ReturnType<typeof httpRequest> | undefined;
  try {
    await f.request(api + "vault", owner, "POST", { action: "initialize", passphrase: "attachment-stalled-stream-phrase" });
    const pending = await (await f.request(api + "attachments", owner, "POST", { expected: fixtureBoundary(f),  spaceId: "unified", fileName: "stalled.bin", mimeType: "application/octet-stream", byteLength: 1024, uploadId: randomUUID() })).json() as PersonalAttachment;
    const path = api + "attachment-content?" + new URLSearchParams({ spaceId: "unified", id: pending.id, revision: "1" });
    const response = new Promise<{ status: number; connection: string | undefined }>((resolve, reject) => {
      request = httpRequest(f.url + path, { method: "PUT", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "X-Anyvia-Personal-Boundary": JSON.stringify(fixtureBoundary(f)), "Content-Length": "1024" } }, result => {
        result.on("error", reject); result.resume();
        result.on("end", () => resolve({ status: result.statusCode!, connection: result.headers.connection }));
      });
      request.on("error", reject);
    });
    const closed = new Promise<void>(resolve => request!.once("close", resolve));
    // Leave the body unfinished: the server must stop the source itself.
    request!.write(Buffer.from([1]));
    await expect.poll(() => (upload.mock.contexts[0] as PersonalAttachments | undefined)?.diagnostics().uploads).toBe(1);
    expect((await f.request(api + "vault", owner, "POST", { action: "lock" })).status).toBe(200);
    expect(await response).toMatchObject({ status: 409 });
    await closed; expect(request!.destroyed).toBe(true);
    expect((upload.mock.contexts[0] as PersonalAttachments).diagnostics().uploads).toBe(0);
    await expect.poll(async () => (await f.request(api + "vault", owner, "POST", { action: "unlock", passphrase: "attachment-stalled-stream-phrase" })).status,
      { interval: 1000, timeout: 5000 }).toBe(200);
    const listed = await (await f.request(api + "attachments?spaceId=unified", owner)).json() as PersonalAttachmentList;
    expect(listed.attachments).toMatchObject([{ id: pending.id, state: "pending" }]);
  } finally { request?.destroy(); upload.mockRestore(); await f.close(); }
});

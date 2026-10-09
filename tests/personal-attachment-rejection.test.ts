import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { request as httpRequest } from "node:http";
import { randomUUID } from "node:crypto";
import { setImmediate as yieldImmediate } from "node:timers/promises";
import { expect, it, vi } from "vitest";
import type { PersonalAttachment } from "@anyvia/contracts/types";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";
import { PersonalAttachments } from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";

it.each([["node", false], ["fastify", false], ["node", true], ["fastify", true]] as const)("UPGRADE.T02.954 %s third rejection remains visible and bounded (stalled=%s)", { timeout: 30_000 }, async (transport, stalled) => {
  const f = await r6Gateway(undefined, { transport }), api = "/v3/owner/personal/", spy = vi.spyOn(PersonalAttachments.prototype, "upload");
  const controllers = [new AbortController(), new AbortController()]; let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; }); const held: Promise<unknown>[] = [];
  try {
    await f.request(api + "vault", owner, "POST", { action: "initialize", passphrase: "synthetic-third-stream-recovery" });
    const items: PersonalAttachment[] = [];
    for (let i = 0; i < 3; i++) items.push(await (await f.request(api + "attachments", owner, "POST", { expected: fixtureBoundary(f),  spaceId: "unified", fileName: `${i}.bin`, mimeType: "application/octet-stream", byteLength: 131072, uploadId: randomUUID() })).json() as PersonalAttachment);
    const raw = (item: PersonalAttachment, body: AsyncIterable<Buffer>, signal?: AbortSignal) => fetch(f.url + api + "attachment-content?" + new URLSearchParams({ spaceId: item.spaceId, id: item.id, revision: "1" }), {
      method: "PUT", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "X-Anyvia-Personal-Boundary": JSON.stringify(fixtureBoundary(f)) }, body: body as unknown as BodyInit, duplex: "half", signal,
    } as RequestInit & { duplex: "half" });
    for (let i = 0; i < 2; i++) held.push(raw(items[i]!, (async function* () { yield Buffer.alloc(65536); await gate; yield Buffer.alloc(65536); })(), controllers[i]!.signal).then(r => r.arrayBuffer()).catch(() => undefined));
    await expect.poll(() => (spy.mock.contexts[0] as PersonalAttachments | undefined)?.diagnostics().uploads).toBe(2);
    if (!stalled) {
      const response = await raw(items[2]!, (async function* () { yield Buffer.alloc(65536); await yieldImmediate(); yield Buffer.alloc(65536); })());
      expect(response.status).toBe(429); expect(await response.json()).toHaveProperty("error");
    } else {
      const item = items[2]!;
      const request = httpRequest(f.url + api + "attachment-content?" + new URLSearchParams({ spaceId: item.spaceId, id: item.id, revision: "1" }), {
        method: "PUT", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "X-Anyvia-Personal-Boundary": JSON.stringify(fixtureBoundary(f)), "Content-Length": "131072" },
      });
      try {
        const result = new Promise<number>((resolve, reject) => { request.on("error", reject); request.on("response", response => { response.on("error", reject); response.resume(); response.on("end", () => resolve(response.statusCode!)); }); });
        const closed = new Promise<void>(resolve => request.once("close", resolve));
        request.write(Buffer.alloc(1)); expect(await result).toBe(429);
        await Promise.race([closed, new Promise((_, reject) => { const timeout = setTimeout(() => reject(new Error("Rejected stalled request retained socket")), 5000); timeout.unref(); })]);
        expect(request.destroyed).toBe(true);
      } finally { request.destroy(); }
    }
    expect((spy.mock.contexts[0] as PersonalAttachments).diagnostics().uploads).toBe(2);
  } finally { controllers.forEach(c => c.abort()); release(); await Promise.allSettled(held); spy.mockRestore(); await f.close(); }
});

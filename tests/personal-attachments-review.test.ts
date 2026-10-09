import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import Database from "better-sqlite3";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { expect, it, vi } from "vitest";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalAttachments, attachmentBackupManifest } from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";
import { releaseAttachmentPinAndCollect } from "../apps/gateway/src/adapters/sqlite/personal-attachment-gc.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";
import * as privateFs from "../apps/gateway/src/private-fs.js";

it("UPGRADE.T02.941 lock releases held old download slots without requiring an untrusted consumer to pull again", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-attachment-review-"));
  const db = new Database(join(directory, "vault.sqlite"));
  let time = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => time);
  const service = new PersonalAttachments(db, vault, join(directory, "attachments"));
  const held: AsyncIterator<Buffer>[] = [];
  try {
    await vault.initialize("independent-review-recovery-phrase");
    const size = 3 * 1024 * 1024;
    const pending = service.prepareUpload({ spaceId: "unified", fileName: "fixture.bin", mimeType: "application/octet-stream", byteLength: size, uploadId: "held-download" });
    await service.upload("unified", pending.id, 1, (async function* () {
      for (let count = 0; count < 48; count++) yield Buffer.alloc(65536, 7);
    })());
    for (let count = 0; count < 2; count++) {
      const iterator = service.download("unified", pending.id, 1).body[Symbol.asyncIterator](); held.push(iterator);
      expect((await iterator.next()).value).toHaveLength(1024 * 1024);
    }
    expect(service.diagnostics().downloads).toBe(2);
    vault.lock(); time += 2000;
    await vault.unlock("independent-review-recovery-phrase");
    await expect.poll(() => service.diagnostics().downloads, { timeout: 1000 }).toBe(0);
    const fresh = service.download("unified", pending.id, 1).body[Symbol.asyncIterator](); held.push(fresh);
    expect((await fresh.next()).value).toHaveLength(1024 * 1024);
  } finally {
    for (const iterator of held) await iterator.return?.();
    await service.dispose(); vault.dispose(); db.close();
    rmSync(directory, { recursive: true });
  }
});

it.each(["explicit-delete", "backup-release"] as const)("UPGRADE.SEC03.941 %s cannot follow a directory swapped after file validation", async mode => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-attachment-delete-race-"));
  const db = new Database(join(directory, "vault.sqlite")), vault = new PersonalVault(db);
  const root = join(directory, "attachments"), service = new PersonalAttachments(db, vault, root);
  const outside = join(directory, "unrelated"); mkdirSync(outside);
  const victim = join(outside, "0.chunk"); writeFileSync(victim, "unrelated user data");
  let probe: ReturnType<typeof vi.spyOn> | undefined;
  try {
    await vault.initialize("delete-race-review-recovery-phrase");
    const pending = service.prepareUpload({ spaceId: "unified", fileName: "fixture.bin", mimeType: "application/octet-stream", byteLength: 1, uploadId: "delete-race" });
    await service.upload("unified", pending.id, 1, (async function* () { yield Buffer.from([42]); })());
    if (mode === "backup-release") {
      db.transaction(() => attachmentBackupManifest(db, "review-pin")).immediate();
      expect(service.delete("unified", pending.id, 1).storageDisposition).toBe("retained_by_pin");
    }
    const blobDirectory = join(root, readdirSync(root)[0]!);
    const original = privateFs.assertSafeReadableFile; let swapped = false;
    probe = vi.spyOn(privateFs, "assertSafeReadableFile").mockImplementation(path => {
      const result = original(path);
      if (!swapped && path === join(blobDirectory, "0.chunk")) {
        swapped = true; renameSync(blobDirectory, blobDirectory + ".original");
        symlinkSync(outside, blobDirectory, process.platform === "win32" ? "junction" : "dir");
      }
      return result;
    });
    try {
      if (mode === "backup-release") releaseAttachmentPinAndCollect(db, "review-pin", root);
      else service.delete("unified", pending.id, 1);
    } catch { /* Rejection is acceptable; deletion outside the root is not. */ }
    expect(swapped).toBe(true);
    expect(existsSync(victim)).toBe(true);
  } finally {
    probe?.mockRestore(); await service.dispose(); vault.dispose(); db.close(); rmSync(directory, { recursive: true });
  }
});

it.each(["node", "fastify"] as const)("UPGRADE.T02.942 %s lock cancels a genuinely backpressured HTTP download", { timeout: 30_000 }, async transport => {
  const gateway = await r6Gateway(undefined, { transport });
  let request: ReturnType<typeof httpRequest> | undefined, response: IncomingMessage | undefined;
  let observed: PersonalAttachments | undefined;
  const original = PersonalAttachments.prototype.download;
  const probe = vi.spyOn(PersonalAttachments.prototype, "download").mockImplementation(function (this: PersonalAttachments, ...args) {
    // Observe the actual production instance without replacing its stream or response.
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    observed = this; return original.apply(this, args);
  });
  try {
    const api = "/v3/owner/personal/";
    expect((await gateway.request(api + "vault", owner, "POST", { action: "initialize", passphrase: "review-http-backpressure-phrase" })).status).toBe(200);
    const size = 32 * 1024 * 1024;
    const pending = await (await gateway.request(api + "attachments", owner, "POST", { expected: fixtureBoundary(gateway),  spaceId: "unified", fileName: "pressure.bin", mimeType: "application/octet-stream", byteLength: size, uploadId: "review-http-pressure" })).json() as { id: string; revision: number };
    const path = api + "attachment-content?" + new URLSearchParams({ spaceId: "unified", id: pending.id, revision: String(pending.revision) });
    const uploaded = await fetch(gateway.url + path, { method: "PUT", headers: { Authorization: `Bearer ${owner}`, "Content-Type": "application/octet-stream", "X-Anyvia-Personal-Boundary": JSON.stringify(fixtureBoundary(gateway)) }, body: Buffer.alloc(size, 17) });
    expect(uploaded.status).toBe(200); await uploaded.arrayBuffer();
    response = await new Promise<IncomingMessage>((resolve, reject) => {
      request = httpRequest(gateway.url + path, { headers: { Authorization: `Bearer ${owner}` } }, resolve);
      request.once("error", reject); request.end();
    });
    response.on("error", () => undefined); // A truncated response is the expected lock outcome.
    response.pause();
    await expect.poll(() => observed?.diagnostics().downloads).toBe(1);
    await new Promise(resolve => setTimeout(resolve, 150));
    expect(observed?.diagnostics().downloads).toBe(1); // Real socket backpressure still holds a stream.
    expect((await gateway.request(api + "vault", owner, "POST", { action: "lock" })).status).toBe(200);
    await expect.poll(() => observed?.diagnostics().downloads, { timeout: 1500 }).toBe(0);
    let bytes = 0;
    const closed = new Promise<void>(resolve => response!.once("close", resolve));
    response.on("data", (chunk: Buffer) => { bytes += chunk.length; }); response.resume();
    await closed;
    expect(response.complete).toBe(false); expect(bytes).toBeLessThan(size);
  } finally { request?.destroy(); response?.destroy(); probe.mockRestore(); await gateway.close(); }
});

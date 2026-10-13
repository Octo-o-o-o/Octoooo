import { expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { executionFixture, fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";
import { ArtifactService } from "../apps/gateway/src/modules/execution/application/artifacts.js";
import { PrivateArtifactStore } from "../apps/gateway/src/adapters/host-transport/artifact-store.js";
const digest = (bytes: Uint8Array) => `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
it("A21 chunk loss / per-task quota / hash / atomic visibility / revoked download", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-chunks-test-")), f = await executionFixture(), objects = new PrivateArtifactStore(directory), service = new ArtifactService(f.database, objects);
  try { const task = await f.transactions.submitTask(fixtureScope(), submission()); const id = randomUUID(), bytes = Buffer.alloc(8388608 + 17, 42); await service.beginUpload(fixtureScope(), { id, task_id: task.id, bytes: String(bytes.length), digest: digest(bytes), media_type: "application/octet-stream" }); await service.uploadChunk(fixtureScope(), id, 1, bytes.subarray(8388608), digest(bytes.subarray(8388608))); await expect(service.finishUpload(fixtureScope(), id)).rejects.toThrow("DELIVERY_UNKNOWN"); expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_artifacts").get()).toEqual({ n: 0 });
    await expect(service.uploadChunk(fixtureScope(), id, 0, bytes.subarray(0,8388608), digest(Buffer.from("wrong")))).rejects.toThrow("IDEMPOTENCY_CONFLICT"); await service.uploadChunk(fixtureScope(), id, 0, bytes.subarray(0,8388608), digest(bytes.subarray(0,8388608))); await service.uploadChunk(fixtureScope(), id, 0, bytes.subarray(0,8388608), digest(bytes.subarray(0,8388608))); const artifact = await service.finishUpload(fixtureScope(), id); expect(artifact.bytes).toBe(String(bytes.length)); expect(digest(await service.download(fixtureScope(), id))).toBe(digest(bytes)); expect(await service.finishUpload(fixtureScope(), id)).toEqual(artifact);
    await expect(service.beginUpload(fixtureScope(), { id: randomUUID(), task_id: task.id, bytes: "1073741824", digest: digest(Buffer.alloc(0)), media_type: "application/octet-stream" })).rejects.toThrow("QUOTA_EXHAUSTED"); const other = { ...fixtureScope("tenant-a", "bob"), device: null }; await expect(service.download(other, id)).rejects.toThrow("AUTH_REVOKED");
    await f.database.transact(fixtureScope(), { reads: [{ name: "device", table: "devices", where: { id: "device-a" } }], apply: rows => ({ result: undefined, writes: [{ table: "devices", expectedRevision: "1", value: { ...rows.get("device")![0]!, revision: "2", revoked_at: fixtureTime } }] }) }); await expect(service.download(fixtureScope(), id)).rejects.toThrow("AUTH_REVOKED");
  } finally { await f.close(); rmSync(directory, { recursive: true, force: true }); }
});
it("A21 abandoned staged objects are privately removed without publishing or dropping committed objects", async () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-orphans-test-")), f = await executionFixture(), store = new PrivateArtifactStore(directory), service = new ArtifactService(f.database, store);
  try { const task = await f.transactions.submitTask(fixtureScope(), submission()), id = randomUUID(), bytes = Buffer.from("owned staged data"); await service.beginUpload(fixtureScope(), { id, task_id: task.id, bytes: String(bytes.length), digest: digest(bytes), media_type: "text/plain" }); await service.uploadChunk(fixtureScope(), id, 0, bytes, digest(bytes)); const scope = { ...fixtureScope("tenant-a", "artifact-cleaner", fixtureTime + 3600001), service: true, device: null }; expect((await service.cleanExpired(scope)).abandoned).toBe(1); expect((await service.cleanExpired(scope)).abandoned).toBe(0); expect(f.raw.prepare("SELECT state FROM collaboration_artifact_uploads").get()).toEqual({ state: "cleaned" }); expect(JSON.parse((f.raw.prepare("SELECT data FROM collaboration_tasks").get() as { data: string }).data).upload_reserved_bytes).toBe("0");
  } finally { await f.close(); rmSync(directory, { recursive: true, force: true }); }
});

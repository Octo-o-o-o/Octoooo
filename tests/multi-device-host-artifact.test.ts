import { expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fixtureScope, submission } from "./multi-device-fixture.js";
import { loopFixture } from "./multi-device-loop-fixture.js";

it("A21 authenticated Host uploads 8 MiB chunks bound to its original effect; revoked grants cannot publish", async () => {
  const f = await loopFixture();
  try {
    const task = await f.transactions.submitTask(fixtureScope(), submission());
    await expect.poll(async () => (await f.transactions.listTasks(fixtureScope())).find(row => row.id === task.id)?.state, { timeout: 15000, interval: 100 }).toBe("completed");
    const effect = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_effects WHERE operation='append'").get() as { data: string }).data), bytes = Buffer.alloc(8388608 + 7, 31), path = join(f.temporary, "owned.patch"), id = randomUUID(); writeFileSync(path, bytes, { mode: 0o600 });
    const result = await f.transport.uploadArtifact(effect.ticket, path, id); expect(result.bytes).toBe(String(bytes.length)); expect(result.digest).toBe(`sha256:${createHash("sha256").update(bytes).digest("hex")}`);
    expect((await f.transactions.taskDetail(fixtureScope(), task.id)).task.artifacts.map(row => row.id)).toContain(id);
    await f.transactions.revokeAccess(fixtureScope(), "grant-a", "2");
    await expect(f.transport.uploadArtifact(effect.ticket, path, randomUUID())).rejects.toMatchObject({ code: "NODE_UNAVAILABLE" });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_artifacts").get()).toEqual({ n: 1 });
  } finally { await f.close(); }
}, 30000);

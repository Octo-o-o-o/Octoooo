import { test, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { fixtureScope, submission } from "./multi-device-fixture.js";
import { ExecutionServer } from "../apps/gateway/src/adapters/host-transport/server.js";

test("A08 two real local TLS hubs relay prepare without gaining an execution authority or duplicate original effect", async () => {
  const f = await loopFixture(undefined, false, false, undefined, true), peer = new ExecutionServer({ key: readFileSync(join(f.temporary, "server.key")), cert: readFileSync(join(f.temporary, "server.crt")), ca: readFileSync(join(f.temporary, "ca.crt")) }, f.server["deps"]);
  await peer.start("127.0.0.1", 0); await f.scheduler.stop();
  try {
    await expect.poll(() => JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data).connection_epoch, { timeout: 5000 }).not.toBe("0");
    const task = await f.transactions.submitTask(fixtureScope(), submission("two-hubs")); await f.transactions.reservePlacement(fixtureScope(), task.id, "remote-scheduler");
    for (const operation of ["create", "append"] as const) { const draft = await f.transactions.taskPreparation(fixtureScope(), task.id); const ready = await peer.requestPrepare("tenant-a", "node-a", draft); await f.transactions.authorizeAndRecordDelivery(fixtureScope(), task.id, operation, ready); await expect.poll(async () => (await f.transactions.taskDetail(fixtureScope(), task.id)).task.state, { timeout: 5000 }).toBe(operation === "create" ? "session_created" : "completed"); }
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_host_prepares WHERE state='ready'").get()).toEqual({ n: 2 }); expect(f.raw.prepare("SELECT operation FROM collaboration_effects ORDER BY operation").all()).toEqual([{ operation: "append" }, { operation: "create" }]); await expect.poll(() => f.journal.pendingReceipts(), { timeout: 5000 }).toEqual([]);
    const noEffectDraft = await f.transactions.taskPreparation(fixtureScope(), task.id); await expect(peer.requestPrepare("tenant-other", "node-a", noEffectDraft)).rejects.toMatchObject({ code: "INVALID_REQUEST" });
  } finally { await peer.stop(); await f.close(); }
}, 20000);

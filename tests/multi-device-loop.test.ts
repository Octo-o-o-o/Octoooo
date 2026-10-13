import { expect, it } from "vitest";
import { fixtureScope, submission } from "./multi-device-fixture.js";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { connect } from "node:tls";
import { readFileSync } from "node:fs";
import { join } from "node:path";

it("A04/A05 TLS outstation → original create/append → durable receipt closes the fixed-node loop", async () => {
  const f = await loopFixture(); try { const queued = await f.transactions.submitTask(fixtureScope(), submission()); await expect.poll(async () => (await f.transactions.listTasks(fixtureScope())).find(task => task.id === queued.id)?.state, { timeout: 15000, interval: 100 }).toBe("completed"); const task = (await f.transactions.listTasks(fixtureScope()))[0]!; expect(task.native_session_id).toBe("fixture-session-1"); expect(task.billing).toBe("pending"); expect((await f.transactions.taskDetail(fixtureScope(), task.id)).result).toContain("合成结果"); expect(f.journal.unresolved()).toHaveLength(0); } finally { await f.close(); }
}, 30000);

it("A03 a real TLS 1.2 handshake cannot downgrade the execution listener", async () => {
  const f = await loopFixture();
  try {
    const origin = new URL(f.origin);
    const accepted = await new Promise<boolean>((resolve, reject) => {
      const socket = connect({ host: origin.hostname, port: Number(origin.port), minVersion: "TLSv1.2", maxVersion: "TLSv1.2", ca: readFileSync(join(f.temporary, "ca.crt")), cert: readFileSync(join(f.temporary, "client.crt")), key: readFileSync(join(f.temporary, "client.key")), rejectUnauthorized: true });
      socket.once("secureConnect", () => { socket.destroy(); resolve(true); });
      socket.once("error", () => { socket.destroy(); resolve(false); });
      socket.setTimeout(5000, () => { socket.destroy(); reject(new Error("TLS downgrade negative did not finish")); });
    });
    expect(accepted).toBe(false);
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
  } finally { await f.close(); }
}, 30000);
it("A03 WSS blocked → HTTPS long-poll preserves the original task and durable receipts", async () => {
  const f = await loopFixture(undefined, true); try { const task = await f.transactions.submitTask(fixtureScope(), submission("poll-client")); await expect.poll(async () => (await f.transactions.listTasks(fixtureScope())).find(row => row.id === task.id)?.state, { timeout: 20000, interval: 100 }).toBe("completed"); expect((await f.transactions.taskDetail(fixtureScope(), task.id)).result).toContain("合成结果"); expect(f.journal.unresolved()).toHaveLength(0); } finally { await f.close(); }
}, 30000);

for (const fallback of [false, true]) it(`A03 loopback HTTP CONNECT preserves mutual TLS and ${fallback ? "blocked-WSS polling" : "WSS"} original execution`, async () => {
  const f = await loopFixture(undefined, fallback, false, undefined, false, false, true);
  try {
    const task = await f.transactions.submitTask(fixtureScope(), submission("proxy-client"));
    await expect.poll(async () => (await f.transactions.listTasks(fixtureScope())).find(row => row.id === task.id)?.state, { timeout: 20000, interval: 100 }).toBe("completed");
    expect(f.proxyConnections.length).toBeGreaterThan(0);
    expect(f.proxyConnections.every(target => target === new URL(f.origin).host)).toBe(true);
    expect((await f.transactions.taskDetail(fixtureScope(), task.id)).result).toContain("合成结果");
    expect(f.journal.unresolved()).toHaveLength(0);
  } finally { await f.close(); }
}, 30000);

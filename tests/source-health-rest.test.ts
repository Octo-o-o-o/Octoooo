import { afterEach, describe, expect, it } from "vitest";
import { codexThreadObservation } from "../src/adapters/codex-observer.js";
import { owner, r6Gateway, source } from "./helpers/r6-gateway.js";

const identity = { source_id: "codex", instance_id: "health-install", host_id: "health-host" };
const fixtures: Array<Awaited<ReturnType<typeof r6Gateway>>> = [];
afterEach(async () => { for (const f of fixtures.splice(0)) await f.close(); });

function thread(status: Record<string, unknown>, observedAt: string, id = "thread-1") {
  return codexThreadObservation(identity, { thread: { id, name: "thread", status } }, observedAt);
}
const active = { type: "active", activeFlags: [] };
const idle = { type: "idle" };
const base = Date.now() - 60000;
const at = (ms: number) => new Date(base + ms).toISOString();

describe("source health from REST observations", () => {
  it("an observation that becomes current marks the instance healthy; replays, late and invalid posts do not move the watermark", async () => {
    const f = await r6Gateway(); fixtures.push(f);
    const post = (observation: unknown) => f.request("/v2/source-observations", source, "POST", observation);
    const health = async () => (await (await f.request("/v2/owner/source-observations", owner)).json() as {
      health: Array<{ identity: typeof identity; status: string; updated_at: string }>;
    }).health;

    expect(await health()).toEqual([]);
    expect((await post(thread(active, at(1000)))).status).toBe(201);
    expect(await health()).toEqual([{ identity, status: "healthy", updated_at: at(1000) }]);

    expect((await post(thread(active, at(1000)))).status).toBe(200);
    expect((await post(thread(idle, at(500)))).status).toBe(200);
    // A task first seen with an older timestamp is current for itself but cannot move instance health backwards.
    expect((await post(thread(active, at(200), "thread-2"))).status).toBe(201);
    expect((await post({ ...thread(active, at(3000)), status: "bogus" })).status).toBe(400);
    expect(await health()).toEqual([{ identity, status: "healthy", updated_at: at(1000) }]);

    expect((await post(thread(idle, at(2000)))).status).toBe(201);
    expect(await health()).toEqual([{ identity, status: "healthy", updated_at: at(2000) }]);
  });
});

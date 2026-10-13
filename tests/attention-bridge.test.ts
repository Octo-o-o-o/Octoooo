import { afterEach, describe, expect, it } from "vitest";
import { codexThreadObservation } from "../src/adapters/codex-observer.js";
import { owner, r6Gateway, source } from "./helpers/r6-gateway.js";

const identity = { source_id: "codex", instance_id: "bridge-install", host_id: "bridge-host" };
const fixtures: Array<Awaited<ReturnType<typeof r6Gateway>>> = [];
afterEach(async () => { for (const f of fixtures.splice(0)) await f.close(); });

function thread(status: Record<string, unknown>, observedAt: string, id = "thread-1") {
  return codexThreadObservation(identity, { thread: { id, name: "private thread name", status } }, observedAt);
}
const active = { type: "active", activeFlags: [] };
const waiting = { type: "active", activeFlags: ["waitingOnApproval"] };
const base = Date.now() - 60000;
const at = (ms: number) => new Date(base + ms).toISOString();

describe("source attention bridge", () => {
  it("creates exactly one Activity when a task enters needs_attention, never on repeats, and again on re-entry", async () => {
    const f = await r6Gateway(); fixtures.push(f);
    const phone = await f.pair("phone");
    const post = (observation: unknown) => f.request("/v2/source-observations", source, "POST", observation);
    const ownerList = async () => (await (await f.request("/v1/owner/activities?status=all", owner)).json() as { activities: Array<{ id: string; title: string; body: string; urgency: string; source: { id: string } }> }).activities;

    expect((await post(thread(active, at(0)))).status).toBe(201);
    expect(await ownerList()).toEqual([]);

    const first = await post(thread(waiting, at(1000)));
    expect(first.status).toBe(201);
    const created = await first.json() as { attention?: { activity_id: string } };
    expect(created.attention?.activity_id).toMatch(/^[0-9a-f-]{36}$/u);
    const activities = await ownerList();
    expect(activities).toHaveLength(1);
    expect(activities[0]).toMatchObject({ id: created.attention!.activity_id, title: "Codex 任务等待你处理", urgency: "high", source: { id: "webhook" } });
    expect(activities[0]!.body).toContain("private thread name");
    expect(activities[0]!.body).toContain("bridge-host");
    const pushed = await phone.inbox.next("activity.created");
    expect((pushed.activity as { title: string }).title).toBe("Codex 任务等待你处理");

    // Same observation replayed and a newer observation that stays in needs_attention: no second Activity.
    expect((await post(thread(waiting, at(1000)))).status).toBe(200);
    const stillWaiting = await post(thread(waiting, at(2000)));
    expect(stillWaiting.status).toBe(201);
    expect(await stillWaiting.json()).not.toHaveProperty("attention");
    expect(await ownerList()).toHaveLength(1);

    // Out-of-order older needs_attention observation is not "current" and cannot create one either.
    expect((await post(thread(waiting, at(500), "thread-1"))).status).toBe(200);
    expect(await ownerList()).toHaveLength(1);

    // Dismissing the Activity does not touch the source task; the task still reports needs_attention.
    expect((await f.request(`/v1/activities/${created.attention!.activity_id}/dismiss`, phone.token, "POST", undefined, phone.id)).status).toBe(200);
    const observed = await (await f.request("/v2/owner/source-observations", owner)).json() as { observations: Array<{ status: string }> };
    expect(observed.observations.map((o) => o.status)).toEqual(["needs_attention"]);

    // Leaving and re-entering needs_attention is a new question → a second Activity.
    expect((await post(thread(active, at(3000)))).status).toBe(201);
    expect(await ownerList()).toHaveLength(1);
    const again = await post(thread(waiting, at(4000)));
    expect(again.status).toBe(201);
    expect(await again.json()).toHaveProperty("attention");
    expect(await ownerList()).toHaveLength(2);

    // A different task first seen in needs_attention also bridges (previous status null).
    const other = await post(thread(waiting, at(5000), "thread-2"));
    expect(await other.json()).toHaveProperty("attention");
    expect(await ownerList()).toHaveLength(3);
  });
});

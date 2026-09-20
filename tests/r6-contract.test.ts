import { validR6Contract } from "../src/contracts-r6.js";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";
import { codexThreadObservation } from "../src/adapters/codex-observer.js";
import { sourceIdentityKey } from "../src/source-observations.js";
import type { SnapshotPage } from "../src/sync.js";
import type { UsageView } from "../src/usage-facts.js";
const fixtures: Awaited<ReturnType<typeof r6Gateway>>[] = [];
afterEach(async () => { for (const f of fixtures.splice(0)) await f.close(); });
describe("r6 executable HTTP/WS contract", () => {
  it("DND, explicit objects, source facts, consistent snapshots and draft remain separate", async () => {
    const f = await r6Gateway(); fixtures.push(f); const phone = await f.pair("phone");
    expect((await f.request("/v1/context", owner, "POST", { context: "dnd" })).status).toBe(200);
    const post = await f.request("/v1/events", source, "POST", { title: "private title", body: "private body", sensitivity: "high" });
    const { activity } = await post.json() as { activity: { id: string } };
    expect((await f.request(`/v1/activities/${activity.id}/read`, phone.token, "POST", undefined, phone.id)).status).toBe(403);
    phone.socket.send(JSON.stringify({ type: "activity.read", activity_id: activity.id }));
    expect((await phone.inbox.next("error")).error).toContain("授权范围");
    phone.socket.send(JSON.stringify({ type: "audio.begin", audio_id: randomUUID(), activity_id: activity.id, codec: "pcm-s16le", sample_rate: 16000, channels: 1, duration_ms: 100, submit: false }));
    expect((await phone.inbox.next("error")).error).toContain("授权范围");
    const observation = codexThreadObservation({ source_id: "codex", instance_id: "install-1", host_id: "host-1" }, { thread: { id: "thread-1", name: "private source name", status: { type: "active", activeFlags: [] } } }, new Date().toISOString());
    expect((await f.request("/v2/source-observations", source, "POST", observation)).status).toBe(201);
    expect(await (await f.request("/v2/source-observations", phone.token, "GET", undefined, phone.id)).json()).toEqual({ observations: [], granted: false });
    const key = sourceIdentityKey(observation, observation.native_id);
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, phone.token, "PUT", { source_ids: [], activity_ids: [activity.id], source_keys: [key], include_history: false })).status).toBe(401);
    const grant = { source_ids: [], activity_ids: [activity.id], source_keys: [key], include_history: false };
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", grant)).status).toBe(200);
    expect(await phone.inbox.next("error")).toMatchObject({ code: "authorization_changed" });
    const response = await f.request("/v2/sync/snapshot?limit=1", phone.token, "GET", undefined, phone.id);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
    const first = await response.json() as SnapshotPage;
    expect(validR6Contract("snapshot-page", first)).toBe(true);
    expect(first.total).toBe(2); expect(JSON.stringify(first)).not.toContain("private");
    const second = await (await f.request(`/v2/sync/snapshot?page=${first.next_page!}`, phone.token, "GET", undefined, phone.id)).json() as SnapshotPage;
    expect(validR6Contract("snapshot-page", second)).toBe(true);
    expect(second.complete).toBe(true); expect(second.cursor).toEqual(expect.any(String));
    expect(JSON.stringify(second)).not.toContain("private");
    expect((await f.request(`/v1/activities/${activity.id}/read`, phone.token, "POST", undefined, phone.id)).status).toBe(200);
    expect(f.gateway.observations.list()[0]?.status).toBe("running");
    const reply = await f.request("/v1/replies", phone.token, "POST", { activity_id: activity.id, text: "draft only", request_id: randomUUID() }, phone.id);
    expect(reply.status).toBe(202); expect(await reply.json()).toMatchObject({ destination: "test-inbox" });
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", { ...grant, activity_ids: [], source_keys: [] })).status).toBe(200);
    const stale = await f.request(`/v2/sync/delta?cursor=${second.cursor!}`, phone.token, "GET", undefined, phone.id);
    expect(stale.status).toBe(409); expect(await stale.json()).toMatchObject({ code: "resync_required", reason: "authorization_changed" });
    expect((await f.request(`/v1/activities/${activity.id}/dismiss`, phone.token, "POST", undefined, phone.id)).status).toBe(403);
    const state = f.gateway.store.getActivity(activity.id); expect(state?.status).toBe("read");
  });
  it("explicit empty grants cannot bypass usage scopes through old REST or WS APIs", async () => {
    const f = await r6Gateway(); fixtures.push(f); const phone = await f.pair("usage-phone");
    const now = new Date().toISOString();
    f.gateway.store.upsertQuotaWindows([{ provider: "codex", account: "private@example.com", window_key: "primary", label: "private-account", title: null,
      window_minutes: 300, used_percent: 35, resets_at: null, reset_description: null, confidence: null, sampled_at: now, received_at: now }]);
    const old = await (await f.request("/v1/quota", phone.token, "GET", undefined, phone.id)).json();
    expect(JSON.stringify(old)).not.toContain("private"); expect(JSON.stringify(old)).toContain("35");
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", { source_ids: [], activity_ids: [], source_keys: [], include_history: false })).status).toBe(200);
    expect(await (await f.request("/v1/quota", phone.token, "GET", undefined, phone.id)).json()).toMatchObject({ quota: { accounts: [] } });
  });
  it("owner usage views for all four metric classes validate against usage-view 1.2.0", async () => {
    const f = await r6Gateway(); fixtures.push(f);
    const now = new Date().toISOString();
    const base = { provider: "codex", account: "fixture", window: "5h", observed_at: now, resets_at: null, window_minutes: 300 };
    for (const fact of [
      { ...base, metric: "used_percent", value: 42 },
      { ...base, metric: "used_tokens", value: 15300 },
      { ...base, metric: "spent_amount", value: 3.5, currency: "USD" },
      { ...base, metric: "balance_amount", value: null, currency: "CNY" },
    ]) {
      expect((await f.request("/v2/aindle/usage", source, "POST", fact)).status).toBe(200);
    }
    const { facts } = await (await f.request("/v2/owner/usage", owner)).json() as { facts: unknown[] };
    expect(facts).toHaveLength(4);
    for (const fact of facts) expect(validR6Contract("usage-view", fact)).toBe(true);
  });
  it("usage-view schema rejects currency mismatches, fractional tokens and unknown metrics", () => {
    const stamp = new Date().toISOString();
    const valid = { provider: "codex", account: "a", window: "5h", metric: "spent_amount", currency: "USD",
      observer: "provider-api", observed_at: stamp, received_at: stamp, value: 1, resets_at: null,
      window_minutes: 300, conflict: false, observers: ["provider-api"], stale: false };
    expect(validR6Contract("usage-view", valid)).toBe(true);
    expect(validR6Contract("usage-view", { ...valid, currency: null })).toBe(false);
    expect(validR6Contract("usage-view", { ...valid, currency: "usd" })).toBe(false);
    expect(validR6Contract("usage-view", { ...valid, metric: "used_percent" })).toBe(false);
    expect(validR6Contract("usage-view", { ...valid, metric: "used_tokens", currency: null, value: 1.5 })).toBe(false);
    expect(validR6Contract("usage-view", { ...valid, metric: "used_tokens", currency: null, value: Number.MAX_SAFE_INTEGER + 1 })).toBe(false);
    expect(validR6Contract("usage-view", { ...valid, metric: "used_tokens", currency: null, value: 100 })).toBe(true);
    expect(validR6Contract("usage-view", { ...valid, metric: "used_percent", currency: null, value: null })).toBe(true);
    expect(validR6Contract("usage-view", { ...valid, metric: "used_bytes", currency: null })).toBe(false);
    expect(validR6Contract("usage-view", { ...valid, observer: "codexbar-cli", observers: ["aindle-snapshot", "provider-api"] })).toBe(true);
  });
  it("all units survive authorized snapshot/delta while currency grants remain isolated", async () => {
    const f = await r6Gateway(); fixtures.push(f); const phone = await f.pair("units-phone");
    const observed_at = new Date().toISOString();
    const base = { provider: "codex", account: "private-account", window: "5h", observed_at, resets_at: null, window_minutes: 300 };
    for (const entry of [
      { metric: "used_percent", value: 42 }, { metric: "used_tokens", value: 15300 },
      { metric: "spent_amount", value: 3.25, currency: "USD" },
      { metric: "spent_amount", value: 4, currency: "CNY" },
      { metric: "balance_amount", value: null, currency: "USD" },
    ]) expect((await f.request("/v2/aindle/usage", source, "POST", { ...base, ...entry })).status).toBe(200);
    const page = await (await f.request("/v2/sync/snapshot", phone.token, "GET", undefined, phone.id)).json() as SnapshotPage;
    const usage = page.items.filter((item) => item.kind === "usage");
    expect(usage).toHaveLength(5); expect(new Set(usage.map((item) => item.id)).size).toBe(5);
    for (const item of usage) expect(validR6Contract("usage-view", item.value)).toBe(true);
    expect(JSON.stringify(page)).not.toContain("private-account");
    const usd = usage.find((item) => (item.value as UsageView).currency === "USD" && (item.value as UsageView).metric === "spent_amount")!;
    expect((await f.request(`/v1/owner/devices/${phone.id}/query-grant`, owner, "PUT", {
      source_ids: [], activity_ids: [], source_keys: [usd.id], include_history: false,
    })).status).toBe(200);
    const restricted = await (await f.request("/v2/sync/snapshot", phone.token, "GET", undefined, phone.id)).json() as SnapshotPage;
    expect(restricted.items).toHaveLength(1); expect(restricted.items[0]?.id).toBe(usd.id);
    expect((await f.request("/v2/aindle/usage", source, "POST", { ...base, observed_at: new Date(Date.parse(observed_at) + 1).toISOString(), metric: "spent_amount", value: 3.5, currency: "USD" })).status).toBe(200);
    const delta = await (await f.request(`/v2/sync/delta?cursor=${restricted.cursor!}`, phone.token, "GET", undefined, phone.id)).json();
    expect(delta.changes.length).toBeGreaterThan(0);
    for (const change of delta.changes) expect(change).toMatchObject({ id: usd.id, value: { metric: "spent_amount", currency: "USD", value: 3.5 } });
  });
});

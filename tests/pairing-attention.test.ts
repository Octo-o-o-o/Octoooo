import { expect, it } from "vitest";
import { WebSocket } from "ws";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Store } from "../apps/gateway/src/store.js";
import { validOwnerHttpContract } from "../protocol/src/owner-contracts.js";
import { Inbox, owner, source, r6Gateway } from "./helpers/r6-gateway.js";

it.each(["node", "fastify"] as const)("%s live pairing reminders require Owner, ignore persists across new codes, clear reannounces without authorizing", async transport => {
  const f = await r6Gateway(undefined, { transport }); const sockets: WebSocket[] = [];
  const connect = async (id = "reminder-device") => {
    const socket = new WebSocket(f.url.replace("http", "ws") + "/ws"); sockets.push(socket);
    const inbox = new Inbox(socket); await inbox.next("hello");
    socket.send(JSON.stringify({ type: "pair.request", device_id: id, label: "Public fixture", protocol_version: "1.1.0", capabilities: [] }));
    return { socket, inbox, code: String((await inbox.next("pairing.required")).code) };
  };
  const snapshot = async () => {
    const response = await f.request("/v1/pairing-attention", owner); expect(response.status).toBe(200);
    const body = await response.json() as { pendingCount: number; ignoredCount: number; requests: Array<{ notificationKey: string; ignored: boolean }> };
    expect(validOwnerHttpContract("pairing-attention", body)).toBe(true); return body;
  };
  try {
    const first = await connect(); const initial = await snapshot(); expect(initial.pendingCount).toBe(1);
    for (const [path, method] of [["/v1/pairing-attention", "GET"], [`/v1/pairings/${first.code}/ignore`, "POST"], ["/v1/pairing-attention/clear-ignored", "POST"]]) {
      expect((await f.request(path!, source, method!, method === "POST" ? {} : undefined)).status).toBe(401);
    }
    expect((await f.request(`/v1/pairings/${first.code}/ignore`, owner, "POST", { approve: true })).status).toBe(400);
    expect((await f.request(`/v1/pairings/${first.code}/ignore`, owner, "POST", {})).status).toBe(200);
    expect(await snapshot()).toMatchObject({ pendingCount: 0, ignoredCount: 1, requests: [{ ignored: true }] });
    expect((await (await f.request("/v1/devices", owner)).json() as { devices: unknown[] }).devices).toHaveLength(0);
    expect((await (await f.request("/v1/pairings", owner)).json() as { pairings: unknown[] }).pairings).toMatchObject([{ ignored: true }]);
    expect((await f.request("/v1/pairing-attention/clear-ignored", owner, "POST", {})).status).toBe(200);
    const cleared = await snapshot(); expect(cleared.pendingCount).toBe(1); expect(cleared.requests[0]!.notificationKey).not.toBe(initial.requests[0]!.notificationKey);
    await f.request(`/v1/pairings/${first.code}/ignore`, owner, "POST", {});
    const closed = once(first.socket, "close"); first.socket.close(); await closed;
    expect((await snapshot()).requests).toEqual([]);
    expect((await f.request(`/v1/pairings/${first.code}/ignore`, owner, "POST", {})).status).toBe(409);
    const second = await connect(); expect(second.code).not.toBe(first.code);
    expect(await snapshot()).toMatchObject({ pendingCount: 0, ignoredCount: 1, requests: [{ ignored: true }] });
    // Ignoring is neither denial nor authorization; explicit manual approval still works.
    expect((await f.request(`/v1/pairings/${second.code}/approve`, owner, "POST", { role: "surface", target: "web-surface", scopes: ["activity:view"] })).status).toBe(200);
    await second.inbox.next("pairing.approved"); expect((await snapshot()).requests).toEqual([]);
    const third = await connect("expired-device");
    f.gateway.store.prepareStatement("UPDATE pairings SET expires_at=? WHERE code=?").run("2000-01-01T00:00:00.000Z", third.code);
    expect((await snapshot()).requests).toEqual([]);
    expect((await f.request(`/v1/pairings/${third.code}/ignore`, owner, "POST", {})).status).toBe(409);
    expect((await f.request("/v1/pairing-attention?ignored=false", owner)).status).toBe(400);
  } finally { for (const socket of sockets) socket.terminate(); await f.close(); }
});

it("ignore survives a database reopen and clearing invalidates only ignored notification keys", () => {
  const directory = mkdtempSync(join(tmpdir(), "pairing-reminder-")), file = join(directory, "state.sqlite");
  let store = new Store(file);
  try {
    store.pairingAttention.ignore("reminder-device"); const revision = store.pairingAttention.state("reminder-device").revision;
    store.close(); store = new Store(file);
    expect(store.pairingAttention.state("reminder-device")).toEqual({ ignored: 1, revision });
    store.pairingAttention.clear(); expect(store.pairingAttention.state("reminder-device").ignored).toBe(0);
    expect(store.pairingAttention.state("reminder-device").revision).not.toBe(revision);
    expect(store.pairingAttention.state("another-device")).toEqual({ ignored: 0, revision: "initial" });
    const cleared = store.pairingAttention.state("reminder-device"); store.pairingAttention.clear();
    expect(store.pairingAttention.state("reminder-device")).toEqual(cleared);
  } finally { store.close(); rmSync(directory, { recursive: true, force: true }); }
});

it("large reminder summaries are bounded, ignore affects only reminders, and malformed contracts fail", () => {
  const store = new Store(":memory:");
  try {
    const rows = Array.from({ length: 70 }, (_, i) => ({ code: String(100000 + i), device_id: `fixture-${i}`, label: "Fixture", requested_at: "2026-10-22T00:00:00.000Z", expires_at: "2099-01-01T00:00:00.000Z", approved_at: null, requested_protocol_version: null, requested_capabilities: null, requested_profile: null }));
    const summary = store.pairingAttention.snapshot(rows);
    expect(summary).toMatchObject({ pendingCount: 70, complete: false }); expect(summary.requests).toHaveLength(64);
    expect(Buffer.byteLength(JSON.stringify(summary))).toBeLessThan(32768);
    expect(validOwnerHttpContract("pairing-attention", summary)).toBe(true);
    expect(validOwnerHttpContract("pairing-attention", { ...summary, requests: [{ ...summary.requests[0], notificationKey: "bad" }] })).toBe(false);
  } finally { store.close(); }
});

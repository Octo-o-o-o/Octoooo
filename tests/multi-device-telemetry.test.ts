import { it, expect } from "vitest";
import { decodeHostStats } from "../protocol/src/host.js";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { fixtureScope, fixtureTime } from "./multi-device-fixture.js";
import { HostDirectory } from "../apps/gateway/src/modules/execution/application/host-directory.js";

it.each([false, true])("72-hour runner prerequisites: negotiated actual Host stats reach the original node over TLS; stale epochs cannot alter curves (poll=%s)", async poll => {
  const f = await loopFixture(undefined, poll, false, undefined, false, true); try {
    const until = Date.now() + 6000; let node: Record<string, unknown> = {};
    do { node = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data); if (node.reported_stats) break; await new Promise(resolve => setTimeout(resolve, 25)); } while (Date.now() < until);
    const stats = decodeHostStats(node.reported_stats); expect(stats.rss_bytes).toBeGreaterThan(0); expect(stats.journal_bytes).toBeGreaterThan(0); expect(stats.unresolved).toBe(0); expect(node.stats_received_at).toBe(fixtureTime);
    const directory = new HostDirectory(f.database); expect(await directory.heartbeatMany({ ...fixtureScope(), actor: "hub-test", device: null, service: true }, [{ node: "node-a", epoch: "0", stats: { ...stats, rss_bytes: 1 } }])).toEqual([]);
    const unchanged = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data); expect(unchanged.reported_stats.rss_bytes).toBe(stats.rss_bytes);
    expect((await f.transactions.directory({ ...fixtureScope("tenant-a", "bob"), device: null })).nodes).toEqual([]);
    expect(() => decodeHostStats({ ...stats, private_payload: "forbidden" })).toThrow(); expect(() => decodeHostStats({ ...stats, rss_bytes: -1 })).toThrow();
  } finally { await f.close(); }
}, 15000);

import { afterEach, describe, expect, it, vi } from "vitest";
import { Store } from "../src/store.js";
import { UsageFacts } from "../src/usage-facts.js";
import { QuotaSampler as ApplicationSampler } from "../apps/gateway/src/modules/usage/application/quota-sampler.js";
import { QuotaSampler } from "../src/quota.js";
import type { QuotaConfig } from "../apps/gateway/src/modules/usage/ports/quota.js";

const stores: Store[] = [];
afterEach(() => { for (const store of stores.splice(0)) store.close(); });
const config: QuotaConfig = { official: true, command: null, claudeUsageFile: null, intervalMs: 300000, timeoutMs: 1000, staleMs: 900000 };
function fixture(official: boolean) {
  const store = new Store(":memory:"); stores.push(store);
  const collect = vi.fn(async () => ({ rows: [], unavailable: [] }));
  const run = vi.fn(async () => { throw new Error("unexpected command"); });
  const sampler = new ApplicationSampler({ config: { ...config, official }, store, facts: new UsageFacts(store), command: { run }, officialSource: { collect } });
  return { store, collect, run, sampler };
}
describe("quota composition boundary", () => {
  it("uses the injected official port without invoking a command adapter", async () => {
    const f = fixture(true); f.sampler.start();
    try {
      expect(await f.sampler.sampleNow()).toBe(true);
      expect(f.store.quotaSamplerState().configured).toBe(true);
      expect(f.collect).toHaveBeenCalledTimes(1); expect(f.run).not.toHaveBeenCalled();
    } finally { await f.sampler.stop(); }
  });
  it("explicitly disabled official collection remains unconfigured with no command", async () => {
    const f = fixture(false); f.sampler.start();
    try {
      expect(await f.sampler.sampleNow()).toBe(false);
      expect(f.store.quotaSamplerState().configured).toBe(false);
      expect(f.collect).not.toHaveBeenCalled(); expect(f.run).not.toHaveBeenCalled();
    } finally { await f.sampler.stop(); }
  });
  it("the compatibility facade preserves test isolation from official clients", async () => {
    const store = new Store(":memory:"); stores.push(store);
    const sampler = new QuotaSampler({ config, store }); sampler.start();
    try {
      expect(await sampler.sampleNow()).toBe(false);
      expect(store.quotaSamplerState().configured).toBe(false);
    } finally { await sampler.stop(); }
  });
});

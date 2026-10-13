import { readFileSync, realpathSync, lstatSync } from "../src/test-support/fs-fixtures.js";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { validateContract, normalizeActivity11, type ContractName } from "../src/contracts.js";
import { SyncCache } from "../src/sync-cache.js";
import type { SnapshotPage, DeltaPage } from "../src/sync.js";
const load = <T>(path: string): T => JSON.parse(readFileSync(join(process.cwd(),path),"utf8")) as T;
describe("architecture package authority and existing behavior oracles", () => {
  it("shared contract mirror resolves to canonical schemas without changes", () => {
    if (process.platform === "win32" && lstatSync("surfaces/mobile/shared/contracts").isFile()) { expect(readFileSync("surfaces/mobile/shared/contracts", "utf8")).toBe("../../../docs/contracts/1.2.0"); return; }
    expect(realpathSync("surfaces/mobile/shared/contracts")).toBe(realpathSync("docs/contracts/1.2.0"));
  });
  it("all catalogued legacy validation fixtures preserve their established results", () => {
    const vectors=load<Array<{contract:ContractName;fixture:string;valid:boolean;normalizeThenValid:boolean}>>("tests/fixtures/architecture/validation.json");
    for(const vector of vectors) {
      const value=load<unknown>("tests/fixtures/"+vector.fixture);
      expect(validateContract(vector.contract,value).valid,vector.fixture).toBe(vector.valid);
      if(vector.normalizeThenValid) expect(validateContract(vector.contract,normalizeActivity11(value)).valid).toBe(true);
    }
  });
  it("shared golden pages and delta retain the gateway cache behavior", () => {
    const pages=load<SnapshotPage[]>("surfaces/mobile/shared/fixtures/snapshot-pages.json");
    const delta=load<DeltaPage>("surfaces/mobile/shared/fixtures/delta-read.json");
    vi.useFakeTimers(); vi.setSystemTime(Date.parse(pages[0]!.expires_at)-1000);
    try {
      const cache=new SyncCache();const epoch=cache.begin();
      expect(cache.acceptSnapshot(epoch,pages[0]!)).toBe(true);expect(cache.list()).toHaveLength(0);expect(cache.cursor).toBeNull();
      expect(cache.acceptSnapshot(epoch,pages[1]!)).toBe(true);expect(cache.list()).toHaveLength(53);
      expect(cache.acceptSnapshot(epoch,pages[1]!)).toBe(false);expect(cache.list()).toHaveLength(53);
      expect(cache.acceptDelta(epoch,cache.cursor!,delta)).toBe(true);
      cache.invalidate();expect(cache.acceptSnapshot(epoch,pages[0]!)).toBe(false);expect(cache.list()).toHaveLength(0);
    } finally {vi.useRealTimers();}
  });
});

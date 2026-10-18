import Database from "better-sqlite3";
import { afterEach, expect, it } from "vitest";
import type { PersonalRecordInput, PersonalRecordSearchInput } from "@anyvia/contracts/types";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { owner, source, r6Gateway } from "./helpers/r6-gateway.js";
import { fixtureBoundary } from "./helpers/personal-write-fixture.js";

// P0a synthetic contract probes only: these are neither natural tasks nor relevance labels.
// In particular, substring prefix matches below describe the legacy management contract;
// a future Discover exact-identifier channel must have its own stricter expectations.
const cleanup: Array<() => void> = [];
afterEach(() => { for (const close of cleanup.splice(0).reverse()) close(); });
const input = (eventId: string, text: string, patch: Partial<PersonalRecordInput> = {}): PersonalRecordInput => ({
  spaceId: "unified", kind: "fact", semanticKey: `synthetic-${eventId}`, text,
  purposes: ["delivery"], validUntil: null, caseId: null,
  source: { namespace: "memory-p0a-synthetic", eventId, revision: 1, actor: "owner", derivedFrom: [] }, ...patch,
});
async function fixture() {
  const db = new Database(":memory:");
  let time = 1_900_000_000_000;
  const vault = new PersonalVault(db, () => time);
  cleanup.push(() => { vault.dispose(); db.close(); });
  await vault.initialize("public-memory-p0a-synthetic-recovery");
  return { vault, advance: (ms: number) => { time += ms; }, now: () => time };
}
async function ready(vault: PersonalVault, input: PersonalRecordSearchInput = { spaceId: "unified" }) {
  await expect.poll(() => vault.searchRecords(input).state, { timeout: 5000, interval: 20 }).toBe("ready");
  const result = vault.searchRecords(input);
  if (result.state !== "ready") throw new Error("Synthetic search snapshot changed");
  return result;
}

it("P0a synthetic: legacy literals expose separated-term and exact-identifier limitations without changing search", async () => {
  const { vault } = await fixture();
  const texts = ["客户要求使用 openGauss 数据库", "版本 1.4.2 编号 DEC-0054 /docs/v1.md", "版本 1.4.20 编号 DEC-00540 /docs/v1.md.bak", "不要公网部署", "可以公网部署", "张 R C"];
  const records = texts.map((text, i) => vault.saveRecord(input(String(i), text)));
  const vectors: Array<[string, number[]]> = [
    ["客户 数据库", []], ["预算上限", []], ["数据库", [0]], ["OPENGAUSS", [0]],
    ["1.4.2", [1, 2]], ["DEC-0054", [1, 2]], ["/docs/v1.md", [1, 2]],
    ["不要公网部署", [3]], ["公网部署", [3, 4]], ["张", [5]], ["R", [5]],
  ];
  for (const [query, indices] of vectors) {
    expect((await ready(vault, { spaceId: "unified", query })).records.map(r => r.id).sort(), query)
      .toEqual(indices.map(i => records[i]!.id).sort());
  }
});

it("P0a synthetic: management search is not a confirmed purpose/case allowed-set baseline", async () => {
  const f = await fixture();
  const add = (name: string, patch: Partial<PersonalRecordInput> = {}, confirm = true) => {
    const value = input(name, `共同词 ${name}`, patch);
    const r = f.vault.saveRecord({ ...value, source: { ...value.source, actor: confirm ? "owner" : "model" } });
    return confirm ? f.vault.confirmRecord("unified", r.id, r.revision) : r;
  };
  const allowed = add("allowed"), candidate = add("candidate", {}, false);
  const otherPurpose = add("other-purpose", { purposes: ["maintenance"] });
  const otherCase = add("other-case", { caseId: "synthetic-other-case" });
  const expired = add("expired", { validUntil: f.now() + 1000 });
  f.advance(2000);
  const management = await ready(f.vault, { spaceId: "unified", query: "共同词" });
  expect(new Set(management.records.map(r => r.id))).toEqual(new Set([allowed, candidate, otherPurpose, otherCase, expired].map(r => r.id)));
  const active = await ready(f.vault, { spaceId: "unified", query: "共同词", includeInactive: false });
  expect(active.records.some(r => r.id === candidate.id)).toBe(true);
  expect(active.records.some(r => r.id === expired.id)).toBe(false);
  expect(f.vault.contextPreview("unified", "delivery", null).map(r => r.id)).toEqual([allowed.id]);
});

it("P0a synthetic: a nonmatching higher-priority confirmation changes selection through changeSequence", async () => {
  const { vault, now } = await fixture();
  const low = vault.saveRecord(input("background", "可公网部署", { semanticKey: "deployment" }));
  vault.confirmRecord("unified", low.id, low.revision);
  const highInput = input("current", "只在内网运行", { semanticKey: "deployment", kind: "context", validUntil: now() + 1000 });
  const high = vault.saveRecord({ ...highInput, source: { ...highInput.source, actor: "model" } });
  const before = await ready(vault, { spaceId: "unified", query: "公网部署" });
  expect(before.records.map(r => r.id)).toEqual([low.id]);
  expect(vault.contextPreview("unified", "delivery", null).map(r => r.id)).toEqual([low.id]);
  vault.confirmRecord("unified", high.id, high.revision);
  const after = await ready(vault, { spaceId: "unified", query: "公网部署" });
  expect(after.snapshot.restrictionSequence).toBe(before.snapshot.restrictionSequence);
  expect(after.snapshot.changeSequence).toBeGreaterThan(before.snapshot.changeSequence);
  expect(after.records.map(r => r.id)).toEqual([low.id]);
  expect(vault.contextPreview("unified", "delivery", null).map(r => r.id)).toEqual([high.id]);
});

it("P0a synthetic: expiry can change priority without a changeSequence write", async () => {
  const f = await fixture();
  const low = f.vault.saveRecord(input("background", "背景规则", { semanticKey: "deployment" }));
  f.vault.confirmRecord("unified", low.id, low.revision);
  const high = f.vault.saveRecord(input("temporary", "当前规则", { semanticKey: "deployment", kind: "context", validUntil: f.now() + 1000 }));
  f.vault.confirmRecord("unified", high.id, high.revision);
  const before = await ready(f.vault);
  expect(f.vault.contextPreview("unified", "delivery", null).map(r => r.id)).toEqual([high.id]);
  f.advance(1000);
  const after = await ready(f.vault);
  expect(after.snapshot).toEqual(before.snapshot);
  expect(f.vault.contextPreview("unified", "delivery", null).map(r => r.id)).toEqual([low.id]);
  expect(() => f.vault.searchRecords({ spaceId: "unified", purpose: "delivery" } as PersonalRecordSearchInput)).toThrow("参数");
});

it("P0a synthetic: actual Owner HTTP keeps recent literal search distinct from policy selection", async () => {
  const f = await r6Gateway();
  const base = "/v3/owner/personal/";
  try {
    expect((await f.request(base + "vault", owner, "POST", { action: "initialize", passphrase: "public-memory-http-synthetic-recovery" })).status).toBe(200);
    for (const [name, text] of [["first", "唯一主题 1.4.2"], ["second", "唯一主题 1.4.20"]]) {
      const response = await f.request(base + "records", owner, "POST", { expected: fixtureBoundary(f), record: input(name!, text!) });
      expect(response.status).toBe(201);
    }
    const path = base + "record-search?" + new URLSearchParams({ spaceId: "unified", query: "1.4.2" });
    expect((await f.request(path, source)).status).toBe(401);
    await expect.poll(async () => (await (await f.request(path, owner)).json() as { state: string }).state,
      { timeout: 5000, interval: 20 }).toBe("ready");
    const response = await f.request(path, owner);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const result = await response.json() as { records: Array<{ text: string; updatedAt: number; id: string }> };
    expect(result.records).toHaveLength(2);
    expect(result.records).toEqual([...result.records].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id)));
    expect((await f.request(base + "vault", owner, "POST", { action: "lock" })).status).toBe(200);
    expect((await f.request(path, owner)).status).toBe(423);
  } finally { await f.close(); }
});

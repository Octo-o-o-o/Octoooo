import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { expect, it } from "vitest";
import { validOwnerHttpContract } from "@anyvia/contracts/owner";
import type { PersonalRecord, PersonalRecordSearchResult } from "@anyvia/contracts/types";
import { owner, source, r6Gateway } from "./helpers/r6-gateway.js";

it("UPGRADE.T02.720 real search HTTP reports readiness, bounds pages and revokes stale cursors", { timeout: 30_000 }, async () => {
  const fixture = await r6Gateway(), base = "/v3/owner/personal/";
  const query = new URLSearchParams({ spaceId: "unified", limit: "10" });
  const search = async (parameters = query) => {
    const response = await fixture.request(base + "record-search?" + parameters, owner);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    const result = await response.json() as PersonalRecordSearchResult;
    expect(validOwnerHttpContract("personal-record-search", result)).toBe(true);
    if (result.state === "not_ready") expect("records" in result).toBe(false);
    return result;
  };
  const ready = async (parameters = query) => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const result = await search(parameters);
      if (result.state === "ready") return result;
      expect(["building", "stale"]).toContain(result.reason);
      await new Promise(done => setTimeout(done, 20));
    }
    throw new Error("Real search index did not become ready");
  };
  try {
    expect((await fixture.request(base + "record-search?" + query, source)).status).toBe(401);
    expect((await fixture.request(base + "record-search?" + query, owner)).status).toBe(423);
    expect((await fixture.request(base + "vault", owner, "POST", { action: "initialize", passphrase: "search-http-fixture-recovery" })).status).toBe(200);
    const created: PersonalRecord[] = [];
    for (let index = 0; index < 35; index++) {
      const response = await fixture.request(base + "records", owner, "POST", { expected: fixtureBoundary(fixture),  record: {
        spaceId: "unified", kind: "fact", semanticKey: `topic-${index}`, text: index % 2 ? `猫咪搜索机密 ${index}` : `Private REVIEW ${index}${index === 0 ? " literal%_value" : ""}`,
        source: { namespace: "search-http", eventId: `event-${index}`, revision: 1, actor: "owner", derivedFrom: [] },
        purposes: ["delivery"], validUntil: null, caseId: null,
      } });
      expect(response.status).toBe(201); created.push(await response.json() as PersonalRecord);
    }
    const first = await ready();
    expect(first.records).toHaveLength(10); expect(first.nextCursor).toBeTruthy();
    const seen = first.records.map(record => record.id);
    let cursor = first.nextCursor;
    while (cursor) {
      const page = await ready(new URLSearchParams({ spaceId: "unified", limit: "10", cursor }));
      expect(page.records.length).toBeLessThanOrEqual(10); seen.push(...page.records.map(record => record.id)); cursor = page.nextCursor;
    }
    expect(new Set(seen).size).toBe(35); expect(seen).toHaveLength(35);
    for (const [term, count] of [["猫", 17], ["猫咪", 17], ["搜索机密", 17], ["review", 18], ["%_", 1]] as const) {
      const page = await ready(new URLSearchParams({ spaceId: "unified", limit: "50", query: term }));
      expect(page.records).toHaveLength(count);
      expect(page.records.every(record => `${record.text}\n${record.semanticKey}`.toLocaleLowerCase().includes(term))).toBe(true);
    }
    for (const bad of ["limit=0", "limit=51", "limit=01", "includeInactive=maybe"]) {
      expect((await fixture.request(base + "record-search?spaceId=unified&" + bad, owner)).status).toBe(400);
    }
    const deleted = created[0]!;
    expect((await fixture.request(base + "record-actions", owner, "POST", { expected: fixtureBoundary(fixture),  action: "delete", spaceId: "unified", id: deleted.id, revision: deleted.revision })).status).toBe(200);
    expect((await fixture.request(base + "record-search?" + new URLSearchParams({ spaceId: "unified", limit: "10", cursor: first.nextCursor! }), owner)).status).toBe(409);
    const after = await ready(new URLSearchParams({ spaceId: "unified", limit: "50" }));
    expect(after.records).toHaveLength(34); expect(after.records.some(record => record.id === deleted.id)).toBe(false);
    const rebuilt = await fixture.request(base + "search-index", owner, "POST", { action: "rebuild", spaceId: "unified" });
    expect(rebuilt.status).toBe(200); expect(validOwnerHttpContract("personal-record-search", await rebuilt.json())).toBe(true);
    expect((await ready(new URLSearchParams({ spaceId: "unified", limit: "50" }))).records).toHaveLength(34);
    expect((await fixture.request(base + "search-index", source, "POST", { action: "rebuild", spaceId: "unified" })).status).toBe(401);
    expect((await fixture.request(base + "vault", owner, "POST", { action: "lock" })).status).toBe(200);
    expect((await fixture.request(base + "record-search?" + query, owner)).status).toBe(423);
  } finally { await fixture.close(); }
});

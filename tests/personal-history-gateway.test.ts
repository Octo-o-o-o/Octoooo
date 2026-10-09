import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { expect, it } from "vitest";
import { validOwnerHttpContract } from "@anyvia/contracts/owner";
import type { PersonalRecord, PersonalRecordHistory, PersonalRecordVersion } from "@anyvia/contracts/types";
import { owner, source, r6Gateway } from "./helpers/r6-gateway.js";

it("UPGRADE.T02.520 history HTTP is owner-only, paged, immutable and never current context authority", async () => {
  const fixture = await r6Gateway();
  const base = "/v3/owner/personal/";
  try {
    expect((await fixture.request(base + "record-history", source)).status).toBe(401);
    expect((await fixture.request(base + "vault", owner, "POST", { action: "initialize", passphrase: "history-http-recovery-test-phrase" })).status).toBe(200);
    const record = { spaceId: "unified", kind: "fact", semanticKey: "版本正文", text: "最初的敏感正文", purposes: ["delivery"], validUntil: null, caseId: null,
      source: { namespace: "history-http", eventId: "event-one", revision: 1, actor: "owner", derivedFrom: [] } };
    let current = await (await fixture.request(base + "records", owner, "POST", { expected: fixtureBoundary(fixture),  record })).json() as PersonalRecord;
    for (const text of ["第二版更正", "当前第三版"]) {
      const edited = await fixture.request(base + "records", owner, "POST", { expected: fixtureBoundary(fixture),  record: { ...record, text }, edit: { id: current.id, revision: current.revision } });
      expect(edited.status).toBe(200); current = await edited.json() as PersonalRecord;
    }
    const query = new URLSearchParams({ spaceId: "unified", id: current.id, limit: "1" });
    const response = await fixture.request(base + "record-history?" + query, owner);
    expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    const first = await response.json() as PersonalRecordHistory;
    expect(validOwnerHttpContract("personal-record-history", first)).toBe(true);
    expect(first).toMatchObject({ currentRevision: 3, highestRevision: 3, historyStartRevision: 1, earlierVersionsUnavailable: false });
    expect(first.entries.map(entry => entry.revision)).toEqual([3]);
    expect(JSON.stringify(first)).not.toContain("敏感正文");
    query.set("cursor", first.nextCursor!);
    const second = await (await fixture.request(base + "record-history?" + query, owner)).json() as PersonalRecordHistory;
    expect(second.entries.map(entry => entry.revision)).toEqual([2]);
    const versionPath = base + "record-version?" + new URLSearchParams({ spaceId: "unified", id: current.id, revision: "1" });
    const version = await (await fixture.request(versionPath, owner)).json() as PersonalRecordVersion;
    expect(validOwnerHttpContract("personal-record-version", version)).toBe(true);
    expect(version).toMatchObject({ historical: true, record: { revision: 1, text: record.text }, evidenceKind: "observed_write" });
    const context = await (await fixture.request(base + "context-preview?spaceId=unified&purpose=delivery", owner)).json() as { records: PersonalRecord[] };
    expect(context.records.map(item => item.text)).toEqual(["当前第三版"]);
    const device = await fixture.pair("history-reader");
    expect((await fixture.request(versionPath, device.token, "GET", undefined, device.id)).status).toBe(401);
    expect((await fixture.request(versionPath, source)).status).toBe(401);
    for (const limit of ["0", "01", "1e1", "51", "-1"]) {
      const invalid = new URLSearchParams({ spaceId: "unified", id: current.id, limit });
      expect((await fixture.request(base + "record-history?" + invalid, owner)).status).toBe(400);
    }
    query.set("cursor", first.nextCursor! + "x");
    expect([400, 409]).toContain((await fixture.request(base + "record-history?" + query, owner)).status);
    const otherSpace = await (await fixture.request(base + "spaces", owner, "POST", { expected: fixtureBoundary(fixture),  name: "隔离空间" })).json() as { id: string };
    expect((await fixture.request(versionPath.replace("spaceId=unified", `spaceId=${otherSpace.id}`), owner)).status).toBe(404);
    const deleted = await fixture.request(base + "record-actions", owner, "POST", { expected: fixtureBoundary(fixture),  action: "delete", spaceId: "unified", id: current.id, revision: current.revision });
    expect(deleted.status).toBe(200);
    expect((await fixture.request(versionPath, owner)).status).toBe(404);
    query.delete("cursor");
    expect((await fixture.request(base + "record-history?" + query, owner)).status).toBe(404);
    expect((await fixture.request(base + "vault", owner, "POST", { action: "lock" })).status).toBe(200);
    expect((await fixture.request(versionPath, owner)).status).toBe(423);
  } finally { await fixture.close(); }
});

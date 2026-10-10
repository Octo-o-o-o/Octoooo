import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { expect, it, vi } from "vitest";
import { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import { PersonalObligations } from "../apps/gateway/src/adapters/sqlite/personal-obligations.js";
import { owner, r6Gateway } from "./helpers/r6-gateway.js";

it("UPGRADE.T03.443 concurrent closure scans share a node-wide limit and release capacity after completion", async () => {
  const db = new Database(":memory:"), vault = new PersonalVault(db), pending: Promise<unknown>[] = [];
  try {
    await vault.initialize("public-closure-capacity-recovery");
    const expected = { ...vault.status(), nodeId: vault.status().nodeId! }, cases = new PersonalCases(db, vault);
    const c = cases.create({ clientId: randomUUID(), spaceId: "unified", rawStatement: "Concurrent review", expectations: [], hardConstraints: [] }, "owner", expected);
    const service = cases.obligations();
    for (let n = 0; n < 96; n++) {
      const o = service.create({ clientId: randomUUID(), caseId: c.id, caseRevision: 1, spaceId: c.spaceId, kind: "acceptance", statement: `Item ${n}`,
        sourceText: "Owner report", responsible: { kind: "owner", label: "Owner" }, dueAt: null }, "owner", expected);
      service.change(c.spaceId, c.id, o.id, 1, { kind: "resolve", reason: "Owner judgement" }, "owner", expected);
    }
    const input = { caseId: c.id, spaceId: c.spaceId, revision: 1, reason: "Review", acceptanceText: "My review", obligationSequence: service.sequence(), acceptedExceptions: [] };
    // Distinct route-style service instances must not each receive their own quota.
    pending.push(cases.obligations().prepareClosure(input, "owner", expected), cases.obligations().prepareClosure(input, "owner", expected));
    await expect(cases.obligations().prepareClosure(input, "owner", expected)).rejects.toMatchObject({ status: 429 });
    await Promise.all(pending);
    expect(await cases.obligations().prepareClosure(input, "owner", expected)).toMatchObject({ checked: 96 });
    expect(cases.get(c.spaceId, c.id).state).toBe("open");
  } finally { await Promise.allSettled(pending); vault.dispose(); db.close(); }
});

it.each(["node", "fastify"] as const)("UPGRADE.T03.442 real %s disconnected closure preparation stops scanning and leaves no witness", async transport => {
  const f = await r6Gateway(undefined, { transport }), base = "/v3/owner/personal/";
  const controller = new AbortController(); let restore = () => {};
  try {
    expect((await f.request(base + "vault", owner, "POST", { action: "initialize", passphrase: "public-closure-cancellation-recovery" })).status).toBe(200);
    const { nodeId, authorityEpoch, vaultGeneration, restrictionSequence } = await (await f.request(base + "vault", owner)).json();
    const expected = { nodeId, authorityEpoch, vaultGeneration, restrictionSequence };
    const cases = (f.gateway as unknown as { personalCases: PersonalCases }).personalCases, obligations = cases.obligations();
    const c = cases.create({ clientId: randomUUID(), spaceId: "unified", rawStatement: "Explicitly cancelled review", expectations: [], hardConstraints: [] }, "owner", expected);
    for (let n = 0; n < 400; n++) {
      const o = obligations.create({ clientId: randomUUID(), caseId: c.id, caseRevision: 1, spaceId: c.spaceId, kind: "acceptance", statement: `Review item ${n}`,
        sourceText: "Owner report", responsible: { kind: "owner", label: "Owner" }, dueAt: null }, "owner", expected);
      obligations.change(c.spaceId, c.id, o.id, 1, { kind: "resolve", reason: "Owner judgement" }, "owner", expected);
    }
    let started!: () => void; const scanning = new Promise<void>(resolve => { started = resolve; });
    let completion: Promise<unknown> | undefined, scanned = 0;
    const closureServices = new WeakSet<PersonalObligations>();
    const originalGet = PersonalObligations.prototype.get, originalPrepare = PersonalObligations.prototype.prepareClosure;
    const read = vi.spyOn(PersonalObligations.prototype, "get").mockImplementation(function (this: PersonalObligations, ...args) {
      const value = originalGet.apply(this, args);
      // The reminder worker also reads obligations. Only this closure scan may trigger cancellation.
      if (closureServices.has(this)) { scanned++; started(); }
      return value;
    });
    const prepare = vi.spyOn(PersonalObligations.prototype, "prepareClosure").mockImplementation(function (this: PersonalObligations, ...args) {
      closureServices.add(this);
      const pending = originalPrepare.apply(this, args); completion = pending; void pending.catch(() => undefined); return pending;
    });
    restore = () => { read.mockRestore(); prepare.mockRestore(); };
    const request = fetch(f.url + base + "case-actions", { method: "POST", signal: controller.signal, headers: {
      Authorization: `Bearer ${owner}`, "Content-Type": "application/json", "Octoooo-Protocol-Version": "1.1.0",
    }, body: JSON.stringify({ expected, action: "prepareClose", spaceId: c.spaceId, id: c.id, revision: 1, reason: "Review", acceptanceText: "My review",
      obligationSequence: obligations.sequence(), acceptedExceptions: [] }) });
    const rejected = expect(request).rejects.toThrow(); await scanning; controller.abort(); await rejected;
    expect(completion).toBeDefined(); await expect(completion!).rejects.toThrow("取消");
    expect(scanned).toBeLessThan(400);
    const db = (obligations as unknown as { db: Database.Database }).db;
    expect(db.prepare("SELECT * FROM personal_closure_witnesses").all()).toEqual([]);
    expect(cases.get(c.spaceId, c.id)).toMatchObject({ revision: 1, state: "open" });
  } finally { controller.abort(); restore(); await f.close(); }
});

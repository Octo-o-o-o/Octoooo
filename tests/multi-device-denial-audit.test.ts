import { expect, it } from "vitest";
import { request } from "node:https";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HostError } from "@anyvia/contracts/host";
import { auditedDecision } from "../apps/gateway/src/modules/execution/application/audited-decision.js";
import { ExecutionManagement } from "../apps/gateway/src/modules/execution/application/management.js";
import { executionFixture, fixtureScope, fixtureTime } from "./multi-device-fixture.js";
import { loopFixture } from "./multi-device-loop-fixture.js";

it("A12 rejected decisions retain only minimal durable audit and discard every prepared business write", async () => {
  const f = await executionFixture();
  try {
    await expect(auditedDecision(f.database, { ...fixtureScope(), requestId: "original-denied-request" }, [], "fixture.decision", unit => {
      unit.insert("memberships", { id: "must-not-exist", revision: "1", user_id: "must-not-exist", status: "active", role: "owner" });
      throw new HostError("AUTH_REVOKED");
    })).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_memberships WHERE id='must-not-exist'").get()).toEqual({ n: 0 });
    const stored = JSON.parse((f.raw.prepare("SELECT data FROM collaboration_audit WHERE operation='fixture.decision.denied'").get() as { data: string }).data);
    expect(stored).toEqual({ id: expect.any(String), revision: "1", actor_id: "alice", operation: "fixture.decision.denied", request_id: "original-denied-request", reason: "AUTH_REVOKED", at: fixtureTime });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
    f.raw.exec("CREATE TRIGGER fail_denial BEFORE INSERT ON collaboration_audit BEGIN SELECT RAISE(ABORT,'audit unavailable'); END;");
    await expect(auditedDecision(f.database, fixtureScope(), [], "fixture.decision", () => { throw new HostError("AUTH_REVOKED"); })).rejects.toThrow("audit unavailable");
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_audit").get()).toEqual({ n: 1 });
  } finally { await f.close(); }
});

it("A12 observer and node cannot mint control grants and their rejected original requests are durably audited", async () => {
  const f = await executionFixture();
  try {
    await f.database.transact(fixtureScope(), { reads: [{ name: "bob", table: "memberships", ids: ["bob"] }], apply: rows => ({ result: undefined, writes: [{ table: "memberships", expectedRevision: "1", value: { ...rows.get("bob")![0]!, revision: "2", role: "viewer" } }] }) });
    const management = new ExecutionManagement(f.database), grant = { id: "forged-control", actor_id: "bob", space_id: "default", operations: ["agent.invoke"], resources: ["node-a"], max_calls: "1", max_cost_micros: "1", expires_at: fixtureTime + 1000 };
    for (const actor of ["bob", "node-a"]) await expect(management.grant({ ...fixtureScope("tenant-a", actor), device: null, service: actor === "node-a", requestId: actor + "-denied-request" }, grant)).rejects.toMatchObject({ code: "AUTH_REVOKED" });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_grants WHERE id='forged-control'").get()).toEqual({ n: 0 });
    expect(f.raw.prepare("SELECT actor_id,operation FROM collaboration_audit ORDER BY actor_id").all()).toEqual([{ actor_id: "bob", operation: "execution.management.denied" }, { actor_id: "node-a", operation: "execution.management.denied" }]);
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
  } finally { await f.close(); }
});

it("A12 an actually authenticated mTLS Host cannot create a control grant over HTTP; refusal is audited without its body", async () => {
  const f = await loopFixture();
  try {
    const response = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = request(new URL("/v1/execution/host/grants", f.origin), { method: "POST", ca: readFileSync(join(f.temporary,"ca.crt")), cert: readFileSync(join(f.temporary,"client.crt")), key: readFileSync(join(f.temporary,"client.key")), minVersion: "TLSv1.3", headers: { "content-type": "application/json", "x-anyvia-tenant": "tenant-a", "x-anyvia-node": "node-a" } }, res => { let body = ""; res.setEncoding("utf8"); res.on("data", chunk => { body += chunk; }); res.once("end", () => resolve({ status: res.statusCode!, body })); });
      req.once("error", reject); req.setTimeout(5000, () => req.destroy(new Error("refusal did not finish"))); req.end(JSON.stringify({ arbitrary_secret: "body-must-not-enter-audit", grant: "self-authorize" }));
    });
    expect(response).toEqual({ status: 403, body: JSON.stringify({ error: "AUTH_REVOKED" }) });
    const row = f.raw.prepare("SELECT data FROM collaboration_audit WHERE operation='host.control.denied'").get() as { data: string };
    expect(JSON.parse(row.data)).toMatchObject({ actor_id: "node-a", reason: "AUTH_REVOKED" }); expect(row.data).not.toContain("body-must-not-enter-audit");
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 });
    expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_grants").get()).toEqual({ n: 1 });
  } finally { await f.close(); }
}, 20000);

import { SchedulerCoordinator } from "../apps/gateway/src/modules/execution/application/scheduler-coordinator.js";
import { hostDigest } from "../protocol/src/host-ticket.js";
import { HostPrepareQueue } from "../apps/gateway/src/adapters/host-transport/prepare-queue.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { executionSchema, executionTables } from "../apps/gateway/src/adapters/execution-schema.js";
import { PostgresExecutionDatabase } from "../apps/gateway/src/adapters/postgres/execution.js";
import { CommitUnknown } from "../apps/gateway/src/modules/execution/ports/database.js";
import { auditedDecision } from "../apps/gateway/src/modules/execution/application/audited-decision.js";
import { HostError } from "@anyvia/contracts/host";
import { seedExecution, executionFixture, fixtureScope, submission } from "../tests/multi-device-fixture.js";
import { ExecutionTransactions } from "../apps/gateway/src/modules/execution/application/transactions.js";
import { ScopedPayloadEncryption, ScopedKeyring } from "../apps/gateway/src/adapters/scoped-vault.js";

import { OwnedPostgresResources } from "./multi-device-owned-postgres.js";

const exec = promisify(execFile);
async function main(): Promise<void> {
  if (process.argv.includes("--help")) { process.stdout.write("tsx scripts/test-multi-device-postgres.ts --output <absolute-directory> --timeout-seconds <seconds> --seed <integer>\nStarts a uniquely labelled local PostgreSQL 17.11 container, tests application-role RLS/conformance, and removes only that container. Credentials stay in memory.\n"); return; }
  const arg = (name: string) => { const i = process.argv.indexOf(name); if (i < 0 || !process.argv[i + 1]) throw new Error(`Missing ${name}`); return process.argv[i + 1]!; };
  const output = resolve(arg("--output")), seconds = Number(arg("--timeout-seconds")), seed = Number(arg("--seed")); if (!Number.isSafeInteger(seed) || !Number.isFinite(seconds) || seconds < 30 || seconds > 1800) throw new Error("Invalid bounds"); mkdirSync(output, { recursive: false, mode: 0o700 });
  const name = `anyvia-md-pg-${randomBytes(6).toString("hex")}`, label = `anyvia.task=${name}`; const password = randomBytes(24).toString("hex"); const results: Array<{ id: string; status: string }> = [];
  const envFile = join(output, "container.env"); writeFileSync(envFile, `POSTGRES_PASSWORD=${password}\nPOSTGRES_USER=postgres\nPOSTGRES_DB=anyvia_test\n`, { mode: 0o600, flag: "wx" });
  const resources = new OwnedPostgresResources(name, output);
  let admin: Pool | undefined, app: Pool | undefined;
  const timeout = setTimeout(() => { void resources.close().catch(() => {}); }, seconds * 1000);
  try {
    await resources.prepare(); resources.launching();
    await exec("docker", ["run", "--detach", "--rm", "--name", name, "--label", label, "--env-file", envFile, ...resources.mountArgs(), "--publish", "127.0.0.1::5432", "--health-cmd", "pg_isready -U postgres -d anyvia_test", "--health-interval", "1s", "--health-timeout", "2s", "--health-retries", "30", "postgres:17.11-alpine"], { timeout: 30000 }); await resources.capture();
    const deadline = Date.now() + 30000;
    for (;;) { const state = await exec("docker", ["inspect", name, "--format", "{{.State.Health.Status}}"], { timeout: 5000 }); if (state.stdout.trim() === "healthy") break; if (Date.now() > deadline) throw new Error("PostgreSQL did not become healthy"); await new Promise(resolve => setTimeout(resolve, 1000)); }
    const port = (await exec("docker", ["port", name, "5432/tcp"], { timeout: 5000 })).stdout.trim().split(":").at(-1)!;
    const connection = { host: "127.0.0.1", port: Number(port), database: "anyvia_test", password, connectionTimeoutMillis: 5000, max: 4 };
    admin = new Pool({ ...connection, user: "postgres" }); await admin.query(executionSchema("postgres"));
    await admin.query(`CREATE ROLE anyvia_app LOGIN PASSWORD '${password}' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE; GRANT USAGE ON SCHEMA collaboration TO anyvia_app; GRANT SELECT ON collaboration.schema_version TO anyvia_app; GRANT EXECUTE ON FUNCTION collaboration.synchronous_ready() TO anyvia_app; GRANT EXECUTE ON FUNCTION collaboration.advance_clock(text,text,bigint,boolean) TO anyvia_app; GRANT EXECUTE ON FUNCTION collaboration.acquire_authority(text,text,boolean,boolean) TO anyvia_app; GRANT EXECUTE ON FUNCTION collaboration.acquire_authority_batch(text,text[],boolean,boolean) TO anyvia_app; GRANT SELECT,UPDATE ON collaboration.tenant_guard TO anyvia_app; GRANT SELECT,INSERT,UPDATE ON collaboration.clock_floor TO anyvia_app; ${Object.keys(executionTables).map(name => `GRANT SELECT,INSERT,UPDATE ON collaboration.${name} TO anyvia_app;`).join(" ")}`);
    await admin.query("INSERT INTO collaboration.tenant_guard(tenant_id,authority_id,quarantined) VALUES('tenant-a','authority-a',0),('tenant-b','authority-b',0)");
    app = new Pool({ ...connection, user: "anyvia_app" }); const database = new PostgresExecutionDatabase(app, false); await database.verifyRuntime(); await seedExecution(database); await seedExecution(database, "tenant-b"); results.push({ id: "A14.runtime-role-version", status: "PASS" });
    const f = await executionFixture(); const cloud = new ExecutionTransactions(database, new ScopedPayloadEncryption(f.keys), f.signer);
    try {
      const submitted = await cloud.submitTask(fixtureScope(), submission()); const again = await cloud.submitTask(fixtureScope(), submission()); assert.deepEqual(again, submitted);
      await assert.rejects(() => cloud.submitTask(fixtureScope(), { ...submission(), text: "different" })); await Promise.allSettled([cloud.reservePlacement(fixtureScope(), submitted.id, "scheduler-a"), cloud.reservePlacement(fixtureScope(), submitted.id, "scheduler-b")]);
      const count = await admin.query("SELECT count(*) AS n FROM collaboration.attempts WHERE tenant_id='tenant-a'"); assert.equal(count.rows[0].n, "1"); results.push({ id: "A05.A08.same-contract-original-identities", status: "PASS" });
      const bare = await app.connect(); try { assert.equal((await bare.query("SELECT * FROM collaboration.tasks")).rows.length, 0); await bare.query("BEGIN"); await bare.query("SELECT set_config('anyvia.tenant','tenant-a',true)"); assert.equal((await bare.query("SELECT DISTINCT tenant_id FROM collaboration.memberships")).rows[0].tenant_id, "tenant-a"); await bare.query("ROLLBACK"); assert.equal((await bare.query("SELECT * FROM collaboration.memberships")).rows.length, 0); await assert.rejects(() => bare.query("TRUNCATE collaboration.tasks")); await assert.rejects(() => bare.query("ALTER TABLE collaboration.tasks DISABLE ROW LEVEL SECURITY")); await assert.rejects(() => bare.query("INSERT INTO collaboration.tasks(tenant_id,id,revision,created_at,data,actor_id,space_id,client_request_id,state) VALUES('tenant-a','evil',1,1,'{}','alice','default','evil','queued')")); } finally { bare.release(); }
      results.push({ id: "A14.pool-rollback-missing-tenant-ddl-truncate", status: "PASS" });
      await database.transact({ ...fixtureScope("tenant-b"), service: true, device: null }, { reads: [], apply: () => ({ result: undefined, writes: [{ table: "streams", expectedRevision: null, value: { id: "foreign-only-stream", revision: "1", principal_id: "foreign-only", direction: "surface", generation: "1", position: "0" } }] }) });
      // Exercise the application's actual role, scoped RLS and deferred FK.
      // The server rejects the whole commit; neither the event nor its audit survives.
      const fkClient = await app.connect();
      try {
        await fkClient.query("BEGIN; SELECT set_config('anyvia.tenant','tenant-a',true)");
        await fkClient.query("INSERT INTO collaboration.audit(tenant_id,id,revision,created_at,data,actor_id,operation) VALUES('tenant-a','fk-original-audit',1,1,$1,'alice','fk-negative')", [JSON.stringify({ id: "fk-original-audit", revision: "1" })]);
        await fkClient.query("INSERT INTO collaboration.events(tenant_id,id,revision,created_at,data,stream_id,position,event_id) VALUES('tenant-a','fk-cross-tenant-event',1,1,$1,'foreign-only-stream',1,'fk-cross-tenant-event')", [JSON.stringify({ id: "fk-cross-tenant-event", revision: "1" })]);
        await assert.rejects(() => fkClient.query("COMMIT"), error => (error as { code?: string }).code === "23503");
      } finally { await fkClient.query("ROLLBACK"); fkClient.release(); }
      assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE id='fk-original-audit'")).rows[0].n, "0");
      assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.events WHERE id='fk-cross-tenant-event'")).rows[0].n, "0");
      results.push({ id: "A14.same-tenant-foreign-key-rejects-foreign-stream-and-rolls-back-original-audit", status: "PASS" });
      await assert.rejects(() => auditedDecision(database, { ...fixtureScope(), requestId: "pg-denied-original" }, [], "fixture.pg-decision", unit => { unit.insert("memberships", { id: "rejected-privilege", revision: "1", user_id: "rejected-privilege", status: "active", role: "owner" }); throw new HostError("AUTH_REVOKED"); }), { code: "AUTH_REVOKED" });
      assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.memberships WHERE id='rejected-privilege'")).rows[0].n, "0");
      const denial = JSON.parse((await admin.query("SELECT data FROM collaboration.audit WHERE operation='fixture.pg-decision.denied'")).rows[0].data);
      assert.equal(denial.request_id, "pg-denied-original"); assert.equal(denial.reason, "AUTH_REVOKED"); assert.equal(denial.actor_id, "alice");
      results.push({ id: "A12.same-pg-transaction-retains-denial-audit-with-zero-rejected-business-writes", status: "PASS" });
      const notifications: Array<{ tenant: string; node: string | null }> = []; await database.subscribeWake((tenant,node) => notifications.push({ tenant,node }));
      const relayOne = new HostPrepareQueue(database, () => fixtureScope().observedAt), relayTwo = new HostPrepareQueue(new PostgresExecutionDatabase(app, false), () => fixtureScope().observedAt);
      const draft = await cloud.taskPreparation(fixtureScope(), submitted.id), command = await relayOne.enqueue("tenant-a", "node-a", draft), queued = await relayTwo.pending("tenant-a", ["node-a"]); assert(queued.some(row => row.id === command)); const noticeUntil = Date.now()+1000; while(!notifications.some(value => value.tenant === "tenant-a" && value.node === "node-a") && Date.now()<noticeUntil) await new Promise(resolve=>setTimeout(resolve,20)); assert(notifications.some(value => value.tenant === "tenant-a" && value.node === "node-a"));
      await assert.rejects(() => relayTwo.respond("tenant-a", "node-a", "old-epoch", command, { attempt_id: draft.attempt_id!, binding_digest: hostDigest(draft.target), prepared_at: fixtureScope().observedAt }));
      const noticeBeforeReady = notifications.length;
      await relayTwo.respond("tenant-a", "node-a", "0", command, { attempt_id: draft.attempt_id!, binding_digest: hostDigest(draft.target), prepared_at: fixtureScope().observedAt }); await relayTwo.respond("tenant-a", "node-a", "0", command, { attempt_id: draft.attempt_id!, binding_digest: hostDigest(draft.target), prepared_at: fixtureScope().observedAt - 1 }); assert.equal((await relayOne.result("tenant-a", command))!.attempt_id, draft.attempt_id); assert.equal((await relayOne.result("tenant-a", command))!.prepared_at, fixtureScope().observedAt); assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.effects")).rows[0].n, "0"); const readyNoticeUntil = Date.now() + 1000; while (notifications.length <= noticeBeforeReady && Date.now() < readyNoticeUntil) await new Promise(resolve => setTimeout(resolve, 20)); assert(notifications.length > noticeBeforeReady, "committed prepare result must wake the waiting Hub"); results.push({ id: "A08.two-pg-relays-ready-does-not-create-an-effect", status: "PASS" });
      const wakeRow = JSON.parse((await admin.query("SELECT data FROM collaboration.host_prepares WHERE tenant_id='tenant-a' AND id=$1", [command])).rows[0].data);
      await new Promise(resolve => setTimeout(resolve, 50)); const noticeBeforeRollback = notifications.length;
      await assert.rejects(() => database.transact(fixtureScope(), { reads: [], apply: () => ({ result: "must-not-return", writes: [{ table: "host_prepares", expectedRevision: "999", value: { ...wakeRow, revision: "1000" } }] }) }), { code: "IDEMPOTENCY_CONFLICT" });
      await new Promise(resolve => setTimeout(resolve, 50)); assert.equal(notifications.length, noticeBeforeRollback);
      assert.deepEqual(JSON.parse((await admin.query("SELECT data FROM collaboration.host_prepares WHERE tenant_id='tenant-a' AND id=$1", [command])).rows[0].data), wakeRow);
      results.push({ id: "A08.A23.rolled-back-original-unit-publishes-no-wake-hint", status: "PASS" });
      await admin.query("REVOKE EXECUTE ON FUNCTION pg_catalog.pg_notify(text,text) FROM PUBLIC");
      const nextWakeRow = { ...wakeRow, revision: (BigInt(wakeRow.revision) + 1n).toString() };
      try {
        const result = await database.transact(fixtureScope(), { reads: [], apply: () => ({ result: "original-committed", writes: [{ table: "host_prepares", expectedRevision: wakeRow.revision, value: nextWakeRow }] }) });
        assert.equal(result, "original-committed");
        await new Promise(resolve => setTimeout(resolve, 50));
        assert.deepEqual(JSON.parse((await admin.query("SELECT data FROM collaboration.host_prepares WHERE tenant_id='tenant-a' AND id=$1", [command])).rows[0].data), nextWakeRow);
        assert.equal(notifications.length, noticeBeforeRollback);
        assert((await relayTwo.pending("tenant-a", ["node-a"])).every(row => row.id !== command));
        assert.equal((await relayOne.result("tenant-a", command))!.attempt_id, draft.attempt_id);
      } finally { await admin.query("GRANT EXECUTE ON FUNCTION pg_catalog.pg_notify(text,text) TO PUBLIC"); }
      results.push({ id: "A23.notification-failure-cannot-abort-committed-original-state-or-create-effect", status: "PASS" });
      let coordinatorTime = fixtureScope().observedAt;
      const scanOne = new SchedulerCoordinator(database, "scan-one", () => coordinatorTime), scanTwo = new SchedulerCoordinator(database, "scan-two", () => coordinatorTime);
      await scanOne.owns("tenant-a"); await scanTwo.owns("tenant-a"); coordinatorTime += 2001;
      const scanOwners = await Promise.all([scanOne.owns("tenant-a"), scanTwo.owns("tenant-a")]); assert.equal(scanOwners.filter(Boolean).length, 1);
      await scanOne.stop(); await scanTwo.stop(); results.push({ id: "A08.pg-scheduler-scan-lease-has-one-owner-no-effect", status: "PASS" });
      const referenceVector = async (store: typeof database | typeof f.database) => {
        await store.transact(fixtureScope(), { reads: [{ name: "node", table: "nodes", where: { id: "node-a" } }], apply: rows => { const row = rows.get("node")![0]!; return { result: undefined, writes: [{ table: "nodes", value: { ...row, revision: (BigInt(row.revision)+1n).toString(), test_refs: { members: [[["alice"]], null, ["bob", 7]] } }, expectedRevision: row.revision }] }; } });
        return store.transact(fixtureScope(), { readOnly: true, reads: [{ name: "node", table: "nodes", where: { id: "node-a" } }, { name: "members", table: "memberships", idsFrom: { read: "node", field: "test_refs.members" } }, { name: "vault", table: "vaults", idsFrom: { read: "members", field: "id", prefix: "private:" }, limit: 1, truncate: true }], apply: rows => ({ result: { members: rows.get("members")!.map(row=>row.id), vaults: rows.get("vault")!.map(row=>row.id) }, writes: [] }) });
      };
      assert.deepEqual(await referenceVector(database), await referenceVector(f.database)); results.push({ id: "A14.sqlite-pg-read-graph-nested-null-array-prefix-truncation", status: "PASS" });
      const nestedHint = await database.transact({ ...fixtureScope(), actor: "scheduler", device: null, service: true }, { readOnly: true, metadataOnly: true, reads: [{ name: "node", table: "nodes", where: { id: "node-a" } }, { name: "members", table: "memberships", idsFrom: { read: "node", field: "test_refs.members" } }], apply: rows => ({ result: rows.get("members")!.map(row => row.id), writes: [] }) });
      assert.deepEqual(nestedHint, ["alice", "bob"]); results.push({ id: "A14.metadata-nested-fallback-keeps-a-scoped-consistent-snapshot", status: "PASS" });
      for (const value of ["alice'; UPDATE collaboration.tenant_guard SET quarantined=1; --", "alice\\'; SELECT pg_sleep(10); --", "中文'\\$1\n"]) {
        const selected = await database.transact(fixtureScope(), { readOnly: true, reads: [{ name: "nodes", table: "nodes", where: { owner_id: value } }], apply: rows => ({ result: rows.get("nodes")!.length, writes: [] }) }); assert.equal(selected, 0);
      }
      assert.equal((await admin.query("SELECT sum(quarantined) AS n FROM collaboration.tenant_guard")).rows[0].n, "0");
      results.push({ id: "A14.batched-read-quoted-backslash-unicode-parameters-cannot-inject-sql", status: "PASS" });
      const singlePool = new Pool({ ...connection, user: "anyvia_app", max: 1 });
      const singleDatabase = new PostgresExecutionDatabase(singlePool, false);
      try {
        for (let i = 0; i < 20; i++) {
          const tenant = i % 2 ? "tenant-b" : "tenant-a";
          const values = await singleDatabase.transact(fixtureScope(tenant), { readOnly: true, reads: [{ name: "tasks", table: "tasks", where: { actor_id: "alice" }, limit: 10 }], apply: rows => ({ result: rows.get("tasks")!.map(row => row.id), writes: [] }) });
          assert.deepEqual(values, tenant === "tenant-a" ? [submitted.id] : []);
        }
        const bare = await singlePool.connect(); try { assert.equal((await bare.query("SELECT * FROM collaboration.tasks")).rowCount, 0); } finally { bare.release(); }
      } finally { await singleDatabase.close(); }
      results.push({ id: "A14.prepared-generic-plan-single-connection-alternating-tenants-no-leak", status: "PASS" });
      const admissionPool = new Pool({ ...connection, user: "anyvia_app", max: 8 }), admissionDb = new PostgresExecutionDatabase(admissionPool, false, Date.now);
      const blockers = await admin.connect(), admissionTenants = Array.from({ length: 6 }, (_, i) => `admission-${i}`);
      try {
        for (const tenant of admissionTenants) {
          await admin.query("INSERT INTO collaboration.tenant_guard(tenant_id,authority_id,quarantined) VALUES($1,'authority-a',0)", [tenant]);
          await blockers.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [`anyvia.execution:${tenant}`]);
        }
        const work = Promise.all(admissionTenants.map(tenant => admissionDb.transact({ ...fixtureScope(tenant), observedAt: Date.now() }, { reads: [], apply: () => ({ result: tenant, writes: [] }) })));
        const deadline = Date.now() + 3000;
        while (admissionPool.totalCount < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(admissionPool.totalCount, 2); assert.equal(admissionPool.waitingCount, 0);
        const hint = await admissionDb.transact({ ...fixtureScope(), actor: "scheduler", device: null, service: true }, { readOnly: true, metadataOnly: true, reads: [{ name: "nodes", table: "nodes", where: { id: "node-a" } }], apply: rows => ({ result: rows.get("nodes")!.length, writes: [] }) });
        assert.equal(hint, 1); assert.equal(admissionPool.waitingCount, 0);
        await blockers.query("SELECT pg_advisory_unlock_all()"); assert.deepEqual(await work, admissionTenants);
        await blockers.query("BEGIN; LOCK TABLE collaboration.scheduler_workers IN ACCESS EXCLUSIVE MODE");
        const renewals = Promise.all(admissionTenants.map(tenant => admissionDb.schedulerLease.touch(tenant, "lease-slot-worker", Date.now())));
        let blockedLeases = 0; const leaseDeadline = Date.now() + 3000;
        while (blockedLeases < 2 && Date.now() < leaseDeadline) { blockedLeases = Number((await admin.query("SELECT count(*) AS n FROM pg_stat_activity WHERE usename='anyvia_app' AND wait_event_type='Lock' AND query LIKE '%INSERT INTO collaboration.scheduler_workers%'")).rows[0].n); if (blockedLeases < 2) await new Promise(resolve => setTimeout(resolve, 20)); }
        assert.equal(blockedLeases, 2); assert.equal(admissionPool.waitingCount, 0);
        const whileRenewing = await admissionDb.transact({ ...fixtureScope(), actor: "scheduler", device: null, service: true }, { readOnly: true, metadataOnly: true, reads: [{ name: "nodes", table: "nodes", where: { id: "node-a" } }], apply: rows => ({ result: rows.get("nodes")!.length, writes: [] }) }); assert.equal(whileRenewing, 1);
        await blockers.query("COMMIT"); assert.equal((await renewals).length, 6);
        for (const tenant of admissionTenants) await blockers.query("SELECT pg_advisory_lock(hashtextextended($1,0))", ["anyvia.execution:" + tenant]);
        const draining = Promise.all(admissionTenants.map(tenant => admissionDb.transact({ ...fixtureScope(tenant), observedAt: Date.now() }, { reads: [], apply: () => ({ result: tenant, writes: [] }) })));
        let closed = false; const close = admissionDb.close().then(() => { closed = true; });
        await assert.rejects(() => admissionDb.transact(fixtureScope(), { reads: [], apply: () => ({ result: "late", writes: [] }) }), { code: "AUTH_REVOKED" });
        await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(closed, false);
        await blockers.query("SELECT pg_advisory_unlock_all()"); assert.deepEqual(await draining, admissionTenants); await close;
        assert.equal(admissionPool.totalCount, 0);
        results.push({ id: "A14.A23.close-drains-admitted-original-units-before-ending-pool", status: "PASS" });
      } finally { await blockers.query("ROLLBACK; SELECT pg_advisory_unlock_all()"); blockers.release(); await admissionDb.close(); }
      results.push({ id: "A14.cross-tenant-authority-wait-does-not-borrow-reconciliation-capacity", status: "PASS" });
      const auditValue = { id: "wire-rollback-audit", revision: "1", actor_id: "alice", operation: "wire-vector", object_id: "fixture", at: fixtureScope().observedAt, note: "quote' backslash\\ unicode中文" };
      const memberRow = JSON.parse((await admin.query("SELECT data FROM collaboration.memberships WHERE tenant_id='tenant-a' AND id='alice'")).rows[0].data);
      await assert.rejects(() => database.transact(fixtureScope(), { reads: [], apply: () => ({ result: "must-not-return", writes: [
        { table: "audit", value: auditValue, expectedRevision: null }, { table: "memberships", value: { ...memberRow, revision: "1000" }, expectedRevision: "999" }
      ] }) }), { code: "IDEMPOTENCY_CONFLICT" });
      assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE id='wire-rollback-audit'")).rows[0].n, "0");
      await database.transact(fixtureScope(), { reads: [], apply: () => ({ result: true, writes: [{ table: "audit", value: auditValue, expectedRevision: null }] }) });
      assert.deepEqual(JSON.parse((await admin.query("SELECT data FROM collaboration.audit WHERE id='wire-rollback-audit'")).rows[0].data), auditValue);
      results.push({ id: "A06.A14.single-wire-commit-stale-write-rolls-back-whole-unit-and-literals-remain-data", status: "PASS" });
      const clockTenant = "clock-current", liveClock = new PostgresExecutionDatabase(app, false, Date.now);
      await admin.query("INSERT INTO collaboration.tenant_guard(tenant_id,authority_id,quarantined) VALUES($1,'authority-a',0)", [clockTenant]);
      await seedExecution(liveClock, clockTenant, Date.now());
      const clockScope = { ...fixtureScope(clockTenant), observedAt: 0 }, holder = await app.connect();
      try {
        await holder.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [`anyvia.execution:${clockTenant}`]);
        let applied = false;
        const pendingClock = liveClock.transact(clockScope, { reads: [], apply: (_, time) => { applied = true; return { result: time, writes: [] }; } });
        await new Promise(resolve => setTimeout(resolve, 40)); assert.equal(applied, false);
        const release = (await holder.query("SELECT pg_advisory_unlock(hashtextextended($1,0)),floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS released", [`anyvia.execution:${clockTenant}`])).rows[0];
        assert((await pendingClock) >= Number(release.released) - 1, "authority clock must be sampled after acquiring the lock");
      } finally { holder.release(); }
      const beforeRejected = Date.now();
      await assert.rejects(() => liveClock.transact(clockScope, { reads: [], apply: () => { throw new Error("injected business rollback"); } }));
      const durableFloor = await admin.query("SELECT high_water FROM collaboration.clock_floor WHERE tenant_id=$1 AND clock_scope='actor:alice'", [clockTenant]);
      assert(Number(durableFloor.rows[0].high_water) >= beforeRejected - 1);
      results.push({ id: "A29.database-clock-after-authority-lock-and-floor-survives-business-rollback", status: "PASS" });
      await admin.query("CREATE FUNCTION collaboration.reject_clock_fixture() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.operation='deferred-clock-reject' THEN RAISE EXCEPTION 'deferred_clock_fixture'; END IF; RETURN NULL; END $$; CREATE CONSTRAINT TRIGGER reject_clock_fixture AFTER INSERT ON collaboration.audit DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION collaboration.reject_clock_fixture();");
      const beforeDeferred = Date.now();
      await assert.rejects(() => liveClock.transact(clockScope, { reads: [], apply: () => ({ result: "must-not-return", writes: [{ table: "audit", expectedRevision: null, value: { id: "deferred-floor-audit", revision: "1", actor_id: "alice", operation: "deferred-clock-reject", object_id: "fixture", at: Date.now() } }] }) }));
      assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE id='deferred-floor-audit'")).rows[0].n, "0");
      assert(Number((await admin.query("SELECT high_water FROM collaboration.clock_floor WHERE tenant_id=$1 AND clock_scope='actor:alice'", [clockTenant])).rows[0].high_water) >= beforeDeferred - 1);
      await admin.query("DROP TRIGGER reject_clock_fixture ON collaboration.audit; DROP FUNCTION collaboration.reject_clock_fixture()");
      results.push({ id: "A29.deferred-constraint-rejection-keeps-clock-and-rolls-back-all-business-writes", status: "PASS" });

      // Lose the response after PostgreSQL actually commits the original request.
      // The adapter must report uncertainty, and reconciliation must retain its ID.
      const lostPool = new Pool({ ...connection, user: "anyvia_app", max: 1 });
      let loseCommit = true;
      lostPool.on("connect", client => {
        const query = client.query.bind(client);
        client.query = ((...args: Parameters<typeof query>) => {
          const response = query(...args);
          if (typeof args[0] === "string" && /^COMMIT; SELECT pg_advisory_unlock/u.test(args[0]) && loseCommit) {
            loseCommit = false;
            return Promise.resolve(response).then(() => { throw new Error("injected response loss after durable COMMIT"); });
          }
          return response;
        }) as typeof client.query;
      });
      try {
        const lostDb = new PostgresExecutionDatabase(lostPool, false, Date.now);
        const originalId = "clock-original-commit-loss";
        await assert.rejects(() => lostDb.transact({ ...clockScope, requestId: originalId }, { reads: [], apply: () => ({ result: "must-not-return", writes: [{ table: "audit", expectedRevision: null, value: { id: originalId, revision: "1", actor_id: "alice", operation: "commit-loss-fixture", object_id: "fixture", at: Date.now() } }] }) }), error => error instanceof CommitUnknown && error.requestId === originalId);
        const reconciled = await admin.query("SELECT id FROM collaboration.audit WHERE tenant_id=$1 AND id=$2", [clockTenant, originalId]);
        assert.deepEqual(reconciled.rows, [{ id: originalId }]);
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.effects WHERE tenant_id=$1", [clockTenant])).rows[0].n, "0");
        assert.equal(await lostDb.transact(clockScope, { readOnly: true, reads: [{ name: "original", table: "audit", ids: [originalId] }], apply: rows => ({ result: rows.get("original")!.length, writes: [] }) }), 1);
        results.push({ id: "A06.A29.live-clock-commit-response-loss-reconciles-original-id-without-effect", status: "PASS" });
      } finally { await lostPool.end(); }

      const authorityHolder = await admin.connect();
      try {
        await authorityHolder.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [`anyvia.execution:${clockTenant}`]);
        let applied = false;
        const queuedRead = liveClock.transact(clockScope, { readOnly: true, reads: [{ name: "grant", table: "grants", ids: ["grant-a"] }], apply: rows => { applied = true; return { result: rows.get("grant")![0]!.state, writes: [] }; } });
        const until = Date.now() + 3000;
        while (Date.now() < until && !(await admin.query("SELECT 1 FROM pg_stat_activity WHERE usename='anyvia_app' AND wait_event='advisory'")).rowCount) await new Promise(resolve => setTimeout(resolve, 20));
        assert.equal(applied, false);
        await authorityHolder.query("UPDATE collaboration.grants SET data=jsonb_set(data::jsonb,'{state}','\"revoked\"'::jsonb)::text WHERE tenant_id=$1 AND id='grant-a'", [clockTenant]);
        await authorityHolder.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [`anyvia.execution:${clockTenant}`]);
        assert.equal(await queuedRead, "revoked", "a queued authority read must take its snapshot after the preceding revocation commits");
        await admin.query("UPDATE collaboration.grants SET data=jsonb_set(data::jsonb,'{state}','\"active\"'::jsonb)::text WHERE tenant_id=$1 AND id='grant-a'", [clockTenant]);
        results.push({ id: "A10.A14.live-clock-authority-wait-reads-committed-revocation", status: "PASS" });
      } finally { await authorityHolder.query("SELECT pg_advisory_unlock_all()"); authorityHolder.release(); }

      const batchMeasures: Array<{ group_size?: number; pipeline_read?: number }> = [], groupedClock = new PostgresExecutionDatabase(app, false, Date.now, (_, phases) => batchMeasures.push(phases));
      const batchKeys = new ScopedKeyring(); batchKeys.unlock({ id: "batch-test-key", tenant: clockTenant, owner: "alice", vault: "private:alice", authorizationGeneration: "1", key: randomBytes(32) });
      const groupedOriginal = new ExecutionTransactions(groupedClock, new ScopedPayloadEncryption(batchKeys), f.signer);
      const batchInput = (id: string) => ({ ...submission(id), deadline: Date.now() + 60000 });
      try {
        // Model trusted background units explicitly. Interactive API requests
        // now wait only for their own COMMIT, preserving the same domain rules.
        const backgroundScope = { ...clockScope, service: true };
        const duplicateInput = batchInput("grouped-duplicate");
        const duplicates = await Promise.all(Array.from({ length: 8 }, () => groupedOriginal.submitTask(backgroundScope, duplicateInput)));
        assert.equal(new Set(duplicates.map(task => task.id)).size, 1); assert(batchMeasures.some(phase => (phase.group_size ?? 0) > 1));
        await admin.query("CREATE FUNCTION collaboration.fail_batch_request() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.data::jsonb->>'request_id'='batch-reject' THEN RAISE EXCEPTION 'batch injected failure'; END IF; RETURN NEW; END; $$; CREATE TRIGGER fail_batch_request BEFORE INSERT ON collaboration.audit FOR EACH ROW EXECUTE FUNCTION collaboration.fail_batch_request();");
        const mixed = await Promise.allSettled([groupedOriginal.submitTask(backgroundScope, batchInput("batch-good-a")), groupedOriginal.submitTask({ ...backgroundScope, requestId: "batch-reject" }, batchInput("batch-bad")), groupedOriginal.submitTask(backgroundScope, batchInput("batch-good-b"))]);
        assert.deepEqual(mixed.map(item => item.status), ["fulfilled", "rejected", "fulfilled"]);
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.tasks WHERE tenant_id=$1 AND client_request_id='batch-bad'", [clockTenant])).rows[0].n, "0");
        await admin.query("DROP TRIGGER fail_batch_request ON collaboration.audit; DROP FUNCTION collaboration.fail_batch_request(); CREATE FUNCTION collaboration.pause_batch_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.data::jsonb->>'request_id'='batch-wait' THEN PERFORM pg_advisory_xact_lock(hashtextextended('test-batch-commit-proof',0)); END IF; RETURN NEW; END; $$; CREATE CONSTRAINT TRIGGER pause_batch_commit AFTER INSERT ON collaboration.audit DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION collaboration.pause_batch_commit();");
        const barrier = await admin.connect(); let settled = false, waitingCommit: Promise<unknown> | undefined;
        try {
          await barrier.query("SELECT pg_advisory_lock(hashtextextended('test-batch-commit-proof',0))");
          waitingCommit = Promise.all([groupedOriginal.submitTask({ ...backgroundScope, requestId: "batch-wait" }, batchInput("batch-wait-a")), groupedOriginal.submitTask({ ...backgroundScope, requestId: "batch-wait" }, batchInput("batch-wait-b"))]).then(value => { settled = true; return value; });
          void waitingCommit.catch(() => {}); // The bounded assertion/await below still fails on rejection.
          const deadline = Date.now() + 3000; let blocked = false;
          while (Date.now() < deadline) { blocked = Boolean((await admin.query("SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid=l.pid WHERE a.usename='anyvia_app' AND l.locktype='advisory' AND NOT l.granted AND l.classid=((hashtextextended('test-batch-commit-proof',0)>>32)&4294967295)::oid AND l.objid=(hashtextextended('test-batch-commit-proof',0)&4294967295)::oid")).rowCount); if (blocked) break; await new Promise(resolve => setTimeout(resolve, 20)); }
          assert(blocked); assert.equal(settled, false);
          assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.tasks WHERE tenant_id=$1 AND client_request_id IN ('batch-wait-a','batch-wait-b')", [clockTenant])).rows[0].n, "0");
          await barrier.query("SELECT pg_advisory_unlock(hashtextextended('test-batch-commit-proof',0))"); assert.equal((await waitingCommit as unknown[]).length, 2);
        } finally { await barrier.query("SELECT pg_advisory_unlock_all()"); if (waitingCommit) await Promise.allSettled([waitingCommit]); barrier.release(); }
        await admin.query("DROP TRIGGER pause_batch_commit ON collaboration.audit; DROP FUNCTION collaboration.pause_batch_commit();");
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.effects WHERE tenant_id=$1", [clockTenant])).rows[0].n, "0");
        results.push({ id: "A06.A14.grouped-original-idempotency-savepoint-isolation-and-no-result-before-commit", status: "PASS" });
        const readMeasureStart = batchMeasures.length;
        const readUnits = await Promise.allSettled([
          groupedOriginal.listTasks(clockScope),
          groupedOriginal.listTasks({ ...clockScope, actor: "not-a-member", device: null }),
          groupedClock.transact(clockScope, { readOnly: true, reads: [], apply: () => ({ result: "forbidden", writes: [{ table: "audit", expectedRevision: null, value: { id: "read-only-must-not-write", revision: "1" } }] }) }),
          groupedOriginal.listTasks(clockScope),
        ]);
        assert.deepEqual(readUnits.map(value => value.status), ["fulfilled", "rejected", "rejected", "fulfilled"]);
        assert(batchMeasures.slice(readMeasureStart).some(phase => (phase.group_size ?? 0) > 1 && typeof phase.pipeline_read === "number"));
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE tenant_id=$1 AND id='read-only-must-not-write'", [clockTenant])).rows[0].n, "0");
        results.push({ id: "A14.A31.grouped-authorized-reads-preserve-member-check-and-no-business-writes", status: "PASS" });
        const atomicTask = await groupedOriginal.submitTask(clockScope, batchInput("atomic-draft-pg"));
        const atomicPlacement = await groupedOriginal.reservePlacement(clockScope, atomicTask.id, "atomic-worker", [], undefined, true);
        assert(atomicPlacement.preparation); const sameDraft = await groupedOriginal.taskPreparation(clockScope, atomicTask.id);
        assert.deepEqual(atomicPlacement.preparation.target, sameDraft.target); assert.equal(atomicPlacement.preparation.attempt_id, sameDraft.attempt_id); assert.equal(atomicPlacement.preparation.operation, sameDraft.operation);
        const liveGrant = (await admin.query("SELECT revision FROM collaboration.grants WHERE tenant_id=$1 AND id='grant-a'", [clockTenant])).rows[0];
        await groupedOriginal.revokeAccess(clockScope, "grant-a", liveGrant.revision);
        await assert.rejects(() => groupedOriginal.authorizeAndRecordDelivery(clockScope, atomicTask.id, atomicPlacement.preparation!.operation, { attempt_id: atomicPlacement.preparation!.attempt_id!, binding_digest: hostDigest(atomicPlacement.preparation!.target), prepared_at: Date.now() }), { code: "AUTH_REVOKED" });
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.effects WHERE tenant_id=$1", [clockTenant])).rows[0].n, "0");
        results.push({ id: "A08.pg-atomic-reservation-draft-does-not-bypass-later-revocation", status: "PASS" });
      } finally { batchKeys.close(); }
      const pipelinePool = new Pool({ ...connection, user: "anyvia_app", max: 8 });
      let injection = "", pipelined = 0;
      pipelinePool.on("connect", client => {
        const query = client.query.bind(client);
        client.query = ((...args: Parameters<typeof query>) => {
          const forwarded = [...args] as Parameters<typeof query>;
          if (typeof forwarded[0] === "string" && injection === "next-read" && forwarded[0].includes("SAVEPOINT request_unit_1;")) { forwarded[0] = forwarded[0].replace("SAVEPOINT request_unit_1;", "SAVEPOINT request_unit_1; SELECT 1/0;"); injection = ""; }
          const commit = typeof forwarded[0] === "string" && /^COMMIT; SELECT pg_advisory_unlock/u.test(forwarded[0]);
          if (commit && injection === "before-commit") { forwarded[0] = "SELECT pg_advisory_xact_lock(hashtextextended('pipeline-final-commit-proof',0)); " + forwarded[0]; injection = ""; }
          const lose = commit && injection === "lose-commit"; if (lose) injection = "";
          const response = query(...forwarded);
          return lose ? Promise.resolve(response).then(() => { throw new Error("pipeline response loss after durable COMMIT"); }) : response;
        }) as typeof client.query;
      });
      const pipelineDb = new PostgresExecutionDatabase(pipelinePool, false, Date.now, (_, phases) => { if (typeof phases.pipelined_write_read === "number") pipelined++; });
      const pipelineScope = { ...clockScope, service: true };
      const auditPlan = (id: string, operation = "pipeline-fixture") => ({ reads: [], apply: () => ({ result: id, writes: [{ table: "audit" as const, expectedRevision: null, value: { id, revision: "1", actor_id: "alice", operation, object_id: "fixture", at: Date.now() } }] }) });
      try {
        const counters = await Promise.all(Array.from({ length: 8 }, () => pipelineDb.transact(pipelineScope, { reads: [{ name: "member", table: "memberships", ids: ["alice"] }], apply: rows => { const row = rows.get("member")![0]!, count = Number(row.pipeline_count ?? 0) + 1; return { result: count, writes: [{ table: "memberships", expectedRevision: row.revision, value: { ...row, revision: (BigInt(row.revision) + 1n).toString(), pipeline_count: count } }] }; } })));
        assert.deepEqual(counters, [1,2,3,4,5,6,7,8]); assert(pipelined >= 7);
        results.push({ id: "A14.pipelined-next-read-observes-real-preceding-SQL-write-same-connection", status: "PASS" });
        injection = "next-read";
        const readError = await Promise.allSettled(["pipe-read-a", "pipe-read-b", "pipe-read-c"].map(id => pipelineDb.transact(pipelineScope, auditPlan(id))));
        assert.deepEqual(readError.map(value => value.status), ["fulfilled","rejected","fulfilled"]);
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE id IN ('pipe-read-a','pipe-read-c')")).rows[0].n,"2");
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE id='pipe-read-b'")).rows[0].n,"0");
        results.push({ id: "A06.A14.pipelined-next-read-SQL-error-keeps-previous-unit-and-isolates-next-savepoint", status: "PASS" });
        await admin.query("CREATE FUNCTION collaboration.fail_pipeline_constraint() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.operation='pipeline-bad-constraint' THEN RAISE EXCEPTION 'pipeline_constraint_fixture'; END IF; RETURN NULL; END $$; CREATE CONSTRAINT TRIGGER fail_pipeline_constraint AFTER INSERT ON collaboration.audit DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION collaboration.fail_pipeline_constraint();");
        for (const bad of [1,2]) {
          const outcomes = await Promise.allSettled([0,1,2].map(index => pipelineDb.transact(pipelineScope, auditPlan(`pipe-constraint-${bad}-${index}`, index === bad ? "pipeline-bad-constraint" : "pipeline-fixture"))));
          assert.deepEqual(outcomes.map(value => value.status), [0,1,2].map(index => index === bad ? "rejected" : "fulfilled"));
          assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE id LIKE $1", [`pipe-constraint-${bad}-%`])).rows[0].n,"2");
        }
        await admin.query("DROP TRIGGER fail_pipeline_constraint ON collaboration.audit; DROP FUNCTION collaboration.fail_pipeline_constraint()");
        results.push({ id: "A06.A14.pipelined-middle-and-final-deferred-constraint-rejections-isolate-original-unit", status: "PASS" });
        let badSessionApplied = false;
        const guardedScope = { ...pipelineScope, session: { id: "fixture-session", generation: "1" } };
        const guards = await Promise.allSettled([pipelineDb.transact(guardedScope,auditPlan("pipe-session-a")), pipelineDb.transact({ ...guardedScope, actor: "bob" }, { ...auditPlan("pipe-session-b"), apply: () => { badSessionApplied=true; return auditPlan("pipe-session-b").apply(); } }), pipelineDb.transact(guardedScope,auditPlan("pipe-session-c"))]);
        assert.deepEqual(guards.map(value => value.status), ["fulfilled","rejected","fulfilled"]); assert.equal(badSessionApplied,false);
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE id='pipe-session-b'")).rows[0].n,"0");
        results.push({ id: "A14.pipelined-next-scope-rechecks-session-actor-before-callback", status: "PASS" });
        const barrier = await admin.connect(); let settled = false;
        try {
          await barrier.query("SELECT pg_advisory_lock(hashtextextended('pipeline-final-commit-proof',0))"); injection = "before-commit";
          const work = Promise.all(["pipe-commit-a","pipe-commit-b"].map(id => pipelineDb.transact(pipelineScope,auditPlan(id)))).then(value => { settled=true;return value; });
          void work.catch(() => {}); // Observed again by the required await after releasing the owned barrier.
          const until=Date.now()+3000; let blocked=false;
          while (Date.now()<until) { blocked=Boolean((await admin.query("SELECT 1 FROM pg_stat_activity WHERE usename='anyvia_app' AND wait_event='advisory' AND query LIKE 'SELECT pg_advisory_xact_lock%'")).rowCount);if(blocked)break;await new Promise(resolve=>setTimeout(resolve,20)); }
          assert(blocked);assert.equal(settled,false);assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE id IN ('pipe-commit-a','pipe-commit-b')")).rows[0].n,"0");
          await barrier.query("SELECT pg_advisory_unlock_all()");assert.equal((await work).length,2);
        } finally { await barrier.query("SELECT pg_advisory_unlock_all()");barrier.release(); }
        results.push({ id: "A06.A14.pipelined-results-withheld-until-actual-final-COMMIT", status: "PASS" });
        injection="lose-commit";
        const ids=["pipe-loss-a","pipe-loss-b"],lost=await Promise.allSettled(ids.map(id=>pipelineDb.transact({...pipelineScope,requestId:id},auditPlan(id))));
        lost.forEach((value,index)=>{assert.equal(value.status,"rejected");if(value.status==="rejected"){assert(value.reason instanceof CommitUnknown);assert.equal(value.reason.requestId,ids[index]);}});
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.audit WHERE id IN ('pipe-loss-a','pipe-loss-b')")).rows[0].n,"2");
        assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.effects WHERE tenant_id=$1",[clockTenant])).rows[0].n,"0");
        results.push({ id: "A06.A14.pipelined-lost-COMMIT-response-reconciles-each-original-ID-no-effect-replay", status: "PASS" });
      } finally { await pipelineDb.close(); }
      const sharedReaders = await Promise.all([app.connect(), app.connect()]);
      try {
        for (const reader of sharedReaders) await reader.query("SELECT pg_advisory_lock_shared(hashtextextended($1,0))", ["anyvia.execution:tenant-a"]);
        const readResult = await database.transact(fixtureScope(), { readOnly: true, reads: [], apply: () => ({ result: "shared-read", writes: [] }) }); assert.equal(readResult, "shared-read");
        let writerApplied = false; const exclusiveWriter = database.transact(fixtureScope(), { reads: [], apply: () => { writerApplied = true; return { result: "exclusive-write", writes: [] }; } });
        await new Promise(resolve => setTimeout(resolve, 30)); assert.equal(writerApplied, false);
        for (const reader of sharedReaders) await reader.query("SELECT pg_advisory_unlock_shared(hashtextextended($1,0))", ["anyvia.execution:tenant-a"]);
        assert.equal(await exclusiveWriter, "exclusive-write"); assert.equal(writerApplied, true);
      } finally { for (const reader of sharedReaders) { await reader.query("SELECT pg_advisory_unlock_all()"); reader.release(); } }
      results.push({ id: "A14.concurrent-shared-readers-block-exclusive-authority-writer", status: "PASS" });
      const metadataScope = { ...fixtureScope(), actor: "scheduler", device: null, service: true };
      const hint = await database.transact(metadataScope, { readOnly: true, metadataOnly: true, reads: [{ name: "tasks", table: "tasks", where: { state: "reserved" } }], apply: rows => ({ result: rows.get("tasks")!.length, writes: [] }) }); assert.equal(hint, 1);
      await assert.rejects(() => database.transact(fixtureScope(), { readOnly: true, metadataOnly: true, reads: [], apply: () => ({ result: 1, writes: [] }) }));
      await assert.rejects(() => database.transact(metadataScope, { readOnly: true, metadataOnly: true, reads: [{ name: "body", table: "agent_messages" }], apply: () => ({ result: 1, writes: [] }) }));
      await assert.rejects(() => database.transact(metadataScope, { readOnly: true, metadataOnly: true, reads: [], apply: () => ({ result: 1, writes: [{ table: "tasks", expectedRevision: null, value: { id: "forbidden-hint-write", revision: "1" } }] }) })); results.push({ id: "A14.metadata-hints-cannot-read-body-write-or-use-human-session", status: "PASS" });
      await database.transact(fixtureScope(), { reads: [{ name: "members", table: "memberships" }], apply: rows => { assert(rows.get("members")!.every(row => row.id === "alice" || row.id === "bob")); return { result: undefined, writes: [] }; } });
      const sync = new PostgresExecutionDatabase(app, true); await assert.rejects(() => sync.transact(fixtureScope(), { reads: [], apply: () => ({ result: 1, writes: [] }) })); results.push({ id: "A23.missing-sync-protection-refuses-writes", status: "PASS" });
      await admin.query("CREATE FUNCTION collaboration.fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END; $$; CREATE TRIGGER fail_audit BEFORE INSERT ON collaboration.audit FOR EACH ROW EXECUTE FUNCTION collaboration.fail_audit();");
      await assert.rejects(() => cloud.submitTask(fixtureScope(), submission("rollback-test"))); assert.equal((await admin.query("SELECT count(*) AS n FROM collaboration.tasks WHERE client_request_id='rollback-test'")).rows[0].n, "0"); results.push({ id: "A06.transaction-rollback-origin-vault-audit-stream", status: "PASS" });
    } finally { await f.close(); database.stopWake(); }
    writeFileSync(join(output, "results.json"), JSON.stringify({ schema: "anyvia.test-evidence/1", seed, database: "PostgreSQL 17.11", mode: "isolated-local", results, real_ha_failover: "NOT_RUN" }, null, 2));
    process.stdout.write(JSON.stringify({ status: "PASS", tests: results.length, output, real_ha_failover: "NOT_RUN" }) + "\n");
  } finally { clearTimeout(timeout); await app?.end(); await admin?.end(); await resources.close(); }
}
void main().catch(error => { process.stderr.write(JSON.stringify({ status: "FAIL", error: error instanceof Error ? error.name : "unknown", database_code: typeof error?.code === "string" ? error.code : null, routine: typeof error?.routine === "string" ? error.routine : null, assertion_location: error?.code === "ERR_ASSERTION" ? error.stack?.split("\n").find((line: string) => line.includes("test-multi-device-postgres.ts:")) : undefined }) + "\n"); process.exitCode = 1; });

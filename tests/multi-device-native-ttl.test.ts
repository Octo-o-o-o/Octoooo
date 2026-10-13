import { it, expect } from "vitest";
import { fork } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { fixtureScope, fixtureTime, submission } from "./multi-device-fixture.js";
import { HostedLifecycleTransactions } from "../apps/gateway/src/modules/personal/application/hosted-lifecycle.js";
import { HostedExecutionController } from "../apps/gateway/src/adapters/hosted-execution/controller.js";
import { HttpIaasAdapter } from "../apps/gateway/src/adapters/hosted-execution/http.js";
import { hostDigest } from "../protocol/src/host-ticket.js";
import { verifyNativeExpiry } from "../apps/gateway/src/adapters/hosted-execution/native-expiry.js";

it("A26 provider-native expiry survives complete business DB/Host outage; missing or mutable expiry cannot buy a VM", async () => {
  const f = await loopFixture(), configFile = join(f.temporary, "ttl-provider.json"), store = join(f.temporary, "ttl-provider-store.json");
  const started = Date.now(), deadline = fixtureTime + 2200;
  writeFileSync(configFile, JSON.stringify({ time: fixtureTime, store, key: join(f.temporary, "server.key"), cert: join(f.temporary, "server.crt"), ca: join(f.temporary, "ca.crt"), signing_key: f.signing.publicKey.export({ format: "pem", type: "spki" }) }), { mode: 0o600 });
  const child = fork(resolve("tests/fixtures/multi-device/native-ttl.cjs"), [configFile], { execArgv: [], env: { HOME: f.temporary, PATH: "/usr/bin:/bin" }, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let expiredResolve: () => void = () => {}; const expired = new Promise<void>(resolve => { expiredResolve = resolve; }); child.on("message", raw => { if ((raw as { kind: string }).kind === "expired") expiredResolve(); });
  let adapter: HttpIaasAdapter | undefined;
  try {
    const port = await new Promise<number>((resolve, reject) => { const timer = setTimeout(() => reject(new Error("provider readiness timeout")), 5000); child.once("error", reject); child.once("exit", () => reject(new Error("provider exited"))); child.on("message", raw => { const message = raw as { kind: string; port: number }; if (message.kind === "ready") { clearTimeout(timer); resolve(message.port); } }); });
    await f.database.transact(fixtureScope(), { reads: [{ name: "profile", table: "profiles", where: { id: "profile-a" } }], apply: rows => ({ result: undefined, writes: [
      { table: "profiles", expectedRevision: "1", value: { ...rows.get("profile")![0]!, revision: "2", hosted: true } },
      { table: "memberships", expectedRevision: null, value: { id: "cleanup-a", revision: "1", user_id: "cleanup-a", status: "active", role: "cleanup_service", cloud_accounts: ["fixture-cloud"], cloud_regions: ["fixture-region"], cloud_specification_digests: [hostDigest("spec")], cleanup_budget_micros: "10000" } },
      { table: "grants", expectedRevision: null, value: { id: "iaas-grant", revision: "1", actor_id: "alice", space_id: "default", scope: "infrastructure:fixture", active: true, expires_at: fixtureTime + 60000, operations: ["infrastructure.create"], resources: ["fixture-cloud"], max_calls: "1", max_cost_micros: "1000", calls_reserved: "0", calls_settled: "0", cost_reserved_micros: "0", cost_settled_micros: "0" } }
    ] }) });
    const task = await f.transactions.submitTask(fixtureScope(), submission("ttl-task")); const lifecycle = new HostedLifecycleTransactions(f.database, f.signer);
    const allocation = await lifecycle.createIntent(fixtureScope(), { id: "ttl-allocation", task_id: task.id, cloud_account: "fixture-cloud", region: "fixture-region", specification_digest: hostDigest("spec"), service_principal: "cleanup-a", max_cost_micros: "100", delete_volumes: false, deadline });
    const tls = { key: readFileSync(join(f.temporary, "client.key")), cert: readFileSync(join(f.temporary, "client.crt")), ca: readFileSync(join(f.temporary, "ca.crt")) }, endpoint = `https://127.0.0.1:${port}/bridge/`, clock = () => fixtureTime + Date.now() - started;
    const missing = new HttpIaasAdapter("fixture-cloud", endpoint, tls, false, clock); try { const denied = new HostedExecutionController(lifecycle, new Map([["fixture-cloud", missing]]), clock); await expect(denied.execute(fixtureScope(), allocation.id, "vm_create")).rejects.toMatchObject({ code: "CAPABILITY_UNVERIFIED" }); expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 0 }); } finally { missing.close(); }
    adapter = new HttpIaasAdapter("fixture-cloud", endpoint, tls, false, clock, true); const controller = new HostedExecutionController(lifecycle, new Map([["fixture-cloud", adapter]]), clock);
    const created = await controller.execute(fixtureScope(), allocation.id, "vm_create"); expect(created.state).toBe("running"); expect(created.native_expiry!.hard_stop_at).toBe(deadline); expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_effects").get()).toEqual({ n: 1 });
    expect(() => verifyNativeExpiry({ ...created.native_expiry, hard_stop_at: deadline + 1 }, allocation)).toThrow(); expect(() => verifyNativeExpiry({ ...created.native_expiry, non_extendable: false }, allocation)).toThrow(); expect(() => verifyNativeExpiry({ ...created.native_expiry, incarnation: "reused" }, allocation)).toThrow();
    // No Gateway, original database, Host, grants or vault are available below.
    await f.scheduler.stop(); await f.transport.stop(); await f.server.stop(); await f.database.close();
    await Promise.race([expired, new Promise<never>((_, reject) => { const timer = setTimeout(() => reject(new Error("native expiry failed")), 5000); timer.unref(); })]);
    const observed = await adapter.get((allocation.requests as Record<string, string>).vm_create!, String(allocation.incarnation)); expect(observed?.state).toBe("stopped"); expect(observed?.billing_stopped).toBe(true); expect(observed?.volumes_processed).toBe(false); expect(observed?.credentials_erased).toBe(false);
    const resource = JSON.parse(readFileSync(store, "utf8"))[(allocation.requests as Record<string, string>).vm_create!]; expect(resource.create_count).toBe(1); expect(resource.expired).toBe(true);
  } finally { adapter?.close(); if (child.exitCode === null) { const stopped = new Promise<void>(resolve => child.once("exit", () => resolve())); child.kill("SIGTERM"); await stopped; } await f.close(); }
}, 15000);

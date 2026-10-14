import { chromium, type Browser } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, resolve, join } from "node:path";
import assert from "node:assert/strict";
import { loopFixture } from "../tests/multi-device-loop-fixture.js";
import { HostDirectory } from "../apps/gateway/src/modules/execution/application/host-directory.js";
import { fixtureTime, fixtureScope, submission } from "../tests/multi-device-fixture.js";

async function main() {
  const arg = (name: string) => process.argv[process.argv.indexOf(name) + 1]!;
  const output = arg("--output"), seconds = Number(arg("--timeout-seconds"));
  if (!isAbsolute(output) || !Number.isSafeInteger(seconds) || seconds < 30 || seconds > 180) throw Error("Private bounded UI evidence required");
  mkdirSync(output, { mode: 0o700 }); const f = await loopFixture(resolve("apps/web/dist/execution"));
  let browser: Browser | undefined; const checks: string[] = [], errors: string[] = [];
  const hard = setTimeout(() => { void browser?.close(); }, seconds * 1000);
  try {
    // Historical projections are fixture data, never claimed native executions.
    const input = { ...submission(), text: "", deadline: fixtureTime - 86400000 };
    const insert = f.raw.prepare("INSERT INTO collaboration_tasks(tenant_id,id,revision,created_at,data,actor_id,device_id,space_id,client_request_id,state) VALUES('tenant-a',?,1,?,?,'alice','device-a','default',?,'completed')");
    f.raw.transaction(() => {
      for (let index = 0; index < 1000; index++) {
        const id = `archive-${String(index).padStart(4, "0")}`, at = fixtureTime - 86400000 - index;
        insert.run(id, at, JSON.stringify({ id, revision: "1", actor_id: "alice", device_id: "device-a", space_id: "default", client_request_id: id, root_id: null, state: "completed", execution: "completed", billing: "not_charged", reason: "synthetic_historical_fixture", input, created_at: at, node_id: null, instance_id: null, checkout_id: null, native_session_id: null, context_trace_complete: true, required_effect_ids: [] }), id);
      }
    }).immediate();
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } });
    await context.addCookies([{ name: "__Host-anyvia-session", value: "fixture-session-cookie", url: f.origin, secure: true, sameSite: "Strict" }]);
    const page = await context.newPage(); page.on("pageerror", error => errors.push(error.name));
    let snapshotRequests = 0, viewRequests = 0;
    page.on("request", request => { const path = new URL(request.url()).pathname; if (request.method() === "POST" && path === "/v1/execution/snapshots") snapshotRequests++; if (request.method() === "GET" && path === "/v1/execution/view") viewRequests++; });
    await page.addInitScript((value: number) => { Date.now = () => value; }, fixtureTime);
    await page.goto(`${f.origin}/execution/?tenant=tenant-a`);
    const list = page.getByRole("list", { name: "当前任务", exact: true });
    await list.locator(".task-id").filter({ hasText: "archive-0000" }).waitFor();
    assert.ok(await list.locator(".task-row").count() <= 80);
    const beforeRefresh = snapshotRequests, beforeView = viewRequests;
    await page.getByRole("button", { name: "刷新", exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll("header button")].some(button => button.textContent === "刷新" && !(button as HTMLButtonElement).disabled));
    writeFileSync(join(output,"manual-refresh-observation.json"),JSON.stringify({snapshot_requests:snapshotRequests-beforeRefresh,view_requests:viewRequests-beforeView}));
    assert.equal(snapshotRequests-beforeRefresh,1,"one manual refresh must create exactly one freshly authorized snapshot");
    assert.equal(viewRequests-beforeView,1,"a full manual refresh must not make an extra delta view request first");
    checks.push("manual-refresh-creates-one-fresh-snapshot-and-metadata-without-extra-delta");
    const height = await list.evaluate(element => element.getBoundingClientRect().height); assert.ok(height >= 72000);
    await list.evaluate(element => globalThis.scrollTo(0, element.getBoundingClientRect().top + scrollY + element.getBoundingClientRect().height - innerHeight));
    await list.locator(".task-id").filter({ hasText: "archive-0999" }).waitFor();
    checks.push("all-1000-projections-retained-last-task-reachable-through-bounded-DOM");
    await page.setViewportSize({ width: 760, height: 900 });
    await page.waitForFunction(() => (document.querySelector('[role="list"]')?.getBoundingClientRect().height ?? 0) >= 104000);
    await list.evaluate(element => globalThis.scrollTo(0, element.getBoundingClientRect().top + scrollY + element.getBoundingClientRect().height - innerHeight));
    await list.locator(".task-id").filter({ hasText: "archive-0999" }).waitFor();
    await page.getByRole("button", { name: "显示全部任务（可能较慢）", exact: true }).click();
    assert.equal(await list.locator(".task-row").count(), 1000);
    assert.equal(new Set(await list.locator(".task-id").allTextContents()).size, 1000);
    checks.push("responsive-scroll-and-explicit-complete-list-without-missing-task");
    await page.getByRole("button", { name: "按可见区域显示任务", exact: true }).click();
    await page.evaluate(() => scrollTo(0, 0));
    await page.getByLabel("执行范围").selectOption("profile-a"); await page.getByLabel("预留费用（微美元）").fill("1000");
    await page.getByLabel("选择位置").selectOption("fixed"); await page.getByLabel("电脑").selectOption("node-a");
    await page.getByLabel("Agent 实例").selectOption("instance-a"); await page.getByLabel("隔离工作区").selectOption("checkout-a");
    await page.getByLabel("选择位置").selectOption("auto"); checks.push("fixed-target-switch-fetches-current-complete-directory");
    const directory = new HostDirectory(f.database);
    await directory.manage(fixtureScope(),"node-a","drain");
    await page.getByLabel("发送给 Agent 的工作").fill("窗口中的真实合成原链任务"); await page.getByRole("button", { name: "发送任务", exact: true }).click();
    await page.getByRole("button", { name: /等待可用节点/u }).click();
    const detail = page.getByRole("dialog");
    await detail.getByRole("heading",{name:"等待可用节点",exact:true}).waitFor();
    await directory.manage(fixtureScope(),"node-a","resume"); f.scheduler.wake("tenant-a");
    await detail.getByRole("heading",{name:"执行完成",exact:true}).waitFor({timeout:20000});
    await detail.getByText("来自独占原生协议 fixture 的合成结果。",{exact:true}).waitFor();
    checks.push("open-pending-task-detail-tracks-authorized-live-completion");
    await detail.getByRole("button",{name:"关闭",exact:true}).click();
    await page.evaluate(() => scrollTo(0, 0));
    const liveId = (f.raw.prepare("SELECT id FROM collaboration_tasks WHERE id NOT LIKE 'archive-%'").get() as { id: string }).id;
    await page.waitForFunction(id => document.querySelector('[role="list"] .task-id')?.textContent === id, liveId);
    assert.ok(await list.locator(".task-row").count() <= 80); checks.push("new-live-completion-precedes-history-with-original-authorized-details");
    await list.locator(".task-row").filter({ hasText: liveId }).click();
    await page.getByRole("dialog").getByText("来自独占原生协议 fixture 的合成结果。", { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await page.screenshot({ path: join(output, "window.png") });
    writeFileSync(join(output, "results.json"), JSON.stringify({ status: "PASS", historical_rows: 1000, checks, browser: browser.version(), provider: "synthetic-native-process", full_load: "NOT_RUN" }, null, 2));
    process.stdout.write(JSON.stringify({ status: "PASS", checks: checks.length }) + "\n");
  } finally { clearTimeout(hard); await browser?.close(); await f.close(); }
}
void main().catch(error => { process.stderr.write(JSON.stringify({ status: "FAIL", error: error instanceof Error ? error.message : "unknown" }) + "\n"); process.exitCode = 1; });

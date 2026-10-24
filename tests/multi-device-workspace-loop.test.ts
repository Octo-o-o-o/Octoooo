import { test, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { request } from "node:https";
import type { ExecutionConnector, NativeEvidence } from "@anyvia/connector-api/execution";
import type { ExecutionTicket, NativeApproval } from "@anyvia/contracts/host";
import { loopFixture } from "./multi-device-loop-fixture.js";
import { fixtureScope, submission } from "./multi-device-fixture.js";
import { NativeRpcConnector } from "../apps/agent-host/src/native-rpc.js";
import { WorkspaceConnector } from "../apps/agent-host/src/workspace-connector.js";

test("A20 workspace prerequisite is an original PersonalDispatch; real Git checkout and patch preserve concurrent source edits", async () => {
  let checkout = "", source = "", sourceHead = "", sourceDiff = "";
  let concurrentEdit = false;
  const git = realpathSync(execFileSync(process.platform === "win32" ? "where.exe" : "which", ["git"], { encoding: "utf8" }).trim().split(/\r?\n/)[0]!), digest = (file: string) => "sha256:" + createHash("sha256").update(readFileSync(file)).digest("hex");
  const f = await loopFixture(undefined, false, false, (home, db) => {
    const root = realpathSync(home), parent = join(root, "checkouts"), privateHome = join(root, "workspace-home"); mkdirSync(parent, { mode: 0o700 }); mkdirSync(privateHome, { mode: 0o700 });
    // Exercise real Git operations without making the delivery deadline depend on
    // the size of the developer's repository or its unrelated in-flight files.
    const seed = join(root, "seed"), hooks = join(root, "empty-hooks");
    mkdirSync(hooks, { mode: 0o700 });
    execFileSync(git, ["-c", "init.templateDir=", "init", "--quiet", seed], { stdio: "pipe", timeout: 20000 });
    writeFileSync(join(seed, "README.md"), "Synthetic workspace fixture\n");
    writeFileSync(join(seed, "tracked.txt"), "Second tracked fixture file\n");
    execFileSync(git, ["-C", seed, "add", "--force", "--", "README.md", "tracked.txt"], { stdio: "pipe", timeout: 20000 });
    execFileSync(git, ["-C", seed, "-c", `core.hooksPath=${hooks}`, "-c", "user.name=Anyvia Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "Synthetic workspace base"], { stdio: "pipe", timeout: 20000 });
    source = join(root, "source"); execFileSync(git, ["clone", "--shared", "--no-checkout", seed, source], { stdio: "pipe", timeout: 20000 }); sourceHead = execFileSync(git, ["-C", source, "rev-parse", "HEAD"], { encoding: "utf8" }).trim(); checkout = join(parent, "isolated"); writeFileSync(join(source, "existing-user-work.txt"), "retained user work"); sourceDiff = execFileSync(git, ["-C", source, "diff", "--name-only", sourceHead, "--", "README.md"], { encoding: "utf8" });
    for (const [table, id, patch] of [["profiles", "profile-a", { workspace_prerequisite: true }], ["checkouts", "checkout-a", { provisioned: false, root_id: "root-a", repository_id: "repository-a", relative_path: "isolated", base_commit: sourceHead }]] as const) {
      const row = JSON.parse((db.raw.prepare(`SELECT data FROM collaboration_${table} WHERE id=?`).get(id) as { data: string }).data); db.raw.prepare(`UPDATE collaboration_${table} SET data=? WHERE id=?`).run(JSON.stringify({ ...row, ...patch }), id);
    }
    const grant = JSON.parse((db.raw.prepare("SELECT data FROM collaboration_grants WHERE id='grant-a'").get() as { data: string }).data); db.raw.prepare("INSERT INTO collaboration_grants(tenant_id,id,revision,created_at,data,actor_id,space_id,scope) VALUES('tenant-a','workspace-grant',1,1,?,'alice','default','workspace:checkout-a')").run(JSON.stringify({ ...grant, id: "workspace-grant", scope: "workspace:checkout-a", operations: ["workspace.write"], resources: ["checkout-a"] }));
    const workspace = new WorkspaceConnector({ root_id: "root-a", repository_id: "repository-a", checkout_id: "checkout-a", repository: source, checkout_parent: parent, checkout, commit: sourceHead, home: privateHome, git_executable: git, git_digest: digest(git) }, (ticket, path, id) => {
      // The patch was prepared, and its artifact write has not committed yet.
      // A concurrent editor changes the original source at this exact boundary.
      writeFileSync(join(source, "existing-user-work.txt"), "retained user work\nconcurrent edit");
      writeFileSync(join(source, "README.md"), "concurrent tracked-file edit"); concurrentEdit = true;
      return f.transport.uploadArtifact(ticket, path, id);
    });
    let native: NativeRpcConnector | undefined;
    const composite: ExecutionConnector & { onEvidence: ((ticket: ExecutionTicket, evidence: NativeEvidence) => void) | undefined; onApproval: ((ticket: ExecutionTicket, approval: NativeApproval) => void) | undefined } = {
      id: "workspace-native-fixture", capabilities: { ...workspace.capabilities, approvals: true, operations: ["checkout_create", "patch_export", "create", "append", "resume", "cancel"] }, onEvidence: undefined, onApproval: undefined,
      prepare: ticket => { if (ticket.target.target_kind === "workspace") return workspace.prepare(ticket); if (!native) native = new NativeRpcConnector({ provider: "codex", executable: process.execPath, executable_digest: digest(process.execPath), args: [resolve("tests/fixtures/multi-device/native-rpc.cjs")], cwd: checkout, runtime_home: join(home, "runtime"), instance_id: "instance-a", connector_revision: "connector-1", checkout_id: "checkout-a", model: null }); native.onEvidence = composite.onEvidence; native.onApproval = composite.onApproval; return native.prepare(ticket); },
      query: ticket => ticket.target.target_kind === "workspace" ? workspace.query(ticket) : native?.query(ticket) ?? Promise.resolve(null), close: async () => { await workspace.close(); await native?.close(); }
    }; return composite;
  });
  const post = (task: string, value: unknown) => new Promise<{ status: number; data: unknown }>((resolve, reject) => {
    const bytes = Buffer.from(JSON.stringify(value)), req = request(`${f.origin}/v1/execution/tasks/${task}/workspace`, { method: "POST", ca: readFileSync(join(f.temporary, "ca.crt")), headers: { "x-anyvia-tenant": "tenant-a", cookie: "__Host-anyvia-session=fixture-session-cookie", "x-anyvia-csrf": "fixture-csrf", origin: f.origin, "content-type": "application/json", "content-length": String(bytes.length) } }, response => { let raw = ""; response.on("data", part => raw += part); response.on("end", () => resolve({ status: response.statusCode!, data: JSON.parse(raw) })); }); req.once("error", reject); req.end(bytes);
  });
  try {
    await expect.poll(() => JSON.parse((f.raw.prepare("SELECT data FROM collaboration_nodes WHERE id='node-a'").get() as { data: string }).data).connection_epoch, { timeout: 5000 }).not.toBe("0");
    const task = await f.transactions.submitTask(fixtureScope(), submission("workspace-loop-" + randomUUID())); expect(task.state).toBe("waiting_prerequisite"); expect(f.raw.prepare("SELECT count(*) AS n FROM collaboration_attempts").get()).toEqual({ n: 0 });
    const intent = { request_id: randomUUID(), checkout_id: "checkout-a", operation: "checkout_create" }; const recorded = await post(task.id, intent); expect(recorded.status, JSON.stringify(recorded.data)).toBe(202);
    try { await expect.poll(async () => (await f.transactions.taskDetail(fixtureScope(), task.id)).task.state, { timeout: 20000 }).toBe("completed"); } catch (cause) { const draft = await f.transactions.taskPreparation(fixtureScope(), task.id); let diagnostic = ""; try { await f.server.requestPrepare("tenant-a", "node-a", draft); } catch (error) { diagnostic = String(error); } throw new Error(JSON.stringify({ effects: f.raw.prepare("SELECT operation,state FROM collaboration_effects").all(), receipts: f.raw.prepare("SELECT phase,outcome FROM collaboration_receipts").all(), exists: existsSync(checkout), diagnostic }), { cause }); } expect(existsSync(join(checkout, "README.md"))).toBe(true);
    writeFileSync(join(checkout, "README.md"), readFileSync(join(checkout, "README.md"), "utf8") + "\nSYNTHETIC WORKSPACE PATCH\n");
    expect((await post(task.id, { request_id: randomUUID(), checkout_id: "checkout-a", operation: "patch_export" })).status).toBe(202);
    await expect.poll(async () => (await f.transactions.taskDetail(fixtureScope(), task.id)).task.artifacts.length, { timeout: 20000 }).toBe(1);
    expect(execFileSync(git, ["-C", source, "rev-parse", "HEAD"], { encoding: "utf8" }).trim()).toBe(sourceHead); expect(execFileSync(git, ["-C", source, "diff", "--name-only", sourceHead, "--", "README.md"], { encoding: "utf8" })).toBe(sourceDiff); expect(concurrentEdit).toBe(true); expect(readFileSync(join(source, "existing-user-work.txt"), "utf8")).toBe("retained user work\nconcurrent edit"); expect(readFileSync(join(source, "README.md"), "utf8")).toBe("concurrent tracked-file edit");
    const operations = f.raw.prepare("SELECT operation,target_kind,personal_dispatch_id FROM collaboration_effects ORDER BY created_at,id").all() as Array<{ operation: string; target_kind: string; personal_dispatch_id: string | null }>;
    expect(operations.filter(row => row.target_kind === "workspace").map(row => row.operation).sort()).toEqual(["checkout_create", "patch_export"]); expect(operations.filter(row => row.target_kind === "workspace").every(row => row.personal_dispatch_id)).toBe(true);
  } finally { await f.close(); }
}, 60000);

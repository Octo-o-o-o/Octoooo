import { createServer } from "node:net";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import Database from "better-sqlite3";
import { AgentInput, controlMessageView } from "../src/agent-input.js";
import { CodexControl } from "../src/adapters/codex-control.js";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close((error) => error ? reject(error) : resolve((address as { port: number }).port));
    });
    server.on("error", reject);
  });
}

function waitOpen(url: string, timeoutMs: number): Promise<void> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = new WebSocket(url);
      const timer = setTimeout(() => socket.terminate(), 2000);
      socket.once("open", () => { clearTimeout(timer); socket.close(); resolve(); });
      socket.once("error", () => {
        clearTimeout(timer);
        if (Date.now() - started > timeoutMs) reject(new Error("app-server listen timeout"));
        else setTimeout(attempt, 250);
      });
    };
    attempt();
  });
}

async function until(label: string, timeoutMs: number, check: () => Promise<boolean> | boolean): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`timeout waiting for ${label}`);
}

async function main(): Promise<void> {
  const workspace = mkdtempSync(join(tmpdir(), "anyvia-voice-steer-"));
  writeFileSync(join(workspace, "AGENTS.md"), "只回答用户问题。不要修改文件、不要运行命令、不要调用工具。\n");
  const port = await freePort();
  const endpoint = `ws://127.0.0.1:${port}/`;
  const child: ChildProcess = spawn("codex", ["app-server", `--listen=${endpoint.replace(/\/$/, "")}`], {
    cwd: workspace,
    stdio: ["ignore", "ignore", "ignore"],
    env: process.env,
  });
  const db = new Database(join(workspace, "db"));
  const service = new AgentInput(db, () => "binding-1", (url) => new CodexControl(url));
  const proofDir = resolve(process.argv[2] ?? join("artifacts", `voice-native-${Date.now()}`));
  mkdirSync(proofDir, { recursive: true });
  const proof = join(proofDir, "native-steer-proof.json");
  try {
    await waitOpen(endpoint.replace(/\/$/, ""), 20000);
    const project = service.register({ name: "steer-proof", cwd: workspace, endpoint, exclusive_runtime: true });
    service.grant({ device_id: "phone", project_id: project.id, steer: true, expires_at: Date.now() + 600000 });
    const first = service.submit("phone", {
      request_id: randomUUID(), project_id: project.id, workspace_revision: project.workspace,
      text: "请不要修改任何文件。先只回复一行 ANYVIA_VOICE_STEER_WAIT，然后继续用中文慢慢解释只读沙箱，至少写六段。不要提交、不要删除。",
    });
    await until("first delivered", 30000, async () => { await service.settled(); return service.get("phone", first.id).state === "delivered"; });
    const expected = service.get("phone", first.id).native_turn;
    if (!expected) throw new Error("missing native turn");
    const steered = service.submit("phone", { request_id: randomUUID(), session_id: first.session_id, text: "补充：请在回答末尾加上标记 ANYVIA_VOICE_STEER_OK。不要修改文件。" });
    await service.settled();
    if (service.get("phone", steered.id).state !== "queued") throw new Error(`steer candidate not queued: ${service.get("phone", steered.id).state}`);
    await service.action("phone", { action_id: randomUUID(), request_id: steered.id, revision: service.get("phone", steered.id).revision, action: "steer", expected_turn_id: expected });
    const afterSteer = service.get("phone", steered.id);
    if (afterSteer.state !== "delivered" || afterSteer.reason !== "steered" || afterSteer.native_turn !== expected) {
      throw new Error(`steer did not consume once: ${JSON.stringify(afterSteer)}`);
    }
    const mismatch = service.submit("phone", { request_id: randomUUID(), session_id: first.session_id, text: "错误轮次不应发送。不要修改文件。" });
    await service.settled();
    let mismatchRejected = false;
    await service.action("phone", { action_id: randomUUID(), request_id: mismatch.id, revision: service.get("phone", mismatch.id).revision, action: "steer", expected_turn_id: "wrong-turn" }).catch((error: unknown) => {
      if (!(error instanceof Error) || !error.message.includes("当前轮")) throw error;
      mismatchRejected = true;
    });
    if (!mismatchRejected) throw new Error("wrong turn must be explicitly rejected");
    if (service.get("phone", mismatch.id).state !== "queued") throw new Error("wrong turn must remain queued");
    await until("steered turn complete", 180000, async () => {
      service.tick(); await service.settled();
      return service.get("phone", first.id).state === "completed" && service.get("phone", steered.id).state === "completed";
    });
    await until("FIFO followup complete", 90000, async () => {
      service.tick(); await service.settled();
      return service.get("phone", mismatch.id).state === "completed";
    });
    const completeSteer = service.get("phone", steered.id);
    if (!completeSteer.result.includes("ANYVIA_VOICE_STEER_OK") || completeSteer.native_turn !== expected) throw new Error("steer result or turn mismatch");
    if (service.get("phone", mismatch.id).native_turn === expected) throw new Error("FIFO followup reused active turn");
    writeFileSync(proof, JSON.stringify({
      layer: "real-local-codex-app-server-steer",
      schema: { cli: execFileSync("codex", ["--version"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(), steerResponse: "{ turnId }", turnsList: "thread/turns/list" },
      nativeThread: service.messages("phone", first.session_id).session.native_id,
      first: controlMessageView(service.get("phone", first.id)),
      steered: controlMessageView(service.get("phone", steered.id)),
      mismatch: controlMessageView(service.get("phone", mismatch.id)),
    }, null, 2));
    process.stdout.write(`${proof}\n`);
  } finally {
    await service.stop(); db.close();
    child.kill("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (child.exitCode === null) child.kill("SIGKILL");
    rmSync(workspace, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});

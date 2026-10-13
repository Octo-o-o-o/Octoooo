import { testChildStopper } from "../src/test-support/stop-child.js";
import { execFileSync, spawn, spawnSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { r6Gateway, source } from "./helpers/r6-gateway.js";

const root = process.cwd();
const shared = join(root, "firmware/shared/octo_assistant");
const idfCjson = join(process.env.IDF_PATH ?? join(homedir(), ".espressif/esp-idf-v5.5.5"), "components/json/cJSON");
// Host protocol tests can use the repository's hash-pinned cJSON when ESP-IDF
// is absent; this does not claim a physical firmware/toolchain build.
const cjson = existsSync(join(idfCjson,"cJSON.c")) ? idfCjson : join(root,"examples/architecture/c-host/vendor");
const cc = process.env.CC ?? "cc";
const compilerReady = spawnSync(cc, ["--version"]).status === 0;
const available = compilerReady && existsSync(join(cjson, "cJSON.c"));
const directory = mkdtempSync(join(tmpdir(), "octo-assistant-client-"));
const binary = join(directory, "client_check"+(process.platform === "win32" ? ".exe" : ""));

beforeAll(() => {
  if (!available) return;
  const object = join(directory, "cJSON.o");
  execFileSync(cc, ["-std=c11", "-O1", "-g", "-w", "-fsanitize=address,undefined", "-c", join(cjson, "cJSON.c"), "-o", object]);
  execFileSync(cc, [
    "-std=c11", "-Wall", "-Wextra", "-Werror", "-O1", "-g", "-fsanitize=address,undefined",
    ...(process.platform === "win32" ? ["-D_CRT_SECURE_NO_WARNINGS"] : []),
    "-I", shared, "-I", cjson, join(shared, "octo_assistant_client.c"), join(shared, "tests/client_check.c"), object, "-o", binary,
  ]);
}, 60_000);

afterAll(() => rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

function lines(child: ChildProcessWithoutNullStreams) {
  const queue: Array<Record<string, unknown>> = [];
  const waiters: Array<() => void> = [];
  createInterface({ input: child.stdout }).on("line", (line) => {
    queue.push(JSON.parse(line) as Record<string, unknown>);
    for (const waiter of waiters.splice(0)) waiter();
  });
  return (predicate: (value: Record<string, unknown>) => boolean): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("等待 C 适配器输出超时")), 5_000);
      const check = (): void => {
        const index = queue.findIndex(predicate);
        if (index >= 0) {
          clearTimeout(timer);
          resolve(queue.splice(index, 1)[0]!);
        } else {
          waiters.push(check);
        }
      };
      check();
    });
}

describe.skipIf(!available)("固件共用助手协议适配器（Passport 与 Tab5 同一份 C 源码）", () => {
  it("C 单元自检：帧、关联、迟到丢弃、确认、状态与断连", () => {
    expect(execFileSync(binary, ["selftest"]).toString()).toContain("PASS");
  });

  it("C 构造的帧被真实网关接受，网关响应经 C 解析为正确事件（测试替身 STT）", async () => {
    const fake = { command: `${JSON.stringify(process.execPath)} -e ${JSON.stringify("console.log('查看未读事项')")} {wav}`, timeoutMs: 10_000 };
    const f = await r6Gateway(fake);
    let stopAdapter: (() => Promise<void>) | undefined;
    try {
      const phone = await f.pair("c-adapter");
      const posted = await f.request("/v1/events", source, "POST", { title: "C 适配器事项", body: "正文" });
      const { activity } = await posted.json() as { activity: { id: string } };
      await phone.inbox.next("activity.created");

      const conversation = randomUUID();
      const turn = randomUUID();
      const audio = randomUUID();
      const pcm = Buffer.alloc(19_200);
      for (let index = 0; index < pcm.length / 2; index += 1) pcm.writeInt16LE(Math.round(9_000 * Math.sin(index / 5)), index * 2);
      const pcmPath = join(directory, "tone.pcm");
      writeFileSync(pcmPath, pcm);
      const frames = execFileSync(binary, ["frames", conversation, turn, audio, pcmPath, "2880", "15000"]).toString().trim().split("\n");
      expect(frames).toHaveLength(9);

      const adapter = spawn(binary, ["replay", conversation, turn, audio]);
      stopAdapter = testChildStopper(adapter);
      const replay = adapter;
      const next = lines(adapter);
      phone.socket.on("message", (data) => {
        const message = JSON.parse(data.toString()) as { type: string };
        if (message.type.startsWith("audio.") || message.type.startsWith("assistant.")) replay.stdin.write(`${data.toString()}\n`);
      });
      for (const frame of frames) phone.socket.send(frame);
      expect(await next((value) => value.kind === "ACCEPTED")).toMatchObject({ phase: "recognizing" });
      expect(await next((value) => value.kind === "RECOGNIZED")).toMatchObject({ phase: "processing", text: "查看未读事项" });
      expect(await next((value) => value.kind === "REPLY")).toMatchObject({ phase: "done" });

      const textTurn = randomUUID();
      adapter.stdin.write(`${JSON.stringify({ command: "text", turn_id: textTurn, text: "把第一条标为已读" })}\n`);
      phone.socket.send(JSON.stringify((await next((value) => "frame" in value)).frame));
      expect(await next((value) => value.kind === "CONFIRM")).toMatchObject({ phase: "confirming", options: ["确认标为已读", "取消"] });
      adapter.stdin.write(`${JSON.stringify({ command: "confirm", accept: true })}\n`);
      phone.socket.send(JSON.stringify((await next((value) => "frame" in value)).frame));
      expect(await next((value) => value.kind === "ACTION_RESULT")).toMatchObject({ code: "executed", phase: "done" });
      expect(f.gateway.store.getActivity(activity.id)?.status).toBe("read");

      adapter.stdin.write(`${JSON.stringify({ type: "audio.result", audio_id: randomUUID(), status: "recognized", text: "迟到" })}\n`);
      adapter.stdin.write(`${JSON.stringify({ command: "stats" })}\n`);
      const stats = await next((value) => "stale_dropped" in value);
      expect(Number(stats.stale_dropped)).toBeGreaterThanOrEqual(1);
      adapter.stdin.end();
    } finally {
      try { await stopAdapter?.(); } finally { await f.close(); }
    }
  });
});

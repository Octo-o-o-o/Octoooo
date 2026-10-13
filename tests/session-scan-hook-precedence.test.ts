import { afterEach, describe, expect, it } from "vitest";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claudeHookObservation } from "../src/adapters/claude-observer.js";
import { SESSION_HISTORY_MS } from "../src/adapters/session-scan.js";
import type { GatewayConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";

const owner = "scan-hook-owner-token-0123456789";
const source = "scan-hook-source-token-0123456789";
const identity = { source_id: "claude-code", instance_id: "default", host_id: "test-host" };
const native = "5b1d7c2e-0000-4000-8000-000000000001";
const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => { for (const cleanup of cleanups.splice(0)) await cleanup(); });

function touch(file: string, at: number): void {
  utimesSync(file, at / 1000, at / 1000);
}

describe("session scan vs hook status", () => {
  it("a Stop hook is not reverted to running by the file-age scan until the transcript shows new activity", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-scan-hook-"));
    const transcript = join(directory, "home", ".claude", "projects", "-Users-me-proj", `${native}.jsonl`);
    mkdirSync(join(transcript, ".."), { recursive: true });
    writeFileSync(transcript, `${JSON.stringify({ type: "user", sessionId: native, timestamp: new Date().toISOString(), message: { role: "user", content: "hi" } })}\n`);
    touch(transcript, Date.now() - 5_000);
    const config: GatewayConfig = { host: "127.0.0.1", port: 0, databasePath: join(directory, "state.sqlite"), eventLogPath: join(directory, "events.jsonl"),
      providerInventoryPath: join(process.cwd(), "devices.yaml"), sourceToken: source, ownerToken: owner, pairingTtlMs: 60000, maxBodyBytes: 32768,
      callback: null, ntfy: null,
      sessionScan: { enabled: true, intervalMs: 3_600_000, historyMs: SESSION_HISTORY_MS, home: join(directory, "home"), hostId: "test-host", instanceId: "default" } };
    let gateway = new Gateway(config);
    let address = await gateway.start();
    cleanups.push(async () => { await gateway.stop(); rmSync(directory, { recursive: true, force: true }); });
    let scanner = (gateway as unknown as { sessionScanner: { tick(): Promise<number> } }).sessionScanner;
    const status = async () => {
      const response = await fetch(`${address.url}/v2/owner/source-observations`, { headers: { Authorization: `Bearer ${owner}` } });
      const body = await response.json() as { observations: Array<{ native_id: string; status: string }> };
      return body.observations.find((item) => item.native_id === native)?.status;
    };

    await scanner.tick();
    expect(await status()).toBe("running");

    const stop = claudeHookObservation(identity, { session_id: native, hook_event_name: "Stop" }, new Date().toISOString(), "stop-1");
    const posted = await fetch(`${address.url}/v2/source-observations`, { method: "POST",
      headers: { Authorization: `Bearer ${source}`, "Content-Type": "application/json" }, body: JSON.stringify(stop) });
    expect(posted.status).toBe(201);
    expect(await status()).toBe("idle");

    // transcript 仍在 2 分钟活跃窗口内，但没有 hook 之后的新写入：扫描不能把它改回 running。
    await scanner.tick();
    expect(await status()).toBe("idle");

    await gateway.stop();
    gateway = new Gateway(config);
    address = await gateway.start();
    scanner = (gateway as unknown as { sessionScanner: { tick(): Promise<number> } }).sessionScanner;
    await scanner.tick();
    expect(await status()).toBe("idle");

    // hook 之后确有新活动（例如 hook 丢失的新一轮）：扫描照常接管。
    appendFileSync(transcript, `${JSON.stringify({ type: "user", timestamp: new Date(Date.now() + 1000).toISOString(), message: { role: "user", content: "new input" } })}\n`);
    await scanner.tick();
    expect(await status()).toBe("running");
  });
});

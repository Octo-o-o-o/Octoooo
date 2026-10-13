import type * as ChildProcessModule from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ script: "", calls: "", executable: "", spawned: [] as string[] }));
vi.mock("node:child_process", async (load) => {
  const actual = await load<typeof ChildProcessModule>();
  return { ...actual, spawn: (...args: Parameters<typeof actual.spawn>) => {
    const codex = args[0] === "codex" || args[0] === fixture.executable;
    fixture.spawned.push(codex ? "codex" : String(args[0]));
    if (codex) return actual.spawn(process.execPath, [fixture.script, fixture.calls], args[2]);
    return actual.spawn(...args);
  } };
});
import { collectOfficialQuota } from "../apps/gateway/src/adapters/usage/official-quota.js";

let directory: string | undefined;
afterEach(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = undefined;
  fixture.spawned = [];
});

function setup(silent = false, broken = false) {
  directory = mkdtempSync(join(tmpdir(), "anyvia-quota-rpc-"));
  const clients = join(directory, "clients"); mkdirSync(clients);
  fixture.executable = join(clients, "codex.exe"); writeFileSync(fixture.executable, "fixture placeholder; spawn is redirected to Node");
  fixture.script = join(directory, "rpc.mjs");
  fixture.calls = join(directory, "calls.jsonl");
  writeFileSync(fixture.calls, "");
  writeFileSync(fixture.script, `
    import { appendFileSync } from 'node:fs';
    import readline from 'node:readline';
    readline.createInterface({input:process.stdin}).on('line', line => {
      const request=JSON.parse(line);
      appendFileSync(process.argv[2], JSON.stringify(request)+'\\n');
      if (${silent} || request.id === undefined) return;
      const result=request.method === 'account/read'
        ? {account:{type:'chatgpt',email:'fixture@example.invalid',planType:'plus'},requiresOpenaiAuth:true}
        : request.method === 'account/rateLimits/read'
          ? {rateLimits:{primary:{usedPercent:5,windowDurationMins:300,resetsAt:1780000000}}} : {};
      process.stdout.write(JSON.stringify({id:request.id,result})+'\\n');
      if (${broken} && request.method === 'initialize') { process.stdin.destroy(); setInterval(()=>{},1000); }
    });
  `);
  return { home: directory, env: { PATH: clients }, claudeUsageFile: null, timeoutMs: 1000 };
}

it("uses the real quota RPC adapter and binds the nested Codex account without starting a turn", async () => {
  const deps = setup();
  const sample = await collectOfficialQuota({ ...deps, signal: AbortSignal.timeout(5000) });
  expect(sample.rows.find(row => row.provider === "codex")).toMatchObject({ account: "fixture@example.invalid", used_percent: 5 });
  const calls = readFileSync(fixture.calls, "utf8").trim().split("\n").map(line => JSON.parse(line) as {method:string});
  expect(calls.map(call => call.method)).toEqual(["initialize", "initialized", "account/read", "account/rateLimits/read"]);
});

it("does not launch a quota client when collection is already cancelled", async () => {
  const deps = setup();
  const controller = new AbortController(); controller.abort();
  await expect(collectOfficialQuota({ ...deps, signal: controller.signal })).rejects.toThrow();
  expect(fixture.spawned).toEqual([]);
});

it("cancels an in-flight silent client and never launches the next reader", async () => {
  const deps = setup(true);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 100);
  try {
    await expect(collectOfficialQuota({ ...deps, signal: controller.signal })).rejects.toThrow();
    expect(fixture.spawned).toEqual(["codex"]);
  } finally { clearTimeout(timer); }
});

it("contains an official client that closes its input pipe", async () => {
  const deps = setup(false, true);
  const sample = await collectOfficialQuota({ ...deps, signal: AbortSignal.timeout(5000) });
  expect(sample.rows.some(row => row.provider === "codex")).toBe(false);
  expect(sample.unavailable).toContain("Codex");
});

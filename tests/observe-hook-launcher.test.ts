import { execFile } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, readFileSync, existsSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, expect, it, vi } from "vitest";
const exec = promisify(execFile);
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
it("returns without output while the observation child hangs, then reaps the child within the bound", async () => {
  const dir = mkdtempSync(join(tmpdir(), "attention-hook-")); dirs.push(dir);
  const fake = join(dir, process.platform === "win32" ? "node.exe" : "node"); const pidFile = join(dir, "pid");
  if(process.platform === "win32")writeFileSync(fake,'#!/usr/bin/env node\nrequire("node:fs").writeFileSync(process.env.HOOK_TEST_PID,String(process.pid));setTimeout(()=>{},30000);\n',{mode:0o700});
  else writeFileSync(fake, '#!/usr/bin/env python3\nimport os,time\nopen(os.environ["HOOK_TEST_PID"],"w").write(str(os.getpid()))\ntime.sleep(30)\n', { mode: 0o700 });
  const started = Date.now();
  const result = await exec(process.platform === "win32" ? process.execPath : "sh", [process.platform === "win32" ? "scripts/observe-hook-v2.mjs" : "scripts/observe-hook-v2.sh", "codex-hook"], {
    env: { ...process.env, OCTO_NODE: fake, HOOK_TEST_PID: pidFile }, timeout: 1500,
  });
  expect(Date.now() - started).toBeLessThan(1500);
  expect(result).toMatchObject({ stdout: "", stderr: "" });
  await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), { timeout: 1500 });
  const pid = Number(readFileSync(pidFile, "utf8"));
  await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 6500, interval: 100 });
}, 10000);

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { pnpmInvocation } from "../src/test-support/toolchain.js";

it("resolves action-setup PNPM_HOME without npm_execpath and preserves literal arguments", () => {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-pnpm space-"));
  const bin = join(directory, "node_modules/.bin"), script = join(directory, "node_modules/pnpm/bin/pnpm.cjs");
  mkdirSync(bin, { recursive: true }); mkdirSync(join(directory, "node_modules/pnpm/bin"), { recursive: true });
  writeFileSync(script, "process.stdout.write(JSON.stringify(process.argv.slice(2)))");
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  const args = ["--filter", "@anyvia/web", "literal & $(command) with spaces"];
  let invocation: [string, string[]];
  try {
    Object.defineProperty(process, "platform", { value: "win32", configurable: true });
    vi.stubEnv("PNPM_HOME", bin); vi.stubEnv("npm_execpath", undefined); vi.stubEnv("ANYVIA_TEST_PNPM_CLI", undefined); vi.stubEnv("PATH", "");
    invocation = pnpmInvocation(args);
  } finally {
    Object.defineProperty(process, "platform", platform); vi.unstubAllEnvs();
  }
  try {
    expect(invocation![0]).toBe(process.execPath);
    expect(JSON.parse(execFileSync(invocation![0], invocation![1], { encoding: "utf8" }))).toEqual(args);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("evidence runner detects production mirrors and ignored build outputs without hashing private runtime files", () => {
  const result = spawnSync(process.platform === "win32" ? "python" : "python3", ["tests/test_upgrade_check_runner.py", "-v"], {
    cwd: process.cwd(), encoding: "utf8", timeout: 25_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  expect(result.stderr).toContain("Ran 5 tests");
});

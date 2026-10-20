import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("the tracked Harmony build is portable and contains no signing declaration", () => {
  const result = spawnSync(process.platform === "win32" ? "python" : "python3", ["surfaces/scripts/harmony-unsigned-preflight.py", "surfaces/mobile/harmonyos"], { encoding: "utf8" });
  expect(result.status).toBe(0);
});

it("rejects signing declarations without exposing or changing their contents", () => {
  const dir = mkdtempSync(join(tmpdir(), "anyvia-signing-guard-"));
  try {
    writeFileSync(join(dir, "build-profile.json5"), "{ app: { products: [] } }");
    const run = () => spawnSync(process.platform === "win32" ? "python" : "python3", ["surfaces/scripts/harmony-unsigned-preflight.py", dir], { encoding: "utf8" });
    expect(run().status).toBe(0);
    mkdirSync(join(dir, "entry"));
    const profile = "{ signingConfig: 'synthetic-private-material' }";
    writeFileSync(join(dir, "entry/build-profile.json5"), profile);
    const denied = run(); expect(denied.status).toBe(1); expect(denied.stderr).toContain("BLOCKED");
    expect(denied.stderr).not.toContain("synthetic-private-material");
    expect(readFileSync(join(dir, "entry/build-profile.json5"), "utf8")).toBe(profile);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

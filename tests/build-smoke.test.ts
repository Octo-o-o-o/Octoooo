import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { writePrivateFileExclusive } from "../src/private-fs.js";

// Requires pnpm build; never rebuild the project from inside a test.
it("built Mac Surface emits a single redacted startup error", () => {
  const directory = mkdtempSync(join(tmpdir(), "octoooo-mac-build-"));
  try {
    const envFile = join(directory, ".env");
    writePrivateFileExclusive(envFile, "\n");
    const result = spawnSync(process.execPath, [join(process.cwd(), "dist/adapters/mac-surface.js")], {
      cwd: process.cwd(),
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("OCTO_") && !key.startsWith("DOTENV_"))),
        DOTENV_CONFIG_PATH: envFile,
      },
      encoding: "utf8",
      timeout: 8_000,
    });
    const output = `${result.stdout}\n${result.stderr}`;
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(result.status).toBe(1);
    expect(output).not.toContain("file://");
    expect(output).not.toMatch(/mac-surface\.(ts|js)/);
    expect(output).not.toContain("/Users/");
    expect(output).not.toMatch(/\s+at\s+/);
    expect(output.trim().split("\n")).toHaveLength(1);
    expect(output).toMatch(/缺少环境变量|Mac Surface 启动失败|十进制|OCTO_/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

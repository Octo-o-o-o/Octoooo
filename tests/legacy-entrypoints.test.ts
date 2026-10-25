import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";

// Build first; these tests exercise the actual repository-compatible artifacts.
// An empty working directory and scrubbed runtime env prevent personal data use.
function isolatedNode(args: string[], blockOrdinaryEnv = false) {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-legacy-entry-"));
  try {
    if (blockOrdinaryEnv) mkdirSync(join(directory, ".env"));
    const result = spawnSync(process.execPath, args, {
      cwd: directory,
      env: Object.fromEntries(Object.entries(process.env).filter(([key]) =>
        !/^(OCTO_|DOTENV_|ANYVIA_|NODE_OPTIONS)/u.test(key.toUpperCase()))),
      encoding: "utf8",
      timeout: 15_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.signal).toBeNull();
    expect(readdirSync(directory)).toEqual(blockOrdinaryEnv ? [".env"] : []);
    if (blockOrdinaryEnv) expect(readdirSync(join(directory, ".env"))).toEqual([]);
    return result;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

it("legacy CLI executes once and renders usage without loading personal configuration", () => {
  const result = isolatedNode([join(process.cwd(), "dist/cli.js")]);
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  expect(result.stderr.trim().split("\n"), result.stderr).toHaveLength(1);
  expect(result.stderr).toContain("命令: octo send");
  expect(result.stderr).not.toContain("ERR_MODULE_NOT_FOUND");
});

it("legacy gateway starts its real entrypoint and reports one safe configuration failure", () => {
  const result = isolatedNode([join(process.cwd(), "dist/index.js")]);
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  const lines = result.stderr.trim().split("\n");
  expect(lines, result.stderr).toHaveLength(1);
  expect(JSON.parse(lines[0]!)).toMatchObject({ level: "error", event: "gateway.failed" });
  expect(result.stderr).not.toMatch(/ERR_MODULE_NOT_FOUND|\s+at\s+/u);
});

it("legacy CLI read-only voice diagnostics use the isolated configuration", () => {
  const result = isolatedNode([join(process.cwd(), "dist/cli.js"), "voice", "doctor"]);
  expect(result.status).toBe(1);
  expect(result.stderr).toBe("");
  expect(JSON.parse(result.stdout)).toMatchObject({ configured: false, executable_found: false });
});

it("legacy imports share the gateway implementation and do not trigger startup", () => {
  const legacy = pathToFileURL(join(process.cwd(), "dist/gateway.js")).href;
  const actual = pathToFileURL(join(process.cwd(), "apps/gateway/dist/gateway.js")).href;
  const index = pathToFileURL(join(process.cwd(), "dist/index.js")).href;
  const result = isolatedNode(["--input-type=module", "-e",
    `const a=await import(${JSON.stringify(legacy)}); const b=await import(${JSON.stringify(actual)}); await import(${JSON.stringify(index)}); if(a.Gateway!==b.Gateway)process.exit(2);`]);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toBe("");
  expect(result.stderr).toBe("");
});

it.each(["--execution-config", "--recovery-authority"])("legacy gateway dispatches %s without reading ordinary env", (mode) => {
  const result = isolatedNode([join(process.cwd(), "dist/index.js"), mode, "relative-fixture.json"], true);
  expect(result.status).toBe(1);
  expect(result.stdout).toBe("");
  const lines = result.stderr.trim().split("\n");
  expect(lines, result.stderr).toHaveLength(1);
  expect(JSON.parse(lines[0]!)).toEqual({ level: "error", event: "gateway.failed", message: "INVALID_REQUEST" });
  expect(result.stderr).not.toMatch(/relative-fixture|ERR_MODULE_NOT_FOUND|\s+at\s+/u);
});

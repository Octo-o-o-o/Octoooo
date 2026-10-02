import { pnpmInvocation } from "../src/test-support/toolchain.js";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "../src/test-support/fs-fixtures.js";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import { parse as parseDotenv } from "dotenv";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { Gateway } from "../src/gateway.js";
import { Store } from "../src/store.js";
import {
  gatewayOrigin,
  gatewayWebSocketUrl,
  initLocalEnv,
  listenUrl,
  parseEnvInitArgs,
  redactPaths,
  urlMatchesListen,
  type LocalEnvFileOps,
  type LocalEnvOptions,
  type LocalEnvResult,
} from "../src/local-env.js";
import { buildIsolatedEnv, parsePreflightArgs, runPreflight } from "../src/preflight.js";
import { redactSensitiveText } from "../src/redact.js";

const sourceToken = "preflight-source-token-0123456789";
const ownerToken = "preflight-owner-token-0123456789ab";
const existingSource = "already-source-token-0123456789";

function check(result: Awaited<ReturnType<typeof runPreflight>>, name: string) {
  return result.checks.find((entry) => entry.name === name);
}

function capture() {
  const outputs: string[] = [];
  return {
    outputs,
    io: { out: (value: string) => outputs.push(value) },
  };
}

function allowTempEnv(
  directory: string,
): Pick<LocalEnvOptions, "repositoryRoot" | "isIgnored" | "isTracked"> {
  return {
    repositoryRoot: directory,
    isIgnored: (relativePath) => {
      const name = relativePath.split("/").pop() ?? relativePath;
      return name === ".env" || (name.startsWith(".env.") && name !== ".env.example");
    },
    isTracked: () => false,
  };
}

function initTestEnv(
  options: LocalEnvOptions,
  io?: { out(value: string): void },
): LocalEnvResult {
  return initLocalEnv(
    {
      ...allowTempEnv(dirname(options.envFile)),
      ...options,
    },
    io,
  );
}

function fingerprint(path: string): {
  exists: boolean;
  mode?: number;
  size?: number;
  ino?: number;
  mtimeMs?: number;
  sha256?: string;
} {
  if (!existsSync(path)) return { exists: false };
  const stats = statSync(path);
  return {
    exists: true,
    mode: stats.mode,
    size: stats.size,
    ino: stats.ino,
    mtimeMs: stats.mtimeMs,
    sha256: createHash("sha256").update(readFileSync(path)).digest("hex"),
  };
}

function statFingerprint(path: string): {
  exists: boolean;
  mode?: number;
  size?: number;
  ino?: number;
  mtimeMs?: number;
  sha256?: string;
} {
  return fingerprint(path);
}

async function allocateFreePort(host = "127.0.0.1"): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, () => {
      resolve();
    });
  });
  const port = (server.address() as AddressInfo).port;
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error === undefined ? resolve() : reject(error)));
  });
  return port;
}

function withoutDotenvPath(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const isolated = { ...env };
  delete isolated.DOTENV_CONFIG_PATH;
  return isolated;
}

function parseCliJson(text: string): {
  status?: string;
  checks?: Array<{ name: string; status: string; detail?: string }>;
} {
  const line = text
    .split("\n")
    .map((entry) => entry.trim())
    .reverse()
    .find((entry) => entry.startsWith("{") && entry.endsWith("}"));
  if (line === undefined) {
    throw new Error("CLI 未输出 JSON");
  }
  return JSON.parse(line) as {
    status?: string;
    checks?: Array<{ name: string; status: string; detail?: string }>;
  };
}

function runPnpm(
  args: string[],
  env: NodeJS.ProcessEnv,
): { status: number; stdout: string; stderr: string } {
  try {
    return {
      status: 0,
      stdout: execFileSync(...pnpmInvocation(args), {
        cwd: process.cwd(),
        env,
        encoding: "utf8",
      }),
      stderr: "",
    };
  } catch (error) {
    const failed = error as { status?: number | null; stdout?: string; stderr?: string };
    return {
      status: failed.status ?? 1,
      stdout: String(failed.stdout ?? ""),
      stderr: String(failed.stderr ?? ""),
    };
  }
}

function runEnvInit(
  args: string[],
  env: NodeJS.ProcessEnv,
): { status: number; stdout: string; stderr: string } {
  try {
    return {
      status: 0,
      stdout: execFileSync(
        process.execPath,
        [
          join(process.cwd(), "node_modules/tsx/dist/cli.mjs"),
          join(process.cwd(), "scripts/env-init.ts"),
          ...args,
        ],
        { cwd: process.cwd(), env, encoding: "utf8" },
      ),
      stderr: "",
    };
  } catch (error) {
    const failed = error as { status?: number | null; stdout?: string; stderr?: string };
    return {
      status: failed.status ?? 1,
      stdout: String(failed.stdout ?? ""),
      stderr: String(failed.stderr ?? ""),
    };
  }
}

describe("本地配置生成与 preflight", () => {
  const directories: string[] = [];
  const extraFiles: string[] = [];
  let bindPort = "19001";

  beforeAll(async () => {
    bindPort = String(await allocateFreePort());
  });

  afterEach(() => {
    for (const file of extraFiles.splice(0)) {
      rmSync(file, { recursive: true, force: true });
    }
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("生成独立 secret，不覆盖已有值，不打印 secret，mode 600，输出不含路径", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-init-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    writeFileSync(
      envFile,
      [
        "OCTO_SOURCE_TOKEN=already-source-token-0123456789",
        "OCTO_PORT=8787",
      ].join("\n") + "\n",
      { mode: 0o600 },
    );
    const { outputs, io } = capture();
    const created = initTestEnv(
      {
        envFile,
        port: 19001,
        databasePath: "data/test.sqlite",
      },
      io,
    );
    const content = readFileSync(envFile, "utf8");
    const generatedOwner = parseDotenv(content).OCTO_OWNER_TOKEN;
    expect(generatedOwner).toMatch(/^[0-9a-f]{64}$/);
    expect(parseDotenv(content).OCTO_SOURCE_TOKEN).toBe(existingSource);
    expect(content).toContain("OCTO_PORT=8787");
    expect(content).not.toContain("OCTO_PORT=19001");
    expect(created.wrote).toContain("OCTO_OWNER_TOKEN");
    expect(created.kept).toEqual(expect.arrayContaining(["OCTO_SOURCE_TOKEN", "OCTO_PORT"]));
    expect(statSync(envFile).mode & 0o077).toBe(0);
    expect(JSON.parse(outputs[0] ?? "{}")).not.toHaveProperty("path");
    expect(outputs.join("\n")).not.toContain(envFile);
    expect(outputs.join("\n")).not.toContain(generatedOwner);
    expect(outputs.join("\n")).not.toContain(existingSource);

    const replaced = capture();
    initTestEnv({ envFile, replace: true, port: 19001 }, replaced.io);
    const after = parseDotenv(readFileSync(envFile, "utf8"));
    expect(after.OCTO_PORT).toBe("19001");
    expect(after.OCTO_URL).toBe("http://127.0.0.1:19001");
    expect(after.OCTO_SOURCE_TOKEN).not.toBe(existingSource);
    expect(after.OCTO_SOURCE_TOKEN).toMatch(/^[0-9a-f]{64}$/);
    expect(replaced.outputs.join("\n")).not.toContain(after.OCTO_SOURCE_TOKEN);
    expect(replaced.outputs.join("\n")).not.toContain(envFile);
  });

  it("env:init 已有 OCTO_URL 在非 replace 时不覆盖，并覆盖 host/port 缺失与不一致矩阵", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-url-keep-"));
    directories.push(directory);
    const secrets = [
      "OCTO_SOURCE_TOKEN=already-source-token-0123456789",
      "OCTO_OWNER_TOKEN=already-owner-token-0123456789ab",
    ];
    const matrix: Array<{
      name: string;
      lines: string[];
      options?: Partial<LocalEnvOptions>;
      throws?: boolean;
      expectHost?: string;
      expectPort?: string;
      expectUrl?: string;
    }> = [
      {
        name: "url only derive host/port",
        lines: ["OCTO_URL=http://127.0.0.1:9999"],
        expectHost: "127.0.0.1",
        expectPort: "9999",
        expectUrl: "http://127.0.0.1:9999",
      },
      {
        name: "url only replace fills defaults",
        lines: ["OCTO_URL=http://127.0.0.1:9999"],
        options: { replace: true },
        expectHost: "127.0.0.1",
        expectPort: "8787",
        expectUrl: "http://127.0.0.1:8787",
      },
      {
        name: "url missing host consistent port",
        lines: ["OCTO_URL=http://127.0.0.1:9999", "OCTO_PORT=9999"],
        expectHost: "127.0.0.1",
        expectPort: "9999",
        expectUrl: "http://127.0.0.1:9999",
      },
      {
        name: "url missing port consistent host",
        lines: ["OCTO_URL=http://127.0.0.1:9999", "OCTO_HOST=127.0.0.1"],
        expectHost: "127.0.0.1",
        expectPort: "9999",
        expectUrl: "http://127.0.0.1:9999",
      },
      {
        name: "url host port consistent",
        lines: ["OCTO_URL=http://127.0.0.1:9999", "OCTO_HOST=127.0.0.1", "OCTO_PORT=9999"],
        expectHost: "127.0.0.1",
        expectPort: "9999",
        expectUrl: "http://127.0.0.1:9999",
      },
      {
        name: "url host port inconsistent fail-closed",
        lines: ["OCTO_URL=http://127.0.0.1:9999", "OCTO_HOST=127.0.0.1", "OCTO_PORT=8787"],
        throws: true,
      },
      {
        name: "url host port inconsistent replace",
        lines: ["OCTO_URL=http://127.0.0.1:9999", "OCTO_HOST=127.0.0.1", "OCTO_PORT=8787"],
        options: { replace: true, port: 19001 },
        expectHost: "127.0.0.1",
        expectPort: "19001",
        expectUrl: "http://127.0.0.1:19001",
      },
      {
        name: "url missing both with conflicting --port",
        lines: ["OCTO_URL=http://127.0.0.1:9999"],
        options: { port: 19001 },
        throws: true,
      },
      {
        name: "no url missing both fills defaults",
        lines: [],
        expectHost: "127.0.0.1",
        expectPort: "8787",
        expectUrl: "http://127.0.0.1:8787",
      },
      {
        name: "url missing host only",
        lines: ["OCTO_URL=http://127.0.0.1:9999", "OCTO_PORT=9999"],
        options: { host: "127.0.0.1" },
        expectHost: "127.0.0.1",
        expectPort: "9999",
        expectUrl: "http://127.0.0.1:9999",
      },
    ];

    for (const entry of matrix) {
      const envFile = join(directory, `.env.${entry.name.replaceAll(/[^A-Za-z0-9]+/g, "-")}`);
      const original = [...entry.lines, ...secrets].join("\n") + "\n";
      writeFileSync(envFile, original, { mode: 0o600 });
      chmodSync(envFile, 0o600);
      if (entry.throws === true) {
        expect(() => initTestEnv({ envFile, ...entry.options }, capture().io), entry.name).toThrow(
          "OCTO_URL",
        );
        expect(readFileSync(envFile, "utf8"), entry.name).toBe(original);
        expect(readdirSync(directory).some((name) => name.includes(".tmp-")), entry.name).toBe(false);
        continue;
      }
      initTestEnv({ envFile, ...entry.options }, capture().io);
      const parsed = parseDotenv(readFileSync(envFile, "utf8"));
      expect(parsed.OCTO_HOST, entry.name).toBe(entry.expectHost);
      expect(parsed.OCTO_PORT, entry.name).toBe(entry.expectPort);
      expect(parsed.OCTO_URL, entry.name).toBe(entry.expectUrl);
      if (entry.options?.replace !== true) {
        expect(parsed.OCTO_URL, entry.name).toBe(
          entry.lines.find((line) => line.startsWith("OCTO_URL="))?.slice("OCTO_URL=".length) ??
            entry.expectUrl,
        );
      }
    }
  });

  it("dotenv export/行尾注释/引号/空白/CRLF 在非 replace 时保留原行且有效值不变", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-syntax-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const original = [
      "export OCTO_SOURCE_TOKEN=already-source-token-0123456789",
      "OCTO_OWNER_TOKEN=already-owner-token-0123456789ab # keep-inline",
      'OCTO_HOST="127.0.0.1"',
      "OCTO_PORT = 8787",
      "OCTO_URL=http://127.0.0.1:8787",
    ].join("\r\n") + "\r\n";
    writeFileSync(envFile, original, { mode: 0o600 });
    const before = parseDotenv(original);
    const { outputs, io } = capture();
    initTestEnv({ envFile, port: 19001, databasePath: "data/test.sqlite" }, io);
    const updated = readFileSync(envFile, "utf8");
    expect(updated).toContain("\r\n");
    expect(updated).toContain("export OCTO_SOURCE_TOKEN=already-source-token-0123456789");
    expect(updated).toContain("OCTO_OWNER_TOKEN=already-owner-token-0123456789ab # keep-inline");
    expect(updated).toContain('OCTO_HOST="127.0.0.1"');
    expect(updated).toContain("OCTO_PORT = 8787");
    const after = parseDotenv(updated);
    expect(after.OCTO_SOURCE_TOKEN).toBe(before.OCTO_SOURCE_TOKEN);
    expect(after.OCTO_OWNER_TOKEN).toBe(before.OCTO_OWNER_TOKEN);
    expect(after.OCTO_HOST).toBe("127.0.0.1");
    expect(after.OCTO_PORT).toBe("8787");
    expect(outputs.join("\n")).not.toContain(envFile);
  });

  it("重复键以最后一次为准；replace 只轮换有效值并清除歧义重复项", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-dup-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const stale = "old-token-should-not-win-01234567";
    writeFileSync(
      envFile,
      [
        `OCTO_SOURCE_TOKEN=${stale}`,
        `OCTO_SOURCE_TOKEN=${existingSource}`,
        "OCTO_PORT=8787",
      ].join("\n") + "\n",
      { mode: 0o600 },
    );
    expect(parseDotenv(readFileSync(envFile, "utf8")).OCTO_SOURCE_TOKEN).toBe(existingSource);
    initTestEnv({ envFile }, capture().io);
    const kept = readFileSync(envFile, "utf8");
    expect(kept).toContain(`OCTO_SOURCE_TOKEN=${stale}`);
    expect(kept).toContain(`OCTO_SOURCE_TOKEN=${existingSource}`);
    expect(parseDotenv(kept).OCTO_SOURCE_TOKEN).toBe(existingSource);

    initTestEnv({ envFile, replace: true }, capture().io);
    const rotated = readFileSync(envFile, "utf8");
    const matches = rotated.match(/^OCTO_SOURCE_TOKEN=/gm) ?? [];
    expect(matches).toHaveLength(1);
    const rotatedSource = parseDotenv(rotated).OCTO_SOURCE_TOKEN;
    expect(rotatedSource).toMatch(/^[0-9a-f]{64}$/);
    expect(rotatedSource).not.toBe(existingSource);
    expect(rotatedSource).not.toBe(stale);
    expect(rotated).not.toContain(stale);
  });

  it("replace 覆盖 export/行尾注释/引号/空白/重复键/CRLF 全矩阵", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-replace-matrix-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const original = [
      "export OCTO_SOURCE_TOKEN=already-source-token-0123456789",
      "OCTO_OWNER_TOKEN=already-owner-token-0123456789ab # keep-inline",
      'OCTO_HOST="127.0.0.1"',
      "OCTO_PORT = 8787",
      "OCTO_URL=http://127.0.0.1:8787",
      "OCTO_PORT=9999",
      "UNRELATED=keep-me",
    ].join("\r\n") + "\r\n";
    writeFileSync(envFile, original, { mode: 0o600 });
    const { outputs, io } = capture();
    initTestEnv({ envFile, replace: true, host: "::1", port: 19001 }, io);
    const updated = readFileSync(envFile, "utf8");
    const after = parseDotenv(updated);
    expect(updated).toContain("\r\n");
    expect(updated).toContain("UNRELATED=keep-me");
    expect(updated).toMatch(/^export OCTO_SOURCE_TOKEN=/m);
    expect(updated.match(/^OCTO_PORT=/gm) ?? []).toHaveLength(1);
    expect(updated).not.toContain("OCTO_PORT = 8787");
    expect(updated).not.toContain('OCTO_HOST="127.0.0.1"');
    expect(updated).not.toContain("already-source-token-0123456789");
    expect(updated).not.toContain("already-owner-token-0123456789ab");
    expect(updated).not.toContain("keep-inline");
    expect(after.OCTO_HOST).toBe("::1");
    expect(after.OCTO_PORT).toBe("19001");
    expect(after.OCTO_URL).toBe("http://[::1]:19001");
    expect(after.OCTO_SOURCE_TOKEN).toMatch(/^[0-9a-f]{64}$/);
    expect(after.OCTO_OWNER_TOKEN).toMatch(/^[0-9a-f]{64}$/);
    expect(urlMatchesListen(after.OCTO_URL ?? "", after.OCTO_HOST ?? "", after.OCTO_PORT ?? "")).toBe(
      true,
    );
    expect(outputs.join("\n")).not.toContain(envFile);
    expect(outputs.join("\n")).not.toContain(after.OCTO_SOURCE_TOKEN);
  });

  it("已有 ntfy 缺 callback 时落盘前失败且不留半成品", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-ntfy-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const original = [
      "OCTO_NTFY_TOPIC=keep-this-topic",
      "OCTO_NTFY_SERVER=https://ntfy.sh",
      `OCTO_SOURCE_TOKEN=${existingSource}`,
    ].join("\n") + "\n";
    writeFileSync(envFile, original, { mode: 0o600 });
    const { outputs, io } = capture();
    expect(() => initTestEnv({ envFile }, io)).toThrow("--callback-base");
    expect(readFileSync(envFile, "utf8")).toBe(original);
    expect(outputs).toEqual([]);
    expect(readdirSync(directory).some((name) => name.includes(".tmp-"))).toBe(false);
  });

  it("提供 --callback-base 后生成独立 callback secret 且能通过 loadConfig", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-callback-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    writeFileSync(
      envFile,
      [
        "OCTO_NTFY_TOPIC=keep-this-topic",
        "OCTO_NTFY_SERVER=https://ntfy.sh",
        `OCTO_SOURCE_TOKEN=${existingSource}`,
      ].join("\n") + "\n",
      { mode: 0o600 },
    );
    initTestEnv(
      { envFile, callbackBaseUrl: "https://example.invalid/callback" },
      capture().io,
    );
    const parsed = parseDotenv(readFileSync(envFile, "utf8"));
    expect(parsed.OCTO_NTFY_TOPIC).toBe("keep-this-topic");
    expect(parsed.OCTO_CALLBACK_BASE_URL).toBe("https://example.invalid/callback");
    expect(parsed.OCTO_CALLBACK_SECRET).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.OCTO_CALLBACK_SECRET).not.toBe(parsed.OCTO_SOURCE_TOKEN);
    expect(parsed.OCTO_CALLBACK_SECRET).not.toBe(parsed.OCTO_OWNER_TOKEN);
    expect(() => loadConfig(parsed, directory)).not.toThrow();
  });

  it("写入失败时不留下半成品临时文件", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-atomic-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    writeFileSync(envFile, `OCTO_SOURCE_TOKEN=${existingSource}\n`, { mode: 0o600 });
    chmodSync(directory, 0o500);
    try {
      expect(() => initTestEnv({ envFile }, capture().io)).toThrow();
    } finally {
      chmodSync(directory, 0o700);
    }
    expect(readFileSync(envFile, "utf8")).toBe(`OCTO_SOURCE_TOKEN=${existingSource}\n`);
    expect(readdirSync(directory).some((name) => name.includes(".tmp-"))).toBe(false);
  });

  it("提交 rename 失败时原文件不变且不产生 recovery", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-rename-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const original = `OCTO_SOURCE_TOKEN=${existingSource}\n`;
    writeFileSync(envFile, original, { mode: 0o600 });
    const { outputs, io } = capture();
    expect(() =>
      initTestEnv(
        {
          envFile,
          replace: true,
          fileOps: {
            renameSync: () => {
              throw new Error("rename 失败");
            },
          },
        },
        io,
      ),
    ).toThrow("环境文件提交失败");
    expect(readFileSync(envFile, "utf8")).toBe(original);
    expect(readdirSync(directory).filter((name) => name.includes("octoooo-recovery"))).toEqual([]);
    expect(outputs).toEqual([]);
  });

  it("缺 secret 时 config 检查失败且不创建数据库", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-"));
    directories.push(directory);
    const databasePath = join(directory, "missing", "octoooo.sqlite");
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_DB_PATH: databasePath,
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
    });
    expect(result.ok).toBe(false);
    expect(check(result, "config")?.status).toBe("failed");
    expect(check(result, "config")?.detail).toContain("OCTO_SOURCE_TOKEN");
    expect(existsSync(join(directory, "missing"))).toBe(false);
  });

  it("ntfy 缺 callback 时失败", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-"));
    directories.push(directory);
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_DB_PATH: join(directory, "octoooo.sqlite"),
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
        OCTO_NTFY_TOPIC: "test-topic-preflight",
      },
    });
    expect(result.ok).toBe(false);
    expect(check(result, "config")?.status).toBe("failed");
    expect(check(result, "config")?.detail).toContain("ntfy");
    expect(JSON.stringify(result)).not.toContain("test-topic-preflight");
    expect(JSON.stringify(result)).not.toContain(sourceToken);
  });

  it("目标端口占用时失败", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-"));
    directories.push(directory);
    const blocker = createServer();
    await new Promise<void>((resolve) => blocker.listen(0, "127.0.0.1", resolve));
    const port = (blocker.address() as AddressInfo).port;
    try {
      const result = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: {
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
          OCTO_HOST: "127.0.0.1",
          OCTO_PORT: String(port),
          OCTO_DB_PATH: join(directory, "octoooo.sqlite"),
          OCTO_EVENT_LOG: join(directory, "events.jsonl"),
          OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
        },
      });
      expect(result.ok).toBe(false);
      expect(check(result, "port")?.status).toBe("failed");
      expect(check(result, "port")?.detail).toContain("占用");
    } finally {
      await new Promise<void>((resolve, reject) => {
        blocker.close((error) => (error === undefined ? resolve() : reject(error)));
      });
    }
  });

  it("占用端口即使 HTTP status=ok 也失败，未知占用者不能蒙混", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-occupied-"));
    directories.push(directory);
    const impostor = createServer((_request, response) => {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ status: "ok", version: "1.0.0" }));
    });
    await new Promise<void>((resolve) => impostor.listen(0, "127.0.0.1", resolve));
    const port = (impostor.address() as AddressInfo).port;
    const env = {
      OCTO_SOURCE_TOKEN: sourceToken,
      OCTO_OWNER_TOKEN: ownerToken,
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: String(port),
      OCTO_URL: `http://127.0.0.1:${String(port)}`,
      OCTO_DB_PATH: join(directory, "octoooo.sqlite"),
      OCTO_EVENT_LOG: join(directory, "events.jsonl"),
      OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
    };
    try {
      const denied = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env,
      });
      expect(denied.ok).toBe(false);
      expect(check(denied, "port")?.status).toBe("failed");
      expect(check(denied, "port")?.detail).toContain("占用");
    } finally {
      await new Promise<void>((resolve, reject) => {
        impostor.close((error) => (error === undefined ? resolve() : reject(error)));
      });
    }
  });

  it("权限过宽时失败", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    writeFileSync(envFile, "OCTO_HOST=127.0.0.1\n", { mode: 0o644 });
    chmodSync(envFile, 0o644);
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      envFile,
      env: {
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_DB_PATH: join(directory, "octoooo.sqlite"),
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
    });
    expect(result.ok).toBe(false);
    expect(check(result, "env_file")?.status).toBe("failed");
    expect(check(result, "env_file")?.detail).toContain("权限过宽");
  });

  it("owner 无权限或文件类型错误时失败", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-owner-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    writeFileSync(envFile, "OCTO_HOST=127.0.0.1\n", { mode: 0o600 });
    chmodSync(envFile, 0o000);
    const env = {
      OCTO_SOURCE_TOKEN: sourceToken,
      OCTO_OWNER_TOKEN: ownerToken,
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: bindPort,
      OCTO_DB_PATH: join(directory, "data", "octoooo.sqlite"),
      OCTO_EVENT_LOG: join(directory, "logs", "events.jsonl"),
      OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
    };
    try {
      const zeroEnv = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        envFile,
        env,
      });
      expect(zeroEnv.ok).toBe(false);
      expect(check(zeroEnv, "env_file")?.detail).toMatch(/权限|普通文件|owner/);
    } finally {
      chmodSync(envFile, 0o600);
    }

    mkdirSync(join(directory, "data"), { mode: 0o700 });
    const databasePath = join(directory, "data", "octoooo.sqlite");
    writeFileSync(databasePath, "", { mode: 0o600 });
    chmodSync(databasePath, 0o000);
    try {
      const zeroDb = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: { ...env, OCTO_DB_PATH: databasePath },
      });
      expect(zeroDb.ok).toBe(false);
      expect(check(zeroDb, "permissions")?.status).toBe("failed");
    } finally {
      chmodSync(databasePath, 0o600);
    }

    const backupDir = join(directory, "backups");
    mkdirSync(backupDir, { mode: 0o700 });
    chmodSync(backupDir, 0o000);
    try {
      const zeroBackup = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: { ...env, OCTO_BACKUP_DIR: backupDir },
      });
      expect(zeroBackup.ok).toBe(false);
      expect(check(zeroBackup, "backup_prereq")?.status).toBe("failed");
    } finally {
      chmodSync(backupDir, 0o700);
    }

    const notAFile = join(directory, "not-a-file.env");
    mkdirSync(notAFile, { mode: 0o700 });
    const wrongType = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      envFile: notAFile,
      env,
    });
    expect(wrongType.ok).toBe(false);
    expect(check(wrongType, "env_file")?.detail).toContain("不是普通文件");
  });

  it("OCTO_URL 与监听端点不一致时失败", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-url-"));
    directories.push(directory);
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_URL: "http://127.0.0.1:9",
        OCTO_DB_PATH: join(directory, "octoooo.sqlite"),
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
    });
    expect(result.ok).toBe(false);
    expect(
      [check(result, "config")?.status, check(result, "url")?.status].includes("failed"),
    ).toBe(true);
    expect(JSON.stringify(result.checks)).toContain("OCTO_URL");
  });

  it("IPv6 URL 与 host/port 一致，非 origin 根路径和 credentials/query/hash 均拒绝", async () => {
    expect(listenUrl("::1", "8787")).toBe("http://[::1]:8787");
    expect(listenUrl("0:0:0:0:0:0:0:1", "8787")).toBe("http://[::1]:8787");
    expect(urlMatchesListen(listenUrl("::1", "8787"), "::1", "8787")).toBe(true);
    expect(urlMatchesListen(listenUrl("0:0:0:0:0:0:0:1", "8787"), "0:0:0:0:0:0:0:1", "8787")).toBe(
      true,
    );
    expect(urlMatchesListen(listenUrl("127.0.0.1", "8787"), "127.0.0.1", "8787")).toBe(true);
    expect(urlMatchesListen("http://127.0.0.1:8787/v1", "127.0.0.1", "8787")).toBe(false);
    expect(urlMatchesListen("http://user:pass@127.0.0.1:8787", "127.0.0.1", "8787")).toBe(false);
    expect(urlMatchesListen("http://127.0.0.1:8787?x=1", "127.0.0.1", "8787")).toBe(false);
    expect(urlMatchesListen("http://127.0.0.1:8787#h", "127.0.0.1", "8787")).toBe(false);

    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-ipv6-"));
    directories.push(directory);
    const base = {
      OCTO_SOURCE_TOKEN: sourceToken,
      OCTO_OWNER_TOKEN: ownerToken,
      OCTO_DB_PATH: join(directory, "octoooo.sqlite"),
      OCTO_EVENT_LOG: join(directory, "events.jsonl"),
      OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
    };
    const ipv6 = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        ...base,
        OCTO_HOST: "::1",
        OCTO_PORT: bindPort,
        OCTO_URL: `http://[::1]:${bindPort}`,
      },
    });
    expect(check(ipv6, "url")?.status).toBe("ok");

    const expanded = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        ...base,
        OCTO_HOST: "0:0:0:0:0:0:0:1",
        OCTO_PORT: bindPort,
        OCTO_URL: `http://[::1]:${bindPort}`,
      },
    });
    expect(check(expanded, "url")?.status).toBe("ok");

    const missingUrl = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        ...base,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
      },
    });
    expect(check(missingUrl, "url")?.status).toBe("ok");
    expect(gatewayOrigin({ OCTO_HOST: "127.0.0.1", OCTO_PORT: "19001" })).toBe(
      "http://127.0.0.1:19001",
    );
    expect(gatewayWebSocketUrl({ OCTO_HOST: "::1", OCTO_PORT: "19001" })).toBe(
      "ws://[::1]:19001",
    );

    const nested = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        ...base,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_URL: `http://127.0.0.1:${bindPort}/v1`,
      },
    });
    expect(nested.ok).toBe(false);
    expect(
      [check(nested, "config")?.status, check(nested, "url")?.status].includes("failed"),
    ).toBe(true);
  });

  it("损坏 DB 时 integrity_check 失败且不迁移", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-"));
    directories.push(directory);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    const databasePath = join(directory, "data", "octoooo.sqlite");
    writeFileSync(databasePath, "this is not a sqlite database", { mode: 0o600 });
    chmodSync(databasePath, 0o600);
    const owned = captureOwned();
    const productionBefore = sqliteProductionSnapshot(databasePath);
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_DB_PATH: databasePath,
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
      ownedCleanup: { afterIdentityCheck: owned.afterIdentityCheck },
    });
    extraFiles.push(...owned.paths);
    expect(result.ok).toBe(false);
    expect(check(result, "sqlite")?.status).toBe("failed");
    expect(readFileSync(databasePath, "utf8")).toBe("this is not a sqlite database");
    expect(sqliteProductionSnapshot(databasePath)).toEqual(productionBefore);
    expect(owned.paths).toHaveLength(1);
    const tempDirectory = owned.paths[0] ?? "";
    expectPrivateRetainedDir(tempDirectory);
    expectPrivateRetainedFile(join(tempDirectory, "octoooo.sqlite"));
    expect(recoveryEntries(tempDirectory)).toEqual([]);
    expect(recoveryEntries(directory)).toEqual([]);
  });

  it("正常配置通过且不创建生产数据", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-"));
    directories.push(directory);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    const databasePath = join(directory, "data", "octoooo.sqlite");
    const database = new Database(databasePath);
    database.close();
    chmodSync(databasePath, 0o600);
    const envFile = join(directory, ".env");
    writeFileSync(envFile, "OCTO_HOST=127.0.0.1\n", { mode: 0o600 });
    chmodSync(envFile, 0o600);
    const owned = captureOwned();
    const productionBefore = sqliteProductionSnapshot(databasePath);
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      envFile,
      env: {
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_DB_PATH: databasePath,
        OCTO_EVENT_LOG: join(directory, "logs", "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
      ownedCleanup: { afterIdentityCheck: owned.afterIdentityCheck },
    });
    extraFiles.push(...owned.paths);
    expect(result.ok, JSON.stringify(result.checks)).toBe(true);
    expect(check(result, "config")?.status).toBe("ok");
    expect(check(result, "port")?.status).toBe("ok");
    expect(check(result, "sqlite")?.status).toBe("ok");
    expect(existsSync(join(directory, "logs"))).toBe(false);
    expect(JSON.stringify(result)).not.toContain(sourceToken);
    expect(JSON.stringify(result)).not.toContain(ownerToken);
    expect(owned.paths).toHaveLength(1);
    const tempDirectory = owned.paths[0] ?? "";
    expectPrivateRetainedDir(tempDirectory);
    expectPrivateRetainedFile(join(tempDirectory, "octoooo.sqlite"));
    expect(sqliteProductionSnapshot(databasePath)).toEqual(productionBefore);
    expect(recoveryEntries(tempDirectory)).toEqual([]);
    expect(recoveryEntries(directory)).toEqual([]);
  });

  it("缺失 DB/log 时最近已有祖先不可写则失败", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-ancestor-"));
    directories.push(directory);
    const blocked = join(directory, "blocked");
    mkdirSync(blocked, { mode: 0o500 });
    chmodSync(blocked, 0o500);
    try {
      const result = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: {
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
          OCTO_HOST: "127.0.0.1",
          OCTO_PORT: bindPort,
          OCTO_DB_PATH: join(blocked, "nested", "octoooo.sqlite"),
          OCTO_EVENT_LOG: join(directory, "events.jsonl"),
          OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
        },
      });
      expect(result.ok).toBe(false);
      expect(check(result, "permissions")?.status).toBe("failed");
      expect(check(result, "permissions")?.detail).toMatch(/祖先|权限/);
      expect(JSON.stringify(result)).not.toContain(blocked);
    } finally {
      chmodSync(blocked, 0o700);
    }
  });

  it("SQLite WAL/SHM 存在或缺失时对生产路径零写入", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-wal-"));
    directories.push(directory);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    const walDb = join(directory, "data", "wal.sqlite");
    const walDatabase = new Database(walDb);
    walDatabase.pragma("journal_mode = WAL");
    walDatabase.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
    walDatabase.prepare("INSERT INTO sample (value) VALUES (?)").run("wal-row");
    chmodSync(walDb, 0o600);
    for (const suffix of ["-wal", "-shm"]) {
      if (existsSync(`${walDb}${suffix}`)) chmodSync(`${walDb}${suffix}`, 0o600);
    }

    const snapshot = (databasePath: string) => {
      const artifacts = ["", "-wal", "-shm", "-journal"].map((suffix) => {
        const path = `${databasePath}${suffix}`;
        if (!existsSync(path)) {
          return { suffix, exists: false, size: 0, mtimeMs: 0, ino: 0, mode: 0 };
        }
        const stats = statSync(path);
        return {
          suffix,
          exists: true,
          size: stats.size,
          mtimeMs: stats.mtimeMs,
          ino: stats.ino,
          mode: stats.mode,
        };
      });
      return artifacts;
    };

    const envBase = {
      OCTO_SOURCE_TOKEN: sourceToken,
      OCTO_OWNER_TOKEN: ownerToken,
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: bindPort,
      OCTO_EVENT_LOG: join(directory, "events.jsonl"),
      OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
    };
    try {
      const beforeWal = snapshot(walDb);
      expect(beforeWal.some((entry) => entry.suffix === "-wal" && entry.exists)).toBe(true);
      const walResult = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: { ...envBase, OCTO_DB_PATH: walDb },
      });
      const afterWal = snapshot(walDb);
      expect(walResult.ok, JSON.stringify(walResult.checks)).toBe(true);
      expect(afterWal).toEqual(beforeWal);
    } finally {
      walDatabase.close();
    }

    const deleteDb = join(directory, "data", "delete.sqlite");
    const deleteDatabase = new Database(deleteDb);
    deleteDatabase.pragma("journal_mode = DELETE");
    deleteDatabase.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY)");
    deleteDatabase.close();
    chmodSync(deleteDb, 0o600);
    expect(existsSync(`${deleteDb}-wal`)).toBe(false);
    expect(existsSync(`${deleteDb}-shm`)).toBe(false);
    const beforeDelete = snapshot(deleteDb);
    const deleteResult = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: { ...envBase, OCTO_DB_PATH: deleteDb },
    });
    const afterDelete = snapshot(deleteDb);
    expect(deleteResult.ok, JSON.stringify(deleteResult.checks)).toBe(true);
    expect(afterDelete).toEqual(beforeDelete);
    expect(existsSync(`${deleteDb}-wal`)).toBe(false);
    expect(existsSync(`${deleteDb}-shm`)).toBe(false);
  });

  it("现存 SQLite sidecar 的 0644 与 hardlink 使 permissions 失败且零写入", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-sidecar-"));
    directories.push(directory);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    const suffixes = ["-wal", "-shm", "-journal"] as const;
    const envBase = {
      OCTO_SOURCE_TOKEN: sourceToken,
      OCTO_OWNER_TOKEN: ownerToken,
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: bindPort,
      OCTO_EVENT_LOG: join(directory, "events.jsonl"),
      OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
    };

    for (const suffix of suffixes) {
      const databasePath = join(directory, "data", `main${suffix}.sqlite`);
      const database = new Database(databasePath);
      database.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY)");
      database.close();
      chmodSync(databasePath, 0o600);
      const sidecar = `${databasePath}${suffix}`;
      writeFileSync(sidecar, "journal-bytes", { mode: 0o644 });
      chmodSync(sidecar, 0o644);
      const before = fingerprint(sidecar);
      const beforeDb = fingerprint(databasePath);
      const wide = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: { ...envBase, OCTO_DB_PATH: databasePath },
      });
      expect(wide.ok, suffix).toBe(false);
      expect(check(wide, "permissions")?.status, suffix).toBe("failed");
      expect(fingerprint(sidecar)).toEqual(before);
      expect(fingerprint(databasePath)).toEqual(beforeDb);
      expect(JSON.stringify(wide)).not.toContain(directory);

      rmSync(sidecar, { force: true });
      const other = join(directory, "data", `other${suffix}.bin`);
      writeFileSync(other, "linked", { mode: 0o600 });
      chmodSync(other, 0o600);
      linkSync(other, sidecar);
      const beforeLink = fingerprint(sidecar);
      const beforeOther = fingerprint(other);
      const linked = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: { ...envBase, OCTO_DB_PATH: databasePath },
      });
      expect(linked.ok, suffix).toBe(false);
      expect(check(linked, "permissions")?.status, suffix).toBe("failed");
      expect(fingerprint(sidecar)).toEqual(beforeLink);
      expect(fingerprint(other)).toEqual(beforeOther);
      rmSync(sidecar, { force: true });
      rmSync(other, { force: true });
    }
  });

  it("WAL 类型错误时失败", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-wal-type-"));
    directories.push(directory);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    const databasePath = join(directory, "data", "octoooo.sqlite");
    const database = new Database(databasePath);
    database.close();
    chmodSync(databasePath, 0o600);
    mkdirSync(`${databasePath}-wal`, { mode: 0o700 });
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_DB_PATH: databasePath,
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
    });
    expect(result.ok).toBe(false);
    expect(
      [check(result, "permissions")?.status, check(result, "sqlite")?.status].includes("failed"),
    ).toBe(true);
    expect(JSON.stringify(result)).toContain("不是普通文件");
  });

  function recoveryEntries(directory: string): string[] {
    if (!existsSync(directory)) return [];
    const stats = statSync(directory);
    if (!stats.isDirectory()) return [];
    return readdirSync(directory)
      .filter((name) => name.startsWith(".octoooo-recovery-"))
      .sort();
  }

  function captureOwned(extra?: (originalPath: string) => void): {
    paths: string[];
    afterIdentityCheck: (originalPath: string) => void;
  } {
    const paths: string[] = [];
    return {
      paths,
      afterIdentityCheck: (originalPath: string) => {
        paths.push(originalPath);
        extra?.(originalPath);
      },
    };
  }

  function expectPrivateRetainedDir(path: string): void {
    const stats = statSync(path);
    expect(stats.isDirectory()).toBe(true);
    expect(stats.mode & 0o777).toBe(0o700);
  }

  function expectPrivateRetainedFile(path: string): void {
    const stats = statSync(path);
    expect(stats.isFile()).toBe(true);
    expect(stats.mode & 0o777).toBe(0o600);
  }

  function sqliteProductionSnapshot(databasePath: string): {
    listing: string[];
    artifacts: Record<string, ReturnType<typeof fingerprint>>;
  } {
    const dir = dirname(databasePath);
    return {
      listing: existsSync(dir) ? readdirSync(dir).sort() : [],
      artifacts: Object.fromEntries(
        ["", "-wal", "-shm", "-journal"].map((suffix) => {
          const path = `${databasePath}${suffix}`;
          return [path, fingerprint(path)];
        }),
      ),
    };
  }

  it("sqlite copy-check write failure 时原复制文件 retained 且无 recovery", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-copy-h1-"));
    directories.push(directory);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    const databasePath = join(directory, "data", "octoooo.sqlite");
    const database = new Database(databasePath);
    database.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY)");
    database.close();
    chmodSync(databasePath, 0o600);
    const owned = captureOwned();
    const productionBefore = sqliteProductionSnapshot(databasePath);
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_DB_PATH: databasePath,
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
      sqliteCopy: {
        writeSync: () => 0,
      },
      ownedCleanup: { afterIdentityCheck: owned.afterIdentityCheck },
    });
    extraFiles.push(...owned.paths);
    expect(result.ok).toBe(false);
    expect(check(result, "sqlite")?.status).toBe("failed");
    expect(check(result, "sqlite")?.detail).toBe("SQLite 检查清理失败");
    expect(owned.paths).toHaveLength(1);
    const tempDirectory = owned.paths[0] ?? "";
    expectPrivateRetainedDir(tempDirectory);
    expectPrivateRetainedFile(join(tempDirectory, "octoooo.sqlite"));
    expect(recoveryEntries(tempDirectory)).toEqual([]);
    expect(sqliteProductionSnapshot(databasePath)).toEqual(productionBefore);
    expect(readFileSync(databasePath).length).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toContain(directory);
    expect(recoveryEntries(directory)).toEqual([]);
  });

  it("sqlite copy-check 外层 afterIdentityCheck 抛错时仍报告检查失败且不泄露路径", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-copy-m2-"));
    directories.push(directory);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    const databasePath = join(directory, "data", "octoooo.sqlite");
    const database = new Database(databasePath);
    database.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY)");
    database.close();
    chmodSync(databasePath, 0o600);
    const owned = captureOwned(() => {
      throw new Error("injected-owned-cleanup");
    });
    const productionBefore = sqliteProductionSnapshot(databasePath);
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_DB_PATH: databasePath,
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
      sqliteCopy: {
        writeSync: () => 0,
      },
      ownedCleanup: { afterIdentityCheck: owned.afterIdentityCheck },
    });
    extraFiles.push(...owned.paths);
    expect(result.ok).toBe(false);
    expect(check(result, "sqlite")?.status).toBe("failed");
    expect(check(result, "sqlite")?.detail).toBe("SQLite 检查清理失败");
    expect(JSON.stringify(result)).not.toContain(directory);
    expect(check(result, "sqlite")?.detail).not.toBe("injected-owned-cleanup");
    expect(check(result, "sqlite")?.detail).not.toBe("持久化清理失败");
    expect(owned.paths).toHaveLength(1);
    const tempDirectory = owned.paths[0] ?? "";
    expectPrivateRetainedDir(tempDirectory);
    expectPrivateRetainedFile(join(tempDirectory, "octoooo.sqlite"));
    expect(sqliteProductionSnapshot(databasePath)).toEqual(productionBefore);
    expect(recoveryEntries(tempDirectory)).toEqual([]);
    expect(recoveryEntries(directory)).toEqual([]);
  });

  it("sqlite copy-check afterIdentityCheck 竞态仍 retained 且不删除 owned 与外部替换", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-copy-changed-"));
    directories.push(directory);
    mkdirSync(join(directory, "data"), { mode: 0o700 });
    chmodSync(join(directory, "data"), 0o700);
    const databasePath = join(directory, "data", "octoooo.sqlite");
    const database = new Database(databasePath);
    database.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY)");
    database.close();
    chmodSync(databasePath, 0o600);
    const movedOwned = join(directory, "moved-owned-preflight-temp");
    let originalTemp: string | null = null;
    let movedIno: number | null = null;
    let replacementIno: number | null = null;
    const owned = captureOwned((originalPath) => {
      originalTemp = originalPath;
      renameSync(originalPath, movedOwned);
      movedIno = statSync(movedOwned).ino;
      mkdirSync(originalPath, { mode: 0o700 });
      chmodSync(originalPath, 0o700);
      writeFileSync(join(originalPath, "external.bin"), "external-preflight-dir-replacement", {
        mode: 0o600,
      });
      chmodSync(join(originalPath, "external.bin"), 0o600);
      replacementIno = statSync(originalPath).ino;
    });
    const productionBefore = sqliteProductionSnapshot(databasePath);
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      env: {
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: bindPort,
        OCTO_DB_PATH: databasePath,
        OCTO_EVENT_LOG: join(directory, "events.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
      ownedCleanup: { afterIdentityCheck: owned.afterIdentityCheck },
    });
    extraFiles.push(...owned.paths, movedOwned);
    expect(result.ok, JSON.stringify(result.checks)).toBe(true);
    expect(check(result, "sqlite")?.status).toBe("ok");
    expect(JSON.stringify(result)).not.toContain(directory);
    expect(originalTemp).not.toBeNull();
    if (originalTemp === null) throw new Error("ownedCleanup 未记录临时目录");
    expect(owned.paths).toEqual([originalTemp]);
    expect(replacementIno).not.toBeNull();
    expect(movedIno).not.toBeNull();
    expect(statSync(originalTemp).ino).toBe(replacementIno);
    expect(statSync(movedOwned).ino).toBe(movedIno);
    expect(readFileSync(join(originalTemp, "external.bin"), "utf8")).toBe(
      "external-preflight-dir-replacement",
    );
    expect(existsSync(movedOwned)).toBe(true);
    expect(statSync(movedOwned).isDirectory()).toBe(true);
    expectPrivateRetainedDir(movedOwned);
    expectPrivateRetainedFile(join(movedOwned, "octoooo.sqlite"));
    expect(sqliteProductionSnapshot(databasePath)).toEqual(productionBefore);
    expect(recoveryEntries(originalTemp)).toEqual([]);
    expect(recoveryEntries(movedOwned)).toEqual([]);
    expect(recoveryEntries(directory)).toEqual([]);
  });

  it("隔离环境忽略 shell 中合法 OCTO 值，只使用 env 文件", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-isolate-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    writeFileSync(envFile, "OCTO_HOST=127.0.0.1\nOCTO_PORT=19001\n", { mode: 0o600 });
    chmodSync(envFile, 0o600);
    const inherited = {
      ...process.env,
      OCTO_SOURCE_TOKEN: sourceToken,
      OCTO_OWNER_TOKEN: ownerToken,
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: bindPort,
      OCTO_DB_PATH: join(directory, "octoooo.sqlite"),
      OCTO_EVENT_LOG: join(directory, "events.jsonl"),
      OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
    };
    const isolated = buildIsolatedEnv(envFile, inherited);
    expect(isolated.OCTO_SOURCE_TOKEN).toBeUndefined();
    const result = await runPreflight({
      cwd: directory,
      repositoryRoot: process.cwd(),
      envFile,
      env: isolated,
    });
    expect(result.ok).toBe(false);
    expect(check(result, "config")?.status).toBe("failed");
    expect(check(result, "config")?.detail).toContain("OCTO_SOURCE_TOKEN");

    const spawned = runPnpm(
      ["preflight", "--", "--env-file", envFile],
      withoutDotenvPath(inherited),
    );
    expect(spawned.status).not.toBe(0);
    expect(spawned.stdout).toContain('"status":"failed"');
    expect(spawned.stdout).toContain("OCTO_SOURCE_TOKEN");
    expect(spawned.stdout).not.toContain(sourceToken);
    expect(spawned.stdout).not.toContain(envFile);
  });

  it("CLI 读 env 前拒绝非普通文件，输出结构化脱敏错误且不含栈", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-cli-type-"));
    directories.push(directory);
    const envFile = join(directory, "web");
    mkdirSync(envFile, { mode: 0o700 });
    const spaced = join(directory, "env dir with space");
    mkdirSync(spaced, { mode: 0o700 });
    const spawnEnv = withoutDotenvPath(process.env);
    for (const key of Object.keys(spawnEnv)) {
      if (key.startsWith("OCTO_")) delete spawnEnv[key];
    }

    const typed = runPnpm(["preflight", "--", "--env-file", envFile], spawnEnv);
    expect(typed.status).not.toBe(0);
    const parsed = parseCliJson(typed.stdout);
    expect(parsed.status).toBe("failed");
    expect(parsed.checks?.[0]?.name).toBe("env_file");
    expect(parsed.checks?.[0]?.detail).toContain("不是普通文件");
    expect(JSON.stringify(parsed)).not.toContain(envFile);
    expect(typed.stdout).not.toMatch(/EISDIR/);
    expect(`${typed.stdout}\n${typed.stderr}`).not.toMatch(/\s+at\s+buildIsolatedEnv/);
    expect(`${typed.stdout}\n${typed.stderr}`).not.toMatch(/preflight\.ts:\d+/);

    const spacedResult = runPnpm(["preflight", "--", "--env-file", spaced], spawnEnv);
    expect(spacedResult.status).not.toBe(0);
    const spacedJson = parseCliJson(spacedResult.stdout);
    expect(spacedJson.checks?.[0]?.name).toBe("env_file");
    expect(JSON.stringify(spacedJson)).not.toContain("env dir with space");
    expect(JSON.stringify(spacedJson)).not.toContain(directory);
  }, 30_000);

  it("pnpm env:init -- --env-file 使用仓库内 gitignore 的临时文件且输出不含路径", () => {
    const envFile = join(process.cwd(), `.env.p0cli-${String(process.pid)}`);
    extraFiles.push(envFile);
    const spawnEnv = withoutDotenvPath(process.env);
    for (const key of Object.keys(spawnEnv)) {
      if (key.startsWith("OCTO_")) delete spawnEnv[key];
    }
    const result = runPnpm(["env:init", "--", "--env-file", envFile], spawnEnv);
    expect(result.status, result.stderr || result.stdout).toBe(0);
    expect(existsSync(envFile)).toBe(true);
    expect(result.stdout).not.toContain(envFile);
    expect(result.stdout).not.toContain("/Users/");
    const parsed = parseCliJson(result.stdout);
    expect(parsed).not.toHaveProperty("path");
    expect(statSync(envFile).mode & 0o077).toBe(0);
  });

  it("redactPaths 去除带空格绝对路径和原生异常栈", () => {
    const spaced = redactPaths("open /Users/someone/My Path With Space/.env failed");
    expect(spaced).toContain("[path]");
    expect(spaced).not.toContain("/Users/");
    expect(spaced).not.toContain("With Space");
    expect(spaced).not.toContain("My Path");
    expect(spaced).not.toContain(".env");

    const stack = [
      "Error: EISDIR: illegal operation on a directory, read '/Users/someone/My Path With Space/src/preflight.ts'",
      "    at buildIsolatedEnv (/Users/someone/My Path With Space/src/preflight.ts:72:41)",
      "    at file:///Users/someone/WorkSpace/Octoooo/src/preflight.ts:72:41",
    ].join("\n");
    const redacted = redactPaths(stack);
    expect(redacted).not.toContain("/Users/");
    expect(redacted).not.toContain("With Space");
    expect(redacted).not.toContain("preflight.ts");
    expect(redacted).toContain("[stack]");
  });

  it("redactPaths 覆盖带空格 file://、任意 POSIX 根、/bin、Windows 与非栈行", () => {
    const fileUri = redactPaths(
      "open file:///Users/someone/My Path With Space/.env failed",
    );
    expect(fileUri).toContain("[path]");
    expect(fileUri).not.toContain("file://");
    expect(fileUri).not.toContain("With Space");

    const bin = redactPaths("cannot execute /bin/launchctl print");
    expect(bin).toContain("[path]");
    expect(bin).not.toContain("/bin/");

    const generic = redactPaths("failed /opt/custom/app/config.env while starting");
    expect(generic).toContain("[path]");
    expect(generic).not.toContain("/opt/");

    const windows = redactPaths('cannot open C:\\Users\\My Path\\file.env today');
    expect(windows).toContain("[path]");
    expect(windows).not.toContain("C:\\Users");
    expect(windows).not.toContain("My Path");
  });

  it("redactPaths 覆盖正斜杠 UNC、混合 UNC、撇号/引号/%20，且不把 ENOENT 当盘符", () => {
    const cases = [
      "open //server/share/My Secret/file.env",
      "open \\\\server/share/My Secret/file.env",
      "open //server\\share\\My Secret\\file.env",
      "open /Users/O'Brien/My Secret/file.env",
      'open "/Users/quoted/My Secret/file.env"',
      "open /Users/name/My%20Secret/file.env",
    ];
    for (const input of cases) {
      const redacted = redactPaths(input);
      expect(redacted, input).toContain("[path]");
      expect(redacted, input).not.toContain("My Secret");
      expect(redacted, input).not.toContain("My%20Secret");
      expect(redacted, input).not.toContain("//server");
      expect(redacted, input).not.toContain("O'Brien");
    }
    expect(redactPaths("ENOENT:/srv/private/My Secret/config.env")).toBe("ENOENT:[path]");
  });

  it("redactPaths 覆盖冒号后 POSIX、Windows 正斜杠/UNC、file URI 变体与原生 Error stack", () => {
    const cases = [
      "ENOENT:/srv/private/My Secret/config.env",
      "open C:/Users/Alice/My Secret/file.env",
      "open \\\\server\\share\\My Secret\\file.env",
      "open file:///C:/Users/Alice/My Secret/file.env",
      "open file://server/share/My Secret/file.env",
      "open file://server/share/My%20Secret/file.env",
      "open file:///C:/Users/Alice/My%20Secret/file.env",
      "open [path]:/Users/Alice/My Secret/file.env:10:2",
    ];
    for (const input of cases) {
      const redacted = redactPaths(input);
      expect(redacted, input).toContain("[path]");
      expect(redacted, input).not.toContain("/srv/");
      expect(redacted, input).not.toContain("C:/Users");
      expect(redacted, input).not.toContain("\\\\server");
      expect(redacted, input).not.toContain("file://");
      expect(redacted, input).not.toContain("/Users/");
      expect(redacted, input).not.toContain("My Secret");
      expect(redacted, input).not.toContain("My%20Secret");
    }

    const native = new Error(
      "ENOENT: no such file or directory, open '/srv/private/My Secret/config.env'",
    );
    const stacked = redactPaths(native.stack ?? native.message);
    expect(stacked).not.toContain("/srv/");
    expect(stacked).not.toContain("My Secret");
    expect(stacked).toMatch(/\[path]|\[stack]/);
  });

  it("redactPaths 覆盖 Windows extended/Unicode UNC 与混合分隔符，且不误判普通标签", () => {
    const cases = [
      "open \\\\?\\UNC\\server\\share\\My Secret\\file.env",
      "open \\\\?\\C:\\Users\\Jane Doe\\secret.env",
      "open \\\\服务器\\共享\\秘密\\file.env",
      "open //服务器/共享/秘密/file.env",
      "open \\\\服务器/共享\\秘密/file.env",
      "open //服务器\\共享/秘密\\file.env",
      "open \\\\?\\UNC\\server/share\\My Secret/file.env",
      "open \\\\?\\UNC\\服务器\\共享\\秘密\\file.env",
      "open \\\\?\\C:/Users/Jane Doe/secret.env",
    ];
    for (const input of cases) {
      const redacted = redactPaths(input);
      expect(redacted, input).toContain("[path]");
      expect(redacted, input).not.toContain("My Secret");
      expect(redacted, input).not.toContain("Jane Doe");
      expect(redacted, input).not.toContain("服务器");
      expect(redacted, input).not.toContain("共享");
      expect(redacted, input).not.toContain("秘密");
      expect(redacted, input).not.toContain("\\\\server");
      expect(redacted, input).not.toContain("//server");
      expect(redacted, input).not.toContain("\\\\?\\UNC");
      expect(redacted, input).not.toContain("UNC\\server");
      expect(redacted, input).not.toContain("C:\\Users");
      expect(redacted, input).not.toContain("C:/Users");
    }

    const labels = [
      "READY: ok",
      "C: drive label",
      "phase A:B/C",
      "label alpha:beta",
      "ENOENT: no such file",
    ];
    for (const label of labels) {
      expect(redactPaths(label), label).toBe(label);
    }
  });

  it("redactSensitiveText 精确替换 24 字符 secret、保留换行，且不复制第二套正则", () => {
    const callbackSecret = "short-callback-secret-24";
    expect(callbackSecret.length).toBe(24);
    const ntfyToken = "ntfy-tok";
    const input = [
      `callback=${callbackSecret}`,
      `ntfy=${ntfyToken}`,
      "posix=/Users/Secret Workspace/file.env",
      "keep-this-line",
    ].join("\n");
    const redacted = redactSensitiveText(input, [callbackSecret, ntfyToken]);
    expect(redacted).toContain("\n");
    expect(redacted).toContain("keep-this-line");
    expect(redacted).not.toContain(callbackSecret);
    expect(redacted).not.toContain(ntfyToken);
    expect(redacted).not.toContain("Secret Workspace");
    expect(redacted).toContain("[redacted]");
    expect(redacted).toContain("[path]");
  });

  it("拒绝 tracked、仓库外、symlink、目录和缺 option 值，且不在写入前改目标", () => {
    const packageJson = join(process.cwd(), "package.json");
    const beforePackage = fingerprint(packageJson);
    expect(() => initLocalEnv({ envFile: packageJson })).toThrow();
    expect(fingerprint(packageJson)).toEqual(beforePackage);
    expect(readdirSync(process.cwd()).some((name) => name.includes("package.json.tmp-"))).toBe(
      false,
    );

    const readme = join(process.cwd(), "README.md");
    const beforeReadme = fingerprint(readme);
    expect(() => initLocalEnv({ envFile: readme })).toThrow();
    expect(fingerprint(readme)).toEqual(beforeReadme);

    const example = join(process.cwd(), ".env.example");
    const beforeExample = fingerprint(example);
    expect(() => initLocalEnv({ envFile: example })).toThrow();
    expect(fingerprint(example)).toEqual(beforeExample);

    const outside = join(tmpdir(), ".env");
    expect(() => initLocalEnv({ envFile: outside })).toThrow("仓库内");

    const linked = join(process.cwd(), `.env.symlink-${String(process.pid)}`);
    extraFiles.push(linked);
    symlinkSync(packageJson, linked);
    const beforeLinkedTarget = fingerprint(packageJson);
    expect(() => initLocalEnv({ envFile: linked })).toThrow();
    expect(fingerprint(packageJson)).toEqual(beforeLinkedTarget);
    expect(existsSync(`${linked}.tmp-${String(process.pid)}`)).toBe(false);

    const asDir = join(process.cwd(), `.env.dir-${String(process.pid)}`);
    extraFiles.push(asDir);
    mkdirSync(asDir, { mode: 0o700 });
    expect(() => initLocalEnv({ envFile: asDir })).toThrow();
    expect(statSync(asDir).isDirectory()).toBe(true);

    const spawnEnv = withoutDotenvPath(process.env);
    for (const key of Object.keys(spawnEnv)) {
      if (key.startsWith("OCTO_")) delete spawnEnv[key];
    }
    const missing = runPnpm(["env:init", "--", "--env-file", "--replace"], spawnEnv);
    expect(missing.status).not.toBe(0);
    expect(`${missing.stdout}\n${missing.stderr}`).toContain("缺少参数值");
    expect(`${missing.stdout}\n${missing.stderr}`).not.toMatch(/\s+at\s+/);
    expect(fingerprint(packageJson)).toEqual(beforePackage);
  });

  it("展开式 IPv6 自生成 URL 匹配；no-replace 在最终 URL 不一致时落盘前失败", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-url-final-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    initTestEnv({ envFile, replace: true, host: "0:0:0:0:0:0:0:1", port: 19001 }, capture().io);
    const generated = parseDotenv(readFileSync(envFile, "utf8"));
    expect(generated.OCTO_HOST).toBe("0:0:0:0:0:0:0:1");
    expect(generated.OCTO_URL).toBe("http://[::1]:19001");
    expect(
      urlMatchesListen(generated.OCTO_URL ?? "", generated.OCTO_HOST ?? "", generated.OCTO_PORT ?? ""),
    ).toBe(true);

    const original = [
      "OCTO_HOST=127.0.0.1",
      "OCTO_PORT=8787",
      "OCTO_URL=http://127.0.0.1:9",
      `OCTO_SOURCE_TOKEN=${existingSource}`,
    ].join("\n") + "\n";
    writeFileSync(envFile, original, { mode: 0o600 });
    expect(() =>
      initTestEnv({ envFile, url: "http://127.0.0.1:8787" }, capture().io),
    ).toThrow("OCTO_URL");
    expect(readFileSync(envFile, "utf8")).toBe(original);
    expect(readdirSync(directory).some((name) => name.includes(".tmp-"))).toBe(false);
  });

  it("env:init 参数解析 fail-closed，支持 --name=value，错误时不改默认或候选目标", { timeout: 30_000 }, () => {
    const defaultEnv = join(process.cwd(), ".env");
    const beforeDefault = statFingerprint(defaultEnv);
    const candidate = join(process.cwd(), `.env.p0m1-${String(process.pid)}`);
    extraFiles.push(candidate);
    writeFileSync(candidate, "OCTO_HOST=127.0.0.1\nOCTO_PORT=8787\n", { mode: 0o600 });
    const beforeCandidate = fingerprint(candidate);
    const spawnEnv = withoutDotenvPath(process.env);
    for (const key of Object.keys(spawnEnv)) {
      if (key.startsWith("OCTO_")) delete spawnEnv[key];
    }

    expect(() => parseEnvInitArgs(["--db-path", "--replace"])).toThrow("缺少参数值");
    expect(() => parseEnvInitArgs(["--host", "--replace"])).toThrow("缺少参数值");
    expect(() => parseEnvInitArgs(["--callback-base", "--replace"])).toThrow("缺少参数值");
    expect(() => parseEnvInitArgs(["--unknown"])).toThrow("未知参数");
    expect(() => parseEnvInitArgs(["--host", "127.0.0.1", "--host", "10.0.0.1"])).toThrow(
      "重复参数",
    );
    expect(() => parseEnvInitArgs(["--replace=true"])).toThrow("不接受值");
    expect(() => parseEnvInitArgs(["--port", "0"])).toThrow("十进制");
    expect(() => parseEnvInitArgs(["--env-file="])).toThrow("缺少参数值");
    expect(parseEnvInitArgs(["--env-file=.env.test"]).envFile).toBe(".env.test");
    expect(parseEnvInitArgs(["--", "--env-file=.env.test"]).envFile).toBe(".env.test");
    expect(parseEnvInitArgs(["--env-file", candidate, "--replace"]).replace).toBe(true);

    const assertParseFailure = (args: string[], snippet: string): void => {
      const result = runEnvInit(args, spawnEnv);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(result.status, output).not.toBe(0);
      expect(output).toContain(snippet);
      expect(output).not.toMatch(/\s+at\s+/);
      expect(output).not.toContain(candidate);
      expect(output).not.toContain("/Users/");
      expect(output).not.toContain("OCTO_SOURCE_TOKEN=");
      expect(statFingerprint(defaultEnv)).toEqual(beforeDefault);
      expect(fingerprint(candidate)).toEqual(beforeCandidate);
      expect(
        readdirSync(process.cwd()).some(
          (name) => name.startsWith(".env") && name.includes(".tmp-"),
        ),
      ).toBe(false);
    };

    assertParseFailure(["--db-path", "--replace"], "缺少参数值");
    assertParseFailure(["--host", "--replace"], "缺少参数值");
    assertParseFailure(["--callback-base", "--replace"], "缺少参数值");
    assertParseFailure(["--not-a-flag"], "未知参数");
    assertParseFailure(["--host", "127.0.0.1", "--host", "10.0.0.1"], "重复参数");
    assertParseFailure(["--env-file", candidate, "--port", "0"], "十进制");
    assertParseFailure(["--env-file", candidate, "--weird"], "未知参数");

    const created = join(process.cwd(), `.env.p0eq-${String(process.pid)}`);
    extraFiles.push(created);
    const equals = runPnpm(
      ["env:init", "--", `--env-file=${created}`, "--replace"],
      spawnEnv,
    );
    expect(equals.status, equals.stderr || equals.stdout).toBe(0);
    expect(existsSync(created)).toBe(true);
    expect(equals.stdout).not.toContain(created);
    expect(statFingerprint(defaultEnv)).toEqual(beforeDefault);
    expect(fingerprint(candidate)).toEqual(beforeCandidate);
  });

  it("initLocalEnv 拒绝持久 port 0 且不写目标", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-port0-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    expect(() => initTestEnv({ envFile, port: 0 }, capture().io)).toThrow("十进制");
    expect(existsSync(envFile)).toBe(false);
    expect(readdirSync(directory).some((name) => name.includes(".tmp-"))).toBe(false);
  });

  it("env:init 提交前检测 owner 并发替换且保留外部更新", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-concurrent-owner-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const saved = join(directory, ".env.saved");
    const externalMarker = "external-owner-update-marker";
    const original = [
      "OCTO_HOST=127.0.0.1",
      "OCTO_PORT=8787",
      "OCTO_URL=http://127.0.0.1:8787",
      "OCTO_DB_PATH=data/octoooo.sqlite",
      "OCTO_EVENT_LOG=logs/events.jsonl",
      "OCTO_DEVICES_PATH=devices.yaml",
      `OCTO_SOURCE_TOKEN=${sourceToken}`,
      `OCTO_OWNER_TOKEN=${ownerToken}`,
    ].join("\n") + "\n";
    const replacement = `${original}OCTO_EXTERNAL_MARKER=${externalMarker}\n`;
    writeFileSync(envFile, original, { mode: 0o600 });
    chmodSync(envFile, 0o600);
    let replacementBefore: ReturnType<typeof fingerprint> | undefined;
    const { outputs, io } = capture();
    let caught: unknown;

    try {
      initTestEnv(
        {
          envFile,
          fileOps: {
            beforeCommit: () => {
              renameSync(envFile, saved);
              writeFileSync(envFile, replacement, { mode: 0o600 });
              chmodSync(envFile, 0o600);
              replacementBefore = fingerprint(envFile);
            },
          },
        },
        io,
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    if (!(caught instanceof Error)) throw new Error("expected concurrent error");
    expect(caught.message).toBe("环境文件已被并发修改");
    expect(caught.message).not.toContain(directory);
    expect(caught.message).not.toContain(externalMarker);
    expect(outputs).toEqual([]);
    expect(replacementBefore).toBeDefined();
    if (replacementBefore === undefined) throw new Error("replacement hook did not run");
    expect(fingerprint(envFile)).toEqual(replacementBefore);
    expect(readFileSync(envFile, "utf8")).toBe(replacement);
    expect(readFileSync(saved, "utf8")).toBe(original);
    expect(
      readdirSync(directory).filter(
        (name) =>
          name.includes(".tmp-") ||
          name.endsWith(".octoooo-lock") ||
          name.startsWith(".octoooo-cleanup-"),
      ),
    ).toEqual([]);
  });

  it("env:init 检查后 rename 前的 owner 更新不会丢失", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-post-check-owner-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const externalMarker = "post-check-owner-update";
    const original = [
      "OCTO_HOST=127.0.0.1",
      "OCTO_PORT=8787",
      "OCTO_URL=http://127.0.0.1:8787",
      "OCTO_DB_PATH=data/octoooo.sqlite",
      "OCTO_EVENT_LOG=logs/events.jsonl",
      "OCTO_DEVICES_PATH=devices.yaml",
      `OCTO_SOURCE_TOKEN=${sourceToken}`,
      `OCTO_OWNER_TOKEN=${ownerToken}`,
    ].join("\n") + "\n";
    const replacement = `${original}OCTO_EXTERNAL_MARKER=${externalMarker}\n`;
    writeFileSync(envFile, original, { mode: 0o600 });
    chmodSync(envFile, 0o600);
    const { outputs, io } = capture();
    let caught: unknown;
    let renameCalled = false;

    try {
      initTestEnv(
        {
          envFile,
          fileOps: {
            renameSync: (source, destination) => {
              expect(source).toBe(envFile);
              writeFileSync(envFile, replacement, { mode: 0o600 });
              chmodSync(envFile, 0o600);
              renameSync(source, destination);
              renameCalled = true;
            },
          },
        },
        io,
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(Error);
    if (!(caught instanceof Error)) throw new Error("expected post-check concurrent error");
    expect(caught.message).toBe("环境文件已被并发修改");
    expect(caught.message).not.toContain(directory);
    expect(caught.message).not.toContain(externalMarker);
    expect(renameCalled).toBe(true);
    expect(outputs).toEqual([]);
    expect(readFileSync(envFile, "utf8")).toBe(replacement);
    expect(statSync(envFile).mode & 0o777).toBe(0o600);

    const recoveries = readdirSync(directory).filter((name) =>
      name.includes(".env.octoooo-recovery-"),
    );
    expect(recoveries).toHaveLength(1);
    const recovery = join(directory, recoveries[0] ?? "missing-recovery");
    expect(statSync(recovery).isFile()).toBe(true);
    expect(statSync(recovery).mode & 0o777).toBe(0o600);
    expect(readFileSync(recovery, "utf8")).toBe(replacement);
  });

  it("env:init 重入时内层提交且外层拒绝覆盖", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-reentry-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const original = [
      "OCTO_HOST=127.0.0.1",
      "OCTO_PORT=8787",
      "OCTO_URL=http://127.0.0.1:8787",
      "OCTO_DB_PATH=data/octoooo.sqlite",
      "OCTO_EVENT_LOG=logs/events.jsonl",
      "OCTO_DEVICES_PATH=devices.yaml",
      `OCTO_SOURCE_TOKEN=${sourceToken}`,
      `OCTO_OWNER_TOKEN=${ownerToken}`,
    ].join("\n") + "\n";
    writeFileSync(envFile, original, { mode: 0o600 });
    chmodSync(envFile, 0o600);
    const outer = capture();
    const nested = capture();
    let innerResult: LocalEnvResult | undefined;
    let outerError: unknown;

    try {
      initTestEnv(
        {
          envFile,
          replace: true,
          port: 19002,
          fileOps: {
            beforeCommit: () => {
              innerResult = initTestEnv(
                { envFile, replace: true, port: 19003 },
                nested.io,
              );
            },
          },
        },
        outer.io,
      );
    } catch (error) {
      outerError = error;
    }

    expect(outerError).toBeInstanceOf(Error);
    if (!(outerError instanceof Error)) throw new Error("expected outer concurrent error");
    expect(outerError.message).toBe("环境文件已被并发修改");
    expect(outerError.message).not.toContain(directory);
    expect(outer.outputs).toEqual([]);
    expect(innerResult).toBeDefined();
    if (innerResult === undefined) throw new Error("inner env:init did not complete");
    expect(innerResult.status).toBe("updated");
    expect(innerResult.recovery).toBe("retained");
    expect(nested.outputs).toHaveLength(1);
    expect(parseDotenv(readFileSync(envFile, "utf8")).OCTO_PORT).toBe("19003");

    const recoveries = readdirSync(directory).filter((name) =>
      name.includes(".env.octoooo-recovery-"),
    );
    expect(recoveries).toHaveLength(1);
    for (const name of recoveries) {
      const recovery = statSync(join(directory, name));
      expect(recovery.isFile()).toBe(true);
      expect(recovery.mode & 0o777).toBe(0o600);
    }
  });

  it("env:init 在 secret/写入前拒绝非法 host、callback、ntfy 与 endpoint", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-semantic-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const original = [
      "OCTO_HOST=127.0.0.1",
      "OCTO_PORT=8787",
      "OCTO_URL=http://127.0.0.1:8787",
      `OCTO_SOURCE_TOKEN=${existingSource}`,
    ].join("\n") + "\n";
    writeFileSync(envFile, original, { mode: 0o600 });
    const before = fingerprint(envFile);
    const defaultEnv = join(process.cwd(), ".env");
    const beforeDefault = fingerprint(defaultEnv);
    const forbidWrite: LocalEnvFileOps = {
      writeFileSync: () => {
        throw new Error("unexpected write");
      },
    };
    const { outputs, io } = capture();

    expect(() =>
      initTestEnv({ envFile, replace: true, host: "example.com", fileOps: forbidWrite }, io),
    ).toThrow(/OCTO_HOST|公网/);
    expect(() =>
      initTestEnv({ envFile, replace: true, host: "0.0.0.0", fileOps: forbidWrite }, io),
    ).toThrow("OCTO_ALLOW_REMOTE");
    expect(() =>
      initTestEnv(
        { envFile, replace: true, callbackBaseUrl: "ftp://example.com/hook", fileOps: forbidWrite },
        io,
      ),
    ).toThrow("HTTPS");
    expect(() =>
      initTestEnv(
        {
          envFile,
          replace: true,
          url: "http://127.0.0.1:9",
          fileOps: forbidWrite,
        },
        io,
      ),
    ).toThrow("OCTO_URL");

    const ntfyFile = join(directory, ".env.ntfy");
    writeFileSync(
      ntfyFile,
      [
        "OCTO_HOST=127.0.0.1",
        "OCTO_PORT=8787",
        "OCTO_NTFY_TOPIC=topic",
        "OCTO_NTFY_SERVER=http://example.com",
        "OCTO_CALLBACK_BASE_URL=https://example.com/cb",
        `OCTO_SOURCE_TOKEN=${existingSource}`,
      ].join("\n") + "\n",
      { mode: 0o600 },
    );
    const beforeNtfy = fingerprint(ntfyFile);
    expect(() => initTestEnv({ envFile: ntfyFile, fileOps: forbidWrite }, io)).toThrow(
      "OCTO_NTFY_SERVER",
    );

    expect(fingerprint(envFile)).toEqual(before);
    expect(fingerprint(ntfyFile)).toEqual(beforeNtfy);
    expect(fingerprint(defaultEnv)).toEqual(beforeDefault);
    expect(outputs).toEqual([]);
    expect(readdirSync(directory).some((name) => name.includes(".tmp-"))).toBe(false);
  });

  it("env:init 拒绝 wildcard 别名、非法 callback/ntfy 与 secret 复用且不落盘", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-canonical-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    const original = [
      "OCTO_HOST=127.0.0.1",
      "OCTO_PORT=8787",
      "OCTO_URL=http://127.0.0.1:8787",
      `OCTO_SOURCE_TOKEN=${existingSource}`,
      "OCTO_OWNER_TOKEN=already-owner-token-0123456789ab",
    ].join("\n") + "\n";
    writeFileSync(envFile, original, { mode: 0o600 });
    const before = fingerprint(envFile);
    const { outputs, io } = capture();
    const forbidWrite: LocalEnvFileOps = {
      writeFileSync: () => {
        throw new Error("unexpected write");
      },
    };

    for (const host of [
      "::",
      "0:0:0:0:0:0:0:0",
      "::0",
      "0:0::0",
      "::ffff:0.0.0.0",
      "::ffff:0:0",
    ]) {
      expect(
        () => initTestEnv({ envFile, replace: true, host, fileOps: forbidWrite }, io),
        host,
      ).toThrow("OCTO_ALLOW_REMOTE");
    }

    for (const callbackBaseUrl of [
      "ftp://127.0.0.1/cb",
      "file://127.0.0.1/tmp/cb",
      "ws://127.0.0.1/cb",
      "https://u:p@cb.example/base",
      "https://cb.example/base?x=1",
      "https://cb.example/base#h",
      " https://cb.example/base",
      "https://cb.example/base ",
    ]) {
      expect(
        () =>
          initTestEnv(
            { envFile, replace: true, callbackBaseUrl, fileOps: forbidWrite },
            io,
          ),
        callbackBaseUrl,
      ).toThrow(/HTTPS|用户信息|查询或片段/u);
    }

    const ntfyTokenOnlyFile = join(directory, ".env.ntfy-token-only");
    writeFileSync(
      ntfyTokenOnlyFile,
      [
        "OCTO_HOST=127.0.0.1",
        "OCTO_PORT=8787",
        "OCTO_NTFY_TOKEN=ntfy-token-value",
        `OCTO_SOURCE_TOKEN=${existingSource}`,
      ].join("\n") + "\n",
      { mode: 0o600 },
    );
    const beforeTokenOnly = fingerprint(ntfyTokenOnlyFile);
    expect(() => initTestEnv({ envFile: ntfyTokenOnlyFile, fileOps: forbidWrite }, io)).toThrow(
      "--callback-base",
    );

    const ntfyTokenFile = join(directory, ".env.ntfy-token");
    writeFileSync(
      ntfyTokenFile,
      [
        "OCTO_HOST=127.0.0.1",
        "OCTO_PORT=8787",
        "OCTO_NTFY_TOKEN=ntfy-token-value",
        "OCTO_CALLBACK_BASE_URL=https://example.com/cb",
        `OCTO_SOURCE_TOKEN=${existingSource}`,
      ].join("\n") + "\n",
      { mode: 0o600 },
    );
    const beforeToken = fingerprint(ntfyTokenFile);
    expect(() => initTestEnv({ envFile: ntfyTokenFile, fileOps: forbidWrite }, io)).toThrow(
      "OCTO_NTFY_TOPIC",
    );

    const ntfyServerFile = join(directory, ".env.ntfy-server");
    writeFileSync(
      ntfyServerFile,
      [
        "OCTO_HOST=127.0.0.1",
        "OCTO_PORT=8787",
        "OCTO_NTFY_SERVER=https://ntfy.sh",
        "OCTO_CALLBACK_BASE_URL=https://example.com/cb",
        `OCTO_SOURCE_TOKEN=${existingSource}`,
      ].join("\n") + "\n",
      { mode: 0o600 },
    );
    const beforeServer = fingerprint(ntfyServerFile);
    expect(() => initTestEnv({ envFile: ntfyServerFile, fileOps: forbidWrite }, io)).toThrow(
      "OCTO_NTFY_TOPIC",
    );

    const reusedFile = join(directory, ".env.reused");
    const reused = [
      "OCTO_HOST=127.0.0.1",
      "OCTO_PORT=8787",
      `OCTO_SOURCE_TOKEN=${existingSource}`,
      `OCTO_OWNER_TOKEN=${existingSource}`,
    ].join("\n") + "\n";
    writeFileSync(reusedFile, reused, { mode: 0o600 });
    const beforeReused = fingerprint(reusedFile);
    expect(() => initTestEnv({ envFile: reusedFile, fileOps: forbidWrite }, io)).toThrow("不得复用");

    const callbackReusedFile = join(directory, ".env.cb-reused");
    const callbackReused = [
      "OCTO_HOST=127.0.0.1",
      "OCTO_PORT=8787",
      "OCTO_CALLBACK_BASE_URL=https://example.com/cb",
      `OCTO_SOURCE_TOKEN=${existingSource}`,
      "OCTO_OWNER_TOKEN=already-owner-token-0123456789ab",
      `OCTO_CALLBACK_SECRET=${existingSource}`,
    ].join("\n") + "\n";
    writeFileSync(callbackReusedFile, callbackReused, { mode: 0o600 });
    const beforeCallbackReused = fingerprint(callbackReusedFile);
    expect(() => initTestEnv({ envFile: callbackReusedFile, fileOps: forbidWrite }, io)).toThrow(
      "不得复用",
    );

    expect(fingerprint(envFile)).toEqual(before);
    expect(fingerprint(ntfyTokenOnlyFile)).toEqual(beforeTokenOnly);
    expect(fingerprint(ntfyTokenFile)).toEqual(beforeToken);
    expect(fingerprint(ntfyServerFile)).toEqual(beforeServer);
    expect(fingerprint(reusedFile)).toEqual(beforeReused);
    expect(fingerprint(callbackReusedFile)).toEqual(beforeCallbackReused);
    expect(outputs).toEqual([]);
    expect(readdirSync(directory).some((name) => name.includes(".tmp-"))).toBe(false);
  });

  it("env:init 拒绝显式空 ntfy 键且不落盘", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-ntfy-empty-"));
    directories.push(directory);
    const { outputs, io } = capture();
    const forbidWrite: LocalEnvFileOps = {
      writeFileSync: () => {
        throw new Error("unexpected write");
      },
    };

    const cases: Array<{ name: string; body: string[]; error: RegExp | string }> = [
      {
        name: "empty-topic",
        body: [
          "OCTO_HOST=127.0.0.1",
          "OCTO_PORT=8787",
          "OCTO_NTFY_TOPIC=",
          "OCTO_CALLBACK_BASE_URL=https://example.com/cb",
          `OCTO_SOURCE_TOKEN=${existingSource}`,
        ],
        error: "OCTO_NTFY_TOPIC",
      },
      {
        name: "empty-server",
        body: [
          "OCTO_HOST=127.0.0.1",
          "OCTO_PORT=8787",
          "OCTO_NTFY_TOPIC=topic",
          "OCTO_NTFY_SERVER=",
          "OCTO_CALLBACK_BASE_URL=https://example.com/cb",
          `OCTO_SOURCE_TOKEN=${existingSource}`,
        ],
        error: /OCTO_NTFY_SERVER|HTTPS/u,
      },
      {
        name: "empty-token",
        body: [
          "OCTO_HOST=127.0.0.1",
          "OCTO_PORT=8787",
          "OCTO_NTFY_TOPIC=topic",
          "OCTO_NTFY_TOKEN=",
          "OCTO_CALLBACK_BASE_URL=https://example.com/cb",
          `OCTO_SOURCE_TOKEN=${existingSource}`,
        ],
        error: "OCTO_NTFY_TOKEN",
      },
      {
        name: "whitespace-server",
        body: [
          "OCTO_HOST=127.0.0.1",
          "OCTO_PORT=8787",
          "OCTO_NTFY_TOPIC=topic",
          'OCTO_NTFY_SERVER="  "',
          "OCTO_CALLBACK_BASE_URL=https://example.com/cb",
          `OCTO_SOURCE_TOKEN=${existingSource}`,
        ],
        error: /OCTO_NTFY_SERVER|HTTPS/u,
      },
      {
        name: "empty-server-no-callback",
        body: [
          "OCTO_HOST=127.0.0.1",
          "OCTO_PORT=8787",
          "OCTO_NTFY_SERVER=",
          `OCTO_SOURCE_TOKEN=${existingSource}`,
        ],
        error: "--callback-base",
      },
    ];

    for (const entry of cases) {
      const envFile = join(directory, `.env.${entry.name}`);
      const original = `${entry.body.join("\n")}\n`;
      writeFileSync(envFile, original, { mode: 0o600 });
      const before = fingerprint(envFile);
      expect(() => initTestEnv({ envFile, fileOps: forbidWrite }, io), entry.name).toThrow(
        entry.error,
      );
      expect(fingerprint(envFile), entry.name).toEqual(before);
    }

    expect(outputs).toEqual([]);
    expect(readdirSync(directory).some((name) => name.includes(".tmp-"))).toBe(false);
  });

  it("env:init 接受 localhost，落盘后运行时归一为 127.0.0.1", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-env-localhost-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    initTestEnv({ envFile, replace: true, host: "localhost" }, capture().io);
    const parsed = parseDotenv(readFileSync(envFile, "utf8"));
    expect(parsed.OCTO_HOST).toBe("localhost");
    expect(parsed.OCTO_URL).toBe("http://127.0.0.1:8787");
    expect(loadConfig(parsed, directory).host).toBe("127.0.0.1");
    expect(gatewayOrigin(parsed)).toBe("http://127.0.0.1:8787");
  });

  it("preflight CLI 参数 fail-closed，错误 profile 不回退默认 .env", () => {
    const defaultEnv = join(process.cwd(), ".env");
    const beforeDefault = fingerprint(defaultEnv);
    const candidate = join(process.cwd(), `.env.p0pf-${String(process.pid)}`);
    extraFiles.push(candidate);
    writeFileSync(candidate, "OCTO_HOST=127.0.0.1\nOCTO_PORT=8787\n", { mode: 0o600 });
    const beforeCandidate = fingerprint(candidate);
    const spawnEnv = withoutDotenvPath(process.env);
    for (const key of Object.keys(spawnEnv)) {
      if (key.startsWith("OCTO_")) delete spawnEnv[key];
    }

    expect(() => parsePreflightArgs(["--env-file", "--require-build"])).toThrow("缺少参数值");
    expect(() => parsePreflightArgs(["--unknown"])).toThrow("未知参数");
    expect(() => parsePreflightArgs(["--require-build=true"])).toThrow("不接受值");
    expect(() => parsePreflightArgs(["positional"])).toThrow("未知参数");
    expect(() => parsePreflightArgs(["--env-file", candidate, "--env-file", candidate])).toThrow(
      "重复参数",
    );
    expect(parsePreflightArgs(["--env-file=.env.test"]).envFile).toBe(".env.test");
    expect(parsePreflightArgs(["--require-build"]).requireBuild).toBe(true);

    const runPreflightCli = (args: string[]): { status: number; stdout: string; stderr: string } => {
      try {
        return {
          status: 0,
          stdout: execFileSync(
            process.execPath,
            [
              join(process.cwd(), "node_modules/tsx/dist/cli.mjs"),
              join(process.cwd(), "src/preflight.ts"),
              "--",
              ...args,
            ],
            { cwd: process.cwd(), env: spawnEnv, encoding: "utf8" },
          ),
          stderr: "",
        };
      } catch (error) {
        const failed = error as { status?: number | null; stdout?: string; stderr?: string };
        return {
          status: failed.status ?? 1,
          stdout: String(failed.stdout ?? ""),
          stderr: String(failed.stderr ?? ""),
        };
      }
    };

    const assertCliFailure = (args: string[], snippet: string): void => {
      const result = runPreflightCli(args);
      const output = `${result.stdout}\n${result.stderr}`;
      expect(result.status, output).not.toBe(0);
      expect(output).toContain(snippet);
      expect(output).not.toMatch(/\s+at\s+/);
      expect(output).not.toContain(candidate);
      expect(output).not.toContain("/Users/");
      expect(fingerprint(defaultEnv)).toEqual(beforeDefault);
      expect(fingerprint(candidate)).toEqual(beforeCandidate);
    };

    assertCliFailure(["--unknown"], "未知参数");
    assertCliFailure(["--env-file", "--require-build"], "缺少参数值");
    assertCliFailure(["--require-build=true"], "不接受值");
    assertCliFailure(["oops"], "未知参数");
    expect(fingerprint(defaultEnv)).toEqual(beforeDefault);
  });

  it("fresh Gateway 数据目录 700、SQLite/WAL/SHM/JSONL 为 600", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-fresh-mode-"));
    directories.push(directory);
    const previous = process.umask(0o022);
    const gateway = new Gateway({
      host: "127.0.0.1",
      port: 0,
      databasePath: join(directory, "data", "octoooo.sqlite"),
      eventLogPath: join(directory, "logs", "events.jsonl"),
      providerInventoryPath: join(process.cwd(), "devices.yaml"),
      sourceToken,
      ownerToken,
      pairingTtlMs: 60_000,
      maxBodyBytes: 32 * 1024,
      callback: null,
      ntfy: null,
    });
    try {
      await gateway.start();
      const dbPath = join(directory, "data", "octoooo.sqlite");
      const logPath = join(directory, "logs", "events.jsonl");
      expect(statSync(join(directory, "data")).mode & 0o777).toBe(0o700);
      expect(statSync(join(directory, "logs")).mode & 0o777).toBe(0o700);
      expect(statSync(dbPath).mode & 0o777).toBe(0o600);
      expect(statSync(logPath).mode & 0o777).toBe(0o600);
      for (const suffix of ["-wal", "-shm"]) {
        const sidecar = `${dbPath}${suffix}`;
        if (existsSync(sidecar) && statSync(sidecar).isFile()) {
          expect(statSync(sidecar).mode & 0o777).toBe(0o600);
        }
      }
      const preflight = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: {
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
          OCTO_HOST: "127.0.0.1",
          OCTO_PORT: bindPort,
          OCTO_DB_PATH: dbPath,
          OCTO_EVENT_LOG: logPath,
          OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
        },
      });
      expect(check(preflight, "permissions")?.status, JSON.stringify(preflight.checks)).toBe("ok");
    } finally {
      process.umask(previous);
      await gateway.stop();
    }
  });

  it("Store :memory: 不要求文件系统权限", () => {
    const store = new Store(":memory:");
    try {
      expect(store.getContext().context).toBe("home");
    } finally {
      store.close();
    }
  });

  it("preflight 在覆盖前拒绝非法与临时端口", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-preflight-port-"));
    directories.push(directory);
    const base = {
      OCTO_SOURCE_TOKEN: sourceToken,
      OCTO_OWNER_TOKEN: ownerToken,
      OCTO_HOST: "127.0.0.1",
      OCTO_DB_PATH: join(directory, "octoooo.sqlite"),
      OCTO_EVENT_LOG: join(directory, "events.jsonl"),
      OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
    };
    for (const port of ["0", "0junk", "8787junk", "8787.5", "65536", "080", ""]) {
      const result = await runPreflight({
        cwd: directory,
        repositoryRoot: process.cwd(),
        env: { ...base, OCTO_PORT: port },
      });
      expect(result.ok, port).toBe(false);
      expect(check(result, "config")?.status, port).toBe("failed");
      expect(check(result, "url")?.status, port).not.toBe("ok");
      expect(check(result, "port")?.status, port).not.toBe("ok");
    }
  });
});

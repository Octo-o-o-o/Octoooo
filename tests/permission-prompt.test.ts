import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const hookPath = join(process.cwd(), "examples/claude-code/hooks/permission-prompt.mjs");
const sourceToken = "hook-source-token-0123456789abcdef";
const secrets = [
  "must-not-leak",
  "/private/must-not-leak.jsonl",
  "/private/must-not-leak-project",
  "SECRET-TITLE",
  "SECRET-MESSAGE",
  "SECRET-TRANSCRIPT",
  "SECRET-ASSISTANT",
];

function isolatedEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.DOTENV_CONFIG_PATH;
  for (const key of Object.keys(env)) {
    if (key.startsWith("OCTO_")) delete env[key];
  }
  return { ...env, ...extra };
}

function collectChild(child: ReturnType<typeof spawn>): {
  stdout: { value: string };
  stderr: { value: string };
} {
  const stdout = { value: "" };
  const stderr = { value: "" };
  child.stdout?.setEncoding("utf8");
  child.stderr?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    stdout.value += chunk;
  });
  child.stderr?.on("data", (chunk: string) => {
    stderr.value += chunk;
  });
  return { stdout, stderr };
}

function waitForChild(
  child: ReturnType<typeof spawn>,
  timeoutMs: number,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const { stdout, stderr } = collectChild(child);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`hook 子进程超过 ${String(timeoutMs)}ms 未退出`));
    }, timeoutMs);
    child.once("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout: stdout.value, stderr: stderr.value });
    });
  });
}

function runHook(
  payload: string,
  env: NodeJS.ProcessEnv,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const child = spawn(process.execPath, [hookPath], {
    cwd: process.cwd(),
    env: isolatedEnv(env),
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stdin.end(payload);
  return waitForChild(child, 12_000);
}

const sensitivePayload = {
  hook_event_name: "Notification",
  notification_type: "permission_prompt",
  message: "SECRET-MESSAGE",
  title: "SECRET-TITLE",
  transcript_path: "/private/must-not-leak.jsonl",
  cwd: "/private/must-not-leak-project",
  session_id: "must-not-leak",
  last_assistant_message: "SECRET-ASSISTANT",
};

describe("CORE permission_prompt hook", () => {
  const servers: ReturnType<typeof createServer>[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve, reject) => {
            server.close((error) => (error === undefined ? resolve() : reject(error)));
          }),
      ),
    );
  });

  async function mockGateway(
    handler: (request: IncomingMessage, body: string, response: ServerResponse) => void,
  ): Promise<number> {
    const server = createServer((request, response) => {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        body += chunk;
      });
      request.on("end", () => handler(request, body, response));
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return (server.address() as AddressInfo).port;
  }

  it("CORE 合成敏感字段不进入最终 HTTP，固定公开文案", async () => {
    let authorization = "";
    let requestPath = "";
    let requestBody = "";
    const port = await mockGateway((request, body, response) => {
      authorization = request.headers.authorization ?? "";
      requestPath = request.url ?? "";
      requestBody = body;
      expect(request.headers["x-octo-source-id"]).toBeUndefined();
      response.statusCode = 201;
      response.setHeader("Content-Type", "application/json");
      response.end('{"status":"accepted"}');
    });
    const result = await runHook(JSON.stringify(sensitivePayload), {
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: String(port),
      OCTO_URL: `http://127.0.0.1:${String(port)}`,
      OCTO_SOURCE_TOKEN: sourceToken,
    });
    expect(result.status, result.stderr).toBe(0);
    expect(requestPath).toBe("/v1/events");
    expect(authorization).toBe(`Bearer ${sourceToken}`);
    expect(JSON.parse(requestBody)).toEqual({
      title: "Claude Code 需要确认",
      body: "确认类型：permission_prompt",
    });
    for (const secret of secrets) {
      expect(requestBody).not.toContain(secret);
      expect(result.stdout).not.toContain(secret);
      expect(result.stderr).not.toContain(secret);
    }
  });

  it("CORE 未知 Notification 类型忽略且不发 HTTP", async () => {
    let hits = 0;
    const port = await mockGateway((_request, _body, response) => {
      hits += 1;
      response.statusCode = 201;
      response.end("{}");
    });
    const result = await runHook(
      JSON.stringify({
        hook_event_name: "Notification",
        notification_type: "idle_prompt",
        message: "SECRET-MESSAGE",
      }),
      {
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: String(port),
        OCTO_URL: `http://127.0.0.1:${String(port)}`,
        OCTO_SOURCE_TOKEN: sourceToken,
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(hits).toBe(0);
  });

  it("CORE 超限输入脱敏失败", async () => {
    const port = await mockGateway((_request, _body, response) => {
      response.statusCode = 201;
      response.end("{}");
    });
    const oversized = `${"a".repeat(33 * 1024)}`;
    const result = await runHook(oversized, {
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: String(port),
      OCTO_URL: `http://127.0.0.1:${String(port)}`,
      OCTO_SOURCE_TOKEN: sourceToken,
    });
    expect(result.status).toBe(1);
    expect(result.stderr.length).toBeGreaterThan(0);
    expect(result.stderr).not.toContain(oversized.slice(0, 80));
  });

  it("CORE 坏 JSON 脱敏失败", async () => {
    const port = await mockGateway((_request, _body, response) => {
      response.statusCode = 201;
      response.end("{}");
    });
    const result = await runHook("{not-json", {
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: String(port),
      OCTO_URL: `http://127.0.0.1:${String(port)}`,
      OCTO_SOURCE_TOKEN: sourceToken,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).not.toContain("{not-json");
  });

  it("CORE 服务不可达脱敏失败且不重试", async () => {
    const calls: number[] = [];
    const server = createServer(() => {
      calls.push(Date.now());
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error === undefined ? resolve() : reject(error)));
    });
    servers.length = 0;
    const result = await runHook(JSON.stringify(sensitivePayload), {
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: String(port),
      OCTO_URL: `http://127.0.0.1:${String(port)}`,
      OCTO_SOURCE_TOKEN: sourceToken,
    });
    expect(result.status).toBe(1);
    expect(result.stderr.length).toBeGreaterThan(0);
    expect(calls).toHaveLength(0);
    for (const secret of secrets) {
      expect(result.stderr).not.toContain(secret);
    }
  });

  it("CORE stdin 保持开启超时时有界退出", async () => {
    const child = spawn(process.execPath, [hookPath], {
      cwd: process.cwd(),
      env: isolatedEnv({
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: "9",
        OCTO_URL: "http://127.0.0.1:9",
        OCTO_SOURCE_TOKEN: sourceToken,
      }),
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin.on("error", () => {
      // 超时退出后 stdin 可能已销毁
    });
    child.stdin.write("{");
    const started = Date.now();
    const result = await waitForChild(child, 12_000);
    const elapsed = Date.now() - started;
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("hook stdin 超时");
    expect(elapsed).toBeGreaterThan(4_500);
    expect(elapsed).toBeLessThan(8_000);
    for (const secret of secrets) {
      expect(result.stderr).not.toContain(secret);
    }
  }, 15_000);

  it("CORE 持续超限输入有界退出", async () => {
    const child = spawn(process.execPath, [hookPath], {
      cwd: process.cwd(),
      env: isolatedEnv({
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: "9",
        OCTO_URL: "http://127.0.0.1:9",
        OCTO_SOURCE_TOKEN: sourceToken,
      }),
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin.on("error", () => {
      // 子进程退出后继续写入会 EPIPE
    });
    const pump = setInterval(() => {
      if (!child.stdin.writable) return;
      child.stdin.write("a".repeat(8 * 1024));
    }, 20);
    const started = Date.now();
    let result: { status: number | null; stdout: string; stderr: string };
    try {
      result = await waitForChild(child, 12_000);
    } finally {
      clearInterval(pump);
      if (!child.killed) child.kill("SIGKILL");
    }
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("超过 32 KiB");
    expect(Date.now() - started).toBeLessThan(8_000);
    expect(result.stderr).not.toContain("a".repeat(80));
  }, 15_000);

  it("CORE 网络 hang 在 5 秒内失败且不重试", async () => {
    let hits = 0;
    const port = await mockGateway((_request, _body, response) => {
      hits += 1;
      void response;
    });
    const started = Date.now();
    const result = await runHook(JSON.stringify(sensitivePayload), {
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: String(port),
      OCTO_URL: `http://127.0.0.1:${String(port)}`,
      OCTO_SOURCE_TOKEN: sourceToken,
    });
    const elapsed = Date.now() - started;
    expect(result.status).toBe(1);
    expect(hits).toBe(1);
    expect(elapsed).toBeGreaterThan(4_500);
    expect(elapsed).toBeLessThan(8_000);
    for (const secret of secrets) {
      expect(result.stderr).not.toContain(secret);
      expect(result.stdout).not.toContain(secret);
    }
  }, 15_000);

  function hookEnvExportBlock(markdown: string): string {
    const blocks = [...markdown.matchAll(/```sh\n([\s\S]*?)```/g)].map((match) => match[1] ?? "");
    const found = blocks.find(
      (block) => block.includes("OCTOOOO_ROOT") && block.includes("OCTO_SOURCE_TOKEN"),
    );
    if (found === undefined) throw new Error("文档缺少 hook 启动环境模板");
    return found;
  }

  function exportedNames(block: string): string[] {
    return [...block.matchAll(/^export ([A-Z0-9_]+)=/gm)].map((match) => match[1] ?? "");
  }

  it("CORE O1/examples 环境模板含 HOST/PORT，非默认端口按原样模板能发出固定公开文案", async () => {
    const o1 = readFileSync(
      join(process.cwd(), "docs/review/2026-09-08-core-o1-run-checklist-Astra.md"),
      "utf8",
    );
    const readme = readFileSync(join(process.cwd(), "examples/claude-code/README.md"), "utf8");
    const required = ["OCTOOOO_ROOT", "OCTO_HOST", "OCTO_PORT", "OCTO_URL", "OCTO_SOURCE_TOKEN"];
    for (const markdown of [o1, readme]) {
      const names = exportedNames(hookEnvExportBlock(markdown));
      for (const key of required) {
        expect(names, markdown.slice(0, 40)).toContain(key);
      }
      expect(markdown).toContain("OCTO_ALLOW_REMOTE");
      expect(markdown).toContain("自动加载");
    }

    let authorization = "";
    let requestPath = "";
    let requestBody = "";
    let hits = 0;
    const port = await mockGateway((request, body, response) => {
      hits += 1;
      authorization = request.headers.authorization ?? "";
      requestPath = request.url ?? "";
      requestBody = body;
      expect(request.headers["x-octo-source-id"]).toBeUndefined();
      response.statusCode = 201;
      response.setHeader("Content-Type", "application/json");
      response.end('{"status":"accepted"}');
    });
    expect(port).not.toBe(8787);
    const documentedEnv = {
      OCTOOOO_ROOT: process.cwd(),
      OCTO_HOST: "127.0.0.1",
      OCTO_PORT: String(port),
      OCTO_URL: `http://127.0.0.1:${String(port)}`,
      OCTO_SOURCE_TOKEN: sourceToken,
    };
    const result = await runHook(JSON.stringify(sensitivePayload), documentedEnv);
    expect(result.status, result.stderr).toBe(0);
    expect(hits).toBe(1);
    expect(requestPath).toBe("/v1/events");
    expect(authorization).toBe(`Bearer ${sourceToken}`);
    expect(JSON.parse(requestBody)).toEqual({
      title: "Claude Code 需要确认",
      body: "确认类型：permission_prompt",
    });
    for (const secret of secrets) {
      expect(requestBody).not.toContain(secret);
      expect(result.stdout).not.toContain(secret);
      expect(result.stderr).not.toContain(secret);
    }

    hits = 0;
    const incomplete = await runHook(JSON.stringify(sensitivePayload), {
      OCTOOOO_ROOT: process.cwd(),
      OCTO_URL: `http://127.0.0.1:${String(port)}`,
      OCTO_SOURCE_TOKEN: sourceToken,
    });
    expect(incomplete.status).toBe(1);
    expect(hits).toBe(0);
    expect(incomplete.stderr).toMatch(/OCTO_HOST|OCTO_PORT|同一监听端点/);
  });

  it("CORE hook 不加载自定义 .env，只使用 process.env 模板", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-hook-dotenv-"));
    try {
      let hits = 0;
      let authorization = "";
      const port = await mockGateway((request, _body, response) => {
        hits += 1;
        authorization = request.headers.authorization ?? "";
        response.statusCode = 201;
        response.end("{}");
      });
      const envFile = join(directory, ".env");
      writeFileSync(
        envFile,
        [
          "OCTO_HOST=127.0.0.1",
          `OCTO_PORT=${String(port)}`,
          `OCTO_URL=http://127.0.0.1:${String(port)}`,
          "OCTO_SOURCE_TOKEN=dotenv-must-not-be-used-0123456789ab",
          "",
        ].join("\n"),
        { mode: 0o600 },
      );
      const result = await runHook(JSON.stringify(sensitivePayload), {
        DOTENV_CONFIG_PATH: envFile,
        OCTOOOO_ROOT: process.cwd(),
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: String(port),
        OCTO_URL: `http://127.0.0.1:${String(port)}`,
        OCTO_SOURCE_TOKEN: sourceToken,
      });
      expect(result.status, result.stderr).toBe(0);
      expect(hits).toBe(1);
      expect(authorization).toBe(`Bearer ${sourceToken}`);
      expect(authorization).not.toContain("dotenv-must-not-be-used");
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

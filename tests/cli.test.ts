import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.js";

function io() {
  return {
    out: vi.fn<(value: string) => void>(),
    error: vi.fn<(value: string) => void>(),
  };
}

describe("octo CLI", () => {
  it("send 使用 source token 调用通用投递口", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ activity: { id: "activity-id" } }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const output = io();
    const code = await runCli(
      ["send", "hello", "--title", "测试"],
      {
        OCTO_URL: "http://127.0.0.1:8787",
        OCTO_SOURCE_TOKEN: "test-source-token",
      },
      output,
      fetchMock,
    );
    expect(code).toBe(0);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8787/v1/events",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer test-source-token",
        }),
        body: JSON.stringify({ title: "测试", body: "hello" }),
      }),
    );
    expect(output.error).not.toHaveBeenCalled();
  });

  it("send 只使用 OCTO_URL 的 origin 根路径", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ activity: { id: "activity-id" } }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const invalid = io();
    expect(
      await runCli(
        ["send", "hello", "--title", "测试"],
        {
          OCTO_URL: "http://127.0.0.1:8787/gateway?x=1#frag",
          OCTO_SOURCE_TOKEN: "test-source-token",
        },
        invalid,
        fetchMock,
      ),
    ).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();

    await runCli(
      ["send", "hello"],
      {
        OCTO_HOST: "::1",
        OCTO_PORT: "8787",
        OCTO_URL: "http://[::1]:8787",
        OCTO_SOURCE_TOKEN: "test-source-token",
      },
      io(),
      fetchMock,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "http://[::1]:8787/v1/events",
      expect.objectContaining({ method: "POST" }),
    );

    fetchMock.mockClear();
    await runCli(
      ["send", "hello"],
      {
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: "19001",
        OCTO_SOURCE_TOKEN: "test-source-token",
      },
      io(),
      fetchMock,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:19001/v1/events",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("导入 runCli 不会从真实环境文件加载 OCTO 变量", () => {
    const spawnEnv = { ...process.env };
    delete spawnEnv.DOTENV_CONFIG_PATH;
    for (const key of Object.keys(spawnEnv)) {
      if (key.startsWith("OCTO_")) delete spawnEnv[key];
    }
    const script = join(process.cwd(), `.env.p0import-${String(process.pid)}.ts`);
    writeFileSync(
      script,
      [
        'import { runCli } from "./src/cli.ts";',
        "void runCli;",
        'const leaked = Object.keys(process.env).some((key) => key.startsWith("OCTO_"));',
        "console.log(JSON.stringify({ leaked }));",
        "",
      ].join("\n"),
    );
    try {
      const output = execFileSync(
        process.execPath,
        [
          join(process.cwd(), "node_modules/tsx/dist/cli.mjs"),
          script,
        ],
        {
          cwd: process.cwd(),
          env: spawnEnv,
          encoding: "utf8",
        },
      );
      const line = output
        .split("\n")
        .map((entry) => entry.trim())
        .reverse()
        .find((entry) => entry.startsWith("{") && entry.endsWith("}"));
      expect(line).toBeDefined();
      expect(JSON.parse(line ?? "{}")).toEqual({ leaked: false });
    } finally {
      rmSync(script, { force: true });
    }
  });

  it("runtime env 校验失败时入口只输出脱敏错误且不含 stack", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-cli-env-error-"));
    const envDirectory = join(directory, "env-directory");
    mkdirSync(envDirectory, { mode: 0o700 });
    const spawnEnv: NodeJS.ProcessEnv = {
      ...process.env,
      DOTENV_CONFIG_PATH: envDirectory,
    };
    for (const key of Object.keys(spawnEnv)) {
      if (key.startsWith("OCTO_")) delete spawnEnv[key];
    }
    try {
      const result = spawnSync(
        process.execPath,
        [
          join(process.cwd(), "node_modules/tsx/dist/cli.mjs"),
          join(process.cwd(), "src/cli.ts"),
          "inbox",
        ],
        {
          cwd: process.cwd(),
          env: spawnEnv,
          encoding: "utf8",
        },
      );
      expect(result.error).toBeUndefined();
      expect(result.status).not.toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr.trim()).toBe("环境文件不是普通文件");
      expect(result.stderr).not.toContain(directory);
      expect(result.stderr).not.toContain("/Users/");
      expect(result.stderr).not.toMatch(/\s+at\s+/);
      expect(result.stderr).not.toMatch(/cli\.ts:\d+/);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("pair approve 默认只授予 Surface 最小 scopes", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ device_id: "web-test", token: "issued" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const output = io();
    const code = await runCli(
      ["pair", "approve", "123456", "--target", "web-surface"],
      { OCTO_OWNER_TOKEN: "owner-token" },
      output,
      fetchMock,
    );
    expect(code).toBe(0);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8787/v1/pairings/123456/approve",
      expect.objectContaining({
        body: JSON.stringify({
          role: "surface",
          scopes: ["activity:view", "activity:read", "reply:create"],
          target: "web-surface",
        }),
      }),
    );
  });

  it("pair approve 缺少 --target 时拒绝且不发网络请求", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const output = io();
    expect(await runCli(["pair", "approve", "123456"], { OCTO_OWNER_TOKEN: "owner-token" }, output, fetchMock)).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(output.error).toHaveBeenCalledWith(
      expect.stringContaining("--target web-surface|mac-notification"),
    );
  });

  it("devices list/revoke/rotate 使用 owner token 且 URL/方法/body 正确", async () => {
    const listMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ devices: [{ id: "web-test", target: "web-surface" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const listOut = io();
    expect(
      await runCli(["devices", "list"], { OCTO_OWNER_TOKEN: "owner-token" }, listOut, listMock),
    ).toBe(0);
    expect(listMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8787/v1/devices",
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer owner-token" }),
      }),
    );
    expect(listOut.out).toHaveBeenCalledWith(expect.not.stringContaining("token_hash"));

    const revokeMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ device: { id: "web-test", revoked_at: "now" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const revokeOut = io();
    expect(
      await runCli(
        ["devices", "revoke", "web-test"],
        { OCTO_OWNER_TOKEN: "owner-token" },
        revokeOut,
        revokeMock,
      ),
    ).toBe(0);
    expect(revokeMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8787/v1/devices/web-test/revoke",
      expect.objectContaining({
        method: "POST",
        body: "{}",
      }),
    );
    expect(revokeOut.out).toHaveBeenCalledWith(expect.not.stringMatching(/token_hash|secret/i));

    const rotateMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({ device: { id: "web-test" }, token: "new-plaintext-token-once" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const rotateOut = io();
    expect(
      await runCli(
        ["devices", "rotate", "web-test"],
        { OCTO_OWNER_TOKEN: "owner-token" },
        rotateOut,
        rotateMock,
      ),
    ).toBe(0);
    expect(rotateMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8787/v1/devices/web-test/rotate",
      expect.objectContaining({ method: "POST", body: "{}" }),
    );
    expect(rotateOut.out).toHaveBeenCalledWith(expect.stringContaining("new-plaintext-token-once"));
  });

  it("devices 参数错误与 HTTP 错误不泄漏 secret", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: "设备不存在" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const missing = io();
    expect(
      await runCli(["devices", "revoke"], { OCTO_OWNER_TOKEN: "owner-secret-token" }, missing, fetchMock),
    ).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(missing.error).toHaveBeenCalledWith("用法: octo devices revoke <device-id>");
    expect(JSON.stringify(missing.error.mock.calls)).not.toContain("owner-secret-token");

    const httpOut = io();
    expect(
      await runCli(
        ["devices", "rotate", "web-test"],
        { OCTO_OWNER_TOKEN: "owner-secret-token" },
        httpOut,
        fetchMock,
      ),
    ).toBe(1);
    expect(httpOut.error).toHaveBeenCalledWith("设备不存在");
    expect(JSON.stringify(httpOut.error.mock.calls)).not.toContain("owner-secret-token");
  });

  it("缺少 token 时拒绝发送且不发网络请求", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const output = io();
    expect(await runCli(["send", "hello"], {}, output, fetchMock)).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(output.error).toHaveBeenCalledWith("缺少环境变量 OCTO_SOURCE_TOKEN");
  });

  it("context away 通过 owner 鉴权手动切换", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ context: { context: "away" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const output = io();
    expect(
      await runCli(
        ["context", "away"],
        { OCTO_OWNER_TOKEN: "owner-token" },
        output,
        fetchMock,
      ),
    ).toBe(0);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8787/v1/context",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ context: "away" }),
      }),
    );
  });

  it("why 输出目标及约束/偏好理由", async () => {
    const activityId = "00000000-0000-4000-8000-000000000001";
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          activity_id: activityId,
          targets: ["ntfy-mobile"],
          reasons: [
            "约束：context=away 排除本地屏幕",
            "偏好：离开时优先随身通知",
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const output = io();
    expect(
      await runCli(
        ["why", activityId],
        { OCTO_OWNER_TOKEN: "owner-token" },
        output,
        fetchMock,
      ),
    ).toBe(0);
    expect(output.out).toHaveBeenCalledWith(
      expect.stringContaining("目标：ntfy-mobile"),
    );
    expect(output.out).toHaveBeenCalledWith(
      expect.stringContaining("约束：context=away"),
    );
    expect(output.out).toHaveBeenCalledWith(
      expect.stringContaining("偏好：离开时优先随身通知"),
    );
  });
});

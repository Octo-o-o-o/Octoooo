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

  it("pair approve 默认只授予 Surface 最小 scopes", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ device_id: "web-test", token: "issued" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const output = io();
    const code = await runCli(
      ["pair", "approve", "123456"],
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
        }),
      }),
    );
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

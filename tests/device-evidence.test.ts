import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  parseDeviceEvidenceArgs,
  runDeviceEvidence,
} from "../scripts/device-evidence.mjs";

const sentinels = [
  "super-secret-token-0123456789abcdef",
  "token_hash_value",
  "ntfy-secret-topic",
  "203.0.113.77",
  "2001:db8::1",
  "example.tail123.ts.net",
  "/Users/octo-owner/secret",
  "/home/octo-owner/secret",
];

describe("跨设备证据 helper", () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  function fixture(name: string, value: unknown): string {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-evidence-"));
    directories.push(directory);
    const input = join(directory, name);
    writeFileSync(input, `${JSON.stringify(value, null, 2)}\n`);
    return directory;
  }

  const validAutomated = {
    class: "automated",
    kind: "web-surface",
    device_id: "web-example",
    browser: "chromium",
    pairing: "pass",
    visible: "pass",
    read: "pass",
    reply: "pass",
    offline_sync: "pass",
    ntfy_ack: "skipped",
    observed_at: "2026-08-30T00:00:00.000Z",
    evidence_path: "docs/review/tab5-evidence.md",
  };

  const validPhysical = {
    class: "physical",
    kind: "tab5",
    device_id: "tab5-desk",
    browser: "none",
    pairing: "pass",
    visible: "warning",
    read: "warning",
    reply: "warning",
    offline_sync: "warning",
    ntfy_ack: "warning",
    observed_at: "2026-08-30T00:00:00.000Z",
    evidence_path: "docs/review/tab5-evidence.md",
  };

  it("parseDeviceEvidenceArgs 要求 input/output", () => {
    expect(() => parseDeviceEvidenceArgs([])).toThrow(/用法: pnpm evidence:devices/);
    expect(parseDeviceEvidenceArgs(["--input", "in.json", "--output", "out"])).toEqual({
      input: "in.json",
      output: "out",
    });
  });

  it("用临时输入生成 JSON 与 Markdown，物理 pass 降为 warning", () => {
    const directory = fixture("input.json", {
      schema_version: "1.0.0",
      devices: [validAutomated, validPhysical],
    });
    const output = join(directory, "out");
    const summary = runDeviceEvidence({
      input: join(directory, "input.json"),
      output,
      cwd: directory,
    });
    expect(summary.automated).toHaveLength(1);
    expect(summary.physical).toHaveLength(1);
    expect(summary.automated[0]?.pairing).toBe("pass");
    expect(summary.physical[0]?.pairing).toBe("warning");
    expect(summary.physical[0]?.physical_pass_forced_warning).toBe(true);
    const json = readFileSync(join(output, "summary.json"), "utf8");
    const markdown = readFileSync(join(output, "summary.md"), "utf8");
    expect(JSON.parse(json)).toEqual(summary);
    expect(markdown).toContain("自动证据");
    expect(markdown).toContain("物理证据");
    expect(markdown).toContain("web-example");
    expect(markdown).toContain("tab5-desk");
    expect(markdown).toContain("⚠️");
    expect(markdown).not.toMatch(/tab5-desk.*✅/);
    for (const sentinel of sentinels) {
      expect(json).not.toContain(sentinel);
      expect(markdown).not.toContain(sentinel);
    }
    expect(json).not.toContain(directory);
    expect(markdown).not.toContain(directory);
    expect(json).toContain("docs/review/tab5-evidence.md");
  });

  it("拒绝未知 secret 字段和危险路径", () => {
    const secretDir = fixture("secret.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, token: "super-secret-token-0123456789abcdef" }],
    });
    expect(() =>
      runDeviceEvidence({
        input: join(secretDir, "secret.json"),
        output: join(secretDir, "out"),
        cwd: secretDir,
      }),
    ).toThrow(/未知或敏感字段/);

    const pathDir = fixture("path.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, evidence_path: "/Users/octo-owner/secret" }],
    });
    expect(() =>
      runDeviceEvidence({
        input: join(pathDir, "path.json"),
        output: join(pathDir, "out"),
        cwd: pathDir,
      }),
    ).toThrow(/相对路径/);

    const parentDir = fixture("parent.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, evidence_path: "../secret.md" }],
    });
    expect(() =>
      runDeviceEvidence({
        input: join(parentDir, "parent.json"),
        output: join(parentDir, "out"),
        cwd: parentDir,
      }),
    ).toThrow(/相对路径/);

    const homeDir = fixture("home.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, evidence_path: "~/secret.md" }],
    });
    expect(() =>
      runDeviceEvidence({
        input: join(homeDir, "home.json"),
        output: join(homeDir, "out"),
        cwd: homeDir,
      }),
    ).toThrow(/相对路径/);

    const ipDir = fixture("ip.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, evidence_path: "docs/203.0.113.77.md" }],
    });
    expect(() =>
      runDeviceEvidence({
        input: join(ipDir, "ip.json"),
        output: join(ipDir, "out"),
        cwd: ipDir,
      }),
    ).toThrow(/禁止出现的地址或路径/);

    const topicDir = fixture("topic.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, topic: "ntfy-secret-topic" }],
    });
    expect(() =>
      runDeviceEvidence({
        input: join(topicDir, "topic.json"),
        output: join(topicDir, "out"),
        cwd: topicDir,
      }),
    ).toThrow(/未知或敏感字段/);
  });

  function expectRejectedWithoutLeak(
    run: () => void,
    pattern: RegExp,
    leaked: string,
  ): void {
    try {
      run();
    } catch (error) {
      if (!(error instanceof Error)) {
        throw new Error("应抛出 Error", { cause: error });
      }
      if (error.message.includes(leaked)) {
        throw new Error("错误消息含有 sentinel", { cause: error });
      }
      if (!pattern.test(error.message)) {
        throw new Error("错误类型不符合预期", { cause: error });
      }
      return;
    }
    throw new Error("应当拒绝");
  }

  it("拒绝 provider 前缀敏感值且不回显输入", () => {
    const glpatPath = "docs/review/glpat-12345678901234567890.md";
    const glpatDir = fixture("glpat.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, evidence_path: glpatPath }],
    });
    const glpatOutput = join(glpatDir, "out");
    expectRejectedWithoutLeak(
      () =>
        runDeviceEvidence({
          input: join(glpatDir, "glpat.json"),
          output: glpatOutput,
          cwd: glpatDir,
        }),
      /含禁止出现的敏感值/,
      glpatPath,
    );
    expect(existsSync(glpatOutput)).toBe(false);

    const ntfyPath = "docs/review/ntfy-a1b2c3d4e5f6g7h8.md";
    const ntfyDir = fixture("ntfy.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, evidence_path: ntfyPath }],
    });
    const ntfyOutput = join(ntfyDir, "out");
    expectRejectedWithoutLeak(
      () =>
        runDeviceEvidence({
          input: join(ntfyDir, "ntfy.json"),
          output: ntfyOutput,
          cwd: ntfyDir,
        }),
      /含禁止出现的敏感值/,
      ntfyPath,
    );
    expect(existsSync(ntfyOutput)).toBe(false);

    const deviceId = "glpat-123456";
    const deviceIdDir = fixture("device-id.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, device_id: deviceId }],
    });
    expectRejectedWithoutLeak(
      () =>
        runDeviceEvidence({
          input: join(deviceIdDir, "device-id.json"),
          output: join(deviceIdDir, "out"),
          cwd: deviceIdDir,
        }),
      /含禁止出现的敏感值/,
      deviceId,
    );

    const okDir = fixture("ok.json", {
      schema_version: "1.0.0",
      devices: [
        {
          ...validAutomated,
          evidence_path: "docs/review/cross-device-hardening.md",
        },
      ],
    });
    const summary = runDeviceEvidence({
      input: join(okDir, "ok.json"),
      output: join(okDir, "out"),
      cwd: okDir,
    });
    expect(summary.automated).toHaveLength(1);
    expect(summary.automated[0]?.evidence_path).toBe("docs/review/cross-device-hardening.md");
    expect(summary.automated[0]?.device_id).toBe(validAutomated.device_id);
  });

  it("拒绝输入中的 IPv6 与 tailnet sentinel", () => {
    const ipv6 = "2001:db8::1";
    const tailnet = "example.tail123.ts.net";
    const ipv6Dir = fixture("ipv6.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, evidence_path: `docs/${ipv6}.md` }],
    });
    expectRejectedWithoutLeak(
      () =>
        runDeviceEvidence({
          input: join(ipv6Dir, "ipv6.json"),
          output: join(ipv6Dir, "out"),
          cwd: ipv6Dir,
        }),
      /禁止出现的地址或路径/,
      ipv6,
    );

    const tailDir = fixture("tailnet.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, evidence_path: `docs/${tailnet}.md` }],
    });
    expectRejectedWithoutLeak(
      () =>
        runDeviceEvidence({
          input: join(tailDir, "tailnet.json"),
          output: join(tailDir, "out"),
          cwd: tailDir,
        }),
      /禁止出现的地址或路径/,
      tailnet,
    );

    const credentialLike = "Aa0Bb1Cc2Dd3Ee4Ff5Gg6Hh7Ii8Jj9Kk";
    const credentialPath = `docs/review/${credentialLike}.md`;
    const credentialDir = fixture("credential.json", {
      schema_version: "1.0.0",
      devices: [{ ...validAutomated, evidence_path: credentialPath }],
    });
    expectRejectedWithoutLeak(
      () =>
        runDeviceEvidence({
          input: join(credentialDir, "credential.json"),
          output: join(credentialDir, "out"),
          cwd: credentialDir,
        }),
      /含禁止出现的敏感值/,
      credentialLike,
    );
  });

  it("仓库模板覆盖现有设备且不冒充本轮已通过", () => {
    const template = JSON.parse(
      readFileSync(join(process.cwd(), "docs/device-evidence-template.json"), "utf8"),
    ) as {
      schema_version: string;
      devices: Array<{
        class: string;
        kind: string;
        device_id: string;
        browser: string;
        pairing: string;
        visible: string;
        read: string;
        reply: string;
        offline_sync: string;
        ntfy_ack: string;
      }>;
    };
    expect(template.schema_version).toBe("1.0.0");
    const ids = template.devices.map((device) => device.device_id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "macbook-pro",
        "mac-mini",
        "win-desktop",
        "ipad-pro",
        "matepad-mini",
        "android-tbd",
        "gm800-smart-display",
        "gm800-smart-display-linux",
        "tab5-desk",
        "apple-watch",
        "apple-tv",
        "speaker-tbd",
        "webkit-compat",
      ]),
    );
    const fields = ["pairing", "visible", "read", "reply", "offline_sync", "ntfy_ack"] as const;
    for (const device of template.devices) {
      for (const field of fields) {
        expect(["warning", "skipped"]).toContain(device[field]);
        expect(device[field]).not.toBe("pass");
      }
      if (device.class === "physical") {
        expect(["warning", "skipped"]).toContain(device.pairing);
      }
    }
    const webkit = template.devices.find((device) => device.browser === "webkit");
    expect(webkit?.class).toBe("automated");
    expect(webkit?.device_id).toBe("webkit-compat");
    const ipad = template.devices.find((device) => device.device_id === "ipad-pro");
    expect(ipad?.browser).toBe("safari");
    expect(ipad?.class).toBe("physical");
    const unconnected = template.devices.filter((device) =>
      ["apple-watch", "apple-tv", "speaker-tbd", "gm800-smart-display", "gm800-smart-display-linux"].includes(device.device_id),
    );
    expect(unconnected).toHaveLength(5);
    for (const device of unconnected) {
      expect(device.class).toBe("physical");
      expect(device.kind).toBe("other");
      expect(device.pairing).toBe("skipped");
    }
  });

  it("CLI 入口在隔离 env 下写出 JSON 与 Markdown", () => {
    const directory = fixture("input.json", {
      schema_version: "1.0.0",
      devices: [validAutomated, validPhysical],
    });
    const isolated: NodeJS.ProcessEnv = { ...process.env };
    delete isolated.DOTENV_CONFIG_PATH;
    for (const key of Object.keys(isolated)) {
      if (key.startsWith("OCTO_")) delete isolated[key];
    }
    const result = spawnSync(
      process.execPath,
      [
        join(process.cwd(), "scripts/device-evidence.mjs"),
        "--input",
        "input.json",
        "--output",
        "out",
      ],
      { cwd: directory, env: isolated, encoding: "utf8" },
    );
    if (result.status !== 0) {
      throw new Error("evidence CLI 未成功退出");
    }
    expect(result.status).toBe(0);
    const json = readFileSync(join(directory, "out", "summary.json"), "utf8");
    const markdown = readFileSync(join(directory, "out", "summary.md"), "utf8");
    const summary = JSON.parse(json) as {
      automated: unknown[];
      physical: Array<{ pairing: string }>;
    };
    expect(summary.automated).toHaveLength(1);
    expect(summary.physical).toHaveLength(1);
    expect(summary.physical[0]?.pairing).toBe("warning");
    expect(markdown).toContain("物理证据");
    expect(markdown).toContain("⚠️");
  });
});

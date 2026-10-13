import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BROWSER_ENGINES,
  DEFAULT_PLAYWRIGHT_BROWSERS_PATH,
  applyPlaywrightBrowsersPath,
  browserEngineLabel,
  browserLaunchFailure,
  browserSmokeFailure,
  playwrightInstallCommand,
  resolveBrowserEngine,
  runBrowserCleanup,
  sanitizeBrowserError,
} from "../src/test-support/browser-diagnostics.js";

const sourceToken = "browser-source-token-0123456789ab";
const ownerToken = "browser-owner-token-0123456789abc";
const issuedToken = `issued-device-token-${"Xy9_".repeat(8)}z`;
const posixPath = "/Users/Jane Doe/My Secret/file.env";
const windowsPath = "C:\\Users\\Jane Doe\\secret.env";
const unicodeUnc = "\\\\服务器\\共享\\秘密\\file.env";
const extendedUnc = "\\\\?\\UNC\\server\\share\\My Secret\\file.env";
const loopback4 = "127.0.0.1";
const loopback6 = "::1";
const loopback6Expanded = "0:0:0:0:0:0:0:1";
const loopback6Mapped = "::ffff:127.0.0.1";
const loopback6MappedHex = "::ffff:7f00:1";
const localhost = "localhost";
const rfc10 = "10.9.8.7";
const rfc192 = "192.168.10.20";
const rfc172 = "172.16.1.2";
const cgnat = "100.64.1.2";

const tokens = [sourceToken, ownerToken, issuedToken];
const originalValues = [
  ...tokens,
  posixPath,
  windowsPath,
  unicodeUnc,
  extendedUnc,
  "Jane Doe",
  "My Secret",
  "服务器",
  "共享",
  "秘密",
  loopback4,
  loopback6,
  loopback6Expanded,
  loopback6Mapped,
  loopback6MappedHex,
  rfc10,
  rfc192,
  rfc172,
  cgnat,
];

function secretPayload(): string {
  return [
    `source=${sourceToken}`,
    `owner=${ownerToken}`,
    `issued=${issuedToken}`,
    `loopback=${loopback4}`,
    `v6=${loopback6}`,
    `v6e=${loopback6Expanded}`,
    `mapped=${loopback6Mapped}`,
    `mappedhex=${loopback6MappedHex}`,
    `local=${localhost}`,
    `rfc10=${rfc10}`,
    `rfc192=${rfc192}`,
    `rfc172=${rfc172}`,
    `cgnat=${cgnat}`,
    `unc=${unicodeUnc}`,
    `extended=${extendedUnc}`,
    `windows=${windowsPath}`,
    `posix=${posixPath}`,
  ].join("\n");
}

function rawFailure(): Error {
  const error = new Error(`browser exploded ${secretPayload()}`);
  error.stack = [
    `Error: browser exploded ${secretPayload()}`,
    `    at launch (${posixPath}:10:2)`,
    `    at Object.<anonymous> (${windowsPath}:20:4)`,
    `    at load (${unicodeUnc}:1:1)`,
  ].join("\n");
  Object.defineProperty(error, "cause", {
    value: new Error(`cause ${secretPayload()}`),
    configurable: true,
  });
  return error;
}

function visibleText(error: Error): string {
  const cause =
    error.cause instanceof Error
      ? `${error.cause.message}\n${error.cause.stack ?? ""}`
      : error.cause === undefined
        ? ""
        : String(error.cause);
  return `${error.message}\n${error.stack ?? ""}\n${cause}`;
}

function throwSync(run: () => never | void): Error {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return error as Error;
  }
  throw new Error("expected throw");
}

async function throwAsync(run: () => Promise<void>): Promise<Error> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    return error as Error;
  }
  throw new Error("expected throw");
}

function assertSanitized(error: Error): void {
  const visible = visibleText(error);
  for (const secret of originalValues) {
    expect(visible, secret).not.toContain(secret);
  }
  expect(error.cause).toBeUndefined();
  expect(error.message.length).toBeGreaterThan(0);
}

describe("浏览器 smoke 失败诊断", () => {
  it("未指定引擎时默认 Chromium，非法引擎失败且不可 skip", () => {
    expect(resolveBrowserEngine(undefined)).toBe("chromium");
    expect(browserEngineLabel("webkit")).toBe("WebKit");
    expect(browserEngineLabel("webkit")).not.toMatch(/Safari|iPad/);
    const invalid = throwSync(() => {
      throw resolveBrowserEngine("safari");
    });
    expect(invalid.message).toContain("chromium、firefox 或 webkit");
    expect(invalid.message).toContain("不可 skip");
    expect(invalid.message).not.toMatch(/Safari|iPad/);
    const empty = throwSync(() => {
      throw resolveBrowserEngine("");
    });
    expect(empty.message).toContain("不可 skip");
    expect(empty.message).not.toContain("skip 未安装");
    const unset: NodeJS.ProcessEnv = {};
    expect(applyPlaywrightBrowsersPath("/repo", unset)).toBe(
      join("/repo", DEFAULT_PLAYWRIGHT_BROWSERS_PATH),
    );
    expect(unset.PLAYWRIGHT_BROWSERS_PATH).toBe(join("/repo", DEFAULT_PLAYWRIGHT_BROWSERS_PATH));
    expect(
      applyPlaywrightBrowsersPath("/repo", { PLAYWRIGHT_BROWSERS_PATH: "custom-browsers" }),
    ).toBe("custom-browsers");
  });

  it.each(BROWSER_ENGINES)("%s launch 失败构造的 Error 不含秘密且指向该 engine", (engine) => {
    const thrown = throwSync(() => {
      throw browserLaunchFailure(rawFailure(), tokens, engine);
    });
    assertSanitized(thrown);
    expect(thrown.message).toContain(`无法启动 Playwright ${browserEngineLabel(engine)}`);
    expect(thrown.message).toContain(playwrightInstallCommand(engine));
    expect(thrown.message).toContain("PLAYWRIGHT_BROWSERS_PATH");
    expect(thrown.message).toContain(DEFAULT_PLAYWRIGHT_BROWSERS_PATH);
    expect(thrown.message).toContain("已显式设置时安装也必须带该变量");
    expect(thrown.message).toContain("不可 skip");
    expect(thrown.message).toContain("browser exploded");
    expect(thrown.message).toMatch(/\[redacted]/);
    expect(thrown.message).toMatch(/\[addr]/);
    expect(thrown.message).toMatch(/\[path]/);
    if (engine === "webkit") {
      expect(thrown.message).not.toMatch(/Safari|iPad/);
    }
  });

  it("主 smoke 与 fallback 共用失败出口，页面诊断先脱敏", () => {
    const page = [
      `token=${issuedToken}`,
      `ws=http://${loopback4}:8787`,
      `unc=${unicodeUnc}`,
      `path=${posixPath}`,
    ].join("\n");
    const main = throwSync(() => {
      throw browserSmokeFailure(rawFailure(), page, tokens);
    });
    const fallback = throwSync(() => {
      throw browserSmokeFailure("raw-fallback", page, tokens, "fallback 失败");
    });
    assertSanitized(main);
    assertSanitized(fallback);
    expect(main.message).toContain("页面：");
    expect(fallback.message).toContain("页面：");
    expect(fallback.message).toContain("fallback 失败");
    expect(main.message).toMatch(/\[redacted]/);
    expect(main.message).toMatch(/\[addr]/);
    expect(main.message).toMatch(/\[path]/);
    expect(fallback.message).toMatch(/\[redacted]|\[path]|\[addr]/);
  });

  it("cleanup 失败出口逐项脱敏且不保留 raw cause", async () => {
    const thrown = await throwAsync(() =>
      runBrowserCleanup(
        [
          () => {
            throw rawFailure();
          },
          () => {
            throw new Error(`second ${secretPayload()}`);
          },
        ],
        tokens,
      ),
    );
    assertSanitized(thrown);
    expect(thrown.message).toMatch(/\[redacted]|\[path]|\[addr]/);
  });

  it("sanitizeBrowserError 不透传 raw cause/stack 秘密", () => {
    const thrown = throwSync(() => {
      throw sanitizeBrowserError(rawFailure(), tokens, "cleanup 失败");
    });
    assertSanitized(thrown);
  });

  it("primitive rejection 在 launch/main/fallback/cleanup 均脱敏且无源码绝对路径", async () => {
    const primitives: unknown[] = ["string-fail", { boom: true }, null, 42];
    const repoMarkers = ["/Users/", "browser-diagnostics", process.cwd(), "Octoooo"];
    for (const primitive of primitives) {
      const launch = throwSync(() => {
        throw browserLaunchFailure(primitive, tokens);
      });
      const smoke = throwSync(() => {
        throw browserSmokeFailure(primitive, `page ${secretPayload()}`, tokens);
      });
      const sanitized = throwSync(() => {
        throw sanitizeBrowserError(primitive, tokens, "cleanup 失败");
      });
      for (const thrown of [launch, smoke, sanitized]) {
        assertSanitized(thrown);
        const visible = visibleText(thrown);
        for (const marker of repoMarkers) {
          expect(visible, String(primitive)).not.toContain(marker);
        }
        expect(thrown.cause).toBeUndefined();
      }
    }
    const cleanup = await throwAsync(() =>
      runBrowserCleanup(
        [
          () => {
            throw "string-fail";
          },
          () => {
            throw { boom: true };
          },
          () => {
            throw null;
          },
        ],
        tokens,
      ),
    );
    assertSanitized(cleanup);
    const cleanupVisible = visibleText(cleanup);
    for (const marker of repoMarkers) {
      expect(cleanupVisible).not.toContain(marker);
    }
  });

  it("统一 SoT 覆盖 loopback 等价形式且不误遮普通标签", () => {
    const page = [
      `http://localhost:8787/ws`,
      `http://[::1]:8787/ws`,
      `http://[0:0:0:0:0:0:0:1]:8787/ws`,
      `http://[0000:0000:0000:0000:0000:0000:0000:0001]:8787/ws`,
      `ws://[::ffff:127.0.0.1]:8787/ws`,
      `ws://[::ffff:7f00:1]:8787/ws`,
      `http://${loopback4}:8787/ws`,
      `http://${rfc10}/x`,
      `http://${rfc192}/x`,
      `http://${rfc172}/x`,
      `http://${cgnat}/x`,
      "device-localhost-01",
      "mylocalhost",
      "localhostname",
      "ordinary-label",
    ].join("\n");
    const thrown = throwSync(() => {
      throw browserSmokeFailure("loopback-matrix", page, tokens);
    });
    expect(thrown.cause).toBeUndefined();
    expect(thrown.message).not.toContain("[[addr]]");
    expect(thrown.message).toContain("[addr]");
    expect(thrown.message).toContain("device-localhost-01");
    expect(thrown.message).toContain("mylocalhost");
    expect(thrown.message).toContain("localhostname");
    expect(thrown.message).toContain("ordinary-label");
    expect(thrown.message).not.toMatch(/http:\/\/localhost/i);
    expect(thrown.message).not.toContain("[::1]");
    expect(thrown.message).not.toContain("0:0:0:0:0:0:0:1");
    expect(thrown.message).not.toContain("::ffff:127.0.0.1");
    expect(thrown.message).not.toContain("::ffff:7f00:1");
  });
});

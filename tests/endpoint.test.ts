import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "../src/test-support/fs-fixtures.js";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { runCli } from "../src/cli.js";
import { loadConfig } from "../src/config.js";
import {
  canonicalListenHost,
  effectiveListenHost,
  gatewayEventsUrl,
  gatewayOrigin,
  gatewayWebSocketUrl,
  parsePersistentPort,
} from "../src/endpoint.js";
import { Gateway } from "../src/gateway.js";

const sourceToken = "endpoint-source-token-0123456789";
const ownerToken = "endpoint-owner-token-0123456789ab";
const callbackSecret = "endpoint-callback-secret-01234567";

const rejectedPorts = [
  "0",
  "00",
  "0junk",
  "080",
  "08787",
  "8787junk",
  "8787.5",
  "-1",
  "",
  "65536",
  "+8787",
  "8787 ",
  " 8787",
];

const acceptedPorts = ["1", "80", "8787", "65535"];

function withoutOcto(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const isolated = { ...env };
  delete isolated.DOTENV_CONFIG_PATH;
  for (const key of Object.keys(isolated)) {
    if (key.startsWith("OCTO_")) delete isolated[key];
  }
  return isolated;
}

async function listen(host = "127.0.0.1"): Promise<{
  port: number;
  url: string;
  close(): Promise<void>;
  requests: Array<{ url: string; authorization: string; body: string }>;
}> {
  const requests: Array<{ url: string; authorization: string; body: string }> = [];
  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      requests.push({
        url: request.url ?? "",
        authorization: request.headers.authorization ?? "",
        body,
      });
      response.statusCode = 201;
      response.setHeader("Content-Type", "application/json");
      response.end('{"status":"accepted"}');
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, () => {
      resolve();
    });
  });
  const address = server.address() as AddressInfo;
  return {
    port: address.port,
    url: `http://${host.includes(":") ? `[${host}]` : host}:${String(address.port)}`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined ? resolve() : reject(error)));
      }),
  };
}

async function allocatePort(host: string): Promise<number> {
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

async function canBind(host: string): Promise<true | string> {
  const server = createServer();
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, host, () => {
        resolve();
      });
    });
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error === undefined ? resolve() : reject(error)));
    });
    return true;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function spawnHook(
  env: NodeJS.ProcessEnv,
): Promise<{ status: number | null; stderr: string }> {
  const child = spawn(
    process.execPath,
    [join(process.cwd(), "examples/claude-code/hooks/session-end.mjs")],
    {
      cwd: process.cwd(),
      env: { ...withoutOcto(), ...env },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });
  child.stdin.end(
    JSON.stringify({
      hook_event_name: "SessionEnd",
      reason: "clear",
      session_id: "must-not-leak",
      transcript_path: "/private/must-not-leak.jsonl",
      cwd: "/private/must-not-leak-project",
    }),
  );
  const status = await new Promise<number | null>((resolve) => child.once("close", resolve));
  return { status, stderr };
}

describe("共享端口与 endpoint 语义", () => {
  const directories: string[] = [];
  const gateways: Gateway[] = [];

  afterEach(async () => {
    for (const gateway of gateways.splice(0)) {
      await gateway.stop();
    }
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("持久端口只接受无前导零十进制 1..65535", () => {
    for (const value of rejectedPorts) {
      expect(() => parsePersistentPort(value), value).toThrow("十进制");
      expect(
        () =>
          loadConfig({
            OCTO_HOST: "127.0.0.1",
            OCTO_PORT: value,
            OCTO_SOURCE_TOKEN: sourceToken,
            OCTO_OWNER_TOKEN: ownerToken,
          }),
        value,
      ).toThrow("十进制");
      expect(() => gatewayOrigin({ OCTO_HOST: "127.0.0.1", OCTO_PORT: value }), value).toThrow(
        "十进制",
      );
    }
    for (const value of acceptedPorts) {
      expect(parsePersistentPort(value), value).toBe(Number(value));
    }
    expect(() =>
      loadConfig({
        OCTO_HOST: "127.0.0.1",
        OCTO_PORT: "0",
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
      }),
    ).toThrow("十进制");
  });

  it("缺省 host/port 先补齐 127.0.0.1:8787 再校验 OCTO_URL", () => {
    expect(gatewayOrigin({})).toBe("http://127.0.0.1:8787");
    expect(gatewayWebSocketUrl({})).toBe("ws://127.0.0.1:8787");
    expect(gatewayEventsUrl({})).toBe("http://127.0.0.1:8787/v1/events");
    expect(
      loadConfig({
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
      }).port,
    ).toBe(8787);

    expect(gatewayOrigin({ OCTO_HOST: "127.0.0.1" })).toBe("http://127.0.0.1:8787");
    expect(gatewayOrigin({ OCTO_PORT: "8787" })).toBe("http://127.0.0.1:8787");
    expect(
      gatewayOrigin({
        OCTO_URL: "http://127.0.0.1:8787",
      }),
    ).toBe("http://127.0.0.1:8787");

    expect(() =>
      gatewayOrigin({
        OCTO_HOST: "127.0.0.1",
        OCTO_URL: "http://127.0.0.1",
      }),
    ).toThrow("OCTO_URL");
    expect(() =>
      gatewayOrigin({
        OCTO_HOST: "127.0.0.1",
        OCTO_URL: "http://127.0.0.1:9999",
      }),
    ).toThrow("OCTO_URL");
    expect(() =>
      gatewayOrigin({
        OCTO_PORT: "8787",
        OCTO_URL: "http://192.0.2.10:8787",
      }),
    ).toThrow("OCTO_URL");
    expect(() => gatewayOrigin({ OCTO_URL: "http://192.0.2.10:4321" })).toThrow("OCTO_URL");
    expect(gatewayOrigin({ OCTO_HOST: "localhost" })).toBe("http://127.0.0.1:8787");
    expect(gatewayWebSocketUrl({ OCTO_HOST: "localhost" })).toBe("ws://127.0.0.1:8787");
    expect(gatewayEventsUrl({ OCTO_HOST: "localhost" })).toBe(
      "http://127.0.0.1:8787/v1/events",
    );
    expect(
      loadConfig({
        OCTO_HOST: "localhost",
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
      }).host,
    ).toBe("127.0.0.1");
    expect(() => gatewayOrigin({ OCTO_HOST: "example.com" })).toThrow("OCTO_HOST");
    expect(() =>
      loadConfig({
        OCTO_HOST: "127.0.0.1",
        OCTO_URL: "http://127.0.0.1",
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
      }),
    ).toThrow("OCTO_URL");
  });

  it("CLI / Mac / hook / Gateway 对同一配置使用同一 endpoint", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-endpoint-"));
    directories.push(directory);
    const server = await listen("127.0.0.1");
    const port = String(server.port);
    const origin = `http://127.0.0.1:${port}`;
    const cases: Array<{ name: string; env: NodeJS.ProcessEnv; accept: boolean }> = [
      {
        name: "ipv4 url",
        env: {
          OCTO_HOST: "127.0.0.1",
          OCTO_PORT: port,
          OCTO_URL: origin,
        },
        accept: true,
      },
      {
        name: "missing url",
        env: { OCTO_HOST: "127.0.0.1", OCTO_PORT: port },
        accept: true,
      },
      {
        name: "ipv6",
        env: {
          OCTO_HOST: "::1",
          OCTO_PORT: port,
          OCTO_URL: `http://[::1]:${port}`,
        },
        accept: true,
      },
      {
        name: "path",
        env: { OCTO_URL: `${origin}/v1` },
        accept: false,
      },
      {
        name: "query",
        env: { OCTO_URL: `${origin}?x=1` },
        accept: false,
      },
      {
        name: "hash",
        env: { OCTO_URL: `${origin}#h` },
        accept: false,
      },
      {
        name: "https",
        env: { OCTO_URL: `https://127.0.0.1:${port}` },
        accept: false,
      },
      {
        name: "url default port 80",
        env: { OCTO_HOST: "127.0.0.1", OCTO_URL: "http://127.0.0.1" },
        accept: false,
      },
      {
        name: "url only other host",
        env: { OCTO_URL: "http://192.0.2.10:4321" },
        accept: false,
      },
      {
        name: "missing host uses default",
        env: {
          OCTO_PORT: port,
          OCTO_URL: origin,
        },
        accept: true,
      },
      {
        name: "localhost",
        env: {
          OCTO_HOST: "localhost",
          OCTO_PORT: port,
        },
        accept: true,
      },
      {
        name: "localhost url",
        env: {
          OCTO_HOST: "localhost",
          OCTO_PORT: port,
          OCTO_URL: `http://localhost:${port}`,
        },
        accept: true,
      },
      {
        name: "wildcard v6 alias",
        env: { OCTO_HOST: "0:0:0:0:0:0:0:0" },
        accept: false,
      },
    ];

    try {
      for (const entry of cases) {
        if (!entry.accept) {
          expect(() => gatewayOrigin(entry.env), entry.name).toThrow();
          expect(() => gatewayWebSocketUrl(entry.env), entry.name).toThrow();
          expect(() => gatewayEventsUrl(entry.env), entry.name).toThrow();
          const cli = await runCli(
            ["send", "hello"],
            { ...entry.env, OCTO_SOURCE_TOKEN: sourceToken },
            { out: () => undefined, error: () => undefined },
            async () => new Response("{}", { status: 201 }),
          );
          expect(cli, entry.name).toBe(1);
          const hook = await spawnHook({
            ...entry.env,
            OCTO_SOURCE_TOKEN: sourceToken,
          });
          expect(hook.status, `${entry.name} ${hook.stderr}`).not.toBe(0);
          continue;
        }

        if (entry.env.OCTO_HOST === "::1") {
          expect(gatewayOrigin(entry.env), entry.name).toBe(`http://[::1]:${port}`);
          expect(gatewayWebSocketUrl(entry.env), entry.name).toBe(`ws://[::1]:${port}`);
          expect(gatewayEventsUrl(entry.env), entry.name).toBe(`http://[::1]:${port}/v1/events`);
          continue;
        }

        expect(gatewayOrigin(entry.env), entry.name).toBe(origin);
        expect(gatewayWebSocketUrl(entry.env), entry.name).toBe(origin.replace(/^http/u, "ws"));
        expect(gatewayEventsUrl(entry.env), entry.name).toBe(`${origin}/v1/events`);

        const fetched: string[] = [];
        await runCli(
          ["send", "hello"],
          { ...entry.env, OCTO_SOURCE_TOKEN: sourceToken },
          { out: () => undefined, error: () => undefined },
          async (url) => {
            fetched.push(String(url));
            return new Response(JSON.stringify({ status: "accepted" }), { status: 201 });
          },
        );
        expect(fetched, entry.name).toEqual([`${origin}/v1/events`]);
      }

      const missingUrl = { OCTO_HOST: "127.0.0.1", OCTO_PORT: port };
      const hook = await spawnHook({
        ...missingUrl,
        OCTO_SOURCE_TOKEN: sourceToken,
      });
      expect(hook.status, hook.stderr).toBe(0);
      expect(server.requests).toHaveLength(1);
      expect(server.requests[0]?.url).toBe("/v1/events");

      const missingHost = { OCTO_PORT: port, OCTO_URL: origin };
      expect(gatewayOrigin(missingHost)).toBe(origin);
      const hookMissingHost = await spawnHook({
        ...missingHost,
        OCTO_SOURCE_TOKEN: sourceToken,
      });
      expect(hookMissingHost.status, hookMissingHost.stderr).toBe(0);
      expect(server.requests).toHaveLength(2);

      const config = loadConfig(
        {
          ...missingUrl,
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
          OCTO_DB_PATH: join(directory, "state.sqlite"),
          OCTO_EVENT_LOG: join(directory, "events.jsonl"),
          OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
        },
        directory,
      );
      expect(config.port).toBe(server.port);
      await server.close();
      const gateway = new Gateway(config);
      gateways.push(gateway);
      const address = await gateway.start();
      expect(address.port).toBe(server.port);
      expect(address.url).toBe(origin);
      expect(gatewayWebSocketUrl(missingUrl)).toBe(address.url.replace(/^http/u, "ws"));
    } finally {
      try {
        await server.close();
      } catch {
        // already closed after hook
      }
    }
  });

  it("程序化 GatewayConfig.port=0 仍可分配临时端口", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-ephemeral-"));
    directories.push(directory);
    const gateway = new Gateway({
      host: "127.0.0.1",
      port: 0,
      databasePath: join(directory, "state.sqlite"),
      eventLogPath: join(directory, "events.jsonl"),
      providerInventoryPath: join(process.cwd(), "devices.yaml"),
      sourceToken,
      ownerToken,
      pairingTtlMs: 60_000,
      maxBodyBytes: 32 * 1024,
      callback: null,
      ntfy: null,
    });
    gateways.push(gateway);
    const address = await gateway.start();
    expect(address.port).toBeGreaterThan(0);
    expect(address.port).toBeLessThanOrEqual(65_535);
  });

  it("wildcard 先 canonical 再闸门，localhost 与 IPv6 loopback 归一", () => {
    const wildcardAliases = [
      "::",
      "0:0:0:0:0:0:0:0",
      "0000:0000:0000:0000:0000:0000:0000:0000",
      "::0",
      "0:0::0",
      "::ffff:0.0.0.0",
      "::ffff:0:0",
      "::FFFF:0.0.0.0",
      "[::ffff:0:0]",
      "0:0:0:0:0:ffff:0.0.0.0",
      "0:0:0:0:0:ffff:0:0",
      "0000:0000:0000:0000:0000:ffff:0000:0000",
    ];
    for (const host of wildcardAliases) {
      expect(canonicalListenHost(host), host).toBe("::");
      expect(() => effectiveListenHost({ OCTO_HOST: host }), host).toThrow("OCTO_ALLOW_REMOTE");
      expect(() =>
        loadConfig({
          OCTO_HOST: host,
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
        }),
        host,
      ).toThrow("OCTO_ALLOW_REMOTE");
      expect(() =>
        effectiveListenHost({ OCTO_HOST: host, OCTO_ALLOW_REMOTE: "yes" }),
        host,
      ).toThrow("OCTO_ALLOW_REMOTE");
      expect(effectiveListenHost({ OCTO_HOST: host, OCTO_ALLOW_REMOTE: "true" }), host).toBe("::");
      expect(
        loadConfig({
          OCTO_HOST: host,
          OCTO_ALLOW_REMOTE: "true",
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
        }).host,
        host,
      ).toBe("::");
      expect(
        gatewayOrigin({ OCTO_HOST: host, OCTO_ALLOW_REMOTE: "true" }),
        host,
      ).toBe("http://[::]:8787");
    }

    expect(canonicalListenHost("0.0.0.0")).toBe("0.0.0.0");
    expect(() => effectiveListenHost({ OCTO_HOST: "0.0.0.0" })).toThrow("OCTO_ALLOW_REMOTE");
    expect(effectiveListenHost({ OCTO_HOST: "0.0.0.0", OCTO_ALLOW_REMOTE: "true" })).toBe(
      "0.0.0.0",
    );

    const loopbackV6 = ["::1", "0:0:0:0:0:0:0:1", "0000:0000:0000:0000:0000:0000:0000:0001"];
    for (const host of loopbackV6) {
      expect(canonicalListenHost(host), host).toBe("::1");
      expect(effectiveListenHost({ OCTO_HOST: host }), host).toBe("::1");
      expect(gatewayOrigin({ OCTO_HOST: host }), host).toBe("http://[::1]:8787");
      expect(gatewayWebSocketUrl({ OCTO_HOST: host }), host).toBe("ws://[::1]:8787");
      expect(gatewayEventsUrl({ OCTO_HOST: host }), host).toBe("http://[::1]:8787/v1/events");
      expect(
        loadConfig({
          OCTO_HOST: host,
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
        }).host,
        host,
      ).toBe("::1");
    }

    expect(canonicalListenHost("::ffff:127.0.0.1")).toBe("::ffff:7f00:1");
    expect(effectiveListenHost({ OCTO_HOST: "::ffff:127.0.0.1" })).toBe("::ffff:7f00:1");
    expect(() => effectiveListenHost({ OCTO_HOST: "::ffff:127.0.0.1" })).not.toThrow();
    expect(canonicalListenHost("localhost")).toBe("127.0.0.1");
    expect(canonicalListenHost("LOCALHOST")).toBe("127.0.0.1");
    expect(effectiveListenHost({})).toBe("127.0.0.1");
    expect(effectiveListenHost({ OCTO_HOST: "127.0.0.1" })).toBe("127.0.0.1");
    expect(gatewayOrigin({})).toBe("http://127.0.0.1:8787");
    expect(gatewayOrigin({ OCTO_PORT: "80" })).toBe("http://127.0.0.1");
    expect(gatewayOrigin({ OCTO_HOST: "127.0.0.1", OCTO_PORT: "80", OCTO_URL: "http://127.0.0.1" })).toBe(
      "http://127.0.0.1",
    );
  });

  it("可绑定组合的 Gateway.address 与 canonical consumer URL 一致", { timeout: 30_000 }, async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-canonical-gw-"));
    directories.push(directory);
    const skipped: string[] = [];
    const bindCases: Array<{
      name: string;
      bindHost: string;
      env: NodeJS.ProcessEnv;
      expectHost: string;
    }> = [
      {
        name: "ipv4",
        bindHost: "127.0.0.1",
        env: { OCTO_HOST: "127.0.0.1" },
        expectHost: "127.0.0.1",
      },
      {
        name: "localhost",
        bindHost: "127.0.0.1",
        env: { OCTO_HOST: "localhost" },
        expectHost: "127.0.0.1",
      },
      {
        name: "localhost url",
        bindHost: "127.0.0.1",
        env: { OCTO_HOST: "localhost" },
        expectHost: "127.0.0.1",
      },
      {
        name: "port-only",
        bindHost: "127.0.0.1",
        env: {},
        expectHost: "127.0.0.1",
      },
      {
        name: "ipv6",
        bindHost: "::1",
        env: { OCTO_HOST: "::1" },
        expectHost: "::1",
      },
      {
        name: "ipv6 expanded",
        bindHost: "::1",
        env: { OCTO_HOST: "0:0:0:0:0:0:0:1" },
        expectHost: "::1",
      },
    ];

    for (const entry of bindCases) {
      const available = await canBind(entry.bindHost);
      if (available !== true) {
        skipped.push(`${entry.name}: ${available}`);
        expect(effectiveListenHost(entry.env), entry.name).toBe(entry.expectHost);
        continue;
      }
      const port = await allocatePort(entry.bindHost);
      const env: NodeJS.ProcessEnv = {
        ...entry.env,
        OCTO_PORT: String(port),
      };
      if (entry.name === "localhost url") {
        env.OCTO_URL = `http://localhost:${String(port)}`;
      } else if (entry.name === "port-only") {
        env.OCTO_URL = `http://127.0.0.1:${String(port)}`;
      }
      const origin = gatewayOrigin(env);
      const ws = gatewayWebSocketUrl(env);
      const events = gatewayEventsUrl(env);
      const config = loadConfig(
        {
          ...env,
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
          OCTO_DB_PATH: join(directory, `${entry.name}.sqlite`),
          OCTO_EVENT_LOG: join(directory, `${entry.name}.jsonl`),
          OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
        },
        directory,
      );
      expect(config.host, entry.name).toBe(entry.expectHost);
      expect(config.port, entry.name).toBe(port);
      const gateway = new Gateway(config);
      gateways.push(gateway);
      const address = await gateway.start();
      expect(address.host, entry.name).toBe(entry.expectHost);
      expect(address.port, entry.name).toBe(port);
      expect(address.url, entry.name).toBe(origin);
      expect(ws, entry.name).toBe(address.url.replace(/^http/u, "ws"));
      expect(events, entry.name).toBe(`${address.url}/v1/events`);
      const fetched: string[] = [];
      await runCli(
        ["send", "hello"],
        { ...env, OCTO_SOURCE_TOKEN: sourceToken },
        { out: () => undefined, error: () => undefined },
        async (url) => {
          fetched.push(String(url));
          return new Response(JSON.stringify({ status: "accepted" }), { status: 201 });
        },
      );
      expect(fetched, entry.name).toEqual([`${origin}/v1/events`]);
    }

    for (const wildcard of [
      { name: "wildcard-v4", host: "0.0.0.0", expectHost: "0.0.0.0" },
      { name: "wildcard-v6", host: "::", expectHost: "::" },
      { name: "wildcard-v6-alias", host: "0:0::0", expectHost: "::" },
      { name: "wildcard-mapped-dotted", host: "::ffff:0.0.0.0", expectHost: "::" },
      { name: "wildcard-mapped-hex", host: "::ffff:0:0", expectHost: "::" },
    ]) {
      const available = await canBind(wildcard.expectHost);
      if (available !== true) {
        skipped.push(`${wildcard.name}: ${available}`);
        expect(
          effectiveListenHost({ OCTO_HOST: wildcard.host, OCTO_ALLOW_REMOTE: "true" }),
        ).toBe(wildcard.expectHost);
        continue;
      }
      const port = await allocatePort(wildcard.expectHost);
      const env = {
        OCTO_HOST: wildcard.host,
        OCTO_PORT: String(port),
        OCTO_ALLOW_REMOTE: "true",
      };
      const config = loadConfig(
        {
          ...env,
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
          OCTO_DB_PATH: join(directory, `${wildcard.name}.sqlite`),
          OCTO_EVENT_LOG: join(directory, `${wildcard.name}.jsonl`),
          OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
        },
        directory,
      );
      expect(config.host, wildcard.name).toBe(wildcard.expectHost);
      const gateway = new Gateway(config);
      gateways.push(gateway);
      const address = await gateway.start();
      expect(address.host, wildcard.name).toBe(wildcard.expectHost);
      expect(address.url, wildcard.name).toBe(gatewayOrigin(env));
    }

    if (skipped.length > 0) {
      expect(skipped.join("; ")).toMatch(/EADDRNOTAVAIL|EAFNOSUPPORT|EPERM|EACCES|EINVAL/u);
    }
  });

  it("IPv4-mapped unspecified 未授权在 listen 前拒绝，授权后与实际 bind 一致", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-mapped-wild-"));
    directories.push(directory);
    const mapped = "::ffff:0.0.0.0";
    expect(() =>
      loadConfig({
        OCTO_HOST: mapped,
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
      }),
    ).toThrow("OCTO_ALLOW_REMOTE");
    expect(canonicalListenHost(mapped)).toBe("::");

    const probe = createServer();
    await new Promise<void>((resolve, reject) => {
      probe.once("error", reject);
      probe.listen({ host: mapped, port: 0 }, () => {
        resolve();
      });
    });
    const probed = probe.address() as AddressInfo;
    expect(probed.family).toBe("IPv6");
    expect(probed.address).toBe(process.platform === "win32" ? "::ffff:0.0.0.0" : "::");
    await new Promise<void>((resolve, reject) => {
      probe.close((error) => (error === undefined ? resolve() : reject(error)));
    });

    const available = await canBind("::");
    if (available !== true) {
      expect(available).toMatch(/EADDRNOTAVAIL|EAFNOSUPPORT|EPERM|EACCES|EINVAL/u);
      expect(effectiveListenHost({ OCTO_HOST: mapped, OCTO_ALLOW_REMOTE: "true" })).toBe("::");
      return;
    }
    const port = await allocatePort("::");
    const env = {
      OCTO_HOST: mapped,
      OCTO_PORT: String(port),
      OCTO_ALLOW_REMOTE: "true",
    };
    const config = loadConfig(
      {
        ...env,
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_DB_PATH: join(directory, "mapped.sqlite"),
        OCTO_EVENT_LOG: join(directory, "mapped.jsonl"),
        OCTO_DEVICES_PATH: join(process.cwd(), "devices.yaml"),
      },
      directory,
    );
    expect(config.host).toBe("::");
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    expect(address.host).toBe("::");
    expect(address.url).toBe(gatewayOrigin(env));
  });

  it("callback / ntfy URL 与 secret 两两独立", () => {
    const base = {
      OCTO_SOURCE_TOKEN: sourceToken,
      OCTO_OWNER_TOKEN: ownerToken,
    };
    const httpsCallback = {
      ...base,
      OCTO_CALLBACK_BASE_URL: "https://cb.example/base",
      OCTO_CALLBACK_SECRET: callbackSecret,
    };

    expect(loadConfig(httpsCallback).callback?.baseUrl).toBe("https://cb.example/base");
    expect(
      loadConfig({
        ...base,
        OCTO_CALLBACK_BASE_URL: "http://127.0.0.1/cb",
        OCTO_CALLBACK_SECRET: callbackSecret,
      }).callback?.baseUrl,
    ).toBe("http://127.0.0.1/cb");
    expect(
      loadConfig({
        ...base,
        OCTO_CALLBACK_BASE_URL: "http://localhost/cb",
        OCTO_CALLBACK_SECRET: callbackSecret,
      }).callback?.baseUrl,
    ).toBe("http://127.0.0.1/cb");
    expect(
      loadConfig({
        ...base,
        OCTO_CALLBACK_BASE_URL: "http://[0:0:0:0:0:0:0:1]/cb",
        OCTO_CALLBACK_SECRET: callbackSecret,
      }).callback?.baseUrl,
    ).toBe("http://[::1]/cb");

    for (const value of [
      "ftp://127.0.0.1/cb",
      "file://127.0.0.1/tmp/cb",
      "ws://127.0.0.1/cb",
      "http://example.com/cb",
    ]) {
      expect(
        () =>
          loadConfig({
            ...base,
            OCTO_CALLBACK_BASE_URL: value,
            OCTO_CALLBACK_SECRET: callbackSecret,
          }),
        value,
      ).toThrow("HTTPS");
    }
    for (const value of [
      "https://u:p@cb.example/base",
      "https://cb.example/base?x=1",
      "https://cb.example/base#h",
      " https://cb.example/base",
      "https://cb.example/base ",
      "https://cb.example/base\t",
    ]) {
      expect(
        () =>
          loadConfig({
            ...base,
            OCTO_CALLBACK_BASE_URL: value,
            OCTO_CALLBACK_SECRET: callbackSecret,
          }),
        value,
      ).toThrow(/HTTPS|用户信息|查询或片段/u);
    }

    expect(() =>
      loadConfig({
        ...httpsCallback,
        OCTO_NTFY_SERVER: "https://ntfy.sh",
      }),
    ).toThrow("OCTO_NTFY_TOPIC");
    expect(() =>
      loadConfig({
        ...httpsCallback,
        OCTO_NTFY_TOKEN: "ntfy-token-value",
      }),
    ).toThrow("OCTO_NTFY_TOPIC");
    expect(() =>
      loadConfig({
        ...base,
        OCTO_NTFY_TOPIC: "only-topic",
      }),
    ).toThrow("签名回调");
    const topicOnly = loadConfig({
      ...httpsCallback,
      OCTO_NTFY_TOPIC: "only-topic",
    });
    expect(topicOnly.ntfy?.topic).toBe("only-topic");
    expect(topicOnly.ntfy?.serverUrl).toBe("https://ntfy.sh/");
    expect(topicOnly.ntfy?.accessToken).toBeUndefined();

    for (const env of [
      { OCTO_NTFY_TOPIC: "" },
      { OCTO_NTFY_SERVER: "" },
      { OCTO_NTFY_TOKEN: "" },
      { OCTO_NTFY_TOPIC: "   " },
      { OCTO_NTFY_SERVER: "  " },
      { OCTO_NTFY_TOKEN: "  " },
    ]) {
      expect(() => loadConfig({ ...httpsCallback, ...env }), JSON.stringify(env)).toThrow(
        /OCTO_NTFY_TOPIC|OCTO_NTFY_SERVER|OCTO_NTFY_TOKEN|HTTPS/u,
      );
    }
    expect(() =>
      loadConfig({
        ...httpsCallback,
        OCTO_NTFY_TOPIC: "topic",
        OCTO_NTFY_SERVER: "",
      }),
    ).toThrow(/OCTO_NTFY_SERVER|HTTPS/u);
    expect(() =>
      loadConfig({
        ...httpsCallback,
        OCTO_NTFY_TOPIC: "topic",
        OCTO_NTFY_TOKEN: "",
      }),
    ).toThrow("OCTO_NTFY_TOKEN");
    expect(() =>
      loadConfig({
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: ownerToken,
        OCTO_NTFY_SERVER: "",
      }),
    ).toThrow("签名回调");
    expect(() =>
      loadConfig({
        ...httpsCallback,
        OCTO_NTFY_SERVER: "ftp://127.0.0.1/pub",
        OCTO_NTFY_TOPIC: "topic",
      }),
    ).toThrow("HTTPS");

    const ntfy = loadConfig({
      ...httpsCallback,
      OCTO_NTFY_TOPIC: "private-topic",
      OCTO_NTFY_SERVER: "https://ntfy.sh",
      OCTO_NTFY_TOKEN: "ntfy-access-token",
    });
    expect(ntfy.ntfy).toMatchObject({
      topic: "private-topic",
      serverUrl: "https://ntfy.sh/",
      callbackBaseUrl: "https://cb.example/base",
      accessToken: "ntfy-access-token",
    });
    expect(ntfy.ntfy).not.toHaveProperty("priority");

    const withPriority = loadConfig({
      ...httpsCallback,
      OCTO_NTFY_TOPIC: "private-topic",
      OCTO_NTFY_PRIORITY: "4",
    });
    expect(withPriority.ntfy?.priority).toBe(4);

    for (const value of ["", " ", "0", "6", "4.0", "4.5", "high", "01", "3 ", " 3"]) {
      expect(
        () =>
          loadConfig({
            ...httpsCallback,
            OCTO_NTFY_TOPIC: "private-topic",
            OCTO_NTFY_PRIORITY: value,
          }),
        value,
      ).toThrow("OCTO_NTFY_PRIORITY");
    }

    expect(() =>
      loadConfig({
        OCTO_SOURCE_TOKEN: sourceToken,
        OCTO_OWNER_TOKEN: sourceToken,
      }),
    ).toThrow("不得复用");
    expect(() =>
      loadConfig({
        ...httpsCallback,
        OCTO_CALLBACK_SECRET: sourceToken,
      }),
    ).toThrow("不得复用");
    expect(() =>
      loadConfig({
        ...httpsCallback,
        OCTO_OWNER_TOKEN: callbackSecret,
      }),
    ).toThrow("不得复用");
  });
});

describe("Mac Surface 错误出口", () => {
  const directories: string[] = [];

  afterEach(() => {
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("导入 Mac Surface 无运行副作用", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-mac-import-"));
    directories.push(directory);
    const script = join(directory, "import-mac.ts");
    writeFileSync(
      script,
      [
        `import ${JSON.stringify(pathToFileURL(join(process.cwd(), "src/adapters/mac-surface.ts")).href)};`,
        'console.log(JSON.stringify({ imported: true }));',
        "",
      ].join("\n"),
    );
    const output = execFileSync(
      process.execPath,
      [join(process.cwd(), "node_modules/tsx/dist/cli.mjs"), script],
      {
        cwd: process.cwd(),
        env: withoutOcto(),
        encoding: "utf8",
      },
    );
    expect(output).toContain('{"imported":true}');
  });

  it("build 后 Mac Surface 只输出单行脱敏错误", { timeout: 30_000 }, () => {
    execFileSync(
      process.execPath,
      [
        join(process.cwd(), "node_modules/typescript/bin/tsc"),
        "-p",
        join(process.cwd(), "tsconfig.build.json"),
      ],
      { cwd: process.cwd(), encoding: "utf8" },
    );
    const directory = mkdtempSync(join(tmpdir(), "octoooo-mac-build-"));
    directories.push(directory);
    const envFile = join(directory, ".env");
    writeFileSync(envFile, "\n", { mode: 0o600 });
    chmodSync(envFile, 0o600);
    const result = spawnSync(process.execPath, [join(process.cwd(), "dist/adapters/mac-surface.js")], {
      cwd: process.cwd(),
      env: {
        ...withoutOcto(),
        DOTENV_CONFIG_PATH: envFile,
      },
      encoding: "utf8",
      timeout: 8_000,
    });
    const output = `${result.stdout}\n${result.stderr}`;
    expect(result.status).not.toBe(0);
    expect(output).not.toContain("file://");
    expect(output).not.toMatch(/mac-surface\.(ts|js)/);
    expect(output).not.toContain("/Users/");
    expect(output).not.toMatch(/\s+at\s+/);
    expect(output.trim().split("\n")).toHaveLength(1);
    expect(output).toMatch(/缺少环境变量|Mac Surface 启动失败|十进制|OCTO_/);
  });
});

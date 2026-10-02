import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  ftruncateSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
  writeSync,
} from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join, isAbsolute } from "node:path";
import { adaptLegacyWindowsFilesystem } from "../src/test-support/legacy-windows.js";
import Database from "better-sqlite3";
import { WebSocket } from "ws";
import { afterEach, describe, expect, it } from "vitest";
import { MacNotifier } from "../src/adapters/mac-notifier.js";
import type { GatewayConfig } from "../src/config.js";
import { EventJournal } from "../src/events.js";
import { Gateway } from "../src/gateway.js";
import {
  PUBLIC_HIGH_BODY,
  PUBLIC_HIGH_TITLE,
  activityForPresentation,
  eventForPresentation,
} from "../src/presentation.js";
import { SQLITE_SIDECAR_SUFFIXES } from "../src/private-fs.js";
import {
  presentationCapForChannel,
  type RoutingExplanation,
} from "../src/routing.js";
import { Store } from "../src/store.js";
import type { Activity, Device, EventEnvelope, PresentationCap } from "../src/types.js";
import {
  deviceEligibleForActivity,
  presentationAllowsPublish,
  presentationCapForDeviceActivity,
} from "../src/visibility.js";

const repoRoot = process.cwd();
const sourceToken = "core-daily-source-token-01234567";
const ownerToken = "core-daily-owner-token-012345678";
const legacyCommit = "91abbe099988f81ae06805687503e47ff1b9cbc3";
const migrationsDir = join(repoRoot, "tests/fixtures/migrations");

interface Message {
  type: string;
  [key: string]: unknown;
}

class SocketInbox {
  private readonly queued: Message[] = [];
  private readonly log: Message[] = [];
  private readonly waiters = new Map<
    string,
    Array<{ resolve: (message: Message) => void; reject: (error: Error) => void }>
  >();

  constructor(socket: WebSocket) {
    socket.on("message", (data) => {
      const message = JSON.parse(data.toString()) as Message;
      this.log.push(message);
      const waiter = this.waiters.get(message.type)?.shift();
      if (waiter === undefined) this.queued.push(message);
      else waiter.resolve(message);
    });
  }

  received(): readonly Message[] {
    return this.log;
  }

  next(type: string, timeoutMs = 5_000): Promise<Message> {
    const taken = this.takeQueued(type);
    if (taken !== undefined) return Promise.resolve(taken);
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject };
      const entries = this.waiters.get(type) ?? [];
      entries.push(entry);
      this.waiters.set(type, entries);
      setTimeout(() => {
        const waiting = this.waiters.get(type);
        const waiterIndex = waiting?.indexOf(entry) ?? -1;
        if (waiting !== undefined && waiterIndex >= 0) {
          waiting.splice(waiterIndex, 1);
          reject(new Error(`等待 WS 消息超时: ${type}`));
        }
      }, timeoutMs);
    });
  }

  takeQueued(type: string): Message | undefined {
    const index = this.queued.findIndex((message) => message.type === type);
    if (index < 0) return undefined;
    return this.queued.splice(index, 1)[0];
  }
}

function expectNoSecrets(wire: string, secrets: readonly string[], label: string): void {
  for (const secret of secrets) {
    expect(wire, label).not.toContain(secret);
  }
}

async function macNotifierArgs(activity: Activity): Promise<string[]> {
  const calls: string[][] = [];
  const notifier = new MacNotifier(
    {
      callbackBaseUrl: "https://gateway.example.invalid",
      callbackSecret: "callback-secret-0123456789abcdef",
      terminalNotifierCommand: "terminal-notifier",
    },
    {
      run: async (_command, args) => {
        calls.push(args);
      },
    },
  );
  const result = await notifier.notify(activity);
  expect(result).toEqual({ backend: "terminal-notifier", interactive: true });
  expect(calls).toHaveLength(1);
  return calls[0] ?? [];
}

function isActivityPush(message: Message, activityId: string): boolean {
  if (
    message.type !== "activity.created" &&
    message.type !== "activity.updated" &&
    message.type !== "activity.delivery.updated"
  ) {
    return false;
  }
  const activity = message.activity;
  if (
    activity !== null &&
    typeof activity === "object" &&
    (activity as { id?: string }).id === activityId
  ) {
    return true;
  }
  const event = message.event;
  if (event !== null && typeof event === "object") {
    const subject = (event as { subject?: { id?: string } }).subject;
    if (subject?.id === activityId) return true;
    const nested = (event as { payload?: { data?: { id?: string } } }).payload?.data;
    if (nested?.id === activityId) return true;
  }
  return false;
}

function isolatedConfig(
  directory: string,
  overrides: Partial<GatewayConfig> = {},
): GatewayConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    databasePath: join(directory, "state.sqlite"),
    eventLogPath: join(directory, "events.jsonl"),
    providerInventoryPath: join(repoRoot, "devices.yaml"),
    sourceToken,
    ownerToken,
    pairingTtlMs: 60_000,
    maxBodyBytes: 32 * 1024,
    callback: null,
    ntfy: null,
    ...overrides,
  };
}

function chmodPrivate(path: string): void {
  if (existsSync(path)) chmodSync(path, 0o600);
}

function parseJsonlRecords(content: string): Array<{ event_id?: string }> {
  if (content.length === 0) return [];
  expect(content.endsWith("\n")).toBe(true);
  const records: Array<{ event_id?: string }> = [];
  for (const [index, line] of content.slice(0, -1).split("\n").entries()) {
    expect(line.length, `JSONL 第 ${String(index + 1)} 行`).toBeGreaterThan(0);
    records.push(JSON.parse(line) as { event_id?: string });
  }
  return records;
}

function enospc(): never {
  const error = new Error("ENOSPC: no space left on device") as NodeJS.ErrnoException;
  error.code = "ENOSPC";
  throw error;
}

function writeLegacy10(databasePath: string, fixtureName?: string): void {
  const schema = readFileSync(join(migrationsDir, "legacy-1.0-schema.sql"), "utf8");
  const db = new Database(databasePath);
  db.exec(schema);
  if (fixtureName !== undefined) {
    db.exec(readFileSync(join(migrationsDir, fixtureName), "utf8"));
  }
  db.close();
  chmodSync(databasePath, 0o600);
}

async function approvePairing(
  baseUrl: string,
  code: string,
  deviceId: string,
  profile?: Record<string, unknown>,
  approval: {
    role?: "surface" | "observer";
    scopes?: string[];
    target?: "web-surface" | "mac-notification";
  } = {},
): Promise<string> {
  const response = await fetch(`${baseUrl}/v1/pairings/${code}/approve`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${ownerToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      role: approval.role ?? "surface",
      scopes: approval.scopes ?? ["activity:view", "activity:read", "reply:create"],
      target: approval.target ?? "web-surface",
      ...(profile === undefined ? {} : { profile }),
    }),
  });
  if (!response.ok) throw new Error(`批准失败 HTTP ${String(response.status)}`);
  const body = (await response.json()) as { token: string };
  void deviceId;
  return body.token;
}

async function pairDevice(
  baseUrl: string,
  deviceId: string,
  sockets: WebSocket[],
  profile?: Record<string, unknown>,
  approval: {
    role?: "surface" | "observer";
    scopes?: string[];
    target?: "web-surface" | "mac-notification";
    protocol?: "1.0.0" | "1.1.0";
    historyIds?: string[];
  } = {},
): Promise<{ socket: WebSocket; inbox: SocketInbox; token: string; sync: Message }> {
  const protocol = approval.protocol ?? "1.1.0";
  const socket = new WebSocket(`${baseUrl.replace("http", "ws")}/ws`);
  sockets.push(socket);
  const inbox = new SocketInbox(socket);
  await inbox.next("hello");
  socket.send(
    JSON.stringify(
      protocol === "1.1.0"
        ? {
            type: "pair.request",
            device_id: deviceId,
            label: deviceId,
            protocol_version: "1.1.0",
            capabilities: ["device_profile", "presentation_tiers"],
          }
        : { type: "pair.request", device_id: deviceId, label: deviceId },
    ),
  );
  const challenge = await inbox.next("pairing.required");
  const token = await approvePairing(
    baseUrl,
    String(challenge.code),
    deviceId,
    profile,
    approval,
  );
  await inbox.next("pairing.approved");
  if (approval.historyIds !== undefined) {
    await grantObjects(baseUrl, deviceId, approval.historyIds);
  }
  socket.send(
    JSON.stringify(
      protocol === "1.1.0"
        ? {
            type: "auth",
            device_id: deviceId,
            token,
            protocol_version: "1.1.0",
            capabilities: ["device_profile", "presentation_tiers"],
          }
        : { type: "auth", device_id: deviceId, token },
    ),
  );
  await inbox.next("auth.ok");
  const sync = await inbox.next("sync");
  return { socket, inbox, token, sync };
}

async function grantObjects(baseUrl: string, deviceId: string, ids: string[]): Promise<void> {
  const response = await fetch(`${baseUrl}/v1/owner/devices/${deviceId}/query-grant`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${ownerToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ source_ids: [], activity_ids: ids, source_keys: [], include_history: false }),
  });
  expect(response.status).toBe(200);
}

describe("CORE daily", () => {
  const directories: string[] = [];
  const gateways: Gateway[] = [];
  const sockets: WebSocket[] = [];

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.terminate();
    for (const gateway of gateways.splice(0)) await gateway.stop();
    for (const directory of directories.splice(0)) {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("CORE S0 sentinel: vitest/eslint 发现根测试且排除嵌套 worktree", () => {
    const sentinelRoot = join(repoRoot, ".claude/worktrees/core-daily-s0-sentinel");
    mkdirSync(join(sentinelRoot, "tests"), { recursive: true, mode: 0o700 });
    writeFileSync(
      join(sentinelRoot, "tests", "forbidden-sentinel.test.ts"),
      `import { describe, it } from "vitest";\ndescribe("sentinel", () => { it("CORE-SENTINEL-MUST-NOT-RUN", () => { throw new Error("discovered"); }); });\n`,
      { mode: 0o600 },
    );
    try {
      const listed = execFileSync(
        process.execPath,
        [
          join(repoRoot, "node_modules/vitest/vitest.mjs"),
          "list",
          "--static-parse",
          "tests/core-daily.test.ts",
        ],
        { cwd: repoRoot, encoding: "utf8", env: { ...process.env, CI: "true" } },
      );
      expect(listed).toContain("CORE S0 sentinel");
      const allListed = execFileSync(
        process.execPath,
        [join(repoRoot, "node_modules/vitest/vitest.mjs"), "list", "--static-parse"],
        { cwd: repoRoot, encoding: "utf8", env: { ...process.env, CI: "true" } },
      );
      expect(allListed).not.toContain("CORE-SENTINEL-MUST-NOT-RUN");
      const eslint = spawnSync(
        process.execPath,
        [join(repoRoot, "node_modules/eslint/bin/eslint.js"), "docs/device-surface-kit/html/_kit.js"],
        { cwd: repoRoot, encoding: "utf8" },
      );
      expect(eslint.status, eslint.stderr + eslint.stdout).toBe(0);
    } finally {
      rmSync(sentinelRoot, { recursive: true, force: true });
    }
  }, 60_000);

  it("CORE S1-01/02 旧 1.0 正式创建后迁移可见资格", async () => {
    const archiveRoot = mkdtempSync(join(tmpdir(), "octoooo-legacy-archive-"));
    directories.push(archiveRoot);
    const tarPath = join(archiveRoot, "legacy.tar");
    execFileSync("git", ["archive", "--format=tar", `-o${tarPath}`, legacyCommit], {
      cwd: repoRoot,
    });
    execFileSync("tar", ["-xf", tarPath, "-C", archiveRoot]);
    adaptLegacyWindowsFilesystem(archiveRoot,repoRoot);
    const modules = join(archiveRoot, "node_modules");
    if (!existsSync(modules)) symlinkSync(join(repoRoot, "node_modules"), modules);
    const seedEnv: NodeJS.ProcessEnv = { ...process.env };
    delete seedEnv.DOTENV_CONFIG_PATH;
    for (const key of Object.keys(seedEnv)) {
      if (key.startsWith("OCTO_")) delete seedEnv[key];
    }
    const seedOut = execFileSync(
      process.execPath,
      [join(repoRoot, "node_modules/tsx/dist/cli.mjs"), join(repoRoot, "tests/helpers/legacy-1.0-seed.mjs")],
      {
        cwd: archiveRoot,
        encoding: "utf8",
        env: {
          ...seedEnv,
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
        },
      },
    );
    const seed = JSON.parse(seedOut) as {
      databasePath: string;
      eventLogPath: string;
      originalToken: string;
      peerToken: string;
      unreadId: string;
      readId: string;
      dismissedId: string;
      routingEvents: Array<{
        event_id: string;
        activity_id: string;
        sha256: string;
        targets: unknown;
      }>;
    };
    const hashesBefore = new Map(
      seed.routingEvents.map((event) => [event.event_id, event.sha256]),
    );
    expect(seed.routingEvents.some((event) => JSON.stringify(event.targets).includes("web-surface"))).toBe(
      true,
    );

    const runtime = mkdtempSync(join(tmpdir(), "octoooo-legacy-now-"));
    directories.push(runtime);
    chmodSync(runtime, 0o700);
    copyFileSync(seed.databasePath, join(runtime, "state.sqlite"));
    copyFileSync(seed.eventLogPath, join(runtime, "events.jsonl"));
    chmodPrivate(join(runtime, "state.sqlite"));
    chmodPrivate(join(runtime, "events.jsonl"));
    const config = isolatedConfig(runtime);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();

    for (const event of gateway.store.listEvents().filter((item) => item.type === "routing.decided")) {
      const sha = createHash("sha256").update(JSON.stringify(event)).digest("hex");
      const previous = hashesBefore.get(event.event_id);
      if (previous !== undefined) expect(sha).toBe(previous);
    }

    async function listFor(deviceId: string, token: string, history = false) {
      const query = history ? "?scope=history" : "";
      const response = await fetch(`${address.url}/v1/activities${query}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-octo-device-id": deviceId,
          "Octoooo-Protocol-Version": "1.1.0",
        },
      });
      expect(response.status).toBe(200);
      return (await response.json()) as { activities: Array<{ id: string; status: string }> };
    }

    const originalSync = await listFor("legacy-web-original", seed.originalToken);
    expect(originalSync.activities.map((item) => item.id)).toContain(seed.unreadId);
    expect(originalSync.activities.map((item) => item.id)).not.toContain(seed.readId);

    const originalHistory = await listFor("legacy-web-original", seed.originalToken, true);
    const historyIds = originalHistory.activities.map((item) => item.id);
    expect(historyIds).toEqual(expect.arrayContaining([seed.unreadId, seed.readId, seed.dismissedId]));

    const later = await pairDevice(address.url, "legacy-web-later", sockets);
    const laterSync = await listFor("legacy-web-later", later.token);
    expect(laterSync.activities.map((item) => item.id)).not.toContain(seed.unreadId);
    const laterHistory = await listFor("legacy-web-later", later.token, true);
    expect(laterHistory.activities.map((item) => item.id)).not.toContain(seed.unreadId);

    const peerSocket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(peerSocket);
    const peerInbox = new SocketInbox(peerSocket);
    await peerInbox.next("hello");
    peerSocket.send(
      JSON.stringify({
        type: "auth",
        device_id: "legacy-web-peer",
        token: seed.peerToken,
        protocol_version: "1.1.0",
        capabilities: ["device_profile", "presentation_tiers"],
      }),
    );
    await peerInbox.next("auth.ok");
    const peerSync = await peerInbox.next("sync");
    const peerIds = (peerSync.activities as Array<{ id: string }>).map((item) => item.id);
    expect(peerIds).toContain(seed.unreadId);

    const peerUpdated = peerInbox.next("activity.updated");
    const readNow = await fetch(`${address.url}/v1/activities/${seed.unreadId}/read`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${seed.originalToken}`,
        "x-octo-device-id": "legacy-web-original",
        "Octoooo-Protocol-Version": "1.1.0",
      },
    });
    expect(readNow.status).toBe(200);
    await expect(peerUpdated).resolves.toMatchObject({ type: "activity.updated" });
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(later.inbox.takeQueued("activity.updated")).toBeUndefined();

    await fetch(`${address.url}/v1/devices/legacy-web-original/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const revokedList = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${seed.originalToken}`,
        "x-octo-device-id": "legacy-web-original",
      },
    });
    expect(revokedList.status).toBe(401);

    const ownerList = await fetch(`${address.url}/v1/owner/activities?status=all&limit=50`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(ownerList.status).toBe(200);
    expect(ownerList.headers.get("cache-control")).toBe("no-store");
    const ownerBody = (await ownerList.json()) as { activities: Array<{ id: string }> };
    expect(ownerBody.activities.map((item) => item.id)).toEqual(
      expect.arrayContaining([seed.unreadId, seed.readId, seed.dismissedId]),
    );
  }, 90_000);

  it("CORE S1-03 migration 使用配置 inventory，未知/损坏 fail-closed", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-inventory-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const databasePath = join(directory, "state.sqlite");
    writeLegacy10(databasePath, "s1-count-eq-1.sql");

    const customInventory = join(directory, "custom-devices.yaml");
    copyFileSync(join(repoRoot, "devices.yaml"), customInventory);
    chmodSync(customInventory, 0o600);
    const migrated = new Store(databasePath, undefined, {
      providerInventoryPath: customInventory,
    });
    expect(migrated.getActivity("00000000-0000-4000-8000-000000000001")?.source.id).toBe(
      "webhook",
    );
    migrated.close();

    const independent = mkdtempSync(join(tmpdir(), "octoooo-inventory-cwd-"));
    directories.push(independent);
    chmodSync(independent, 0o700);
    const independentDb = join(independent, "state.sqlite");
    writeLegacy10(independentDb, "s1-count-eq-1.sql");
    const previousCwd = process.cwd();
    try {
      process.chdir(independent);
      expect(() => new Store(independentDb)).toThrow(/inventory_unreadable|ENOENT|不是|违反/);
      const recovered = new Store(independentDb, undefined, {
        providerInventoryPath: join(repoRoot, "devices.yaml"),
      });
      expect(recovered.getActivity("00000000-0000-4000-8000-000000000001")).not.toBeNull();
      recovered.close();
    } finally {
      process.chdir(previousCwd);
    }

    const damagedDb = join(directory, "damaged.sqlite");
    writeLegacy10(damagedDb, "s1-count-eq-1.sql");
    const damagedYaml = join(directory, "broken.yaml");
    writeFileSync(damagedYaml, "this: [is, not: valid\n", { mode: 0o600 });
    expect(
      () => new Store(damagedDb, undefined, { providerInventoryPath: damagedYaml }),
    ).toThrow(/inventory_unreadable|违反|YAML|JSON/);

    const unknownDb = join(directory, "unknown.sqlite");
    writeLegacy10(unknownDb, "s1-count-eq-1.sql");
    const unknownYaml = join(directory, "unknown.yaml");
    writeFileSync(
      unknownYaml,
      readFileSync(join(repoRoot, "devices.yaml"), "utf8").replace(
        /id: webhook[\s\S]*?allowlisted: true/,
        (block) => block.replace("allowlisted: true", "allowlisted: false"),
      ),
      { mode: 0o600 },
    );
    expect(
      () => new Store(unknownDb, undefined, { providerInventoryPath: unknownYaml }),
    ).toThrow("source_not_allowlisted");
  });

  it("CORE recovery 实际 backup 入口恢复后 Gateway 可见性与撤销", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-core-recovery-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    copyFileSync(join(repoRoot, "devices.yaml"), join(directory, "devices.yaml"));
    chmodSync(join(directory, "devices.yaml"), 0o600);
    mkdirSync(join(directory, "docs/contracts"), { recursive: true, mode: 0o700 });
    for (const name of [
      "activity.schema.json",
      "event-envelope.schema.json",
      "provider-inventory.schema.json",
    ]) {
      copyFileSync(join(repoRoot, "docs/contracts", name), join(directory, "docs/contracts", name));
    }
    writeFileSync(join(directory, ".env"), "\n", { mode: 0o600 });
    chmodSync(join(directory, ".env"), 0o600);

    const live = join(directory, "live");
    mkdirSync(live, { recursive: true, mode: 0o700 });
    const config = isolatedConfig(live, {
      providerInventoryPath: join(directory, "devices.yaml"),
    });
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const keep = await pairDevice(address.url, "recovery-keep", sockets, {
      auth_class: "strong",
      occasion: "work",
      presentation_cap: "full",
    });
    const drop = await pairDevice(address.url, "recovery-drop", sockets);
    const posted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: "recovery-visible",
        body: "recovery-body",
        sensitivity: "low",
      }),
    });
    expect(posted.status).toBe(201);
    const created = (await posted.json()) as { activity: { id: string } };
    await fetch(`${address.url}/v1/devices/recovery-drop/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    await gateway.stop();
    const idx = gateways.indexOf(gateway);
    if (idx >= 0) gateways.splice(idx, 1);

    const backupEnv: NodeJS.ProcessEnv = { ...process.env };
    delete backupEnv.DOTENV_CONFIG_PATH;
    for (const key of Object.keys(backupEnv)) {
      if (key.startsWith("OCTO_")) delete backupEnv[key];
    }
    Object.assign(backupEnv, {
      DOTENV_CONFIG_PATH: join(directory, ".env"),
      OCTO_DB_PATH: config.databasePath,
      OCTO_EVENT_LOG: config.eventLogPath,
      OCTO_DEVICES_PATH: join(directory, "devices.yaml"),
      OCTO_BACKUP_DIR: join(directory, "backups"),
      OCTO_BACKUP_KEEP: "14",
    });
    chmodPrivate(config.databasePath);
    for (const suffix of SQLITE_SIDECAR_SUFFIXES) chmodPrivate(`${config.databasePath}${suffix}`);
    chmodPrivate(config.eventLogPath);
    const backupRaw = execFileSync(process.execPath, [join(repoRoot, "scripts/backup.mjs")], {
      cwd: directory,
      env: backupEnv,
      encoding: "utf8",
    });
    const backup = JSON.parse(backupRaw) as { status: string; backup: string };
    expect(backup.status).toBe("verified");

    const restored = join(directory, "restored");
    mkdirSync(restored, { recursive: true, mode: 0o700 });
    copyFileSync(join(backup.backup, "octoooo.sqlite"), join(restored, "state.sqlite"));
    copyFileSync(join(backup.backup, "events.jsonl"), join(restored, "events.jsonl"));
    copyFileSync(join(backup.backup, "devices.yaml"), join(restored, "devices.yaml"));
    chmodPrivate(join(restored, "state.sqlite"));
    chmodPrivate(join(restored, "events.jsonl"));
    chmodPrivate(join(restored, "devices.yaml"));

    const restoredGateway = new Gateway(
      isolatedConfig(restored, {
        providerInventoryPath: join(restored, "devices.yaml"),
      }),
    );
    gateways.push(restoredGateway);
    const restoredAddress = await restoredGateway.start();
    const keepList = await fetch(`${restoredAddress.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${keep.token}`,
        "x-octo-device-id": "recovery-keep",
        "Octoooo-Protocol-Version": "1.1.0",
      },
    });
    expect(keepList.status).toBe(200);
    const keepBody = (await keepList.json()) as { activities: Array<{ id: string; body: string }> };
    expect(keepBody.activities.some((item) => item.id === created.activity.id)).toBe(true);
    expect(keepBody.activities[0]?.body).toBe("recovery-body");

    const dropList = await fetch(`${restoredAddress.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${drop.token}`,
        "x-octo-device-id": "recovery-drop",
      },
    });
    expect(dropList.status).toBe(401);

    const ownerDetail = await fetch(
      `${restoredAddress.url}/v1/owner/activities/${created.activity.id}`,
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    expect(ownerDetail.status).toBe(200);
    expect(ownerDetail.headers.get("cache-control")).toBe("no-store");
    expect(restoredGateway.store.getDevice("recovery-drop")?.revoked_at).not.toBeNull();
    expect(statSync(join(restored, "state.sqlite")).mode & 0o077).toBe(0);
  }, 60_000);

  it("CORE S1-04/05/06/07 owner 列表分页、只读、鉴权隔离", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-owner-api-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const weak = await pairDevice(address.url, "owner-web-weak", sockets);

    await fetch(`${address.url}/v1/context`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ context: "dnd" }),
    });
    const titles = ["owner-a", "owner-b", "owner-c"];
    const ids: string[] = [];
    for (const title of titles) {
      const posted = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sourceToken}`,
          "Content-Type": "application/json",
          "Octoooo-Protocol-Version": "1.1.0",
        },
        body: JSON.stringify({ title, body: `${title}-body`, sensitivity: "low" }),
      });
      expect(posted.status).toBe(201);
      ids.push(((await posted.json()) as { activity: { id: string } }).activity.id);
    }

    const deviceList = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${weak.token}`,
        "x-octo-device-id": "owner-web-weak",
      },
    });
    expect(deviceList.status).toBe(200);
    expect(((await deviceList.json()) as { activities: unknown[] }).activities).toHaveLength(0);

    const firstPage = await fetch(`${address.url}/v1/owner/activities?status=unread&limit=2`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(firstPage.status).toBe(200);
    expect(firstPage.headers.get("cache-control")).toBe("no-store");
    const page1 = (await firstPage.json()) as {
      activities: Array<{ id: string }>;
      next_cursor: string | null;
    };
    expect(page1.activities).toHaveLength(2);
    expect(page1.next_cursor).toEqual(expect.any(String));
    const secondPage = await fetch(
      `${address.url}/v1/owner/activities?status=unread&limit=2&cursor=${encodeURIComponent(page1.next_cursor!)}`,
      { headers: { Authorization: `Bearer ${ownerToken}` } },
    );
    const page2 = (await secondPage.json()) as {
      activities: Array<{ id: string }>;
      next_cursor: string | null;
    };
    const combined = [...page1.activities, ...page2.activities].map((item) => item.id);
    expect(new Set(combined).size).toBe(combined.length);
    expect(combined.sort()).toEqual([...ids].sort());
    expect(page2.next_cursor).toBeNull();

    const deliveriesBefore = gateway.store
      .getActivity(ids[0]!)
      ?.deliveries.map((item) => item.surface_id);
    await fetch(`${address.url}/v1/owner/activities`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(
      gateway.store.getActivity(ids[0]!)?.deliveries.map((item) => item.surface_id),
    ).toEqual(deliveriesBefore);

    const missing = await fetch(`${address.url}/v1/owner/activities/${randomUUID()}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(missing.status).toBe(404);

    const asDevice = await fetch(`${address.url}/v1/owner/activities`, {
      headers: {
        Authorization: `Bearer ${weak.token}`,
        "x-octo-device-id": "owner-web-weak",
      },
    });
    expect(asDevice.status).toBe(401);

    const ownerAsDevice = await fetch(`${address.url}/v1/activities`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(ownerAsDevice.status).toBe(401);

    expect(gateway.store.getDevice("owner-web-weak")?.auth_class).toBe("weak");

    const tooBig = await fetch(`${address.url}/v1/owner/activities?limit=101`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(tooBig.status).toBe(400);
    const badStatus = await fetch(`${address.url}/v1/owner/activities?status=nope`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(badStatus.status).toBe(400);
  }, 30_000);

  it("CORE S1-09 Reply 与 Event 同事务，JSONL 失败不否认接收", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-reply-atomic-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config, {
      journalHooks: {
        beforeJsonl: (envelope) => {
          if (envelope.type === "reply.received") throw new Error("injected-jsonl");
        },
      },
    });
    gateways.push(gateway);
    const address = await gateway.start();
    const device = await pairDevice(address.url, "reply-web", sockets);
    const accepted = device.inbox.next("reply.accepted");
    device.socket.send(
      JSON.stringify({ type: "reply.submit", text: "atomic-reply" }),
    );
    const frame = await accepted;
    expect(frame).toMatchObject({
      type: "reply.accepted",
      destination: "test-inbox",
      event: { security: { side_effect_allowed: false } },
    });
    const eventId = (frame.event as { event_id: string }).event_id;
    expect(gateway.activities.listReplies()).toHaveLength(1);
    expect(gateway.store.listEvents().some((event) => event.event_id === eventId)).toBe(true);
    expect(readFileSync(config.eventLogPath, "utf8")).not.toContain(eventId);
    const journal = new EventJournal(gateway.store, config.eventLogPath);
    journal.reconcileJsonl();
    expect(readFileSync(config.eventLogPath, "utf8")).toContain(eventId);

    const precommitDir = mkdtempSync(join(tmpdir(), "octoooo-reply-pre-"));
    directories.push(precommitDir);
    const preConfig = isolatedConfig(precommitDir);
    const preGateway = new Gateway(preConfig);
    gateways.push(preGateway);
    await preGateway.start();
    const preDevice = await pairDevice(preGateway.address().url, "reply-pre", sockets);
    preGateway.store.database.exec(`
      CREATE TRIGGER fail_reply_event BEFORE INSERT ON events
      WHEN NEW.type = 'reply.received'
      BEGIN
        SELECT RAISE(ABORT, 'injected-precommit');
      END;
    `);
    const preAccepted = preDevice.inbox.next("reply.accepted");
    const preError = preDevice.inbox.next("error");
    preDevice.socket.send(JSON.stringify({ type: "reply.submit", text: "should-rollback" }));
    await Promise.race([preAccepted, preError]);
    expect(preGateway.activities.listReplies()).toHaveLength(0);
    expect(preGateway.store.listEvents().filter((event) => event.type === "reply.received")).toHaveLength(
      0,
    );
  }, 30_000);

  it("CORE S1-08 high 弱端固定公开文案，full/owner 保留", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-high-privacy-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const weak = await pairDevice(address.url, "high-web-weak", sockets);
    const strong = await pairDevice(address.url, "high-web-strong", sockets, {
      auth_class: "strong",
      occasion: "work",
      presentation_cap: "full",
    });
    const secretTitle = "UNIQUE-HIGH-TITLE";
    const secretBody = "UNIQUE-HIGH-BODY";
    const secretAction = "秘密动作";
    const weakCreated = weak.inbox.next("activity.created");
    const strongCreated = strong.inbox.next("activity.created");
    const posted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: secretTitle,
        body: secretBody,
        sensitivity: "high",
        actions: [{ id: "act", label: secretAction, kind: "choice" }],
      }),
    });
    expect(posted.status).toBe(201);
    const created = (await posted.json()) as { activity: { id: string } };
    const weakFrame = JSON.stringify(await weakCreated);
    const strongFrame = JSON.stringify(await strongCreated);
    expect(weakFrame).not.toContain(secretTitle);
    expect(weakFrame).not.toContain(secretBody);
    expect(weakFrame).not.toContain(secretAction);
    expect(weakFrame).toContain(PUBLIC_HIGH_TITLE);
    expect(weakFrame).toContain(PUBLIC_HIGH_BODY);
    expect(strongFrame).toContain(secretTitle);
    expect(strongFrame).toContain(secretBody);
    expect(strongFrame).toContain(secretAction);
    const ownerDetail = await fetch(`${address.url}/v1/owner/activities/${created.activity.id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const ownerBody = JSON.stringify(await ownerDetail.json());
    expect(ownerBody).toContain(secretTitle);
    expect(ownerBody).toContain(secretBody);
    expect(ownerBody).toContain(secretAction);
  });

  function visibilityDevice(overrides: Partial<Device> = {}): Device {
    return {
      id: "web-a",
      label: "web-a",
      role: "surface",
      target: "web-surface",
      scopes: ["activity:view", "activity:read", "reply:create"],
      token_hash: "hash",
      approved_at: "2026-09-08T00:00:00.000Z",
      revoked_at: null,
      form_factor: "computer",
      occasion: "mixed",
      mobility: "fixed",
      presentation_cap: "full",
      auth_class: "weak",
      profile_source: {
        form_factor: "default",
        occasion: "default",
        mobility: "default",
        presentation_cap: "default",
        auth_class: "default",
      },
      protocol_version: "1.1.0",
      capabilities: ["device_profile", "presentation_tiers"],
      ...overrides,
    };
  }

  function visibilityActivity(overrides: Partial<Activity> = {}): Activity {
    return {
      schema_version: "1.1.0",
      id: "00000000-0000-4000-8000-000000000001",
      owner: "owner",
      correlation_id: "corr-high",
      title: "SECRET-TITLE",
      body: "SECRET-BODY",
      source: { id: "webhook", kind: "source" },
      urgency: "normal",
      sensitivity: "high",
      presentation_request: "full",
      actions: [{ id: "act", label: "SECRET-ACTION", kind: "choice" }],
      status: "unread",
      created_at: "2026-09-08T00:00:00.000Z",
      updated_at: "2026-09-08T00:00:00.000Z",
      read_at: null,
      dismissed_at: null,
      deliveries: [],
      ...overrides,
    };
  }

  function visibilityExplanation(
    overrides: Partial<RoutingExplanation> = {},
  ): RoutingExplanation {
    const activity = visibilityActivity();
    return {
      activity_id: activity.id,
      correlation_id: activity.correlation_id,
      channels: ["web-surface"],
      targets: ["device:web-a"],
      presentation_by_target: { "device:web-a": "full" },
      action_policy_by_target: { "device:web-a": "none" },
      reasons: [],
      decided_at: "2026-09-08T00:00:00.000Z",
      ...overrides,
    };
  }

  it("CORE S1-08 历史 endpoint full 不绕过当前设备高敏上限（静态）", () => {
    const activity = visibilityActivity();
    const historical = visibilityExplanation();
    const cases: Array<{
      name: string;
      device: Partial<Device>;
      expected: PresentationCap;
    }> = [
      { name: "default-weak", device: {}, expected: "summary" },
      {
        name: "weak-life-full",
        device: { auth_class: "weak", occasion: "life", presentation_cap: "full" },
        expected: "summary",
      },
      {
        name: "strong-life-full",
        device: { auth_class: "strong", occasion: "life", presentation_cap: "full" },
        expected: "summary",
      },
      {
        name: "strong-work-summary",
        device: { auth_class: "strong", occasion: "work", presentation_cap: "summary" },
        expected: "summary",
      },
      {
        name: "strong-work-silent",
        device: { auth_class: "strong", occasion: "work", presentation_cap: "silent" },
        expected: "silent",
      },
      {
        name: "weak-silent",
        device: { auth_class: "weak", occasion: "mixed", presentation_cap: "silent" },
        expected: "silent",
      },
      {
        name: "strong-work-full",
        device: { auth_class: "strong", occasion: "work", presentation_cap: "full" },
        expected: "full",
      },
      {
        name: "strong-work-full-mac",
        device: {
          auth_class: "strong",
          occasion: "work",
          presentation_cap: "full",
          target: "mac-notification",
        },
        expected: "summary",
      },
      {
        name: "strong-mixed-full-mac",
        device: {
          auth_class: "strong",
          occasion: "mixed",
          presentation_cap: "full",
          target: "mac-notification",
        },
        expected: "summary",
      },
    ];
    expect(presentationCapForChannel("web-surface")).toBe("full");
    expect(presentationCapForChannel("mac-notification")).toBe("summary");
    expect(presentationCapForChannel("ntfy-mobile")).toBe("summary");
    expect(presentationCapForChannel("activity-inbox")).toBe("silent");
    expect(presentationCapForChannel("not-a-channel")).toBeNull();
    expect(presentationAllowsPublish("silent")).toBe(false);
    expect(presentationAllowsPublish("summary")).toBe(true);
    expect(presentationAllowsPublish("full")).toBe(true);
    expect(presentationAllowsPublish(null)).toBe(false);
    for (const item of cases) {
      const device = visibilityDevice(item.device);
      expect(deviceEligibleForActivity(device, activity, historical), item.name).toBe(true);
      expect(presentationCapForDeviceActivity(activity, device, historical), item.name).toBe(
        item.expected,
      );
      expect(presentationAllowsPublish(item.expected), item.name).toBe(item.expected !== "silent");
      const projected = activityForPresentation(activity, item.expected);
      if (item.expected === "full") {
        expect(projected.title, item.name).toBe("SECRET-TITLE");
        expect(projected.body, item.name).toBe("SECRET-BODY");
        expect(projected.actions[0]?.label, item.name).toBe("SECRET-ACTION");
      } else {
        expect(projected.title, item.name).toBe(PUBLIC_HIGH_TITLE);
        expect(projected.body, item.name).toBe(PUBLIC_HIGH_BODY);
        expect(projected.actions, item.name).toEqual([]);
      }
    }

    const later = visibilityDevice({
      id: "later-join",
      approved_at: "2026-09-09T00:00:00.000Z",
    });
    expect(deviceEligibleForActivity(later, activity, historical)).toBe(false);
    expect(presentationCapForDeviceActivity(activity, later, historical)).toBeNull();

    const historicalSummary = visibilityExplanation({
      presentation_by_target: { "device:web-a": "summary" },
    });
    const strongNow = visibilityDevice({
      auth_class: "strong",
      occasion: "work",
      presentation_cap: "full",
    });
    expect(presentationCapForDeviceActivity(activity, strongNow, historicalSummary)).toBe(
      "summary",
    );

    const low = visibilityActivity({ sensitivity: "low" });
    expect(
      presentationCapForDeviceActivity(low, visibilityDevice(), historical),
    ).toBe("full");
    expect(
      presentationCapForDeviceActivity(
        low,
        visibilityDevice({
          auth_class: "strong",
          occasion: "work",
          presentation_cap: "full",
          target: "mac-notification",
        }),
        historical,
      ),
    ).toBe("summary");

    const legacy = visibilityExplanation({
      targets: ["web-surface"],
      presentation_by_target: { "web-surface": "full" },
    });
    const legacyDevice = visibilityDevice();
    expect(deviceEligibleForActivity(legacyDevice, activity, legacy)).toBe(true);
    expect(presentationCapForDeviceActivity(activity, legacyDevice, legacy)).toBe("summary");

    const created: EventEnvelope = {
      schema_version: "1.1.0",
      event_id: "00000000-0000-4000-8000-0000000000aa",
      correlation_id: activity.correlation_id,
      type: "activity.created",
      occurred_at: activity.created_at,
      source: { id: "webhook", kind: "source" },
      subject: { kind: "activity", id: activity.id },
      security: {
        source_trust: "owner",
        action_risk: "L1",
        side_effect_allowed: false,
      },
      payload: {
        kind: "inline",
        payload_version: "1.0.0",
        content_type: "application/json",
        data: activity,
      },
    };
    const nested = JSON.stringify(eventForPresentation(created, "summary", activity));
    expect(nested).not.toContain("SECRET-TITLE");
    expect(nested).not.toContain("SECRET-BODY");
    expect(nested).not.toContain("SECRET-ACTION");
    expect(nested).toContain(PUBLIC_HIGH_TITLE);
  });

  it("CORE S1-08 撤销后重批当前档不得泄露历史 high 全文", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-reapprove-cap-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const secretTitle = "REAPPROVE-SECRET-TITLE";
    const secretBody = "REAPPROVE-SECRET-BODY";
    const secretAction = "REAPPROVE-SECRET-ACTION";
    const originalProfile = {
      auth_class: "strong",
      occasion: "work",
      presentation_cap: "full",
    };
    const cases: Array<{
      id: string;
      reapprove?: Record<string, unknown>;
      leak: boolean;
    }> = [
      { id: "reprof-weak", leak: false },
      {
        id: "reprof-silent",
        reapprove: { presentation_cap: "silent", auth_class: "strong", occasion: "work" },
        leak: false,
      },
      {
        id: "reprof-summary",
        reapprove: { presentation_cap: "summary", auth_class: "strong", occasion: "work" },
        leak: false,
      },
      {
        id: "reprof-life",
        reapprove: { presentation_cap: "full", auth_class: "strong", occasion: "life" },
        leak: false,
      },
      {
        id: "reprof-keep",
        reapprove: { presentation_cap: "full", auth_class: "strong", occasion: "work" },
        leak: true,
      },
    ];
    const original: Array<{ inbox: SocketInbox }> = [];
    for (const item of cases) {
      original.push(await pairDevice(address.url, item.id, sockets, originalProfile));
    }
    const createdWaiters = original.map((device) => device.inbox.next("activity.created"));
    const posted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: secretTitle,
        body: secretBody,
        sensitivity: "high",
        actions: [{ id: "act", label: secretAction, kind: "choice" }],
      }),
    });
    expect(posted.status).toBe(201);
    const created = (await posted.json()) as {
      activity: { id: string };
      routing: { presentation_by_target: Record<string, string>; targets: string[] };
    };
    const routingBefore = created.routing.presentation_by_target;
    expect(routingBefore["device:reprof-weak"]).toBe("full");
    expect(routingBefore["device:reprof-keep"]).toBe("full");
    await Promise.all(createdWaiters);

    const activity = gateway.activities.get(created.activity.id);
    expect(activity).not.toBeNull();
    if (activity === null) throw new Error("missing activity");
    const explanation = gateway.routing.why(activity);
    expect(explanation?.presentation_by_target).toEqual(routingBefore);

    const after: Record<
      string,
      { token: string; inbox: SocketInbox; sync: Message }
    > = {};
    for (const item of cases) {
      const revoked = await fetch(`${address.url}/v1/devices/${item.id}/revoke`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(revoked.ok).toBe(true);
      const again = await pairDevice(address.url, item.id, sockets, item.reapprove, { historyIds: [created.activity.id] });
      after[item.id] = again;
      const history = await fetch(`${address.url}/v1/activities?scope=history`, {
        headers: {
          Authorization: `Bearer ${again.token}`,
          "x-octo-device-id": item.id,
          "Octoooo-Protocol-Version": "1.1.0",
        },
      });
      const list = await fetch(`${address.url}/v1/activities`, {
        headers: {
          Authorization: `Bearer ${again.token}`,
          "x-octo-device-id": item.id,
          "Octoooo-Protocol-Version": "1.1.0",
        },
      });
      expect(history.status).toBe(200);
      expect(list.status).toBe(200);
      const historyWire = JSON.stringify(await history.json());
      const listWire = JSON.stringify(await list.json());
      const syncWire = JSON.stringify(again.sync);
      const current = gateway.store.getDevice(item.id);
      expect(current?.revoked_at).toBeNull();
      if (current === null) throw new Error(`missing device ${item.id}`);
      const cap = presentationCapForDeviceActivity(activity, current, explanation);
      if (item.leak) {
        expect(cap, item.id).toBe("full");
        expect(presentationAllowsPublish(cap), item.id).toBe(true);
        for (const wire of [historyWire, listWire, syncWire]) {
          expect(wire, item.id).toContain(secretTitle);
          expect(wire, item.id).toContain(secretBody);
          expect(wire, item.id).toContain(secretAction);
        }
      } else if (item.id === "reprof-silent") {
        expect(cap, item.id).toBe("silent");
        expect(presentationAllowsPublish(cap), item.id).toBe(false);
        expect(syncWire, item.id).toContain(created.activity.id);
        expect(syncWire, item.id).not.toContain(secretTitle);
        expect(syncWire, item.id).toContain(PUBLIC_HIGH_TITLE);
        for (const wire of [historyWire, listWire]) {
          expect(wire, item.id).not.toContain(secretTitle);
          expect(wire, item.id).not.toContain(secretBody);
          expect(wire, item.id).not.toContain(secretAction);
          expect(wire, item.id).toContain(created.activity.id);
          expect(wire, item.id).toContain(PUBLIC_HIGH_TITLE);
          expect(wire, item.id).toContain(PUBLIC_HIGH_BODY);
        }
      } else {
        expect(cap, item.id).toBe("summary");
        expect(presentationAllowsPublish(cap), item.id).toBe(true);
        for (const wire of [historyWire, listWire, syncWire]) {
          expect(wire, item.id).not.toContain(secretTitle);
          expect(wire, item.id).not.toContain(secretBody);
          expect(wire, item.id).not.toContain(secretAction);
          expect(wire, item.id).toContain(PUBLIC_HIGH_TITLE);
          expect(wire, item.id).toContain(PUBLIC_HIGH_BODY);
        }
      }
    }

    const whyAfter = gateway.routing.why(activity);
    expect(whyAfter?.presentation_by_target).toEqual(routingBefore);
    expect(whyAfter?.targets).toEqual(created.routing.targets);

    const keep = after["reprof-keep"];
    const weak = after["reprof-weak"];
    const summary = after["reprof-summary"];
    const silent = after["reprof-silent"];
    if (
      keep === undefined ||
      weak === undefined ||
      summary === undefined ||
      silent === undefined
    ) {
      throw new Error("missing reapprove sockets");
    }
    const silentBefore = silent.inbox.received().length;
    const keepUpdated = keep.inbox.next("activity.updated");
    const weakUpdated = weak.inbox.next("activity.updated");
    const summaryUpdated = summary.inbox.next("activity.updated");
    const dismissed = await fetch(`${address.url}/v1/activities/${created.activity.id}/dismiss`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${keep.token}`,
        "x-octo-device-id": "reprof-keep",
        "Octoooo-Protocol-Version": "1.1.0",
      },
    });
    expect(dismissed.status).toBe(200);
    const dismissWire = JSON.stringify(await dismissed.json());
    expect(dismissWire).toContain(secretBody);
    const keepFrame = JSON.stringify(await keepUpdated);
    const weakFrame = JSON.stringify(await weakUpdated);
    const summaryFrame = JSON.stringify(await summaryUpdated);
    expect(keepFrame).toContain(secretTitle);
    expect(keepFrame).toContain(secretBody);
    expect(keepFrame).toContain(secretAction);
    expect(keepFrame).toContain(created.activity.id);
    expect(weakFrame).not.toContain(secretTitle);
    expect(weakFrame).not.toContain(secretBody);
    expect(weakFrame).not.toContain(secretAction);
    expect(weakFrame).toContain(PUBLIC_HIGH_TITLE);
    expect(summaryFrame).not.toContain(secretTitle);
    expect(summaryFrame).not.toContain(secretBody);
    expect(summaryFrame).toContain(PUBLIC_HIGH_TITLE);
    expect(summaryFrame).toContain(created.activity.id);
    await new Promise((resolve) => setTimeout(resolve, 400));
    const silentPushes = silent.inbox
      .received()
      .slice(silentBefore)
      .filter((message) => isActivityPush(message, created.activity.id));
    expect(silentPushes).toEqual([]);
    expect(activity.body).toBe(secretBody);
  }, 60_000);

  it("CORE S1-08 同 ID Web full 撤销重批 Mac 后历史 high 受当前通道 cap", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-retarget-mac-cap-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const secretTitle = "MAC-RETARGET-SECRET-TITLE";
    const secretBody = "MAC-RETARGET-SECRET-BODY";
    const secretAction = "MAC-RETARGET-SECRET-ACTION";
    const secrets = [secretTitle, secretBody, secretAction];
    const fullProfile = {
      auth_class: "strong",
      occasion: "work",
      presentation_cap: "full",
    };

    const keepWeb = await pairDevice(address.url, "retarget-keep-web", sockets, fullProfile);
    const mac11Orig = await pairDevice(address.url, "retarget-mac-11", sockets, fullProfile);
    const mac10Orig = await pairDevice(address.url, "retarget-mac-10", sockets, fullProfile);
    const summaryWeb = await pairDevice(address.url, "retarget-summary-web", sockets, {
      auth_class: "strong",
      occasion: "work",
      presentation_cap: "summary",
    });
    const silentOrig = await pairDevice(address.url, "retarget-silent-web", sockets, fullProfile);
    const keepCreated = keepWeb.inbox.next("activity.created");
    const mac11Created = mac11Orig.inbox.next("activity.created");
    const mac10Created = mac10Orig.inbox.next("activity.created");
    const summaryCreated = summaryWeb.inbox.next("activity.created");
    const silentCreated = silentOrig.inbox.next("activity.created");
    const posted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: secretTitle,
        body: secretBody,
        sensitivity: "high",
        actions: [{ id: "act", label: secretAction, kind: "choice" }],
      }),
    });
    expect(posted.status).toBe(201);
    const created = (await posted.json()) as {
      activity: { id: string };
      routing: { presentation_by_target: Record<string, string>; targets: string[] };
    };
    const routingBefore = created.routing.presentation_by_target;
    expect(routingBefore["device:retarget-keep-web"]).toBe("full");
    expect(routingBefore["device:retarget-mac-11"]).toBe("full");
    expect(routingBefore["device:retarget-mac-10"]).toBe("full");
    expect(routingBefore["device:retarget-summary-web"]).toBe("summary");
    expect(routingBefore["device:retarget-silent-web"]).toBe("full");
    const keepCreatedWire = JSON.stringify(await keepCreated);
    expect(keepCreatedWire).toContain(secretTitle);
    expect(keepCreatedWire).toContain(secretBody);
    expect(keepCreatedWire).toContain(secretAction);
    expect(JSON.stringify(await mac11Created)).toContain(secretTitle);
    expect(JSON.stringify(await mac10Created)).toContain(secretTitle);
    expect(JSON.stringify(await silentCreated)).toContain(secretTitle);
    const summaryCreatedWire = JSON.stringify(await summaryCreated);
    expectNoSecrets(summaryCreatedWire, secrets, "summary-created");
    expect(summaryCreatedWire).toContain(PUBLIC_HIGH_TITLE);

    const activity = gateway.activities.get(created.activity.id);
    expect(activity).not.toBeNull();
    if (activity === null) throw new Error("missing activity");
    const explanation = gateway.routing.why(activity);
    expect(explanation?.presentation_by_target).toEqual(routingBefore);

    async function revoke(id: string): Promise<void> {
      const revoked = await fetch(`${address.url}/v1/devices/${id}/revoke`, {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      expect(revoked.ok).toBe(true);
    }
    await revoke("retarget-mac-11");
    await revoke("retarget-mac-10");
    await revoke("retarget-silent-web");

    const mac11 = await pairDevice(address.url, "retarget-mac-11", sockets, fullProfile, {
      target: "mac-notification", historyIds: [created.activity.id],
    });
    const mac10 = await pairDevice(address.url, "retarget-mac-10", sockets, fullProfile, {
      target: "mac-notification",
      protocol: "1.0.0", historyIds: [created.activity.id],
    });
    const silentWeb = await pairDevice(address.url, "retarget-silent-web", sockets, {
      auth_class: "strong",
      occasion: "work",
      presentation_cap: "silent",
    }, { historyIds: [created.activity.id] });

    async function deviceJson(
      deviceId: string,
      token: string,
      path: string,
      protocol: "1.0.0" | "1.1.0",
    ): Promise<unknown> {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${token}`,
        "x-octo-device-id": deviceId,
      };
      if (protocol === "1.1.0") headers["Octoooo-Protocol-Version"] = "1.1.0";
      else headers["Octoooo-Protocol-Version"] = "1.0.0";
      const response = await fetch(`${address.url}${path}`, { headers });
      expect(response.status, `${deviceId} ${path} ${protocol}`).toBe(200);
      return response.json();
    }

    function expectPublicDeviceWire(wire: string, label: string, protocol: "1.0.0" | "1.1.0"): void {
      expectNoSecrets(wire, secrets, label);
      expect(wire, label).toContain(created.activity.id);
      expect(wire, label).toContain(PUBLIC_HIGH_TITLE);
      expect(wire, label).toContain(PUBLIC_HIGH_BODY);
      if (protocol === "1.1.0") {
        expect(wire, label).toContain('"actions":[]');
        expect(wire, label).toContain('"sensitivity":"high"');
      } else {
        expect(wire, label).not.toContain("sensitivity");
        expect(wire, label).not.toContain('"actions"');
      }
    }

    const mac11History11 = JSON.stringify(
      await deviceJson("retarget-mac-11", mac11.token, "/v1/activities?scope=history", "1.1.0"),
    );
    const mac11List11 = JSON.stringify(
      await deviceJson("retarget-mac-11", mac11.token, "/v1/activities", "1.1.0"),
    );
    const mac11History10 = JSON.stringify(
      await deviceJson("retarget-mac-11", mac11.token, "/v1/activities?scope=history", "1.0.0"),
    );
    const mac11List10 = JSON.stringify(
      await deviceJson("retarget-mac-11", mac11.token, "/v1/activities", "1.0.0"),
    );
    const mac10History10 = JSON.stringify(
      await deviceJson("retarget-mac-10", mac10.token, "/v1/activities?scope=history", "1.0.0"),
    );
    const mac10List10 = JSON.stringify(
      await deviceJson("retarget-mac-10", mac10.token, "/v1/activities", "1.0.0"),
    );
    const mac11Sync11 = JSON.stringify(mac11.sync);
    const mac10Sync10 = JSON.stringify(mac10.sync);
    expectPublicDeviceWire(mac11History11, "mac11-history-1.1", "1.1.0");
    expectPublicDeviceWire(mac11List11, "mac11-list-1.1", "1.1.0");
    expectPublicDeviceWire(mac11Sync11, "mac11-sync-1.1", "1.1.0");
    expectPublicDeviceWire(mac11History10, "mac11-history-1.0", "1.0.0");
    expectPublicDeviceWire(mac11List10, "mac11-list-1.0", "1.0.0");
    expectPublicDeviceWire(mac10History10, "mac10-history-1.0", "1.0.0");
    expectPublicDeviceWire(mac10List10, "mac10-list-1.0", "1.0.0");
    expectPublicDeviceWire(mac10Sync10, "mac10-sync-1.0", "1.0.0");

    const keepHistory = JSON.stringify(
      await deviceJson("retarget-keep-web", keepWeb.token, "/v1/activities?scope=history", "1.1.0"),
    );
    const summaryHistory = JSON.stringify(
      await deviceJson(
        "retarget-summary-web",
        summaryWeb.token,
        "/v1/activities?scope=history",
        "1.1.0",
      ),
    );
    const silentHistory = JSON.stringify(
      await deviceJson(
        "retarget-silent-web",
        silentWeb.token,
        "/v1/activities?scope=history",
        "1.1.0",
      ),
    );
    const silentSync = JSON.stringify(silentWeb.sync);
    expect(keepHistory).toContain(secretTitle);
    expect(keepHistory).toContain(secretBody);
    expect(keepHistory).toContain(secretAction);
    expectNoSecrets(summaryHistory, secrets, "summary-history");
    expect(summaryHistory).toContain(PUBLIC_HIGH_TITLE);
    expect(silentHistory).toContain(created.activity.id);
    expectNoSecrets(silentHistory, secrets, "silent-history");
    expect(silentHistory).toContain(PUBLIC_HIGH_TITLE);
    expect(silentSync).toContain(created.activity.id);
    expectNoSecrets(silentSync, secrets, "silent-sync");

    const mac11Device = gateway.store.getDevice("retarget-mac-11");
    const mac10Device = gateway.store.getDevice("retarget-mac-10");
    if (mac11Device === null || mac10Device === null) throw new Error("missing mac device");
    expect(mac11Device.target).toBe("mac-notification");
    expect(mac10Device.target).toBe("mac-notification");
    expect(mac11Device.presentation_cap).toBe("full");
    expect(mac10Device.presentation_cap).toBe("full");
    expect(mac11Device.auth_class).toBe("strong");
    expect(mac10Device.auth_class).toBe("strong");
    expect(mac11Device.occasion).toBe("work");
    expect(mac10Device.occasion).toBe("work");
    expect(presentationCapForDeviceActivity(activity, mac11Device, explanation)).toBe("summary");
    expect(presentationCapForDeviceActivity(activity, mac10Device, explanation)).toBe("summary");
    expect(explanation?.presentation_by_target).toEqual(routingBefore);
    expect(explanation?.targets).toEqual(created.routing.targets);

    const laterMac = await pairDevice(address.url, "retarget-later-mac", sockets, fullProfile, {
      target: "mac-notification",
    });
    const laterHistory = JSON.stringify(
      await deviceJson(
        "retarget-later-mac",
        laterMac.token,
        "/v1/activities?scope=history",
        "1.1.0",
      ),
    );
    expect(laterHistory).not.toContain(created.activity.id);
    expectNoSecrets(laterHistory, secrets, "later-mac");
    const laterDevice = gateway.store.getDevice("retarget-later-mac");
    if (laterDevice === null) throw new Error("missing later mac device");
    expect(presentationCapForDeviceActivity(activity, laterDevice, explanation)).toBeNull();

    const mac11Updated = mac11.inbox.next("activity.updated");
    const mac10Updated = mac10.inbox.next("activity.updated");
    const keepUpdated = keepWeb.inbox.next("activity.updated");
    const summaryUpdated = summaryWeb.inbox.next("activity.updated");
    const silentBefore = silentWeb.inbox.received().length;
    const dismissed = await fetch(`${address.url}/v1/activities/${created.activity.id}/dismiss`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${keepWeb.token}`,
        "x-octo-device-id": "retarget-keep-web",
        "Octoooo-Protocol-Version": "1.1.0",
      },
    });
    expect(dismissed.status).toBe(200);
    const keepUpdateWire = JSON.stringify(await keepUpdated);
    const mac11UpdateWire = JSON.stringify(await mac11Updated);
    const mac10UpdateWire = JSON.stringify(await mac10Updated);
    const summaryUpdateWire = JSON.stringify(await summaryUpdated);
    expect(keepUpdateWire).toContain(secretTitle);
    expect(keepUpdateWire).toContain(secretBody);
    expect(keepUpdateWire).toContain(secretAction);
    expectPublicDeviceWire(mac11UpdateWire, "mac11-update-1.1", "1.1.0");
    expectPublicDeviceWire(mac10UpdateWire, "mac10-update-1.0", "1.0.0");
    expectNoSecrets(summaryUpdateWire, secrets, "summary-update");
    expect(summaryUpdateWire).toContain(PUBLIC_HIGH_TITLE);
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(
      silentWeb.inbox
        .received()
        .slice(silentBefore)
        .filter((message) => isActivityPush(message, created.activity.id)),
    ).toEqual([]);

    const mac11SyncActivity = (mac11.sync.activities as Activity[]).find(
      (item) => item.id === created.activity.id,
    );
    const mac10SyncActivity = (mac10.sync.activities as Activity[]).find(
      (item) => item.id === created.activity.id,
    );
    expect(mac11SyncActivity).toBeDefined();
    expect(mac10SyncActivity).toBeDefined();
    if (mac11SyncActivity === undefined || mac10SyncActivity === undefined) {
      throw new Error("missing mac sync activity");
    }
    const mac11Notify = await macNotifierArgs(mac11SyncActivity);
    const mac10Notify = await macNotifierArgs(mac10SyncActivity);
    for (const args of [mac11Notify, mac10Notify]) {
      const joined = args.join("\u0000");
      expectNoSecrets(joined, secrets, "mac-notifier");
      expect(args).toEqual(expect.arrayContaining(["-title", PUBLIC_HIGH_TITLE, "-message", PUBLIC_HIGH_TITLE]));
    }
    expect(activity.title).toBe(secretTitle);
    expect(activity.body).toBe(secretBody);
  }, 60_000);

  it("CORE S1-01 rotate 后仍保留离线批准的旧 channel 资格，再批准不继承", async () => {
    const archiveRoot = mkdtempSync(join(tmpdir(), "octoooo-legacy-rotate-archive-"));
    directories.push(archiveRoot);
    const tarPath = join(archiveRoot, "legacy.tar");
    execFileSync("git", ["archive", "--format=tar", `-o${tarPath}`, legacyCommit], {
      cwd: repoRoot,
    });
    execFileSync("tar", ["-xf", tarPath, "-C", archiveRoot]);
    adaptLegacyWindowsFilesystem(archiveRoot,repoRoot);
    const modules = join(archiveRoot, "node_modules");
    if (!existsSync(modules)) symlinkSync(join(repoRoot, "node_modules"), modules);
    const seedEnv: NodeJS.ProcessEnv = { ...process.env };
    delete seedEnv.DOTENV_CONFIG_PATH;
    for (const key of Object.keys(seedEnv)) {
      if (key.startsWith("OCTO_")) delete seedEnv[key];
    }
    const seedOut = execFileSync(
      process.execPath,
      [
        join(repoRoot, "node_modules/tsx/dist/cli.mjs"),
        join(repoRoot, "tests/helpers/legacy-1.0-offline-rotate-seed.mjs"),
      ],
      {
        cwd: archiveRoot,
        encoding: "utf8",
        env: {
          ...seedEnv,
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
        },
      },
    );
    const seed = JSON.parse(seedOut) as {
      databasePath: string;
      eventLogPath: string;
      originalToken: string;
      rotatedToken: string;
      activityId: string;
      deliveryCount: number;
      routingEvents: Array<{
        event_id: string;
        activity_id: string;
        sha256: string;
        targets: unknown;
      }>;
    };
    expect(seed.deliveryCount).toBe(0);
    const hashesBefore = new Map(
      seed.routingEvents.map((event) => [event.event_id, event.sha256]),
    );

    const runtime = mkdtempSync(join(tmpdir(), "octoooo-legacy-rotate-now-"));
    directories.push(runtime);
    chmodSync(runtime, 0o700);
    copyFileSync(seed.databasePath, join(runtime, "state.sqlite"));
    copyFileSync(seed.eventLogPath, join(runtime, "events.jsonl"));
    chmodPrivate(join(runtime, "state.sqlite"));
    chmodPrivate(join(runtime, "events.jsonl"));
    const config = isolatedConfig(runtime);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();

    for (const event of gateway.store.listEvents().filter((item) => item.type === "routing.decided")) {
      const previous = hashesBefore.get(event.event_id);
      if (previous !== undefined) {
        expect(createHash("sha256").update(JSON.stringify(event)).digest("hex")).toBe(previous);
      }
    }

    const device = gateway.store.getDevice("legacy-offline-web");
    expect(device).not.toBeNull();
    expect(gateway.store.authorizationStartedAt("legacy-offline-web")).not.toBe(
      device?.approved_at,
    );

    async function listFor(token: string, history = false) {
      const query = history ? "?scope=history" : "";
      const response = await fetch(`${address.url}/v1/activities${query}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-octo-device-id": "legacy-offline-web",
          "Octoooo-Protocol-Version": "1.1.0",
        },
      });
      expect(response.status).toBe(200);
      return (await response.json()) as { activities: Array<{ id: string }> };
    }

    const sync = await listFor(seed.rotatedToken);
    expect(sync.activities.map((item) => item.id)).toContain(seed.activityId);
    const history = await listFor(seed.rotatedToken, true);
    expect(history.activities.map((item) => item.id)).toContain(seed.activityId);

    const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    socket.send(
      JSON.stringify({
        type: "auth",
        device_id: "legacy-offline-web",
        token: seed.rotatedToken,
        protocol_version: "1.1.0",
        capabilities: ["device_profile", "presentation_tiers"],
      }),
    );
    await inbox.next("auth.ok");
    const wsSync = await inbox.next("sync");
    expect((wsSync.activities as Array<{ id: string }>).map((item) => item.id)).toContain(
      seed.activityId,
    );

    const later = await pairDevice(address.url, "legacy-offline-later", sockets);
    const laterList = await fetch(`${address.url}/v1/activities?scope=history`, {
      headers: {
        Authorization: `Bearer ${later.token}`,
        "x-octo-device-id": "legacy-offline-later",
      },
    });
    expect(laterList.status).toBe(200);
    expect(
      ((await laterList.json()) as { activities: Array<{ id: string }> }).activities.map(
        (item) => item.id,
      ),
    ).not.toContain(seed.activityId);

    await fetch(`${address.url}/v1/devices/legacy-offline-web/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const reapproved = await pairDevice(address.url, "legacy-offline-web", sockets);
    const reapprovedHistory = await fetch(`${address.url}/v1/activities?scope=history`, {
      headers: {
        Authorization: `Bearer ${reapproved.token}`,
        "x-octo-device-id": "legacy-offline-web",
      },
    });
    expect(reapprovedHistory.status).toBe(200);
    expect(
      ((await reapprovedHistory.json()) as { activities: Array<{ id: string }> }).activities.map(
        (item) => item.id,
      ),
    ).not.toContain(seed.activityId);

    await fetch(`${address.url}/v1/devices/legacy-offline-web/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const retarget = await pairDevice(address.url, "legacy-offline-web", sockets, undefined, {
      target: "mac-notification",
    });
    const retargetHistory = await fetch(`${address.url}/v1/activities?scope=history`, {
      headers: {
        Authorization: `Bearer ${retarget.token}`,
        "x-octo-device-id": "legacy-offline-web",
      },
    });
    expect(retargetHistory.status).toBe(200);
    expect(
      ((await retargetHistory.json()) as { activities: Array<{ id: string }> }).activities.map(
        (item) => item.id,
      ),
    ).not.toContain(seed.activityId);
  }, 90_000);

  it("CORE S1-01 当前代码 rotate 后无 delivery 的旧 channel 资格仍在", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-rotate-now-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const paired = await pairDevice(address.url, "rotate-now-web", sockets);
    paired.socket.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const posted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({ title: "rotate-now", body: "no-delivery", sensitivity: "low" }),
    });
    expect(posted.status).toBe(201);
    const created = (await posted.json()) as {
      activity: { id: string; deliveries: Array<{ surface_id: string }> };
    };
    expect(created.activity.deliveries.some((item) => item.surface_id === "rotate-now-web")).toBe(
      false,
    );
    const historyBefore = await fetch(`${address.url}/v1/activities?scope=history`, {
      headers: {
        Authorization: `Bearer ${paired.token}`,
        "x-octo-device-id": "rotate-now-web",
      },
    });
    expect(historyBefore.status).toBe(200);
    expect(
      ((await historyBefore.json()) as { activities: Array<{ id: string }> }).activities.map(
        (item) => item.id,
      ),
    ).toContain(created.activity.id);
    const rotated = await fetch(`${address.url}/v1/devices/rotate-now-web/rotate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(rotated.status).toBe(200);
    const newToken = ((await rotated.json()) as { token: string }).token;
    const historyAfter = await fetch(`${address.url}/v1/activities?scope=history`, {
      headers: {
        Authorization: `Bearer ${newToken}`,
        "x-octo-device-id": "rotate-now-web",
      },
    });
    expect(historyAfter.status).toBe(200);
    expect(
      ((await historyAfter.json()) as { activities: Array<{ id: string }> }).activities.map(
        (item) => item.id,
      ),
    ).toContain(created.activity.id);
  }, 30_000);

  it("CORE S1-03 自定义 inventory 与独立 cwd 经 backup.mjs 恢复后 Gateway 可见", async () => {
    async function backupRestoreCase(label: string, customCwd: boolean) {
      const directory = mkdtempSync(join(tmpdir(), `octoooo-backup-inv-${label}-`));
      directories.push(directory);
      chmodSync(directory, 0o700);
      const workCwd = customCwd ? join(directory, "custom-cwd") : directory;
      mkdirSync(workCwd, { recursive: true, mode: 0o700 });
      mkdirSync(join(workCwd, "docs/contracts"), { recursive: true, mode: 0o700 });
      for (const name of [
        "activity.schema.json",
        "event-envelope.schema.json",
        "provider-inventory.schema.json",
      ]) {
        copyFileSync(join(repoRoot, "docs/contracts", name), join(workCwd, "docs/contracts", name));
      }
      writeFileSync(join(workCwd, ".env"), "\n", { mode: 0o600 });
      chmodSync(join(workCwd, ".env"), 0o600);
      const decoy = join(workCwd, "devices.yaml");
      writeFileSync(decoy, "schema_version: 1.1.0\nproviders: []\n", { mode: 0o600 });
      const realInventory = join(directory, `${label}-inventory.yaml`);
      copyFileSync(join(repoRoot, "devices.yaml"), realInventory);
      chmodSync(realInventory, 0o600);
      chmodSync(decoy, 0o600);

      const live = join(workCwd, "live");
      mkdirSync(live, { recursive: true, mode: 0o700 });
      const config = isolatedConfig(live, { providerInventoryPath: realInventory });
      const gateway = new Gateway(config);
      gateways.push(gateway);
      const address = await gateway.start();
      const paired = await pairDevice(address.url, `inv-${label}`, sockets);
      const posted = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sourceToken}`,
          "Content-Type": "application/json",
          "Octoooo-Protocol-Version": "1.1.0",
        },
        body: JSON.stringify({ title: `inv-${label}`, body: `body-${label}`, sensitivity: "low" }),
      });
      expect(posted.status).toBe(201);
      const created = (await posted.json()) as { activity: { id: string } };
      await gateway.stop();
      const idx = gateways.indexOf(gateway);
      if (idx >= 0) gateways.splice(idx, 1);

      const backupEnv: NodeJS.ProcessEnv = { ...process.env };
      delete backupEnv.DOTENV_CONFIG_PATH;
      for (const key of Object.keys(backupEnv)) {
        if (key.startsWith("OCTO_")) delete backupEnv[key];
      }
      Object.assign(backupEnv, {
        DOTENV_CONFIG_PATH: join(workCwd, ".env"),
        OCTO_DB_PATH: config.databasePath,
        OCTO_EVENT_LOG: config.eventLogPath,
        OCTO_DEVICES_PATH: realInventory,
        OCTO_BACKUP_DIR: join(workCwd, "backups"),
        OCTO_BACKUP_KEEP: "14",
      });
      chmodPrivate(config.databasePath);
      for (const suffix of SQLITE_SIDECAR_SUFFIXES) chmodPrivate(`${config.databasePath}${suffix}`);
      chmodPrivate(config.eventLogPath);
      const backupRaw = execFileSync(process.execPath, [join(repoRoot, "scripts/backup.mjs")], {
        cwd: workCwd,
        env: backupEnv,
        encoding: "utf8",
      });
      const backup = JSON.parse(backupRaw) as { status: string; backup: string };
      expect(backup.status).toBe("verified");
      const verifiedRaw = execFileSync(
        process.execPath,
        [join(repoRoot, "scripts/backup.mjs"), "verify", backup.backup],
        { cwd: workCwd, env: backupEnv, encoding: "utf8" },
      );
      expect((JSON.parse(verifiedRaw) as { status: string }).status).toBe("verified");
      expect(readFileSync(join(backup.backup, "devices.yaml"), "utf8")).toBe(
        readFileSync(realInventory, "utf8"),
      );
      expect(readFileSync(join(backup.backup, "devices.yaml"), "utf8")).not.toBe(
        readFileSync(decoy, "utf8"),
      );

      const restored = join(workCwd, "restored");
      mkdirSync(restored, { recursive: true, mode: 0o700 });
      copyFileSync(join(backup.backup, "octoooo.sqlite"), join(restored, "state.sqlite"));
      copyFileSync(join(backup.backup, "events.jsonl"), join(restored, "events.jsonl"));
      copyFileSync(join(backup.backup, "devices.yaml"), join(restored, "devices.yaml"));
      chmodPrivate(join(restored, "state.sqlite"));
      chmodPrivate(join(restored, "events.jsonl"));
      chmodPrivate(join(restored, "devices.yaml"));
      const restoredGateway = new Gateway(
        isolatedConfig(restored, { providerInventoryPath: join(restored, "devices.yaml") }),
      );
      gateways.push(restoredGateway);
      const restoredAddress = await restoredGateway.start();
      const listed = await fetch(`${restoredAddress.url}/v1/activities`, {
        headers: {
          Authorization: `Bearer ${paired.token}`,
          "x-octo-device-id": `inv-${label}`,
          "Octoooo-Protocol-Version": "1.1.0",
        },
      });
      expect(listed.status).toBe(200);
      const body = (await listed.json()) as { activities: Array<{ id: string; body: string }> };
      expect(body.activities.some((item) => item.id === created.activity.id)).toBe(true);
      expect(body.activities[0]?.body).toBe(`body-${label}`);
    }

    await backupRestoreCase("path", false);
    await backupRestoreCase("cwd", true);
  }, 90_000);

  it("CORE S1-06 有 read scope 的设备可对 owner 找回的 dnd/历史项 read/dismiss", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-scope-act-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const reader = await pairDevice(address.url, "scope-reader", sockets);
    const peer = await pairDevice(address.url, "scope-peer", sockets);
    const observer = await pairDevice(address.url, "scope-observer", sockets, undefined, {
      role: "observer",
      scopes: ["activity:view"],
    });

    const livePosted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({ title: "history-item", body: "history-body", sensitivity: "low" }),
    });
    expect(livePosted.status).toBe(201);
    const liveId = ((await livePosted.json()) as { activity: { id: string } }).activity.id;
    const peerUpdated = peer.inbox.next("activity.updated");
    const readLive = await fetch(`${address.url}/v1/activities/${liveId}/read`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${reader.token}`,
        "x-octo-device-id": "scope-reader",
      },
    });
    expect(readLive.status).toBe(200);
    await expect(peerUpdated).resolves.toMatchObject({ type: "activity.updated" });

    await fetch(`${address.url}/v1/context`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ context: "dnd" }),
    });
    const dndPosted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({ title: "dnd-item", body: "dnd-secret", sensitivity: "low" }),
    });
    expect(dndPosted.status).toBe(201);
    const dndId = ((await dndPosted.json()) as { activity: { id: string } }).activity.id;

    const deviceUnread = await fetch(`${address.url}/v1/activities`, {
      headers: {
        Authorization: `Bearer ${reader.token}`,
        "x-octo-device-id": "scope-reader",
      },
    });
    expect(
      ((await deviceUnread.json()) as { activities: Array<{ id: string }> }).activities.map(
        (item) => item.id,
      ),
    ).not.toContain(dndId);

    const ownerList = await fetch(`${address.url}/v1/owner/activities?status=all&limit=50`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const ownerIds = (
      (await ownerList.json()) as { activities: Array<{ id: string }> }
    ).activities.map((item) => item.id);
    expect(ownerIds).toEqual(expect.arrayContaining([liveId, dndId]));

    const observerRead = await fetch(`${address.url}/v1/activities/${dndId}/read`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${observer.token}`,
        "x-octo-device-id": "scope-observer",
      },
    });
    expect(observerRead.status).toBe(403);

    await grantObjects(address.url, "scope-reader", [liveId, dndId]);
    const dndRead = await fetch(`${address.url}/v1/activities/${dndId}/read`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${reader.token}`,
        "x-octo-device-id": "scope-reader",
      },
    });
    expect(dndRead.status).toBe(200);

    const dismissHistory = await fetch(`${address.url}/v1/activities/${liveId}/dismiss`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${reader.token}`,
        "x-octo-device-id": "scope-reader",
      },
    });
    expect(dismissHistory.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 80));
    const peerHistory = await fetch(`${address.url}/v1/activities?scope=history`, {
      headers: {
        Authorization: `Bearer ${peer.token}`,
        "x-octo-device-id": "scope-peer",
      },
    });
    const peerHistoryItem = (
      (await peerHistory.json()) as { activities: Array<{ id: string; status: string }> }
    ).activities.find((item) => item.id === liveId);
    expect(peerHistoryItem?.status).toBe("dismissed");

    await fetch(`${address.url}/v1/devices/scope-reader/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const revoked = await fetch(`${address.url}/v1/activities/${dndId}/dismiss`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${reader.token}`,
        "x-octo-device-id": "scope-reader",
      },
    });
    expect(revoked.status).toBe(401);
    expect(gateway.store.getDevice("scope-reader")?.auth_class).toBe("weak");
  }, 30_000);

  it("CORE S1-07 无路由 REST 动作后 owner 权威收敛且不向无资格设备广播", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-owner-action-readback-"));
    directories.push(directory);
    const config = isolatedConfig(directory);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();
    const actor = await pairDevice(address.url, "action-actor", sockets);
    const peer = await pairDevice(address.url, "action-peer", sockets);
    const observer = await pairDevice(address.url, "action-observer", sockets, undefined, {
      role: "observer",
      scopes: ["activity:view"],
    });

    const contextRes = await fetch(`${address.url}/v1/context`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${ownerToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ context: "dnd" }),
    });
    expect(contextRes.ok).toBe(true);

    const secretBody = "dnd-owner-readback-secret-body";
    const posted = await fetch(`${address.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: "dnd-owner-readback",
        body: secretBody,
        sensitivity: "low",
      }),
    });
    expect(posted.status).toBe(201);
    const created = (await posted.json()) as {
      activity: { id: string };
      routing: { targets: string[] };
    };
    expect(created.routing.targets.some((target) => target.startsWith("device:"))).toBe(false);

    await grantObjects(address.url, "action-actor", [created.activity.id]);
    const actorUpdated = actor.inbox.next("activity.updated", 800);
    const peerUpdated = peer.inbox.next("activity.updated", 800);
    const observerUpdated = observer.inbox.next("activity.updated", 800);
    const readNow = await fetch(`${address.url}/v1/activities/${created.activity.id}/read`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${actor.token}`,
        "x-octo-device-id": "action-actor",
      },
    });
    expect(readNow.status).toBe(200);
    const readWire = JSON.stringify(await readNow.json());
    expect(readWire).toContain(secretBody);
    await Promise.all([actorUpdated, peerUpdated, observerUpdated].map((pending) => expect(pending).rejects.toThrow(/超时/)));

    const ownerDetail = await fetch(`${address.url}/v1/owner/activities/${created.activity.id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(ownerDetail.status).toBe(200);
    const ownerBody = (await ownerDetail.json()) as { activity: { status: string; body: string } };
    expect(ownerBody.activity.status).toBe("read");
    expect(ownerBody.activity.body).toBe(secretBody);

    const observerRead = await fetch(`${address.url}/v1/activities/${created.activity.id}/dismiss`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${observer.token}`,
        "x-octo-device-id": "action-observer",
      },
    });
    expect(observerRead.status).toBe(403);
    expect(
      ((await (await fetch(`${address.url}/v1/owner/activities/${created.activity.id}`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      })).json()) as { activity: { status: string } }).activity.status,
    ).toBe("read");

    const inventoryPath = join(directory, "no-target-devices.yaml");
    let yaml = readFileSync(join(repoRoot, "devices.yaml"), "utf8");
    for (const id of ["web-surface", "mac-notification", "ntfy-mobile", "activity-inbox"]) {
      const pattern = new RegExp(`(- id: ${id}\\n(?:.*\\n)*?    allowlisted: )true`);
      expect(pattern.test(yaml), id).toBe(true);
      yaml = yaml.replace(new RegExp(`(- id: ${id}\\n(?:.*\\n)*?    allowlisted: )true`), "$1false");
    }
    writeFileSync(inventoryPath, yaml);
    chmodSync(inventoryPath, 0o600);
    const emptyDir = mkdtempSync(join(tmpdir(), "octoooo-owner-empty-target-"));
    directories.push(emptyDir);
    const emptyGateway = new Gateway(isolatedConfig(emptyDir, { providerInventoryPath: inventoryPath }));
    gateways.push(emptyGateway);
    const emptyAddress = await emptyGateway.start();
    const emptyActor = await pairDevice(emptyAddress.url, "empty-actor", sockets);
    const emptyPosted = await fetch(`${emptyAddress.url}/v1/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${sourceToken}`,
        "Content-Type": "application/json",
        "Octoooo-Protocol-Version": "1.1.0",
      },
      body: JSON.stringify({
        title: "empty-target-dismiss",
        body: "empty-target-dismiss-body",
        sensitivity: "low",
      }),
    });
    expect(emptyPosted.status).toBe(201);
    const emptyCreated = (await emptyPosted.json()) as {
      activity: { id: string };
      routing: { targets: string[] };
    };
    expect(emptyCreated.routing.targets).toEqual([]);
    await grantObjects(emptyAddress.url, "empty-actor", [emptyCreated.activity.id]);
    const emptyUpdated = emptyActor.inbox.next("activity.updated", 800);
    const dismissed = await fetch(`${emptyAddress.url}/v1/activities/${emptyCreated.activity.id}/dismiss`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${emptyActor.token}`,
        "x-octo-device-id": "empty-actor",
      },
    });
    expect(dismissed.status).toBe(200);
    await expect(emptyUpdated).rejects.toThrow(/超时/);
    const emptyOwner = await fetch(`${emptyAddress.url}/v1/owner/activities/${emptyCreated.activity.id}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(emptyOwner.status).toBe(200);
    expect(((await emptyOwner.json()) as { activity: { status: string; body: string } }).activity).toMatchObject({
      status: "dismissed",
      body: "empty-target-dismiss-body",
    });
  }, 30_000);

  it("CORE S1-09 POST 与 WS 预提交失败均无残留，JSONL 失败经 Gateway 重启补写同 event_id", async () => {
    async function jsonlRestart(via: "ws" | "post") {
      const directory = mkdtempSync(join(tmpdir(), `octoooo-reply-jsonl-${via}-`));
      directories.push(directory);
      const config = isolatedConfig(directory);
      const gateway = new Gateway(config, {
        journalHooks: {
          beforeJsonl: (envelope) => {
            if (envelope.type === "reply.received") throw new Error("injected-jsonl");
          },
        },
      });
      gateways.push(gateway);
      const address = await gateway.start();
      const device = await pairDevice(address.url, `reply-jsonl-${via}`, sockets);
      let eventId = "";
      if (via === "ws") {
        const accepted = device.inbox.next("reply.accepted");
        device.socket.send(JSON.stringify({ type: "reply.submit", text: `jsonl-${via}` }));
        const frame = await accepted;
        eventId = (frame.event as { event_id: string }).event_id;
      } else {
        const posted = await fetch(`${address.url}/v1/replies`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${device.token}`,
            "x-octo-device-id": `reply-jsonl-${via}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text: `jsonl-${via}` }),
        });
        expect(posted.status).toBe(202);
        eventId = ((await posted.json()) as { event: { event_id: string } }).event.event_id;
      }
      expect(gateway.activities.listReplies()).toHaveLength(1);
      expect(gateway.store.listEvents().some((event) => event.event_id === eventId)).toBe(true);
      expect(readFileSync(config.eventLogPath, "utf8")).not.toContain(eventId);
      await gateway.stop();
      const idx = gateways.indexOf(gateway);
      if (idx >= 0) gateways.splice(idx, 1);
      const restarted = new Gateway(config);
      gateways.push(restarted);
      await restarted.start();
      const recovered = parseJsonlRecords(readFileSync(config.eventLogPath, "utf8"));
      expect(recovered.filter((row) => row.event_id === eventId)).toHaveLength(1);
      expect(restarted.store.listEvents().filter((event) => event.event_id === eventId)).toHaveLength(
        1,
      );
    }

    await jsonlRestart("ws");
    await jsonlRestart("post");

    async function precommit(via: "ws" | "post") {
      const directory = mkdtempSync(join(tmpdir(), `octoooo-reply-pre-${via}-`));
      directories.push(directory);
      const config = isolatedConfig(directory);
      const gateway = new Gateway(config);
      gateways.push(gateway);
      const address = await gateway.start();
      const device = await pairDevice(address.url, `reply-pre-${via}`, sockets);
      gateway.store.database.exec(`
        CREATE TRIGGER fail_reply_event_${via} BEFORE INSERT ON events
        WHEN NEW.type = 'reply.received'
        BEGIN
          SELECT RAISE(ABORT, 'injected-precommit');
        END;
      `);
      if (via === "ws") {
        const accepted = device.inbox.next("reply.accepted");
        const error = device.inbox.next("error");
        device.socket.send(JSON.stringify({ type: "reply.submit", text: "should-rollback" }));
        await Promise.race([accepted, error]);
      } else {
        const posted = await fetch(`${address.url}/v1/replies`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${device.token}`,
            "x-octo-device-id": `reply-pre-${via}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text: "should-rollback" }),
        });
        expect(posted.ok).toBe(false);
      }
      expect(gateway.activities.listReplies()).toHaveLength(0);
      expect(
        gateway.store.listEvents().filter((event) => event.type === "reply.received"),
      ).toHaveLength(0);
    }

    await precommit("ws");
    await precommit("post");
  }, 60_000);

  it("CORE S1-09 POST 与 WS 部分 write 后下一 write 抛错，重启恢复合法 JSONL 且 backup/verify 通过", async () => {
    async function jsonlPartialWrite(via: "ws" | "post") {
      const directory = mkdtempSync(join(tmpdir(), `octoooo-reply-partial-${via}-`));
      directories.push(directory);
      chmodSync(directory, 0o700);
      const config = isolatedConfig(directory);
      let failReplyAppend = false;
      let writeCalls = 0;
      const gateway = new Gateway(config, {
        journalHooks: {
          beforeJsonl: (envelope) => {
            failReplyAppend = envelope.type === "reply.received";
            if (failReplyAppend) writeCalls = 0;
          },
          appendWriteSync: (fd, buffer, offset, length) => {
            if (!failReplyAppend) return writeSync(fd, buffer, offset, length);
            writeCalls += 1;
            if (writeCalls === 1) {
              return writeSync(fd, buffer, offset, Math.min(32, Math.max(1, length - 1)));
            }
            enospc();
          },
          // Same leftover as a crash after writeFully's successful short write
          // and before appendPrivateFile's rollback ftruncate: prefix, no trailing newline.
          appendFtruncateSync: (fd, size) => {
            if (!failReplyAppend) {
              ftruncateSync(fd, size);
              return;
            }
            enospc();
          },
        },
      });
      gateways.push(gateway);
      const address = await gateway.start();
      const device = await pairDevice(address.url, `reply-partial-${via}`, sockets);
      const beforeBuf = readFileSync(config.eventLogPath);
      const previousIds = parseJsonlRecords(beforeBuf.toString("utf8"))
        .map((row) => row.event_id)
        .filter((id): id is string => typeof id === "string");
      expect(previousIds.length).toBeGreaterThan(0);
      let eventId = "";
      if (via === "ws") {
        const accepted = device.inbox.next("reply.accepted");
        device.socket.send(JSON.stringify({ type: "reply.submit", text: `partial-${via}` }));
        const frame = await accepted;
        expect(frame).toMatchObject({
          type: "reply.accepted",
          destination: "test-inbox",
          event: { security: { side_effect_allowed: false } },
        });
        eventId = (frame.event as { event_id: string }).event_id;
      } else {
        const posted = await fetch(`${address.url}/v1/replies`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${device.token}`,
            "x-octo-device-id": `reply-partial-${via}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ text: `partial-${via}` }),
        });
        expect(posted.status).toBe(202);
        const body = (await posted.json()) as {
          event: { event_id: string; security: { side_effect_allowed: boolean } };
          destination: string;
        };
        expect(body.destination).toBe("test-inbox");
        expect(body.event.security.side_effect_allowed).toBe(false);
        eventId = body.event.event_id;
      }
      expect(writeCalls).toBeGreaterThanOrEqual(2);
      expect(gateway.activities.listReplies()).toHaveLength(1);
      expect(gateway.store.listEvents().filter((event) => event.event_id === eventId)).toHaveLength(
        1,
      );
      const afterFail = readFileSync(config.eventLogPath);
      expect(afterFail.subarray(0, beforeBuf.length).equals(beforeBuf)).toBe(true);
      expect(afterFail.length).toBeGreaterThan(beforeBuf.length);
      expect(afterFail.at(-1)).not.toBe(0x0a);
      await gateway.stop();
      const idx = gateways.indexOf(gateway);
      if (idx >= 0) gateways.splice(idx, 1);

      const restarted = new Gateway(config);
      gateways.push(restarted);
      await restarted.start();
      const recoveredText = readFileSync(config.eventLogPath, "utf8");
      const recovered = parseJsonlRecords(recoveredText);
      const recoveredIds = recovered
        .map((row) => row.event_id)
        .filter((id): id is string => typeof id === "string");
      for (const id of previousIds) {
        expect(recoveredIds.filter((item) => item === id)).toHaveLength(1);
      }
      expect(recoveredIds.filter((item) => item === eventId)).toHaveLength(1);
      expect(restarted.store.listEvents().filter((event) => event.event_id === eventId)).toHaveLength(
        1,
      );

      await restarted.stop();
      const restartedIdx = gateways.indexOf(restarted);
      if (restartedIdx >= 0) gateways.splice(restartedIdx, 1);
      const again = new Gateway(config);
      gateways.push(again);
      await again.start();
      const againRecords = parseJsonlRecords(readFileSync(config.eventLogPath, "utf8"));
      expect(againRecords.map((row) => row.event_id)).toEqual(recoveredIds);
      expect(againRecords.filter((row) => row.event_id === eventId)).toHaveLength(1);
      await again.stop();
      const againIdx = gateways.indexOf(again);
      if (againIdx >= 0) gateways.splice(againIdx, 1);

      copyFileSync(join(repoRoot, "devices.yaml"), join(directory, "devices.yaml"));
      chmodSync(join(directory, "devices.yaml"), 0o600);
      mkdirSync(join(directory, "docs/contracts"), { recursive: true, mode: 0o700 });
      for (const name of [
        "activity.schema.json",
        "event-envelope.schema.json",
        "provider-inventory.schema.json",
      ]) {
        copyFileSync(join(repoRoot, "docs/contracts", name), join(directory, "docs/contracts", name));
      }
      writeFileSync(join(directory, ".env"), "\n", { mode: 0o600 });
      chmodSync(join(directory, ".env"), 0o600);
      const backupEnv: NodeJS.ProcessEnv = { ...process.env };
      delete backupEnv.DOTENV_CONFIG_PATH;
      for (const key of Object.keys(backupEnv)) {
        if (key.startsWith("OCTO_")) delete backupEnv[key];
      }
      Object.assign(backupEnv, {
        DOTENV_CONFIG_PATH: join(directory, ".env"),
        OCTO_DB_PATH: config.databasePath,
        OCTO_EVENT_LOG: config.eventLogPath,
        OCTO_DEVICES_PATH: join(directory, "devices.yaml"),
        OCTO_BACKUP_DIR: join(directory, "backups"),
        OCTO_BACKUP_KEEP: "14",
      });
      chmodPrivate(config.databasePath);
      for (const suffix of SQLITE_SIDECAR_SUFFIXES) chmodPrivate(`${config.databasePath}${suffix}`);
      chmodPrivate(config.eventLogPath);
      const backupRaw = execFileSync(process.execPath, [join(repoRoot, "scripts/backup.mjs")], {
        cwd: directory,
        env: backupEnv,
        encoding: "utf8",
      });
      const backup = JSON.parse(backupRaw) as { status: string; backup: string; event_records: number };
      expect(backup.status).toBe("verified");
      expect(backup.event_records).toBe(recoveredIds.length);
      const verifyRaw = execFileSync(
        process.execPath,
        [join(repoRoot, "scripts/backup.mjs"), "verify", backup.backup],
        { cwd: directory, env: backupEnv, encoding: "utf8" },
      );
      const verified = JSON.parse(verifyRaw) as { status: string; event_records: number };
      expect(verified.status).toBe("verified");
      expect(verified.event_records).toBe(recoveredIds.length);
    }

    await jsonlPartialWrite("ws");
    await jsonlPartialWrite("post");
  }, 120_000);

  it("CORE S1-01/02 撤销重批后 read/dismiss 不得凭 updated_at 复活旧资格", async () => {
    const archiveRoot = mkdtempSync(join(tmpdir(), "octoooo-legacy-reapprove-archive-"));
    directories.push(archiveRoot);
    const tarPath = join(archiveRoot, "legacy.tar");
    execFileSync("git", ["archive", "--format=tar", `-o${tarPath}`, legacyCommit], {
      cwd: repoRoot,
    });
    execFileSync("tar", ["-xf", tarPath, "-C", archiveRoot]);
    adaptLegacyWindowsFilesystem(archiveRoot,repoRoot);
    const modules = join(archiveRoot, "node_modules");
    if (!existsSync(modules)) symlinkSync(join(repoRoot, "node_modules"), modules);
    const seedEnv: NodeJS.ProcessEnv = { ...process.env };
    delete seedEnv.DOTENV_CONFIG_PATH;
    for (const key of Object.keys(seedEnv)) {
      if (key.startsWith("OCTO_")) delete seedEnv[key];
    }
    const seedOut = execFileSync(
      process.execPath,
      [join(repoRoot, "node_modules/tsx/dist/cli.mjs"), join(repoRoot, "tests/helpers/legacy-1.0-seed.mjs")],
      {
        cwd: archiveRoot,
        encoding: "utf8",
        env: {
          ...seedEnv,
          OCTO_SOURCE_TOKEN: sourceToken,
          OCTO_OWNER_TOKEN: ownerToken,
        },
      },
    );
    const seed = JSON.parse(seedOut) as {
      databasePath: string;
      eventLogPath: string;
      originalToken: string;
      peerToken: string;
      unreadId: string;
      routingEvents: Array<{ event_id: string; sha256: string }>;
    };
    const hashesBefore = new Map(
      seed.routingEvents.map((event) => [event.event_id, event.sha256]),
    );
    const runtime = mkdtempSync(join(tmpdir(), "octoooo-legacy-reapprove-now-"));
    directories.push(runtime);
    chmodSync(runtime, 0o700);
    copyFileSync(seed.databasePath, join(runtime, "state.sqlite"));
    copyFileSync(seed.eventLogPath, join(runtime, "events.jsonl"));
    chmodPrivate(join(runtime, "state.sqlite"));
    chmodPrivate(join(runtime, "events.jsonl"));
    const config = isolatedConfig(runtime);
    const gateway = new Gateway(config);
    gateways.push(gateway);
    const address = await gateway.start();

    await fetch(`${address.url}/v1/devices/legacy-web-original/revoke`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const reapproved = await pairDevice(address.url, "legacy-web-original", sockets);
    const authStart = gateway.store.authorizationStartedAt("legacy-web-original");
    expect(authStart).toEqual(expect.any(String));

    async function idsFor(deviceId: string, token: string, history = false) {
      const query = history ? "?scope=history" : "";
      const response = await fetch(`${address.url}/v1/activities${query}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          "x-octo-device-id": deviceId,
          "Octoooo-Protocol-Version": "1.1.0",
        },
      });
      expect(response.status).toBe(200);
      return ((await response.json()) as { activities: Array<{ id: string }> }).activities.map(
        (item) => item.id,
      );
    }

    expect(await idsFor("legacy-web-original", reapproved.token)).not.toContain(seed.unreadId);
    expect(await idsFor("legacy-web-original", reapproved.token, true)).not.toContain(
      seed.unreadId,
    );

    const socket = new WebSocket(`${address.url.replace("http", "ws")}/ws`);
    sockets.push(socket);
    const inbox = new SocketInbox(socket);
    await inbox.next("hello");
    socket.send(
      JSON.stringify({
        type: "auth",
        device_id: "legacy-web-original",
        token: reapproved.token,
        protocol_version: "1.1.0",
        capabilities: ["device_profile", "presentation_tiers"],
      }),
    );
    await inbox.next("auth.ok");
    const wsSync = await inbox.next("sync");
    expect((wsSync.activities as Array<{ id: string }>).map((item) => item.id)).not.toContain(
      seed.unreadId,
    );

    const dismissed = await fetch(`${address.url}/v1/activities/${seed.unreadId}/dismiss`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${seed.peerToken}`,
        "x-octo-device-id": "legacy-web-peer",
        "Octoooo-Protocol-Version": "1.1.0",
      },
    });
    expect(dismissed.status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(inbox.takeQueued("activity.updated")).toBeUndefined();
    expect(inbox.takeQueued("activity.delivery.updated")).toBeUndefined();

    const originalDelivery = gateway.store
      .getActivity(seed.unreadId)
      ?.deliveries.find((item) => item.surface_id === "legacy-web-original");
    expect(originalDelivery).toBeDefined();
    expect(originalDelivery!.updated_at >= authStart!).toBe(true);
    expect(await idsFor("legacy-web-original", reapproved.token)).not.toContain(seed.unreadId);
    expect(await idsFor("legacy-web-original", reapproved.token, true)).not.toContain(
      seed.unreadId,
    );

    const later = await pairDevice(address.url, "legacy-web-later-reapprove", sockets);
    expect(await idsFor("legacy-web-later-reapprove", later.token, true)).not.toContain(
      seed.unreadId,
    );

    for (const event of gateway.store.listEvents().filter((item) => item.type === "routing.decided")) {
      const previous = hashesBefore.get(event.event_id);
      if (previous !== undefined) {
        expect(createHash("sha256").update(JSON.stringify(event)).digest("hex")).toBe(previous);
      }
    }
  }, 90_000);

  it("CORE S1-05 owner 列表含权威 status 与 failed delivery", async () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-owner-status-"));
    directories.push(directory);
    const callbackSecret = "core-daily-callback-secret-0123";
    const config = isolatedConfig(directory, {
      callback: {
        baseUrl: "http://127.0.0.1:0",
        secret: callbackSecret,
      },
      ntfy: {
        serverUrl: "https://ntfy.sh",
        topic: "core-fail-topic",
        callbackBaseUrl: "http://127.0.0.1:0",
        callbackSecret,
      },
    });
    const gateway = new Gateway(config, {
      fetch: async () => new Response("synthetic-ntfy-fail", { status: 503 }),
    });
    gateways.push(gateway);
    const address = await gateway.start();
    if (config.callback !== null) config.callback.baseUrl = address.url;
    if (config.ntfy !== null) config.ntfy.callbackBaseUrl = address.url;
    const web = await pairDevice(address.url, "owner-status-web", sockets);

    async function setContext(context: "home" | "away" | "dnd") {
      const response = await fetch(`${address.url}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ownerToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context }),
      });
      expect(response.status).toBe(200);
    }

    async function postTitle(title: string) {
      const posted = await fetch(`${address.url}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sourceToken}`,
          "Content-Type": "application/json",
          "Octoooo-Protocol-Version": "1.1.0",
        },
        body: JSON.stringify({ title, body: `${title}-body`, sensitivity: "low" }),
      });
      expect(posted.status).toBe(201);
      return (await posted.json()) as {
        activity: {
          id: string;
          status: string;
          deliveries: Array<{ surface_id: string; status: string }>;
        };
        warnings: string[];
      };
    }

    await setContext("dnd");
    const dnd = await postTitle("owner-list-dnd");
    expect(dnd.activity.deliveries).toEqual([]);

    await setContext("away");
    const failed = await postTitle("owner-list-failed");
    expect(failed.warnings.length).toBeGreaterThan(0);
    expect(failed.activity.deliveries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ surface_id: "ntfy-mobile", status: "failed" }),
      ]),
    );

    await setContext("home");
    const readable = await postTitle("owner-list-read");
    const readNow = await fetch(`${address.url}/v1/activities/${readable.activity.id}/read`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${web.token}`,
        "x-octo-device-id": "owner-status-web",
      },
    });
    expect(readNow.status).toBe(200);
    const closable = await postTitle("owner-list-dismissed");
    const dismissed = await fetch(`${address.url}/v1/activities/${closable.activity.id}/dismiss`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${web.token}`,
        "x-octo-device-id": "owner-status-web",
      },
    });
    expect(dismissed.status).toBe(200);

    const ownerList = await fetch(`${address.url}/v1/owner/activities?status=all&limit=50`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    expect(ownerList.status).toBe(200);
    const listed = (await ownerList.json()) as {
      activities: Array<{
        id: string;
        title: string;
        status: string;
        deliveries: Array<{ surface_id: string; status: string }>;
      }>;
    };
    const byId = new Map(listed.activities.map((item) => [item.id, item]));
    expect(byId.get(dnd.activity.id)?.status).toBe("unread");
    expect(byId.get(dnd.activity.id)?.deliveries ?? []).toEqual([]);
    expect(byId.get(failed.activity.id)?.deliveries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ surface_id: "ntfy-mobile", status: "failed" }),
      ]),
    );
    expect(byId.get(readable.activity.id)?.status).toBe("read");
    expect(byId.get(closable.activity.id)?.status).toBe("dismissed");
  }, 30_000);

  it("CORE S4-03 O1 模板同一 env-file 备份正确对象且 hook 精确卸载", () => {
    const directory = mkdtempSync(join(tmpdir(), "octoooo-o1-template-"));
    directories.push(directory);
    chmodSync(directory, 0o700);
    const inventoryA = join(directory, "inventory-a.yaml");
    const inventoryB = join(directory, "inventory-b.yaml");
    const canonical = readFileSync(join(repoRoot, "devices.yaml"), "utf8");
    writeFileSync(inventoryA, `# CORE-O1-MARKER-A\n${canonical}`, { mode: 0o600 });
    writeFileSync(inventoryB, `# CORE-O1-MARKER-B\n${canonical}`, { mode: 0o600 });
    chmodSync(inventoryA, 0o600);
    chmodSync(inventoryB, 0o600);

    const dataA = join(directory, "data-a");
    const dataB = join(directory, "data-b");
    const logsA = join(directory, "logs-a");
    const logsB = join(directory, "logs-b");
    const backupsA = join(directory, "backups-a");
    const backupsB = join(directory, "backups-b");
    for (const path of [dataA, dataB, logsA, logsB, backupsA, backupsB]) {
      mkdirSync(path, { recursive: true, mode: 0o700 });
      chmodSync(path, 0o700);
    }
    const dbA = join(dataA, "octoooo.sqlite");
    const dbB = join(dataB, "octoooo.sqlite");
    const logA = join(logsA, "events.jsonl");
    const logB = join(logsB, "events.jsonl");
    const storeA = new Store(dbA, undefined, { providerInventoryPath: inventoryA });
    storeA.close();
    const storeB = new Store(dbB, undefined, { providerInventoryPath: inventoryB });
    storeB.close();
    writeFileSync(logA, "", { mode: 0o600 });
    writeFileSync(logB, "", { mode: 0o600 });
    chmodPrivate(dbA);
    chmodPrivate(dbB);
    chmodPrivate(logA);
    chmodPrivate(logB);

    const envA = join(directory, "env-a");
    const envB = join(directory, "env-b");
    const port = String(18000 + (process.pid % 1000));
    const writeEnv = (path: string, inventory: string, db: string, log: string, backup: string) => {
      writeFileSync(
        path,
        [
          `OCTO_SOURCE_TOKEN=${sourceToken}`,
          `OCTO_OWNER_TOKEN=${ownerToken}`,
          "OCTO_HOST=127.0.0.1",
          `OCTO_PORT=${port}`,
          `OCTO_DB_PATH=${db}`,
          `OCTO_EVENT_LOG=${log}`,
          `OCTO_DEVICES_PATH=${inventory}`,
          `OCTO_BACKUP_DIR=${backup}`,
          "OCTO_BACKUP_KEEP=14",
          "",
        ].join("\n"),
        { mode: 0o600 },
      );
      chmodSync(path, 0o600);
    };
    writeEnv(envA, inventoryA, dbA, logA, backupsA);
    writeEnv(envB, inventoryB, dbB, logB, backupsB);

    const isolated: NodeJS.ProcessEnv = { ...process.env };
    delete isolated.DOTENV_CONFIG_PATH;
    for (const key of Object.keys(isolated)) {
      if (key.startsWith("OCTO_")) delete isolated[key];
    }
    isolated.DOTENV_CONFIG_PATH = envA;
    isolated.CI = "true";

    const preflight = spawnSync(
      process.execPath,
      [
        join(repoRoot, "node_modules/tsx/dist/cli.mjs"),
        join(repoRoot, "src/preflight.ts"),
        "--env-file",
        envA,
      ],
      { cwd: repoRoot, env: isolated, encoding: "utf8" },
    );
    expect(preflight.status, preflight.stderr + preflight.stdout).toBe(0);

    const backupCreate = spawnSync(
      process.execPath,
      [join(repoRoot, "scripts/backup.mjs")],
      { cwd: repoRoot, env: isolated, encoding: "utf8" },
    );
    expect(backupCreate.status, backupCreate.stderr + backupCreate.stdout).toBe(0);
    const created = JSON.parse(backupCreate.stdout) as { status: string; backup: string };
    expect(created.status).toBe("verified");
    expect(isAbsolute(created.backup)).toBe(true);
    expect(created.backup.includes(backupsA)).toBe(true);
    expect(created.backup.includes(backupsB)).toBe(false);
    const bundled = readFileSync(join(created.backup, "devices.yaml"), "utf8");
    expect(bundled).toContain("CORE-O1-MARKER-A");
    expect(bundled).not.toContain("CORE-O1-MARKER-B");

    const backupVerify = spawnSync(
      process.execPath,
      [join(repoRoot, "scripts/backup.mjs"), "verify", created.backup],
      { cwd: repoRoot, env: isolated, encoding: "utf8" },
    );
    expect(backupVerify.status, backupVerify.stderr + backupVerify.stdout).toBe(0);
    expect(JSON.parse(backupVerify.stdout)).toMatchObject({
      status: "verified",
      backup: created.backup,
    });

    const hookScript = join(directory, "o1-hook-binding.mjs");
    writeFileSync(
      hookScript,
      `import { readFileSync } from "node:fs";

const PERMISSION_PROMPT_BINDING = {
  type: "command",
  command: "node \\"\${OCTOOOO_ROOT}/examples/claude-code/hooks/permission-prompt.mjs\\"",
  timeout: 10,
  async: true,
};

function hookEquals(hook, expected) {
  return (
    hook !== null &&
    typeof hook === "object" &&
    hook.type === expected.type &&
    hook.command === expected.command &&
    hook.timeout === expected.timeout &&
    hook.async === expected.async
  );
}

function alreadyHasBinding(settings, expected) {
  const items = settings?.hooks?.Notification ?? [];
  return items.some(
    (item) =>
      item?.matcher === "permission_prompt" &&
      Array.isArray(item.hooks) &&
      item.hooks.some((hook) => hookEquals(hook, expected)),
  );
}

function installPermissionPromptHook(settings, expected = PERMISSION_PROMPT_BINDING) {
  const next = structuredClone(settings);
  if (alreadyHasBinding(next, expected)) return { settings: next, added: false };
  if (next.hooks === undefined || next.hooks === null || typeof next.hooks !== "object") {
    next.hooks = {};
  }
  if (!Array.isArray(next.hooks.Notification)) next.hooks.Notification = [];
  let matcher = next.hooks.Notification.find((item) => item?.matcher === "permission_prompt");
  if (matcher === undefined) {
    matcher = { matcher: "permission_prompt", hooks: [] };
    next.hooks.Notification.push(matcher);
  }
  if (!Array.isArray(matcher.hooks)) matcher.hooks = [];
  matcher.hooks.push({ ...expected });
  return { settings: next, added: true };
}

function uninstallPermissionPromptHook(settings, expected = PERMISSION_PROMPT_BINDING, preexisting = false) {
  const next = structuredClone(settings);
  if (preexisting) return { settings: next, removed: false };
  const items = Array.isArray(next.hooks?.Notification) ? next.hooks.Notification : [];
  for (const item of items) {
    if (item?.matcher !== "permission_prompt" || !Array.isArray(item.hooks)) continue;
    item.hooks = item.hooks.filter((hook) => !hookEquals(hook, expected));
  }
  if (next.hooks && Array.isArray(next.hooks.Notification)) {
    next.hooks.Notification = next.hooks.Notification.filter((item) => {
      if (item?.matcher !== "permission_prompt") return true;
      return Array.isArray(item.hooks) && item.hooks.length > 0;
    });
    if (next.hooks.Notification.length === 0) delete next.hooks.Notification;
  }
  return { settings: next, removed: true };
}

const input = JSON.parse(readFileSync(0, "utf8"));
const mode = process.argv[2];
const preexisting = process.argv[3] === "preexisting";
const result =
  mode === "install"
    ? installPermissionPromptHook(input)
    : uninstallPermissionPromptHook(input, PERMISSION_PROMPT_BINDING, preexisting);
process.stdout.write(\`\${JSON.stringify(result)}\\n\`);
`,
      { mode: 0o600 },
    );

    const mixed = {
      hooks: {
        Notification: [
          {
            matcher: "permission_prompt",
            hooks: [
              {
                type: "command",
                command:
                  'node "${OCTOOOO_ROOT}/examples/claude-code/hooks/permission-prompt.mjs"',
                timeout: 10,
                async: true,
              },
              { type: "command", command: "echo keep-sibling", timeout: 5 },
              {
                type: "command",
                command:
                  'node "${OCTOOOO_ROOT}/examples/claude-code/hooks/permission-prompt.mjs-extra"',
                timeout: 10,
                async: true,
              },
            ],
          },
          {
            matcher: "idle_prompt",
            hooks: [{ type: "command", command: "echo idle" }],
          },
        ],
        PreToolUse: [
          { matcher: "*", hooks: [{ type: "command", command: "echo pre" }] },
        ],
      },
    };
    const uninstall = spawnSync(process.execPath, [hookScript, "uninstall"], {
      input: `${JSON.stringify(mixed)}\n`,
      encoding: "utf8",
    });
    expect(uninstall.status, uninstall.stderr + uninstall.stdout).toBe(0);
    const uninstalled = JSON.parse(uninstall.stdout) as {
      settings: typeof mixed;
      removed: boolean;
    };
    expect(uninstalled.removed).toBe(true);
    expect(uninstalled.settings.hooks.Notification).toEqual([
      {
        matcher: "permission_prompt",
        hooks: [
          { type: "command", command: "echo keep-sibling", timeout: 5 },
          {
            type: "command",
            command:
              'node "${OCTOOOO_ROOT}/examples/claude-code/hooks/permission-prompt.mjs-extra"',
            timeout: 10,
            async: true,
          },
        ],
      },
      {
        matcher: "idle_prompt",
        hooks: [{ type: "command", command: "echo idle" }],
      },
    ]);
    expect(uninstalled.settings.hooks.PreToolUse).toEqual(mixed.hooks.PreToolUse);

    const preexistingSettings = structuredClone(mixed);
    const skipInstall = spawnSync(process.execPath, [hookScript, "install"], {
      input: `${JSON.stringify(preexistingSettings)}\n`,
      encoding: "utf8",
    });
    expect(skipInstall.status, skipInstall.stderr + skipInstall.stdout).toBe(0);
    const skipped = JSON.parse(skipInstall.stdout) as { added: boolean; settings: typeof mixed };
    expect(skipped.added).toBe(false);
    expect(skipped.settings).toEqual(preexistingSettings);
    const skipUninstall = spawnSync(
      process.execPath,
      [hookScript, "uninstall", "preexisting"],
      { input: `${JSON.stringify(preexistingSettings)}\n`, encoding: "utf8" },
    );
    expect(skipUninstall.status, skipUninstall.stderr + skipUninstall.stdout).toBe(0);
    expect(JSON.parse(skipUninstall.stdout)).toMatchObject({
      removed: false,
      settings: preexistingSettings,
    });
  }, 60_000);
});

#!/usr/bin/env node
import { isEntrypoint } from "./entrypoint.js";
import { compatibleHookObservation } from "./adapters/compatible-hooks.js";
import { opencodeAttentionObservation } from "./adapters/opencode-attention.js";
import { attentionCapabilities } from "./attention-capabilities.js";

import { randomUUID } from "node:crypto";
import { accessSync, appendFileSync, constants, readFileSync } from "node:fs";
import { hostname } from "node:os";
import { delimiter, join } from "node:path";
import { agentHookObservation } from "./adapters/agent-hooks.js";
import { claudeHookObservation } from "./adapters/claude-observer.js";
import { defaultSessionRoots, parseSessionScanConfig, scanSessions } from "./adapters/session-scan.js";
import { parseQueryGrant, type QueryGrant } from "./authorization.js";
import { ApplicationError } from "./modules/shared/error.js";
import { parseSttConfig } from "./config.js";
import { gatewayOrigin } from "./local-env.js";
import { splitCommandLine } from "./quota.js";
import { redactErrorMessage } from "./redact.js";
import { applyRuntimeEnv } from "./runtime-env.js";
import { sourceInstanceKey, type ObservationInput, type SourceIdentity, type SourceObservation } from "./source-observations.js";
import { composeSurfaceReadGrant } from "./surface-read-grant.js";
import type { UsageFact } from "./usage-facts.js";
import { SttError, describeSttCommand, transcribeWithFallback, wavToPcm } from "./stt.js";
import { contextModes, deviceTargets, type ContextMode, type DeviceTarget } from "./types.js";

interface CliIo {
  out(value: string): void;
  error(value: string): void;
}

type Fetch = typeof fetch;

const defaultIo: CliIo = {
  out: (value) => process.stdout.write(`${value}\n`),
  error: (value) => process.stderr.write(`${value}\n`),
};

function requireEnv(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value.length === 0) {
    throw new Error(`缺少环境变量 ${name}`);
  }
  return value;
}

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
}

function options(args: string[], name: string): string[] {
  return args.flatMap((value, index) => (value === name && args[index + 1] !== undefined ? [args[index + 1]!] : []));
}

type SourceHealthRow = { identity: SourceIdentity; status: string; updated_at: string };

/** owner 诊断：按来源身份汇总健康与各状态任务数，给出可写入 query grant 的来源身份 key；不输出任务标题。 */
export function summarizeSources(observations: SourceObservation[], health: SourceHealthRow[]): Array<Record<string, unknown>> {
  const sources = new Map<string, { source_id: string; instance_id: string; host_id: string; identity_key: string; health: string;
    health_updated_at: string | null; tasks: Record<string, number>; unavailable: number; latest_observed_at: string | null }>();
  const entry = (identity: SourceIdentity) => {
    const key = sourceInstanceKey(identity);
    let item = sources.get(key);
    if (item === undefined) {
      item = { source_id: identity.source_id, instance_id: identity.instance_id, host_id: identity.host_id, identity_key: key,
        health: "unknown", health_updated_at: null, tasks: {}, unavailable: 0, latest_observed_at: null };
      sources.set(key, item);
    }
    return item;
  };
  for (const row of health) {
    const item = entry(row.identity);
    item.health = row.status;
    item.health_updated_at = row.updated_at;
  }
  for (const observation of observations) {
    const item = entry(observation);
    item.tasks[observation.status] = (item.tasks[observation.status] ?? 0) + 1;
    if (observation.availability !== "healthy") item.unavailable += 1;
    if (item.latest_observed_at === null || observation.source_observed_at > item.latest_observed_at) {
      item.latest_observed_at = observation.source_observed_at;
    }
  }
  return [...sources.values()];
}

function executableFound(command: string, env: NodeJS.ProcessEnv): boolean {
  const candidates = (command.includes("/") || command.includes("\\"))
    ? [command]
    : (env.PATH ?? "").split(delimiter).filter(Boolean).map((directory) => join(directory, command));
  return candidates.some((candidate) => {
    try {
      accessSync(candidate, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

/** 本机 STT 诊断：只输出可执行文件名与检查结论，不打印完整命令行或参数。 */
export async function voiceDoctor(args: string[], env: NodeJS.ProcessEnv): Promise<{ ok: boolean; report: Record<string, unknown> }> {
  const config = parseSttConfig(env);
  const described = describeSttCommand(config);
  const command = config.command === null ? undefined : splitCommandLine(config.command)[0];
  const found = command !== undefined && executableFound(command, env);
  const report: Record<string, unknown> = { ...described, executable_found: found };
  let ok = described.configured && described.placeholder && found;
  const wav = option(args, "--wav");
  if (wav !== undefined) {
    const audio = wavToPcm(readFileSync(wav));
    const started = Date.now();
    try {
      const { text, engine, primaryError } = await transcribeWithFallback(config, audio.pcm, { sampleRate: audio.sampleRate, channels: audio.channels });
      report.test = {
        ok: true, ms: Date.now() - started, chars: [...text].length, engine,
        ...(primaryError === null ? {} : { primary_code: primaryError.code }),
        ...(args.includes("--show-text") ? { text } : {}),
      };
    } catch (error) {
      ok = false;
      report.test = {
        ok: false, ms: Date.now() - started, code: error instanceof SttError ? error.code : "stt_failed",
        ...(error instanceof SttError ? { engine: error.engine, ...(error.primaryCode === null ? {} : { primary_code: error.primaryCode }) } : {}),
      };
    }
  }
  return { ok, report };
}

type HookObserve = (identity: SourceIdentity, input: unknown, observedAt: string, eventId: string) => ObservationInput;
const HOOK_ADAPTERS: Record<string, { sourceId: string; observe: HookObserve }> = {
  ...Object.fromEntries(["kimi", "codebuddy", "qoder", "qwen"].map((sourceId) => [`${sourceId}-hook`, { sourceId, observe: compatibleHookObservation }])),
  "kimi-claude-hook": { sourceId: "kimi", observe: compatibleHookObservation },
  "glm-claude-hook": { sourceId: "glm", observe: compatibleHookObservation },
  "opencode-event": { sourceId: "opencode", observe: opencodeAttentionObservation },
  "claude-hook": { sourceId: "claude-code", observe: claudeHookObservation },
  "codex-hook": { sourceId: "codex", observe: (identity, input, at, id) => agentHookObservation("codex", identity, input, at, id) },
  "cursor-hook": { sourceId: "cursor", observe: (identity, input, at, id) => agentHookObservation("cursor", identity, input, at, id) },
  "antigravity-hook": { sourceId: "antigravity", observe: (identity, input, at, id) => agentHookObservation("antigravity", identity, input, at, id) },
};

/** 只记录事件名与顶层字段名，便于核对各工具实际的 hook 输入格式；不写任何字段值。 */
function recordHookDiagnostic(env: NodeJS.ProcessEnv, adapter: string, input: unknown, reason: string): void {
  const path = env.OCTO_OBSERVE_DIAG;
  if (path === undefined || path.length === 0 || !input || typeof input !== "object" || Array.isArray(input)) return;
  const record = input as Record<string, unknown>;
  const rawEvent = typeof record.hook_event_name === "string"
    ? record.hook_event_name
    : typeof record.hookEventName === "string"
      ? record.hookEventName
      : null;
  const event = rawEvent ? rawEvent.slice(0, 64) : null;
  try {
    appendFileSync(path, `${JSON.stringify({ at: new Date().toISOString(), adapter, event, reason, keys: Object.keys(record).slice(0, 40) })}\n`, { mode: 0o600 });
  } catch {
    // 诊断写入失败不影响 hook
  }
}

const MAX_HOOK_INPUT_BYTES = 1024 * 1024;

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > MAX_HOOK_INPUT_BYTES) throw new Error("hook 输入超过 1 MiB");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const DEFAULT_TITLE_LIMIT = 40;
const DEFAULT_TITLE_END = /[.?!。？！\r\n]/u;
const DEFAULT_EMPTY_TITLE = "Anyvia 消息";

export function defaultSendTitle(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return DEFAULT_EMPTY_TITLE;
  }
  const end = trimmed.search(DEFAULT_TITLE_END);
  const boundary = end < 0 ? undefined : trimmed[end];
  const excerpt =
    end < 0
      ? trimmed
      : boundary === "\n" || boundary === "\r"
        ? trimmed.slice(0, end)
        : trimmed.slice(0, end + 1);
  const points = Array.from(excerpt);
  if (points.length === 0) {
    return DEFAULT_EMPTY_TITLE;
  }
  return points.length <= DEFAULT_TITLE_LIMIT
    ? points.join("")
    : `${points.slice(0, DEFAULT_TITLE_LIMIT).join("")}…`;
}

function liveSurfaceGrantEffects(mode: string): string[] {
  return [
    "完整替换 grant，不是追加；设备会话会失效并需要重新认证。",
    "实时授权写入当前来源身份 key、用量 key 与事项来源，并包括历史；锁屏任务、用量页与语音查询共用这一份。",
    "不授予 reply:create；助手语音查询不依赖回发。",
    ...(mode === "legacy" ? [
      "该设备当前是 legacy 路由授权：替换后只能看到 grant 列出的事项来源、任务与用量。",
    ] : []),
  ];
}

async function composeLiveSurfaceGrant(
  fetchImpl: Fetch,
  baseUrl: string,
  headers: { Authorization: string },
): Promise<QueryGrant> {
  const sources = await requestJson(fetchImpl, `${baseUrl}/v2/owner/source-observations`, { headers }) as {
    observations?: SourceObservation[];
    health?: SourceHealthRow[];
  };
  const usage = await requestJson(fetchImpl, `${baseUrl}/v2/owner/usage`, { headers }) as {
    facts?: Array<Pick<UsageFact, "provider" | "account" | "window" | "metric">>;
  };
  const sourceIds: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page += 1) {
    const query = cursor === null ? "limit=100" : `limit=100&cursor=${encodeURIComponent(cursor)}`;
    const batch = await requestJson(fetchImpl, `${baseUrl}/v1/owner/activities?${query}`, { headers }) as {
      activities?: Array<{ source?: { id?: string } }>;
      next_cursor?: string | null;
    };
    for (const activity of batch.activities ?? []) {
      if (typeof activity.source?.id === "string") sourceIds.push(activity.source.id);
    }
    cursor = batch.next_cursor ?? null;
    if (cursor === null) break;
  }
  const grant = composeSurfaceReadGrant({
    observations: sources.observations ?? [],
    identities: (sources.health ?? []).map((row) => row.identity),
    usageFacts: usage.facts ?? [],
    sourceIds,
  });
  if (grant.source_keys.length === 0) {
    throw new Error("当前没有可写入的来源身份或用量 key，不能把设备切到空的 explicit grant");
  }
  if ((usage.facts ?? []).length === 0) {
    throw new Error("当前没有用量采样；切到 explicit 后用量会消失，先确认用量投影再授权");
  }
  return grant;
}

async function requestJson(
  fetchImpl: Fetch,
  url: string,
  init: RequestInit,
): Promise<unknown> {
  const response = await fetchImpl(url, init);
  const value = (await response.json()) as unknown;
  if (!response.ok) {
    const message =
      typeof value === "object" &&
      value !== null &&
      "error" in value &&
      typeof value.error === "string"
        ? value.error
        : `HTTP ${response.status}`;
    throw new Error(message);
  }
  return value;
}

export async function runCli(
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  io: CliIo = defaultIo,
  fetchImpl: Fetch = fetch,
  readInput: () => Promise<string> = readStdin,
): Promise<number> {
  try {
    const command = args[0];
    if (command && ["mcp-profile-create","mcp-login","mcp-status","mcp-logout","mcp-cleanup"].includes(command)) {
      const {credentialCli}=await import("./adapters/mcp-client-cli.js");
      await credentialCli(args,{write:value=>io.out(value)}); return 0;
    }
    if (command === "mcp-stdio") {
      if (args.length !== 1) throw new Error("用法: octo mcp-stdio；通过 ANYVIA_MCP_CREDENTIAL_REF 指定本机受保护配置；旧ACCESS_TOKEN仅短期兼容");
      const {runMcpStdio} = await import("./adapters/mcp-stdio.js");
      await runMcpStdio(env); return 0;
    }
    const baseUrl = gatewayOrigin(env);

    if (command === "send") {
      const text = args[1];
      if (text === undefined || text.length === 0) {
        throw new Error('用法: octo send "text" [--title "title"]');
      }
      const title = option(args, "--title") ?? defaultSendTitle(text);
      const value = await requestJson(fetchImpl, `${baseUrl}/v1/events`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_SOURCE_TOKEN")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title, body: text }),
      });
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "pair" && args[1] === "approve") {
      const code = args[2];
      const target = option(args, "--target");
      if (
        code === undefined ||
        !/^[0-9]{6}$/.test(code) ||
        target === undefined ||
        !deviceTargets.includes(target as DeviceTarget)
      ) {
        throw new Error(
          "用法: octo pair approve <code> --target web-surface|mac-notification [--role surface] [--preset weak-display | --scopes activity:view,activity:read,reply:create,quota:view]",
        );
      }
      const role = option(args, "--role") ?? "surface";
      const preset = option(args, "--preset");
      const explicitScopes = option(args, "--scopes");
      if (preset !== undefined && explicitScopes !== undefined) {
        throw new Error("pair approve 不能同时使用 --preset 与 --scopes");
      }
      const presets: Record<string, string> = {
        "weak-display": "activity:view,activity:read,quota:view",
      };
      if (preset !== undefined && presets[preset] === undefined) {
        throw new Error("未知 --preset；智慧屏用 weak-display");
      }
      const scopes = (explicitScopes ?? presets[preset ?? ""] ?? "activity:view,activity:read,reply:create,quota:view").split(",");
      const ownerToken = requireEnv(env, "OCTO_OWNER_TOKEN");
      const value = await requestJson(
        fetchImpl,
        `${baseUrl}/v1/pairings/${code}/approve`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ role, scopes, target }),
        },
      );
      if (preset !== "weak-display" || typeof value !== "object" || value === null || !("device_id" in value) || typeof value.device_id !== "string") {
        io.out(JSON.stringify(value, null, 2));
        return 0;
      }
      const deviceId = value.device_id;
      const headers = { Authorization: `Bearer ${ownerToken}` };
      const grantUrl = `${baseUrl}/v1/owner/devices/${deviceId}/query-grant`;
      const current = await requestJson(fetchImpl, grantUrl, { headers }) as { authorization: { mode: string; grant: QueryGrant } };
      const planned = await composeLiveSurfaceGrant(fetchImpl, baseUrl, headers);
      const result = await requestJson(fetchImpl, grantUrl, {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(planned),
      });
      io.out(JSON.stringify({
        ...value,
        grant: {
          device_id: deviceId,
          current: current.authorization,
          planned,
          applied: true,
          result,
          effects: liveSurfaceGrantEffects(current.authorization.mode),
        },
      }, null, 2));
      return 0;
    }

    if (command === "devices" && args[1] === "list") {
      const value = await requestJson(fetchImpl, `${baseUrl}/v1/devices`, {
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
        },
      });
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "devices" && args[1] === "revoke") {
      const deviceId = args[2];
      if (deviceId === undefined || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(deviceId)) {
        throw new Error("用法: octo devices revoke <device-id>");
      }
      const value = await requestJson(
        fetchImpl,
        `${baseUrl}/v1/devices/${deviceId}/revoke`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
            "Content-Type": "application/json",
          },
          body: "{}",
        },
      );
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "devices" && args[1] === "rotate") {
      const deviceId = args[2];
      if (deviceId === undefined || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(deviceId)) {
        throw new Error("用法: octo devices rotate <device-id>");
      }
      const value = await requestJson(
        fetchImpl,
        `${baseUrl}/v1/devices/${deviceId}/rotate`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
            "Content-Type": "application/json",
          },
          body: "{}",
        },
      );
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "inbox") {
      const value = await requestJson(fetchImpl, `${baseUrl}/v1/test-inbox`, {
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
        },
      });
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "context") {
      const requested = args[1];
      if (requested === undefined) {
        const value = await requestJson(fetchImpl, `${baseUrl}/v1/context`, {
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
          },
        });
        io.out(JSON.stringify(value, null, 2));
        return 0;
      }
      if (!contextModes.includes(requested as ContextMode)) {
        throw new Error("用法: octo context [home|away|dnd]");
      }
      const value = await requestJson(fetchImpl, `${baseUrl}/v1/context`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ context: requested }),
      });
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "why") {
      const activityId = args[1];
      if (
        activityId === undefined ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          activityId,
        )
      ) {
        throw new Error("用法: octo why <activity-id>");
      }
      const value = await requestJson(
        fetchImpl,
        `${baseUrl}/v1/activities/${activityId}/why`,
        {
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
          },
        },
      );
      if (
        typeof value !== "object" ||
        value === null ||
        !("targets" in value) ||
        !("reasons" in value) ||
        !Array.isArray(value.targets) ||
        !Array.isArray(value.reasons)
      ) {
        throw new Error("why 响应格式无效");
      }
      io.out(
        [
          `Activity ${activityId}`,
          `目标：${value.targets.join("、") || "无"}`,
          ...value.reasons.map((reason) => `- ${String(reason)}`),
        ].join("\n"),
      );
      return 0;
    }

    if (command === "voice" && args[1] === "doctor") {
      const { ok, report } = await voiceDoctor(args.slice(2), env);
      io.out(JSON.stringify(report, null, 2));
      return ok ? 0 : 1;
    }

    if (command === "observe" && args[1] === "sessions") {
      const scan = parseSessionScanConfig(env, hostname());
      const observations = scanSessions({
        identity: { instance_id: scan.instanceId, host_id: scan.hostId },
        roots: defaultSessionRoots(scan.home),
        historyMs: scan.historyMs,
      });
      let posted = 0;
      for (const observation of observations) {
        await requestJson(fetchImpl, `${baseUrl}/v2/source-observations`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${requireEnv(env, "OCTO_SOURCE_TOKEN")}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(observation),
          signal: AbortSignal.timeout(5_000),
        });
        posted += 1;
      }
      io.out(JSON.stringify({ scanned: observations.length, posted, host_id: scan.hostId, instance_id: scan.instanceId }, null, 2));
      return 0;
    }

    if (command === "observe" && args[1] === "capabilities") {
      io.out(JSON.stringify({ sources: attentionCapabilities }));
      return 0;
    }
    const hookName = command === "observe" ? args[1] ?? "" : "";
    const hookAdapter = Object.hasOwn(HOOK_ADAPTERS, hookName) ? HOOK_ADAPTERS[hookName] : undefined;
    if (hookAdapter !== undefined) {
      // 作为 Claude Code / Codex / Cursor hook 运行：stdout 保持为空（部分 hook 的 stdout 会进入会话上下文），
      // 只上报会话状态，不读取 transcript、prompt 或工具参数。
      const instance = option(args, "--instance") ?? env.OCTO_OBSERVE_INSTANCE ?? "default";
      const host = (env.OCTO_OBSERVE_HOST ?? hostname()).replace(/[^A-Za-z0-9_.:-]/gu, "-").slice(0, 64) || "host";
      let observation;
      try {
        const input = JSON.parse(await readInput()) as unknown;
        try {
          observation = hookAdapter.observe(
            { source_id: hookAdapter.sourceId, instance_id: instance, host_id: host },
            input,
            new Date().toISOString(),
            randomUUID(),
          );
        } catch (error) {
          if (error instanceof ApplicationError) recordHookDiagnostic(env, hookName, input, error.message);
          throw error;
        }
      } catch (error) {
        if (error instanceof ApplicationError && error.message.endsWith("事件不受支持")) return 0;
        throw error;
      }
      await requestJson(fetchImpl, `${baseUrl}/v2/source-observations`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_SOURCE_TOKEN")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(observation),
        signal: AbortSignal.timeout(3_000),
      });
      return 0;
    }

    if (command === "sources" && args[1] === "list") {
      const value = await requestJson(fetchImpl, `${baseUrl}/v2/owner/source-observations`, {
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
        },
      }) as { observations: SourceObservation[]; health: SourceHealthRow[] };
      io.out(JSON.stringify({ sources: summarizeSources(value.observations, value.health) }, null, 2));
      return 0;
    }

    if (command === "devices" && args[1] === "query-grant") {
      const deviceId = args[2];
      if (deviceId === undefined || !/^[a-z0-9][a-z0-9-]{1,62}$/.test(deviceId)) {
        throw new Error("用法: octo devices query-grant <device-id> [--live | --source-key k]... [--source-id s]... [--activity-id a]... [--include-history] [--apply]");
      }
      const url = `${baseUrl}/v1/owner/devices/${deviceId}/query-grant`;
      const headers = { Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}` };
      const current = await requestJson(fetchImpl, url, { headers }) as { authorization: { mode: string; grant: QueryGrant } };
      const apply = args.includes("--apply");
      const live = args.includes("--live");
      const lists = { source_ids: options(args, "--source-id"), activity_ids: options(args, "--activity-id"), source_keys: options(args, "--source-key") };
      if (live && (args.includes("--include-history") || Object.values(lists).some((list) => list.length > 0))) {
        throw new Error("query-grant --live 不能同时指定 --source-key / --source-id / --activity-id / --include-history");
      }
      if (!apply && !live && Object.values(lists).every((list) => list.length === 0)) {
        io.out(JSON.stringify(current, null, 2));
        return 0;
      }
      // 不带 --apply 只预览；grant 是完整替换，legacy 设备替换后只看到列出的事项来源与事项
      const planned = live
        ? await composeLiveSurfaceGrant(fetchImpl, baseUrl, headers)
        : parseQueryGrant({ ...lists, include_history: args.includes("--include-history") });
      const preview = {
        device_id: deviceId,
        current: current.authorization,
        planned,
        effects: live ? liveSurfaceGrantEffects(current.authorization.mode) : [
          "完整替换 grant，不是追加；设备会话会失效并需要重新认证。",
          ...(current.authorization.mode === "legacy" ? [
            "该设备当前是 legacy 路由授权：替换后只能看到 grant 列出的事项来源与事项。",
            "legacy 设备的用量不按 key 过滤；替换后用量也只显示 grant 中的用量 key（provider/account/window/metric），需一并写入 --source-key。",
          ] : []),
        ],
      };
      if (!apply) {
        io.out(JSON.stringify({ ...preview, applied: false }, null, 2));
        return 0;
      }
      const value = await requestJson(fetchImpl, url, {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(planned),
      });
      io.out(JSON.stringify({ ...preview, applied: true, result: value }, null, 2));
      return 0;
    }

    if (command === "voice" && args[1] === "status") {
      const value = await requestJson(fetchImpl, `${baseUrl}/v1/assistant/status`, {
        headers: {
          Authorization: `Bearer ${requireEnv(env, "OCTO_OWNER_TOKEN")}`,
        },
      });
      io.out(JSON.stringify(value, null, 2));
      return 0;
    }

    if (command === "agent-projects") {
      const ownerToken = requireEnv(env, "OCTO_OWNER_TOKEN");
      const auth = { Authorization: `Bearer ${ownerToken}` };
      const jsonHeaders = { ...auth, "Content-Type": "application/json" };
      const sub = args[1];
      if (sub === "help" || sub === undefined) {
        io.out([
          "隔离启用草稿（不要对生产项目或用户现有 Desktop/CLI 实例执行）：",
          "1. 独立目录启动: codex app-server --listen ws://127.0.0.1:<专用端口>",
          "2. 登记: octo agent-projects register --name <名> --cwd <绝对路径> --endpoint ws://127.0.0.1:<端口> --exclusive",
          "3. 授权设备: octo agent-projects grant --device <id> --project <id> --days 7 [--steer]",
          "4. 精确续问: octo agent-projects adopt --project <id> --native-id <thread> --source-key <任务key> --title <标题>",
          "5. 未知派发: octo agent-projects unknown ；核对 octo agent-projects reconcile --message <id> --action inspect|apply|bind|abandon [--native-id]",
          "6. 撤销: octo agent-projects revoke --device <id> --project <id>",
          "停止时结束该 listen 进程即可；撤权不能撤回已交给原生的执行。apply 只接受原生已证明的轮次，abandon 不会重发或另建替代会话。",
        ].join("\n"));
        return 0;
      }
      if (sub === "list") {
        io.out(JSON.stringify(await requestJson(fetchImpl, `${baseUrl}/v2/agent-control/projects`, { headers: auth }), null, 2));
        return 0;
      }
      if (sub === "unknown") {
        io.out(JSON.stringify(await requestJson(fetchImpl, `${baseUrl}/v2/agent-control/unknown`, { headers: auth }), null, 2));
        return 0;
      }
      if (sub === "register") {
        const name = option(args, "--name"), cwd = option(args, "--cwd"), endpoint = option(args, "--endpoint");
        if (!name || !cwd || !endpoint || !args.includes("--exclusive")) throw new Error("用法: octo agent-projects register --name <名> --cwd <路径> --endpoint ws://127.0.0.1:<端口> --exclusive");
        io.out(JSON.stringify(await requestJson(fetchImpl, `${baseUrl}/v2/agent-control/projects`, {
          method: "POST", headers: jsonHeaders, body: JSON.stringify({ name, cwd, endpoint, exclusive_runtime: true }),
        }), null, 2));
        return 0;
      }
      if (sub === "grant" || sub === "revoke") {
        const device = option(args, "--device"), project = option(args, "--project");
        if (!device || !project) throw new Error(`用法: octo agent-projects ${sub} --device <id> --project <id>${sub === "grant" ? " --days 7 [--steer]" : ""}`);
        const days = Number(option(args, "--days") ?? "7");
        const body = sub === "revoke"
          ? { device_id: device, project_id: project, revoke: true }
          : { device_id: device, project_id: project, steer: args.includes("--steer"), expires_at: Date.now() + days * 86400000 };
        io.out(JSON.stringify(await requestJson(fetchImpl, `${baseUrl}/v2/agent-control/grants`, {
          method: "POST", headers: jsonHeaders, body: JSON.stringify(body),
        }), null, 2));
        return 0;
      }
      if (sub === "adopt") {
        const project = option(args, "--project"), native = option(args, "--native-id"), source = option(args, "--source-key"), title = option(args, "--title");
        if (!project || !native || !source || !title) throw new Error("用法: octo agent-projects adopt --project <id> --native-id <thread> --source-key <key> --title <标题>");
        io.out(JSON.stringify(await requestJson(fetchImpl, `${baseUrl}/v2/agent-control/adopt`, {
          method: "POST", headers: jsonHeaders, body: JSON.stringify({ project_id: project, native_id: native, source_key: source, title }),
        }), null, 2));
        return 0;
      }
      if (sub === "reconcile") {
        const message = option(args, "--message"), action = option(args, "--action"), native = option(args, "--native-id");
        if (!message || !action) throw new Error("用法: octo agent-projects reconcile --message <id> --action inspect|apply|bind|abandon [--native-id]");
        io.out(JSON.stringify(await requestJson(fetchImpl, `${baseUrl}/v2/agent-control/reconcile`, {
          method: "POST", headers: jsonHeaders, body: JSON.stringify({ message_id: message, action, ...(native === undefined ? {} : { native_id: native }) }),
        }), null, 2));
        return 0;
      }
      throw new Error("用法: octo agent-projects help|list|register|grant|revoke|adopt|unknown|reconcile");
    }

    throw new Error(
      "命令: octo send | octo pair approve | octo devices list | octo devices revoke | octo devices rotate | octo devices query-grant <id> [--live] [--apply] | octo inbox | octo context | octo why | octo voice doctor [--wav 文件] | octo voice status | octo agent-projects help | octo sources list | octo observe sessions | octo observe capabilities | octo observe <adapter> [--instance id]",
    );
  } catch (error) {
    io.error(redactErrorMessage(error, "未知 CLI 错误"));
    return 1;
  }
}

async function main(): Promise<void> {
  if (!["mcp-stdio","mcp-profile-create","mcp-login","mcp-status","mcp-logout","mcp-cleanup"].includes(process.argv[2] ?? "")) applyRuntimeEnv();
  process.exitCode = await runCli(process.argv.slice(2));
}

if (
  process.argv[1] !== undefined &&
  isEntrypoint(import.meta.url)
) {
  void main().catch((error: unknown) => {
    defaultIo.error(redactErrorMessage(error, "未知 CLI 错误"));
    process.exitCode = 1;
  });
}

import {parseSaydoModelConfiguration,type SaydoModelConfiguration} from './gateway/personal-saydo-model-config.js';
import {productWebhookDnsMode, type ProductWebhookDnsMode} from './adapters/product-webhook-dns.js';
import {settingInteger} from './settings-registry.js';
import type { DesktopTls } from "./desktop-tls.js";
import {parseBackupConfiguration} from './backup-cloud/config.js';
import type {BackupConfiguration} from './backup-cloud/types.js';
import {parseMacOpenClawProfile} from './gateway/personal-openclaw-macos.js';
import type {OpenClawMacConfiguration} from './adapters/openclaw-macos-scope.js';
import {parseMacClaudeProfile,parseMacOpenCodeProfile} from './gateway/personal-macos-native.js';
import type {MacClaudeConfiguration} from './adapters/claude-macos-scope.js';
import type {MacOpenCodeConfiguration} from './adapters/opencode-macos-scope.js';
import {parseLinuxOpenClawProfile} from './gateway/personal-openclaw-linux.js';
import type {OpenClawLinuxConfiguration} from './adapters/openclaw-linux-scope.js';
import {parseControlledLinuxConfiguration,type ControlledLinuxConfiguration} from "./gateway/controlled-host/controlled-linux-config.js";
import {parseLinuxOpenCodeProfile} from './gateway/personal-opencode-linux.js';
import type {LinuxOpenCodeConfiguration} from './adapters/opencode-linux-scope.js';
import {parseOpenClawConnectionProfile,type OpenClawConnectionProfile} from "./gateway/personal-openclaw-config.js";
import {parseOwnedOpenCodeProfile,type OwnedOpenCodeProfile} from "./gateway/personal-opencode-config.js";
import {parseOwnedClaudeProfiles,type OwnedClaudeProfile} from "./gateway/personal-claude-config.js";
import {parseOwnedAcpProfiles,type OwnedAcpProfile} from "./gateway/personal-acp-config.js";
import {parseOwnedCodexConnections} from "./gateway/personal-connections-config.js";
import type {OwnedCodexConnectionConfiguration} from "./modules/shared/connection-runtime-config.js";
import {canonicalMcpUrl} from "./modules/shared/mcp-oauth-url.js";
import type {McpIdentityConfiguration} from "./adapters/sqlite/mcp-identity-types.js";
import { sourceDeliveryConfigFile, type SourceDeliveryConfig } from "./adapters/source-delivery/config.js";
import { ExternalConnectors } from "./adapters/external-connectors.js";
import { ExternalSources } from "./adapters/external-sources.js";
import { parseFeishuConfig, type FeishuConfig } from "./channels/feishu/protocol.js";
import { parseConsumptionConfig, type ConsumptionConfig } from "./consumption/config.js";
import { deviceIngressConfig, type DeviceIngressConfig } from './device-ingress.js';
import { nativePushConfig, type NativePushConfig } from "./native-push.js";
import { hostname } from "node:os";
import { resolve } from "node:path";
import { parseSessionScanConfig, type SessionScanConfig } from "./adapters/session-scan.js";
import {
  canonicalListenHost,
  effectiveListenHost,
  effectiveListenPort,
  gatewayOrigin,
  isCanonicalLoopbackHost,
} from "./endpoint.js";
import { assertPersistentPathCollisions } from "./private-fs.js";
import { assertDistinctSecrets, assertStrongSecret } from "./security.js";
import type { NtfyConfig } from "./adapters/ntfy.js";
import type { AssistantLlmConfig } from "./assistant-llm.js";

export interface GatewayConfig {
  personalExecutionHome?:string;
  desktopTls?: DesktopTls | undefined;
  personalSaydoModel?:SaydoModelConfiguration|undefined;
  personalBackup?:BackupConfiguration|undefined;
  personalBackupRuntime?:{envFile:string;resourcesRoot:string;configFile?:string};
  personalMacClaude?:MacClaudeConfiguration|undefined;
  personalMacOpenCode?:MacOpenCodeConfiguration|undefined;
  personalLinuxOpenCode?:LinuxOpenCodeConfiguration|undefined;
  personalAcpProfiles?:OwnedAcpProfile[];
  personalOpenCode?:OwnedOpenCodeProfile|undefined;
  personalOpenClaw?:OpenClawConnectionProfile|undefined;
  personalLinuxOpenClaw?:OpenClawLinuxConfiguration|undefined;
  personalMacOpenClaw?:OpenClawMacConfiguration|undefined;
  personalClaudeProfiles?:OwnedClaudeProfile[];
  personalConnections?:OwnedCodexConnectionConfiguration|undefined;
  personalControlledCodex?:ControlledLinuxConfiguration|undefined;
  personalMcp?:McpIdentityConfiguration|undefined;
  productWebhookDns?:ProductWebhookDnsMode;
  sourceDeliveries?: SourceDeliveryConfig | undefined;
  externalConnectors?: ExternalConnectors | undefined;
  externalSources?: ExternalSources | undefined;
  feishu?: FeishuConfig;
  feishuError?: string;
  serveWeb?: boolean;
  webRoot?: string;
  allowedOrigins?: string[];
  host: string;
  port: number;
  databasePath: string;
  upgradeMaintenance?: { home: string; operationId: string };
  eventLogPath: string;
  providerInventoryPath: string;
  sourceToken: string;
  ownerToken: string;
  personalLocalUnlock?: boolean;
  personalWebAuthn?: {origin:string;rpId:string}|undefined;
  pairingTtlMs: number;
  maxBodyBytes: number;
  callback: CallbackConfig | null;
  ntfy: NtfyConfig | null;
  nativePush?: NativePushConfig;
  deviceIngress?: DeviceIngressConfig;
  quota?: QuotaConfig;
  consumption?: ConsumptionConfig;
  sessionScan?: SessionScanConfig;
  stt?: SttConfig;
  assistantLlm?: AssistantLlmConfig | null;
}

import type { QuotaConfig } from "./modules/usage/ports/quota.js";
export type { QuotaConfig } from "./modules/usage/ports/quota.js";

const QUOTA_DEFAULT_INTERVAL_MS = 300_000;
const QUOTA_MIN_INTERVAL_MS = 60_000;
const QUOTA_DEFAULT_TIMEOUT_MS = 90_000;
const QUOTA_MIN_STALE_MS = 900_000;

function parsePositiveMs(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim().length === 0) return fallback;
  if (!/^[0-9]+$/.test(raw.trim())) {
    throw new Error(`${name} 无效`);
  }
  return Number.parseInt(raw.trim(), 10);
}

export function parseQuotaConfig(env: NodeJS.ProcessEnv): QuotaConfig {
  const rawCommand = env.OCTO_QUOTA_COMMAND;
  const command =
    rawCommand !== undefined && rawCommand.trim().length > 0 ? rawCommand : null;
  const intervalMs = Math.max(
    QUOTA_MIN_INTERVAL_MS,
    parsePositiveMs(env, "OCTO_QUOTA_INTERVAL_MS", QUOTA_DEFAULT_INTERVAL_MS),
  );
  const timeoutMs = parsePositiveMs(
    env,
    "OCTO_QUOTA_TIMEOUT_MS",
    QUOTA_DEFAULT_TIMEOUT_MS,
  );
  const staleMs = parsePositiveMs(
    env,
    "OCTO_QUOTA_STALE_MS",
    Math.max(3 * intervalMs, QUOTA_MIN_STALE_MS),
  );
  const claudeUsageFile = env.OCTO_CLAUDE_USAGE_FILE?.trim();
  return {
    command,
    intervalMs,
    timeoutMs,
    staleMs,
    official: env.OCTO_QUOTA_OFFICIAL !== "0",
    claudeUsageFile: claudeUsageFile ? claudeUsageFile : null,
  };
}

export interface SttConfig {
  command: string | null;
  /** 主命令失败或超时后改用的命令（如本机 whisper），同样必须含 {wav}。 */
  fallbackCommand?: string | null;
  timeoutMs: number;
}

const STT_DEFAULT_TIMEOUT_MS = 60_000;

export function parseSttConfig(env: NodeJS.ProcessEnv): SttConfig {
  const rawCommand = env.OCTO_STT_COMMAND;
  const command =
    rawCommand !== undefined && rawCommand.trim().length > 0 ? rawCommand : null;
  const rawFallback = env.OCTO_STT_FALLBACK_COMMAND;
  const fallbackCommand =
    rawFallback !== undefined && rawFallback.trim().length > 0 ? rawFallback : null;
  const timeoutMs = parsePositiveMs(
    env,
    "OCTO_STT_TIMEOUT_MS",
    STT_DEFAULT_TIMEOUT_MS,
  );
  return { command, fallbackCommand, timeoutMs };
}

/** 可选意图模型（OpenAI 兼容接口）；未配置 key 时返回 null，助手只用确定性规则。 */
export function parseAssistantLlmConfig(env: NodeJS.ProcessEnv): AssistantLlmConfig | null {
  const apiKey = env.OCTO_ASSISTANT_LLM_API_KEY?.trim();
  if (apiKey === undefined || apiKey.length === 0) return null;
  const baseUrl = parseHttpsOrLoopbackUrl(env.OCTO_ASSISTANT_LLM_BASE_URL ?? "https://api.deepseek.com", "OCTO_ASSISTANT_LLM_BASE_URL")
    .toString().replace(/\/+$/u, "");
  const model = env.OCTO_ASSISTANT_LLM_MODEL?.trim();
  return {
    baseUrl,
    model: model === undefined || model.length === 0 ? "deepseek-flash" : model,
    apiKey,
    timeoutMs: parsePositiveMs(env, "OCTO_ASSISTANT_LLM_TIMEOUT_MS", 2500),
  };
}

export interface CallbackConfig {
  baseUrl: string;
  secret: string;
}

function optionalCallbackConfig(env: NodeJS.ProcessEnv): CallbackConfig | null {
  const callbackBaseUrl = env.OCTO_CALLBACK_BASE_URL;
  const callbackSecret = env.OCTO_CALLBACK_SECRET;
  const configured = [callbackBaseUrl, callbackSecret].filter(
    (value) => value !== undefined,
  ).length;
  if (configured === 0) return null;
  if (configured !== 2 || callbackBaseUrl === undefined) {
    throw new Error(
      "回调须同时设置 OCTO_CALLBACK_BASE_URL 与 OCTO_CALLBACK_SECRET",
    );
  }
  return {
    baseUrl: parseHttpsOrLoopbackUrl(callbackBaseUrl, "OCTO_CALLBACK_BASE_URL").toString(),
    secret: assertStrongSecret("OCTO_CALLBACK_SECRET", callbackSecret),
  };
}

export function assertCallbackBaseUrl(value: string): void {
  parseHttpsOrLoopbackUrl(value, "OCTO_CALLBACK_BASE_URL");
}

export function ntfyConfigRequested(env: NodeJS.ProcessEnv): boolean {
  return (
    env.OCTO_NTFY_TOPIC !== undefined ||
    env.OCTO_NTFY_SERVER !== undefined ||
    env.OCTO_NTFY_TOKEN !== undefined
  );
}

function assertNtfyAccessToken(value: string): string {
  if (value.trim().length === 0) {
    throw new Error("OCTO_NTFY_TOKEN 无效");
  }
  return value;
}

function parseNtfyPriority(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (!/^[1-5]$/.test(value)) {
    throw new Error("OCTO_NTFY_PRIORITY 无效");
  }
  return Number.parseInt(value, 10);
}

function optionalNtfyConfig(
  env: NodeJS.ProcessEnv,
  callback: CallbackConfig | null,
): NtfyConfig | null {
  if (!ntfyConfigRequested(env)) return null;
  if (callback === null) {
    throw new Error("启用 ntfy 须同时配置签名回调");
  }
  const topic = env.OCTO_NTFY_TOPIC;
  if (topic === undefined || !/^[A-Za-z0-9_-]{1,64}$/.test(topic)) {
    throw new Error("OCTO_NTFY_TOPIC 格式无效");
  }
  const serverUrl = parseHttpsOrLoopbackUrl(
    env.OCTO_NTFY_SERVER === undefined ? "https://ntfy.sh" : env.OCTO_NTFY_SERVER,
    "OCTO_NTFY_SERVER",
  );
  const priority = parseNtfyPriority(env.OCTO_NTFY_PRIORITY);
  return {
    serverUrl: serverUrl.toString(),
    topic,
    callbackBaseUrl: callback.baseUrl,
    callbackSecret: callback.secret,
    ...(env.OCTO_NTFY_TOKEN === undefined
      ? {}
      : { accessToken: assertNtfyAccessToken(env.OCTO_NTFY_TOKEN) }),
    ...(priority === undefined ? {} : { priority }),
  };
}

function parseHttpsOrLoopbackUrl(value: string, label: string): URL {
  if (value !== value.trim() || /\s/u.test(value)) {
    throw new Error(`${label} 必须使用 HTTPS`);
  }
  if (value.includes("?") || value.includes("#")) {
    throw new Error(`${label} 不得含用户信息、查询或片段`);
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} 必须使用 HTTPS`);
  }
  if (parsed.username !== "" || parsed.password !== "") {
    throw new Error(`${label} 不得含用户信息、查询或片段`);
  }
  if (parsed.search !== "" || parsed.hash !== "") {
    throw new Error(`${label} 不得含用户信息、查询或片段`);
  }
  if (parsed.hostname.length === 0) {
    throw new Error(`${label} 必须使用 HTTPS`);
  }
  const canonicalHost = canonicalListenHost(parsed.hostname);
  const loopback = isCanonicalLoopbackHost(canonicalHost);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback)) {
    throw new Error(`${label} 必须使用 HTTPS`);
  }
  if (!loopback) return parsed;
  const urlHost = canonicalHost.includes(":") ? `[${canonicalHost}]` : canonicalHost;
  const portPart = parsed.port === "" ? "" : `:${parsed.port}`;
  return new URL(`${parsed.protocol}//${urlHost}${portPart}${parsed.pathname}`);
}

export function assertNtfyEnv(env: NodeJS.ProcessEnv): void {
  parseNtfyPriority(env.OCTO_NTFY_PRIORITY);
  if (!ntfyConfigRequested(env)) return;
  const callbackBase = env.OCTO_CALLBACK_BASE_URL;
  if (callbackBase === undefined || callbackBase.length === 0) {
    throw new Error("启用 ntfy 须同时配置签名回调");
  }
  const topic = env.OCTO_NTFY_TOPIC;
  if (topic === undefined || !/^[A-Za-z0-9_-]{1,64}$/.test(topic)) {
    throw new Error("OCTO_NTFY_TOPIC 格式无效");
  }
  if (env.OCTO_NTFY_SERVER !== undefined) {
    parseHttpsOrLoopbackUrl(env.OCTO_NTFY_SERVER, "OCTO_NTFY_SERVER");
  }
  if (env.OCTO_NTFY_TOKEN !== undefined) {
    assertNtfyAccessToken(env.OCTO_NTFY_TOKEN);
  }
}

export function assertPersistentRuntimeEnv(env: NodeJS.ProcessEnv): void {
  gatewayOrigin(env);
  if (env.OCTO_CALLBACK_BASE_URL !== undefined && env.OCTO_CALLBACK_BASE_URL.length > 0) {
    assertCallbackBaseUrl(env.OCTO_CALLBACK_BASE_URL);
  }
  assertNtfyEnv(env);
}

export interface LoadConfigOptions {
  resourcesRoot?:string;
  envFile?: string;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
  options: LoadConfigOptions = {},
): GatewayConfig {
  assertPersistentRuntimeEnv(env);
  const callback = optionalCallbackConfig(env);
  const sourceToken = assertStrongSecret("OCTO_SOURCE_TOKEN", env.OCTO_SOURCE_TOKEN);
  if (env.OCTO_PERSONAL_LOCAL_UNLOCK !== undefined && !["true", "false"].includes(env.OCTO_PERSONAL_LOCAL_UNLOCK)) throw new Error("OCTO_PERSONAL_LOCAL_UNLOCK requires true or false");
  const ownerToken = assertStrongSecret("OCTO_OWNER_TOKEN", env.OCTO_OWNER_TOKEN);
  assertDistinctSecrets(sourceToken, ownerToken, callback?.secret);
  const host = effectiveListenHost(env);
  const port = effectiveListenPort(env);
  const databasePath = resolve(cwd, env.OCTO_DB_PATH ?? "data/octoooo.sqlite");
  let upgradeMaintenance: GatewayConfig["upgradeMaintenance"];
  if (env.ANYVIA_UPGRADE_HOME !== undefined || env.ANYVIA_UPGRADE_OPERATION !== undefined) {
    if (!env.ANYVIA_UPGRADE_HOME || !env.ANYVIA_UPGRADE_OPERATION || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(env.ANYVIA_UPGRADE_OPERATION)) throw new Error("Invalid captured upgrade runtime binding");
    upgradeMaintenance = { home: resolve(cwd, env.ANYVIA_UPGRADE_HOME), operationId: env.ANYVIA_UPGRADE_OPERATION };
  }
  const eventLogPath = resolve(cwd, env.OCTO_EVENT_LOG ?? "logs/events.jsonl");
  const providerInventoryPath = resolve(cwd, env.OCTO_DEVICES_PATH ?? "devices.yaml");
  const envFile = resolve(cwd, options.envFile ?? env.DOTENV_CONFIG_PATH ?? ".env");
  assertPersistentPathCollisions({
    databasePath,
    eventLogPath,
    providerInventoryPath,
    envFile,
  });

  return {
    personalBackup:parseBackupConfiguration(env.OCTO_PERSONAL_BACKUP_CONFIG),
    personalSaydoModel:parseSaydoModelConfiguration(env.OCTO_SAYDO_B1_MODEL_CONFIG),
    personalBackupRuntime:{envFile,resourcesRoot:resolve(options.resourcesRoot??cwd),...(env.OCTO_PERSONAL_BACKUP_CONFIG?{configFile:resolve(env.OCTO_PERSONAL_BACKUP_CONFIG)}:{})},
    sourceDeliveries: sourceDeliveryConfigFile(env.OCTO_SOURCE_DELIVERIES_FILE),
    externalConnectors: ExternalConnectors.fromFile(env.OCTO_CONNECTORS_FILE, env),
    externalSources: ExternalSources.fromFile(env.OCTO_SOURCE_CONNECTORS_FILE, env),
    serveWeb: env.OCTO_SERVE_WEB !== "false",
    ...(upgradeMaintenance ? { upgradeMaintenance } : {}),
    allowedOrigins: parseAllowedOrigins(env.OCTO_WEB_ORIGINS),
    host,
    port,
    databasePath,
    personalExecutionHome:databasePath+'.execution',
    eventLogPath,
    providerInventoryPath,
    sourceToken,
    ownerToken,
    personalLocalUnlock: env.OCTO_PERSONAL_LOCAL_UNLOCK === "true",
    personalWebAuthn: parsePersonalWebAuthn(env),
    personalConnections:parseOwnedCodexConnections(env.ANYVIA_CODEX_CONNECTIONS_FILE),
    personalMacClaude:parseMacClaudeProfile(env.ANYVIA_CLAUDE_MAC_SCOPE_FILE),
    personalMacOpenCode:parseMacOpenCodeProfile(env.ANYVIA_OPENCODE_MAC_SCOPE_FILE),
    personalControlledCodex:parseControlledLinuxConfiguration(env.ANYVIA_CONTROLLED_CODEX_FILE),
    personalAcpProfiles:parseOwnedAcpProfiles(env.ANYVIA_ACP_CONNECTIONS_FILE),
    personalOpenCode:parseOwnedOpenCodeProfile(env.ANYVIA_OPENCODE_CONNECTION_FILE),
    personalLinuxOpenCode:parseLinuxOpenCodeProfile(env.ANYVIA_OPENCODE_LINUX_SCOPE_FILE),
    personalOpenClaw:parseOpenClawConnectionProfile(env.ANYVIA_OPENCLAW_CONNECTION_FILE),
    personalLinuxOpenClaw:parseLinuxOpenClawProfile(env.ANYVIA_OPENCLAW_LINUX_SCOPE_FILE),
    personalMacOpenClaw:parseMacOpenClawProfile(env.ANYVIA_OPENCLAW_MAC_SCOPE_FILE),
    personalClaudeProfiles:parseOwnedClaudeProfiles(env.ANYVIA_CLAUDE_CONNECTIONS_FILE),
    personalMcp: parsePersonalMcp(env),
    productWebhookDns: productWebhookDnsMode(env.OCTO_PRODUCT_WEBHOOK_DNS),
    pairingTtlMs: settingInteger(env,"OCTO_PAIRING_TTL_MS"),
    maxBodyBytes: settingInteger(env,"OCTO_MAX_BODY_BYTES"),
    callback,
    ntfy: optionalNtfyConfig(env, callback),
    nativePush: nativePushConfig(env),
    ...(deviceIngressConfig(env) ? { deviceIngress: deviceIngressConfig(env)! } : {}),
    quota: parseQuotaConfig(env),
    ...(parseConsumptionConfig(env) ? { consumption: parseConsumptionConfig(env)! } : {}),
    sessionScan: parseSessionScanConfig(env, hostname()),
    stt: parseSttConfig(env),
    assistantLlm: parseAssistantLlmConfig(env),
    ...optionalFeishu(env),
  };
}

function optionalFeishu(env: NodeJS.ProcessEnv): { feishu?: FeishuConfig; feishuError?: string } {
  try { const feishu = parseFeishuConfig(env); return feishu ? { feishu } : {}; }
  catch { return { feishuError: "invalid_feishu_configuration" }; }
}

export function parseAllowedOrigins(raw: string | undefined): string[] {
  return (raw ?? "").split(",").filter(Boolean).map((value) => {
    const url = new URL(value.trim());
    if (url.origin !== value.trim() || url.username || url.password ||
      (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))) {
      throw new Error("OCTO_WEB_ORIGINS requires exact HTTPS or loopback origins");
    }
    return url.origin;
  });
}

function parsePersonalWebAuthn(env:NodeJS.ProcessEnv):{origin:string;rpId:string}|undefined {const origin=env.OCTO_PERSONAL_WEBAUTHN_ORIGIN,rpId=env.OCTO_PERSONAL_WEBAUTHN_RP_ID;if(!origin&&!rpId)return undefined;if(!origin||!rpId)throw new Error("WebAuthn origin and RP ID must both be configured");const u=new URL(origin);if(u.origin!==origin||u.hostname!==rpId||u.username||u.password||!(u.protocol==="https:"||u.protocol==="http:"&&u.hostname==="localhost"))throw new Error("WebAuthn requires exact trusted origin and RP hostname");return {origin,rpId};}

function parsePersonalMcp(env:NodeJS.ProcessEnv):McpIdentityConfiguration|undefined {const issuer=env.OCTO_PERSONAL_MCP_ISSUER,resource=env.OCTO_PERSONAL_MCP_RESOURCE,ownerApplication=env.OCTO_PERSONAL_MCP_OWNER_APPLICATION;if(!issuer&&!resource&&!ownerApplication)return undefined;if(!issuer||!resource||!ownerApplication)throw new Error("MCP issuer/resource/Owner application must all be configured");const flag=env.OCTO_PERSONAL_MCP_ALLOW_LOOPBACK;if(flag!==undefined&&flag!=="true"&&flag!=="false")throw new Error("MCP loopback flag must be true or false");const allowLoopbackDevelopment=flag==="true",allowedOrigins=(env.OCTO_PERSONAL_MCP_ALLOWED_ORIGINS??"").split(",").map(x=>x.trim()).filter(Boolean);if(allowedOrigins.length>32)throw new Error("Too many MCP trusted origins");for(const origin of allowedOrigins){const u=new URL(origin);if(u.origin!==origin)throw new Error("MCP trusted origin must be exact");canonicalMcpUrl(u.href,allowLoopbackDevelopment);}return {issuer:canonicalMcpUrl(issuer,allowLoopbackDevelopment),resource:canonicalMcpUrl(resource,allowLoopbackDevelopment),ownerApplication:canonicalMcpUrl(ownerApplication,allowLoopbackDevelopment),allowLoopbackDevelopment,allowedOrigins};}

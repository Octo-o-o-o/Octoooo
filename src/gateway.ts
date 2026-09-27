import { AgentAttention } from "./agent-attention.js";
import { ConsumptionService, type ConsumptionReader } from "./consumption/service.js";
import { addDays, consumptionActive, consumptionRange } from "./consumption/contract.js";
import { consumptionGlanceEligible, consumptionEligible, withoutConsumption } from "./consumption/authorization.js";
import { acceptedNewSession, acceptedNewSessionKey } from "./channels/feishu/control-acceptance.js";
import { FeishuChannel } from "./channels/feishu/channel.js";
import type { FeishuTransport } from "./channels/feishu/transport.js";
import type { FeishuConfig } from "./channels/feishu/protocol.js";
import { AgentInput, controlMessageView, controlText } from "./agent-input.js";
import { isCanonicalLoopbackHost } from "./endpoint.js";
import { createServer as createTlsServer, type Server as TlsServer } from 'node:https';
import { deviceTlsOptions, deviceHttpAllowed, deviceSocketAllowed } from './device-ingress.js';
import { NativePush, providerPushSender, type PushSender, type PushProvider } from "./native-push.js";
import { ConsistentSync, SyncReset } from "./sync.js";
import { UsageFacts, usageKey, aindleUsageInput } from "./usage-facts.js";
import { SourceObservations, observationInput, sourceIdentityKey, sourceInstanceKey, type SourceObservation } from "./source-observations.js";
import { classifyIntent, type LlmIntentOutcome } from "./assistant-llm.js";
import { QueryAuthorization, parseQueryGrant } from "./authorization.js";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { ActivityService, type CreateActivityInput, type ReplyEventResult } from "./activity-service.js";
import { projectActivityTo10, projectEventTo10 } from "./contracts.js";
import { NtfyAdapter } from "./adapters/ntfy.js";
import { verifyCallback, type CallbackChannel } from "./callbacks.js";
import type { GatewayConfig } from "./config.js";
import { EventJournal, type EventJournalHooks } from "./events.js";
import { activityForPresentation, eventForPresentation } from "./presentation.js";
import { PresentationService, type DeviceActor } from "./speech/service.js";
import { presentationRoute } from "./speech/routes.js";
import {
  ownerActivityStatusFilters,
  type OwnerActivityStatusFilter,
} from "./store.js";
import {
  deviceCanReceive as deviceRecordCanReceive,
  deviceEndpointId,
  presentationAllowsPublish,
} from "./visibility.js";
import {
  PrivateCreationTracker,
  assertPersistentRuntimePaths,
} from "./private-fs.js";
import { ClientError } from "./client-error.js";
import { redactErrorMessage } from "./redact.js";
import { ProviderRegistry } from "./providers.js";
import { SessionScanner, defaultSessionRoots, knownClaudeLikeKeys, resolveSessionTitles } from "./adapters/session-scan.js";
import { QuotaSampler, buildProjection, type QuotaProjection } from "./quota.js";
import { RoutingService } from "./routing.js";
import { SttError, describeSttCommand, transcribeWithFallback, type SttEngine } from "./stt.js";
import { ASSISTANT_MAX_TEXT_BYTES, ASSISTANT_PROTOCOL, AssistantService, type AssistantDevice } from "./assistant.js";
import { assistantIdentityStillValid } from "./assistant-identity.js";
import {
  createPairingCode,
  hashToken,
  issueToken,
  parseScopes,
  secretsEqual,
  tokenMatchesHash,
} from "./security.js";
import { Store } from "./store.js";
import {
  authClasses,
  capabilityNames,
  deviceRoles,
  deviceTargets,
  formFactors,
  mobilities,
  occasions,
  presentationCaps,
  presentationRequests,
  protocolVersions,
  sensitivityLevels,
  urgencyLevels,
  type Activity,
  type ActivityAction,
  type AuthClass,
  type CapabilityName,
  type ContextMode,
  type Device,
  type DeviceProfileSource,
  type DeviceRole,
  type DeviceScope,
  type DeviceTarget,
  type EventEnvelope,
  type FormFactor,
  type LegacyPairingChallenge,
  type LegacyPublicDevice,
  type Mobility,
  type Occasion,
  type PairingChallenge,
  type PresentationCap,
  type PresentationRequest,
  type ProtocolVersion,
  type PublicDevice,
  type SensitivityLevel,
  type UrgencyLevel,
  contextModes,
} from "./types.js";

const SUPPORTED_PROTOCOL_VERSIONS: ProtocolVersion[] = [...protocolVersions];
const HELLO_CAPABILITIES: CapabilityName[] = [...capabilityNames];
const REQUESTED_PROFILE_KEYS = [
  "form_factor",
  "occasion",
  "mobility",
  "presentation_cap",
] as const;
const OWNER_PROFILE_KEYS = [...REQUESTED_PROFILE_KEYS, "auth_class"] as const;

interface ClientSession {
  authenticated: boolean;
  deviceId?: string;
  tokenHash?: string;
  authorizationFingerprint?: string;
  pendingCode?: string;
  protocol_version?: ProtocolVersion;
  capabilities?: CapabilityName[];
  authTimer: NodeJS.Timeout;
}

interface ErrorBody {
  error: string;
  code?: string;
  requested?: unknown;
  supported?: unknown;
}

/** hook 之后 transcript 仍可能追加收尾记录（如 stop_hook_summary）；超出此窗口的写入才算新活动。 */
const HOOK_STATUS_GRACE_MS = 30_000;
const AUDIO_SESSION_TTL_MS = 120_000;
const AUDIO_SWEEP_INTERVAL_MS = 30_000;
const AUDIO_MAX_TOTAL_BYTES = 1024 * 1024;
const AUDIO_MAX_CHUNK_DATA_CHARS = 32_768;
const AUDIO_MAX_TEXT_LENGTH = 4_000;
// 流式上传两次分片之间的最长静默；缓冲上传同样适用
const AUDIO_IDLE_TIMEOUT_MS = 15_000;
const AUDIO_MIN_DURATION_MS = 300;
const AUDIO_MAX_DURATION_MS = 30_000;
const AUDIO_DURATION_SLACK_MS = 500;
const AUDIO_MAX_CHUNK_BYTES = 24_000;
const AUDIO_MAX_CONCURRENT_STT = 2;
// 峰值与均方根同时低于阈值才判静音，避免把静音交给 STT 产生幻觉转写
const AUDIO_SILENCE_PEAK = 300;
const AUDIO_SILENCE_RMS = 50;

interface AudioSession {
  deviceId: string;
  tokenHash: string;
  authorizationFingerprint: string;
  activityId?: string;
  requestId?: string;
  conversationId?: string;
  turnId?: string;
  submit: boolean;
  transcribeOnly?: boolean;
  sampleRate: number;
  channels: number;
  durationMs: number;
  chunks: Buffer[];
  nextSeq: number;
  totalBytes: number;
  createdAtMs: number;
  lastActivityMs: number;
}

interface SttInflight {
  audioId: string;
  controller: AbortController;
  socket: WebSocket;
  conversationId?: string;
  turnId?: string;
}

function pcmIsSilent(pcm: Buffer): boolean {
  const samples = Math.floor(pcm.length / 2);
  if (samples === 0) return true;
  let peak = 0;
  let squares = 0;
  for (let index = 0; index < samples; index += 1) {
    const value = pcm.readInt16LE(index * 2);
    const magnitude = Math.abs(value);
    if (magnitude > peak) peak = magnitude;
    squares += value * value;
  }
  return peak < AUDIO_SILENCE_PEAK && Math.sqrt(squares / samples) < AUDIO_SILENCE_RMS;
}

type ProtocolBoundResponse = ServerResponse & {
  octooooProtocol?: ProtocolVersion;
  consumptionV1?: boolean;
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly payload: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

type SocketAuthCode = "auth_failed" | "device_revoked" | "authorization_changed";
type SocketNegotiationCode =
  | "unsupported_protocol_version"
  | "unsupported_capability"
  | "capability_required"
  | "invalid_profile"
  | "capability_version_mismatch";

const SOCKET_AUTH = {
  authorization_changed: { code: "authorization_changed", error: "设备可见范围已变化，请重新同步", closeCode: 4409 },
  auth_failed: {
    code: "auth_failed",
    error: "设备认证失败",
    closeCode: 4401,
  },
  device_revoked: {
    code: "device_revoked",
    error: "设备认证已失效",
    closeCode: 4403,
  },
} as const;

// 慢客户端断连阈值：ws 发送缓冲超过该值即关闭连接（重连后走快照同步）
const MAX_SOCKET_BUFFER_BYTES = 8 * 1024 * 1024;

class SocketAuthError extends Error {
  readonly code: SocketAuthCode;
  readonly closeCode: number;

  constructor(kind: SocketAuthCode) {
    const spec = SOCKET_AUTH[kind];
    super(spec.error);
    this.code = spec.code;
    this.closeCode = spec.closeCode;
  }
}

const SOCKET_NEGOTIATION = {
  unsupported_protocol_version: {
    code: "unsupported_protocol_version",
    error: "不支持的协议版本",
    closeCode: 4406,
  },
  unsupported_capability: {
    code: "unsupported_capability",
    error: "不支持的能力",
    closeCode: 4400,
  },
  capability_required: {
    code: "capability_required",
    error: "缺少所需能力",
    closeCode: 4400,
  },
  invalid_profile: {
    code: "invalid_profile",
    error: "profile 无效",
    closeCode: 4400,
  },
  capability_version_mismatch: {
    code: "capability_version_mismatch",
    error: "能力与协议版本不匹配",
    closeCode: 4400,
  },
} as const;

class SocketNegotiationError extends Error {
  readonly code: SocketNegotiationCode;
  readonly closeCode: number;

  constructor(kind: SocketNegotiationCode) {
    const spec = SOCKET_NEGOTIATION[kind];
    super(spec.error);
    this.code = spec.code;
    this.closeCode = spec.closeCode;
  }
}

function isProtocolVersion(value: string): value is ProtocolVersion {
  return (SUPPORTED_PROTOCOL_VERSIONS as string[]).includes(value);
}

function headerText(value: string | string[] | undefined): string | undefined {
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value.join(",") : value;
}

function firstVersionedMedia(header: string): string | undefined {
  const patterns = [
    /application\/vnd\.octoooo\+json\s*(?:;[^,]*)*?version\s*=\s*"?([0-9]+\.[0-9]+\.[0-9]+)"?/gi,
    /application\/vnd\.octoooo\.v([0-9]+\.[0-9]+\.[0-9]+)\+json/gi,
  ];
  let best: { index: number; version: string } | undefined;
  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match = pattern.exec(header);
    while (match !== null) {
      const version = match[1];
      if (version !== undefined && (best === undefined || match.index < best.index)) {
        best = { index: match.index, version };
      }
      match = pattern.exec(header);
    }
  }
  return best?.version;
}

function canonicalizeCapabilities(values: CapabilityName[]): CapabilityName[] {
  const unique = new Set(values);
  return HELLO_CAPABILITIES.filter((name) => unique.has(name));
}

function profileSourceJson(source: DeviceProfileSource): string {
  return JSON.stringify({
    form_factor: source.form_factor,
    occasion: source.occasion,
    mobility: source.mobility,
    presentation_cap: source.presentation_cap,
    auth_class: source.auth_class,
  });
}

export interface GatewayAddress {
  host: string;
  port: number;
  url: string;
}

function projectLegacyPairing(pairing: PairingChallenge): LegacyPairingChallenge {
  return {
    code: pairing.code,
    device_id: pairing.device_id,
    label: pairing.label,
    requested_at: pairing.requested_at,
    expires_at: pairing.expires_at,
    approved_at: pairing.approved_at,
  };
}

function projectLegacyPublicDevice(
  device: PublicDevice | Device | Record<string, unknown>,
): LegacyPublicDevice {
  const record = device as PublicDevice;
  return {
    id: record.id,
    label: record.label,
    role: record.role,
    target: record.target,
    scopes: record.scopes.filter((scope) => scope !== "quota:view" && scope !== "consumption:view" && scope !== "consumption:glance"),
    approved_at: record.approved_at,
    revoked_at: record.revoked_at,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRoutingView(value: unknown): value is Record<string, unknown> {
  if (!isPlainRecord(value)) return false;
  if (!Array.isArray(value.targets) || !Array.isArray(value.reasons)) return false;
  return (
    Object.prototype.hasOwnProperty.call(value, "channels") ||
    Object.prototype.hasOwnProperty.call(value, "presentation_by_target") ||
    Object.prototype.hasOwnProperty.call(value, "action_policy_by_target")
  );
}

function projectRoutingTo10(value: unknown): unknown {
  if (!isPlainRecord(value)) return value;
  const next: Record<string, unknown> = { ...value };
  if (Array.isArray(next.channels)) {
    next.targets = [...next.channels];
  }
  delete next.channels;
  delete next.presentation_by_target;
  delete next.action_policy_by_target;
  return next;
}

function projectRoutingEventTo10(value: unknown): unknown {
  if (!isPlainRecord(value) || value.type !== "routing.decided") return value;
  const next: Record<string, unknown> = { ...value, schema_version: "1.0.0" };
  const payload = isPlainRecord(next.payload) ? { ...next.payload } : null;
  if (payload === null || payload.kind !== "inline" || !isPlainRecord(payload.data)) {
    return next;
  }
  const data = payload.data;
  payload.data = {
    activity_id: data.activity_id,
    targets: Array.isArray(data.channels) ? [...data.channels] : data.targets,
    reasons: data.reasons,
  };
  next.payload = payload;
  return next;
}

function gatewayStartFailure(
  error: unknown,
  cleanupErrors: readonly unknown[],
): AggregateError {
  const startupErrors =
    error instanceof AggregateError &&
    error.message === "SQLite 初始化回滚失败"
      ? [...error.errors]
      : [error];
  return new AggregateError(
    [...startupErrors, ...cleanupErrors],
    "网关启动回滚失败",
    { cause: startupErrors[0] },
  );
}


export class Gateway {
  private syncInternal: ConsistentSync | null = null;
  private usageInternal: UsageFacts | null = null;
  private consumption: ConsumptionService | null = null;
  private readonly consumptionReader: ConsumptionReader | undefined;
  private observationsInternal: SourceObservations | null = null;
  private readonly llmTurnTimes = new Map<string, number[]>();
  private authorizationInternal: QueryAuthorization | null = null;
  private storeInternal: Store | null = null;
  private activitiesInternal: ActivityService | null = null;
  private routingInternal: RoutingService | null = null;
  private journal: EventJournal | null = null;

  private readonly providers: ProviderRegistry;
  private readonly server: Server;
  private loopbackServer: Server | null = null;
  private readonly deviceServer: TlsServer | null;
  private readonly deviceSockets = new WeakSet<WebSocket>();
  private readonly sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 32 * 1024,
  });
  private readonly sessions = new Map<WebSocket, ClientSession>();
  private readonly ntfy: NtfyAdapter | null;
  private readonly afterListen?: () => Promise<void> | void;
  private readonly afterStore?: () => Promise<void> | void;
  private readonly journalHooks: EventJournalHooks;
  private quotaSampler: QuotaSampler | null = null;
  private sessionScanner: SessionScanner | null = null;
  /** hook 上报成为当前事实的会话：source_key → 上报时间与状态；扫描只凭文件年龄推断，不应推翻它。 */
  private readonly hookStatus = new Map<string, { at: number; status: SourceObservation["status"] }>();
  private nativePush: NativePush | null = null;
  private readonly pushSender: PushSender;
  private readonly audioSessions = new Map<string, AudioSession>();
  private readonly sttInflight = new Map<string, SttInflight>();
  private readonly sttStats: { last_success_at: string | null; last_failure_at: string | null; last_failure_code: string | null } = {
    last_success_at: null, last_failure_at: null, last_failure_code: null,
  };
  private feishu: FeishuChannel | null = null;
  private readonly feishuFactory: ((config: FeishuConfig) => Promise<FeishuTransport>) | undefined;
  private agentInputInternal: AgentInput | null = null;
  private assistantInternal: AssistantService | null = null;
  private presentation: PresentationService | null = null;
  private attention: AgentAttention | null = null;
  private attentionTimer: ReturnType<typeof setInterval> | null = null;
  private audioSweepTimer: NodeJS.Timeout | null = null;
  private started = false;
  private stopped = false;
  private starting: Promise<GatewayAddress> | null = null;
  private stopping: Promise<void> | null = null;
  private ready = false;

  constructor(
    private readonly config: GatewayConfig,
    dependencies: {
      consumptionReader?: ConsumptionReader;
      feishuFactory?: (config: FeishuConfig) => Promise<FeishuTransport>;
      fetch?: typeof fetch;
      pushSender?: PushSender;
      afterListen?: () => Promise<void> | void;
      afterStore?: () => Promise<void> | void;
      journalHooks?: EventJournalHooks;
    } = {},
  ) {
    this.feishuFactory = dependencies.feishuFactory;
    this.consumptionReader = dependencies.consumptionReader;
    assertPersistentRuntimePaths({
      databasePath: config.databasePath,
      eventLogPath: config.eventLogPath,
      providerInventoryPath: config.providerInventoryPath,
    });
    this.providers = ProviderRegistry.fromFile(config.providerInventoryPath);
    this.providers.requireAllowlisted("webhook");
    if (dependencies.afterListen !== undefined) {
      this.afterListen = dependencies.afterListen;
    }
    if (dependencies.afterStore !== undefined) {
      this.afterStore = dependencies.afterStore;
    }
    this.journalHooks = dependencies.journalHooks ?? {};
    this.pushSender = dependencies.pushSender ?? providerPushSender(config.nativePush ?? {}, dependencies.fetch ?? fetch);
    this.ntfy =
      config.ntfy === null
        ? null
        : new NtfyAdapter(config.ntfy, dependencies.fetch ?? fetch);
    this.server = createServer((request, response) => {
      void this.handleHttp(request, response);
    });
    this.deviceServer = config.deviceIngress ? createTlsServer(deviceTlsOptions(config.deviceIngress, config.host), (request, response) => {
      if (!deviceHttpAllowed(request.method ?? 'GET', request.url ?? '/')) { this.sendJson(response, 404, { error: '设备入口不支持此请求' }); return; }
      try { this.requireDevice(request, 'activity:view'); }
      catch (error) { this.sendJson(response, error instanceof HttpError && error.status === 423 ? 423 : 401, { error: '设备认证失败或接入暂停' }); return; }
      void this.handleHttp(request, response);
    }) : null;
    this.deviceServer?.on('upgrade', (request, socket, head) => {
      if (!this.ready || !['/ws', '/ws?consumption=1'].includes(request.url ?? '')) { socket.destroy(); return; }
      this.sockets.handleUpgrade(request, socket, head, (webSocket) => {
        this.deviceSockets.add(webSocket);
        this.sockets.emit('connection', webSocket, request);
      });
    });
    this.server.on("upgrade", (request, socket, head) => {
      if (!this.ready) {
        socket.destroy();
        return;
      }
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname !== "/ws") {
        socket.destroy();
        return;
      }
      this.sockets.handleUpgrade(request, socket, head, (webSocket) => {
        this.sockets.emit("connection", webSocket, request);
      });
    });
    this.sockets.on("connection", (socket, request) => {
      this.acceptSocket(socket, new URL(request.url ?? "/", "http://localhost").searchParams.get("consumption") === "1");
    });
  }

  get store(): Store {
    return this.requireServices().store;
  }

  get activities(): ActivityService {
    return this.requireServices().activities;
  }

  get authorization(): QueryAuthorization {
    if (this.authorizationInternal === null) throw new Error("网关尚未就绪");
    return this.authorizationInternal;
  }

  get observations(): SourceObservations {
    if (this.observationsInternal === null) throw new Error("网关尚未就绪");
    return this.observationsInternal;
  }

  get routing(): RoutingService {
    return this.requireServices().routing;
  }

  private requireServices(): {
    store: Store;
    activities: ActivityService;
    routing: RoutingService;
    journal: EventJournal;
  } {
    if (
      this.storeInternal === null ||
      this.activitiesInternal === null ||
      this.routingInternal === null ||
      this.journal === null
    ) {
      throw new Error("网关尚未就绪");
    }
    return {
      store: this.storeInternal,
      activities: this.activitiesInternal,
      routing: this.routingInternal,
      journal: this.journal,
    };
  }

  private async initializePersistence(tracker: PrivateCreationTracker): Promise<void> {
    assertPersistentRuntimePaths({
      databasePath: this.config.databasePath,
      eventLogPath: this.config.eventLogPath,
      providerInventoryPath: this.config.providerInventoryPath,
    });
    const store = new Store(this.config.databasePath, tracker, {
      deferInitializationCommit: true,
      providerInventoryPath: this.config.providerInventoryPath,
    });
    this.storeInternal = store;
    try {
      if (this.afterStore !== undefined) {
        await this.afterStore();
      }
      const journal = new EventJournal(
        store,
        this.config.eventLogPath,
        tracker,
        this.journalHooks,
      );
      this.journal = journal;
      journal.reconcileJsonl();
      this.activitiesInternal = new ActivityService(store, journal, this.providers);
      this.routingInternal = new RoutingService(store, journal, this.providers);
      this.authorizationInternal = new QueryAuthorization(store, this.routingInternal);
      this.observationsInternal = new SourceObservations(
        store,
        this.authorizationInternal,
        this.config.sessionScan
          ? (pending) => resolveSessionTitles(pending, defaultSessionRoots(this.config.sessionScan!.home))
          : undefined,
        this.config.sessionScan?.enabled
          ? () => knownClaudeLikeKeys(defaultSessionRoots(this.config.sessionScan!.home))
          : undefined,
      );
      this.agentInputInternal = new AgentInput(store.database, (id) => {
        const device = store.getDevice(id);
        return device && device.revoked_at === null && this.authorization.active(id)
          ? `${device.token_hash}:${this.authorization.fingerprint(id)}` : null;
      }, undefined, (device, project, request) => this.feishu?.canDispatch(device, project.id, request) ?? false);
      this.presentation = new PresentationService(store.database, {
        now: () => Date.now(),
        mediaRoot: `${dirname(this.config.databasePath)}/presentation`,
        device: (id) => {
          const device = store.getDevice(id);
          return device && device.revoked_at === null ? this.presentationActor(device) : null;
        },
        getAgent: (deviceId, messageId) => {
          const service = this.agentInputInternal;
          if (service === null) return null;
          try {
            const message = service.get(deviceId, messageId);
            if (message.state !== "completed") return null;
            return { messageId: message.id, state: message.state, result: message.result, revision: message.revision };
          } catch {
            return null;
          }
        },
        activityVisible: (deviceId, activityId) => {
          const activity = this.activities.get(activityId);
          return activity !== null && this.authorization.project(deviceId, activity) !== null;
        },
        activityEvidence: (deviceId, activityId) => {
          const activity = this.activities.get(activityId);
          if (activity === null) return null;
          const presentation = this.authorization.cap(deviceId, activity);
          if (presentation === null) return null;
          return { updated_at: activity.updated_at, presentation };
        },
        sourceEvidence: (deviceId, sourceKey) => {
          if (!this.authorization.sourceObservationAllowed(deviceId, [sourceKey])) return null;
          const found = this.observations.list(deviceId).find((item) => sourceIdentityKey(item, item.native_id) === sourceKey);
          return found === undefined ? null : { observed_at: found.source_observed_at, status: found.status };
        },
        usageEvidence: (deviceId, usageId) => {
          if (this.store.getDevice(deviceId)?.scopes.includes("quota:view") !== true) return null;
          const fact = this.usageInternal?.forDevice(deviceId, this.authorization).find((item) => item.id === usageId);
          return fact === undefined ? null : { observed_at: fact.value.observed_at };
        },
        confirmationState: (deviceId, conversationId, confirmationId) => {
          const anchor = this.assistant.speechAnchor(deviceId, conversationId, confirmationId);
          return anchor === null ? null : { phase: anchor.phase, superseded: anchor.superseded, expiresAt: anchor.expiresAt };
        },
        onSpeech: (deviceId, event) => this.notifyPresentation(deviceId, event),
        listAgent: (deviceId) => {
          const service = this.agentInputInternal;
          if (service === null) return [];
          const table = store.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='agent_messages'").get();
          if (table === undefined) return [];
          const rows = store.database.prepare("SELECT id FROM agent_messages WHERE device_id=? AND state='completed' ORDER BY rowid DESC LIMIT 20").all(deviceId) as Array<{ id: string }>;
          const found: Array<{ messageId: string; state: string; result: string; revision: number }> = [];
          for (const row of rows) {
            try {
              const message = service.get(deviceId, row.id);
              if (message.state === "completed" && message.result !== "") found.push({ messageId: message.id, state: message.state, result: message.result, revision: message.revision });
            } catch { /* 对这台设备不可见 */ }
          }
          return found;
        },
        deviceReady: (deviceId) => [...this.sessions.values()].some((session) => session.authenticated && session.deviceId === deviceId),
        sourceAllowed: (deviceId, sourceKey) => this.authorization.sourceObservationAllowed(deviceId, [sourceKey]),
      });
      this.presentation.recover();
      void this.presentation.pump();
      this.attention = new AgentAttention(store, this.activities, async (activity, event) => {
        // The intent and Activity have committed before any external publication.
        this.persistJournal(event);
        const routing = this.routing.decide(activity);
        this.authorization.captureLegacy();
        this.broadcastActivity(activity, event, routing.targets);
        await this.nativePush?.publish(activity, event.event_id);
        if (this.ntfy && routing.targets.includes("channel:ntfy-mobile")) {
          await this.ntfy.publish(activity, routing.presentation_by_target["channel:ntfy-mobile"] ?? "summary", AbortSignal.timeout(5000));
        }
      }, () => this.logVoice({ event: "source.attention_retry", reason: "publication_or_storage_unavailable" }));
      this.observationsInternal?.setAcceptHook((event) => {
        this.attention?.accept(event);
        this.presentation?.onObservation(event);
      });
      this.assistantInternal = new AssistantService({
        unreadActivities: (deviceId) => this.assistantUnread(deviceId),
        activityForDevice: (deviceId, activityId) => {
          const activity = this.activities.get(activityId);
          return activity === null ? null : this.authorization.project(deviceId, activity);
        },
        sourceTasks: (deviceId) => {
          const granted = this.sourceTasksGranted(deviceId);
          return { granted, observations: granted ? this.observations.list(deviceId) : [] };
        },
        usageForDevice: (deviceId) => {
          const granted = this.store.getDevice(deviceId)?.scopes.includes("quota:view") === true;
          return { granted, facts: granted ? this.usageInternal!.forDevice(deviceId, this.authorization) : [] };
        },
        executeActivityAction: (deviceId, action, activityId) => this.executeAssistantAction(deviceId, action, activityId),
        now: () => Date.now(),
      });
      this.usageInternal = new UsageFacts(store);
      if (this.config.consumption) this.consumption = new ConsumptionService(store.database, this.config.consumption, this.consumptionReader);
      this.usageInternal.importLegacy(store.listQuotaWindows());
      this.usageInternal.compactToLatestSample();
      this.usageInternal.forgetSubscriptionTokens();
      this.syncInternal = new ConsistentSync(store, this.authorizationInternal, this.observationsInternal, this.usageInternal);
      this.nativePush = new NativePush(store, this.authorizationInternal,
        Object.keys(this.config.nativePush ?? {}) as PushProvider[], this.pushSender,
        (deviceId, activity) => this.ready && this.isDeviceEligible(this.store.getDevice(deviceId)!, activity) &&
          presentationAllowsPublish(this.presentationForDevice(activity, deviceId)) &&
          this.routing.nativePushAllowed(activity, this.store.getDevice(deviceId)!));
      if (!this.config.feishu && store.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='feishu_settings'").get()) store.database.prepare("UPDATE feishu_settings SET enabled=0").run();
      if (this.config.feishu) this.feishu = new FeishuChannel(this.config.feishu, {
        store, authorization: this.authorizationInternal, input: this.agentInputInternal,
        query: (device, command, page) => this.feishuUseCase(() => this.feishuQuery(device, command, page)),
        activity: (device, action, id) => { this.feishuUseCase(() => this.executeAssistantAction(device, action, id)); },
        notification: (device, kind, target, version) => this.feishuNotification(device, kind, target, version),
        controlReceipt: (id) => {
          const project = this.agentInputInternal?.ownerProjects().find((item) => item.id === id);
          return project ? acceptedNewSessionKey(this.config.feishu?.controlAcceptancePath, this.config.feishu!, project) : null;
        },
        controlAllowed: (id, operation) => {
          const project = this.agentInputInternal?.ownerProjects().find((item) => item.id === id);
          return !!project && (operation === "new" || operation === "promote") && acceptedNewSession(this.config.feishu?.controlAcceptancePath, this.config.feishu!, project);
        },
      }, this.feishuFactory);
      store.commitInitialization();
    } catch (error) {
      this.storeInternal = null;
      this.activitiesInternal = null;
      this.routingInternal = null;
      this.journal = null;
      store.rollbackInitialization(error);
    }
  }

  private async bindListener(): Promise<void> {
    await new Promise<void>((resolveListen, reject) => {
      const onError = (error: Error): void => reject(error);
      this.server.once("error", onError);
      this.server.listen(this.config.port, this.config.host, () => {
        this.server.off("error", onError);
        resolveListen();
      });
    });
    if (this.config.host === "0.0.0.0" || this.config.host === "::" || isCanonicalLoopbackHost(this.config.host)) return;
    await new Promise<void>((resolveListen, reject) => {
      const onError = (error: Error): void => reject(error);
      const loopback = createServer((request, response) => { void this.handleHttp(request, response); });
      this.loopbackServer = loopback;
      loopback.once("error", onError);
      loopback.listen(this.config.port, "127.0.0.1", () => {
        loopback.off("error", onError);
        resolveListen();
      });
    });
  }

  private async unbindListener(): Promise<void> {
    if (this.loopbackServer?.listening) {
      this.loopbackServer.closeAllConnections();
      await new Promise<void>((resolve, reject) => this.loopbackServer!.close(error => error ? reject(error) : resolve()));
      this.loopbackServer = null;
    }
    if (this.deviceServer?.listening) {
      this.deviceServer.closeAllConnections();
      await new Promise<void>((resolve, reject) => this.deviceServer!.close(error => error ? reject(error) : resolve()));
    }
    if (!this.server.listening) return;
    await new Promise<void>((resolveClose, reject) => {
      this.server.close((error) => {
        if (error === undefined) {
          resolveClose();
        } else {
          reject(error);
        }
      });
    });
  }

  async start(): Promise<GatewayAddress> {
    if (this.stopped) throw new Error("网关已停止，请创建新实例");
    if (this.starting) return this.starting;
    this.starting = this.startInternal();
    try { return await this.starting; }
    finally { this.starting = null; }
  }

  private async startInternal(): Promise<GatewayAddress> {
    if (this.started) {
      return this.address();
    }
    await this.bindListener();
    try {
      if (this.deviceServer && this.config.deviceIngress) {
        await new Promise<void>((resolve, reject) => {
          const onError = (error: Error) => reject(error);
          this.deviceServer!.once('error', onError);
          this.deviceServer!.listen(this.config.deviceIngress!.port, this.config.deviceIngress!.host, () => { this.deviceServer!.off('error', onError); resolve(); });
        });
      }
    } catch (error) { await this.unbindListener(); throw error; }
    let tracker: PrivateCreationTracker | null = null;
    try {
      if (this.afterListen !== undefined) {
        await this.afterListen();
      }
      tracker = new PrivateCreationTracker();
      await this.initializePersistence(tracker);
      this.startQuotaSampler();
      this.consumption?.start();
      this.startSessionScanner();
      this.startAudioSweep();
      this.ready = true;
      this.started = true;
      void this.feishu?.start();
      this.attentionTimer = setInterval(() => { void this.attention?.pump(); }, 5000);
      this.attentionTimer.unref();
      void this.attention?.pump();
    } catch (error) {
      this.ready = false;
      this.started = false;
      const cleanupErrors: unknown[] = [];
      await this.consumption?.stop();
      this.consumption = null;
      await this.quotaSampler?.stop();
      this.quotaSampler = null;
      await this.sessionScanner?.stop();
      this.sessionScanner = null;
      this.stopAudioSweep();
      await this.agentInputInternal?.stop();
      this.agentInputInternal = null;
      try {
        this.storeInternal?.close();
      } catch {
        cleanupErrors.push(new Error("持久化关闭失败"));
      }
      this.storeInternal = null;
      this.activitiesInternal = null;
      this.routingInternal = null;
      this.journal = null;
      try {
        await this.unbindListener();
      } catch {
        cleanupErrors.push(new Error("监听器回滚失败"));
      }
      if (tracker !== null) {
        try {
          tracker.rollback();
        } catch (rollbackError) {
          cleanupErrors.push(
            rollbackError instanceof Error
              ? rollbackError
              : new Error("持久化回滚失败"),
          );
        }
      }
      if (cleanupErrors.length > 0) {
        throw gatewayStartFailure(error, cleanupErrors);
      }
      throw error;
    }
    return this.address();
  }

  async stop(): Promise<void> {
    if (this.stopping) return this.stopping;
    this.stopped = true;
    this.ready = false;
    this.stopping = this.stopInternal();
    return this.stopping;
  }

  private async stopInternal(): Promise<void> {
    await this.starting?.catch(() => undefined);
    this.ready = false;
    if (this.attentionTimer) clearInterval(this.attentionTimer);
    this.attentionTimer = null;
    await this.attention?.pump();
    this.attention = null;
    await this.presentation?.stop();
    await this.feishu?.stop();
    this.feishu = null;
    await this.agentInputInternal?.stop();
    this.agentInputInternal = null;
    await this.consumption?.stop();
    this.consumption = null;
    await this.quotaSampler?.stop();
    this.quotaSampler = null;
    await this.sessionScanner?.stop();
    this.sessionScanner = null;
    await this.nativePush?.stop();
    this.nativePush = null;
    this.stopAudioSweep();
    for (const socket of this.sessions.keys()) {
      socket.close(1001, "gateway stopping");
    }
    this.sockets.close();
    await this.unbindListener();
    this.started = false;
    this.storeInternal?.close();
    this.storeInternal = null;
    this.activitiesInternal = null;
    this.routingInternal = null;
    this.journal = null;
  }

  deviceAddress(): GatewayAddress | null {
    const address = this.deviceServer?.address();
    if (!address || typeof address === 'string') return null;
    const host = address.address; return { host, port: address.port, url: `https://${host.includes(':') ? `[${host}]` : host}:${address.port}` };
  }

  address(): GatewayAddress {
    const address = this.server.address();
    if (address === null || typeof address === "string") {
      throw new Error("网关尚未监听 TCP 端口");
    }
    const { address: host, port } = address as AddressInfo;
    const urlHost = host.includes(":") ? `[${host}]` : host;
    return { host, port, url: `http://${urlHost}:${port}` };
  }

  private async handleHttp(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Cache-Control", "no-store");

    try {
      if (!this.ready) {
        throw new HttpError(503, "网关尚未就绪");
      }
      (response as ProtocolBoundResponse).consumptionV1 = request.headers["octoooo-consumption-version"] === "1";
      const method = request.method ?? "GET";
      const url = new URL(request.url ?? "/", "http://localhost");

      if (presentationRoute(method, url.pathname) !== null) {
        await this.dispatchPresentation(method, url, request, response);
        return;
      }

      if (url.pathname === "/v2/owner/feishu") {
        this.requireStaticToken(request, this.config.ownerToken);
        if (method === "GET") { this.sendJson(response, 200, this.feishu?.health() ?? { configured: false, enabled: false, failure: this.config.feishuError ?? null }); return; }
        if (method !== "POST" || !this.feishu) throw new HttpError(409, "飞书未配置或方法不支持");
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["action", "enabled", "binding", "code", "grant", "id"]);
        if (body.action === "enable" && typeof body.enabled === "boolean") await this.feishu.enable(body.enabled);
        else if (body.action === "approve") this.feishu.approve(body);
        else if (body.action === "abandon_outbox" || body.action === "discard_inbox" || body.action === "acknowledge_gap") this.feishu.recover(body.action, body.id);
        else if (body.action === "revoke" && typeof body.binding === "string") this.feishu.revoke(body.binding);
        else throw new HttpError(400, "飞书管理动作无效");
        this.sendJson(response, 200, this.feishu.health()); return;
      }
      if (url.pathname.startsWith("/v2/owner/management")) {
        this.requireStaticToken(request, this.config.ownerToken);
        (response as ProtocolBoundResponse).octooooProtocol = "1.1.0";
        response.setHeader("Cache-Control", "no-store");
        if (method === "GET" && url.pathname === "/v2/owner/management") {
          const online = new Set([...this.sessions.values()].filter((session) => session.authenticated).map((session) => session.deviceId));
          const sources = this.observations.health().map((entry) => ({
            ...entry, key: sourceInstanceKey(entry.identity),
            enabled: this.authorization.enabled("source", entry.identity.source_id),
          }));
          for (const observation of this.observations.list()) {
            if (sources.some((entry) => entry.key === sourceInstanceKey(observation))) continue;
            const { source_id, instance_id, host_id } = observation;
            sources.push({ identity: { source_id, instance_id, host_id }, status: observation.availability,
              updated_at: observation.received_at, key: sourceInstanceKey(observation),
              enabled: this.authorization.enabled("source", source_id) });
          }
          this.sendJson(response, 200, {
            devices: this.store.listDevices().map((device) => ({ ...device,
              enabled: this.authorization.enabled("device", device.id),
              active: this.authorization.active(device.id), connected: online.has(device.id),
              authorization: this.authorization.description(device.id),
            })),
            providers: this.providers.inventory.providers, sources,
            consumption_keys: this.consumption?.catalog() ?? [],
            usage_keys: this.usageInternal!.list().map((fact) => ({ key: usageKey(fact), label: `${fact.provider} / ${fact.account} / ${fact.window}` })),
          });
          return;
        }
        const match = url.pathname.match(/^\/v2\/owner\/management\/(device|source)\/([^/]+)$/);
        if (method !== "PUT" || match === null) throw new HttpError(404, "管理接口不存在");
        const kind = match[1] as "device" | "source";
        const id = decodeURIComponent(match[2]!);
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, kind === "device" ? ["enabled", "scopes", "grant", "binding_id", "generation"] : ["enabled"]);
        if (body.enabled !== undefined && typeof body.enabled !== "boolean") throw new HttpError(400, "enabled 必须为布尔值");
        if (kind === "source") {
          if (typeof body.enabled !== "boolean") throw new HttpError(400, "缺少 enabled");
          if (!this.observations.health().some((entry) => entry.identity.source_id === id) &&
              !this.observations.list().some((entry) => entry.source_id === id)) throw new HttpError(404, "来源尚未接入");
          this.authorization.setEnabled("source", id, body.enabled);
        } else {
          const device = this.store.getDevice(id);
          if (device === null) throw new HttpError(404, "设备不存在");
          if (device.revoked_at !== null) throw new HttpError(409, "已撤销设备须重新配对");
          const current = this.authorization.description(id);
          if (body.binding_id !== current.binding_id || body.generation !== current.generation) throw new HttpError(409, "授权已变化，请刷新后重试");
          const scopes = body.scopes === undefined ? device.scopes : parseScopes(body.scopes);
          this.assertRoleScopes(device.role, scopes);
          if (current.parent_id !== null && scopes.some((scope) => !["activity:view", "quota:view"].includes(scope) ||
              !this.store.getDevice(current.parent_id!)?.scopes.includes(scope))) throw new HttpError(400, "子设备不得扩张父端权限");
          const grant = body.grant === undefined ? undefined : parseQueryGrant(body.grant);
          const expandsConsumption = scopes.includes("consumption:view") && (
            !device.scopes.includes("consumption:view") || body.enabled === true ||
            grant?.source_keys.some((key) => key.startsWith("consumption:") && !current.grant.source_keys.includes(key)));
          const expandsGlance = scopes.includes("consumption:glance") && (!device.scopes.includes("consumption:glance") || body.enabled === true || grant?.source_keys.some(key => key.startsWith("consumption:") && !current.grant.source_keys.includes(key)));
          if (expandsGlance && !consumptionGlanceEligible(device, current.parent_id)) throw new HttpError(400, "当前设备不允许查看消耗概览");
          if (expandsConsumption && !consumptionEligible(device, current.parent_id)) throw new HttpError(400, "AI消耗仅可授权支持该功能的工作场景强认证完整显示端");
          if (body.enabled === undefined && body.scopes === undefined && grant === undefined) throw new HttpError(400, "没有管理变更");
          this.store.runInTransaction(() => {
            if (body.enabled !== undefined) this.authorization.setEnabled("device", id, body.enabled as boolean);
            if (body.scopes !== undefined) {
              this.store.database.prepare("UPDATE devices SET scopes=? WHERE id=?").run(JSON.stringify(scopes), id);
              this.store.database.prepare("UPDATE query_authorizations SET generation=generation+1 WHERE device_id=?").run(id);
              this.authorization.recordManagement("device", id, { scopes });
            }
            if (grant !== undefined) this.authorization.replace(id, grant);
          });
          this.invalidateDeviceSessions(id, "设备可见范围已变化", true);
        }
        this.sendJson(response, 200, { updated: true });
        return;
      }

      if (method === "GET" && url.pathname === "/health") {
        // 静态存活之外探测 SQLite 可用性；DB 不可用时按未就绪处理
        if (this.storeInternal?.ping() !== true) {
          throw new HttpError(503, "存储不可用");
        }
        this.sendJson(response, 200, { status: "ok", version: "1.0.0" });
        return;
      }

      if (url.pathname === "/v2/device/push") {
        const device = this.requireDevice(request, "activity:view");
        if (method === "POST") {
          const input = await this.readJson(request);
          this.nativePush!.register(this.requireDevice(request, "activity:view").id, input);
        }
        else if (method === "DELETE") this.nativePush!.remove(device.id);
        else if (method !== "GET") throw new HttpError(405, "方法不支持");
        this.sendJson(response, 200, this.nativePush!.status(device.id));
        return;
      }
      if (method === "GET" && ["/v2/sync/snapshot", "/v2/sync/delta"].includes(url.pathname)) {
        const device = this.requireDevice(request, "activity:view");
        const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : 50;
        const result = url.pathname.endsWith("snapshot")
          ? this.syncInternal!.snapshot(device.id, limit, url.searchParams.get("page") ?? undefined)
          : this.syncInternal!.delta(device.id, url.searchParams.get("cursor") ?? "", limit);
        response.statusCode = 200;
        response.setHeader("Content-Type", "application/json; charset=utf-8");
        response.setHeader("Octoooo-Protocol-Version", "1.2.0");
        response.end(JSON.stringify(result));
        return;
      }
      if (method === "POST" && url.pathname === "/v2/aindle/usage") {
        this.requireStaticToken(request, this.config.sourceToken);
        const fact = aindleUsageInput(await this.readJson(request));
        this.usageInternal!.ingest(fact);
        this.sendJson(response, 200, { accepted: true });
        return;
      }
      if (method === "GET" && url.pathname === "/v2/consumption/glance") {
        if (request.headers["octoooo-consumption-version"] !== "1" || [...url.searchParams].length) throw new HttpError(400, "需显式使用消耗概览版本1");
        const device = this.requireDevice(request, "consumption:glance");
        if (!consumptionGlanceEligible(device, this.authorization.description(device.id).parent_id)) throw new HttpError(403, "当前设备不允许查看消耗概览");
        const facts = (this.consumption?.view({ days: 30 }, key => this.authorization.sourceAllowed(device.id, key)) ?? []).filter((fact) => consumptionActive(fact.days));
        const sources = facts.map(fact => ({ tool: fact.tool, today: addDays(fact.to, -1),
          time_zone: fact.time_zone, observed_at: fact.observed_at, stale: fact.stale,
          partial: fact.requested_range_coverage.cost !== "complete", failed: fact.failure !== null,
          days: Array.from({ length: 30 }, (_, i) => {
            const date = addDays(fact.from, i), row = fact.days.find(day => day.day === date);
            return { date, tokens: row?.total_tokens ?? null, usd_micro: row?.reference_cost_microusd ?? null };
          }) }));
        (response as ProtocolBoundResponse).octooooProtocol = "1.1.0";
        this.sendJson(response, 200, { schema_version: "consumption-glance/1", configured: this.consumption !== null, sources });
        return;
      }
      if (method === "GET" && ["/v2/consumption", "/v2/owner/consumption"].includes(url.pathname)) {
        if (request.headers["octoooo-consumption-version"] !== "1") throw new HttpError(400, "需显式协商消费资源版本1");
        let device: Device | null = null;
        if (url.pathname.includes("/owner/")) this.requireStaticToken(request, this.config.ownerToken);
        else {
          device = this.requireDevice(request, "consumption:view");
          if (!consumptionEligible(device, this.authorization.description(device.id).parent_id)) throw new HttpError(403, "当前设备不允许查看AI消耗");
        }
        const range = consumptionRange(url.searchParams);
        const facts = (this.consumption?.view(range, (key) => device === null || this.authorization.sourceAllowed(device.id, key)) ?? []).filter((fact) => consumptionActive(fact.days));
        (response as ProtocolBoundResponse).octooooProtocol = "1.1.0";
        this.sendJson(response, 200, { schema_version: "consumption/1", configured: this.consumption !== null, facts });
        return;
      }
      if (method === "GET" && ["/v2/usage", "/v2/owner/usage"].includes(url.pathname)) {
        let deviceId: string | undefined;
        if (url.pathname.includes("/owner/")) this.requireStaticToken(request, this.config.ownerToken);
        else deviceId = this.requireDevice(request, "quota:view").id;
        const facts = deviceId === undefined ? this.usageInternal!.list() : this.usageInternal!.forDevice(deviceId, this.authorization).map((item) => item.value);
        this.sendJson(response, 200, { facts, health: deviceId === undefined ? this.usageInternal!.healthStatus() : [] });
        return;
      }

      if (url.pathname === "/v2/source-observations" && method === "POST") {
        this.requireStaticToken(request, this.config.sourceToken);
        const { changed, observation } = this.observations.ingest(observationInput(await this.readJson(request)));
        const result = { changed, observation };
        if (result.changed) {
          this.hookStatus.set(sourceIdentityKey(observation, observation.native_id), { at: Date.parse(observation.source_observed_at), status: observation.status });
        }
        // 与 adapter 入库同一口径：成为当前事实的上报证明该来源实例可达；重复与迟到观测不推进健康水位。
        if (result.changed) {
          const { source_id, instance_id, host_id } = result.observation;
          this.observations.setHealth({ source_id, instance_id, host_id }, "healthy", result.observation.source_observed_at);
        }
        const attention = await this.bridgeAttention(result.changed, result.observation);
        void this.presentation?.pump();
        this.sendJson(response, result.changed ? 201 : 200, { ...result, ...(attention === null ? {} : { attention }) });
        return;
      }
      if (method === "GET" && ["/v2/source-observations", "/v2/owner/source-observations"].includes(url.pathname)) {
        let deviceId: string | undefined;
        if (url.pathname.includes("/owner/")) this.requireStaticToken(request, this.config.ownerToken);
        else deviceId = this.requireDevice(request, "activity:view").id;
        this.sendJson(response, 200, { observations: this.observations.list(deviceId),
          ...(deviceId === undefined ? { health: this.observations.health() } : { granted: this.sourceTasksGranted(deviceId) }) });
        return;
      }

      const staticFile = this.staticFile(url.pathname);
      if (method === "GET" && staticFile !== null) {
        response.statusCode = 200;
        response.setHeader("Content-Type", staticFile.contentType);
        response.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' ws: wss:; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        );
        response.end(staticFile.content);
        return;
      }

      this.bindRestProtocol(request, response);

      if (method === "POST" && url.pathname === "/v1/events") {
        this.requireStaticToken(request, this.config.sourceToken);
        this.assertContentTypeMatchesProtocol(request, this.restProtocol(response));
        const body = this.requireObject(await this.readJson(request));
        if (Object.prototype.hasOwnProperty.call(body, "source")) {
          throw new HttpError(400, "source 不可由客户端指定");
        }
        const protocol = this.restProtocol(response);
        if (protocol === "1.1.0") {
          this.assertOnlyKeys(body, [
            "title",
            "body",
            "correlation_id",
            "urgency",
            "sensitivity",
            "presentation_request",
            "actions",
          ]);
        } else {
          this.assertOnlyKeys(body, ["title", "body", "correlation_id"]);
        }
        const title = this.requireText(body.title, "title", 200);
        const text = this.requireText(body.body, "body", 10_000);
        const correlationId = this.optionalUuid(body.correlation_id, "correlation_id");
        const input: CreateActivityInput = {
          title,
          body: text,
          sourceId: "webhook",
          ...(correlationId === undefined ? {} : { correlationId }),
        };
        if (protocol === "1.1.0") {
          if (Object.prototype.hasOwnProperty.call(body, "urgency")) {
            input.urgency = this.parseUrgency(body.urgency);
          }
          if (Object.prototype.hasOwnProperty.call(body, "sensitivity")) {
            input.sensitivity = this.parseSensitivity(body.sensitivity);
          }
          if (Object.prototype.hasOwnProperty.call(body, "presentation_request")) {
            input.presentationRequest = this.parsePresentationRequest(
              body.presentation_request,
            );
          }
          if (Object.prototype.hasOwnProperty.call(body, "actions")) {
            input.actions = this.parseActivityActions(body.actions);
          }
        }
        const { delivered, result, routing, warnings } = await this.createAndDeliver(input);
        this.sendJson(response, 201, {
          activity: delivered,
          event: result.event,
          routing: {
            context: routing.context,
            channels: routing.channels,
            targets: routing.targets,
            presentation_by_target: routing.presentation_by_target,
            action_policy_by_target: routing.action_policy_by_target,
            reasons: routing.reasons,
            event_id: routing.event.event_id,
          },
          warnings,
        });
        return;
      }

      const callbackMatch = url.pathname.match(
        /^\/v1\/callbacks\/(ntfy|mac)\/([0-9a-f-]{36})\/([a-f0-9]{64})$/,
      );
      if (method === "OPTIONS" && callbackMatch !== null) {
        this.setCallbackCors(response, callbackMatch[1]);
        response.statusCode = 204;
        response.end();
        return;
      }
      if (callbackMatch !== null && method === "POST") {
        const channel = callbackMatch[1] as CallbackChannel;
        const activityId = callbackMatch[2];
        const signature = callbackMatch[3];
        if (
          activityId === undefined ||
          signature === undefined ||
          this.config.callback === null ||
          !verifyCallback(
            this.config.callback.secret,
            channel,
            activityId,
            signature,
          )
        ) {
          throw new HttpError(401, "回调签名无效");
        }
        const surfaceId = channel === "ntfy" ? "ntfy-mobile" : "mac-notification";
        const result = this.activities.acknowledgeDelivery(
          activityId,
          surfaceId,
        );
        if (result.changed) {
          this.broadcastForActivity(result.activity, {
            type: "activity.delivery.updated",
            activity: result.activity,
            event: result.event,
          });
        }
        this.setCallbackCors(response, channel);
        this.sendJson(response, 200, {
          activity_id: activityId,
          delivery_status: result.deliveryStatus,
          activity_status: result.activity.status,
        });
        return;
      }

      if (url.pathname === "/v1/context" && method === "GET") {
        this.requireStaticToken(request, this.config.ownerToken);
        this.sendJson(response, 200, this.routing.getContext());
        return;
      }

      if (url.pathname === "/v1/context" && method === "POST") {
        this.requireStaticToken(request, this.config.ownerToken);
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["context"]);
        const result = this.routing.setContext(this.parseContext(body.context));
        for (const [socket, session] of this.sessions) {
          if (session.authenticated) this.sendSocket(socket, { type: "notification.policy.changed" });
        }
        this.sendJson(response, 200, {
          context: result.state,
          event_id: result.event.event_id,
        });
        return;
      }

      const whyMatch = url.pathname.match(
        /^\/v1\/activities\/([0-9a-f-]{36})\/why$/,
      );
      if (method === "GET" && whyMatch !== null) {
        this.requireStaticToken(request, this.config.ownerToken);
        const activityId = whyMatch[1];
        if (activityId === undefined) {
          throw new HttpError(400, "Activity id 缺失");
        }
        const activity = this.requireActivity(activityId);
        const explanation = this.routing.why(activity);
        if (explanation === null) {
          throw new HttpError(404, "路由决策不存在");
        }
        this.sendJson(response, 200, explanation);
        return;
      }

      const approvalMatch = url.pathname.match(
        /^\/v1\/pairings\/([0-9]{6})\/approve$/,
      );
      if (method === "POST" && approvalMatch !== null) {
        this.requireStaticToken(request, this.config.ownerToken);
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["role", "scopes", "target", "profile"]);
        const role = this.parseRole(body.role);
        const scopes = parseScopes(body.scopes);
        this.assertRoleScopes(role, scopes);
        const target = this.parseTarget(body.target);
        const ownerProfile = Object.prototype.hasOwnProperty.call(body, "profile")
          ? this.parseOwnerProfile(body.profile)
          : null;
        const code = approvalMatch[1];
        if (code === undefined) {
          throw new HttpError(400, "配对码缺失");
        }
        const hasImPairings = this.store.database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='feishu_pairings'").get();
        if (hasImPairings && this.store.database.prepare("SELECT 1 FROM feishu_pairings WHERE code=?").get(code)) throw new HttpError(409, "飞书绑定须在飞书管理入口核对受众并显式授权");
        const token = issueToken();
        const approvedAt = new Date().toISOString();
        const approved = this.store.runInTransaction(() => {
          const created = this.store.approvePairing(
            code,
            role,
            target,
            scopes,
            hashToken(token),
            approvedAt,
          );
          this.authorization.rebind(created.id);
          const result = ownerProfile === null ? created : this.applyOwnerProfileOverride(created.id, ownerProfile);
          if (scopes.includes("consumption:glance") && !consumptionGlanceEligible(result, null)) throw new HttpError(400, "当前设备不允许查看消耗概览");
          if (scopes.includes("consumption:view") && !consumptionEligible(result, null)) throw new HttpError(400, "当前设备不允许查看AI消耗");
          return result;
        });
        const device = approved;
        const event = this.requireServices().journal.append({
          schemaVersion: "1.1.0",
          correlationId: randomUUID(),
          type: "pairing.approved",
          source: { id: "owner", kind: "owner" },
          subject: { kind: "device", id: device.id },
          security: {
            sourceTrust: "owner",
            actionRisk: "L2",
            sideEffectAllowed: true,
          },
          payload: {
            kind: "inline",
            content_type: "application/json",
            data: {
              device_id: device.id,
              role: device.role,
              target: device.target,
              scopes: device.scopes,
              approved_by: "owner",
            },
          },
          occurredAt: approvedAt,
        });
        this.notifyPairingApproved(code, device, token);
        const approvalBody: Record<string, unknown> = {
          device_id: device.id,
          role: device.role,
          target: device.target,
          scopes: device.scopes,
          token,
          event_id: event.event_id,
        };
        if (this.restProtocol(response) === "1.1.0") {
          approvalBody.protocol_version = device.protocol_version;
          approvalBody.capabilities = device.capabilities;
          approvalBody.profile = this.deviceProfile(device);
          approvalBody.profile_source = device.profile_source;
        }
        this.sendJson(response, 200, approvalBody);
        return;
      }

      if (method === "GET" && url.pathname === "/v1/pairings") {
        this.requireStaticToken(request, this.config.ownerToken);
        const pending = this.store.listPendingPairings(new Date().toISOString());
        this.sendJson(response, 200, {
          pairings:
            this.restProtocol(response) === "1.1.0"
              ? pending.map((pairing) => this.pairing11View(pairing))
              : pending,
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/devices") {
        this.requireStaticToken(request, this.config.ownerToken);
        this.sendJson(response, 200, {
          devices: this.store.listDevices(),
        });
        return;
      }

      const deviceActionMatch = url.pathname.match(
        /^\/v1\/devices\/([a-z0-9][a-z0-9-]{1,62})\/(revoke|rotate)$/,
      );
      if (method === "POST" && deviceActionMatch !== null) {
        this.requireStaticToken(request, this.config.ownerToken);
        const deviceId = deviceActionMatch[1];
        const action = deviceActionMatch[2];
        if (deviceId === undefined || action === undefined) {
          throw new HttpError(400, "设备 id 缺失");
        }
        const body = this.requireObject(await this.readJsonAllowEmpty(request));
        this.assertOnlyKeys(body, []);
        const occurredAt = new Date().toISOString();
        if (action === "revoke") {
          const envelope = this.requireServices().journal.prepare({
            schemaVersion: "1.0.0",
            correlationId: randomUUID(),
            type: "device.revoked",
            source: { id: "owner", kind: "owner" },
            subject: { kind: "device", id: deviceId },
            security: {
              sourceTrust: "owner",
              actionRisk: "L2",
              sideEffectAllowed: true,
            },
            payload: {
              kind: "inline",
              content_type: "application/json",
              data: {
                device_id: deviceId,
                action: "revoke",
                owner: "owner",
                revoked_at: occurredAt,
              },
            },
            occurredAt,
          });
          const device = this.store.revokeDevice(deviceId, occurredAt, envelope);
          this.invalidateDeviceSessions(device.id, "设备认证已失效");
          this.persistJournal(envelope);
          this.sendJson(response, 200, { device, event_id: envelope.event_id });
          return;
        }
        const token = issueToken();
        const envelope = this.requireServices().journal.prepare({
          schemaVersion: "1.0.0",
          correlationId: randomUUID(),
          type: "device.token_rotated",
          source: { id: "owner", kind: "owner" },
          subject: { kind: "device", id: deviceId },
          security: {
            sourceTrust: "owner",
            actionRisk: "L2",
            sideEffectAllowed: true,
          },
          payload: {
            kind: "inline",
            content_type: "application/json",
            data: {
              device_id: deviceId,
              action: "rotate",
              owner: "owner",
              rotated_at: occurredAt,
            },
          },
          occurredAt,
        });
        const device = this.store.rotateDevice(
          deviceId,
          hashToken(token),
          occurredAt,
          envelope,
        );
        this.invalidateDeviceSessions(device.id, "设备认证已失效");
        this.persistJournal(envelope);
        this.sendJson(response, 200, { device, token, event_id: envelope.event_id });
        return;
      }

      const grantMatch = url.pathname.match(/^\/v1\/owner\/devices\/([^/]+)\/query-grant$/);
      if (grantMatch !== null && (method === "PUT" || method === "GET")) {
        this.requireStaticToken(request, this.config.ownerToken);
        const id = decodeURIComponent(grantMatch[1]!);
        if (method === "PUT") {
          const before = this.authorization.description(id);
          const grant = parseQueryGrant(await this.readJson(request));
          const current = this.authorization.description(id);
          if (before.binding_id !== current.binding_id || before.generation !== current.generation) throw new HttpError(409, "授权已变化，请刷新后重试");
          this.authorization.replace(id, grant);
          this.invalidateDeviceSessions(id, "设备认证已失效");
        }
        response.setHeader("Cache-Control", "no-store");
        this.sendJson(response, 200, { authorization: this.authorization.description(id) });
        return;
      }
      const bridgeMatch = url.pathname.match(/^\/v1\/owner\/devices\/([^/]+)\/parent$/);
      if (bridgeMatch !== null && method === "PUT") {
        this.requireStaticToken(request, this.config.ownerToken);
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["parent_id"]);
        const id = decodeURIComponent(bridgeMatch[1]!);
        this.authorization.bindChild(id, this.requireText(body.parent_id, "parent_id", 256));
        this.invalidateDeviceSessions(id, "设备认证已失效");
        this.sendJson(response, 200, { authorization: this.authorization.description(id) });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/activities") {
        const device = this.requireDevice(request, "activity:view");
        const scope = url.searchParams.get("scope");
        if (scope === null) {
          const activities = this.listDeviceInbox(device.id);
          this.sendJson(response, 200, { activities });
          return;
        }
        if (scope !== "history") {
          throw new HttpError(400, "不支持的 scope，仅支持 history");
        }
        this.sendJson(response, 200, {
          activities: this.historyForDevice(device.id),
        });
        return;
      }

      const readMatch = url.pathname.match(
        /^\/v1\/activities\/([0-9a-f-]{36})\/read$/,
      );
      if (method === "POST" && readMatch !== null) {
        const device = this.requireDevice(request, "activity:read");
        const activityId = readMatch[1];
        if (activityId === undefined) {
          throw new HttpError(400, "Activity id 缺失");
        }
        this.requireDeviceActivity(device, activityId);
        const result = this.activities.markRead(activityId, device.id);
        if (result.changed) {
          this.broadcastForActivity(result.activity, {
            type: "activity.updated",
            activity: result.activity,
            event: result.event,
          });
        }
        this.sendJson(response, 200, this.deviceFacingActivityEvent(device.id, result));
        return;
      }

      const dismissMatch = url.pathname.match(
        /^\/v1\/activities\/([0-9a-f-]{36})\/dismiss$/,
      );
      if (method === "POST" && dismissMatch !== null) {
        const device = this.requireDevice(request, "activity:read");
        const activityId = dismissMatch[1];
        if (activityId === undefined) {
          throw new HttpError(400, "Activity id 缺失");
        }
        this.requireDeviceActivity(device, activityId);
        const result = this.activities.dismiss(activityId, device.id);
        if (result.changed) {
          this.broadcastForActivity(result.activity, {
            type: "activity.updated",
            activity: result.activity,
            event: result.event,
          });
        }
        this.sendJson(response, 200, this.deviceFacingActivityEvent(device.id, result));
        return;
      }

      if (method === "POST" && url.pathname === "/v1/replies") {
        const device = this.requireDevice(request, "reply:create");
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["text", "activity_id", "request_id"]);
        const text = this.requireText(body.text, "text", 4_000);
        const activityId = this.optionalUuid(body.activity_id, "activity_id");
        const requestId = this.optionalUuid(body.request_id, "request_id");
        this.requireDevice(request, "reply:create");
        if (activityId !== undefined) this.requireDeviceActivity(device, activityId);
        const correlationId =
          activityId === undefined
            ? randomUUID()
            : this.requireActivity(activityId).correlation_id;
        const result = this.activities.recordReply({
          correlationId,
          deviceId: device.id,
          text,
          ...(activityId === undefined ? {} : { activityId }),
          ...(requestId === undefined ? {} : { requestId }),
        });
        this.sendJson(response, 202, {
          reply: result.reply,
          event: result.event,
          destination: "test-inbox",
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/quota") {
        response.setHeader("Cache-Control", "no-store");
        let deviceId: string | undefined;
        if (typeof request.headers["x-octo-device-id"] === "string") {
          deviceId = this.requireDevice(request, "quota:view").id;
        } else {
          this.requireStaticToken(request, this.config.ownerToken);
        }
        this.sendJson(response, 200, { quota: deviceId === undefined ? this.quotaProjection() : this.quotaForDevice(deviceId) });
        return;
      }

      if (url.pathname.startsWith("/v2/agent-control/")) {
        this.requireStaticToken(request, this.config.ownerToken);
        const service = this.agentInputInternal!;
        if (method === "GET" && url.pathname === "/v2/agent-control/projects") {
          this.sendJson(response, 200, { projects: service.ownerProjects() });
          return;
        }
        if (method === "GET" && url.pathname === "/v2/agent-control/unknown") {
          this.sendJson(response, 200, { messages: service.unknowns() });
          return;
        }
        if (method !== "POST") throw new HttpError(405, "仅支持 POST");
        const body = await this.readJson(request);
        if (url.pathname === "/v2/agent-control/projects") this.sendJson(response, 201, service.register(body));
        else if (url.pathname === "/v2/agent-control/prepare") this.sendJson(response, 200, await service.prepare(body));
        else if (url.pathname === "/v2/agent-control/grants") { service.grant(body); this.sendJson(response, 200, { updated: true }); }
        else if (url.pathname === "/v2/agent-control/adopt") {
          const binding = this.requireObject(body);
          const observed = this.observations.list().find((o) => sourceIdentityKey(o, o.native_id) === binding.source_key);
          if (!observed || observed.source_id !== "codex" || observed.native_id !== binding.native_id) throw new HttpError(409, "来源身份与原生会话不匹配");
          this.sendJson(response, 201, await service.adopt(body));
        }
        else if (url.pathname === "/v2/agent-control/reconcile") this.sendJson(response, 200, await service.reconcile(body));
        else throw new HttpError(404, "接口不存在");
        return;
      }
      if (url.pathname.startsWith("/v2/agent-input/")) {
        if (!(request.socket as { encrypted?: boolean }).encrypted && !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress ?? "")) throw new HttpError(403, "项目提问需要设备 TLS 入口");
        const device = this.requireAssistantHttpDevice(request);
        const service = this.agentInputInternal!;
        response.setHeader("Cache-Control", "no-store");
        if (method === "GET" && url.pathname === "/v2/agent-input/catalog") {
          this.sendJson(response, 200, { protocol: "anyvia-agent-input/1", projects: service.projects(device.id), sessions: service.sessions(device.id) });
        } else if (method === "GET" && url.pathname === "/v2/agent-input/queue") {
          this.sendJson(response, 200, service.messages(device.id, controlText(url.searchParams.get("session_id"))));
        } else if (method === "GET" && url.pathname === "/v2/agent-input/request") {
          this.sendJson(response, 200, controlMessageView(service.get(device.id, controlText(url.searchParams.get("request_id")))));
        } else if (method === "POST" && url.pathname === "/v2/agent-input/requests") {
          const body = await this.readJson(request);
          this.requireAssistantHttpDevice(request);
          this.sendJson(response, 202, controlMessageView(service.submit(device.id, body)));
        } else if (method === "POST" && url.pathname === "/v2/agent-input/actions") {
          const body = await this.readJson(request);
          this.requireAssistantHttpDevice(request);
          this.sendJson(response, 200, controlMessageView(await service.action(device.id, body)));
        } else throw new HttpError(404, "接口不存在");
        return;
      }

      if (method === "POST" && url.pathname === "/v1/assistant/turns") {
        const device = this.requireAssistantHttpDevice(request);
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["conversation_id", "turn_id", "text", "channel"]);
        const conversationId = this.requireUuid(body.conversation_id, "conversation_id");
        const turnId = this.requireUuid(body.turn_id, "turn_id");
        const text = this.requireText(body.text, "text", AUDIO_MAX_TEXT_LENGTH);
        const channel = this.requireAssistantChannel(body.channel);
        const llm = await this.understandUtterance(device.id, text);
        const current = this.store.getDevice(device.id);
        if (!assistantIdentityStillValid({
          ready: this.ready, current, expectedTokenHash: device.token_hash,
          authorizationActive: this.authorization.active(device.id),
          requiredScopes: ["activity:view", "quota:view"],
        })) {
          throw new HttpError(401, "设备认证失败");
        }
        const reply = this.assistant.turn(this.assistantDevice(current!), {
          conversationId, turnId, text, ...(llm?.intent ? { intent: llm.intent } : {}),
        });
        this.logVoice({
          event: "voice.turn", channel, device_id: device.id, conversation_id: conversationId, turn_id: turnId,
          intent: reply.intent, status: reply.status, ...(reply.error === undefined ? {} : { code: reply.error.code }),
          ...(reply.replayed === undefined ? {} : { replayed: true }),
          intent_source: llm === null ? "rules" : llm.intent !== null && llm.intent.kind !== "unknown" ? "llm" : "rules_fallback",
          ...(llm === null ? {} : { llm_reason: llm.reason, llm_ms: llm.ms, ...(llm.reason === "http_error" ? { llm_status: llm.status } : {}) }),
        });
        if (reply.status === "failed" && reply.error?.code === "rate_limited") {
          throw new HttpError(429, reply.error.message, { error: { code: "rate_limited" } });
        }
        this.rememberSpeech(current!, channel, false, reply);
        this.sendJson(response, 200, reply);
        return;
      }

      if (method === "POST" && url.pathname === "/v1/assistant/confirmations") {
        const device = this.requireDevice(request, "activity:view");
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["conversation_id", "turn_id", "confirmation_id", "option", "channel"]);
        const conversationId = this.requireUuid(body.conversation_id, "conversation_id");
        const turnId = this.requireUuid(body.turn_id, "turn_id");
        const confirmationId = this.requireUuid(body.confirmation_id, "confirmation_id");
        if (body.option !== "confirm" && body.option !== "cancel") throw new HttpError(400, "option 必须是 confirm 或 cancel");
        const channel = this.requireAssistantChannel(body.channel);
        const current = this.store.getDevice(device.id);
        if (!assistantIdentityStillValid({
          ready: this.ready, current, expectedTokenHash: device.token_hash,
          authorizationActive: this.authorization.active(device.id),
        })) {
          throw new HttpError(401, "设备认证失败");
        }
        const result = this.assistant.confirm(this.assistantDevice(current!), {
          conversationId, turnId, confirmationId, option: body.option,
        });
        this.logVoice({
          event: "voice.confirm", channel, device_id: device.id, conversation_id: conversationId, turn_id: turnId,
          option: body.option, status: result.status,
          ...(result.code === undefined ? {} : { code: result.code }),
          ...(result.duplicate === undefined ? {} : { duplicate: true }),
        });
        this.rememberSpeech(current!, channel, false, result);
        this.sendJson(response, 200, result);
        return;
      }

      if (method === "GET" && url.pathname === "/v1/assistant/status") {
        if (typeof request.headers["x-octo-device-id"] === "string") {
          const device = this.requireDevice(request, "activity:view");
          this.sendJson(response, 200, this.assistantStatusBody(device));
          return;
        }
        this.requireStaticToken(request, this.config.ownerToken);
        this.sendJson(response, 200, {
          protocol: ASSISTANT_PROTOCOL,
          intent: this.config.assistantLlm ? "llm" : "rules",
          stt: { ...describeSttCommand(this.config.stt ?? { command: null, timeoutMs: 0 }), ...this.sttStats, inflight: this.sttInflight.size },
          audio_sessions: this.audioSessions.size,
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/test-inbox") {
        this.requireStaticToken(request, this.config.ownerToken);
        this.sendJson(response, 200, { replies: this.activities.listReplies() });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/owner/activities") {
        this.requireStaticToken(request, this.config.ownerToken);
        this.preferOwnerProtocol(request, response);
        const status = this.parseOwnerStatus(url.searchParams.get("status"));
        const limit = this.parseOwnerLimit(url.searchParams.get("limit"));
        const cursorParam = url.searchParams.get("cursor");
        const cursor =
          cursorParam === null || cursorParam.length === 0 ? null : cursorParam;
        const result = this.activities.listOwner({ status, limit, cursor });
        this.sendJson(response, 200, result);
        return;
      }

      const ownerDetailMatch = url.pathname.match(
        /^\/v1\/owner\/activities\/([0-9a-f-]{36})$/,
      );
      if (method === "GET" && ownerDetailMatch !== null) {
        this.requireStaticToken(request, this.config.ownerToken);
        this.preferOwnerProtocol(request, response);
        const activityId = ownerDetailMatch[1];
        if (activityId === undefined) {
          throw new HttpError(400, "Activity id 缺失");
        }
        const activity = this.activities.get(activityId);
        if (activity === null) {
          throw new HttpError(404, "Activity 不存在");
        }
        this.sendJson(response, 200, { activity });
        return;
      }

      throw new HttpError(404, "未找到接口");
    } catch (error) {
      const client = this.typedClientError(error);
      if (client !== null) {
        this.sendJson<ErrorBody>(response, client.status, {
          error: client.message,
          ...client.payload,
        });
        return;
      }
      this.logInternalError(error);
      this.sendJson<ErrorBody>(response, 500, { error: "网关内部错误" });
    }
  }

  private acceptSocket(socket: WebSocket, consumptionOffered = false): void {
    if (!this.ready) {
      socket.close(1013, "gateway not ready");
      return;
    }
    const authTimer = setTimeout(() => {
      socket.close(4001, "authentication timeout");
    }, 10_000);
    const session: ClientSession = { authenticated: false, authTimer };
    this.sessions.set(socket, session);
    socket.on("message", (data) => {
      this.handleSocketMessage(socket, data);
    });
    socket.on("close", () => {
      clearTimeout(session.authTimer);
      this.sessions.delete(socket);
    });
    socket.on("error", () => {
      socket.close();
    });
    this.sendSocket(socket, {
      type: "hello",
      protocol_version: "1.1.0",
      authentication: ["pair.request", "auth"],
      capabilities: HELLO_CAPABILITIES.filter((cap) => cap !== "consumption_v1" || consumptionOffered),
      activity_schema: "1.1.0",
      event_schema: "1.1.0",
    });
  }

  private handleSocketMessage(socket: WebSocket, data: RawData): void {
    try {
      if (!this.ready) {
        throw new HttpError(503, "网关尚未就绪");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.toString()) as unknown;
      } catch {
        throw new HttpError(400, "消息格式错误");
      }
      const message = this.requireObject(parsed);
      const type = this.requireText(message.type, "type", 64);
      if (this.deviceSockets.has(socket) && !deviceSocketAllowed(type)) throw new HttpError(403, '设备入口仅支持查询与读态');
      const session = this.sessions.get(socket);
      if (session === undefined) {
        socket.close(1011, "session missing");
        return;
      }

      if (!session.authenticated && type === "pair.request") {
        this.handlePairRequest(socket, session, message);
        return;
      }
      if (!session.authenticated && type === "auth") {
        this.handleSocketAuth(socket, session, message);
        return;
      }
      if (!session.authenticated || session.deviceId === undefined) {
        throw new HttpError(401, "设备尚未认证");
      }

      const device = this.store.getDevice(session.deviceId);
      if (device !== null && device.revoked_at !== null) {
        throw new SocketAuthError("device_revoked");
      }
      if (
        device === null ||
        session.tokenHash === undefined ||
        device.token_hash !== session.tokenHash ||
        !this.authorization.active(device.id) ||
        session.authorizationFingerprint !== this.authorization.fingerprint(device.id)
      ) {
        throw new SocketAuthError("auth_failed");
      }

      if (type === "activity.read") {
        this.requireScope(device, "activity:read");
        const activityId = this.requireUuid(message.activity_id, "activity_id");
        this.requireDeviceActivity(device, activityId);
        const result = this.activities.markRead(activityId, device.id);
        if (result.changed) {
          this.broadcastForActivity(result.activity, {
            type: "activity.updated",
            activity: result.activity,
            event: result.event,
          });
        }
        return;
      }
      if (type === "activity.dismiss") {
        this.requireScope(device, "activity:read");
        const activityId = this.requireUuid(message.activity_id, "activity_id");
        this.requireDeviceActivity(device, activityId);
        const result = this.activities.dismiss(activityId, device.id);
        if (result.changed) {
          this.broadcastForActivity(result.activity, {
            type: "activity.updated",
            activity: result.activity,
            event: result.event,
          });
        }
        return;
      }
      if (type === "reply.submit") {
        this.requireScope(device, "reply:create");
        const text = this.requireText(message.text, "text", 4_000);
        const activityId = this.optionalUuid(message.activity_id, "activity_id");
        const requestId = this.optionalUuid(message.request_id, "request_id");
        if (activityId !== undefined) this.requireDeviceActivity(device, activityId);
        const correlationId =
          activityId === undefined
            ? randomUUID()
            : this.requireActivity(activityId).correlation_id;
        const result = this.activities.recordReply({
          correlationId,
          deviceId: device.id,
          text,
          ...(activityId === undefined ? {} : { activityId }),
          ...(requestId === undefined ? {} : { requestId }),
        });
        this.sendSocket(socket, {
          type: "reply.accepted",
          request_id: result.reply.request_id,
          reply: result.reply,
          event: result.event,
          destination: "test-inbox",
        });
        return;
      }
      if (type === "agent-input.audio.begin") {
        this.assertOnlyKeys(message, ["type", "audio_id", "codec", "sample_rate", "channels", "duration_ms", "conversation_id", "turn_id"]);
        this.requireUuid(message.conversation_id, "conversation_id");
        this.requireUuid(message.turn_id, "turn_id");
        if (this.agentInputInternal!.projects(device.id).length === 0) throw new HttpError(403, "没有项目提问授权");
        this.handleAudioBegin(device, { ...message, type: "audio.begin" });
        const audio = this.audioSessions.get(String(message.audio_id));
        if (audio) audio.transcribeOnly = true;
        return;
      }

      if (type === "audio.begin") {
        this.requireAudioBeginScope(device, message);
        this.handleAudioBegin(device, message);
        return;
      }
      if (type === "audio.chunk") {
        this.requireAudioSessionScope(device, message);
        this.handleAudioChunk(socket, device, message);
        return;
      }
      if (type === "audio.end") {
        this.requireAudioSessionScope(device, message);
        this.handleAudioEnd(socket, device, message);
        return;
      }
      if (type === "audio.cancel") {
        this.requireAudioSessionScope(device, message);
        this.handleAudioCancel(socket, device, message);
        return;
      }
      if (type === "assistant.status") {
        this.handleAssistantStatus(socket, device, message);
        return;
      }
      if (type === "assistant.turn") {
        this.requireScope(device, "activity:view");
        this.handleAssistantTurn(socket, device, message);
        return;
      }
      if (type === "assistant.confirm") {
        this.requireScope(device, "activity:view");
        this.handleAssistantConfirm(socket, device, message);
        return;
      }
      if (type === "assistant.cancel") {
        this.handleAssistantCancel(socket, device, message);
        return;
      }
      if (type === "ping") {
        this.sendSocket(socket, { type: "pong", now: new Date().toISOString() });
        return;
      }
      throw new HttpError(400, "未知 WS 消息类型");
    } catch (error) {
      if (error instanceof SocketAuthError) {
        this.rejectSocketAuth(socket, error);
        return;
      }
      if (error instanceof SocketNegotiationError) {
        this.rejectSocketNegotiation(socket, error);
        return;
      }
      this.sendSocket(socket, { type: "error", error: this.socketErrorMessage(error) });
    }
  }

  private socketErrorMessage(error: unknown): string {
    const client = this.typedClientError(error);
    if (client !== null) {
      return client.message;
    }
    this.logInternalError(error);
    return "网关内部错误";
  }

  private typedClientError(
    error: unknown,
  ): { status: number; message: string; payload: Record<string, unknown> } | null {
    if (error instanceof SyncReset) return { status: 409, message: error.message, payload: { code: "resync_required", reason: error.reason } };
    if (error instanceof HttpError) {
      return { status: error.status, message: error.message, payload: error.payload };
    }
    if (error instanceof ClientError) {
      return { status: error.status, message: error.message, payload: {} };
    }
    return null;
  }

  private configuredSecrets(): string[] {
    const secrets = [this.config.sourceToken, this.config.ownerToken];
    if (this.config.feishu) secrets.push(this.config.feishu.appSecret);
    if (this.config.callback !== null) {
      secrets.push(this.config.callback.secret);
    }
    if (this.config.ntfy !== null) {
      secrets.push(this.config.ntfy.callbackSecret);
      if (this.config.ntfy.accessToken !== undefined) {
        secrets.push(this.config.ntfy.accessToken);
      }
    }
    return secrets;
  }

  private sanitizeGatewayText(error: unknown, fallback: string): string {
    return redactErrorMessage(error, fallback, this.configuredSecrets());
  }

  private logInternalError(error: unknown): void {
    const message = this.sanitizeGatewayText(error, "网关内部错误");
    process.stderr.write(
      `${JSON.stringify({ level: "error", event: "gateway.internal", message })}\n`,
    );
  }

  private handlePairRequest(
    socket: WebSocket,
    session: ClientSession,
    message: Record<string, unknown>,
  ): void {
    this.assertOnlyKeys(message, [
      "type",
      "device_id",
      "label",
      "protocol_version",
      "capabilities",
      "profile",
    ]);
    const deviceId = this.requireDeviceId(message.device_id);
    const label = this.requireText(message.label, "label", 80);
    const existing = this.store.getDevice(deviceId);
    const selected = this.selectWsSession(message, existing, true);
    if (existing !== null && existing.revoked_at === null) {
      throw new HttpError(409, "设备已配对，请使用已有 token 认证");
    }
    const requestedProfile = Object.prototype.hasOwnProperty.call(message, "profile")
      ? this.parseRequestedProfile(message.profile)
      : null;
    session.protocol_version = selected.protocol;
    session.capabilities = selected.capabilities;

    const protocolStored = Object.prototype.hasOwnProperty.call(message, "protocol_version")
      ? selected.protocol
      : null;
    const capabilitiesStored = Object.prototype.hasOwnProperty.call(message, "capabilities")
      ? JSON.stringify(selected.capabilities)
      : null;
    const pending = this.store
      .listPendingPairings(new Date().toISOString())
      .find((pairing) => pairing.device_id === deviceId);
    if (
      pending !== undefined &&
      this.pairingRequestTuple({
        deviceId,
        label,
        protocol: selected.protocol,
        capabilities: selected.capabilities,
        profileJson: requestedProfile,
      }) === this.storedPairingTuple(pending)
    ) {
      clearTimeout(session.authTimer);
      session.authTimer = setTimeout(() => {
        socket.close(4001, "pairing approval timeout");
      }, this.config.pairingTtlMs);
      session.pendingCode = pending.code;
      this.sendPairingRequired(socket, pending, selected, requestedProfile, null);
      return;
    }

    let code = "";
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const candidate = createPairingCode();
      if (this.store.getPairing(candidate) === null) {
        code = candidate;
        break;
      }
    }
    if (code.length === 0) {
      throw new Error("无法生成唯一配对码");
    }

    const requestedAt = new Date().toISOString();
    const expiresAt = new Date(
      Date.parse(requestedAt) + this.config.pairingTtlMs,
    ).toISOString();
    this.store.createPairing({
      code,
      device_id: deviceId,
      label,
      requested_at: requestedAt,
      expires_at: expiresAt,
      approved_at: null,
      requested_protocol_version: protocolStored,
      requested_capabilities: capabilitiesStored,
      requested_profile: requestedProfile,
    });
    clearTimeout(session.authTimer);
    session.authTimer = setTimeout(() => {
      socket.close(4001, "pairing approval timeout");
    }, this.config.pairingTtlMs);
    session.pendingCode = code;
    const event = this.requireServices().journal.append({
      schemaVersion: "1.0.0",
      correlationId: randomUUID(),
      type: "pairing.requested",
      source: { id: deviceId, kind: "surface" },
      subject: { kind: "device", id: deviceId },
      security: {
        sourceTrust: "untrusted",
        actionRisk: "L0",
        sideEffectAllowed: false,
      },
      payload: {
        kind: "inline",
        content_type: "application/json",
        data: { device_id: deviceId, label, expires_at: expiresAt },
      },
      occurredAt: requestedAt,
    });
    this.sendPairingRequired(
      socket,
      {
        code,
        device_id: deviceId,
        label,
        requested_at: requestedAt,
        expires_at: expiresAt,
        approved_at: null,
        requested_protocol_version: protocolStored,
        requested_capabilities: capabilitiesStored,
        requested_profile: requestedProfile,
      },
      selected,
      requestedProfile,
      event.event_id,
    );
  }

  private handleSocketAuth(
    socket: WebSocket,
    session: ClientSession,
    message: Record<string, unknown>,
  ): void {
    this.assertOnlyKeys(message, [
      "type",
      "device_id",
      "token",
      "protocol_version",
      "capabilities",
    ]);
    const deviceId = this.requireDeviceId(message.device_id);
    const token = this.requireText(message.token, "token", 256);
    const device = this.store.getDevice(deviceId);
    if (device !== null && device.revoked_at !== null) {
      throw new SocketAuthError("device_revoked");
    }
    if (device === null || !tokenMatchesHash(token, device.token_hash)) {
      throw new SocketAuthError("auth_failed");
    }
    if (!this.authorization.active(deviceId)) throw new SocketAuthError("authorization_changed");
    this.requireScope(device, "activity:view");
    const selected = this.selectWsSession(message, device, false);
    let current = device;
    if (
      Object.prototype.hasOwnProperty.call(message, "protocol_version") ||
      Object.prototype.hasOwnProperty.call(message, "capabilities")
    ) {
      current = this.persistDeviceProtocol(device.id, selected.protocol, selected.capabilities);
    }
    session.authenticated = true;
    session.deviceId = deviceId;
    session.tokenHash = current.token_hash;
    session.authorizationFingerprint = this.authorization.fingerprint(current.id);
    session.protocol_version = selected.protocol;
    session.capabilities = selected.capabilities;
    delete session.pendingCode;
    clearTimeout(session.authTimer);
    const authOk: Record<string, unknown> = {
      type: "auth.ok",
      server_time: new Date().toISOString(),
      device: {
        id: current.id,
        label: current.label,
        role: current.role,
        target: current.target,
        scopes: current.scopes,
        ...(selected.protocol === "1.1.0"
          ? {
              ...this.deviceProfile(current),
              profile_source: current.profile_source,
              protocol_version: current.protocol_version,
              capabilities: current.capabilities,
            }
          : {}),
      },
    };
    if (selected.protocol === "1.1.0") {
      authOk.protocol_version = selected.protocol;
      authOk.capabilities = selected.capabilities;
      authOk.activity_schema = "1.1.0";
      authOk.event_schema = "1.1.0";
    }
    this.sendSocket(socket, authOk);
    this.sendSocket(socket, {
      type: "sync",
      activities: this.syncDevice(current.id),
      server_time: new Date().toISOString(),
    });
    if (current.scopes.includes("quota:view")) {
      this.sendSocket(socket, { type: "quota.sync", quota: this.quotaProjection() });
    }
  }

  private notifyPairingApproved(code: string, device: Device, token: string): void {
    for (const [socket, session] of this.sessions) {
      if (session.pendingCode !== code || socket.readyState !== WebSocket.OPEN) {
        continue;
      }
      const approved: Record<string, unknown> = {
        type: "pairing.approved",
        device_id: device.id,
        role: device.role,
        target: device.target,
        scopes: device.scopes,
        token,
      };
      if (session.protocol_version === "1.1.0") {
        approved.protocol_version = device.protocol_version;
        approved.capabilities = device.capabilities;
        approved.profile = this.deviceProfile(device);
        approved.profile_source = device.profile_source;
      }
      this.sendSocket(socket, approved);
    }
  }

  private isDeviceEligible(device: Device, activity: Activity): boolean {
    return this.authorization.cap(device.id, activity) !== null;
  }

  private presentationForDevice(activity: Activity, deviceId: string): PresentationCap | null {
    return this.authorization.cap(deviceId, activity);
  }

  private projectActivityForDevice(activity: Activity, deviceId: string): Activity {
    const projected = this.authorization.project(deviceId, activity);
    if (projected === null) throw new HttpError(403, "事项不在设备授权范围内");
    return projected;
  }

  private requireDeviceActivity(device: Device, activityId: string): Activity {
    const activity = this.activities.get(activityId);
    if (activity === null) throw new ClientError("Activity 不存在");
    if (this.authorization.cap(device.id, activity) === null) {
      throw new HttpError(403, "事项不在设备授权范围内");
    }
    return activity;
  }

  private projectEventForDevice(
    event: EventEnvelope,
    activity: Activity,
    deviceId: string,
  ): EventEnvelope {
    const presentation = this.presentationForDevice(activity, deviceId) ?? "summary";
    const device = this.store.getDevice(deviceId);
    if (device?.form_factor === "wearable" || this.authorization.description(deviceId).parent_id !== null) {
      return eventForPresentation(event, "summary", { ...activity, sensitivity: "high" });
    }
    return eventForPresentation(event, presentation, activity);
  }

  private deviceFacingActivityEvent(
    deviceId: string,
    result: { activity: Activity; event: EventEnvelope | null },
  ): { activity: Activity; event: EventEnvelope | null } {
    return {
      activity: this.projectActivityForDevice(result.activity, deviceId),
      event:
        result.event === null
          ? null
          : this.projectEventForDevice(result.event, result.activity, deviceId),
    };
  }

  private projectSocketMessageForDevice(message: unknown, deviceId: string): unknown {
    if (!isPlainRecord(message)) return message;
    const next: Record<string, unknown> = { ...message };
    if (isPlainRecord(message.activity)) {
      const activity = message.activity as unknown as Activity;
      next.activity = this.projectActivityForDevice(activity, deviceId);
      if (isPlainRecord(message.event)) {
        next.event = this.projectEventForDevice(
          message.event as unknown as EventEnvelope,
          activity,
          deviceId,
        );
      }
    }
    if (Array.isArray(message.activities)) {
      next.activities = message.activities.map((item) =>
        isPlainRecord(item)
          ? this.projectActivityForDevice(item as unknown as Activity, deviceId)
          : item,
      );
    }
    return next;
  }

  private projectEligibleActivities(
    deviceId: string,
    options: { history: boolean; publishOnly: boolean },
  ): Activity[] {
    this.authorization.ensure(deviceId);
    this.authorization.captureLegacy(deviceId);
    const device = this.store.getDevice(deviceId);
    if (device === null || !deviceRecordCanReceive(device)) {
      return [];
    }
    const projected: Activity[] = [];
    for (const activity of this.activities.list(options.history)) {
      if (!this.isDeviceEligible(device, activity)) continue;
      const presentation = this.presentationForDevice(activity, deviceId);
      if (options.publishOnly && !presentationAllowsPublish(presentation)) continue;
      let current = activity;
      if (!options.history) {
        const delivery = activity.deliveries.find(
          (item) => item.surface_id === deviceId,
        );
        if (delivery?.status !== "delivered" && delivery?.status !== "acknowledged") {
          current = this.activities.recordDelivery(activity.id, deviceId).activity;
        }
      }
      projected.push(this.projectActivityForDevice(current, deviceId));
    }
    return projected;
  }

  private listDeviceInbox(deviceId: string): Activity[] {
    return this.projectEligibleActivities(deviceId, {
      history: false,
      publishOnly: false,
    });
  }

  private syncDevice(deviceId: string): Activity[] {
    return this.projectEligibleActivities(deviceId, {
      history: false,
      publishOnly: this.authorization.description(deviceId).mode === "legacy",
    });
  }

  private historyForDevice(deviceId: string): Activity[] {
    return this.projectEligibleActivities(deviceId, {
      history: true,
      publishOnly: false,
    });
  }

  /** Shared create → route → broadcast → push → ntfy path for every newly created Activity. */
  private async createAndDeliver(input: CreateActivityInput): Promise<{
    delivered: Activity; result: ReturnType<ActivityService["create"]>; routing: ReturnType<RoutingService["decide"]>; warnings: string[];
  }> {
    const result = this.activities.create(input);
    const routing = this.routing.decide(result.activity);
    this.authorization.captureLegacy();
    let delivered = this.broadcastActivity(result.activity, result.event, routing.targets);
    await this.nativePush?.publish(result.activity, result.event.event_id);
    const warnings: string[] = [];
    const ntfyEndpoint = "channel:ntfy-mobile";
    if (this.ntfy !== null && routing.targets.includes(ntfyEndpoint)) {
      const presentation = routing.presentation_by_target[ntfyEndpoint] ?? "summary";
      try {
        await this.ntfy.publish(delivered, presentation);
        delivered = this.activities.recordDelivery(delivered.id, "ntfy-mobile").activity;
      } catch (error) {
        delivered = this.activities.recordDelivery(delivered.id, "ntfy-mobile", "failed").activity;
        warnings.push(this.sanitizeGatewayText(error, "ntfy 发布失败"));
      }
    }
    return { delivered, result, routing, warnings };
  }

  private async bridgeAttention(changed: boolean, observation: SourceObservation): Promise<{ activity_id: string } | null> {
    await this.attention?.pump();
    return changed ? this.attention?.activityFor(observation.observation_id) ?? null : null;
  }

  private broadcastActivity(
    activity: Activity,
    event: EventEnvelope,
    targets: string[],
  ): Activity {
    let current = activity;
    const deliveredDevices = new Set<string>();
    for (const [socket, session] of this.sessions) {
      if (
        socket.readyState !== WebSocket.OPEN ||
        !session.authenticated ||
        session.deviceId === undefined
      ) {
        continue;
      }
      const device = this.store.getDevice(session.deviceId);
      if (device === null || !deviceRecordCanReceive(device)) {
        continue;
      }
      if (
        !this.isDeviceEligible(device, current) ||
        !targets.includes(deviceEndpointId(device.id))
      ) {
        continue;
      }
      const presentation =
        this.presentationForDevice(current, device.id) ?? "summary";
      if (!presentationAllowsPublish(presentation)) {
        continue;
      }
      if (!deliveredDevices.has(device.id)) {
        current = this.activities.recordDelivery(activity.id, device.id).activity;
        deliveredDevices.add(device.id);
      }
      this.sendSocket(socket, {
        type: "activity.created",
        activity: activityForPresentation(current, presentation),
        event: eventForPresentation(event, presentation, current),
      });
    }
    return current;
  }

  private deviceCanReceive(deviceId: string): boolean {
    const device = this.store.getDevice(deviceId);
    return device !== null && deviceRecordCanReceive(device);
  }

  private persistJournal(envelope: EventEnvelope): void {
    const journal = this.requireServices().journal;
    try {
      journal.writeJsonl(envelope);
    } catch (error) {
      this.logInternalError(error);
      try {
        journal.reconcileJsonl();
      } catch (reconcileError) {
        this.logInternalError(reconcileError);
      }
    }
  }

  private invalidateDeviceSessions(deviceId: string, reason: string, preserveIdentity = false): void {
    for (const [audioId, audio] of this.audioSessions) {
      if (!this.audioSessionAuthorized(audio)) this.audioSessions.delete(audioId);
    }
    const failure = new SocketAuthError(
      reason === SOCKET_AUTH.auth_failed.error ? "auth_failed" : "device_revoked",
    );
    for (const [socket, session] of this.sessions) {
      if (session.deviceId !== deviceId && (session.deviceId === undefined ||
          (this.authorization.active(session.deviceId) &&
           session.authorizationFingerprint === this.authorization.fingerprint(session.deviceId)))) {
        continue;
      }
      const current = session.deviceId === undefined ? null : this.store.getDevice(session.deviceId);
      const changeOnly = current !== null && current.revoked_at === null &&
        current.token_hash === session.tokenHash && this.authorization.active(current.id);
      session.authenticated = false;
      delete session.deviceId;
      delete session.tokenHash;
      this.rejectSocketAuth(socket, changeOnly || preserveIdentity ? new SocketAuthError("authorization_changed") : failure);
    }
  }

  private rejectSocketAuth(socket: WebSocket, failure: SocketAuthError): void {
    if (socket.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      this.sendSocket(socket, {
        type: "error",
        error: failure.message,
        code: failure.code,
      });
    } catch {
      // 会话已标记失效；关闭失败不能恢复旧认证。
    }
    try {
      socket.close(failure.closeCode, failure.message);
    } catch {
      // ignore
    }
  }

  get quota(): QuotaSampler | null {
    return this.quotaSampler;
  }

  private startQuotaSampler(): void {
    const config = this.config.quota ?? {
      command: null,
      intervalMs: 300_000,
      timeoutMs: 90_000,
      staleMs: 900_000,
    };
    // 未配置采样命令时也创建 sampler，projection 才能如实报告 configured:false
    const sampler = new QuotaSampler({
      config,
      store: this.store,
      onUpdate: () => {
        this.broadcastQuotaUpdate();
      },
    });
    this.quotaSampler = sampler;
    sampler.start();
  }

  private startSessionScanner(): void {
    const config = this.config.sessionScan;
    if (config === undefined || !config.enabled) return;
    const scanner = new SessionScanner({
      config,
      ingest: async (input, activityAt) => {
        // Stop 等 hook 之后 transcript 没有新活动时，按文件年龄推断的 running/idle 不能覆盖 hook 状态，否则结束后会继续显示运行中约 2 分钟。
        const hook = this.hookStatus.get(sourceIdentityKey(input, input.native_id));
        if (hook !== undefined && hook.status !== input.status && activityAt !== undefined && activityAt <= hook.at + HOOK_STATUS_GRACE_MS) return;
        const { changed, observation } = this.observations.ingest(input);
        const result = { changed, observation };
        if (result.changed) {
          const { source_id, instance_id, host_id } = result.observation;
          this.observations.setHealth({ source_id, instance_id, host_id }, "healthy", result.observation.source_observed_at);
        }
        await this.bridgeAttention(result.changed, result.observation);
        void this.presentation?.pump();
      },
      ingestUsage: (fact) => {
        this.usageInternal?.ingest(fact);
      },
      forgetSubscriptionTokens: () => {
        this.usageInternal?.forgetSubscriptionTokens();
      },
    });
    this.sessionScanner = scanner;
    scanner.start();
  }

  private quotaProjection(): QuotaProjection {
    const config = this.config.quota;
    return buildProjection(this.store, new Date(), {
      staleMs: config?.staleMs ?? 900_000,
      intervalMs: config?.intervalMs ?? 300_000,
    });
  }

  private quotaForDevice(deviceId: string): QuotaProjection {
    const projection = this.quotaProjection();
    const device = this.store.getDevice(deviceId)!;
    const restricted = device.presentation_cap !== "full" || device.auth_class !== "strong" ||
      device.occasion !== "work" || device.form_factor === "wearable" || this.authorization.description(deviceId).parent_id !== null;
    return { ...projection, accounts: projection.accounts.flatMap((account) => {
      const windows = account.windows.filter((window) => this.authorization.quotaAllowed(deviceId,
        usageKey({ provider: account.provider, account: account.account, window: window.key, metric: "used_percent" })));
      if (windows.length === 0) return [];
      if (!restricted) return [{ ...account, windows }];
      return [{ provider: account.provider, account: hashToken(`${account.provider}:${account.account}`), label: "用量账号",
        windows: windows.map((window) => ({ ...window, title: null, reset_description: null, confidence: null })) }];
    }) };
  }

  private startAudioSweep(): void {
    if (this.audioSweepTimer !== null) return;
    this.audioSweepTimer = setInterval(() => {
      const now = Date.now();
      for (const [audioId, session] of this.audioSessions) {
        if (now - session.createdAtMs > AUDIO_SESSION_TTL_MS || now - session.lastActivityMs > AUDIO_IDLE_TIMEOUT_MS) {
          this.audioSessions.delete(audioId);
        }
      }
      this.assistantInternal?.sweep();
      this.presentation?.sweep();
    }, AUDIO_SWEEP_INTERVAL_MS);
    this.audioSweepTimer.unref();
    this.agentInputInternal?.start();
  }

  private stopAudioSweep(): void {
    if (this.audioSweepTimer !== null) {
      clearInterval(this.audioSweepTimer);
      this.audioSweepTimer = null;
    }
    this.audioSessions.clear();
    for (const inflight of this.sttInflight.values()) inflight.controller.abort();
    this.sttInflight.clear();
    this.assistantInternal?.clear();
  }

  private feishuUseCase<T>(operation: () => T): T {
    try { return operation(); }
    catch (error) { if (error instanceof HttpError) throw new ClientError(error.message,error.status); throw error; }
  }

  private feishuQuery(device: string, command: string, page: number): string {
    if (!this.authorization.active(device)) throw new HttpError(403, "授权已失效");
    let rows: unknown[];
    if (command === "/usage") {
      this.requireScope(this.store.getDevice(device)!, "quota:view");
      rows = this.usageInternal!.forDevice(device, this.authorization);
    } else if (command === "/unread") rows = this.assistantUnread(device).map(({id,title,status}) => ({id,title,status}));
    else rows = this.observations.list(device).filter((item) => command !== "/attention" || item.status === "needs_attention").map((item) => ({ key: sourceIdentityKey(item,item.native_id), title: item.title, status: item.status, availability: item.availability }));
    const selected = rows.slice((page - 1) * 5, page * 5);
    return selected.length ? `第 ${page} 页，每页最多5项。\n${JSON.stringify(selected)}` : "当前授权范围内暂无可显示记录。";
  }

  private feishuNotification(device: string, kind: string, target: string, version: string): { state: string; text: string; deliver?: boolean } | null {
    if (kind === "activity") {
      const raw = this.activities.get(target), item = raw && this.authorization.project(device, raw);
      if (!item || item.status !== "unread") return null;
      return { state: item.status, text: `事项 ${item.id}：${item.title}。可用 /read 或 /dismiss 加事项ID处理。` };
    }
    const item = this.observations.list(device).find((row) => sourceIdentityKey(row, row.native_id) === target);
    if (!item) return null;
    const observed = this.store.database.prepare("SELECT json_extract(data_json,'$.status') state FROM source_observations WHERE observation_id=? AND source_key=?").get(version,target) as {state:string} | undefined;
    if (!observed) return null;
    return { state: observed.state, deliver: ["needs_attention", "completed", "failed"].includes(observed.state), text: `授权任务状态：${observed.state}。请 /tasks 或 /attention 查询当前状态。` };
  }

  private get assistant(): AssistantService {
    if (this.assistantInternal === null) throw new Error("网关尚未就绪");
    return this.assistantInternal;
  }

  private assistantDevice(device: Device): AssistantDevice {
    return { id: device.id, tokenHash: device.token_hash, fingerprint: this.authorization.fingerprint(device.id), scopes: device.scopes };
  }

  private sourceTasksGranted(deviceId: string): boolean {
    const description = this.authorization.description(deviceId);
    return description.mode === "explicit" && description.grant.source_keys.length > 0;
  }

  /** 与 WS sync 相同的可见性规则，但不记录投递，查询本身不产生副作用。 */
  private assistantUnread(deviceId: string): Activity[] {
    const device = this.store.getDevice(deviceId);
    if (device === null || !deviceRecordCanReceive(device)) return [];
    const legacy = this.authorization.description(deviceId).mode === "legacy";
    return this.activities.list(false).flatMap((activity) => {
      if (activity.status !== "unread") return [];
      const cap = this.authorization.cap(deviceId, activity);
      if (cap === null || (legacy && !presentationAllowsPublish(cap))) return [];
      const projected = this.authorization.project(deviceId, activity);
      return projected === null ? [] : [projected];
    });
  }

  private executeAssistantAction(deviceId: string, action: "activity.read" | "activity.dismiss", activityId: string): { changed: boolean; activity: Activity } {
    const device = this.store.getDevice(deviceId);
    if (device === null || device.revoked_at !== null || !this.authorization.active(deviceId)) {
      throw new HttpError(401, "设备认证失败");
    }
    this.requireScope(device, "activity:read");
    this.requireDeviceActivity(device, activityId);
    const result = action === "activity.read"
      ? this.activities.markRead(activityId, device.id)
      : this.activities.dismiss(activityId, device.id);
    if (result.changed) {
      this.broadcastForActivity(result.activity, { type: "activity.updated", activity: result.activity, event: result.event });
    }
    this.logVoice({ event: "voice.action", channel: "device", device_id: device.id, action, changed: result.changed });
    return { changed: result.changed, activity: result.activity };
  }

  private logVoice(entry: Record<string, unknown>): void {
    // 只记录阶段、标识与计数；转写文本、音频与凭据不进日志
    process.stdout.write(`${JSON.stringify({ level: "info", ...entry })}\n`);
  }

  private audioCompatibility(audio: unknown): Record<string, unknown> {
    const declared = this.requireObject(audio);
    this.assertOnlyKeys(declared, ["codecs", "sample_rates", "channels", "streaming", "max_duration_ms"]);
    const list = (value: unknown, name: string): unknown[] => {
      if (!Array.isArray(value) || value.length === 0 || value.length > 8) throw new HttpError(400, `audio.${name} 必须是 1-8 项数组`);
      return value;
    };
    const codecs = list(declared.codecs, "codecs");
    const rates = list(declared.sample_rates, "sample_rates").filter((rate): rate is number =>
      typeof rate === "number" && Number.isInteger(rate) && rate >= 8_000 && rate <= 48_000);
    const channels = list(declared.channels, "channels").filter((count): count is number => count === 1 || count === 2);
    if (declared.streaming !== undefined && typeof declared.streaming !== "boolean") throw new HttpError(400, "audio.streaming 必须是布尔值");
    if (declared.max_duration_ms !== undefined) this.requireInteger(declared.max_duration_ms, "audio.max_duration_ms", 1, 600_000);
    const reason = !codecs.includes("pcm-s16le") ? "codec" : rates.length === 0 ? "sample_rate" : channels.length === 0 ? "channels" : null;
    if (reason !== null) return { compatible: false, reason };
    return {
      compatible: true,
      selected: {
        codec: "pcm-s16le",
        sample_rate: rates.includes(16_000) ? 16_000 : rates[0],
        channels: channels.includes(1) ? 1 : 2,
        max_duration_ms: Math.min(AUDIO_MAX_DURATION_MS, typeof declared.max_duration_ms === "number" ? declared.max_duration_ms : AUDIO_MAX_DURATION_MS),
      },
    };
  }

  private assistantStatusBody(device: Device, audio?: unknown): Record<string, unknown> {
    const configured = this.config.stt !== undefined && this.config.stt.command !== null;
    return {
      protocol: ASSISTANT_PROTOCOL,
      service: {
        stt: { state: configured ? "configured" : "unconfigured", ...this.sttStats },
        assistant: { state: "ready", max_reply_bytes: ASSISTANT_MAX_TEXT_BYTES, intent: this.config.assistantLlm ? "llm" : "rules" },
      },
      permissions: {
        voice_input: device.scopes.includes("reply:create"),
        assistant_query: device.scopes.includes("activity:view"),
        activity_actions: device.scopes.includes("activity:read"),
        task_sources: this.sourceTasksGranted(device.id) ? "granted" : "not_granted",
      },
      audio: {
        ...(audio === undefined ? {} : this.audioCompatibility(audio)),
        codec: "pcm-s16le",
        sample_rate_range: [8_000, 48_000],
        channels: [1, 2],
        modes: ["buffered", "streaming"],
        min_duration_ms: AUDIO_MIN_DURATION_MS,
        max_duration_ms: AUDIO_MAX_DURATION_MS,
        max_chunk_bytes: AUDIO_MAX_CHUNK_BYTES,
        max_total_bytes: AUDIO_MAX_TOTAL_BYTES,
        session_ttl_ms: AUDIO_SESSION_TTL_MS,
        idle_timeout_ms: AUDIO_IDLE_TIMEOUT_MS,
      },
    };
  }

  private handleAssistantStatus(socket: WebSocket, device: Device, message: Record<string, unknown>): void {
    this.assertOnlyKeys(message, ["type", "request_id", "audio"]);
    const requestId = this.optionalUuid(message.request_id, "request_id");
    this.sendSocket(socket, {
      type: "assistant.status",
      ...(requestId === undefined ? {} : { request_id: requestId }),
      ...this.assistantStatusBody(device, message.audio),
    });
  }

  private async sendAssistantReply(socket: WebSocket, device: Device, input: { conversationId: string; turnId: string; text: string }): Promise<void> {
    const llm = await this.understandUtterance(device.id, input.text);
    // 等待模型期间设备可能断线、撤销、换绑或收缩 scope：只回复仍有效的原会话
    const current = this.store.getDevice(device.id);
    if (!assistantIdentityStillValid({
      ready: this.ready, current, expectedTokenHash: device.token_hash,
      authorizationActive: this.authorization.active(device.id),
    }) || socket.readyState !== WebSocket.OPEN || this.sessions.get(socket)?.deviceId !== device.id) return;
    const reply = this.assistant.turn(this.assistantDevice(current!), { ...input, ...(llm?.intent ? { intent: llm.intent } : {}) });
    this.rememberSpeech(current!, "device", true, reply);
    this.sendSocket(socket, reply);
    this.logVoice({
      event: "voice.turn", channel: "device", device_id: device.id, conversation_id: input.conversationId, turn_id: input.turnId,
      intent: reply.intent, status: reply.status, ...(reply.error === undefined ? {} : { code: reply.error.code }),
      ...(reply.replayed === undefined ? {} : { replayed: true }),
      intent_source: llm === null ? "rules" : llm.intent !== null && llm.intent.kind !== "unknown" ? "llm" : "rules_fallback",
      ...(llm === null ? {} : { llm_reason: llm.reason, llm_ms: llm.ms, ...(llm.reason === "http_error" ? { llm_status: llm.status } : {}) }),
    });
  }

  /** 配置了意图模型时先请模型理解；每台设备每分钟最多 20 次，超出直接用规则。 */
  private async understandUtterance(deviceId: string, text: string): Promise<LlmIntentOutcome | null> {
    const config = this.config.assistantLlm;
    if (config === undefined || config === null) return null;
    const now = Date.now();
    const recent = (this.llmTurnTimes.get(deviceId) ?? []).filter((at) => now - at < 60_000);
    if (recent.length >= 20) {
      this.llmTurnTimes.set(deviceId, recent);
      return null;
    }
    recent.push(now);
    this.llmTurnTimes.set(deviceId, recent);
    return classifyIntent(config, text);
  }

  private handleAssistantTurn(socket: WebSocket, device: Device, message: Record<string, unknown>): void {
    this.assertOnlyKeys(message, ["type", "conversation_id", "turn_id", "text"]);
    const conversationId = this.requireUuid(message.conversation_id, "conversation_id");
    const turnId = this.requireUuid(message.turn_id, "turn_id");
    const text = this.requireText(message.text, "text", AUDIO_MAX_TEXT_LENGTH);
    void this.sendAssistantReply(socket, device, { conversationId, turnId, text }).catch((error: unknown) => this.logInternalError(error));
  }

  private handleAssistantConfirm(socket: WebSocket, device: Device, message: Record<string, unknown>): void {
    this.assertOnlyKeys(message, ["type", "conversation_id", "turn_id", "confirmation_id", "option"]);
    const conversationId = this.requireUuid(message.conversation_id, "conversation_id");
    const turnId = this.requireUuid(message.turn_id, "turn_id");
    const confirmationId = this.requireUuid(message.confirmation_id, "confirmation_id");
    if (message.option !== "confirm" && message.option !== "cancel") throw new HttpError(400, "option 必须是 confirm 或 cancel");
    const result = this.assistant.confirm(this.assistantDevice(device), { conversationId, turnId, confirmationId, option: message.option });
    this.rememberSpeech(device, "device", true, result);
    this.sendSocket(socket, result);
    this.logVoice({
      event: "voice.confirm", channel: "device", device_id: device.id, conversation_id: conversationId, turn_id: turnId, option: message.option,
      status: result.status, ...(result.code === undefined ? {} : { code: result.code }), ...(result.duplicate === undefined ? {} : { duplicate: true }),
    });
  }

  private handleAssistantCancel(socket: WebSocket, device: Device, message: Record<string, unknown>): void {
    this.assertOnlyKeys(message, ["type", "conversation_id", "turn_id"]);
    const conversationId = this.requireUuid(message.conversation_id, "conversation_id");
    const turnId = this.optionalUuid(message.turn_id, "turn_id");
    const matches = (item: { conversationId?: string; turnId?: string }) =>
      item.conversationId === conversationId && (turnId === undefined || item.turnId === turnId);
    for (const [audioId, session] of this.audioSessions) {
      if (session.deviceId !== device.id || !matches(session)) continue;
      this.audioSessions.delete(audioId);
      this.sendSocket(socket, { type: "audio.result", audio_id: audioId, status: "cancelled", code: "cancelled" });
    }
    const inflight = this.sttInflight.get(device.id);
    if (inflight !== undefined && matches(inflight)) {
      this.sttInflight.delete(device.id);
      inflight.controller.abort();
      this.sendSocket(socket, { type: "audio.result", audio_id: inflight.audioId, status: "cancelled", code: "cancelled" });
    }
    this.sendSocket(socket, this.assistant.cancel(this.assistantDevice(device), { conversationId, ...(turnId === undefined ? {} : { turnId }) }));
  }

  private handleAudioCancel(socket: WebSocket, device: Device, message: Record<string, unknown>): void {
    this.assertOnlyKeys(message, ["type", "audio_id"]);
    const audioId = this.requireUuid(message.audio_id, "audio_id");
    let existed = false;
    const session = this.audioSessions.get(audioId);
    if (session !== undefined && session.deviceId === device.id) {
      this.audioSessions.delete(audioId);
      existed = true;
    }
    const inflight = this.sttInflight.get(device.id);
    if (inflight !== undefined && inflight.audioId === audioId) {
      this.sttInflight.delete(device.id);
      inflight.controller.abort();
      existed = true;
    }
    this.sendSocket(socket, { type: "audio.result", audio_id: audioId, status: "cancelled", code: existed ? "cancelled" : "not_found" });
  }

  /** 同设备新 begin 中止仍在识别的旧音频；助手模式的旧音频收到 superseded 终态。 */
  private supersedeInflight(deviceId: string): void {
    const inflight = this.sttInflight.get(deviceId);
    if (inflight === undefined) return;
    this.sttInflight.delete(deviceId);
    inflight.controller.abort();
    if (inflight.turnId !== undefined) {
      this.sendSocket(inflight.socket, { type: "audio.result", audio_id: inflight.audioId, status: "cancelled", code: "superseded" });
    }
  }

  private handleAudioBegin(device: Device, message: Record<string, unknown>): void {
    this.assertOnlyKeys(message, [
      "type",
      "audio_id",
      "activity_id",
      "codec",
      "sample_rate",
      "channels",
      "duration_ms",
      "request_id",
      "submit",
      "conversation_id",
      "turn_id",
    ]);
    const audioId = this.requireUuid(message.audio_id, "audio_id");
    const activityId = this.optionalUuid(message.activity_id, "activity_id");
    const requestId = this.optionalUuid(message.request_id, "request_id");
    const conversationId = this.optionalUuid(message.conversation_id, "conversation_id");
    const turnId = this.optionalUuid(message.turn_id, "turn_id");
    if (message.submit !== undefined && typeof message.submit !== "boolean") {
      throw new HttpError(400, "submit 必须是布尔值");
    }
    const assistantMode = conversationId !== undefined || turnId !== undefined;
    if (assistantMode && (conversationId === undefined || turnId === undefined)) {
      throw new HttpError(400, "conversation_id 与 turn_id 必须同时提供");
    }
    if (assistantMode && (message.submit === true || activityId !== undefined || requestId !== undefined)) {
      throw new HttpError(400, "助手语音不能携带 submit:true、activity_id 或 request_id");
    }
    if (assistantMode) this.requireAssistantQuery(device);
    const submit = assistantMode ? false : message.submit ?? true;
    if (this.requireText(message.codec, "codec", 32) !== "pcm-s16le") {
      throw new HttpError(400, "codec 必须是 pcm-s16le");
    }
    const sampleRate = this.requireInteger(message.sample_rate, "sample_rate", 8_000, 48_000);
    const channels = this.requireInteger(message.channels, "channels", 1, 2);
    const durationMs = this.requireInteger(message.duration_ms, "duration_ms", 1, 30_000);
    if (activityId !== undefined) {
      this.requireDeviceActivity(device, activityId);
    }
    const occupied = this.audioSessions.get(audioId);
    if (occupied !== undefined && occupied.deviceId !== device.id) throw new HttpError(409, "音频会话标识已占用");
    // 每台设备同时只允许一个进行中的语音会话：新的 begin 丢弃旧会话
    for (const [existingId, existing] of this.audioSessions) {
      if (existing.deviceId === device.id) {
        this.audioSessions.delete(existingId);
      }
    }
    this.supersedeInflight(device.id);
    const now = Date.now();
    this.audioSessions.set(audioId, {
      deviceId: device.id,
      tokenHash: device.token_hash,
      authorizationFingerprint: this.authorization.fingerprint(device.id),
      ...(activityId === undefined ? {} : { activityId }),
      ...(requestId === undefined ? {} : { requestId }),
      ...(conversationId !== undefined && turnId !== undefined ? { conversationId, turnId } : {}),
      submit,
      sampleRate,
      channels,
      durationMs,
      chunks: [],
      nextSeq: 0,
      totalBytes: 0,
      createdAtMs: now,
      lastActivityMs: now,
    });
  }

  private audioSessionAuthorized(session: AudioSession): boolean {
    const current = this.store.getDevice(session.deviceId);
    if (current === null || current.revoked_at !== null || current.token_hash !== session.tokenHash ||
        !this.authorization.active(current.id) ||
        this.authorization.fingerprint(current.id) !== session.authorizationFingerprint) return false;
    const assistant = session.conversationId !== undefined && session.turnId !== undefined;
    if (assistant) {
      if (!this.hasAssistantQuery(current)) return false;
    } else if (!current.scopes.includes("reply:create")) {
      return false;
    }
    if (session.activityId === undefined) return true;
    const activity = this.store.getActivity(session.activityId);
    return activity !== null && this.authorization.cap(current.id, activity) !== null;
  }

  private activeAudioSession(audioId: string, deviceId: string): AudioSession | null {
    const session = this.audioSessions.get(audioId);
    if (session === undefined || session.deviceId !== deviceId) return null;
    const now = Date.now();
    if (now - session.createdAtMs > AUDIO_SESSION_TTL_MS || now - session.lastActivityMs > AUDIO_IDLE_TIMEOUT_MS ||
        !this.audioSessionAuthorized(session)) {
      this.audioSessions.delete(audioId);
      return null;
    }
    return session;
  }

  private failAudio(socket: WebSocket, audioId: string, error: string, code?: string): void {
    if (this.audioSessions.get(audioId)?.deviceId === this.sessions.get(socket)?.deviceId) this.audioSessions.delete(audioId);
    this.sendSocket(socket, {
      type: "audio.result",
      audio_id: audioId,
      status: "failed",
      error,
      ...(code === undefined ? {} : { code }),
    });
  }

  private handleAudioChunk(
    socket: WebSocket,
    device: Device,
    message: Record<string, unknown>,
  ): void {
    this.assertOnlyKeys(message, ["type", "audio_id", "seq", "data"]);
    const audioId = this.requireUuid(message.audio_id, "audio_id");
    const session = this.activeAudioSession(audioId, device.id);
    if (session === null) {
      this.failAudio(socket, audioId, "音频会话不存在或已过期", "session_missing");
      return;
    }
    const seq = message.seq;
    if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0) {
      this.failAudio(socket, audioId, "seq 必须是非负整数", "invalid_chunk");
      return;
    }
    if (seq !== session.nextSeq) {
      this.failAudio(socket, audioId, "音频分片序号不连续", "sequence_gap");
      return;
    }
    const data = message.data;
    if (
      typeof data !== "string" ||
      data.length === 0 ||
      data.length > AUDIO_MAX_CHUNK_DATA_CHARS ||
      data.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(data)
    ) {
      this.failAudio(socket, audioId, "data 必须是不超过 32768 字符的 base64", "invalid_chunk");
      return;
    }
    const decoded = Buffer.from(data, "base64");
    if (session.totalBytes + decoded.length > AUDIO_MAX_TOTAL_BYTES) {
      this.failAudio(socket, audioId, "音频总大小超过 1 MiB", "too_large");
      return;
    }
    session.chunks.push(decoded);
    session.nextSeq += 1;
    session.totalBytes += decoded.length;
    session.lastActivityMs = Date.now();
  }

  private handleAudioEnd(
    socket: WebSocket,
    device: Device,
    message: Record<string, unknown>,
  ): void {
    this.assertOnlyKeys(message, ["type", "audio_id"]);
    const audioId = this.requireUuid(message.audio_id, "audio_id");
    const session = this.activeAudioSession(audioId, device.id);
    if (session === null) {
      this.failAudio(socket, audioId, "音频会话不存在或已过期", "session_missing");
      return;
    }
    this.audioSessions.delete(audioId);
    if (session.chunks.length === 0) {
      this.failAudio(socket, audioId, "无音频数据", "no_audio");
      return;
    }
    const pcm = Buffer.concat(session.chunks);
    session.chunks.length = 0;
    this.sendSocket(socket, {
      type: "audio.accepted",
      audio_id: audioId,
      bytes: pcm.length,
      ...(session.turnId === undefined ? {} : { conversation_id: session.conversationId, turn_id: session.turnId }),
    });
    void this.finishAudio(socket, device, session, audioId, pcm).catch((error: unknown) => {
      this.logInternalError(error);
    });
  }

  private async finishAudio(
    socket: WebSocket,
    device: Device,
    session: AudioSession,
    audioId: string,
    pcm: Buffer,
  ): Promise<void> {
    if (!this.audioSessionAuthorized(session)) return;
    const bytesPerMs = (session.sampleRate * session.channels * 2) / 1000;
    const durationMs = Math.round(pcm.length / bytesPerMs);
    const mode = session.turnId !== undefined ? "assistant" : session.submit ? "submit" : "draft";
    let sttEngine: SttEngine | null = null;
    let sttPrimaryCode: string | null = null;
    const log = (status: string, code?: string, sttMs?: number): void => this.logVoice({
      event: "voice.audio", channel: "device", device_id: device.id, audio_id: audioId, mode, bytes: pcm.length, duration_ms: durationMs, status,
      ...(code === undefined ? {} : { code }), ...(sttMs === undefined ? {} : { stt_ms: sttMs }),
      ...(sttEngine === null ? {} : { stt_engine: sttEngine }), ...(sttPrimaryCode === null ? {} : { stt_primary_code: sttPrimaryCode }),
    });
    const fail = (error: string, code: string, sttMs?: number): void => {
      this.failAudio(socket, audioId, error, code);
      log("failed", code, sttMs);
    };
    const stt = this.config.stt;
    if (stt === undefined || stt.command === null) {
      // 未配置 STT：音频直接丢弃，不写任何存储
      this.sendSocket(socket, { type: "audio.result", audio_id: audioId, status: "unconfigured" });
      log("unconfigured");
      return;
    }
    if (pcm.length % (session.channels * 2) !== 0) return fail("PCM 字节数与声道/位深不匹配", "invalid_audio");
    if (durationMs < AUDIO_MIN_DURATION_MS) return fail("录音过短，请按住说完整一句话", "too_short");
    if (durationMs > Math.min(session.durationMs, AUDIO_MAX_DURATION_MS) + AUDIO_DURATION_SLACK_MS) {
      return fail("录音超过声明的最长时长", "too_long");
    }
    if (pcmIsSilent(pcm)) return fail("没有听到声音，请靠近麦克风再说一次", "silent");
    if (this.sttInflight.size >= AUDIO_MAX_CONCURRENT_STT) return fail("识别服务繁忙，请稍后重试", "stt_busy");
    const inflight: SttInflight = {
      audioId, controller: new AbortController(), socket,
      ...(session.turnId === undefined ? {} : { conversationId: session.conversationId, turnId: session.turnId }),
    };
    this.sttInflight.set(device.id, inflight);
    const sttStarted = Date.now();
    let text: string;
    try {
      const transcript = await transcribeWithFallback(stt, pcm, {
        sampleRate: session.sampleRate,
        channels: session.channels,
        signal: inflight.controller.signal,
      });
      text = transcript.text;
      sttEngine = transcript.engine;
      if (transcript.primaryError !== null) {
        // 已由兜底命令识别成功，主命令的失败仍记内部错误，便于发现云端不可用
        sttPrimaryCode = transcript.primaryError.code;
        this.logInternalError(transcript.primaryError);
      }
    } catch (error) {
      const current = this.sttInflight.get(device.id) === inflight;
      if (current) this.sttInflight.delete(device.id);
      const code = error instanceof SttError ? error.code : "stt_failed";
      if (error instanceof SttError) {
        sttEngine = error.engine;
        sttPrimaryCode = error.primaryCode;
      }
      if (!current || code === "stt_cancelled") {
        log("cancelled", "cancelled");
        return;
      }
      this.sttStats.last_failure_at = new Date().toISOString();
      this.sttStats.last_failure_code = code;
      if (code !== "empty_transcript") this.logInternalError(error);
      if (!this.audioSessionAuthorized(session)) return;
      const message = code === "stt_timeout" ? "语音识别超时" : code === "empty_transcript" ? "没有识别出清晰的语音，请靠近再说一次" : "语音识别失败";
      return fail(message, code, Date.now() - sttStarted);
    }
    const sttMs = Date.now() - sttStarted;
    if (this.sttInflight.get(device.id) !== inflight) {
      log("cancelled", "cancelled", sttMs);
      return;
    }
    this.sttInflight.delete(device.id);
    this.sttStats.last_success_at = new Date().toISOString();
    const current = this.store.getDevice(device.id);
    if (!this.ready || current === null || current.token_hash !== device.token_hash ||
        !this.authorization.active(device.id) ||
        !this.audioSessionAuthorized(session)) return;
    if (session.activityId !== undefined) this.requireDeviceActivity(current, session.activityId);
    if (text.length > AUDIO_MAX_TEXT_LENGTH) {
      return fail("识别结果超过 4000 字符", "transcript_too_long", sttMs);
    }
    if (session.conversationId !== undefined && session.turnId !== undefined) {
      this.sendSocket(socket, {
        type: "audio.result",
        audio_id: audioId,
        status: "recognized",
        text,
        conversation_id: session.conversationId,
        turn_id: session.turnId,
      });
      log("recognized", undefined, sttMs);
      if (!session.transcribeOnly) void this.sendAssistantReply(socket, current, { conversationId: session.conversationId, turnId: session.turnId, text })
        .catch((error: unknown) => this.logInternalError(error));
      return;
    }
    if (!session.submit) {
      // 草稿模式：识别文本只回给设备形成可编辑草稿，不写 test-inbox；
      // 发送由用户确认后走 reply.submit 同一边界
      this.sendSocket(socket, {
        type: "audio.result",
        audio_id: audioId,
        status: "recognized",
        text,
        ...(session.requestId === undefined ? {} : { request_id: session.requestId }),
      });
      log("recognized", undefined, sttMs);
      return;
    }
    let result: ReplyEventResult;
    try {
      const correlationId =
        session.activityId === undefined
          ? randomUUID()
          : this.requireActivity(session.activityId).correlation_id;
      result = this.activities.recordReply({
        correlationId,
        deviceId: device.id,
        text,
        ...(session.activityId === undefined ? {} : { activityId: session.activityId }),
        ...(session.requestId === undefined ? {} : { requestId: session.requestId }),
      });
    } catch (error) {
      const client = this.typedClientError(error);
      return fail(client?.message ?? "回发写入失败", "reply_rejected", sttMs);
    }
    log("recognized", undefined, sttMs);
    this.sendSocket(socket, {
      type: "audio.result",
      audio_id: audioId,
      status: "recognized",
      text,
      request_id: result.reply.request_id,
    });
    this.sendSocket(socket, {
      type: "reply.accepted",
      request_id: result.reply.request_id,
      reply: result.reply,
      event: result.event,
      destination: "test-inbox",
    });
  }

  private broadcastQuotaUpdate(): void {
    if (!this.ready) return;
    let quota: QuotaProjection | null = null;
    for (const [socket, session] of this.sessions) {
      if (
        socket.readyState !== WebSocket.OPEN ||
        !session.authenticated ||
        session.deviceId === undefined
      ) {
        continue;
      }
      const device = this.store.getDevice(session.deviceId);
      if (
        device === null ||
        device.revoked_at !== null ||
        !device.scopes.includes("quota:view")
      ) {
        continue;
      }
      quota ??= this.quotaProjection();
      this.sendSocket(socket, { type: "quota.updated", quota });
    }
  }

  private broadcastForActivity(activity: Activity, message: unknown): void {
    for (const [socket, session] of this.sessions) {
      if (
        socket.readyState !== WebSocket.OPEN ||
        !session.authenticated ||
        session.deviceId === undefined
      ) {
        continue;
      }
      const device = this.store.getDevice(session.deviceId);
      if (device === null || !this.isDeviceEligible(device, activity)) {
        continue;
      }
      if (!presentationAllowsPublish(this.presentationForDevice(activity, device.id))) {
        continue;
      }
      this.sendSocket(
        socket,
        this.projectSocketMessageForDevice(message, session.deviceId),
      );
    }
  }

  private requireStaticToken(request: IncomingMessage, expected: string): void {
    const token = this.bearerToken(request);
    if (token === null || !secretsEqual(token, expected)) {
      throw new HttpError(401, "认证失败");
    }
  }

  private hasAssistantQuery(device: Device): boolean {
    return device.scopes.includes("activity:view") || device.scopes.includes("quota:view");
  }

  private requireAssistantQuery(device: Device): void {
    if (!this.hasAssistantQuery(device)) {
      throw new HttpError(403, "设备缺少 scope: activity:view");
    }
  }

  private assistantAudioBegin(message: Record<string, unknown>): boolean {
    return message.conversation_id !== undefined || message.turn_id !== undefined;
  }

  private requireAudioBeginScope(device: Device, message: Record<string, unknown>): void {
    if (this.assistantAudioBegin(message)) this.requireAssistantQuery(device);
    else this.requireScope(device, "reply:create");
  }

  private requireAudioSessionScope(device: Device, message: Record<string, unknown>): void {
    const audioId = typeof message.audio_id === "string" ? message.audio_id : "";
    const session = this.audioSessions.get(audioId);
    if (session !== undefined && session.deviceId === device.id) {
      if (session.conversationId !== undefined) this.requireAssistantQuery(device);
      else this.requireScope(device, "reply:create");
      return;
    }
    if (this.hasAssistantQuery(device) || device.scopes.includes("reply:create")) return;
    throw new HttpError(403, "设备缺少 scope: reply:create");
  }

  private requireAssistantHttpDevice(request: IncomingMessage): Device {
    try {
      return this.requireDevice(request, "activity:view");
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) {
        try {
          return this.requireDevice(request, "quota:view");
        } catch (inner) {
          if (inner instanceof HttpError && inner.status === 403) {
            throw new HttpError(403, "forbidden", { error: { code: "forbidden" } });
          }
          throw inner;
        }
      }
      throw error;
    }
  }

  private requireAssistantChannel(value: unknown): "siri" | "shortcuts" | "watch-siri" | "device" {
    if (value === undefined) return "device";
    if (value === "siri" || value === "shortcuts" || value === "watch-siri" || value === "device") return value;
    throw new HttpError(400, "channel 无效");
  }

  private async dispatchPresentation(method: string, url: URL, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const route = presentationRoute(method, url.pathname);
    if (this.presentation === null || route === null) throw new HttpError(404, "接口不存在");
    const actor = route === "owner"
      ? { kind: "owner" as const }
      : { kind: "device" as const, device: this.presentationActor(this.requirePresentationDevice(request)) };
    if (route === "owner") this.requireStaticToken(request, this.config.ownerToken);
    const avatarUpload = method === "POST" && url.pathname === "/v2/owner/presentation/avatars";
    const raw = await this.readLimited(request, avatarUpload ? 16 * 1024 * 1024 : this.config.maxBodyBytes);
    const json = !avatarUpload && raw !== null && raw.length > 0 ? this.requireObject(this.parseJsonBytes(raw)) : null;
    const range = typeof request.headers.range === "string" ? request.headers.range : undefined;
    const result = await this.presentation.handle({
      method, path: url.pathname, actor, json, raw: avatarUpload ? raw : null,
      ...(range === undefined ? {} : { range }),
    });
    response.statusCode = result.status;
    response.setHeader("Content-Type", result.contentType);
    response.setHeader("Cache-Control", "no-store");
    for (const [key, value] of Object.entries(result.headers)) response.setHeader(key, value);
    response.end(result.body);
  }

  private presentationActor(device: Device): DeviceActor {
    const auth = this.authorization.description(device.id);
    return {
      id: device.id,
      presentation: device.presentation_cap,
      active: this.authorization.active(device.id),
      parentActive: auth.parent_id === null || this.authorization.active(auth.parent_id),
      generation: auth.generation,
      bindingId: auth.binding_id,
      authorizationKey: this.authorization.fingerprint(device.id),
      authClass: device.auth_class,
      formFactor: device.form_factor,
    };
  }

  private requirePresentationDevice(request: IncomingMessage): Device {
    try {
      return this.requireDevice(request, "activity:view");
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) return this.requireDevice(request, "quota:view");
      throw error;
    }
  }

  private notifyPresentation(deviceId: string, event: Record<string, unknown>): void {
    for (const [socket, session] of this.sessions) {
      if (session.authenticated && session.deviceId === deviceId && socket.readyState === WebSocket.OPEN) this.sendSocket(socket, event);
    }
  }

  private rememberSpeech(device: Device, channel: string, voice: boolean, payload: { type?: string; conversation_id?: string; turn_id?: string; speech?: string; text?: string; confirmation_id?: string; confirmation?: { id?: string; expires_at?: string; target?: { id?: string } } }): void {
    if (this.presentation === null || payload.conversation_id === undefined || payload.turn_id === undefined) return;
    const confirmationId = payload.confirmation_id ?? payload.confirmation?.id;
    const kind = payload.type === "assistant.action_result" ? "action_result" : "reply";
    const evidence = this.assistant.speechEvidence(device.id, payload.conversation_id, payload.turn_id, kind, confirmationId);
    const activities = (evidence?.activities ?? []).map((item) => {
      const current = this.activities.get(item.id);
      const presentation = current === null ? "" : this.authorization.cap(device.id, current) ?? "";
      return { id: item.id, updated_at: item.updated_at, presentation };
    });
    this.presentation.noteAssistant({
      device: this.presentationActor(device),
      channel,
      voice,
      conversation: payload.conversation_id,
      turn: payload.turn_id,
      resultKind: kind,
      revision: 1,
      bound: evidence?.bound === true,
      speech: payload.speech ?? "",
      text: payload.text ?? "",
      ...(confirmationId === undefined ? {} : { confirmationId }),
      ...(evidence?.confirmation === undefined ? {} : { confirmationPhase: evidence.confirmation.phase, confirmationExpiresAt: evidence.confirmation.expiresAt }),
      ...(activities.length === 0 ? {} : { activities }),
      ...(evidence?.sources === undefined || evidence.sources.length === 0 ? {} : { sources: evidence.sources }),
      ...(evidence?.usages === undefined || evidence.usages.length === 0 ? {} : { usages: evidence.usages }),
    });
  }

  private async readLimited(request: IncomingMessage, maxBytes: number): Promise<Buffer | null> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBytes) throw new HttpError(413, "请求体过大");
      chunks.push(buffer);
    }
    return chunks.length === 0 ? null : Buffer.concat(chunks);
  }

  private requireDevice(request: IncomingMessage, scope: DeviceScope): Device {
    const token = this.bearerToken(request);
    const deviceId = request.headers["x-octo-device-id"];
    if (token === null || typeof deviceId !== "string") {
      throw new HttpError(401, "缺少设备认证");
    }
    const device = this.store.getDevice(deviceId);
    if (device !== null && device.revoked_at === null && tokenMatchesHash(token, device.token_hash) && this.authorization.suspended(deviceId)) {
      throw new HttpError(423, "设备接入已暂停，恢复后可使用原凭据");
    }
    if (
      device === null ||
      device.revoked_at !== null ||
      !tokenMatchesHash(token, device.token_hash) ||
      !this.authorization.active(deviceId)
    ) {
      throw new HttpError(401, "设备认证失败");
    }
    this.requireScope(device, scope);
    return device;
  }

  private requireScope(device: Device, scope: DeviceScope): void {
    if (!device.scopes.includes(scope)) {
      throw new HttpError(403, `设备缺少 scope: ${scope}`);
    }
  }

  private assertRoleScopes(role: DeviceRole, scopes: DeviceScope[]): void {
    const allowed: Record<DeviceRole, ReadonlySet<DeviceScope>> = {
      surface: new Set(["activity:view", "activity:read", "reply:create", "quota:view", "consumption:view", "consumption:glance"]),
      source: new Set(["event:create"]),
      observer: new Set(["activity:view"]),
    };
    if (scopes.some((scope) => !allowed[role].has(scope))) {
      throw new HttpError(400, `role ${role} 不允许请求给定 scopes`);
    }
  }

  private parseRole(value: unknown): DeviceRole {
    if (typeof value !== "string" || !deviceRoles.includes(value as DeviceRole)) {
      throw new HttpError(400, "role 无效");
    }
    return value as DeviceRole;
  }

  private parseTarget(value: unknown): DeviceTarget {
    if (typeof value !== "string" || !deviceTargets.includes(value as DeviceTarget)) {
      throw new HttpError(400, "target 无效");
    }
    return value as DeviceTarget;
  }

  private parseContext(value: unknown): ContextMode {
    if (
      typeof value !== "string" ||
      !contextModes.includes(value as ContextMode)
    ) {
      throw new HttpError(400, "context 必须是 home、away 或 dnd");
    }
    return value as ContextMode;
  }

  private parseOwnerStatus(value: string | null): OwnerActivityStatusFilter {
    if (value === null || value.length === 0) return "unread";
    if (
      (ownerActivityStatusFilters as readonly string[]).includes(value)
    ) {
      return value as OwnerActivityStatusFilter;
    }
    throw new HttpError(400, "status 必须是 unread、read、dismissed 或 all");
  }

  private preferOwnerProtocol(request: IncomingMessage, response: ServerResponse): void {
    const headerRaw = headerText(request.headers["octoooo-protocol-version"]);
    const acceptVersion = firstVersionedMedia(headerText(request.headers.accept) ?? "");
    if (
      (headerRaw === undefined || headerRaw.trim().length === 0) &&
      acceptVersion === undefined
    ) {
      (response as ProtocolBoundResponse).octooooProtocol = "1.1.0";
    }
  }

  private parseOwnerLimit(value: string | null): number {
    if (value === null || value.length === 0) return 50;
    if (!/^[0-9]+$/.test(value)) {
      throw new HttpError(400, "limit 必须是 1-100 的整数");
    }
    const limit = Number.parseInt(value, 10);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new HttpError(400, "limit 必须是 1-100 的整数");
    }
    return limit;
  }

  private requireActivity(id: string): Activity {
    const activity = this.activities.get(id);
    if (activity === null) {
      throw new HttpError(404, "Activity 不存在");
    }
    return activity;
  }

  private bearerToken(request: IncomingMessage): string | null {
    const header = request.headers.authorization;
    if (header === undefined || !header.startsWith("Bearer ")) {
      return null;
    }
    const token = header.slice("Bearer ".length);
    return token.length === 0 ? null : token;
  }

  private async readJson(request: IncomingMessage): Promise<unknown> {
    const raw = await this.readJsonBytes(request);
    if (raw === null) {
      throw new HttpError(400, "请求体不能为空");
    }
    return this.parseJsonBytes(raw);
  }

  private async readJsonAllowEmpty(request: IncomingMessage): Promise<unknown> {
    const raw = await this.readJsonBytes(request);
    if (raw === null) {
      return {};
    }
    return this.parseJsonBytes(raw);
  }

  private async readJsonBytes(request: IncomingMessage): Promise<Buffer | null> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > this.config.maxBodyBytes) {
        throw new HttpError(413, "请求体过大");
      }
      chunks.push(buffer);
    }
    if (chunks.length === 0) {
      return null;
    }
    return Buffer.concat(chunks);
  }

  private parseJsonBytes(raw: Buffer): unknown {
    try {
      return JSON.parse(raw.toString("utf8")) as unknown;
    } catch {
      throw new HttpError(400, "请求体不是合法 JSON");
    }
  }

  private requireObject(value: unknown): Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new HttpError(400, "消息必须是 JSON object");
    }
    return value as Record<string, unknown>;
  }

  private assertOnlyKeys(
    value: Record<string, unknown>,
    allowed: string[],
  ): void {
    const allowedSet = new Set(allowed);
    if (Object.keys(value).some((key) => !allowedSet.has(key))) {
      throw new HttpError(400, "消息含未知字段");
    }
  }

  private requireText(value: unknown, name: string, maxLength: number): string {
    if (typeof value !== "string" || value.length === 0 || value.length > maxLength) {
      throw new HttpError(400, `${name} 必须是 1-${maxLength} 字符文本`);
    }
    return value;
  }

  private requireInteger(value: unknown, name: string, min: number, max: number): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      throw new HttpError(400, `${name} 必须是 ${min}-${max} 的整数`);
    }
    return value;
  }

  private requireDeviceId(value: unknown): string {
    const deviceId = this.requireText(value, "device_id", 63);
    if (!/^[a-z0-9][a-z0-9-]{1,62}$/.test(deviceId)) {
      throw new HttpError(400, "device_id 格式无效");
    }
    return deviceId;
  }

  private requireUuid(value: unknown, name: string): string {
    const result = this.optionalUuid(value, name);
    if (result === undefined) {
      throw new HttpError(400, `${name} 必填`);
    }
    return result;
  }

  private optionalUuid(value: unknown, name: string): string | undefined {
    if (value === undefined) {
      return undefined;
    }
    if (
      typeof value !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value,
      )
    ) {
      throw new HttpError(400, `${name} 必须是 UUID`);
    }
    return value;
  }

  private projectOutbound(value: unknown): unknown {
    if (Array.isArray(value)) {
      return value.map((item) => this.projectOutbound(item));
    }
    if (typeof value !== "object" || value === null) return value;
    const record = value as Record<string, unknown>;
    if (isRoutingView(record)) {
      return projectRoutingTo10(record);
    }
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(record)) {
      if (key === "scopes" && Array.isArray(item)) {
        next[key] = item.filter((scope) => scope !== "quota:view" && scope !== "consumption:view" && scope !== "consumption:glance");
      } else if (key === "activity") {
        next[key] = projectActivityTo10(item);
      } else if (key === "event") {
        next[key] = projectEventTo10(projectRoutingEventTo10(item));
      } else if (key === "routing") {
        next[key] = projectRoutingTo10(item);
      } else if (key === "activities" && Array.isArray(item)) {
        next[key] = item.map((activity) => projectActivityTo10(activity));
      } else if (key === "pairings" && Array.isArray(item)) {
        next[key] = item.map((pairing) =>
          projectLegacyPairing(pairing as PairingChallenge),
        );
      } else if (key === "devices" && Array.isArray(item)) {
        next[key] = item.map((device) =>
          projectLegacyPublicDevice(device as PublicDevice),
        );
      } else if (key === "device" && typeof item === "object" && item !== null) {
        next[key] = projectLegacyPublicDevice(item as PublicDevice);
      } else {
        next[key] = item;
      }
    }
    return next;
  }

  private sendSocket(socket: WebSocket, message: unknown): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > MAX_SOCKET_BUFFER_BYTES) {
      // 慢客户端：断连让其重连后走快照同步，避免 ws 发送缓冲无界堆积拖垮网关内存
      socket.close(1013, "slow_consumer");
      return;
    }
    const session = this.sessions.get(socket);
    if (session?.authenticated === true && session.deviceId !== undefined) {
      const device = this.store.getDevice(session.deviceId);
      if (device === null || device.revoked_at !== null || device.token_hash !== session.tokenHash ||
          !this.authorization.active(device.id) ||
          session.authorizationFingerprint !== this.authorization.fingerprint(device.id)) {
        session.authenticated = false;
        this.rejectSocketAuth(socket, new SocketAuthError("device_revoked"));
        return;
      }
      if (isPlainRecord(message)) {
        if (typeof message.type === "string" && message.type.startsWith("quota.")) {
          if (!device.scopes.includes("quota:view")) return;
          message = { ...message, quota: this.quotaForDevice(device.id) };
        } else if (isPlainRecord(message.activity)) {
          const current = this.activities.get(String(message.activity.id));
          if (current === null || this.authorization.cap(device.id, current) === null) return;
          message = this.projectSocketMessageForDevice({ ...message, activity: current }, device.id);
        } else if (Array.isArray(message.activities)) {
          message = { ...message, activities: message.activities.flatMap((item) => {
            if (!isPlainRecord(item)) return [];
            const current = this.activities.get(String(item.id));
            const projected = current === null ? null : this.authorization.project(device.id, current);
            return projected === null ? [] : [projected];
          }) };
        }
      }
    }
    const protocol = session?.protocol_version ?? "1.0.0";
    if (!(isPlainRecord(message) && message.type === "hello") && !session?.capabilities?.includes("consumption_v1")) message = withoutConsumption(message);
    socket.send(
      JSON.stringify(
        protocol === "1.1.0" ? message : this.projectOutbound(message),
      ),
    );
  }

  private staticFile(
    pathname: string,
  ): { contentType: string; content: Buffer } | null {
    const files: Record<string, { name: string; contentType: string }> = {
      "/": { name: "index.html", contentType: "text/html; charset=utf-8" },
      "/offline.html": {
        name: "offline.html",
        contentType: "text/html; charset=utf-8",
      },
      "/app.js": {
        name: "app.js",
        contentType: "text/javascript; charset=utf-8",
      },
      "/sw.js": {
        name: "sw.js",
        contentType: "text/javascript; charset=utf-8",
      },
      "/device-id.js": {
        name: "device-id.js",
        contentType: "text/javascript; charset=utf-8",
      },
      "/usage-consumption.js": { name: "usage-consumption.js", contentType: "text/javascript; charset=utf-8" },
      "/presentation.js": {
        name: "presentation.js",
        contentType: "text/javascript; charset=utf-8",
      },
      "/styles.css": {
        name: "styles.css",
        contentType: "text/css; charset=utf-8",
      },
      "/manifest.webmanifest": {
        name: "manifest.webmanifest",
        contentType: "application/manifest+json; charset=utf-8",
      },
      "/favicon.svg": { name: "favicon.svg", contentType: "image/svg+xml" },
      "/icons/icon.svg": { name: "icons/icon.svg", contentType: "image/svg+xml" },
      "/icons/icon-192.png": { name: "icons/icon-192.png", contentType: "image/png" },
      "/icons/icon-512.png": { name: "icons/icon-512.png", contentType: "image/png" },
      "/icons/icon-maskable-512.png": {
        name: "icons/icon-maskable-512.png",
        contentType: "image/png",
      },
    };
    const file = files[pathname];
    if (file === undefined) {
      return null;
    }
    return {
      contentType: file.contentType,
      content: readFileSync(new URL(`../web/${file.name}`, import.meta.url)),
    };
  }

  private sendJson<T>(response: ServerResponse, status: number, body: T): void {
    const protocol = this.optionalRestProtocol(response);
    response.statusCode = status;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    if (protocol !== undefined) {
      response.setHeader("Octoooo-Protocol-Version", protocol);
    }
    response.end(
      JSON.stringify((response as ProtocolBoundResponse).consumptionV1
        ? (protocol === "1.1.0" ? body : this.projectOutbound(body))
        : withoutConsumption(protocol === "1.1.0" ? body : this.projectOutbound(body))),
    );
  }

  private bindRestProtocol(request: IncomingMessage, response: ServerResponse): void {
    const protocol = this.selectRestProtocol(request);
    (response as ProtocolBoundResponse).octooooProtocol = protocol;
  }

  private restProtocol(response: ServerResponse): ProtocolVersion {
    return this.optionalRestProtocol(response) ?? "1.0.0";
  }

  private optionalRestProtocol(response: ServerResponse): ProtocolVersion | undefined {
    return (response as ProtocolBoundResponse).octooooProtocol;
  }

  private selectRestProtocol(request: IncomingMessage): ProtocolVersion {
    const headerRaw = headerText(request.headers["octoooo-protocol-version"]);
    const headerVersion = headerRaw === undefined ? undefined : headerRaw.trim();
    const acceptVersion = firstVersionedMedia(headerText(request.headers.accept) ?? "");
    if (headerVersion !== undefined && headerVersion.length === 0) {
      throw this.unsupportedProtocol("");
    }
    if (
      headerVersion !== undefined &&
      acceptVersion !== undefined &&
      headerVersion !== acceptVersion
    ) {
      throw new HttpError(400, "协议版本头冲突", { code: "version_conflict" });
    }
    const explicit = headerVersion ?? acceptVersion;
    if (explicit !== undefined) {
      if (!isProtocolVersion(explicit)) {
        throw this.unsupportedProtocol(explicit);
      }
      return explicit;
    }
    const device = this.optionalAuthenticatedDevice(request);
    if (device !== null) return device.protocol_version;
    return "1.0.0";
  }

  private unsupportedProtocol(requested: string): HttpError {
    return new HttpError(406, "不支持的协议版本", {
      code: "unsupported_protocol_version",
      requested,
      supported: [...SUPPORTED_PROTOCOL_VERSIONS],
    });
  }

  private assertContentTypeMatchesProtocol(
    request: IncomingMessage,
    selected: ProtocolVersion,
  ): void {
    const contentType = headerText(request.headers["content-type"]);
    if (contentType === undefined) return;
    const versioned = firstVersionedMedia(contentType);
    if (versioned === undefined) return;
    if (versioned !== selected) {
      throw new HttpError(400, "Content-Type 版本与所选协议不一致");
    }
  }

  private optionalAuthenticatedDevice(request: IncomingMessage): Device | null {
    const token = this.bearerToken(request);
    const deviceId = request.headers["x-octo-device-id"];
    if (token === null || typeof deviceId !== "string") return null;
    const device = this.store.getDevice(deviceId);
    if (
      device === null ||
      device.revoked_at !== null ||
      !tokenMatchesHash(token, device.token_hash) ||
      !this.authorization.active(deviceId)
    ) {
      return null;
    }
    return device;
  }

  private selectWsSession(
    message: Record<string, unknown>,
    device: Device | null,
    allowProfileField: boolean,
  ): { protocol: ProtocolVersion; capabilities: CapabilityName[] } {
    const hasProtocol = Object.prototype.hasOwnProperty.call(message, "protocol_version");
    const hasCaps = Object.prototype.hasOwnProperty.call(message, "capabilities");
    let requestedVersion: ProtocolVersion;
    if (hasProtocol) {
      const value = message.protocol_version;
      if (typeof value !== "string" || !isProtocolVersion(value)) {
        throw new SocketNegotiationError("unsupported_protocol_version");
      }
      requestedVersion = value;
    } else if (device !== null) {
      requestedVersion = device.protocol_version;
    } else {
      requestedVersion = "1.0.0";
    }

    let requestedCaps: CapabilityName[];
    if (hasCaps) {
      requestedCaps = this.parseCapabilityList(message.capabilities);
    } else if (device !== null) {
      requestedCaps = canonicalizeCapabilities(device.capabilities);
    } else {
      requestedCaps = [];
    }

    if (requestedVersion === "1.0.0" && requestedCaps.length > 0) {
      throw new SocketNegotiationError("capability_version_mismatch");
    }
    if (
      allowProfileField &&
      Object.prototype.hasOwnProperty.call(message, "profile") &&
      !requestedCaps.includes("device_profile")
    ) {
      throw new SocketNegotiationError("capability_required");
    }
    return { protocol: requestedVersion, capabilities: requestedCaps };
  }

  private parseCapabilityList(value: unknown): CapabilityName[] {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
      throw new SocketNegotiationError("unsupported_capability");
    }
    const unique = new Set<CapabilityName>();
    for (const item of value) {
      if (
        !HELLO_CAPABILITIES.includes(item as CapabilityName) ||
        !capabilityNames.includes(item as CapabilityName)
      ) {
        throw new SocketNegotiationError("unsupported_capability");
      }
      unique.add(item as CapabilityName);
    }
    return canonicalizeCapabilities([...unique]);
  }

  private parseRequestedProfile(value: unknown): string | null {
    const record = this.requireProfileObject(value, "ws");
    if (Object.prototype.hasOwnProperty.call(record, "auth_class")) {
      const authClass = record.auth_class;
      if (typeof authClass !== "string" || !authClasses.includes(authClass as AuthClass)) {
        throw new SocketNegotiationError("invalid_profile");
      }
    }
    const canonical: Record<string, string> = {};
    for (const key of REQUESTED_PROFILE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
      canonical[key] = record[key] as string;
    }
    if (Object.keys(canonical).length === 0) return null;
    return JSON.stringify(canonical);
  }

  private parseOwnerProfile(
    value: unknown,
  ): Partial<Record<(typeof OWNER_PROFILE_KEYS)[number], string>> {
    const record = this.requireProfileObject(value, "http");
    const parsed: Partial<Record<(typeof OWNER_PROFILE_KEYS)[number], string>> = {};
    for (const key of OWNER_PROFILE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
      parsed[key] = record[key] as string;
    }
    return parsed;
  }

  private requireProfileObject(
    value: unknown,
    channel: "ws" | "http",
  ): Record<string, unknown> {
    const invalid = (): never => {
      if (channel === "ws") throw new SocketNegotiationError("invalid_profile");
      throw new HttpError(400, "profile 无效", { code: "invalid_profile" });
    };
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      return invalid();
    }
    const record = value as Record<string, unknown>;
    const allowed = new Set<string>(OWNER_PROFILE_KEYS);
    for (const key of Object.keys(record)) {
      if (!allowed.has(key)) return invalid();
    }
    const closed: Record<string, readonly string[]> = {
      form_factor: formFactors,
      occasion: occasions,
      mobility: mobilities,
      presentation_cap: presentationCaps,
      auth_class: authClasses,
    };
    for (const key of Object.keys(record)) {
      const expected = closed[key];
      const field = record[key];
      if (expected === undefined || typeof field !== "string" || !expected.includes(field)) {
        return invalid();
      }
    }
    return record;
  }

  private pairingRequestTuple(input: {
    deviceId: string;
    label: string;
    protocol: ProtocolVersion;
    capabilities: CapabilityName[];
    profileJson: string | null;
  }): string {
    return JSON.stringify([
      input.deviceId,
      input.label,
      input.protocol,
      input.capabilities,
      input.profileJson,
    ]);
  }

  private storedPairingTuple(pairing: PairingChallenge): string {
    let capabilities: CapabilityName[] = [];
    if (pairing.requested_capabilities !== null) {
      try {
        capabilities = this.parseCapabilityList(JSON.parse(pairing.requested_capabilities));
      } catch {
        capabilities = [];
      }
    }
    const protocol =
      pairing.requested_protocol_version !== null &&
      isProtocolVersion(pairing.requested_protocol_version)
        ? pairing.requested_protocol_version
        : "1.0.0";
    return this.pairingRequestTuple({
      deviceId: pairing.device_id,
      label: pairing.label,
      protocol,
      capabilities,
      profileJson: pairing.requested_profile,
    });
  }

  private sendPairingRequired(
    socket: WebSocket,
    pairing: PairingChallenge,
    selected: { protocol: ProtocolVersion; capabilities: CapabilityName[] },
    requestedProfile: string | null,
    eventId: string | null,
  ): void {
    const payload: Record<string, unknown> = {
      type: "pairing.required",
      code: pairing.code,
      expires_at: pairing.expires_at,
    };
    if (eventId !== null) {
      payload.event_id = eventId;
    } else {
      const replayed = this.store
        .listEvents()
        .reverse()
        .find(
          (event) =>
            event.type === "pairing.requested" &&
            event.payload.kind === "inline" &&
            typeof event.payload.data === "object" &&
            event.payload.data !== null &&
            (event.payload.data as { device_id?: string }).device_id === pairing.device_id,
        );
      if (replayed !== undefined) payload.event_id = replayed.event_id;
    }
    if (selected.protocol === "1.1.0") {
      payload.protocol_version = selected.protocol;
      payload.capabilities = selected.capabilities;
      if (requestedProfile !== null) {
        payload.requested_profile = JSON.parse(requestedProfile) as unknown;
      }
    }
    this.sendSocket(socket, payload);
  }

  private pairing11View(pairing: PairingChallenge): Record<string, unknown> {
    return {
      ...projectLegacyPairing(pairing),
      requested_protocol_version: pairing.requested_protocol_version,
      requested_capabilities:
        pairing.requested_capabilities === null
          ? null
          : (JSON.parse(pairing.requested_capabilities) as unknown),
      requested_profile:
        pairing.requested_profile === null
          ? null
          : (JSON.parse(pairing.requested_profile) as unknown),
    };
  }

  private deviceProfile(device: Device | PublicDevice): {
    form_factor: FormFactor;
    occasion: Occasion;
    mobility: Mobility;
    presentation_cap: PresentationCap;
    auth_class: AuthClass;
  } {
    return {
      form_factor: device.form_factor,
      occasion: device.occasion,
      mobility: device.mobility,
      presentation_cap: device.presentation_cap,
      auth_class: device.auth_class,
    };
  }

  private applyOwnerProfileOverride(
    deviceId: string,
    ownerProfile: Partial<Record<(typeof OWNER_PROFILE_KEYS)[number], string>>,
  ): Device {
    const device = this.store.getDevice(deviceId);
    if (device === null) {
      throw new Error("配对批准后设备未写入");
    }
    const next = {
      form_factor: device.form_factor,
      occasion: device.occasion,
      mobility: device.mobility,
      presentation_cap: device.presentation_cap,
      auth_class: device.auth_class,
      profile_source: { ...device.profile_source },
    };
    const assign = <K extends (typeof OWNER_PROFILE_KEYS)[number]>(
      key: K,
      apply: (value: string) => void,
    ): void => {
      const value = ownerProfile[key];
      if (value === undefined) return;
      apply(value);
      next.profile_source[key] = "owner_override";
    };
    assign("form_factor", (value) => {
      next.form_factor = value as FormFactor;
    });
    assign("occasion", (value) => {
      next.occasion = value as Occasion;
    });
    assign("mobility", (value) => {
      next.mobility = value as Mobility;
    });
    assign("presentation_cap", (value) => {
      next.presentation_cap = value as PresentationCap;
    });
    assign("auth_class", (value) => {
      next.auth_class = value as AuthClass;
    });
    this.store.database
      .prepare(
        `UPDATE devices
         SET form_factor = ?, occasion = ?, mobility = ?, presentation_cap = ?,
             auth_class = ?, profile_source = ?
         WHERE id = ?`,
      )
      .run(
        next.form_factor,
        next.occasion,
        next.mobility,
        next.presentation_cap,
        next.auth_class,
        profileSourceJson(next.profile_source),
        deviceId,
      );
    const updated = this.store.getDevice(deviceId);
    if (updated === null) {
      throw new Error("owner profile 写入后设备丢失");
    }
    return updated;
  }

  private persistDeviceProtocol(
    deviceId: string,
    protocol: ProtocolVersion,
    capabilities: CapabilityName[],
  ): Device {
    this.store.database
      .prepare("UPDATE devices SET protocol_version = ?, capabilities = ? WHERE id = ?")
      .run(protocol, JSON.stringify(capabilities), deviceId);
    const updated = this.store.getDevice(deviceId);
    if (updated === null) {
      throw new Error("设备协议写入后丢失");
    }
    return updated;
  }

  private parseUrgency(value: unknown): UrgencyLevel {
    if (typeof value !== "string" || !urgencyLevels.includes(value as UrgencyLevel)) {
      throw new HttpError(400, "urgency 无效");
    }
    return value as UrgencyLevel;
  }

  private parseSensitivity(value: unknown): SensitivityLevel {
    if (typeof value !== "string" || !sensitivityLevels.includes(value as SensitivityLevel)) {
      throw new HttpError(400, "sensitivity 无效");
    }
    return value as SensitivityLevel;
  }

  private parsePresentationRequest(value: unknown): PresentationRequest {
    if (
      typeof value !== "string" ||
      !presentationRequests.includes(value as PresentationRequest)
    ) {
      throw new HttpError(400, "presentation_request 无效");
    }
    return value as PresentationRequest;
  }

  private parseActivityActions(value: unknown): ActivityAction[] {
    if (!Array.isArray(value) || value.length > 3) {
      throw new HttpError(400, "actions 无效");
    }
    const ids = new Set<string>();
    const actions: ActivityAction[] = [];
    for (const item of value) {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        throw new HttpError(400, "actions 无效");
      }
      const record = item as Record<string, unknown>;
      this.assertOnlyKeys(record, ["id", "label", "kind"]);
      const id = this.requireText(record.id, "actions.id", 32);
      if (!/^[a-z0-9-]{1,32}$/.test(id) || ids.has(id)) {
        throw new HttpError(400, "actions 无效");
      }
      const label = this.requireText(record.label, "actions.label", 40);
      if (record.kind !== "choice") {
        throw new HttpError(400, "actions 无效");
      }
      ids.add(id);
      actions.push({ id, label, kind: "choice" });
    }
    return actions;
  }

  private rejectSocketNegotiation(socket: WebSocket, failure: SocketNegotiationError): void {
    if (socket.readyState !== WebSocket.OPEN) {
      return;
    }
    try {
      this.sendSocket(socket, {
        type: "error",
        error: failure.message,
        code: failure.code,
      });
    } catch {
      // 协商失败后关闭；发送失败不能恢复会话。
    }
    try {
      socket.close(failure.closeCode, failure.code);
    } catch {
      // ignore
    }
  }

  private setCallbackCors(
    response: ServerResponse,
    channel: string | undefined,
  ): void {
    if (channel !== "ntfy" || this.config.ntfy === null) return;
    response.setHeader(
      "Access-Control-Allow-Origin",
      new URL(this.config.ntfy.serverUrl).origin,
    );
    response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    response.setHeader("Vary", "Origin");
  }

}

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import { ActivityService, type CreateActivityInput } from "./activity-service.js";
import { projectActivityTo10, projectEventTo10 } from "./contracts.js";
import { NtfyAdapter } from "./adapters/ntfy.js";
import { verifyCallback, type CallbackChannel } from "./callbacks.js";
import type { GatewayConfig } from "./config.js";
import { EventJournal, type EventJournalHooks } from "./events.js";
import {
  PrivateCreationTracker,
  assertPersistentRuntimePaths,
} from "./private-fs.js";
import { ClientError } from "./client-error.js";
import { redactErrorMessage } from "./redact.js";
import { ProviderRegistry } from "./providers.js";
import { RoutingService } from "./routing.js";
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

type ProtocolBoundResponse = ServerResponse & {
  octooooProtocol?: ProtocolVersion;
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

type SocketAuthCode = "auth_failed" | "device_revoked";
type SocketNegotiationCode =
  | "unsupported_protocol_version"
  | "unsupported_capability"
  | "capability_required"
  | "invalid_profile"
  | "capability_version_mismatch";

const SOCKET_AUTH = {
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
    scopes: record.scopes,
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

function deviceEndpointId(deviceId: string): string {
  return `device:${deviceId}`;
}

const SUMMARY_BODY = "有更新";

function activityForPresentation(
  activity: Activity,
  presentation: PresentationCap,
): Activity {
  if (presentation === "full") return activity;
  return { ...activity, body: SUMMARY_BODY };
}

function eventForPresentation(
  event: EventEnvelope,
  presentation: PresentationCap,
): EventEnvelope {
  if (presentation === "full" || event.payload.kind !== "inline") return event;
  const data = event.payload.data;
  if (!isPlainRecord(data) || !Object.prototype.hasOwnProperty.call(data, "body")) {
    return event;
  }
  return {
    ...event,
    payload: {
      ...event.payload,
      data: { ...data, body: SUMMARY_BODY },
    },
  };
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
  private storeInternal: Store | null = null;
  private activitiesInternal: ActivityService | null = null;
  private routingInternal: RoutingService | null = null;
  private journal: EventJournal | null = null;

  private readonly providers: ProviderRegistry;
  private readonly server: Server;
  private readonly sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 32 * 1024,
  });
  private readonly sessions = new Map<WebSocket, ClientSession>();
  private readonly ntfy: NtfyAdapter | null;
  private readonly afterListen?: () => Promise<void> | void;
  private readonly afterStore?: () => Promise<void> | void;
  private readonly journalHooks: EventJournalHooks;
  private started = false;
  private ready = false;

  constructor(
    private readonly config: GatewayConfig,
    dependencies: {
      fetch?: typeof fetch;
      afterListen?: () => Promise<void> | void;
      afterStore?: () => Promise<void> | void;
      journalHooks?: EventJournalHooks;
    } = {},
  ) {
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
    this.ntfy =
      config.ntfy === null
        ? null
        : new NtfyAdapter(config.ntfy, dependencies.fetch ?? fetch);
    this.server = createServer((request, response) => {
      void this.handleHttp(request, response);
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
    this.sockets.on("connection", (socket) => {
      this.acceptSocket(socket);
    });
  }

  get store(): Store {
    return this.requireServices().store;
  }

  get activities(): ActivityService {
    return this.requireServices().activities;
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
  }

  private async unbindListener(): Promise<void> {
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
    if (this.started) {
      return this.address();
    }
    await this.bindListener();
    let tracker: PrivateCreationTracker | null = null;
    try {
      if (this.afterListen !== undefined) {
        await this.afterListen();
      }
      tracker = new PrivateCreationTracker();
      await this.initializePersistence(tracker);
      this.ready = true;
      this.started = true;
    } catch (error) {
      this.ready = false;
      this.started = false;
      const cleanupErrors: unknown[] = [];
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
    this.ready = false;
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
      const method = request.method ?? "GET";
      const url = new URL(request.url ?? "/", "http://localhost");

      if (method === "GET" && url.pathname === "/health") {
        this.sendJson(response, 200, { status: "ok", version: "1.0.0" });
        return;
      }

      const staticFile = this.staticFile(url.pathname);
      if (method === "GET" && staticFile !== null) {
        response.statusCode = 200;
        response.setHeader("Content-Type", staticFile.contentType);
        response.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' ws: wss:; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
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
        const result = this.activities.create(input);
        const routing = this.routing.decide(result.activity);
        let delivered = this.broadcastActivity(
          result.activity,
          result.event,
          routing.targets,
        );
        const warnings: string[] = [];
        const ntfyEndpoint = "channel:ntfy-mobile";
        if (this.ntfy !== null && routing.targets.includes(ntfyEndpoint)) {
          const presentation =
            routing.presentation_by_target[ntfyEndpoint] ?? "summary";
          try {
            await this.ntfy.publish(delivered, presentation);
            delivered = this.activities.recordDelivery(
              delivered.id,
              "ntfy-mobile",
            ).activity;
          } catch (error) {
            delivered = this.activities.recordDelivery(
              delivered.id,
              "ntfy-mobile",
              "failed",
            ).activity;
            warnings.push(this.sanitizeGatewayText(error, "ntfy 发布失败"));
          }
        }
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
          if (ownerProfile === null) return created;
          return this.applyOwnerProfileOverride(created.id, ownerProfile);
        });
        const device = approved;
        const event = this.requireServices().journal.append({
          schemaVersion: "1.0.0",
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

      if (method === "GET" && url.pathname === "/v1/activities") {
        const device = this.requireDevice(request, "activity:view");
        const scope = url.searchParams.get("scope");
        if (scope === null) {
          const activities = this.syncDevice(device.id);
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
        const result = this.activities.markRead(activityId, device.id);
        this.broadcastForActivity(result.activity, {
          type: "activity.updated",
          activity: result.activity,
          event: result.event,
        });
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
        const result = this.activities.dismiss(activityId, device.id);
        this.broadcastForActivity(result.activity, {
          type: "activity.updated",
          activity: result.activity,
          event: result.event,
        });
        this.sendJson(response, 200, this.deviceFacingActivityEvent(device.id, result));
        return;
      }

      if (method === "POST" && url.pathname === "/v1/replies") {
        const device = this.requireDevice(request, "reply:create");
        const body = this.requireObject(await this.readJson(request));
        this.assertOnlyKeys(body, ["text", "activity_id"]);
        const text = this.requireText(body.text, "text", 4_000);
        const activityId = this.optionalUuid(body.activity_id, "activity_id");
        const correlationId =
          activityId === undefined
            ? randomUUID()
            : this.requireActivity(activityId).correlation_id;
        const result = this.activities.recordReply({
          correlationId,
          deviceId: device.id,
          text,
          ...(activityId === undefined ? {} : { activityId }),
        });
        this.sendJson(response, 202, {
          reply: result.reply,
          event: result.event,
          destination: "test-inbox",
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/test-inbox") {
        this.requireStaticToken(request, this.config.ownerToken);
        this.sendJson(response, 200, { replies: this.activities.listReplies() });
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

  private acceptSocket(socket: WebSocket): void {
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
      capabilities: [...HELLO_CAPABILITIES],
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
        device.token_hash !== session.tokenHash
      ) {
        throw new SocketAuthError("auth_failed");
      }

      if (type === "activity.read") {
        this.requireScope(device, "activity:read");
        const activityId = this.requireUuid(message.activity_id, "activity_id");
        const result = this.activities.markRead(activityId, device.id);
        this.broadcastForActivity(result.activity, {
          type: "activity.updated",
          activity: result.activity,
          event: result.event,
        });
        return;
      }
      if (type === "activity.dismiss") {
        this.requireScope(device, "activity:read");
        const activityId = this.requireUuid(message.activity_id, "activity_id");
        const result = this.activities.dismiss(activityId, device.id);
        this.broadcastForActivity(result.activity, {
          type: "activity.updated",
          activity: result.activity,
          event: result.event,
        });
        return;
      }
      if (type === "reply.submit") {
        this.requireScope(device, "reply:create");
        const text = this.requireText(message.text, "text", 4_000);
        const activityId = this.optionalUuid(message.activity_id, "activity_id");
        const correlationId =
          activityId === undefined
            ? randomUUID()
            : this.requireActivity(activityId).correlation_id;
        const result = this.activities.recordReply({
          correlationId,
          deviceId: device.id,
          text,
          ...(activityId === undefined ? {} : { activityId }),
        });
        this.sendSocket(socket, {
          type: "reply.accepted",
          reply: result.reply,
          event: result.event,
          destination: "test-inbox",
        });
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
    session.protocol_version = selected.protocol;
    session.capabilities = selected.capabilities;
    delete session.pendingCode;
    clearTimeout(session.authTimer);
    const authOk: Record<string, unknown> = {
      type: "auth.ok",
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

  private presentationForDevice(
    activity: Activity,
    deviceId: string,
  ): PresentationCap | null {
    const explanation = this.routing.why(activity);
    if (explanation === null) return null;
    const endpoint = deviceEndpointId(deviceId);
    if (!explanation.targets.includes(endpoint)) return null;
    return explanation.presentation_by_target[endpoint] ?? "full";
  }

  private projectActivityForDevice(activity: Activity, deviceId: string): Activity {
    const presentation = this.presentationForDevice(activity, deviceId) ?? "summary";
    return activityForPresentation(activity, presentation);
  }

  private projectEventForDevice(
    event: EventEnvelope,
    activity: Activity,
    deviceId: string,
  ): EventEnvelope {
    const presentation = this.presentationForDevice(activity, deviceId) ?? "summary";
    return eventForPresentation(event, presentation);
  }

  private deviceFacingActivityEvent(
    deviceId: string,
    result: { activity: Activity; event: EventEnvelope },
  ): { activity: Activity; event: EventEnvelope } {
    return {
      activity: this.projectActivityForDevice(result.activity, deviceId),
      event: this.projectEventForDevice(result.event, result.activity, deviceId),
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

  private syncDevice(deviceId: string): Activity[] {
    if (!this.deviceCanReceive(deviceId)) {
      return [];
    }
    const endpoint = deviceEndpointId(deviceId);
    return this.activities
      .list()
      .filter((activity) => {
        const explanation = this.routing.why(activity);
        return explanation !== null && explanation.targets.includes(endpoint);
      })
      .map((activity) => {
        const delivery = activity.deliveries.find(
          (item) => item.surface_id === deviceId,
        );
        const current =
          delivery?.status === "delivered" || delivery?.status === "acknowledged"
            ? activity
            : this.activities.recordDelivery(activity.id, deviceId).activity;
        return this.projectActivityForDevice(current, deviceId);
      });
  }

  private historyForDevice(deviceId: string): Activity[] {
    if (!this.deviceCanReceive(deviceId)) {
      return [];
    }
    const endpoint = deviceEndpointId(deviceId);
    return this.activities.list(true).filter((activity) => {
      const explanation = this.routing.why(activity);
      return explanation !== null && explanation.targets.includes(endpoint);
    }).map((activity) => this.projectActivityForDevice(activity, deviceId));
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
      if (!targets.includes(deviceEndpointId(session.deviceId))) {
        continue;
      }
      const device = this.store.getDevice(session.deviceId);
      if (
        device === null ||
        device.revoked_at !== null ||
        !device.scopes.includes("activity:view")
      ) {
        continue;
      }
      if (!deliveredDevices.has(device.id)) {
        current = this.activities.recordDelivery(activity.id, device.id).activity;
        deliveredDevices.add(device.id);
      }
      const presentation = this.presentationForDevice(current, device.id) ?? "full";
      this.sendSocket(socket, {
        type: "activity.created",
        activity: activityForPresentation(current, presentation),
        event: eventForPresentation(event, presentation),
      });
    }
    return current;
  }

  private deviceCanReceive(deviceId: string): boolean {
    const device = this.store.getDevice(deviceId);
    return (
      device !== null &&
      device.revoked_at === null &&
      device.scopes.includes("activity:view")
    );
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

  private invalidateDeviceSessions(deviceId: string, reason: string): void {
    const failure = new SocketAuthError(
      reason === SOCKET_AUTH.auth_failed.error ? "auth_failed" : "device_revoked",
    );
    for (const [socket, session] of this.sessions) {
      if (session.deviceId !== deviceId) {
        continue;
      }
      session.authenticated = false;
      delete session.deviceId;
      delete session.tokenHash;
      this.rejectSocketAuth(socket, failure);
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

  private broadcastForActivity(activity: Activity, message: unknown): void {
    const targets = this.routing.why(activity)?.targets ?? [];
    for (const [socket, session] of this.sessions) {
      if (
        socket.readyState !== WebSocket.OPEN ||
        !session.authenticated ||
        session.deviceId === undefined
      ) {
        continue;
      }
      if (
        !this.deviceCanReceive(session.deviceId) ||
        !targets.includes(deviceEndpointId(session.deviceId))
      ) {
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

  private requireDevice(request: IncomingMessage, scope: DeviceScope): Device {
    const token = this.bearerToken(request);
    const deviceId = request.headers["x-octo-device-id"];
    if (token === null || typeof deviceId !== "string") {
      throw new HttpError(401, "缺少设备认证");
    }
    const device = this.store.getDevice(deviceId);
    if (
      device === null ||
      device.revoked_at !== null ||
      !tokenMatchesHash(token, device.token_hash)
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
      surface: new Set(["activity:view", "activity:read", "reply:create"]),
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
      if (key === "activity") {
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
    if (socket.readyState === WebSocket.OPEN) {
      const session = this.sessions.get(socket);
      const protocol = session?.protocol_version ?? "1.0.0";
      socket.send(
        JSON.stringify(
          protocol === "1.1.0" ? message : this.projectOutbound(message),
        ),
      );
    }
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
      JSON.stringify(protocol === "1.1.0" ? body : this.projectOutbound(body)),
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
      !tokenMatchesHash(token, device.token_hash)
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

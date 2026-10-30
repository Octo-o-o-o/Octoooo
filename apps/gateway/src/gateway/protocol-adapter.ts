import type { SnapshotPage } from "@anyvia/contracts/sync-types";
import type { PairingAttention } from "../adapters/sqlite/pairing-attention.js";
import type {PersonalCloudBackup} from '../backup-cloud/service.js';
import type {PersonalFollowups} from '../adapters/sqlite/personal-followups.js';
import type {PersonalMaintenance} from '../adapters/sqlite/personal-maintenance.js';
import type {PersonalMandateResponses} from "../adapters/sqlite/personal-mandate-responses.js";
import type {PersonalDeviceArtifacts} from "../adapters/sqlite/personal-device-artifacts.js";
import {personalDeviceArtifactsHttp} from "./personal-device-artifacts-http.js";
import type {PersonalArtifacts} from "../adapters/sqlite/personal-artifacts.js";
import type {PersonalAttention} from "../adapters/sqlite/personal-attention.js";
import type {SaydoLocalServices} from "../adapters/saydo/connection-runtime.js";
import {personalDeviceMediaHttp} from "./personal-device-media-http.js";
import type {PersonalDeviceMedia} from "../adapters/sqlite/personal-device-media.js";
import {personalDeviceInputHttp} from "./personal-device-input-http.js";
import type {PersonalDeviceInput} from "./personal-device-input.js";
import {personalDeviceHttp} from "./personal-device-http.js";
import type {PersonalDeviceAccess} from "../adapters/sqlite/personal-device-access.js";
import type {PersonalOnboarding} from "../adapters/sqlite/personal-onboarding.js";
import type {PersonalWorkspace} from "../adapters/sqlite/personal-workspace.js";
import type {PersonalProductConnections} from "../adapters/sqlite/personal-product-connections.js";
import type {PersonalConnectionTrials} from "../adapters/sqlite/personal-connection-trials.js";
import type {PersonalConnections} from "../adapters/sqlite/personal-connections.js";
import type { PersonalKeyRotationJournal } from "../adapters/sqlite/personal-key-rotation-journal.js";
import type {PersonalMcpIdentity} from "../adapters/sqlite/personal-mcp-identity.js";
import type {PersonalMcpHttpRuntime} from "./personal-mcp-http.js";
import type {PersonalMcpOAuthHttp} from "./personal-mcp-oauth-http.js";
import type { PersonalHumanRuntime } from "./personal-human-runtime.js";
import type { PersonalDataAccess } from "../adapters/sqlite/personal-data-access.js";
import type { PersonalMandates } from "../adapters/sqlite/personal-mandates.js";
import type { PersonalCases } from "../adapters/sqlite/personal-cases.js";
import type { PairingRequests } from "../modules/identity/application/pairing-request.js";
import { DeviceActivityCommands } from "../modules/activity/application/device-commands.js";
import { ConnectorError } from "@anyvia/connector-api";
import type { ConsumptionView } from "@anyvia/contracts/resources";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  type IncomingMessage,
  type ServerResponse
} from "node:http";
import { WebSocket, type RawData } from "ws";
import { type ActivityService } from "../activity-service.js";
import { builtinSources } from "../adapters/source-connectors.js";
import { type AgentInput } from "../agent-input.js";
import { assistantIdentityStillValid } from "../assistant-identity.js";
import { classifyIntent, type LlmIntentOutcome } from "../assistant-llm.js";
import { type QueryAuthorization } from "../authorization.js";
import type { FeishuChannel } from "../channels/feishu/channel.js";
import { ClientError } from "../client-error.js";
import type { GatewayConfig } from "../config.js";
import { withoutConsumption } from "../consumption/authorization.js";
import { deviceSocketAllowed } from '../device-ingress.js';
import type { ActivityDelivery } from "../modules/activity/application/delivery.js";
import { DeviceActivityQuery, SyncPayloadLimit } from "../modules/activity/application/device-query.js";
import type {AssistantService} from "../modules/assistant/application/service.js";
import { ASSISTANT_MAX_TEXT_BYTES, ASSISTANT_PROTOCOL, type AssistantDevice } from "../modules/assistant/application/service.js";
import type { ConsumptionService } from "../modules/consumption/application/service.js";
import type { IdentityAdministration } from "../modules/identity/application/administration.js";
import type { PresentationService } from "../modules/presentation/application/service.js";
import type { DeviceActor } from "../modules/presentation/domain/records.js";
import type { NativePush } from "../modules/push/application/service.js";
import { ApplicationError } from "../modules/shared/error.js";
import { VoiceService } from "../modules/voice/application/service.js";
import { AUDIO_IDLE_TIMEOUT_MS, AUDIO_MAX_CHUNK_BYTES, AUDIO_MAX_DURATION_MS, AUDIO_MAX_TEXT_LENGTH, AUDIO_MAX_TOTAL_BYTES, AUDIO_MIN_DURATION_MS, AUDIO_SESSION_TTL_MS } from "../modules/voice/domain/audio.js";
import { activityForPresentation, eventForPresentation } from "../presentation.js";
import type { ProviderRegistry } from "../providers.js";
import { type QuotaProjection } from "../quota.js";
import { redactErrorMessage } from "../redact.js";
import { type RoutingService } from "../routing.js";
import {
  secretsEqual,
  tokenMatchesHash,
} from "../security.js";
import { type SourceObservation, type SourceObservations } from "../source-observations.js";
import { presentationRoute } from "../speech/routes.js";
import type { IdentityRepository } from "../modules/identity/ports/repository.js";
import { describeSttCommand, transcribeWithFallback } from "../stt.js";
import { SyncReset, type ConsistentSync } from "../sync.js";
import {
  type Activity,
  type CapabilityName,
  type Device,
  type DeviceScope,
  type EventEnvelope,
  type PairingChallenge,
  type PresentationCap,
  type ProtocolVersion,
} from "../types.js";
import { type UsageFacts } from "../usage-facts.js";
import {
  deviceEndpointId,
  deviceCanReceive as deviceRecordCanReceive,
  presentationAllowsPublish,
} from "../visibility.js";
import { activityCreateInput } from "./activity-create-http.js";
import { activityHttp, activityHttpRoute } from "./activity-http.js";
import { agentControlHttp, agentInputHttp } from "./agent-input-http.js";
import { assistantHttp } from "./assistant-http.js";
import { callbackHttp } from "./callback-http.js";
import { identityHttp } from "./identity-http.js";
import { feishuHttp, pushHttp } from "./integration-http.js";
import { managementHttp } from "./management-http.js";
import { applyCors } from "./origin.js";
import { ownerReadHttp } from "./owner-http.js";
import { personalHttp } from "./personal-http.js";
import {personalExecutionHttp,PERSONAL_EXECUTION_BODY_BYTES} from './personal-execution-http.js';
import type {PersonalExecutionRuntime} from './personal-execution.js';
import type { LocalUnlockService } from "../modules/personal/ports/local-unlock.js";
import type { PersonalExport } from "../adapters/sqlite/personal-export.js";
import type { PersonalImport } from "../adapters/sqlite/personal-import.js";
import type { PersonalAttachments } from "../adapters/sqlite/personal-attachments.js";
import type { PersonalVault } from "../adapters/sqlite/personal-vault.js";
import type { PersonalDispatch } from "../adapters/sqlite/personal-dispatch.js";
import { presentationHttp } from "./presentation-http.js";
import { HELLO_CAPABILITIES, SocketNegotiationError, assertContentTypeMatchesProtocol, deviceProfile, firstVersionedMedia, headerText, isPlainRecord, isProtocolVersion, pairing11View, pairingRequestTuple, parseOwnerProfile, parseRequestedProfile, projectOutbound, selectWsSession, storedPairingTuple, unsupportedProtocol } from "./protocol.js";
import { resourceReadHttp, resourceReadPaths } from "./resources-http.js";
import { sourceWriteHttp } from "./source-http.js";
import { staticFile as loadStaticFile } from "./static.js";
import { matchesEtag } from "./static-assets.js";
import { HttpError, assertOnlyKeys, bearerToken, optionalUuid, parseJsonBytes, requireDeviceId, requireInteger, requireObject, requireText, requireUuid } from "./validation.js";
interface SyncPageReceipt { device: string; session: string; authorization: string; snapshot: string; offset: number; count: number }
interface ClientSession {
  authenticated: boolean;
  deviceId?: string;
  tokenHash?: string;
  authorizationFingerprint?: string;
  pendingCode?: string;
  pendingEventId?: string;
  pagedSyncOffered?: boolean;
  syncSession?: string;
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
  consumptionV1?: boolean;
};

type SocketAuthCode = "auth_failed" | "device_revoked" | "authorization_changed";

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

interface DeviceProtocolRepository extends Pick<IdentityRepository, "getDevice" | "getPairing" | "listDevices" | "listPendingPairings" | "runInTransaction" | "setDeviceProtocol"> {
  readonly pairingAttention: PairingAttention;
  getActivity(id: string): Activity | null;
  listEvents(correlationId?: string): EventEnvelope[];
}

export interface GatewayProtocolContext {
  readonly personalExecution?:PersonalExecutionRuntime|null;
  readonly personalProductConnections?:PersonalProductConnections|null;
  readonly personalConnectionTrials?:PersonalConnectionTrials|null;
  readonly personalConnections?:PersonalConnections|null;
  readonly personalSaydo?:SaydoLocalServices|null;
  readonly personalRotation:PersonalKeyRotationJournal|null;
  readonly personalLocalUnlock: LocalUnlockService | null;
  readonly personalFollowups?:PersonalFollowups|null;
  readonly personalBackup?:PersonalCloudBackup|null;
  readonly personalMaintenance?:PersonalMaintenance|null;
  readonly personalMandateResponses?:PersonalMandateResponses|null;
  readonly personalDeviceArtifacts?:PersonalDeviceArtifacts|null;
  readonly personalArtifacts?:PersonalArtifacts|null;
  readonly personalAttention?:PersonalAttention|null;
  readonly personalHuman:PersonalHumanRuntime|null;
  readonly personalExport: PersonalExport | null;
  readonly personalImport: PersonalImport | null;
  readonly personalAttachments: PersonalAttachments | null;
  readonly personal: PersonalVault | null;
  readonly personalDispatch: PersonalDispatch | null;
  readonly personalMcpIdentity:PersonalMcpIdentity|null;
  readonly personalMcpHttp:PersonalMcpHttpRuntime|null;
  personalMcpOAuthHttp:PersonalMcpOAuthHttp|null;
  readonly personalData: PersonalDataAccess | null;
  readonly personalMandates: PersonalMandates | null;
  readonly personalCases: PersonalCases | null;
  readonly personalDeviceInput: PersonalDeviceInput | null;
  readonly personalDeviceMedia: PersonalDeviceMedia | null;
  readonly personalDeviceAccess: PersonalDeviceAccess | null;
  readonly personalWorkspace: PersonalWorkspace | null;
  readonly personalOnboarding: PersonalOnboarding | null;
  readonly activities: ActivityService;
  readonly agentInputInternal: AgentInput | null;
  readonly assistantInternal: AssistantService | null;
  readonly authorization: QueryAuthorization;
  readonly config: GatewayConfig;
  readonly consumption: ConsumptionService<ConsumptionView> | null;
  readonly feishu: FeishuChannel | null;
  readonly nativePush: NativePush | null;
  readonly observations: SourceObservations;
  readonly presentation: PresentationService | null;
  readonly providers: ProviderRegistry;
  readonly ready: boolean;
  readonly routing: RoutingService;
  readonly store: DeviceProtocolRepository;
  readonly storeInternal: { ping(): boolean } | null;
  readonly syncInternal: ConsistentSync | null;
  readonly usageInternal: UsageFacts | null;
  createAndDeliver: ActivityDelivery["create"];
  bridgeAttention: (changed: boolean, observation: SourceObservation) => Promise<{ activity_id: string } | null>;
  persistJournal: (event: EventEnvelope) => void;
  quotaProjection: () => QuotaProjection;
  readonly pairingRequests: PairingRequests;
  readonly administration: IdentityAdministration;
  channelOwnsPairing(code: string): boolean;
}

export class GatewayProtocolAdapter {
  constructor(private readonly context: GatewayProtocolContext) {}

  private readonly llmTurnTimes = new Map<string, number[]>();

  readonly deviceSockets = new WeakSet<WebSocket>();

  readonly sessions = new Map<WebSocket, ClientSession>();

  readonly voice = new VoiceService<WebSocket>({
    ready: () => this.context.ready,
    configured: () => this.context.config.stt !== undefined && this.context.config.stt.command !== null,
    transcribe: (pcm, options) => transcribeWithFallback(this.context.config.stt!, pcm, options),
    device: id => this.context.store.getDevice(id),
    active: id => this.context.authorization.active(id),
    fingerprint: id => this.context.authorization.fingerprint(id),
    hasAssistantQuery: device => this.hasAssistantQuery(device),
    activity: id => this.context.store.getActivity(id),
    visible: (device, activity) => this.context.authorization.cap(device, activity) !== null,
    requireActivity: (device, id) => this.deviceActivity.require(device.id, id),
    recordReply: input => this.context.activities.recordReply(input),
    assistant: (socket, device, input) => this.sendAssistantReply(socket, device, input),
    send: (socket, message) => this.sendSocket(socket, message),
    socketDevice: socket => this.sessions.get(socket)?.deviceId,
    log: entry => this.logVoice(entry), error: error => this.logInternalError(error),
    clientError: error => this.typedClientError(error),
  });

  async handleHttp(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Cache-Control", "no-store");

    try {
      // Public OAuth has independent configured Host/Origin checks before Owner CORS/body parsing.
      if(this.context.ready&&await this.context.personalMcpOAuthHttp?.handle(request,response))return;
      if(this.context.ready&&await this.context.personalMcpHttp?.handle(request,response))return;
      if (applyCors(request, response, this.context.config.allowedOrigins ?? [])) return;
      if (!this.context.ready) {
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
        this.sendJson(response, 200, await feishuHttp(method, {
          owner: () => this.requireStaticToken(request, this.context.config.ownerToken), readJson: () => this.readJson(request), channel: this.context.feishu, configurationError: this.context.config.feishuError ?? null,
        })); return;
      }
      if (url.pathname.startsWith("/v2/owner/management")) {
        const body = await managementHttp(method, url, {
          owner: () => { this.requireStaticToken(request, this.context.config.ownerToken); (response as ProtocolBoundResponse).octooooProtocol = "1.1.0"; response.setHeader("Cache-Control", "no-store"); },
          readJson: () => this.readJson(request), devices: this.context.store, authorization: this.context.authorization, observations: this.context.observations,
          usage: this.context.usageInternal!, providers: this.context.providers.inventory.providers, consumptionKeys: () => this.context.consumption?.catalog() ?? [],
          online: () => new Set([...this.sessions.values()].filter(session => session.authenticated).map(session => session.deviceId)),
          invalidateDevice: id => this.invalidateDeviceSessions(id, "设备可见范围已变化", true),
        });
        this.sendJson(response, 200, body); return;
      }

      if (method === "GET" && url.pathname === "/v1/local/identity") {
        if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress ?? "")) throw new HttpError(403, "仅允许本机实例核验");
        const challenge = url.searchParams.get("challenge") ?? "";
        if (!/^[a-f0-9]{64}$/u.test(challenge)) throw new HttpError(400, "无效实例挑战");
        if (this.context.storeInternal?.ping() !== true) throw new HttpError(503, "存储不可用");
        this.sendJson(response, 200, { proof: createHmac("sha256", this.context.config.ownerToken).update(`anyvia-desktop-v1:${challenge}`).digest("hex") });
        return;
      }

      if (method === "GET" && url.pathname === "/health") {
        // 静态存活之外探测 SQLite 可用性；DB 不可用时按未就绪处理
        if (this.context.storeInternal?.ping() !== true) {
          throw new HttpError(503, "存储不可用");
        }
        this.sendJson(response, 200, { status: "ok", version: "1.0.0" });
        return;
      }

      if (url.pathname === "/v2/device/push") {
        this.sendJson(response, 200, await pushHttp(method, this.context.nativePush!, { authorize: () => this.requireDevice(request, "activity:view"), readJson: () => this.readJson(request) })); return;
      }
      if (method === "POST" && url.pathname === "/v2/sync/received") {
        this.requireSyncSession(this.requireDevice(request, "activity:view").id, headerText(request.headers["octoooo-sync-session"]));
        const input = requireObject(await this.readJson(request)); assertOnlyKeys(input, ["receipts"]);
        if (!Array.isArray(input.receipts) || input.receipts.length < 1 || input.receipts.length > 20 || input.receipts.some(value => typeof value !== "string" || value.length > 1024)) throw new HttpError(400, "同步回执批次无效");
        // Reading the body yields: revalidate token and live connection before recording delivery.
        const device = this.requireDevice(request, "activity:view"), session = this.requireSyncSession(device.id, headerText(request.headers["octoooo-sync-session"]));
        // Receipt verification and delivery writes share one SQLite transaction.
        this.context.store.runInTransaction(() => {
          for (const token of input.receipts as string[]) {
            const ticket = this.decodeSyncReceipt(token, device.id, session);
            const items = this.context.syncInternal!.receivedSnapshotPage(device.id, ticket.snapshot, ticket.offset, ticket.count, ticket.authorization);
            this.deviceActivity.receivedPage(device.id, items.filter(item => item.kind === "activity").map(item => item.id));
          }
        });
        this.sendJson(response, 200, { received: input.receipts.length }); return;
      }
      if (method === "GET" && resourceReadPaths.some(path => path === url.pathname)) {
        const result = resourceReadHttp(url, {
          authorize: scope => this.requireDevice(request, scope), owner: () => this.requireStaticToken(request, this.context.config.ownerToken),
          consumptionVersion: request.headers["octoooo-consumption-version"], authorization: this.context.authorization,
          sources: this.context.observations, usage: this.context.usageInternal!, sync: this.context.syncInternal!, consumption: this.context.consumption,
          sourceTasksGranted: id => this.sourceTasksGranted(id),
        });
        if (result.protocol === "1.2.0") {
          response.statusCode = 200; response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.setHeader("Octoooo-Protocol-Version", "1.2.0");
          if (url.pathname === "/v2/sync/snapshot" && request.headers["octoooo-sync-session"] !== undefined) {
            const device = this.requireDevice(request, "activity:view"), session = this.requireSyncSession(device.id, headerText(request.headers["octoooo-sync-session"]));
            const page = result.body as SnapshotPage;
            response.setHeader("Octoooo-Sync-Receipt", this.signSyncReceipt({ device: device.id, session: session.syncSession!, authorization: page.authorization, snapshot: page.snapshot_id, offset: page.offset, count: page.items.length }));
          }
          response.end(JSON.stringify(result.body));
        } else {
          if (result.protocol) (response as ProtocolBoundResponse).octooooProtocol = result.protocol;
          this.sendJson(response, 200, result.body);
        }
        return;
      }
      if (method === "POST" && (url.pathname === "/v2/aindle/usage" || url.pathname === "/v2/source-observations")) {
        const result = await sourceWriteHttp(url.pathname, {
          source: () => this.requireStaticToken(request, this.context.config.sourceToken), readJson: () => this.readJson(request),
          observations: this.context.observations, usage: this.context.usageInternal!, decodeUsage: builtinSources.handler("aindle-usage", "usage"),
          attention: (changed, observation) => this.context.bridgeAttention(changed, observation), present: () => { void this.context.presentation?.pump(); },
        });
        this.sendJson(response, result.status, result.body); return;
      }
      const staticFile = this.context.config.serveWeb === false || method !== "GET" ? null : loadStaticFile(url.pathname, this.context.config.webRoot ? new URL(this.context.config.webRoot) : undefined, headerText(request.headers["accept-encoding"]));
      if (method === "GET" && staticFile !== null) {
        response.statusCode = staticFile.notAcceptable ? 406 : matchesEtag(headerText(request.headers["if-none-match"]), staticFile.etag) ? 304 : 200;
        response.setHeader("Content-Type", staticFile.contentType);
        response.setHeader("Vary", [response.getHeader("Vary"), "Accept-Encoding"].filter(Boolean).join(", "));
        if (staticFile.etag) response.setHeader("ETag", staticFile.etag);
        if (staticFile.encoding) response.setHeader("Content-Encoding", staticFile.encoding);
        if (staticFile.cacheControl) response.setHeader("Cache-Control", staticFile.cacheControl);
        response.setHeader(
          "Content-Security-Policy",
          "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' ws: wss:; img-src 'self' blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        );
        response.end(response.statusCode === 304 ? undefined : staticFile.content);
        return;
      }

      this.bindRestProtocol(request, response);

      if (method === "POST" && url.pathname === "/v1/events") {
        this.requireStaticToken(request, this.context.config.sourceToken);
        assertContentTypeMatchesProtocol(request, this.restProtocol(response));
        const input = activityCreateInput(await this.readJson(request), this.restProtocol(response));
        const { delivered, result, routing, warnings } = await this.context.createAndDeliver(input);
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

      if (await callbackHttp(method, url.pathname, this.context.activities, {
        secret: this.context.config.callback?.secret ?? null, cors: channel => this.setCallbackCors(response, channel),
        empty: status => { response.statusCode = status; response.end(); }, reply: (status, body) => this.sendJson(response, status, body),
        publish: result => this.broadcastForActivity(result.activity, { type: "activity.delivery.updated", activity: result.activity, event: result.event }),
      })) return;

      if (this.context.personalDeviceArtifacts && await personalDeviceArtifactsHttp(method,url,{service:this.context.personalDeviceArtifacts,request,response,owner:()=>this.requireStaticToken(request,this.context.config.ownerToken),device:()=>this.requireDevice(request,"activity:view").id,readJson:()=>this.readJson(request,16*1024),reply:(status,body)=>this.sendJson(response,status,body)})) return;
      if (this.context.personalDeviceMedia && await personalDeviceMediaHttp(method,url,{service:this.context.personalDeviceMedia,request,response,owner:()=>this.requireStaticToken(request,this.context.config.ownerToken),device:()=>this.requireDevice(request,"activity:view").id,readJson:()=>this.readJson(request,32*1024),reply:(status,body)=>this.sendJson(response,status,body)})) return;
      if (this.context.personalDeviceInput && await personalDeviceInputHttp(method,url,{service:this.context.personalDeviceInput,request,response,owner:()=>this.requireStaticToken(request,this.context.config.ownerToken),device:()=>this.requireDevice(request,"activity:view").id,readJson:()=>this.readJson(request,32*1024),reply:(status,body)=>this.sendJson(response,status,body)})) return;
      if (this.context.personalDeviceAccess && await personalDeviceHttp(method,url,{service:this.context.personalDeviceAccess,request,response,owner:()=>this.requireStaticToken(request,this.context.config.ownerToken),device:()=>this.requireDevice(request,"activity:view").id,readJson:()=>this.readJson(request,16*1024),reply:(status,body)=>this.sendJson(response,status,body)})) return;

      if(await personalExecutionHttp(method,url,{service:this.context.personalExecution??null,owner:()=>this.requireStaticToken(request,this.context.config.ownerToken),request,response,readJson:()=>this.readJson(request,PERSONAL_EXECUTION_BODY_BYTES),reply:(status,body)=>this.sendJson(response,status,body)}))return;
      if (await personalHttp(method, url, {
        backup:this.context.personalBackup??null,followups:this.context.personalFollowups??null,maintenance:this.context.personalMaintenance??null,mandateResponses:this.context.personalMandateResponses??null,artifacts:this.context.personalArtifacts??null,attention:this.context.personalAttention??null,productConnections:this.context.personalProductConnections??null,connectionTrials:this.context.personalConnectionTrials??null,connections:this.context.personalConnections??null,saydo:this.context.personalSaydo??null,onboarding:this.context.personalOnboarding,workspace:this.context.personalWorkspace, rotation:this.context.personalRotation, mcpIdentity:this.context.personalMcpIdentity, data: this.context.personalData, human:this.context.personalHuman, mandates: this.context.personalMandates, cases: this.context.personalCases, exporter: this.context.personalExport, localUnlock: this.context.personalLocalUnlock, attachments: this.context.personalAttachments, request, response,
        owner: () => this.requireStaticToken(request, this.context.config.ownerToken), vault: this.context.personal, dispatch: this.context.personalDispatch, importer: this.context.personalImport,
        // Owner authentication occurs before this reader. JSON escaping can expand the bounded plaintext.
        readJson: () => this.readJson(request, url.pathname.endsWith("/key-rotation") ? 16*1024 : url.pathname.endsWith("/import") ? 7 * 1024 * 1024
          : /\/(records|dispatches)$/.test(url.pathname) ? 512 * 1024 : this.context.config.maxBodyBytes),
        reply: (status, body) => this.sendJson(response, status, body),
      })) return;

      if (await ownerReadHttp(method, url, {
        owner: () => this.requireStaticToken(request, this.context.config.ownerToken), preferProtocol: () => this.preferOwnerProtocol(request, response),
        readJson: () => this.readJson(request), activities: this.context.activities, routing: this.context.routing, requireActivity: id => this.requireActivity(id),
        policyChanged: () => { for (const [socket, session] of this.sessions) if (session.authenticated) this.sendSocket(socket, { type: "notification.policy.changed" }); },
        reply: (status, body) => this.sendJson(response, status, body),
      })) return;

      if (await identityHttp(method, url, {
        attention: this.context.store.pairingAttention,
        owner: () => this.requireStaticToken(request, this.context.config.ownerToken),
        readJson: allowEmpty => allowEmpty ? this.readJsonAllowEmpty(request) : this.readJson(request),
        parseProfile: value => parseOwnerProfile(value), channelOwnsPairing: code => this.context.channelOwnsPairing(code),
        pairingHasOwner: code => this.pairingOwner(code) !== null,
        administration: this.context.administration,
        devices: this.context.store, authorization: this.context.authorization, protocol: this.restProtocol(response),
        persistJournal: event => this.context.persistJournal(event), notifyApproved: (code, device, token) => this.notifyPairingApproved(code, device, token),
        deviceProfile: device => deviceProfile(device), pairing11View: pairing => pairing11View(pairing),
        invalidate: (id, reason) => this.invalidateDeviceSessions(id, reason), reply: (status, body) => this.sendJson(response, status, body),
      })) return;

      const activityRoute = activityHttpRoute(method, url.pathname);
      if (activityRoute !== null) {
        const result = await activityHttp(activityRoute, url, this.deviceCommands, {
          authorize: (scope) => this.requireDevice(request, scope),
          listInbox: (id) => this.deviceActivity.inbox(id), history: (id) => this.deviceActivity.history(id),
          readJson: () => this.readJson(request), object: (value) => requireObject(value),
          onlyKeys: (value, keys) => assertOnlyKeys(value, keys),
          text: (value, key, limit) => requireText(value, key, limit), uuid: (value, key) => optionalUuid(value, key),
          project: (id, changed) => this.deviceFacingActivityEvent(id, changed),
        });
        this.sendJson(response, result.status, result.body); return;
      }

      if (method === "GET" && url.pathname === "/v1/quota") {
        response.setHeader("Cache-Control", "no-store");
        let deviceId: string | undefined;
        if (typeof request.headers["x-octo-device-id"] === "string") {
          deviceId = this.requireDevice(request, "quota:view").id;
        } else {
          this.requireStaticToken(request, this.context.config.ownerToken);
        }
        this.sendJson(response, 200, { quota: deviceId === undefined ? this.context.quotaProjection() : this.quotaForDevice(deviceId) });
        return;
      }

      if (url.pathname.startsWith("/v2/agent-control/")) {
        const result = await agentControlHttp(method, url, this.context.agentInputInternal!, {
          owner: () => this.requireStaticToken(request, this.context.config.ownerToken), readJson: () => this.readJson(request), observations: () => this.context.observations.list(),
        });
        this.sendJson(response, result.status, result.body); return;
      }
      if (url.pathname.startsWith("/v2/agent-input/")) {
        if (!(request.socket as { encrypted?: boolean }).encrypted && !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(request.socket.remoteAddress ?? "")) throw new HttpError(403, "项目提问需要设备 TLS 入口");
        const result = await agentInputHttp(method, url, this.context.agentInputInternal!, {
          authorize: () => this.requireAssistantHttpDevice(request).id,
          readJson: () => this.readJson(request),
        });
        this.sendJson(response, result.status, result.body);
        return;
      }

      if (await assistantHttp(method, url, {
        authorize: query => query ? this.requireAssistantHttpDevice(request) : this.requireDevice(request, "activity:view"), readJson: () => this.readJson(request),
        understand: (id, text) => this.understandUtterance(id, text), current: id => this.context.store.getDevice(id), ready: () => this.context.ready, active: id => this.context.authorization.active(id),
        assistant: this.assistant, assistantDevice: device => this.assistantDevice(device), log: entry => this.logVoice(entry), remember: (device, channel, voice, payload) => this.rememberSpeech(device, channel, voice, payload),
        reply: (status, body) => this.sendJson(response, status, body), hasDeviceId: typeof request.headers["x-octo-device-id"] === "string", status: device => this.assistantStatusBody(device),
        owner: () => this.requireStaticToken(request, this.context.config.ownerToken), ownerStatus: () => ({ protocol: ASSISTANT_PROTOCOL, intent: this.context.config.assistantLlm ? "llm" : "rules",
          stt: { ...describeSttCommand(this.context.config.stt ?? { command: null, timeoutMs: 0 }), ...this.voice.sttStats, inflight: this.voice.inflightCount }, audio_sessions: this.voice.sessionCount }),
      })) return;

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

  acceptSocket(socket: WebSocket, consumptionOffered = false, pagedSyncOffered = false): void {
    if (!this.context.ready) {
      socket.close(1013, "gateway not ready");
      return;
    }
    const authTimer = setTimeout(() => {
      socket.close(4001, "authentication timeout");
    }, 10_000);
    const session: ClientSession = { authenticated: false, authTimer, pagedSyncOffered };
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
      capabilities: HELLO_CAPABILITIES.filter((cap) => (cap !== "consumption_v1" || consumptionOffered) && (cap !== "paged_sync_v1" || pagedSyncOffered)),
      activity_schema: "1.1.0",
      event_schema: "1.1.0",
    });
  }

  private handleSocketMessage(socket: WebSocket, data: RawData): void {
    try {
      if (!this.context.ready) {
        throw new HttpError(503, "网关尚未就绪");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(data.toString()) as unknown;
      } catch {
        throw new HttpError(400, "消息格式错误");
      }
      const message = requireObject(parsed);
      const type = requireText(message.type, "type", 64);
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

      const device = this.context.store.getDevice(session.deviceId);
      if (device !== null && device.revoked_at !== null) {
        throw new SocketAuthError("device_revoked");
      }
      if (
        device === null ||
        session.tokenHash === undefined ||
        device.token_hash !== session.tokenHash ||
        !this.context.authorization.active(device.id) ||
        session.authorizationFingerprint !== this.context.authorization.fingerprint(device.id)
      ) {
        throw new SocketAuthError("auth_failed");
      }

      if (type === "activity.read" || type === "activity.dismiss") {
        this.requireScope(device, "activity:read");
        const activityId = requireUuid(message.activity_id, "activity_id");
        this.deviceCommands.change(device.id, activityId, type === "activity.read" ? "read" : "dismiss");
        return;
      }
      if (type === "reply.submit") {
        this.requireScope(device, "reply:create");
        const text = requireText(message.text, "text", 4_000);
        const activityId = optionalUuid(message.activity_id, "activity_id");
        const requestId = optionalUuid(message.request_id, "request_id");
        const result = this.deviceCommands.reply(device.id, {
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
        assertOnlyKeys(message, ["type", "audio_id", "codec", "sample_rate", "channels", "duration_ms", "conversation_id", "turn_id"]);
        requireUuid(message.conversation_id, "conversation_id");
        requireUuid(message.turn_id, "turn_id");
        if (this.context.agentInputInternal!.projects(device.id).length === 0) throw new HttpError(403, "没有项目提问授权");
        this.voice.handleAudioBegin(device, { ...message, type: "audio.begin" });
        this.voice.transcribeOnly(String(message.audio_id));
        return;
      }

      if (type === "audio.begin") {
        this.requireAudioBeginScope(device, message);
        this.voice.handleAudioBegin(device, message);
        return;
      }
      if (type === "audio.chunk") {
        this.requireAudioSessionScope(device, message);
        this.voice.handleAudioChunk(socket, device, message);
        return;
      }
      if (type === "audio.end") {
        this.requireAudioSessionScope(device, message);
        this.voice.handleAudioEnd(socket, device, message);
        return;
      }
      if (type === "audio.cancel") {
        this.requireAudioSessionScope(device, message);
        this.voice.handleAudioCancel(socket, device, message);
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

  typedClientError(
    error: unknown,
  ): { status: number; message: string; payload: Record<string, unknown> } | null {
    if (error instanceof SyncReset) return { status: 409, message: error.message, payload: { code: "resync_required", reason: error.reason } };
    if (error instanceof HttpError) {
      return { status: error.status, message: error.message, payload: error.payload };
    }
    if (error instanceof ConnectorError) return { status: error.code === "target_mismatch" ? 503 : 409, message: error.message, payload: {} };
    if (error instanceof ClientError) {
      return { status: error.status, message: error.message, payload: {} };
    }
    if (error instanceof ApplicationError) return { status: ({ internal: 500, gone: 410, too_large: 413, invalid: 400, unauthorized: 401, forbidden: 403, not_found: 404, conflict: 409, exhausted: 429, unavailable: 503, rejected: 409 })[error.code], message: error.message, payload: {} };
    return null;
  }

  private configuredSecrets(): string[] {
    const secrets = [this.context.config.sourceToken, this.context.config.ownerToken];
    if (this.context.config.feishu) secrets.push(this.context.config.feishu.appSecret);
    if (this.context.config.callback !== null) {
      secrets.push(this.context.config.callback.secret);
    }
    if (this.context.config.ntfy !== null) {
      secrets.push(this.context.config.ntfy.callbackSecret);
      if (this.context.config.ntfy.accessToken !== undefined) {
        secrets.push(this.context.config.ntfy.accessToken);
      }
    }
    return secrets;
  }

  sanitizeGatewayText(error: unknown, fallback: string): string {
    return redactErrorMessage(error, fallback, this.configuredSecrets());
  }

  logInternalError(error: unknown): void {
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
    assertOnlyKeys(message, [
      "type",
      "device_id",
      "label",
      "protocol_version",
      "capabilities",
      "profile",
    ]);
    const deviceId = requireDeviceId(message.device_id);
    const label = requireText(message.label, "label", 80);
    const existing = this.context.store.getDevice(deviceId);
    const selected = selectWsSession(message, existing, true);
    if (existing !== null && existing.revoked_at === null) {
      throw new HttpError(409, "设备已配对，请使用已有 token 认证");
    }
    const requestedProfile = Object.prototype.hasOwnProperty.call(message, "profile")
      ? parseRequestedProfile(message.profile)
      : null;
    session.protocol_version = selected.protocol;
    session.capabilities = selected.capabilities;

    const protocolStored = Object.prototype.hasOwnProperty.call(message, "protocol_version")
      ? selected.protocol
      : null;
    const capabilitiesStored = Object.prototype.hasOwnProperty.call(message, "capabilities")
      ? JSON.stringify(selected.capabilities)
      : null;
    const pending = this.context.store
      .listPendingPairings(new Date().toISOString())
      .find((pairing) => pairing.device_id === deviceId);
    // Public device metadata and the displayed six-digit code prove no
    // connection ownership. A second socket may not take over a live request.
    if (pending && this.pairingOwner(pending.code) !== null && session.pendingCode !== pending.code) {
      throw new HttpError(409, "此设备已有待批准连接，请保留原连接或关闭后重新配对");
    }
    if (
      pending !== undefined &&
      session.pendingCode === pending.code &&
      pairingRequestTuple({
        deviceId,
        label,
        protocol: selected.protocol,
        capabilities: selected.capabilities,
        profileJson: requestedProfile,
      }) === storedPairingTuple(pending)
    ) {
      clearTimeout(session.authTimer);
      session.authTimer = setTimeout(() => {
        socket.close(4001, "pairing approval timeout");
      }, this.context.config.pairingTtlMs);
      session.pendingCode = pending.code;
      this.sendPairingRequired(socket, pending, selected, requestedProfile, session.pendingEventId ?? null);
      return;
    }

    const { challenge, event } = this.context.pairingRequests.create({
      device_id: deviceId, label, requested_protocol_version: protocolStored,
      requested_capabilities: capabilitiesStored, requested_profile: requestedProfile,
    });
    clearTimeout(session.authTimer);
    session.authTimer = setTimeout(() => { socket.close(4001, "pairing approval timeout"); }, this.context.config.pairingTtlMs);
    session.pendingCode = challenge.code;
    session.pendingEventId = event.event_id;
    this.sendPairingRequired(socket, challenge, selected, requestedProfile, event.event_id);
  }


  private handleSocketAuth(
    socket: WebSocket,
    session: ClientSession,
    message: Record<string, unknown>,
  ): void {
    assertOnlyKeys(message, [
      "type",
      "device_id",
      "token",
      "protocol_version",
      "capabilities",
    ]);
    const deviceId = requireDeviceId(message.device_id);
    const token = requireText(message.token, "token", 256);
    const device = this.context.store.getDevice(deviceId);
    if (device !== null && device.revoked_at !== null) {
      throw new SocketAuthError("device_revoked");
    }
    if (device === null || !tokenMatchesHash(token, device.token_hash)) {
      throw new SocketAuthError("auth_failed");
    }
    if (!this.context.authorization.active(deviceId)) throw new SocketAuthError("authorization_changed");
    this.requireScope(device, "activity:view");
    const selected = selectWsSession(message, device, false);
    if (selected.capabilities.includes("paged_sync_v1") && !session.pagedSyncOffered) {
      if (Object.prototype.hasOwnProperty.call(message, "capabilities")) throw new SocketNegotiationError("unsupported_capability");
      // A previous client may have persisted this opt-in; omission must preserve legacy auth.
      selected.capabilities = selected.capabilities.filter(capability => capability !== "paged_sync_v1");
    }
    let current = device;
    if (
      Object.prototype.hasOwnProperty.call(message, "protocol_version") ||
      Object.prototype.hasOwnProperty.call(message, "capabilities")
    ) {
      current = this.persistDeviceProtocol(device.id, selected.protocol, selected.capabilities);
    }
    if (selected.capabilities.includes("paged_sync_v1")) session.syncSession = randomUUID();
    else delete session.syncSession;
    session.authenticated = true;
    session.deviceId = deviceId;
    session.tokenHash = current.token_hash;
    session.authorizationFingerprint = this.context.authorization.fingerprint(current.id);
    session.protocol_version = selected.protocol;
    session.capabilities = selected.capabilities;
    delete session.pendingCode;
    delete session.pendingEventId;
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
              ...deviceProfile(current),
              profile_source: current.profile_source,
              protocol_version: current.protocol_version,
              capabilities: selected.capabilities,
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
    if (session.syncSession) authOk.sync_session = session.syncSession;
    this.sendSocket(socket, authOk);
    try {
      this.sendSocket(socket, {
        type: "sync", activities: session.syncSession ? [] : this.deviceActivity.sync(current.id, MAX_SOCKET_BUFFER_BYTES),
        server_time: new Date().toISOString(),
      });
    } catch (error) {
      if (!(error instanceof SyncPayloadLimit)) throw error;
      this.rejectOversizeSync(socket); return;
    }
    if (current.scopes.includes("quota:view")) {
      this.sendSocket(socket, { type: "quota.sync", quota: this.context.quotaProjection() });
    }
  }

  private notifyPairingApproved(code: string, device: Device, token: string): void {
    const owner = this.pairingOwner(code);
    if (owner === null) return;
    const [socket, session] = owner;
    // Consume before sending, including a failed/closed transport. Recovery
    // requires explicit revocation/re-pairing, never delivery to a new socket.
    delete session.pendingCode;
    delete session.pendingEventId;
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
        approved.profile = deviceProfile(device);
        approved.profile_source = device.profile_source;
      }
      this.sendSocket(socket, approved);
  }

  private pairingOwner(code: string): [WebSocket, ClientSession] | null {
    for (const entry of this.sessions) {
      if (entry[1].pendingCode === code && entry[0].readyState === WebSocket.OPEN) return entry;
    }
    return null;
  }

  isDeviceEligible(device: Device, activity: Activity): boolean {
    return this.context.authorization.cap(device.id, activity) !== null;
  }

  presentationForDevice(activity: Activity, deviceId: string): PresentationCap | null {
    return this.context.authorization.cap(deviceId, activity);
  }

  get deviceActivity(): DeviceActivityQuery {
    return new DeviceActivityQuery(this.context.activities, this.context.authorization, this.context.store);
  }

  get deviceCommands(): DeviceActivityCommands {
    return new DeviceActivityCommands(this.context.activities, this.deviceActivity, this.context.store, this.context.authorization,
      result => this.broadcastForActivity(result.activity, { type: "activity.updated", activity: result.activity, event: result.event }));
  }

  private projectEventForDevice(
    event: EventEnvelope,
    activity: Activity,
    deviceId: string,
  ): EventEnvelope {
    const presentation = this.presentationForDevice(activity, deviceId) ?? "summary";
    const device = this.context.store.getDevice(deviceId);
    if (device?.form_factor === "wearable" || this.context.authorization.description(deviceId).parent_id !== null) {
      return eventForPresentation(event, "summary", { ...activity, sensitivity: "high" });
    }
    return eventForPresentation(event, presentation, activity);
  }

  private deviceFacingActivityEvent(
    deviceId: string,
    result: { activity: Activity; event: EventEnvelope | null },
  ): { activity: Activity; event: EventEnvelope | null } {
    return {
      activity: this.deviceActivity.project(result.activity, deviceId),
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
      next.activity = this.deviceActivity.project(activity, deviceId);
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
          ? this.deviceActivity.project(item as unknown as Activity, deviceId)
          : item,
      );
    }
    return next;
  }

  broadcastActivity(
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
      const device = this.context.store.getDevice(session.deviceId);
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
        current = this.context.activities.recordDelivery(activity.id, device.id).activity;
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
    const device = this.context.store.getDevice(deviceId);
    return device !== null && deviceRecordCanReceive(device);
  }

  private invalidateDeviceSessions(deviceId: string, reason: string, preserveIdentity = false): void {
    this.voice.invalidate();
    const failure = new SocketAuthError(
      reason === SOCKET_AUTH.auth_failed.error ? "auth_failed" : "device_revoked",
    );
    for (const [socket, session] of this.sessions) {
      if (session.deviceId !== deviceId && (session.deviceId === undefined ||
          (this.context.authorization.active(session.deviceId) &&
           session.authorizationFingerprint === this.context.authorization.fingerprint(session.deviceId)))) {
        continue;
      }
      const current = session.deviceId === undefined ? null : this.context.store.getDevice(session.deviceId);
      const changeOnly = current !== null && current.revoked_at === null &&
        current.token_hash === session.tokenHash && this.context.authorization.active(current.id);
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

  private quotaForDevice(deviceId: string): QuotaProjection {
    return this.context.authorization.projectQuota(deviceId, this.context.quotaProjection());
  }

  get assistant(): AssistantService {
    if (this.context.assistantInternal === null) throw new Error("网关尚未就绪");
    return this.context.assistantInternal;
  }

  private assistantDevice(device: Device): AssistantDevice {
    return { id: device.id, tokenHash: device.token_hash, fingerprint: this.context.authorization.fingerprint(device.id), scopes: device.scopes };
  }

  sourceTasksGranted(deviceId: string): boolean {
    const description = this.context.authorization.description(deviceId);
    return description.mode === "explicit" && description.grant.source_keys.length > 0;
  }

  logVoice(entry: Record<string, unknown>): void {
    // 只记录阶段、标识与计数；转写文本、音频与凭据不进日志
    process.stdout.write(`${JSON.stringify({ level: "info", ...entry })}\n`);
  }

  private audioCompatibility(audio: unknown): Record<string, unknown> {
    const declared = requireObject(audio);
    assertOnlyKeys(declared, ["codecs", "sample_rates", "channels", "streaming", "max_duration_ms"]);
    const list = (value: unknown, name: string): unknown[] => {
      if (!Array.isArray(value) || value.length === 0 || value.length > 8) throw new HttpError(400, `audio.${name} 必须是 1-8 项数组`);
      return value;
    };
    const codecs = list(declared.codecs, "codecs");
    const rates = list(declared.sample_rates, "sample_rates").filter((rate): rate is number =>
      typeof rate === "number" && Number.isInteger(rate) && rate >= 8_000 && rate <= 48_000);
    const channels = list(declared.channels, "channels").filter((count): count is number => count === 1 || count === 2);
    if (declared.streaming !== undefined && typeof declared.streaming !== "boolean") throw new HttpError(400, "audio.streaming 必须是布尔值");
    if (declared.max_duration_ms !== undefined) requireInteger(declared.max_duration_ms, "audio.max_duration_ms", 1, 600_000);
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
    const configured = this.context.config.stt !== undefined && this.context.config.stt.command !== null;
    return {
      protocol: ASSISTANT_PROTOCOL,
      service: {
        stt: { state: configured ? "configured" : "unconfigured", ...this.voice.sttStats },
        assistant: { state: "ready", max_reply_bytes: ASSISTANT_MAX_TEXT_BYTES, intent: this.context.config.assistantLlm ? "llm" : "rules" },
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
    assertOnlyKeys(message, ["type", "request_id", "audio"]);
    const requestId = optionalUuid(message.request_id, "request_id");
    this.sendSocket(socket, {
      type: "assistant.status",
      ...(requestId === undefined ? {} : { request_id: requestId }),
      ...this.assistantStatusBody(device, message.audio),
    });
  }

  private async sendAssistantReply(socket: WebSocket, device: Device, input: { conversationId: string; turnId: string; text: string }): Promise<void> {
    const llm = await this.understandUtterance(device.id, input.text);
    // 等待模型期间设备可能断线、撤销、换绑或收缩 scope：只回复仍有效的原会话
    const current = this.context.store.getDevice(device.id);
    if (!assistantIdentityStillValid({
      ready: this.context.ready, current, expectedTokenHash: device.token_hash,
      authorizationActive: this.context.authorization.active(device.id),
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
    const config = this.context.config.assistantLlm;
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
    assertOnlyKeys(message, ["type", "conversation_id", "turn_id", "text"]);
    const conversationId = requireUuid(message.conversation_id, "conversation_id");
    const turnId = requireUuid(message.turn_id, "turn_id");
    const text = requireText(message.text, "text", AUDIO_MAX_TEXT_LENGTH);
    void this.sendAssistantReply(socket, device, { conversationId, turnId, text }).catch((error: unknown) => this.logInternalError(error));
  }

  private handleAssistantConfirm(socket: WebSocket, device: Device, message: Record<string, unknown>): void {
    assertOnlyKeys(message, ["type", "conversation_id", "turn_id", "confirmation_id", "option"]);
    const conversationId = requireUuid(message.conversation_id, "conversation_id");
    const turnId = requireUuid(message.turn_id, "turn_id");
    const confirmationId = requireUuid(message.confirmation_id, "confirmation_id");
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
    assertOnlyKeys(message, ["type", "conversation_id", "turn_id"]);
    const conversationId = requireUuid(message.conversation_id, "conversation_id");
    const turnId = optionalUuid(message.turn_id, "turn_id");
    this.voice.cancelConversation(socket, device, conversationId, turnId);
    this.sendSocket(socket, this.assistant.cancel(this.assistantDevice(device), { conversationId, ...(turnId === undefined ? {} : { turnId }) }));
  }

  /** 同设备新 begin 中止仍在识别的旧音频；助手模式的旧音频收到 superseded 终态。 */

  broadcastQuotaUpdate(): void {
    if (!this.context.ready) return;
    let quota: QuotaProjection | null = null;
    for (const [socket, session] of this.sessions) {
      if (
        socket.readyState !== WebSocket.OPEN ||
        !session.authenticated ||
        session.deviceId === undefined
      ) {
        continue;
      }
      const device = this.context.store.getDevice(session.deviceId);
      if (
        device === null ||
        device.revoked_at !== null ||
        !device.scopes.includes("quota:view")
      ) {
        continue;
      }
      quota ??= this.context.quotaProjection();
      this.sendSocket(socket, { type: "quota.updated", quota });
    }
  }

  broadcastForActivity(activity: Activity, message: unknown): void {
    for (const [socket, session] of this.sessions) {
      if (
        socket.readyState !== WebSocket.OPEN ||
        !session.authenticated ||
        session.deviceId === undefined
      ) {
        continue;
      }
      const device = this.context.store.getDevice(session.deviceId);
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
    const token = bearerToken(request);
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
    const session = this.voice.session(audioId);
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

  private async dispatchPresentation(method: string, url: URL, request: IncomingMessage, response: ServerResponse): Promise<void> {
    const route = presentationRoute(method, url.pathname);
    if (this.context.presentation === null || route === null) throw new HttpError(404, "接口不存在");
    const actor = route === "owner"
      ? { kind: "owner" as const }
      : { kind: "device" as const, device: this.presentationActor(this.requirePresentationDevice(request)) };
    if (route === "owner") this.requireStaticToken(request, this.context.config.ownerToken);
    const avatarUpload = method === "POST" && url.pathname === "/v2/owner/presentation/avatars";
    const raw = await this.readLimited(request, avatarUpload ? 16 * 1024 * 1024 : this.context.config.maxBodyBytes);
    const json = !avatarUpload && raw !== null && raw.length > 0 ? requireObject(parseJsonBytes(raw)) : null;
    const range = typeof request.headers.range === "string" ? request.headers.range : undefined;
    const result = await presentationHttp(this.context.presentation, {
      method, path: url.pathname, actor, json, raw: avatarUpload ? raw : null,
      ...(range === undefined ? {} : { range }),
    });
    response.statusCode = result.status;
    response.setHeader("Content-Type", result.contentType);
    response.setHeader("Cache-Control", "no-store");
    for (const [key, value] of Object.entries(result.headers)) response.setHeader(key, value);
    response.end(result.body);
  }

  presentationActor(device: Device): DeviceActor {
    const auth = this.context.authorization.description(device.id);
    return {
      id: device.id,
      presentation: device.presentation_cap,
      active: this.context.authorization.active(device.id),
      parentActive: auth.parent_id === null || this.context.authorization.active(auth.parent_id),
      generation: auth.generation,
      bindingId: auth.binding_id,
      authorizationKey: this.context.authorization.fingerprint(device.id),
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

  notifyPresentation(deviceId: string, event: Record<string, unknown>): void {
    for (const [socket, session] of this.sessions) {
      if (session.authenticated && session.deviceId === deviceId && socket.readyState === WebSocket.OPEN) this.sendSocket(socket, event);
    }
  }

  private rememberSpeech(device: Device, channel: string, voice: boolean, payload: { type?: string; conversation_id?: string; turn_id?: string; speech?: string; text?: string; confirmation_id?: string; confirmation?: { id?: string; expires_at?: string; target?: { id?: string } } }): void {
    if (this.context.presentation === null || payload.conversation_id === undefined || payload.turn_id === undefined) return;
    const confirmationId = payload.confirmation_id ?? payload.confirmation?.id;
    const kind = payload.type === "assistant.action_result" ? "action_result" : "reply";
    const evidence = this.assistant.speechEvidence(device.id, payload.conversation_id, payload.turn_id, kind, confirmationId);
    const activities = (evidence?.activities ?? []).map((item) => {
      const current = this.context.activities.get(item.id);
      const presentation = current === null ? "" : this.context.authorization.cap(device.id, current) ?? "";
      return { id: item.id, updated_at: item.updated_at, presentation };
    });
    this.context.presentation.noteAssistant({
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

  requireDevice(request: IncomingMessage, scope: DeviceScope): Device {
    const token = bearerToken(request);
    const deviceId = request.headers["x-octo-device-id"];
    if (token === null || typeof deviceId !== "string") {
      throw new HttpError(401, "缺少设备认证");
    }
    const device = this.context.store.getDevice(deviceId);
    if (device !== null && device.revoked_at === null && tokenMatchesHash(token, device.token_hash) && this.context.authorization.suspended(deviceId)) {
      throw new HttpError(423, "设备接入已暂停，恢复后可使用原凭据");
    }
    if (
      device === null ||
      device.revoked_at !== null ||
      !tokenMatchesHash(token, device.token_hash) ||
      !this.context.authorization.active(deviceId)
    ) {
      throw new HttpError(401, "设备认证失败");
    }
    this.requireScope(device, scope);
    return device;
  }

  requireScope(device: Device, scope: DeviceScope): void {
    if (!device.scopes.includes(scope)) {
      throw new HttpError(403, `设备缺少 scope: ${scope}`);
    }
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

  private requireActivity(id: string): Activity {
    const activity = this.context.activities.get(id);
    if (activity === null) {
      throw new HttpError(404, "Activity 不存在");
    }
    return activity;
  }

  private async readJson(request: IncomingMessage, maxBytes = this.context.config.maxBodyBytes): Promise<unknown> {
    const raw = await this.readJsonBytes(request, maxBytes);
    if (raw === null) {
      throw new HttpError(400, "请求体不能为空");
    }
    return parseJsonBytes(raw);
  }

  private async readJsonAllowEmpty(request: IncomingMessage): Promise<unknown> {
    const raw = await this.readJsonBytes(request);
    if (raw === null) {
      return {};
    }
    return parseJsonBytes(raw);
  }

  private async readJsonBytes(request: IncomingMessage, maxBytes = this.context.config.maxBodyBytes): Promise<Buffer | null> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of request) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buffer.length;
      if (size > maxBytes) {
        throw new HttpError(413, "请求体过大");
      }
      chunks.push(buffer);
    }
    if (chunks.length === 0) {
      return null;
    }
    return Buffer.concat(chunks);
  }

  private requireSyncSession(deviceId: string, nonce: string | undefined): ClientSession {
    if (nonce) for (const [socket, session] of this.sessions) {
      if (socket.readyState === WebSocket.OPEN && session.authenticated && session.deviceId === deviceId && session.syncSession === nonce &&
          session.authorizationFingerprint === this.context.authorization.fingerprint(deviceId)) return session;
    }
    throw new HttpError(409, "分页同步连接或授权已失效");
  }
  private signSyncReceipt(ticket: SyncPageReceipt): string {
    const body = Buffer.from(JSON.stringify(ticket)).toString("base64url");
    return `${body}.${createHmac("sha256", this.context.config.ownerToken).update(`anyvia-sync-page-v1:${body}`).digest("base64url")}`;
  }
  private decodeSyncReceipt(token: string, deviceId: string, session: ClientSession): SyncPageReceipt {
    const [body, signature, extra] = token.split(".");
    if (!body || !signature || extra || !/^[A-Za-z0-9_-]+$/.test(body) || !/^[A-Za-z0-9_-]{43}$/.test(signature)) throw new HttpError(400, "同步回执格式无效");
    const expected = createHmac("sha256", this.context.config.ownerToken).update(`anyvia-sync-page-v1:${body}`).digest();
    if (!timingSafeEqual(expected, Buffer.from(signature, "base64url"))) throw new HttpError(403, "同步回执不属于已发送页面");
    let ticket: SyncPageReceipt; try { ticket = JSON.parse(Buffer.from(body, "base64url").toString()) as SyncPageReceipt; } catch { throw new HttpError(400, "同步回执格式无效"); }
    if (ticket.device !== deviceId || ticket.session !== session.syncSession || ticket.authorization !== session.authorizationFingerprint) throw new HttpError(409, "同步回执连接或授权已失效");
    return ticket;
  }
  private rejectOversizeSync(socket: WebSocket): void {
    const session = this.sessions.get(socket); if (session) { session.authenticated = false; delete session.syncSession; }
    socket.send(JSON.stringify({ type: "error", code: "sync_requires_upgrade", error: "同步消息超过单帧预算，请使用支持分页同步的客户端" }));
    socket.close(1009, "sync_requires_upgrade");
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
      const device = this.context.store.getDevice(session.deviceId);
      if (device === null || device.revoked_at !== null || device.token_hash !== session.tokenHash ||
          !this.context.authorization.active(device.id) ||
          session.authorizationFingerprint !== this.context.authorization.fingerprint(device.id)) {
        session.authenticated = false;
        this.rejectSocketAuth(socket, new SocketAuthError("device_revoked"));
        return;
      }
      if (isPlainRecord(message)) {
        if (typeof message.type === "string" && message.type.startsWith("quota.")) {
          if (!device.scopes.includes("quota:view")) return;
          message = { ...message, quota: this.quotaForDevice(device.id) };
        } else if (isPlainRecord(message.activity)) {
          const current = this.context.activities.get(String(message.activity.id));
          if (current === null || this.context.authorization.cap(device.id, current) === null) return;
          message = this.projectSocketMessageForDevice({ ...message, activity: current }, device.id);
        } else if (Array.isArray(message.activities)) {
          message = { ...message, activities: message.activities.flatMap((item) => {
            if (!isPlainRecord(item)) return [];
            const current = this.context.activities.get(String(item.id));
            const projected = current === null ? null : this.context.authorization.project(device.id, current);
            return projected === null ? [] : [projected];
          }) };
        }
      }
    }
    const protocol = session?.protocol_version ?? "1.0.0";
    if (!(isPlainRecord(message) && message.type === "hello") && !session?.capabilities?.includes("consumption_v1")) message = withoutConsumption(message);
    const encoded = JSON.stringify(protocol === "1.1.0" ? message : projectOutbound(message));
    const bytes = Buffer.byteLength(encoded);
    if (bytes > MAX_SOCKET_BUFFER_BYTES) { this.rejectOversizeSync(socket); return; }
    if (socket.bufferedAmount + bytes > MAX_SOCKET_BUFFER_BYTES) { socket.close(1013, "slow_consumer"); return; }
    socket.send(encoded);
  }

  sendJson<T>(response: ServerResponse, status: number, body: T): void {
    const protocol = this.optionalRestProtocol(response);
    response.statusCode = status;
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    if (protocol !== undefined) {
      response.setHeader("Octoooo-Protocol-Version", protocol);
    }
    response.end(
      JSON.stringify((response as ProtocolBoundResponse).consumptionV1
        ? (protocol === "1.1.0" ? body : projectOutbound(body))
        : withoutConsumption(protocol === "1.1.0" ? body : projectOutbound(body))),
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
      throw unsupportedProtocol("");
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
        throw unsupportedProtocol(explicit);
      }
      return explicit;
    }
    const device = this.optionalAuthenticatedDevice(request);
    if (device !== null) return device.protocol_version;
    return "1.0.0";
  }

  private optionalAuthenticatedDevice(request: IncomingMessage): Device | null {
    const token = bearerToken(request);
    const deviceId = request.headers["x-octo-device-id"];
    if (token === null || typeof deviceId !== "string") return null;
    const device = this.context.store.getDevice(deviceId);
    if (
      device === null ||
      device.revoked_at !== null ||
      !tokenMatchesHash(token, device.token_hash) ||
      !this.context.authorization.active(deviceId)
    ) {
      return null;
    }
    return device;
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
      const replayed = this.context.store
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

  private persistDeviceProtocol(
    deviceId: string,
    protocol: ProtocolVersion,
    capabilities: CapabilityName[],
  ): Device {
    this.context.store.setDeviceProtocol(deviceId, protocol, capabilities);
    const updated = this.context.store.getDevice(deviceId);
    if (updated === null) {
      throw new Error("设备协议写入后丢失");
    }
    return updated;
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
    if (channel !== "ntfy" || this.context.config.ntfy === null) return;
    response.setHeader(
      "Access-Control-Allow-Origin",
      new URL(this.context.config.ntfy.serverUrl).origin,
    );
    response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    response.setHeader("Vary", "Origin");
  }
}

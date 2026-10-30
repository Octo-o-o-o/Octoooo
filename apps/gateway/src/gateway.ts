import type {PersonalCloudBackup} from './backup-cloud/service.js';
import type {BackupRestrictionWitness} from './backup-cloud/restriction-witness.js';
import type {MacOpenClawConnections} from "./gateway/personal-openclaw-macos.js";
import type {MacClaudeConnections,MacOpenCodeConnections} from "./gateway/personal-macos-native.js";
import type {PersonalMaintenanceManaged} from "./gateway/personal-maintenance-managed.js";
import type {PersonalFollowups} from './adapters/sqlite/personal-followups.js';
import type {PersonalMaintenance} from './adapters/sqlite/personal-maintenance.js';
import type {PersonalMandateResponses} from "./adapters/sqlite/personal-mandate-responses.js";
import type {PersonalDeviceArtifacts} from "./adapters/sqlite/personal-device-artifacts.js";
import type {PersonalArtifacts} from "./adapters/sqlite/personal-artifacts.js";
import type {PersonalAttention} from "./adapters/sqlite/personal-attention.js";
import type {SaydoLocalServices} from "./adapters/saydo/connection-runtime.js";
import type {LinuxOpenClawConnections} from './gateway/personal-openclaw-linux.js';
import type {ManagedOpenClawInvocations,OpenClawHostScopePort} from "./gateway/personal-openclaw-managed.js";
import type {PersonalProviderMedia} from "./adapters/sqlite/personal-provider-media.js";
import type {PersonalDeviceMedia} from "./adapters/sqlite/personal-device-media.js";
import {PersonalDevicePush} from "./gateway/personal-device-push.js";
import type {PersonalDeviceInput} from "./gateway/personal-device-input.js";
import type {PersonalDeviceAccess} from "./adapters/sqlite/personal-device-access.js";
import { RuntimeWriterLease } from "./runtime-writer-lease.js";
import { assertUpgradeGatewayStart } from "./upgrade-start-guard.js";
import type {ControlledLinuxConnections} from "./gateway/controlled-host/controlled-linux-connections.js";
import type {LinuxOpenCodeConnections} from './gateway/personal-opencode-linux.js';
import type {ManagedOpenCodeInvocations,OpenCodeHostScopePort} from "./gateway/personal-opencode-managed.js";
import type {ManagedClaudeInvocations,ClaudeExecutionScopePort} from "./gateway/personal-claude-managed.js";
import type {OwnedClaudeConnections} from "./gateway/personal-claude-runtime.js";
import type {PersonalOnboarding} from "./adapters/sqlite/personal-onboarding.js";
import type {PersonalWorkspace} from "./adapters/sqlite/personal-workspace.js";
import type {PersonalProductConnections} from "./adapters/sqlite/personal-product-connections.js";
import type {OpenClawConnections} from "./gateway/personal-openclaw-runtime.js";
import type {OwnedOpenCodeConnections} from "./gateway/personal-opencode-runtime.js";
import type {OwnedAcpConnections} from "./gateway/personal-acp-runtime.js";
import type {PersonalConnectionTrials} from "./adapters/sqlite/personal-connection-trials.js";
import type {PersonalConnections} from "./adapters/sqlite/personal-connections.js";
import type {OwnedCodexConnections} from "./gateway/personal-connections-runtime.js";
import type { PersonalKeyRotationJournal } from "./adapters/sqlite/personal-key-rotation-journal.js";
import type {PersonalMcpIdentity} from "./adapters/sqlite/personal-mcp-identity.js";
import type {PersonalMcpConsumer} from "./adapters/sqlite/personal-mcp-consumer.js";
import type {PersonalMcpHttpRuntime} from "./gateway/personal-mcp-http.js";
import type {PersonalMcpOAuthHttp} from "./gateway/personal-mcp-oauth-http.js";
import type { PersonalHumanRuntime } from "./gateway/personal-human-runtime.js";
import type { PersonalDataAccess } from "./adapters/sqlite/personal-data-access.js";
import type { PersonalMandates } from "./adapters/sqlite/personal-mandates.js";
import type { AuthenticatedDesktopHost } from "./adapters/macos/local-protection.js";
import type { PersonalCases } from "./adapters/sqlite/personal-cases.js";
import { sourceDeliveryHttp, sourceDeliveryPath } from "./gateway/source-delivery-http.js";
import type { LocalUnlockService } from "./modules/personal/ports/local-unlock.js";
import type { PersonalExport } from "./adapters/sqlite/personal-export.js";
import type { PersonalImport } from "./adapters/sqlite/personal-import.js";
import type { PersonalAttachments } from "./adapters/sqlite/personal-attachments.js";
import type { PersonalVault } from "./adapters/sqlite/personal-vault.js";
import type { PersonalDispatch } from "./adapters/sqlite/personal-dispatch.js";
import { type SourceDeliveryService } from "./modules/source-delivery/application/service.js";
import { composeSourceDeliveries } from "./gateway/composition.js";
import { DeviceChannelQuery } from "./modules/channel/application/device-query.js";
import { PairingRequests } from "./modules/identity/application/pairing-request.js";
import { createPairingCode } from "./security.js";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { dirname } from "node:path";
import { WebSocketServer } from "ws";
import { type ActivityService, type CreateActivityInput } from "./activity-service.js";
import { NtfyAdapter } from "./adapters/ntfy.js";
import { providerPushSender } from "./adapters/push/provider.js";
import { SessionScanner } from "./adapters/session-scan.js";
import { SqliteAttentionRepository } from "./adapters/sqlite/attention.js";
import { ConsumptionStore } from "./adapters/sqlite/consumption.js";
import { SqlitePushRepository } from "./adapters/sqlite/push.js";
import { type AgentInput } from "./agent-input.js";
import { type QueryAuthorization } from "./authorization.js";
import { FeishuChannel } from "./channels/feishu/channel.js";
import { acceptedNewSession, acceptedNewSessionKey } from "./channels/feishu/control-acceptance.js";
import type { FeishuConfig } from "./channels/feishu/protocol.js";
import { ChannelStore } from "./channels/feishu/store.js";
import type { FeishuTransport } from "./channels/feishu/transport.js";
import { ClientError } from "./client-error.js";
import type { GatewayConfig } from "./config.js";
import { readCodexBar, readCodexBarAll, readerIdentity, verifyReader } from "./consumption/codexbar.js";
import { assertSourceRoots } from "./consumption/config.js";
import { readYousageCosts } from "./consumption/yousage.js";
import { deviceHttpAllowed } from './device-ingress.js';
import { isCanonicalLoopbackHost } from "./endpoint.js";
import { EventJournal, type EventJournalHooks } from "./events.js";
import { composePresentation, composeServices } from "./gateway/composition.js";
import {PersonalExecutionRuntime} from './gateway/personal-execution.js';
import {loadBoundedOwnerTestWindow} from './adapters/bounded-owner-test-window.js';
import {createHash} from 'node:crypto';
import { applyCors } from "./gateway/origin.js";
import { GatewayProtocolAdapter } from "./gateway/protocol-adapter.js";
import { createTransport } from "./gateway/transport.js";
import { HttpError } from "./gateway/validation.js";
import { GatewayWorkers } from "./gateway/workers.js";
import { ActivityDelivery } from "./modules/activity/application/delivery.js";
import { AssistantService } from "./modules/assistant/application/service.js";
import { AgentAttention } from "./modules/attention/application/service.js";
import { ConsumptionService } from "./modules/consumption/application/service.js";
import type { ConsumptionReader } from "./modules/consumption/ports/repository.js";
import { IdentityAdministration } from "./modules/identity/application/administration.js";
import type { PresentationService } from "./modules/presentation/application/service.js";
import { NativePush } from "./modules/push/application/service.js";
import type { PushProvider, PushSender } from "./modules/push/domain/types.js";
import { AUDIO_SWEEP_INTERVAL_MS } from "./modules/voice/domain/audio.js";
import {
  PrivateCreationTracker,
  assertPersistentRuntimePaths,
} from "./private-fs.js";
import { ProviderRegistry } from "./providers.js";
import { QuotaSampler, buildProjection, type QuotaProjection } from "./quota.js";
import { type RoutingService } from "./routing.js";
import { sourceIdentityKey, type SourceObservation, type SourceObservations } from "./source-observations.js";
import { Store } from "./store.js";
import { type ConsistentSync } from "./sync.js";
import {
  type Activity,
  type EventEnvelope
} from "./types.js";
import { type UsageFacts } from "./usage-facts.js";
import {
  presentationAllowsPublish
} from "./visibility.js";

export interface GatewayAddress {
  host: string;
  port: number;
  url: string;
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
  private personalExecution:PersonalExecutionRuntime|null=null;
  private personalRotation:PersonalKeyRotationJournal|null=null;
  private personalLocalUnlock: LocalUnlockService | null = null;
  private personalExport: PersonalExport | null = null;
  private personalImport: PersonalImport | null = null;
  private personalAttachments: PersonalAttachments | null = null;
  private personal: PersonalVault | null = null;
  private personalDispatch: PersonalDispatch | null = null;
  private personalMcpHttp:PersonalMcpHttpRuntime|null=null;
  private personalProductConnections:PersonalProductConnections|null=null;
  private personalConnectionTrials:PersonalConnectionTrials|null=null;
  private personalConnections:PersonalConnections|null=null;
  private personalSaydo:SaydoLocalServices|null=null;
  private personalConnectionsRuntime:OwnedCodexConnections|null=null;
  private personalControlledCodex:ControlledLinuxConnections|null=null;
  private personalAcpRuntime:OwnedAcpConnections|null=null;
  private personalOpenCodeRuntime:OwnedOpenCodeConnections|LinuxOpenCodeConnections|MacOpenCodeConnections|null=null;
  private personalOpenClawRuntime:OpenClawConnections|LinuxOpenClawConnections|MacOpenClawConnections|null=null;
  private personalOpenClawManaged:ManagedOpenClawInvocations|null=null;
  private personalOpenCodeManaged:ManagedOpenCodeInvocations|null=null;
  private personalClaudeManaged:ManagedClaudeInvocations|null=null;
  private personalClaudeRuntime:OwnedClaudeConnections|MacClaudeConnections|null=null;
  private personalMcpIdentity:PersonalMcpIdentity|null=null;
  private personalMcpConsumer:PersonalMcpConsumer|null=null;
  private personalMcpOAuthHttp:PersonalMcpOAuthHttp|null=null;
  private personalData: PersonalDataAccess | null = null;
  private personalMandates: PersonalMandates | null = null;
  private personalFollowups:PersonalFollowups|null=null;
  private personalBackup:PersonalCloudBackup|null=null;
  private personalBackupWitness:BackupRestrictionWitness|null=null;
  private personalMaintenance:PersonalMaintenance|null=null;
  private personalMaintenanceManaged:PersonalMaintenanceManaged|null=null;
  private personalMandateResponses:PersonalMandateResponses|null=null;
  private personalDeviceArtifacts:PersonalDeviceArtifacts|null=null;
  private personalArtifacts:PersonalArtifacts|null=null;
  private personalAttention:PersonalAttention|null=null;
  private personalHuman:PersonalHumanRuntime|null=null;
  private personalCases: PersonalCases | null = null;
  private personalDeviceInput: PersonalDeviceInput | null = null;
  private personalProviderMedia: PersonalProviderMedia | null = null;
  private personalDeviceMedia: PersonalDeviceMedia | null = null;
  private personalDeviceAccess: PersonalDeviceAccess | null = null;
  private personalWorkspace: PersonalWorkspace | null = null;
  private personalOnboarding: PersonalOnboarding | null = null;
  private readonly protocol: GatewayProtocolAdapter;
  private syncInternal: ConsistentSync | null = null;
  private usageInternal: UsageFacts | null = null;
  private consumption: ConsumptionService<ReturnType<ConsumptionStore["query"]>> | null = null;
  private readonly consumptionReader: ConsumptionReader | undefined;
  private observationsInternal: SourceObservations | null = null;
  private authorizationInternal: QueryAuthorization | null = null;
  private writerLease: RuntimeWriterLease | null = null;
  private writerStoreClosed = false;
  private storeInternal: Store | null = null;
  private activitiesInternal: ActivityService | null = null;
  private routingInternal: RoutingService | null = null;
  private journal: EventJournal | null = null;

  private readonly providers: ProviderRegistry;
  private readonly server: Server;
  private loopbackServer: Server | null = null;
  private readonly deviceServer: Server | null;
  private readonly sockets = new WebSocketServer({
    noServer: true,
    maxPayload: 32 * 1024,
  });
  private readonly ntfy: NtfyAdapter | null;
  private readonly afterListen?: () => Promise<void> | void;
  private readonly afterStore?: () => Promise<void> | void;
  private readonly journalHooks: EventJournalHooks;
  private quotaSampler: QuotaSampler | null = null;
  private sessionScanner: SessionScanner | null = null;
  private nativePush: NativePush | null = null;
  private personalDevicePush:PersonalDevicePush|null=null;
  private readonly pushSender: PushSender;
  private externalSources: { stop(): Promise<void> } | null = null;
  private feishu: FeishuChannel | null = null;
  private readonly feishuFactory: ((config: FeishuConfig) => Promise<FeishuTransport>) | undefined;
  private agentInputInternal: AgentInput | null = null;
  private assistantInternal: AssistantService | null = null;
  private presentation: PresentationService | null = null;
  private attention: AgentAttention | null = null;
  private sourceDeliveries: SourceDeliveryService | null = null;
  private sourceDeliveryTimer: ReturnType<typeof setInterval> | null = null;
  private attentionTimer: ReturnType<typeof setInterval> | null = null;
  private audioSweepTimer: NodeJS.Timeout | null = null;
  private readonly transportHttp: (request: IncomingMessage, response: ServerResponse) => void;
  private readonly transportReady: () => Promise<void>;
  private readonly transportClose: () => Promise<void>;
  private started = false;
  private stopped = false;
  private starting: Promise<GatewayAddress> | null = null;
  private stopping: Promise<void> | null = null;
  private ready = false;

  private readonly workers = new GatewayWorkers([
    { name: "source-delivery", phase: "ready", start: async () => {
      if (!this.sourceDeliveries) return;
      this.sourceDeliveryTimer = setInterval(() => { void this.sourceDeliveries?.pump().catch(() => {}); }, 1000); this.sourceDeliveryTimer.unref();
      await this.sourceDeliveries?.pump();
    }, stopOrder: 0, stop: async () => {
      if (this.sourceDeliveryTimer) clearInterval(this.sourceDeliveryTimer); this.sourceDeliveryTimer = null;
      try { await this.sourceDeliveries?.stop(); } finally { this.sourceDeliveries = null; }
    } },
    { name: "quota", phase: "before-ready", start: () => this.startQuotaSampler(), stopOrder: 7,
      stop: async () => { try { await this.quotaSampler?.stop(); } finally { this.quotaSampler = null; } } },
    { name: "consumption", phase: "before-ready", start: () => this.consumption?.start(), stopOrder: 6,
      stop: async () => { try { await this.consumption?.stop(); } finally { this.consumption = null; } } },
    { name: "scanner", phase: "before-ready", start: () => this.startSessionScanner(), stopOrder: 8,
      stop: async () => { try { await this.sessionScanner?.stop(); } finally { this.sessionScanner = null; } } },
    { name: "voice", phase: "before-ready", start: () => this.protocol.voice.start(), stopOrder: 11, stop: () => this.protocol.voice.stop() },
    { name: "audio-sweep", phase: "before-ready", start: () => this.startAudioSweep(), stopOrder: 10, stop: () => this.stopAudioSweep() },
    { name: "external-sources", phase: "ready", start: () => {
      this.externalSources = this.config.externalSources?.start({
        enabled: id => this.ready && this.authorization.enabled("source", id),
        revision: id => this.authorization.sourceRevision(id),
        accept: (instance, batch) => this.store.runInTransaction(() => {
          for (const observation of batch.observations) this.observations.ingest(observation);
          const received_at = new Date().toISOString();
          for (const fact of batch.usage) this.usageInternal!.ingest({ ...fact, received_at });
          this.observations.setHealth(instance.identity, "healthy");
        }),
        failed: instance => this.observations.setHealth(instance.identity, "unreachable"),
      }) ?? null;
    }, stopOrder: 1, stop: async () => { try { await this.externalSources?.stop(); } finally { this.externalSources = null; } } },
    { name: "presentation", phase: "ready", start: () => { void this.presentation?.pump(); }, stopOrder: 3,
      stop: async () => { try { await this.presentation?.stop(); } finally { this.presentation = null; } } },
    { name: "feishu", phase: "ready", start: () => { void this.feishu?.start(); }, stopOrder: 4,
      stop: async () => { try { await this.feishu?.stop(); } finally { this.feishu = null; } } },
    { name: "attention", phase: "ready", start: async () => {
      this.attentionTimer = setInterval(() => { void this.attention?.pump(); }, 5000); this.attentionTimer.unref(); await this.attention?.pump();
    }, stopOrder: 2, stop: async () => {
      if (this.attentionTimer) clearInterval(this.attentionTimer); this.attentionTimer = null;
      try { await this.attention?.pump(); } finally { this.attention = null; }
    } },
    { name: "agent-input", phase: "before-ready", start: () => this.agentInputInternal?.start(), stopOrder: 5, stop: async () => { try { await this.agentInputInternal?.stop(); } finally { this.agentInputInternal = null; } } },
    { name: "personal-device-push", stopOrder: 8, stop: async()=>{try{await this.personalDevicePush?.stop();}finally{this.personalDevicePush=null;}} },
    { name: "native-push", stopOrder: 9, stop: async () => { try { await this.nativePush?.stop(); } finally { this.nativePush = null; } } },
  ]);

  private readonly opencodeScopes:OpenCodeHostScopePort|undefined;
  private readonly openclawScopes:OpenClawHostScopePort|undefined;
  private readonly claudeScopes:ClaudeExecutionScopePort|undefined;
  private readonly localProtectionHost: AuthenticatedDesktopHost | null;
  constructor(
    private readonly config: GatewayConfig,
    dependencies: {
      claudeScopes?:ClaudeExecutionScopePort;
      opencodeScopes?:OpenCodeHostScopePort;
      openclawScopes?:OpenClawHostScopePort;
      localProtectionHost?: AuthenticatedDesktopHost | null;
      transport?: "node" | "fastify";
      consumptionReader?: ConsumptionReader;
      feishuFactory?: (config: FeishuConfig) => Promise<FeishuTransport>;
      fetch?: typeof fetch;
      pushSender?: PushSender;
      afterListen?: () => Promise<void> | void;
      afterStore?: () => Promise<void> | void;
      journalHooks?: EventJournalHooks;
    } = {},
  ) {
    this.claudeScopes=dependencies.claudeScopes;this.opencodeScopes=dependencies.opencodeScopes;this.openclawScopes=dependencies.openclawScopes;
    this.localProtectionHost = dependencies.localProtectionHost ?? null;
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
    const runtime = () => this;
    this.protocol = new GatewayProtocolAdapter({
      get personalExecution(){return runtime().personalExecution;},
      get personal() { return runtime().personal; },
      get personalRotation() { return runtime().personalRotation; },
      get personalLocalUnlock() { return runtime().personalLocalUnlock; },
      get personalExport() { return runtime().personalExport; },
      get personalImport() { return runtime().personalImport; },
      get personalAttachments() { return runtime().personalAttachments; },
      get personalDispatch() { return runtime().personalDispatch; },
      get personalMcpHttp(){return runtime().personalMcpHttp;},
      get personalProductConnections(){return runtime().personalProductConnections;},
      get personalConnectionTrials(){return runtime().personalConnectionTrials;},
      get personalSaydo(){return runtime().personalSaydo;},
      get personalConnections(){return runtime().personalConnections;},
      get personalMcpIdentity(){return runtime().personalMcpIdentity;},
      get personalMcpOAuthHttp(){return runtime().personalMcpOAuthHttp;},
      get personalData() { return runtime().personalData; },
      get personalMandates() { return runtime().personalMandates; },
      get personalFollowups(){return runtime().personalFollowups;},
      get personalBackup(){return runtime().personalBackup;},
      get personalMaintenance(){return runtime().personalMaintenance;},
      get personalMandateResponses(){return runtime().personalMandateResponses;},
      get personalDeviceArtifacts(){return runtime().personalDeviceArtifacts;},
      get personalArtifacts(){return runtime().personalArtifacts;},
      get personalAttention(){return runtime().personalAttention;},
      get personalHuman() {return runtime().personalHuman;},
      get personalCases() { return runtime().personalCases; },
      get personalDeviceInput() { return runtime().personalDeviceInput; },
      get personalDeviceMedia() { return runtime().personalDeviceMedia; },
      get personalDeviceAccess() { return runtime().personalDeviceAccess; },
      get personalWorkspace() { return runtime().personalWorkspace; },
      get personalOnboarding() { return runtime().personalOnboarding; },
      get activities() { return runtime().activities; },
      get agentInputInternal() { return runtime().agentInputInternal; },
      get assistantInternal() { return runtime().assistantInternal; },
      get authorization() { return runtime().authorization; },
      get config() { return runtime().config; },
      get consumption() { return runtime().consumption; },
      get feishu() { return runtime().feishu; },
      get nativePush() { return runtime().nativePush; },
      get observations() { return runtime().observations; },
      get presentation() { return runtime().presentation; },
      get providers() { return runtime().providers; },
      get ready() { return runtime().ready; },
      get routing() { return runtime().routing; },
      get store() { return runtime().store; },
      get storeInternal() { return runtime().storeInternal; },
      get syncInternal() { return runtime().syncInternal; },
      get usageInternal() { return runtime().usageInternal; },
      createAndDeliver: (...args) => this.createAndDeliver(...args),
      bridgeAttention: (...args) => this.bridgeAttention(...args),
      persistJournal: (...args) => this.persistJournal(...args),
      quotaProjection: (...args) => this.quotaProjection(...args),
      get pairingRequests() { return new PairingRequests(runtime().store, runtime().requireServices().journal, createPairingCode, runtime().config.pairingTtlMs); },
      get administration() { return new IdentityAdministration(runtime().store, runtime().authorization, runtime().requireServices().journal); },
      channelOwnsPairing: code => ChannelStore.ownsPairing(this.store.database, code),
    });
    const transport = createTransport(config, this.sockets, {
      http: (request, response) => {
        if (sourceDeliveryPath(request.url ?? "")) { void sourceDeliveryHttp(request, response, this.config.sourceDeliveries, this.ready ? this.sourceDeliveries : null); return; }
        void this.protocol.handleHttp(request, response);
      },
      deviceHttp: (request, response) => {
        const method = request.method === "OPTIONS"
          ? String(request.headers["access-control-request-method"] ?? "")
          : request.method ?? "GET";
        if (!deviceHttpAllowed(method, request.url ?? "/")) { this.protocol.sendJson(response, 404, { error: "设备入口不支持此请求" }); return; }
        if (applyCors(request, response, config.allowedOrigins ?? [])) return;
        try { this.protocol.requireDevice(request, "activity:view"); }
        catch (error) { this.protocol.sendJson(response, error instanceof HttpError && error.status === 423 ? 423 : 401, { error: "设备认证失败或接入暂停" }); return; }
        void this.protocol.handleHttp(request, response);
      },
      ready: () => this.ready,
      deviceSocket: (socket) => { this.protocol.deviceSockets.add(socket); },
    }, dependencies.transport);
    this.transportHttp = transport.http;
    this.transportReady = transport.ready;
    this.transportClose = transport.close;
    this.server = transport.server;
    this.deviceServer = transport.deviceServer;
    this.sockets.on("connection", (socket, request) => {
      this.protocol.acceptSocket(socket, new URL(request.url ?? "/", "http://localhost").searchParams.get("consumption") === "1", new URL(request.url ?? "/", "http://localhost").searchParams.get("paged_sync") === "1");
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
    this.writerLease = RuntimeWriterLease.acquire(this.config.databasePath, tracker);
    this.writerStoreClosed = false;
    let openedDatabase: { readonly open: boolean } | undefined;
    let store: Store;
    try {
      assertUpgradeGatewayStart(this.config.databasePath, this.config.upgradeMaintenance);
      store = new Store(this.config.databasePath, tracker, {
        deferInitializationCommit: true,
        providerInventoryPath: this.config.providerInventoryPath,
        onDatabaseOpened: (database) => { openedDatabase = database; },
      });
    } catch (error) {
      // Constructor rollback can itself fail. Release the independent writer
      // lease only with actual evidence that no business handle remains open.
      this.writerStoreClosed = openedDatabase === undefined || !openedDatabase.open;
      throw error;
    }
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
      const services = composeServices(this.config, store, journal, this.providers, (device, project, request) => this.feishu?.canDispatch(device, project.id, request) ?? false, this.localProtectionHost,this.claudeScopes,this.opencodeScopes,this.openclawScopes);
      this.activitiesInternal = services.activities;
      this.routingInternal = services.routing;
      this.authorizationInternal = services.authorization;
      this.observationsInternal = services.observations;
      this.agentInputInternal = services.agentInput;
      this.usageInternal = services.usage;
      this.syncInternal = services.sync;
      this.personal = services.personal;
      this.personalImport = services.personalImport;
      this.personalExport = services.personalExport;
      this.personalRotation = services.personalRotation;
      this.personalLocalUnlock = services.personalLocalUnlock;
      this.personalAttachments = services.personalAttachments;
      this.personalDispatch = services.personalDispatch;
      this.personalClaudeRuntime=services.personalClaudeRuntime;this.personalClaudeManaged=services.personalClaudeManaged;this.personalOpenCodeManaged=services.personalOpenCodeManaged;this.personalOpenClawManaged=services.personalOpenClawManaged;
      this.personalProductConnections=services.personalProductConnections;this.personalOpenClawRuntime=services.personalOpenClawRuntime;this.personalOpenCodeRuntime=services.personalOpenCodeRuntime;this.personalAcpRuntime=services.personalAcpRuntime;this.personalConnectionTrials=services.personalConnectionTrials;this.personalConnections=services.personalConnections;this.personalConnectionsRuntime=services.personalConnectionsRuntime;this.personalControlledCodex=services.personalControlledCodex;
      this.personalSaydo=services.personalSaydo;
      this.personalMcpHttp=services.personalMcpHttp;this.personalMcpIdentity=services.personalMcpIdentity;this.personalMcpConsumer=services.personalMcpConsumer;this.personalMcpOAuthHttp=services.personalMcpOAuthHttp;
      this.personalData = services.personalData;
    this.personalMandates = services.personalMandates;
      this.personalCases = services.personalCases;
      this.personalWorkspace = services.personalWorkspace;
      this.personalDeviceAccess = services.personalDeviceAccess;
      this.personalDeviceInput = services.personalDeviceInput;
      this.personalProviderMedia = services.personalProviderMedia;
      this.personalDeviceMedia = services.personalDeviceMedia;
      this.personalOnboarding = services.personalOnboarding;
      this.personalFollowups=services.personalFollowups;
      this.personalBackup=services.personalBackup;this.personalBackupWitness=services.personalBackupWitness;
      this.personalMaintenance=services.personalMaintenance;this.personalMaintenanceManaged=services.personalMaintenanceManaged;
      this.personalMandateResponses=services.personalMandateResponses;
      this.personalDeviceArtifacts=services.personalDeviceArtifacts;
      this.personalArtifacts=services.personalArtifacts;
      this.personalAttention=services.personalAttention;this.personalAttention.start();
      this.personalHuman=services.personalHuman;this.personalHuman.start(services.personalDispatch);
      this.sourceDeliveries = composeSourceDeliveries(this.config, store, this.activities, this.authorization, this.providers, async (activity, event) => {
        await this.activityDelivery().deliver({ changed: true, activity, event });
      });
      this.presentation = composePresentation(store.database, {
        now: () => Date.now(),
        mediaRoot: `${dirname(this.config.databasePath)}/presentation`,
        device: (id) => {
          const device = store.getDevice(id);
          return device && device.revoked_at === null ? this.protocol.presentationActor(device) : null;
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
          const anchor = this.protocol.assistant.speechAnchor(deviceId, conversationId, confirmationId);
          return anchor === null ? null : { phase: anchor.phase, superseded: anchor.superseded, expiresAt: anchor.expiresAt };
        },
        onSpeech: (deviceId, event) => this.protocol.notifyPresentation(deviceId, event),
        listAgent: (deviceId) => {
          return this.agentInputInternal?.speakableResults(deviceId) ?? [];
        },
        deviceReady: (deviceId) => [...this.protocol.sessions.values()].some((session) => session.authenticated && session.deviceId === deviceId),
        sourceAllowed: (deviceId, sourceKey) => this.authorization.sourceObservationAllowed(deviceId, [sourceKey]),
      });
      this.attention = new AgentAttention(new SqliteAttentionRepository(store), this.activities, async (activity, event) => {
        // The intent and Activity have committed before any external publication.
        this.persistJournal(event);
        const routing = this.routing.decide(activity);
        this.authorization.captureLegacy();
        this.protocol.broadcastActivity(activity, event, routing.targets);
        await this.nativePush?.publish(activity, event.event_id);
        if (this.ntfy && routing.targets.includes("channel:ntfy-mobile")) {
          await this.ntfy.publish(activity, routing.presentation_by_target["channel:ntfy-mobile"] ?? "summary", AbortSignal.timeout(5000));
        }
      }, () => this.protocol.logVoice({ event: "source.attention_retry", reason: "publication_or_storage_unavailable" }));
      this.attention.recoverLegacy();
      this.observationsInternal?.setAcceptHook((event) => {
        this.attention?.accept(event);
        this.presentation?.onObservation(event);
      });
      this.assistantInternal = new AssistantService({
        unreadActivities: (deviceId) => this.protocol.deviceActivity.unread(deviceId),
        activityForDevice: (deviceId, activityId) => {
          const activity = this.activities.get(activityId);
          return activity === null ? null : this.authorization.project(deviceId, activity);
        },
        sourceTasks: (deviceId) => {
          const granted = this.protocol.sourceTasksGranted(deviceId);
          return { granted, observations: granted ? this.observations.list(deviceId) : [] };
        },
        usageForDevice: (deviceId) => {
          const granted = this.store.getDevice(deviceId)?.scopes.includes("quota:view") === true;
          return { granted, facts: granted ? this.usageInternal!.forDevice(deviceId, this.authorization) : [] };
        },
        executeActivityAction: (deviceId, action, activityId) => this.executeAssistantAction(deviceId, action, activityId),
        now: () => Date.now(),
      });
      if (this.config.consumption) this.consumption = new ConsumptionService(new ConsumptionStore(store.database, this.config.consumption.sourceIdentity), this.config.consumption, this.consumptionReader ?? { verify: verifyReader, identity: readerIdentity, read: readCodexBar, readAll: readCodexBarAll }, { read: readYousageCosts, assertRoots: assertSourceRoots });
      this.nativePush = new NativePush(new SqlitePushRepository(store), this.authorizationInternal,
        Object.keys(this.config.nativePush ?? {}) as PushProvider[], this.pushSender,
        (deviceId, activity) => this.ready && this.protocol.isDeviceEligible(this.store.getDevice(deviceId)!, activity) &&
          presentationAllowsPublish(this.protocol.presentationForDevice(activity, deviceId)) &&
          this.routing.nativePushAllowed(activity, this.store.getDevice(deviceId)!));
      if(this.personalDeviceAccess&&this.personal){this.personalDevicePush=new PersonalDevicePush(this.personalDeviceAccess,this.personal,this.nativePush,()=>this.ready,(deviceId)=>{const device=this.store.getDevice(deviceId);return this.routing.getContext().context==='away'&&device!==null&&device!==undefined&&device.revoked_at===null&&device.scopes.includes('activity:view')&&['mobile','tablet'].includes(device.form_factor)&&device.presentation_cap!=='silent';});this.personalDevicePush.start();}
      if (!this.config.feishu) ChannelStore.disablePersisted(store.database);
      if (this.config.feishu) this.feishu = new FeishuChannel(this.config.feishu, {
        store, authorization: this.authorizationInternal, input: this.agentInputInternal,
        query: (device, command, page) => this.feishuUseCase(() => this.channelQueries.query(device, command, page)),
        activity: (device, action, id) => { this.feishuUseCase(() => this.executeAssistantAction(device, action, id)); },
        notification: (device, kind, target, version) => this.channelQueries.notification(device, kind, target, version),
        controlReceipt: (id) => {
          const project = this.agentInputInternal?.ownerProjects().find((item) => item.id === id);
          return project ? acceptedNewSessionKey(this.config.feishu?.controlAcceptancePath, this.config.feishu!, project) : null;
        },
        controlAllowed: (id, operation) => {
          const project = this.agentInputInternal?.ownerProjects().find((item) => item.id === id);
          return !!project && (operation === "new" || operation === "promote") && acceptedNewSession(this.config.feishu?.controlAcceptancePath, this.config.feishu!, project);
        },
      }, this.feishuFactory);
      this.presentation.recover();
      this.writerLease?.assertCurrent();
      store.commitInitialization();
    } catch (error) {
      this.storeInternal = null;
      this.activitiesInternal = null;
      this.routingInternal = null;
      this.journal = null;
      try { store.rollbackInitialization(error); }
      finally { this.writerStoreClosed = !store.database.open; }
    }
  }

  private async bindListener(): Promise<void> {
    await this.transportReady();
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
      const loopback = createServer(this.transportHttp);
      this.loopbackServer = loopback;
      loopback.once("error", onError);
      loopback.listen(this.config.port, "127.0.0.1", () => {
        loopback.off("error", onError);
        resolveListen();
      });
    });
  }

  private async unbindListener(): Promise<void> {
    const listeners = [this.loopbackServer, this.deviceServer, this.server];
    const results = await Promise.allSettled(listeners.map(async listener => {
      if (!listener?.listening) return;
      const closed = new Promise<void>((resolve, reject) => listener.close(error => error ? reject(error) : resolve()));
      listener.closeAllConnections();
      await closed;
    }));
    this.loopbackServer = null;
    const errors = results.flatMap(result => result.status === "rejected" ? [result.reason as unknown] : []);
    if (errors.length) throw new AggregateError(errors, "网关监听器清理失败");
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
    this.workers.begin();
    try {
      await this.bindListener();
      if (this.deviceServer && this.config.deviceIngress) {
        await new Promise<void>((resolve, reject) => {
          const onError = (error: Error) => reject(error);
          this.deviceServer!.once('error', onError);
          this.deviceServer!.listen(this.config.deviceIngress!.port, this.config.deviceIngress!.host, () => { this.deviceServer!.off('error', onError); resolve(); });
        });
      }
    } catch (error) {
      try { await this.unbindListener(); }
      catch (cleanupError) { throw gatewayStartFailure(error, [cleanupError]); }
      throw error;
    }
    let tracker: PrivateCreationTracker | null = null;
    try {
      if (this.afterListen !== undefined) {
        await this.afterListen();
      }
      if (this.stopped) return this.address();
      tracker = new PrivateCreationTracker();
      await this.initializePersistence(tracker);
      if(this.config.personalExecutionHome&&this.personal&&this.personalDispatch&&this.personalData&&this.storeInternal){
        const boundedTestWindow=loadBoundedOwnerTestWindow();
        const origin=this.config.personalWebAuthn?.origin??`${this.config.desktopTls?'https':'http'}://localhost:${this.address().port}`;
        this.personalExecution=await PersonalExecutionRuntime.open(this.config.personalExecutionHome,origin,this.storeInternal.database,this.personal,this.personalDispatch,()=>createHash('sha256').update(this.config.ownerToken).digest('hex'),this.personalData,boundedTestWindow);
        if(this.personalHuman)this.personalExecution.attachHuman(this.personalHuman);
      }
      if (this.stopped) return this.address();
      await this.workers.start("before-ready");
      if (this.stopped) return this.address();
      this.ready = true;
      this.started = true;
      await this.workers.start("ready");
      if (this.stopped) return this.address();
    } catch (error) {
      this.ready = false;
      this.started = false;
      const cleanupErrors: unknown[] = [];
      await this.stopServices(cleanupErrors);
      try {
        this.storeInternal?.close();
        if (this.storeInternal !== null) this.writerStoreClosed = !this.storeInternal.database.open;
        this.releaseWriterLease();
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
      if (tracker !== null && this.writerLease !== null) {
        cleanupErrors.push(new Error("未能证明业务写者已关闭；保留写者租约及创建对象，需停止本进程后恢复"));
      }
      if (tracker !== null && this.writerLease === null) {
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
    const errors: unknown[] = [];
    await this.stopServices(errors);
    await this.cleanupStep(errors, async () => {
      for (const socket of this.protocol.sessions.keys()) socket.close(1001, "gateway stopping");
      this.sockets.close();
    });
    await this.cleanupStep(errors, () => this.unbindListener());
    await this.cleanupStep(errors, () => this.transportClose());
    this.started = false;
    await this.cleanupStep(errors, () => {
      this.storeInternal?.close();
      if (this.storeInternal !== null) this.writerStoreClosed = !this.storeInternal.database.open;
      this.releaseWriterLease();
    });
    this.storeInternal = null;
    this.activitiesInternal = null;
    this.routingInternal = null;
    this.journal = null;
    if (errors.length) throw new AggregateError(errors, "网关停止期间清理失败");
  }

  private releaseWriterLease(): void {
    // A failed Store constructor/close is not proof that its writer has stopped.
    // Keep the lease until process termination when no positive close proof exists.
    if (this.writerLease !== null && this.writerStoreClosed) {
      this.writerLease.close();
      this.writerLease = null;
    }
  }

  private async cleanupStep(errors: unknown[], stop: () => void | Promise<void>): Promise<void> {
    try { await stop(); } catch (error) { errors.push(error); }
  }

  private async stopServices(errors: unknown[]): Promise<void> {
    const saydo=this.personalSaydo;this.personalSaydo=null;
    const connections=this.personalConnections,controlledCodex=this.personalControlledCodex,codex=this.personalConnectionsRuntime,acp=this.personalAcpRuntime,opencode=this.personalOpenCodeRuntime,openclaw=this.personalOpenClawRuntime,claude=this.personalClaudeRuntime,claudeManaged=this.personalClaudeManaged,opencodeManaged=this.personalOpenCodeManaged,openclawManaged=this.personalOpenClawManaged;
    this.personalControlledCodex=null;this.personalClaudeRuntime=null;this.personalClaudeManaged=null;this.personalOpenCodeManaged=null;this.personalOpenClawManaged=null;this.personalConnections=null;this.personalConnectionsRuntime=null;this.personalAcpRuntime=null;this.personalOpenCodeRuntime=null;this.personalOpenClawRuntime=null;this.personalConnectionTrials=null;this.personalProductConnections=null;
    await this.cleanupStep(errors,()=>connections?.dispose());
    await this.cleanupStep(errors,async()=>{await saydo?.events?.dispose();});
    await this.cleanupStep(errors,async()=>{await saydo?.business?.dispose();});
    await this.cleanupStep(errors,async()=>{await saydo?.runtime.dispose();});
    await this.cleanupStep(errors,async()=>{await codex?.dispose();});
    await this.cleanupStep(errors,async()=>{await controlledCodex?.dispose();});
    await this.cleanupStep(errors,async()=>{await acp?.dispose();});
    await this.cleanupStep(errors,async()=>{await opencode?.dispose();});
    await this.cleanupStep(errors,async()=>{await openclaw?.dispose();});
    await this.cleanupStep(errors,async()=>{await claude?.dispose();});
    await this.cleanupStep(errors,async()=>{await claudeManaged?.dispose();});
    await this.cleanupStep(errors,async()=>{await opencodeManaged?.dispose();});
    await this.cleanupStep(errors,async()=>{await openclawManaged?.dispose();});
    await this.cleanupStep(errors,()=>{const http=this.personalMcpHttp;this.personalMcpHttp=null;http?.dispose();const identity=this.personalMcpIdentity;this.personalMcpIdentity=null;this.personalMcpOAuthHttp=null;this.personalMcpConsumer=null;identity?.dispose();});
    await this.cleanupStep(errors, () => { this.personalLocalUnlock?.dispose?.(); });
    this.personalFollowups=null;
    await this.cleanupStep(errors,async()=>{const backup=this.personalBackup;this.personalBackup=null;await backup?.close();});
    await this.cleanupStep(errors,()=>{const witness=this.personalBackupWitness;this.personalBackupWitness=null;witness?.close();});
    this.personalMaintenance?.dispose();this.personalMaintenance=null;this.personalMaintenanceManaged?.dispose();this.personalMaintenanceManaged=null;
    this.personalMandateResponses=null;
    this.personalDeviceArtifacts=null;
    this.personalArtifacts=null;
    await this.cleanupStep(errors,async()=>{this.personalAttention?.dispose();this.personalAttention=null;});
    await this.cleanupStep(errors,async()=>{const human=this.personalHuman;this.personalHuman=null;await human?.dispose();});
    await this.cleanupStep(errors, () => { const exporter = this.personalExport; this.personalExport = null; exporter?.dispose(); });
    await this.cleanupStep(errors, async () => { const attachments = this.personalAttachments; this.personalAttachments = null; await attachments?.dispose(); });
    await this.cleanupStep(errors,async()=>{await this.personalExecution?.close();this.personalExecution=null;});
    await this.cleanupStep(errors, () => {
      const personal = this.personal;
      this.personalProviderMedia?.dispose();this.personalProviderMedia=null;
      this.personalDeviceMedia?.dispose(); this.personalDeviceMedia = null; this.personalDeviceInput = null; this.personalDeviceAccess = null; this.personal = null; this.personalDispatch = null; this.personalCases = null; this.personalWorkspace = null; this.personalOnboarding = null; this.personalData = null;this.personalMandates = null; this.personalImport = null; this.personalRotation = null; this.personalLocalUnlock = null;
      personal?.dispose();
    });
    errors.push(...await this.workers.stop());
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
    return { host, port, url: `${this.config.desktopTls ? "https" : "http"}://${urlHost}:${port}` };
  }

  private createAndDeliver(input: CreateActivityInput) {
    return this.activityDelivery().create(input);
  }

  private activityDelivery(): ActivityDelivery {
    return new ActivityDelivery(this.activities, this.routing, {
      captureLegacy: () => this.authorization.captureLegacy(),
      broadcast: (activity, event, targets) => this.protocol.broadcastActivity(activity, event, targets),
      push: async (activity, eventId) => { await this.nativePush?.publish(activity, eventId); },
      channel: this.ntfy,
      safeError: (error, fallback) => this.protocol.sanitizeGatewayText(error, fallback),
    });
  }

  private async bridgeAttention(changed: boolean, observation: SourceObservation): Promise<{ activity_id: string } | null> {
    await this.attention?.pump();
    return changed ? this.attention?.activityFor(observation.observation_id) ?? null : null;
  }

  private persistJournal(envelope: EventEnvelope): void {
    const journal = this.requireServices().journal;
    try {
      journal.writeJsonl(envelope);
    } catch (error) {
      this.protocol.logInternalError(error);
      try {
        journal.reconcileJsonl();
      } catch (reconcileError) {
        this.protocol.logInternalError(reconcileError);
      }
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
      // Embedded/isolated Gateways without a quota config must not discover
      // host accounts. Normal CLI startup supplies its explicit parsed config.
      official: false,
      claudeUsageFile: null,
    };
    // 未配置采样命令时也创建 sampler，projection 才能如实报告 configured:false
    const sampler = new QuotaSampler({
      config,
      store: this.store,
      onUpdate: () => {
        this.protocol.broadcastQuotaUpdate();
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
        if (this.observations.scanSuperseded(input, activityAt, config.historyMs)) return;
        const { changed, observation } = this.observations.ingestLive(input);
        const result = { changed, observation };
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

  private startAudioSweep(): void {
    if (this.audioSweepTimer !== null) return;
    this.audioSweepTimer = setInterval(() => {
      void this.attention?.pump();
      this.protocol.voice.sweep();
      this.assistantInternal?.sweep();
      this.presentation?.sweep();
    }, AUDIO_SWEEP_INTERVAL_MS);
    this.audioSweepTimer.unref();
  }

  private stopAudioSweep(): void {
    if (this.audioSweepTimer !== null) {
      clearInterval(this.audioSweepTimer);
      this.audioSweepTimer = null;
    }
    this.assistantInternal?.clear();
  }

  private feishuUseCase<T>(operation: () => T): T {
    try { return operation(); }
    catch (error) {
      const failure = this.protocol.typedClientError(error);
      if (failure !== null) throw new ClientError(failure.message, failure.status);
      throw error;
    }
  }

  private get channelQueries(): DeviceChannelQuery {
    return new DeviceChannelQuery(this.authorization, this.store, this.activities, this.protocol.deviceActivity, this.observations, this.usageInternal!);
  }

  private executeAssistantAction(deviceId: string, action: "activity.read" | "activity.dismiss", activityId: string): { changed: boolean; activity: Activity } {
    const result = this.protocol.deviceCommands.change(deviceId, activityId, action === "activity.read" ? "read" : "dismiss");
    this.protocol.logVoice({ event: "voice.action", channel: "device", device_id: deviceId, action, changed: result.changed });
    return { changed: result.changed, activity: result.activity };
  }

}

import {PersonalProductBridge} from "../adapters/sqlite/personal-product-bridge.js";
import {HttpsProductWebhook} from "../adapters/product-webhook.js";
import {PersonalSaydoBusiness} from '../adapters/sqlite/personal-saydo-business.js';
import {PersonalCandidatePermissions} from '../adapters/sqlite/personal-candidate-permissions.js';
import {SaydoB1Model} from '../adapters/saydo/b1-model.js';
import {saydoModelCredential} from './personal-saydo-model-config.js';
import {assertBackupRuntimeSeparation} from '../backup-cloud/config.js';
import {join} from 'node:path';
import {createBackup} from '../backup.js';
import {PersonalCloudBackup} from '../backup-cloud/service.js';
import {BackupRestrictionWitness} from '../backup-cloud/restriction-witness.js';
import {MacOpenClawConnections} from "./personal-openclaw-macos.js";
import {MacClaudeConnections,MacOpenCodeConnections} from "./personal-macos-native.js";
import {ManagedAcpInvocations} from "./personal-acp-managed.js";
import {PersonalAcpInvocations} from "../adapters/sqlite/personal-acp-invocations.js";
import {PersonalFollowupCompiler} from "../adapters/sqlite/personal-followup-compiler.js";
import {PersonalFollowups} from "../adapters/sqlite/personal-followups.js";
import {PersonalMaintenanceManaged} from "./personal-maintenance-managed.js";
import {PersonalMaintenance} from '../adapters/sqlite/personal-maintenance.js';
import {PersonalMandateResponseCompiler} from "../adapters/sqlite/personal-mandate-response-compiler.js";
import {PersonalMandateResponses} from "../adapters/sqlite/personal-mandate-responses.js";
import {PersonalDeviceArtifacts} from "../adapters/sqlite/personal-device-artifacts.js";
import {PersonalProviderOnboardingEvidence} from "../adapters/sqlite/personal-provider-onboarding-evidence.js";
import {PersonalAcpArtifacts} from "../adapters/sqlite/personal-acp-artifacts.js";
import {PersonalArtifactProviderRuntime} from "../adapters/sqlite/personal-artifacts-provider.js";
import {PersonalArtifacts} from "../adapters/sqlite/personal-artifacts.js";
import {PersonalSaydoEvents} from '../adapters/sqlite/personal-saydo-events.js';
import {PersonalAttention} from "../adapters/sqlite/personal-attention.js";
import {SaydoConnectionRuntime,type SaydoLocalServices} from "../adapters/saydo/connection-runtime.js";
import {SaydoKeyCustody} from "../adapters/saydo/key-custody.js";
import {SaydoPeerRegistry} from "../adapters/saydo/peer-registry.js";
import {LinuxOpenClawConnections} from './personal-openclaw-linux.js';
import {ManagedOpenClawInvocations,type OpenClawHostScopePort} from "./personal-openclaw-managed.js";
import {PersonalOpenClawInvocations} from "../adapters/sqlite/personal-openclaw-invocations.js";
import {PersonalDeviceInputMedia} from "../adapters/sqlite/personal-device-input-media.js";
import {PersonalProviderMedia} from "../adapters/sqlite/personal-provider-media.js";
import {PersonalDeviceMediaBytes} from "../adapters/sqlite/personal-device-media-bytes.js";
import {PersonalDeviceMedia} from "../adapters/sqlite/personal-device-media.js";
import {ClientError} from "../modules/shared/client-error.js";
import {PersonalDeviceInputPermissions} from "../adapters/sqlite/personal-device-input-permissions.js";
import {PersonalDeviceInputSubmissions} from "../adapters/sqlite/personal-device-input-submissions.js";
import {PersonalDeviceInput} from "./personal-device-input.js";
import {PersonalDeviceAccess} from "../adapters/sqlite/personal-device-access.js";
import {PersonalDeviceIdentity} from "./personal-device-identity.js";
import {ControlledLinuxConnections} from "./controlled-host/controlled-linux-connections.js";
import {composeControlledTrials} from "./controlled-host/controlled-trial-runtime.js";
import {LinuxOpenCodeConnections} from './personal-opencode-linux.js';
import {ManagedOpenCodeInvocations,type OpenCodeHostScopePort} from "./personal-opencode-managed.js";
import {PersonalOpenCodeInvocations} from "../adapters/sqlite/personal-opencode-invocations.js";
import {ManagedClaudeInvocations,type ClaudeExecutionScopePort} from "./personal-claude-managed.js";
import {composeManagedHumanRuntimes} from "./personal-human-runtime-composite.js";
import {PersonalClaudeInvocations} from "../adapters/sqlite/personal-claude-invocations.js";
import {OwnedClaudeConnections} from "./personal-claude-runtime.js";
import {PersonalOnboarding} from "../adapters/sqlite/personal-onboarding.js";
import {PersonalOnboardingSource} from "../adapters/sqlite/personal-onboarding-source.js";
import {PersonalWorkspace} from "../adapters/sqlite/personal-workspace.js";
import {PersonalProductConnections} from "../adapters/sqlite/personal-product-connections.js";
import {OpenClawConnections} from "./personal-openclaw-runtime.js";
import {OwnedOpenCodeConnections} from "./personal-opencode-runtime.js";
import {OwnedAcpConnections} from "./personal-acp-runtime.js";
import {composeConnectionRuntimes} from "./personal-connections-composite.js";
import {CodexControl} from "../adapters/codex-control.js";
import {PersonalConnectionTrials} from "../adapters/sqlite/personal-connection-trials.js";
import {PersonalConnections} from "../adapters/sqlite/personal-connections.js";
import {OwnedCodexConnections} from "./personal-connections-runtime.js";
import { PersonalKeyRotationJournal } from "../adapters/sqlite/personal-key-rotation-journal.js";
import {PersonalMcpIdentity} from "../adapters/sqlite/personal-mcp-identity.js";
import {PersonalMcpConsumer} from "../adapters/sqlite/personal-mcp-consumer.js";
import {PersonalMcpHttpRuntime} from "./personal-mcp-http.js";
import {PersonalMcpOAuthHttp} from "./personal-mcp-oauth-http.js";
import {PersonalNativeStatusCompiler} from "../adapters/sqlite/personal-native-status-compiler.js";
import {PersonalNativeStatus} from "../adapters/sqlite/personal-native-status.js";
import {mandateOperationTargets,attachMandateOperationAuthentication} from "./mandate-operation-authentication.js";
import { PersonalHumanRuntime } from "./personal-human-runtime.js";
import { PersonalDataAccess } from "../adapters/sqlite/personal-data-access.js";
import { LocalDataPrincipals } from "../adapters/sqlite/personal-data-principals.js";
import { PersonalMandates } from "../adapters/sqlite/personal-mandates.js";
import { MacDataProtectionProvider, type AuthenticatedDesktopHost } from "../adapters/macos/local-protection.js";
import { OSLocalUnlockService } from "../adapters/sqlite/personal-os-local-unlock.js";
import { PersonalCases } from "../adapters/sqlite/personal-cases.js";
import { createHash } from "node:crypto";
import { PersonalLocalUnlock } from "../adapters/sqlite/personal-local-unlock.js";
import { PersonalExport } from "../adapters/sqlite/personal-export.js";
import { PersonalImport } from "../adapters/sqlite/personal-import.js";
import { PersonalAttachments } from "../adapters/sqlite/personal-attachments.js";
import { PersonalVault } from "../adapters/sqlite/personal-vault.js";
import { PersonalDispatch } from "../adapters/sqlite/personal-dispatch.js";
import { SourceDeliveryService } from "../modules/source-delivery/application/service.js";
import { sourceDeliveryDeviceCredentialExists, SqliteSourceDeliveryRepository } from "../adapters/sqlite/source-delivery.js";
import { validateSourceDeliveryConfig } from "../adapters/source-delivery/config.js";
import type Database from "better-sqlite3";
import { PresentationService } from "../modules/presentation/application/service.js";
import type { PresentationContext } from "../modules/presentation/ports/context.js";
import { createPresentationMedia, type PresentationMediaOptions } from "../adapters/media/presentation.js";
import { SqlitePresentationRepository } from "../adapters/sqlite/presentation.js";
import { SqliteAvatarRepository } from "../adapters/sqlite/avatar.js";
import { ActivityService } from "../modules/activity/application/service.js";
import { RoutingService } from "../modules/routing/application/service.js";
import { SqliteRoutingRepository } from "../adapters/sqlite/routing.js";
import { QueryAuthorization } from "../modules/authorization/application/service.js";
import { SqliteAuthorizationRepository } from "../adapters/sqlite/authorization.js";
import { SourceObservations } from "../modules/sources/application/service.js";
import { SqliteSourceRepository } from "../adapters/sqlite/sources.js";
import { UsageFacts } from "../modules/usage/application/service.js";
import { SqliteUsageRepository } from "../adapters/sqlite/usage.js";
import { ConsistentSync } from "../modules/sync/application/service.js";
import { SqliteSyncRepository } from "../adapters/sqlite/sync.js";
import { AgentInput } from "../agent-input.js";
import { defaultSessionRoots, knownClaudeLikeKeys, resolveSessionTitles } from "../adapters/session-scan.js";
import type { GatewayConfig } from "../config.js";
import type { Store } from "../store.js";
import type { EventJournal } from "../events.js";
import type { ProviderRegistry } from "../providers.js";

/** One process-local authority; HTTP/WS adapters share these exact services. */
export function composeServices(config: GatewayConfig, store: Store, journal: EventJournal, providers: ProviderRegistry, restrictedDispatch?: ConstructorParameters<typeof AgentInput>[3], desktopHost: AuthenticatedDesktopHost | null = null,claudeScopes?:ClaudeExecutionScopePort,opencodeScopes?:OpenCodeHostScopePort,openclawScopes?:OpenClawHostScopePort) {
  const activities = new ActivityService(store, journal, providers);
  const routing = new RoutingService(new SqliteRoutingRepository(store), journal, providers);
  const authorization = new QueryAuthorization(new SqliteAuthorizationRepository(store), routing);
  const scan = config.sessionScan;
  const observations = new SourceObservations(new SqliteSourceRepository(store), authorization,
    scan ? (pending) => resolveSessionTitles(pending, defaultSessionRoots(scan.home)) : undefined,
    scan?.enabled ? () => knownClaudeLikeKeys(defaultSessionRoots(scan.home)) : undefined);
  let personalConnectionsRuntime:OwnedCodexConnections|null=null;
  let personalControlledCodex:ControlledLinuxConnections|null=null;
  const agentInput = new AgentInput(store.database, (id) => {
    const device = store.getDevice(id);
    return device && device.revoked_at === null && authorization.active(id)
      ? `${device.token_hash}:${authorization.fingerprint(id)}` : null;
  }, endpoint=>personalConnectionsRuntime?.controlFor(endpoint)??personalControlledCodex?.controlFor(endpoint)??new CodexControl(endpoint), restrictedDispatch, config.externalConnectors);
  const usage = new UsageFacts(new SqliteUsageRepository(store));
  usage.importLegacy(store.listQuotaWindows()); usage.compactToLatestSample(); usage.forgetSubscriptionTokens();
  const sync = new ConsistentSync(new SqliteSyncRepository(store), authorization, observations, usage);
  const personal = new PersonalVault(store.database);
  const personalWorkspace = new PersonalWorkspace(store.database,personal);
  personalConnectionsRuntime=config.personalConnections?new OwnedCodexConnections(config.personalConnections,agentInput):null;
  personalControlledCodex=config.personalControlledCodex?new ControlledLinuxConnections(config.personalControlledCodex,undefined,agentInput):null;
  const personalAcpRuntime=config.personalAcpProfiles?.length?new OwnedAcpConnections(config.personalAcpProfiles):null;
  if(config.personalMacClaude&&config.personalClaudeProfiles?.length)throw Error('Configure one Claude runtime profile per node');
  const personalClaudeRuntime=config.personalMacClaude?new MacClaudeConnections(config.personalMacClaude):config.personalClaudeProfiles?.length?new OwnedClaudeConnections(config.personalClaudeProfiles):null;
  if([config.personalOpenClaw,config.personalLinuxOpenClaw,config.personalMacOpenClaw].filter(Boolean).length>1)throw Error('Configure one OpenClaw runtime profile per node');
  const personalOpenClawRuntime=config.personalMacOpenClaw?new MacOpenClawConnections(config.personalMacOpenClaw):config.personalLinuxOpenClaw?new LinuxOpenClawConnections(config.personalLinuxOpenClaw):config.personalOpenClaw?new OpenClawConnections(config.personalOpenClaw):null;
  if([config.personalOpenCode,config.personalLinuxOpenCode,config.personalMacOpenCode].filter(Boolean).length>1)throw Error('Configure one owned OpenCode runtime profile per node');
  const personalOpenCodeRuntime=config.personalMacOpenCode?new MacOpenCodeConnections(config.personalMacOpenCode):config.personalLinuxOpenCode?new LinuxOpenCodeConnections(config.personalLinuxOpenCode):config.personalOpenCode?new OwnedOpenCodeConnections(config.personalOpenCode):null;
  let personalSaydo:SaydoLocalServices|null=null;
  const personalSaydoRuntime=process.platform==='win32'?new SaydoConnectionRuntime(()=>{if(!personalSaydo)throw Error('SayDo services not attached');return personalSaydo;}):null;
  const connectionRuntime=personalControlledCodex||personalConnectionsRuntime||personalAcpRuntime||personalOpenCodeRuntime||personalOpenClawRuntime||personalClaudeRuntime||personalSaydoRuntime?composeConnectionRuntimes(personalConnectionsRuntime??undefined,personalAcpRuntime??undefined,...(personalOpenCodeRuntime?[personalOpenCodeRuntime]:[]),...(personalOpenClawRuntime?[personalOpenClawRuntime]:[]),...(personalClaudeRuntime?[personalClaudeRuntime]:[]),...(personalControlledCodex?[personalControlledCodex]:[]),...(personalSaydoRuntime?[personalSaydoRuntime]:[])):null;
  const personalConnections=connectionRuntime?new PersonalConnections(store.database,personal,connectionRuntime):null;
  if(personalConnections&&personalSaydoRuntime){const keys=new SaydoKeyCustody(store.database,personal,personalConnections);personalSaydo={keys,peers:new SaydoPeerRegistry(store.database,personal,personalConnections,keys),runtime:personalSaydoRuntime};}
  const personalRotation = new PersonalKeyRotationJournal(store.database,personal);
  const personalMcpIdentity=config.personalMcp?new PersonalMcpIdentity(store.database,personal,config.personalMcp,()=>createHash("sha256").update(config.ownerToken).digest("hex")):null;
  const personalPrincipals=new LocalDataPrincipals(personal,{
    resolve(id){if(id.startsWith('saydo-source:')||id.startsWith('saydo-b1-model:')){if(!personalSaydo?.business)throw new ClientError('SayDo业务未配置',503);return personalSaydo.business.resolvePrincipal(id);}if(!personalMcpIdentity)throw new ClientError('接收方尚未登记',422);return personalMcpIdentity.resolve(id);},
    listAvailable(after='',limit=48){const pages=[personalMcpIdentity?.listAvailable(after,limit),personalSaydo?.business?.listAvailable(after,limit)].filter(x=>x!==undefined),all=pages.flatMap(x=>x.principals).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0),principals=all.slice(0,limit);return {principals,nextAfter:all.length>limit||pages.some(x=>x.nextAfter)?principals.at(-1)?.id??null:null};}
  });
  const personalData = new PersonalDataAccess(store.database,personal,personalPrincipals);
  const personalCases = new PersonalCases(store.database, personal);
  if(personalSaydo&&personalConnections)personalSaydo.events=new PersonalSaydoEvents(store.database,personal,personalCases,personalConnections,personalSaydo.keys,personalSaydo.peers);
  const personalDeviceAccess = new PersonalDeviceAccess(store.database,personal,new PersonalDeviceIdentity(store,authorization),personalCases);
  const nativeStatusCompiler:PersonalNativeStatusCompiler=new PersonalNativeStatusCompiler(store.database,personal,{statusBinding:(id)=>personalHuman.broker.statusBinding(id)});
  const mandateResponseCompiler=new PersonalMandateResponseCompiler(store.database,personal,{usesDatabase:db=>db===store.database,get:(spaceId,id)=>personalHuman.requests.get(spaceId,id)},{channel:(id,epoch)=>personalHuman.broker.channel(id,epoch),executionIdentity:(id,ref)=>personalHuman.broker.executionIdentity(id,ref)});
  let personalAcpInvocations:PersonalAcpInvocations|null=null;
  const requireAcp=()=>{if(!personalAcpInvocations)throw new ClientError("ACP controlled runtime unavailable",503);return personalAcpInvocations;};
  const followupCompiler=new PersonalFollowupCompiler(store.database,personal,{usesDatabase:db=>db===store.database,preview:input=>requireAcp().preview(input),forMandate:(space,id)=>requireAcp().forMandate(space,id)});
  const personalMandates = new PersonalMandates(store.database, personal,{verify:ref=>followupCompiler.owns(ref)?followupCompiler.verify(ref):mandateResponseCompiler.owns(ref)?mandateResponseCompiler.verify(ref):nativeStatusCompiler.verify(ref)});
  const personalClaudeManaged=personalConnections?new ManagedClaudeInvocations(store.database,personal,personalConnections,claudeScopes??(personalClaudeRuntime instanceof MacClaudeConnections?personalClaudeRuntime.scopes:undefined)):null;
  if(personalClaudeManaged)personalClaudeRuntime?.attachManagedLifecycle(id=>personalClaudeManaged.stopOwnedConnection(id));
  let personalOpenCodeInvocations:PersonalOpenCodeInvocations|null=null;
  const personalOpenCodeManaged=personalConnections?new ManagedOpenCodeInvocations(store.database,personal,personalConnections,(space,id,observation)=>{if(!personalOpenCodeInvocations)throw Error("OpenCode observation service not attached");personalOpenCodeInvocations.recordObservation(space,id,observation);},opencodeScopes??((personalOpenCodeRuntime instanceof LinuxOpenCodeConnections||personalOpenCodeRuntime instanceof MacOpenCodeConnections)?personalOpenCodeRuntime.scopes:undefined)):null;
  if(personalOpenCodeManaged)personalOpenCodeRuntime?.attachManagedLifecycle(id=>personalOpenCodeManaged.stopOwnedConnection(id));
  let personalOpenClawInvocations:PersonalOpenClawInvocations|null=null;
  const personalOpenClawManaged=personalConnections?new ManagedOpenClawInvocations(store.database,personal,personalConnections,(space,id,observation)=>{if(!personalOpenClawInvocations)throw Error("OpenClaw observation service not attached");personalOpenClawInvocations.recordObservation(space,id,observation);},(space,id,source,event,gap)=>{if(!personalOpenClawInvocations)throw Error("OpenClaw event service not attached");personalOpenClawInvocations.recordEvent(space,id,source,event,gap);},openclawScopes??((personalOpenClawRuntime instanceof LinuxOpenClawConnections||personalOpenClawRuntime instanceof MacOpenClawConnections)?personalOpenClawRuntime.scopes:undefined)):null;
  if(personalOpenClawManaged)personalOpenClawRuntime?.attachManagedLifecycle((id,instanceId)=>personalOpenClawManaged.stopOwnedConnection(id,instanceId));
  const claudeHuman=personalClaudeManaged?composeManagedHumanRuntimes(agentInput,personalClaudeManaged):agentInput;
  const openCodeHuman=personalOpenCodeManaged?composeManagedHumanRuntimes(claudeHuman,personalOpenCodeManaged,"opencode-server:"):claudeHuman;
  const managedHuman=personalOpenClawManaged?composeManagedHumanRuntimes(openCodeHuman,personalOpenClawManaged,"openclaw-gateway:"):openCodeHuman;
  const personalHuman:PersonalHumanRuntime=new PersonalHumanRuntime(store.database,personal,personalCases,managedHuman,()=>createHash("sha256").update(config.ownerToken).digest("hex"),config.personalWebAuthn,mandateOperationTargets(store.database,personalMandates));
  const personalAttention=new PersonalAttention(store.database,personal,personalHuman.requests,personalCases.obligations());
  personalDeviceAccess.attachAttention(personalAttention);
  attachMandateOperationAuthentication(personalMandates,personalHuman);
  personalConnectionsRuntime?.attachHumanSources(personalHuman.broker);
  const personalDispatch = new PersonalDispatch(store.database, personal, undefined, personalMandates,personalHuman.decisions);
  const personalMaintenance=new PersonalMaintenance(store.database,personal);
  const personalMandateResponses=new PersonalMandateResponses(store.database,personal,mandateResponseCompiler,personalMandates,personalDispatch,personalHuman.requests);
  personalControlledCodex?.attachDispatch(personalDispatch);
  const personalAcpManaged=personalConnections&&personalAcpRuntime?new ManagedAcpInvocations(store.database,personal,personalConnections,config.personalAcpProfiles??[]):null;
  if(personalAcpManaged){personalAcpRuntime!.attachManaged(personalAcpManaged);personalAcpInvocations=new PersonalAcpInvocations(store.database,personal,personalDispatch,personalAcpManaged);personalAcpManaged.attachObserver((space,id,observation,output,truncated)=>personalAcpInvocations!.recordObservation(space,id,observation,output,truncated));personalHuman.acp={managed:personalAcpManaged,invocations:personalAcpInvocations};}
  const personalMaintenanceManaged=personalAcpManaged?new PersonalMaintenanceManaged(store.database,personal,personalData,personalDispatch,personalAcpManaged):null;
  if(personalMaintenanceManaged)personalMaintenance.attachRuntime(personalMaintenanceManaged);
  const personalFollowups=personalAcpInvocations&&personalAcpManaged?new PersonalFollowups(followupCompiler,personalAcpInvocations,personalAcpManaged):null;

  const personalDeviceInputPermissions=new PersonalDeviceInputPermissions(store.database,personal,new PersonalDeviceIdentity(store,authorization),{usesDatabase:db=>db===store.database,current:(spaceId,id)=>{if(!personalConnections)throw new ClientError("连接服务未配置",422);const c=personalConnections.get(spaceId,id);if(!["verified_transport","available"].includes(c.state)||!["claude-agent-sdk","opencode-server"].includes(c.provider))throw new ClientError("此连接尚无可用设备任务编译",422);return{hostId:c.hostId,connectionId:c.id,connectionRevision:c.revision,connectionEpoch:c.connectionEpoch,provider:c.provider==="claude-agent-sdk"?"claude":"opencode",...(c.provider==="opencode-server"&&personalOpenCodeManaged?.binding(spaceId,id).modelTarget?{modelTarget:personalOpenCodeManaged.binding(spaceId,id).modelTarget!}:{})};}});
  const personalDeviceInputSubmissions=new PersonalDeviceInputSubmissions(store.database,personal,personalDeviceInputPermissions);
  personalDispatch.attachDeviceInputs(personalDeviceInputSubmissions);

  const personalClaudeInvocations=personalClaudeManaged?new PersonalClaudeInvocations(store.database,personal,personalDispatch,personalClaudeManaged,personalCases):null;
  if(personalClaudeInvocations&&personalClaudeManaged){personalHuman.claude={managed:personalClaudeManaged,invocations:personalClaudeInvocations};personalClaudeManaged.attachObserver((space,id,observation,output,truncated,session)=>personalClaudeInvocations.recordObservation(space,id,observation,output,truncated,session));}
  personalOpenCodeInvocations=personalOpenCodeManaged?new PersonalOpenCodeInvocations(store.database,personal,personalDispatch,personalOpenCodeManaged,personalCases):null;
  if(personalOpenCodeInvocations&&personalOpenCodeManaged)personalHuman.opencode={managed:personalOpenCodeManaged,invocations:personalOpenCodeInvocations};
  personalOpenClawInvocations=personalOpenClawManaged?new PersonalOpenClawInvocations(store.database,personal,personalDispatch,personalOpenClawManaged,personalCases):null;
  if(personalOpenClawInvocations&&personalOpenClawManaged)personalHuman.openclaw={managed:personalOpenClawManaged,invocations:personalOpenClawInvocations};
  const personalDeviceInput=new PersonalDeviceInput(store.database,personal,personalDeviceInputPermissions,personalDeviceInputSubmissions,personalDispatch,personalClaudeInvocations,personalOpenCodeInvocations);
  const trialRuntime=personalConnectionsRuntime||personalControlledCodex?composeControlledTrials([...(personalConnectionsRuntime?[personalConnectionsRuntime]:[]),...(personalControlledCodex?[personalControlledCodex]:[])]):null;
  const personalConnectionTrials=personalConnections&&trialRuntime?new PersonalConnectionTrials(store.database,personal,personalConnections,personalDispatch,trialRuntime):null;
  if(personalConnectionTrials)personalDispatch.attachConnectionTrials(personalConnectionTrials);
  const personalOnboarding=new PersonalOnboarding(store.database,personal,new PersonalOnboardingSource(store.database,personalConnections,personalConnectionTrials,trialRuntime,new PersonalProviderOnboardingEvidence(store.database,personal,{openCode:personalOpenCodeInvocations&&personalOpenCodeManaged?{invocations:personalOpenCodeInvocations,runtime:personalOpenCodeManaged}:null,openClaw:personalOpenClawInvocations&&personalOpenClawManaged?{invocations:personalOpenClawInvocations,runtime:personalOpenClawManaged}:null,acp:personalAcpInvocations&&personalAcpManaged?{invocations:personalAcpInvocations,runtime:personalAcpManaged}:null,claude:personalClaudeInvocations&&personalClaudeManaged?{invocations:personalClaudeInvocations,runtime:personalClaudeManaged}:null})));
  if(personalSaydo&&personalConnections){const model=config.personalSaydoModel?new SaydoB1Model(config.personalSaydoModel.target,()=>saydoModelCredential(config.personalSaydoModel!)):undefined;const candidates=new PersonalCandidatePermissions(store.database,personal,personalMcpIdentity,personalPrincipals,personalData);personalSaydo.business=new PersonalSaydoBusiness(store.database,personal,personalCases,personalConnections,personalSaydo.keys,personalSaydo.peers,personalData,personalDispatch,candidates,model);personalData.attachSaydoCandidateAuthority(personalSaydo.business);}
  const personalProductConnections=personalMcpIdentity?new PersonalProductConnections(store.database,personal,personalMcpIdentity,personalData):null;
  const personalProductBridge=personalProductConnections&&personalMcpIdentity?new PersonalProductBridge(store.database,personal,personalProductConnections,personalMcpIdentity,personalDispatch,new HttpsProductWebhook(config.productWebhookDns)):undefined;
  if(personalProductConnections&&personalProductBridge)personalProductConnections.bridge=personalProductBridge;
  const personalMcpConsumer=personalMcpIdentity?new PersonalMcpConsumer(store.database,personalMcpIdentity,personalData,personalDispatch):null;
  const personalMcpHttp=personalMcpIdentity&&personalMcpConsumer&&config.personalMcp?new PersonalMcpHttpRuntime(personalMcpIdentity,personalMcpConsumer,config.personalMcp,personalProductBridge):null;
  const personalMcpOAuthHttp=personalMcpIdentity?new PersonalMcpOAuthHttp(personalMcpIdentity):null;
  personalMandates.attachDataAccess(personalData);personalDispatch.attachDataAccess(personalData);
  personalHuman.attachNativeStatus(new PersonalNativeStatus(store.database,personal,nativeStatusCompiler,personalMandates,personalDispatch,agentInput));
  const personalImport = new PersonalImport(store.database, personal);
  const personalAttachments = new PersonalAttachments(store.database, personal, `${config.databasePath}.attachments`);
  const personalArtifacts=new PersonalArtifacts(store.database,personal,personalAttachments,personalCases,personalConnections?new PersonalArtifactProviderRuntime(personalConnections,personalOpenCodeInvocations,personalOpenClawInvocations,undefined,personalAcpInvocations?new PersonalAcpArtifacts(personalConnections,personalAcpInvocations):undefined):null);
  const personalDeviceArtifacts=new PersonalDeviceArtifacts(store.database,personal,new PersonalDeviceIdentity(store,authorization),personalArtifacts,personalAttachments);
  personalData.attachAttachmentAuthority({usesDatabase:db=>db===store.database,current:(spaceId,subject)=>personalAttachments.dataSubject(spaceId,subject)});
  const personalDeviceMedia=new PersonalDeviceMedia(store.database,personal,personalDeviceInputPermissions,personalAttachments);
  personalDeviceInputSubmissions.attachMedia(new PersonalDeviceInputMedia(store.database,personal,personalDeviceMedia,personalData));
  const personalProviderMedia=new PersonalProviderMedia(store.database,personal,personalData,new PersonalDeviceMediaBytes(store.database,personal,personalAttachments));
  personalOpenCodeInvocations?.attachMedia(personalProviderMedia);

  const personalLocalUnlock = process.platform === "darwin" ? new OSLocalUnlockService(store.database, personal, new MacDataProtectionProvider(desktopHost, config.personalLocalUnlock === true), config.personalLocalUnlock === true) : new PersonalLocalUnlock(store.database, personal, `${config.databasePath}.local-unlock`, config.personalLocalUnlock === true);
  const personalExport = new PersonalExport(store.database, personal);

  let personalBackup:PersonalCloudBackup|null=null,personalBackupWitness:BackupRestrictionWitness|null=null;
  if(config.personalBackup){
    const settings=config.personalBackupRuntime;if(!settings)throw Error('Backup runtime paths must be captured explicitly');
    assertBackupRuntimeSeparation(config.personalBackup,[config.databasePath,config.databasePath+'.attachments',config.eventLogPath,config.providerInventoryPath,settings.envFile,settings.resourcesRoot,...(settings.configFile?[settings.configFile]:[])]);
    personalBackupWitness=new BackupRestrictionWitness(store.database,join(config.personalBackup.root,'restrictions'));
    personalBackupWitness.initialize();const witness=personalBackupWitness;
    personalBackup=new PersonalCloudBackup(config.personalBackup,{acceptRestore:(phrase,expected)=>personal.acceptRestoredVault(phrase,expected,id=>witness.establishRestoredBaseline(id)),boundary:()=>{witness.initialize();return witness.boundary();},snapshot:async root=>{
      const result=await createBackup({DOTENV_CONFIG_PATH:settings.envFile,OCTO_DB_PATH:config.databasePath,OCTO_EVENT_LOG:config.eventLogPath,OCTO_DEVICES_PATH:config.providerInventoryPath,OCTO_BACKUP_DIR:root,OCTO_BACKUP_KEEP:'365'},settings.resourcesRoot);
      return {directory:result.backup,dataSnapshotAt:result.dataSnapshotAt};
    }});
  }
  return { personalBackup,personalBackupWitness,personalMaintenanceManaged, personalFollowups, personalMaintenance, personalDeviceArtifacts, personalMandateResponses, personalArtifacts, personalAttention, personalProviderMedia, personalDeviceMedia, personalSaydo, personalDeviceInput, personalDeviceAccess, personalOpenClawManaged,personalOpenClawInvocations,personalControlledCodex,personalOpenCodeManaged,personalOpenCodeInvocations,personalClaudeRuntime,personalClaudeManaged,personalClaudeInvocations,personalOpenClawRuntime,personalOpenCodeRuntime,personalOnboarding, personalAcpRuntime,personalWorkspace, personalProductConnections,personalConnectionTrials,personalConnections,personalConnectionsRuntime,personalRotation, personalMcpHttp,personalMcpIdentity,personalMcpConsumer,personalMcpOAuthHttp, personalData, personalHuman, personalMandates, personalCases, personalExport, personalLocalUnlock, activities, routing, authorization, observations, agentInput, usage, sync, personal, personalDispatch, personalImport, personalAttachments };
}

export function composePresentation(db: Database.Database, deps: PresentationContext & PresentationMediaOptions): PresentationService {
  return new PresentationService(new SqlitePresentationRepository(db), new SqliteAvatarRepository(db), createPresentationMedia(deps), deps);
}

export function composeSourceDeliveries(config: GatewayConfig, store: Store, activities: ActivityService,
  authorization: QueryAuthorization, providers: ProviderRegistry, publish: ConstructorParameters<typeof SourceDeliveryService>[3]): SourceDeliveryService | null {
  if (!config.sourceDeliveries) return null;
  const sources = validateSourceDeliveryConfig(config.sourceDeliveries).sources;
  const reserved = [config.ownerToken, config.sourceToken].map(token => createHash("sha256").update(token).digest("hex"));
  const dedicated = (digest: string) => !reserved.includes(digest) && !sourceDeliveryDeviceCredentialExists(store, digest);
  if (sources.some(source => !dedicated(source.tokenSha256))) throw new Error("source-delivery credentials must be dedicated");
  return new SourceDeliveryService(new SqliteSourceDeliveryRepository(store), activities,
    id => sources.some(source => source.sourceId === id && source.enabled && dedicated(source.tokenSha256)) && providers.get(id)?.allowlisted === true && authorization.enabled("source", id), publish);
}

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { executionRoutes } from "../protocol/src/execution-routes.js";
import { httpRoutes } from "../apps/gateway/src/gateway/http-routes.js";

interface Entry { id: string; transport: string; method?: string; entry: string; actor: string; useCase: string; authority: string; handler?: string; writes: string[]; sideEffects: string[] }
type Json = Record<string, unknown>;
const reference = (name: string) => ({ $ref: `../contracts/${name}.schema.json` });
const responseContracts: Record<string, string> = {
 'execution.integrationMemorySource':'integration/memory-private-response',
 'personal.executionStatus':'owner/personal-execution','personal.executionSetup':'owner/personal-execution',
 "personal.trayStatus":"owner/personal-tray-status",
 "execution.tasks":"host/tasks", "execution.submit":"host/task", "execution.cancel":"host/task", "execution.hostReceipt":"host/task", "execution.hostReceipts":"host/task",
 "personal.saydoBusiness":"owner/personal-saydo-business",
 "personal.backupRead":"owner/personal-backup","personal.backupWrite":"owner/personal-backup",
 "personal.compileMandateResponse":"owner/personal-mandate-response-compile","personal.mandateResponse":"owner/personal-mandate-response","personal.submitMandateResponse":"owner/personal-dispatch",
 "personal.followup":"owner/personal-followup",
 "personal.maintenance":"owner/personal-maintenance","personal.manageMaintenance":"owner/personal-maintenance",
 "personal.attentionReview":"owner/personal-attention-review","personal.attentionReturn":"owner/personal-attention-return",
 "personal.deviceArtifacts.manage":"owner/personal-device-artifacts","personal.deviceArtifacts.read":"http/personal-device-artifacts",
 "personal.saydoEvents":"owner/personal-saydo-events",
 "personal.deviceMedia.manage":"owner/personal-device-media",
 "personal.deviceMedia.prepareOrObserve":"http/personal-device-media",
 "personal.deviceMedia.upload":"http/personal-device-media",
 "personal.artifactsRead":"owner/personal-artifacts", "personal.artifactsWrite":"owner/personal-artifacts",
 "personal.attentionPolicy":"owner/personal-attention-policy", "personal.saveAttentionPolicy":"owner/personal-attention-policy", "personal.attentionInbox":"owner/personal-attention-inbox",
 "personal.saydoConnection":"owner/personal-saydo-connection",
 "personal.deviceInput.manage":"owner/personal-device-input",
 "personal.deviceInput.submitOrObserve":"http/personal-device-input",
 "personal.deviceAccess.manage":"owner/personal-device-access",
 "personal.deviceAccess.catalog":"http/personal-device-catalog",
 "personal.deviceAccess.summary":"http/personal-device-summary",
 "personal.openclawInvocationsRead":"owner/personal-openclaw-invocations",
 "personal.openclawInvocations":"owner/personal-openclaw-invocations",
 "personal.opencodeInvocationsRead":"owner/personal-opencode-invocations",
 "personal.opencodeInvocations":"owner/personal-opencode-invocations",
 "personal.acpInvocations":"owner/personal-acp-invocations",
 "personal.claudeInvocations":"owner/personal-claude-invocations",
 "personal.onboardingRead":"owner/personal-onboarding", "personal.onboardingWrite":"owner/personal-onboarding", "personal.onboardingTrials":"owner/personal-onboarding-trials",
 "personal.productConnectionsRead":"owner/personal-product-connections","personal.productConnectionsMutation":"owner/personal-product-connections",
 "personal.connectionsList":"owner/personal-connections","personal.connectionsMutation":"owner/personal-connections",
 "personal.candidatePermissions":"owner/personal-candidate-permissions", "personal.candidatePermissionWrite":"owner/personal-candidate-permission",
 "personal.humanDraft":"owner/personal-human-draft",
 "personal.saveHumanDraft":"owner/personal-human-draft",
 "personal.humanSources":"owner/personal-human-sources",
 "personal.decisionAuthStatus":"owner/personal-decision-auth-status",
 "personal.decisionAuth":"owner/personal-decision-auth",

 "personal.humanRequests":"owner/personal-human-requests",
 "personal.humanHistory":"owner/personal-human-history",
 "personal.humanVersion":"owner/personal-human-version",
 "personal.humanAction":"owner/personal-human-action",
 "personal.humanSource":"owner/personal-human-source",
 "personal.decisionSession":"owner/personal-decision-session",

 "personal.mcpInstallations":"owner/personal-mcp-installations","personal.mcpFamilies":"owner/personal-mcp-families","personal.mcpAuthorizationRequest":"owner/personal-mcp-authorization-request","personal.mcpAuthorizationDecision":"owner/personal-mcp-authorization-result",
 "personal.dataGrantList":"owner/personal-data-grant-list","personal.dataGrantBudget":"owner/personal-data-grant-budget","personal.dataGrantHistory":"owner/personal-data-grant-history","personal.dataGrantVersion":"owner/personal-data-grant-version","personal.dataContextList":"owner/personal-data-context-list","personal.dataContextReceipt":"owner/personal-data-context-receipt","personal.dataPrincipals":"owner/personal-data-principals","personal.dataRecordOptions":"owner/personal-data-record-options","personal.dataGrant":"owner/personal-data-grant","personal.dataContext":"owner/personal-data-context",
 "personal.reconcileNativeStatus":"owner/personal-dispatch",
 "personal.nativeStatus":"owner/personal-native-status","personal.compileNativeStatus":"owner/personal-native-status-compile","personal.submitNativeStatus":"owner/personal-dispatch",
 "personal.mandates":"owner/personal-mandates","personal.createMandate":"owner/personal-mandate","personal.mandateAction":"owner/personal-mandate","personal.mandateHistory":"owner/personal-mandate-history","personal.mandateVersion":"owner/personal-mandate-version","personal.mandateBudget":"owner/personal-mandate-budget","personal.mandatePreview":"owner/personal-mandate-preview",
 "personal.obligations":"owner/personal-obligations", "personal.createObligation":"owner/personal-obligation", "personal.obligationAction":"owner/personal-obligation", "personal.obligationHistory":"owner/personal-obligation-history", "personal.obligationVersion":"owner/personal-obligation-version",
  "personal.cases":"owner/personal-cases", "personal.createCase":"owner/personal-case", "personal.caseAction":"owner/personal-case-action", "personal.caseHistory":"owner/personal-case-history", "personal.caseVersion":"owner/personal-case-version",
  "personal.workspaceHistory":"owner/personal-workspace-history", "personal.workspacePending":"owner/personal-workspace-pending",
  "personal.keyRotationStatus":"owner/personal-key-rotation", "personal.keyRotation":"owner/personal-key-rotation",
  "personal.localUnlockStatus": "owner/personal-local-unlock", "personal.localUnlockManage": "owner/personal-local-unlock",
  "personal.attachmentLinks": "owner/personal-attachment-links", "personal.changeAttachmentLinks": "owner/personal-attachment-links",
  "personal.attachments": "owner/personal-attachments", "personal.prepareAttachment": "owner/personal-attachment",
  "personal.uploadAttachment": "owner/personal-attachment", "personal.deleteAttachment": "owner/personal-attachment-deletion",
  "personal.import": "owner/personal-import",
  "personal.dispatches": "owner/personal-dispatches", "personal.enqueue": "owner/personal-dispatch", "personal.dispatchGrants": "owner/personal-dispatch-grant",
  "personal.vaultStatus": "owner/personal-vault", "personal.vaultManage": "owner/personal-vault",
  "personal.spaces": "owner/personal-spaces", "personal.createSpace": "owner/personal-space",
  "personal.records": "owner/personal-records", "personal.saveRecord": "owner/personal-record",
  "personal.recordHistory": "owner/personal-record-history", "personal.recordVersion": "owner/personal-record-version",
  "personal.recordSearch": "owner/personal-record-search", "personal.rebuildSearch": "owner/personal-record-search",
  "personal.recordAction": "owner/personal-action", "personal.exportSpace": "owner/personal-export",
  "personal.contextPreview": "owner/personal-context",
  "sourceDelivery.accept": "source-delivery/receipt", "sourceDelivery.query": "source-delivery/query",
  "routing.context": "owner/context",
  "routing.setContext": "owner/context-update",
  "routing.explain": "owner/routing",
  "identity.approve": "owner/approval",
  "identity.pending": "owner/pairings",
  "identity.attention": "owner/pairing-attention",
  "identity.ignore": "owner/pairing-attention",
  "identity.clearIgnored": "owner/pairing-attention",
  "identity.devices": "owner/devices",
  "identity.revoke": "owner/revoke",
  "identity.rotate": "owner/rotate",
  "authorization.queryGrant": "owner/authorization",
  "authorization.bindChild": "owner/authorization",
  "activity.replies": "owner/replies",
  "activity.ownerPage": "owner/activity-page",
  "activity.ownerDetail": "owner/activity-detail",
  "presentation.profiles": "owner/profiles",
  "presentation.saveProfile": "owner/profile-saved",
  "presentation.updateProfile": "owner/profile-saved",
  "presentation.putSecret": "owner/secret-stored",
  "presentation.revokeProfile": "owner/profile-revoked",
  "presentation.ownerPreferences": "owner/preferences",
  "presentation.devicePrefs": "owner/preferences",
  "presentation.grant": "owner/granted",
  "presentation.setHitl": "owner/hitl",
  "presentation.importAvatar": "owner/avatar-staged",
  "presentation.publishAvatar": "owner/avatar-published",
  "presentation.grantAvatar": "owner/avatar-granted",

  "activity.query": "http/activities", "activity.inboxOrHistory": "http/activities", "activity.read": "http/activity-result", "activity.markRead": "http/activity-result", "activity.dismiss": "http/activity-result", "usage.quota": "http/quota",
  "presentation.cancel": "http/cancel-receipt", "presentation.playback": "http/playback-receipt", "presentation.envelope": "http/energy-envelope",
  "sync.received": "http/sync-received", "sync.snapshot": "1.2.0/snapshot-page", "sync.delta": "1.2.0/delta-page", "consumption.list": "consumption/response", "consumption.ownerList": "consumption/response",
  "agent.catalog": "agent-input/catalog", "agent.queue": "agent-input/queue", "agent.request": "agent-input/message", "agent.requests": "agent-input/message", "agent.actions": "agent-input/message",
  "voice.turn": "assistant/reply", "voice.confirm": "assistant/action-result",
  "presentation.bootstrap": "presentation/bootstrap", "presentation.preferences": "presentation/preferences", "presentation.updatePreferences": "http/preferences-receipt",
  "presentation.references": "presentation/references", "presentation.preview": "presentation/job", "presentation.openJobs": "presentation/jobs", "presentation.createJob": "presentation/job", "presentation.job": "presentation/job",
  "presentation.start": "presentation/start", "presentation.renew": "presentation/renew", "presentation.avatarManifest": "presentation/avatar-manifest",
};
function responseContract(entry: Entry): string | undefined {
  if (entry.entry === "/v2/owner/feishu") return "owner/feishu";
  if (entry.entry === "/v2/owner/management") return "owner/management";
  if (entry.entry.startsWith("/v2/owner/management/")) return "owner/updated";
  return entry.entry === "/v2/source-observations" ? "http/sources" : entry.entry === "/v2/usage" ? "http/usage" : responseContracts[entry.useCase];
}
function files(root: string): string[] { return readdirSync(root, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(root, entry.name)) : [join(root, entry.name)]).sort(); }

function contractLinks(root: string, path: string): Json {
  let consumers: string[], tests: string[], fixtures: string[] = [];
  if(path==='owner/personal-execution.schema.json'){
    consumers=['apps/gateway/src/gateway/personal-execution-http.ts','apps/gateway/src/gateway/personal-integration-owner-http.ts','apps/gateway/src/gateway/personal-execution.ts','apps/gateway/src/gateway/personal-execution-owner-database.ts','apps/web/src/owner/personal-execution.tsx','apps/web/src/owner/personal-execution-hosts.tsx','apps/web/src/owner/personal-integration-authenticators.tsx'];tests=['tests/integration-personal-execution.test.ts','tests/integration-execution-http.test.ts','tests/integration-personal-host-control.test.ts','tests/integration-personal-owner-database.test.ts','tests/integration-personal-runtime-composition.test.ts'];
  }else if (path === "owner/personal-tray-status") {
    consumers = ["apps/gateway/src/gateway/personal-tray-status.ts", "surfaces/desktop/windows/Anyvia/TrayState.cs", "surfaces/desktop/macos/TrayState.swift"]; tests = ["tests/personal-tray-status.test.ts"];
  } else if (path.startsWith("host/")) {
    consumers = ["apps/gateway/src/adapters/host-transport/server.ts", "apps/agent-host/src/supervisor.ts", "packages/client/src/execution.ts", "protocol/src/host.ts"]; tests = ["tests/multi-device-execution.test.ts", "tests/multi-device-host.test.ts", "tests/multi-device-collaboration.test.ts"];
  } else if (path.startsWith("source-delivery/")) {
    consumers = ["apps/gateway/src/gateway/source-delivery-http.ts"];
    tests = ["tests/source-delivery.test.ts"];
    fixtures = ["protocol/docs/contracts/source-delivery/fixtures.json", "protocol/docs/contracts/source-delivery/jcs-vectors.json"];
  } else if (path === "owner/personal-openclaw-invocations.schema.json") {
    consumers = ["apps/gateway/src/gateway/personal-openclaw-http.ts", "apps/web/src/owner/personal-openclaw-invocation.tsx"];
    tests = ["tests/openclaw/domain.test.ts", "tests/openclaw/integration/gateway.test.ts", "tests/openclaw/integration/owner-ui.test.ts"];
  } else if (path === "owner/personal-backup.schema.json") {
    consumers = ["apps/gateway/src/backup-cloud/owner-http.ts", "apps/web/src/owner/personal-backup.tsx"];
    tests = ["tests/personal-cloud-backup.test.ts", "tests/personal-cloud-backup-http.test.ts", "tests/personal-cloud-backup-ui.test.ts"];
  } else if (path === "owner/personal-saydo-business.schema.json") {
    consumers = ["apps/gateway/src/gateway/personal-saydo-business-http.ts", "apps/web/src/owner/personal-saydo-business.tsx"];
    tests = ["tests/saydo-business-cross.test.ts", "tests/saydo-business-owner-contract.test.ts", "tests/saydo-business-owner-ui.test.ts"];
  } else if (path === "owner/personal-saydo-events.schema.json") {
    consumers = ["apps/gateway/src/gateway/personal-saydo-event-http.ts", "apps/web/src/owner/personal-saydo-events.tsx"];
    tests = ["tests/saydo-event-history.test.ts"];
  } else if (path.includes("personal-device-media")) {
    consumers = ["apps/gateway/src/gateway/personal-device-media-http.ts"];
    tests = ["tests/media/personal-device-media.test.ts", "tests/media/personal-device-media-ui.test.ts"];
  } else if (path === "owner/personal-artifacts.schema.json") {
    consumers = ["apps/gateway/src/gateway/personal-artifacts-http.ts", "apps/web/src/owner/personal-artifacts.tsx"];
    tests = ["tests/personal-artifacts.test.ts", "tests/personal-artifacts-http.test.ts", "tests/personal-artifact-bytes.test.ts", "tests/personal-artifacts-ui.test.ts"];
  } else if (path.startsWith("owner/personal-attention-")) {
    consumers = ["apps/gateway/src/gateway/personal-attention-http.ts", "apps/web/src/owner/personal-attention.tsx"];
    tests = ["tests/attention/personal-attention.test.ts", "tests/attention/personal-attention-http.test.ts", "tests/attention/attention-ui.test.ts"];
  } else if (path.startsWith("owner/personal-")) {
    consumers = ["apps/gateway/src/gateway/personal-http.ts", "apps/web/src/owner/client.ts", "apps/web/src/owner/responses.ts"];
    tests = path.includes("onboarding") ? ["tests/personal-onboarding.test.ts", "tests/personal-onboarding-source.test.ts", "tests/personal-onboarding-backup.test.ts", "tests/personal-onboarding-http.test.ts", "tests/personal-onboarding-ui.test.ts"] : path.includes("workspace-") ? ["tests/personal-workspace-history.test.ts", "tests/personal-workspace-gateway.test.ts", "tests/personal-workspace-ui.test.ts"] : path.includes("candidate-permission") ? ["tests/personal-controlled-tools.test.ts", "tests/personal-controlled-reports.test.ts", "tests/personal-controlled-tools-ui.test.ts"] : path.includes("key-rotation") ? ["tests/personal-key-rotation-journal.test.ts", "tests/personal-key-rotation-http.test.ts", "tests/personal-key-rotation-owner-ui.test.ts"] : path.includes("personal-mcp") ? ["tests/personal-mcp-identity.test.ts", "tests/personal-mcp-identity-http.test.ts", "tests/personal-mcp-identity-ui.test.ts"]
      : path.includes("local-unlock") ? ["tests/personal-local-unlock.test.ts", "tests/personal-local-unlock-gateway.test.ts", "tests/personal-local-unlock-ui.test.ts"]
      : path.includes("personal-case") ? ["tests/personal-cases.test.ts", "tests/personal-cases-gateway.test.ts", "tests/personal-cases-boundary.test.ts", "tests/personal-cases-ui.test.ts"]
      : path.includes("attachment") ? ["tests/personal-attachments.test.ts", "tests/personal-attachments-gateway.test.ts", "tests/personal-attachments-ui.test.ts"]
      : path.includes("record-search") ? ["tests/personal-search.test.ts", "tests/personal-search-gateway.test.ts", "tests/personal-search-ui.test.ts"]
      : path.includes("record-history") || path.includes("record-version") ? ["tests/personal-history.test.ts", "tests/personal-history-gateway.test.ts", "tests/personal-history-ui.test.ts"]
      : path.includes("dispatch") ? ["tests/personal-dispatch.test.ts", "tests/personal-dispatch-gateway.test.ts"]
      : path.includes("export") ? ["tests/personal-export.test.ts", "tests/personal-export-gateway.test.ts", "tests/personal-export-ui.test.ts", "tests/personal-vault-ui.test.ts"]
      : path.includes("import") ? ["tests/personal-import.test.ts", "tests/personal-import-gateway.test.ts", "tests/personal-import-review.test.ts", "tests/personal-import-ui.test.ts"]
      : ["tests/personal-vault.test.ts", "tests/personal-vault-gateway.test.ts", "tests/personal-restore-http.test.ts", "tests/personal-restore-takeover.test.ts", "tests/personal-vault-ui.test.ts"];
  } else if (path.startsWith("owner/")) {
    consumers = ["apps/web/src/owner/client.ts", "apps/web/src/owner/responses.ts"];
    tests = ["tests/owner-response-contracts.test.ts", "tests/web-products.test.ts"];
  } else if (path.startsWith("http/")) {
    consumers = ["packages/client/src/client.ts", "packages/client/src/presentation.ts"];
    tests = ["tests/http-response-contracts.test.ts", "tests/device-client.test.ts", "tests/presentation-sdk.test.ts"];
    fixtures = ["tests/fixtures/architecture/http-responses.json"];
  } else if (path.startsWith("agent-input/")) {
    consumers = ["packages/client/src/client.ts", "apps/web/src/device/tasks.tsx"];
    tests = ["tests/device-client.test.ts", "tests/agent-input-gateway.test.ts"];
  } else if (path.startsWith("presentation/")) {
    consumers = ["packages/client/src/presentation.ts", "packages/client/src/session.ts", "apps/web/src/presentation/device.tsx"];
    tests = ["tests/presentation-sdk.test.ts", "tests/presentation-gateway.test.ts", "tests/web-products.test.ts"];
  } else if (path.startsWith("assistant/")) {
    consumers = ["packages/client/src/client.ts", "packages/client/src/session.ts", "apps/web/src/device/assistant.tsx"];
    tests = ["tests/device-client.test.ts", "tests/assistant-http.test.ts", "tests/voice-assistant.test.ts"];
  } else if (path.startsWith("audio/")) {
    consumers = ["packages/client/src/session.ts"];
    tests = ["tests/device-session.test.ts", "tests/audio.test.ts", "tests/web-products.test.ts"];
  } else if (path.startsWith("consumption/")) {
    consumers = ["packages/client/src/client.ts", "apps/web/src/device/resources.tsx"];
    tests = ["tests/device-client.test.ts", "tests/consumption.test.ts", "tests/web-products.test.ts"];
  } else if (path.startsWith("1.2.0/")) {
    const name = path.slice("1.2.0/".length);
    if (name.startsWith("source-observation-input")) {
      consumers = ["apps/gateway/src/modules/sources/application/service.ts"];
      tests = ["tests/source-observations.test.ts", "tests/r6-contract.test.ts"];
      fixtures = ["tests/fixtures/r6/codex-thread-read.json", "tests/fixtures/r6/claude-hook.json"];
    } else if (name.startsWith("source-observation") || name.startsWith("usage-view")) {
      consumers = ["packages/client/src/client.ts", "packages/client/src/cache.ts"];
      tests = ["tests/device-client.test.ts", "tests/r6-contract.test.ts", "tests/source-observations.test.ts"];
    } else {
      consumers = ["packages/client/src/cache.ts", "firmware/tab5/main/octo_page.c"];
      tests = ["tests/sync.test.ts", "tests/architecture-package.test.ts", "scripts/test-architecture-package.ts"];
      fixtures = ["surfaces/mobile/shared/fixtures/snapshot-pages.json", "surfaces/mobile/shared/fixtures/delta-read.json", "tests/fixtures/architecture/page-only-catalogue.json"];
    }
  } else if (["activity", "event-envelope", "provider-inventory", "quota"].some(name => path === `${name}.schema.json` || path === `history/${name}.1.0.0.schema.json`)) {
    consumers = path.includes("provider-inventory") ? ["apps/gateway/src/providers.ts"] : ["packages/client/src/client.ts", "apps/gateway/src/gateway/protocol.ts"];
    tests = ["tests/contracts.test.ts", "tests/architecture-package.test.ts"];
    fixtures = ["tests/fixtures/architecture/validation.json"];
  } else if(path==='host-integration-pairing-file.schema.json'||path==='host-integration-pairing-proposal.schema.json'){
    consumers=['protocol/src/host-integration-pairing.ts','protocol/src/host-integration-pairing-file.ts','apps/agent-host/src/integration-pairing-files.ts','apps/gateway/src/gateway/personal-execution.ts'];
    tests=['tests/integration-pairing-file-contract.test.ts','tests/integration-pairing-proposal.test.ts'];fixtures=['protocol/fixtures/host-integration-pairing-file.json'];
  } else if (path === 'host-enrollment.schema.json') {
    consumers=['protocol/src/host-enrollment.ts','apps/gateway/src/adapters/host-transport/enrollment.ts','apps/agent-host/src/host-enrollment.ts'];
    tests=['tests/integration-host-enrollment.test.ts','tests/integration-host-setup-golden.test.ts'];fixtures=['tests/fixtures/contracts/host-setup.json'];
  } else if (path === 'host-bootstrap.schema.json') {
    consumers=['protocol/src/host-bootstrap.ts','apps/gateway/src/gateway/personal-execution-pki.ts','apps/agent-host/src/host-setup.ts'];
    tests=['tests/integration-host-bootstrap.test.ts','tests/integration-host-setup-golden.test.ts'];fixtures=['tests/fixtures/contracts/host-setup.json'];
  } else if (path.startsWith('integration/')) {
    consumers = ['protocol/src/integration.ts', 'protocol/src/integration-digest.ts', 'packages/connector-api/src/integration.ts'];
    tests = ['tests/integration-contract.test.ts'];
    fixtures = ['protocol/fixtures/integration/golden.json'];
    if(path==='integration/pairing-disposition.schema.json'){
      consumers.push('protocol/src/integration-pairing-disposition.ts','protocol/src/integration-history-runtime.ts');
      tests.push('tests/integration-pairing-disposition.test.ts');fixtures.push('scripts/integration-pairing-disposition-fixtures.ts');
    }
    if(/^integration\/(source-writer|result-export|artifact-production|message-persistence)/.test(path)){
      consumers.push('protocol/src/integration-source-writers.ts','protocol/src/integration-source-writers-types.ts','protocol/src/integration-memory-controller-types.ts','protocol/src/integration-memory-boundary-types.ts');
      tests.push('tests/integration-source-writers.test.ts');fixtures.push('scripts/integration-source-writers-fixtures.ts');
    }
    if(path==='integration/model-route.schema.json'){consumers.push('protocol/src/integration-model-catalog.ts');tests.push('tests/integration-model-catalog.test.ts');}
    if(path.startsWith('integration/memory-')){
      const original=['memory-source-registration','memory-source-proof','memory-source-status-request','memory-source-status'].some(name=>path===`integration/${name}.schema.json`);
      const transport=['memory-source-request','memory-source-response','memory-source-ack','memory-source-poll','memory-source-page','memory-cloud-processor'].some(name=>path===`integration/${name}.schema.json`);
      const privateExchange=['memory-private-preflight','memory-authority-projection','memory-closed-snapshot','memory-compiler-projection','memory-private-preparation','memory-private-request','memory-private-response','memory-private-ack','memory-private-poll','memory-private-page'].some(name=>path===`integration/${name}.schema.json`);
      if(['memory-authority-receipt','memory-authority-state'].some(name=>path===`integration/${name}.schema.json`)){consumers.push('protocol/src/integration-memory-authority.ts');tests.push('tests/integration-memory-authority.test.ts');}
      if(path==='integration/memory-compiler-state.schema.json'){consumers.push('protocol/src/integration-memory-compiler.ts','apps/gateway/src/adapters/sqlite/personal-integration-memory-compiler-directory.ts');tests.push('tests/integration-memory-compiler.test.ts');}
      consumers.push(original?'protocol/src/integration-memory-source.ts':transport?'protocol/src/integration-memory-source-transport.ts':privateExchange?'protocol/src/integration-memory-private-exchange.ts':'protocol/src/integration-memory-lifecycle.ts');
      tests.push(original?'tests/integration-memory-source.test.ts':transport?'tests/integration-memory-source-transport.test.ts':privateExchange?'tests/integration-memory-private-exchange.test.ts':'tests/integration-memory-lifecycle.test.ts');
      if(privateExchange){consumers.push('protocol/src/integration-memory-projection.ts');tests.push('tests/integration-memory-projection.test.ts');}
      if(['memory-private-request','memory-private-response','memory-private-ack','memory-private-poll','memory-private-page'].some(name=>path===`integration/${name}.schema.json`)){
        consumers.push('apps/agent-host/src/integration-private-source-transport.ts','apps/agent-host/src/integration-source-journal.ts','apps/agent-host/src/integration-source-relay.ts');
        tests.push('tests/integration-memory-host-journal.test.ts','tests/integration-memory-host-relay.test.ts');
      }
      if(['memory-private-request','memory-private-response'].some(name=>path===`integration/${name}.schema.json`)){
        consumers.push('apps/gateway/src/adapters/sqlite/personal-integration-memory-source-authorizer.ts','apps/gateway/src/gateway/personal-integration-memory-runtime.ts','apps/gateway/src/adapters/host-transport/server.ts');
        tests.push('tests/integration-memory-source-link-fence.test.ts','tests/integration-memory-source-https.test.ts','tests/integration-memory-production-composition.test.ts');
      }
    }
  } else throw new Error(`Missing contract consumer/fixture map: ${path}`);
  for (const source of [...consumers, ...tests, ...fixtures]) assert(readFileSync(join(root, source)).length > 0, `Missing contract source: ${source}`);
  return { consumers, fixtureSources: fixtures.map(source => ({ source, sha256: createHash("sha256").update(readFileSync(join(root, source))).digest("hex") })),
    inlineFixtureTests: tests, coverageMeaning: "Source pointers to fixtures, decoders and semantic scenarios; passing execution and platform acceptance require their own recorded gate result." };
}

export function apiDocuments(root: string): Record<string, Json> {
  const inventory = JSON.parse(readFileSync(join(root, "docs/api-entrypoints.json"), "utf8")) as { entries: Entry[]; parameterRules: Record<string, string> };
  const http = inventory.entries.filter(entry => entry.transport === "HTTP"), ws = inventory.entries.filter(entry => entry.transport === "WS");
  assert.deepEqual(http.map(entry => `${entry.method} ${entry.entry} ${entry.useCase}`).sort(), [...httpRoutes.map(route => `${route.method} ${route.url} ${route.useCase}`), ...executionRoutes.map(route => `${route[0]} ${route[1]} ${route[2]}`)].sort(), "HTTP inventory/registration drift");
  const paths: Record<string, Json> = {};
  for (const entry of http) {
    const path = entry.entry.replace(/:([A-Za-z0-9_]+)/g, "{$1}"), method = entry.method!.toLowerCase();
    const parameters: Json[] = [...entry.entry.matchAll(/:([A-Za-z0-9_]+)/g)].map(match => ({ name: match[1], in: "path", required: true, schema: { type: "string" }, description: inventory.parameterRules[match[1]!] ?? "Public asset name; exact static allowlist applies." }));
    const schema = responseContract(entry);
    const operation: Json = { operationId: entry.id, summary: entry.useCase, description: `Actor: ${entry.actor}. Authorization and side-effect rules remain application checks.`,
      parameters, "x-use-case": entry.useCase, "x-actor": entry.actor, "x-authority": entry.authority,
      "x-handler": entry.handler ?? "apps/gateway/src/gateway/protocol-adapter.ts", "x-write-upper-bound": entry.writes, "x-side-effects": entry.sideEffects,
      responses: { "2XX": { description: "Successful response. Protocol version negotiation and projection apply.", ...(schema ? { content: { "application/json": { schema: reference(schema) } } } : {}) }, default: { description: "Rejected request; status and payload are preserved by the application handler. No retry is implied." } },
    };
    if (entry.useCase.startsWith("sourceDelivery.")) {
      parameters.push({ name: "Anyvia-Receiver-Epoch", in: "header", required: true, schema: { type: "string", format: "uuid" } });
      if (entry.method === "PUT") operation.requestBody = { required: true, content: { "application/json": { schema: reference("source-delivery/request") } } };
      operation.responses = { [entry.method === "PUT" ? "201" : "200"]: { description: "Durably accepted receipt", content: { "application/json": { schema: reference(schema!) } } },
        ...(entry.method === "PUT" ? { "200": { description: "Original accepted receipt", content: { "application/json": { schema: reference(schema!) } } } } : {}),
        default: { description: "Closed stable error, no negative acceptance inference", content: { "application/json": { schema: reference("source-delivery/error") } } } };
    }
    if (entry.useCase === "personal.downloadExport") {
      operation.responses = { "200": { description: "Current readable JSON or Markdown stream; plaintext, no historical restoration or action authority. Incomplete transport is not a completed export.", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } }, default: { description: "Owner, vault, scope or snapshot rejected." } };
    }
    if (entry.useCase === "personal.downloadAttachment") {
      operation.responses = { "200": { description: "Authenticated original file stream; truncation or authentication failure is not a completed download.", content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } }, default: { description: "Owner, vault, scope, revision or storage check rejected." } };
    }
    if (entry.useCase === "personal.uploadAttachment") operation.requestBody = { required: true, content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } };
    if (entry.useCase === "execution.hostReceipts") operation.requestBody = { required: true, content: { "application/json": { schema: reference("host/receipt-batch") } } };
    if(entry.useCase==='execution.integrationMemorySource'){
      operation.requestBody={required:true,content:{'application/json':{schema:reference('integration/memory-private-request')}}};
      for(const name of ['X-Anyvia-Tenant','X-Anyvia-Node','X-Anyvia-Epoch'])parameters.push({name,in:'header',required:true,schema:{type:'string'}});
      operation['x-original-authorization']='Host mTLS/current Host2 profile plus Native-signed request; original Personal recipient, DataAccess/use journal, Source key, current Native policy and independent Recovery head. Durable response before write; final synchronous original guard. No permission from Host certificate alone.';
    }
    if(entry.useCase.startsWith("mcp.")){
      operation["x-protocol"]="OAuth 2.1 authorization-code/S256 or official MCP SDK JSON-RPC; never Owner DTO or generic protocol-version projection";
      if(entry.useCase==="mcp.token"||entry.useCase==="mcp.revoke")operation.requestBody={required:true,description:"Bounded form; exact grant-type fields and duplicate-parameter rejection are enforced by personal-mcp-oauth-http",content:{"application/x-www-form-urlencoded":{}}};
      if(entry.useCase==="mcp.authorize")operation.responses={"303":{description:"Redirect to configured Owner approval; no token issued"},default:{description:"Rejected exact client/PKCE/resource or limit"}};
      if(entry.useCase==="mcp.resourceRejectMethod")operation.responses={"405":{description:"Only POST and OPTIONS admitted; no GET stream or DELETE session"},default:{description:"Rejected configured path/Host/Origin"}};
    }
    if (entry.actor.startsWith("owner")) operation.security = [{ ownerBearer: [] }];
    else if (entry.actor.startsWith("source")) operation.security = [{ sourceBearer: [] }];
    else if (entry.actor.startsWith("device")) operation.security = [{ deviceBearer: [], deviceId: [] }];
    else if(entry.actor==="mcp-installation")operation.security=[{mcpInstallationBearer:[]}];
    else operation.security = [];
    if (!schema && !entry.useCase.startsWith("static.")) operation["x-response-validation"] = "See the named runtime handler and contract index; this operation index does not invent a permissive response schema.";
    const item = paths[path] ?? {}; assert(!item[method], `Duplicate operation ${method} ${path}`); item[method] = operation; paths[path] = item;
  }
  const openapi: Json = { openapi: "3.1.1", info: { title: "Anyvia Gateway HTTP operation index", version: "0.1.0-local.1", description: "Generated from the checked entry ledger and runtime route registry. Path versions, negotiated protocol versions and resource schema versions are separate. An operation without content schema is indexed, not claimed to have complete wire schema coverage." },
    jsonSchemaDialect: "https://json-schema.org/draft/2020-12/schema", paths,
    components: { securitySchemes: { mcpInstallationBearer:{type:"http",scheme:"bearer",description:"Short-lived audience-bound OAuth installation token; never Owner token. Separate exact DataGrants are still required."}, ownerBearer: { type: "http", scheme: "bearer", description: "Owner management trust domain only; never send through Device SDK." }, sourceBearer: { type: "http", scheme: "bearer" }, deviceBearer: { type: "http", scheme: "bearer" }, deviceId: { type: "apiKey", in: "header", name: "X-Octo-Device-Id" } } },
    "x-version-negotiation": { rest: "Octoooo-Protocol-Version / Accept; 1.0.0 and 1.1.0", sync: "schema_version 1.2.0", consumption: "Octoooo-Consumption-Version: 1", package: "independently versioned local candidate" },
    "x-specification": "https://spec.openapis.org/oas/v3.1.1.html" };
  const messages: Record<string, Json> = {}, operations: Record<string, Json> = {};
  for (const entry of ws) {
    messages[entry.entry] = { name: entry.entry, title: entry.useCase, summary: entry.actor, "x-handler": "apps/gateway/src/gateway/protocol-adapter.ts", "x-authority": entry.authority, "x-write-upper-bound": entry.writes, "x-side-effects": entry.sideEffects };
    operations[entry.id] = { action: "receive", channel: { $ref: "#/channels/device" }, messages: [{ $ref: `#/channels/device/messages/${entry.entry}` }], summary: entry.useCase };
  }
  const output: Record<string, string | undefined> = {
    hello: undefined, "pairing.required": undefined, "pairing.approved": undefined, "auth.ok": undefined, sync: undefined,
    "activity.created": undefined, "activity.updated": undefined, "activity.delivery.updated": undefined, "reply.accepted": undefined,
    "quota.sync": undefined, "quota.updated": undefined, "notification.policy.changed": undefined, "assistant.status": undefined,
    "assistant.reply": "assistant/reply", "assistant.action_result": "assistant/action-result", "audio.accepted": undefined, "audio.result": "audio/result", "presentation.speech": "presentation/speech", pong: undefined, error: undefined,
  };
  for (const [name, schema] of Object.entries(output)) {
    const key = `out.${name}`;
    messages[key] = { name, ...(schema ? { payload: { schemaFormat: "application/schema+json;version=draft-2020-12", schema: reference(schema) } } : {}), "x-contract-boundary": schema ? "canonical JSON Schema" : "negotiated runtime envelope; see Gateway projection/session tests" };
    operations[key] = { action: "send", channel: { $ref: "#/channels/device" }, messages: [{ $ref: `#/channels/device/messages/${key}` }] };
  }
  const asyncapi: Json = { asyncapi: "3.0.0", info: { title: "Anyvia Gateway WebSocket operation index", version: "0.1.0-local.1", description: "Gateway perspective: receive is device-to-Gateway. Pairing is unprivileged; auth/scopes/grants and session generation are enforced per message. Binary audio is encoded in bounded JSON audio.chunk messages. Payload absence means envelope validation is documented in runtime tests, not an unrestricted payload contract." },
    defaultContentType: "application/json", channels: { device: { address: "/ws", messages } }, operations,
    "x-negotiation": { versions: ["1.0.0", "1.1.0"], timeoutMs: 10000, consumption: "explicit /ws?consumption=1 offer", deviceTLS: "device-ingress.ts restricts message types before application dispatch" },
    "x-specification": "https://www.asyncapi.com/docs/reference/specification/v3.0.0" };
  const schemas = files(join(root, "protocol/docs/contracts")).filter(file => file.endsWith(".schema.json")).map(file => {
    const bytes = readFileSync(file), schema = JSON.parse(bytes.toString()) as { $id: string };
    const path = relative(join(root, "protocol/docs/contracts"), file).replaceAll("\\", "/");
    if (bytes.includes(13)) throw new Error(`Canonical schema must use LF line endings before byte hashing: ${path}`);
    return { id: schema.$id, schema: `../contracts/${path}`, sha256: createHash("sha256").update(bytes).digest("hex"),
      ...contractLinks(root, path), validatorRegistry: "protocol/src/schema-runtime.ts", nodeEntry: "@anyvia/contracts", browserEntry: "@anyvia/contracts/browser",
      httpOperations: http.filter(entry => `${responseContract(entry)}.schema.json` === path).map(entry => entry.id),
      websocketMessages: Object.entries(output).filter(([, value]) => `${value}.schema.json` === path).map(([name]) => name) };
  });
  return { "openapi.json": openapi, "asyncapi.json": asyncapi, "contract-index.json": { schemaVersion: 1, generated: true, scope: "Canonical schema IDs, byte hashes, validator registry, fixture and consumer source map, and direct operation payload references. Source mapping is not a test execution claim; empty operation references do not mean the schema is unused.", schemas } };
}

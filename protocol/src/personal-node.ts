/** Personal-node v1. Independent of legacy Activity/QueryGrant authority. */
export interface PersonalLocalUnlockStatus {
  provider: "windows-dpapi" | "macos-data-protection" | null;
  availability: "available" | "unavailable";
  enabled: boolean;
  revision: number;
  nodeId: string | null;
  location: "gateway-node";
  requiresExplicitAction: true;
  materialRetained: boolean;
  retentionState: "none" | "retained" | "unknown";
  retainedMaterialCount: number | null;
}

export type PersonalRecordKind = "fact" | "preference" | "direction" | "observation" | "context" | "case_requirement";
export type PersonalRecordState = "confirmed" | "candidate" | "conflicted" | "deleted";
export interface PersonalSource {
  namespace: string;
  eventId: string;
  revision: number;
  actor: "owner" | "external_agent" | "representative" | "model";
  derivedFrom: string[];
}
export interface PersonalRecordInput {
  spaceId: string;
  kind: PersonalRecordKind;
  semanticKey: string;
  text: string;
  source: PersonalSource;
  purposes: string[];
  validUntil: number | null;
  caseId: string | null;
}
export interface PersonalRecord extends PersonalRecordInput {
  id: string;
  revision: number;
  state: PersonalRecordState;
  createdAt: number;
  updatedAt: number;
}
export interface PersonalSpace { id: string; name: string; revision: number }
export interface PersonalRecordHistoryEntry {
  revision: number;
  recordedAt: number;
  evidenceKind: "observed_write" | "migrated_snapshot";
}
export interface PersonalRecordHistory {
  spaceId: string;
  recordId: string;
  currentRevision: number;
  highestRevision: number;
  historyStartRevision: number;
  earlierVersionsUnavailable: boolean;
  entries: PersonalRecordHistoryEntry[];
  nextCursor: string | null;
}
export interface PersonalRecordVersion {
  historical: true;
  record: PersonalRecord;
  recordedAt: number;
  evidenceKind: PersonalRecordHistoryEntry["evidenceKind"];
}
export interface PersonalRecordSearchInput {
  spaceId: string;
  query?: string;
  limit?: number;
  cursor?: string;
  includeInactive?: boolean;
}
export interface PersonalRecordSearchSnapshot {
  nodeId: string;
  vaultGeneration: number;
  restrictionSequence: number;
  changeSequence: number;
}
export type PersonalRecordSearchResult = {
  state: "ready";
  spaceId: string;
  records: PersonalRecord[];
  nextCursor: string | null;
  snapshot: PersonalRecordSearchSnapshot;
} | {
  state: "not_ready";
  spaceId: string;
  reason: "building" | "budget_limited" | "stale" | "failed";
  progress: { indexed: number; total: number } | null;
};
export interface PersonalVaultStatus {
  initialized: boolean;
  state: "locked" | "unlocking" | "unlocked" | "locking";
  nodeId: string | null;
  /** Stable node-local subject, never derived from the current Owner credential. */
  ownerId: string | null;
  authorityEpoch: number;
  vaultGeneration: number;
  restrictionSequence: number;
  restoreQuarantined: boolean;
}
export type PersonalDispatchState = "pending" | "admitted" | "acknowledged" | "unknown" | "cancelled" | "failed";
export interface PersonalDispatchBinding {
  hostId: string;
  connectionId: string;
  sessionId: string;
  nativeRequestId: string | null;
  parameterDigest: string;
  grantId: string;
  grantRevision: number;
  recordRevisions: Record<string, number>;
  authorityEpoch: number;
  vaultGeneration: number;
  restrictionSequence: number;
  expiresAt: number;
}

export interface PersonalImportInput {
  format: "text" | "markdown" | "anyvia-json";
  content: string;
  spaceId: string;
  purposes: string[];
  /** Required for plain text/Markdown. Stable user-selected identity, never a per-click UUID. */
  source?: { namespace: string; eventId: string; revision: number };
  semanticKey?: string;
}
export interface PersonalImportBinding {
  digest: string;
  nodeId: string;
  vaultGeneration: number;
  authorityEpoch: number;
  restrictionSequence: number;
}
export interface PersonalImportEntry {
  index: number;
  outcome: "candidate" | "conflicted" | "duplicate" | "expired_skipped" | "rejected";
  recordId: string | null;
  reason: "requires_confirmation" | "conflict" | "same_source" | "expired" | "source_changed" | "source_rejected" | "dependency_unavailable" | "storage_error";
}
export interface PersonalImportReport {
  state: "preview" | "committed" | "rejected";
  binding: PersonalImportBinding;
  entries: PersonalImportEntry[];
  total: number;
  created: number;
  duplicates: number;
  conflicts: number;
  expiredSkipped: number;
  authorityRestored: false;
}

/** Original files are encrypted independently; saving does not parse or disclose them. */
export interface PersonalAttachment {
  id: string;
  spaceId: string;
  revision: number;
  fileName: string;
  mimeType: string;
  byteLength: number;
  sha256: string | null;
  createdAt: number;
  state: "pending" | "ready";
}
export interface PersonalAttachmentInput {
  spaceId: string;
  fileName: string;
  mimeType: string;
  byteLength: number;
  uploadId: string;
}
export interface PersonalAttachmentList {
  attachments: PersonalAttachment[];
  nextCursor: string | null;
}
export interface PersonalAttachmentDeletion {
  deleted: true;
  storageDisposition: "removed" | "retained_by_pin" | "retained_for_safety";
  externalRetention: "not_erased";
}

export interface PersonalAttachmentLinks {
  attachmentId: string;
  attachmentRevision: number;
  links: Array<{
    recordId: string;
    recordRevision: number;
    semanticKey: string;
    kind: PersonalRecordKind;
    state: PersonalRecordState;
  }>;
  nextCursor: string | null;
}

export type PersonalCaseState = "open" | "active" | "waiting" | "paused" | "closed" | "abandoned";
export interface PersonalWriteBoundary {
  nodeId: string;
  authorityEpoch: number;
  vaultGeneration: number;
  restrictionSequence: number;
}
export interface PersonalCase {
  id: string; spaceId: string; revision: number; state: PersonalCaseState; controlGeneration: number; hardConstraintsRevision: number;
  originOwner: { kind: "anyvia"; nodeId: string }; communicationHost: PersonalCommunicationHost;
  hostRevision?:number;
  hostHandoff?:{target:PersonalCommunicationHost;reason:string;status:"pending_reconciliation"|"ready_to_confirm"}|null;
  rawStatement: string; interpretation: { text: string; status: "candidate" } | null;
  expectations: string[]; hardConstraints: string[];
  latestAmendment: { revision: number; text: string } | null;
  lastControlReason: string | null;
  remote: { state: "unknown"; nativeRef: null }; executionConnected: false;
  createdAt: number; updatedAt: number;
}
export type PersonalCaseInput = { clientId: string; spaceId: string; rawStatement: string; interpretation?: string; expectations: string[]; hardConstraints: string[] };

export interface PersonalCaseList { cases: PersonalCase[]; nextCursor: string | null }
export interface PersonalCaseHistory { caseId: string; highestRevision: number; entries: Array<{revision:number;recordedAt:number}>; nextCursor:string|null }
export interface PersonalCaseVersion { historical:true; case:PersonalCase }
export interface PersonalCaseDeletion { deleted:true; remoteState:"unknown"; externalRetention:"not_erased" }
export interface PersonalCaseGrantBinding { caseId:string;spaceId:string;controlGeneration:number;hardConstraintsRevision:number }

// Protocol additions draft; no external/native authority inferred from these Owner facts.
export type PersonalObligationState="waiting_other"|"waiting_acceptance"|"resolved"|"deferred"|"abandoned"|"disputed";
export interface PersonalObligation {
 id:string;caseId:string;spaceId:string;revision:number;kind:"question"|"promise"|"acceptance"|"external_wait";
 source:{kind:"owner_report";eventId:string;revision:number;text:string;verification:"unverified"};
 responsible:{kind:"owner"|"external";label:string};state:PersonalObligationState;statement:string;
 dueAt:number|null;attention:{readAt:number|null;laterUntil:number|null};
 resolution:{actor:"owner";kind:"owner_judgement";text:string;sourceRevision:number;at:number}|null;
 createdAt:number;updatedAt:number;
}
export interface PersonalMandateRevision {
 id:string;caseId:string;spaceId:string;revision:number;state:"draft"|"active"|"suspended"|"revoked"|"expired";
 rawStatement:string;interpretation:{status:"candidate";text:string}|null;
 actions:Array<{kind:"answer_confirmed"|"choose_within_mandate"|"ask_followup"|"query_status";targetHost:string;targetSession:string;effectDigest:string}>;
 maxActions:number;maxFollowups:number;maxCostMicros:number;deadline:number;cooldownMs:number;maxWorkUnits:number;
 processorReadGrantIds:string[];recipientDisclosureGrantIds:string[];dispatchGrantIds:string[];
 controlGeneration:number;hardConstraintsRevision:number;hostRevision:number;
 grantedBy:"owner"|null;executionReady:false;executionBlock:"deterministic_compiler_not_connected";
}
// Explicit Owner acceptance of each unresolved deferred/abandoned version. No implicit read/later clearance.
export interface PersonalCaseConclusionInput {caseId:string;spaceId:string;revision:number;reason:string;acceptanceText:string;obligationSequence:number;acceptedExceptions:Array<{obligationId:string;revision:number}>}

export interface PersonalObligationList {caseId:string;spaceId:string;sequence:number;obligations:PersonalObligation[];nextCursor:string|null}

export interface PersonalObligationHistory {id:string;caseId:string;spaceId:string;currentRevision:number;entries:Array<{revision:number;recordedAt:number}>;nextCursor:string|null}
export interface PersonalObligationVersion {historical:true;obligation:PersonalObligation}

export interface PersonalClosureWitness {id:string;caseId:string;spaceId:string;caseRevision:number;obligationSequence:number;expiresAt:number;checked:number;batches:number}

export type PersonalObligationInput={clientId:string;caseId:string;spaceId:string;caseRevision:number;kind:PersonalObligation["kind"];statement:string;sourceText:string;responsible:PersonalObligation["responsible"];dueAt:number|null};

export type PersonalCommunicationHost="owner"|{kind:"source";registrationId:string;sourcePrincipal:string;registryRevision:number};

// Bounded Owner Mandate DTOs. Native compiler facts remain server-only.
export type PersonalMandateActionKind="answer_confirmed"|"choose_within_mandate"|"ask_followup"|"query_status";
export interface PersonalMandateAction {id:string;kind:PersonalMandateActionKind;purpose:string;compiledActionRef:string;maxCostMicros:number;workUnits:number}
export interface PersonalMandateProposal {clientId:string;caseId:string;spaceId:string;caseRevision:number;rawStatement:string;interpretation:string|null;trigger:string;actions:PersonalMandateAction[];processorReadGrantIds:string[];recipientDisclosureGrantIds:string[];maxActions:number;maxFollowups:number;maxCostMicros:number;maxWorkUnits:number;deadline:number;cooldownMs:number}
export interface PersonalMandate {activationDigest?:string;id:string;caseId:string;spaceId:string;revision:number;state:"draft"|"active"|"suspended"|"revoked"|"expired";createdBy:"owner"|"candidate";grantedBy:"owner"|null;proposal:PersonalMandateProposal;controlGeneration:number;hardConstraintsRevision:number;hostRevision:number;authorityEpoch:number;vaultGeneration:number;restrictionSequence:number;createdAt:number;updatedAt:number}
export interface PersonalMandateBinding {mandateId:string;mandateRevision:number;actionId:string}
export interface PersonalMandateBudget {actionsReserved:number;actionsSettled:number;followupsReserved:number;followupsSettled:number;costReservedMicros:number;costSettledMicros:number;workReserved:number;workSettled:number;lastAdmissionAt:number|null}

export interface PersonalMandateList {spaceId:string;caseId:string;mandates:PersonalMandate[];nextCursor:string|null}
export interface PersonalMandateHistory {spaceId:string;caseId:string;id:string;currentRevision:number;entries:Array<{revision:number}>;nextCursor:string|null}
export interface PersonalMandateVersion {historical:true;mandate:PersonalMandate}

// Native HumanRequest wire identity and Owner decision snapshots.
export type CodexNativeHumanMethod = "item/commandExecution/requestApproval"|"item/fileChange/requestApproval"|"item/tool/requestUserInput";
export type NativeHumanMethod = CodexNativeHumanMethod|"session/request_permission"|"can_use_tool"|"permission.v2.asked"|"question.v2.asked"|"exec.approval.requested";
export interface CodexNativeHumanRef {protocol?:"codex-app-server";instanceEpoch:string;requestId:string|number;threadId:string;turnId:string;itemId:string;revision:number}
export interface AcpNativeHumanRef {protocol:"acp-v1";instanceEpoch:string;requestId:string|number;sessionId:string;toolCallId:string;revision:number;local:{invocationId:string;requestOrdinal:number}}
export interface ClaudeNativeHumanRef {protocol:"claude-agent-sdk";instanceEpoch:string;requestId:string;sessionId:string;toolUseId:string;revision:number;local:{invocationId:string}}
export interface OpenCodeNativeHumanRef {protocol:"opencode-server";instanceEpoch:string;sessionId:string;requestId:string;kind:"permission"|"question";revision:number}
export interface OpenClawNativeHumanRef {protocol:"openclaw-gateway";instanceEpoch:string;bootId:string;socketConnectionId:string;deviceId:string;sessionKey:string;nativeSessionId:string|null;runId:string;requestId:string;revision:number}
export type NativeHumanRef = CodexNativeHumanRef|AcpNativeHumanRef|ClaudeNativeHumanRef|OpenCodeNativeHumanRef|OpenClawNativeHumanRef;
export interface NativeHumanRequest {ref:NativeHumanRef;method:NativeHumanMethod;params:Record<string,unknown>;item:Record<string,unknown>|null;contextComplete:boolean;state:"pending"|"sent"|"cleared"|"unknown";outcome:"unknown"|"completed"|"failed"|"declined";sequence:number;observedAt:number}
export interface NativeHumanSnapshot {instanceEpoch:string;sequence:number;coverage:"connection_only";requests:NativeHumanRequest[]}

export interface PersonalHumanRequest {
 id:string;ownerId:string;sourceRegistrationId:string;spaceId:string;caseId:string;revision:number;native:NativeHumanRequest;
 localDecision:{id:string;actor:"owner"|"representative"|"policy";presentationId:string;presentationRevision:number;response:unknown;consumption:"not_confirmed"|"confirmed_by_source"}|null;
 attention:{read:boolean;later:boolean};
 attempts:Array<{dispatchId:string;state:"pending"|"admitted"|"unknown"|"acknowledged"|"cancelled"}>;
 remoteState:{state:"pending"|"resolved"|"unknown";origin:"native";result:"unknown"|"completed"|"failed"|"declined"};
 createdAt:number;updatedAt:number;expiresAt:number;expiryOrigin:"source"|"local_cap";
}
export interface PersonalDecisionPresentation {id:string;requestId:string;requestRevision:number;nativeRef:NativeHumanRef;ownerId:string;spaceId:string;caseId:string;caseRevision:number;controlGeneration:number;hardConstraintsRevision:number;body:NativeHumanRequest;renderVersion:"native-structured-v1";createdAt:number;expiresAt:number}
export interface PersonalDecisionChallenge {id:string;presentationId:string;requestId:string;requestRevision:number;expiresAt:number;expected:PersonalWriteBoundary;sessionId:string;installationId:string;ownerId:string;consumed:boolean}

export interface PersonalHumanRequestList {caseId:string;spaceId:string;requests:PersonalHumanRequest[];nextCursor:string|null}
export interface PersonalHumanRequestHistory {id:string;caseId:string;spaceId:string;currentRevision:number;entries:Array<{revision:number}>;nextCursor:string|null}
export interface PersonalHumanRequestVersion {historical:true;request:PersonalHumanRequest}
export interface PersonalHumanPresentationResult {presentation:PersonalDecisionPresentation;challenge:{id:string;expiresAt:number}}

export interface PersonalMandateEffectPresentation {operation:string;target:string;recipient:string;parameters:Record<string,string|number|boolean|null>}
export interface PersonalMandateActivationTarget extends PersonalWriteBoundary {kind:"mandate_activation";id:string;ownerId:string;sessionId:string;installationId:string;sessionRevision:number;spaceId:string;caseId:string;mandateId:string;mandateRevision:number;controlGeneration:number;hardConstraintsRevision:number;hostRevision:number;effectDigest:string;presentationDigest:string;expiresAt:number}
export interface PersonalMandateActivationPreview {state:"requires_operation_authentication";target:PersonalMandateActivationTarget;presentation:{mandateId:string;revision:number;proposal:PersonalMandateProposal;hardConstraints:string[];effects:Array<{actionId:string;privacy:PersonalMandateDataPresentation|null;descriptor:{effectPresentation?:PersonalMandateEffectPresentation;hostId:string;connectionId:string;sessionId:string;nativeRequestId:string|null;purpose:string;parameterDigest:string;effectSchemaDigest:string;compilerVersion:string;processorReadGrantIds:string[];recipientDisclosureGrantIds:string[];recordIds:string[]}}>}}
export interface PersonalMandateBudgetSnapshot {spaceId:string;id:string;revision:number;budget:PersonalMandateBudget}

export interface PersonalMandateDataPrincipal {id:string;revision:number;locality:"local"|"remote";providerId:string;installationId:string;hostKeyId:string;hostId:string;connectionId:string;sessionId:string;audience:string}
export interface PersonalMandateDataPresentation {caseRequirements?:{id:string;revision:number;controlGeneration:number;hardConstraintsRevision:number;values:Partial<Record<"expectations"|"hardConstraints"|"currentStatement",string|string[]>>};contextId:string;digest:string;processingPurpose:string;recordRevisions:Record<string,number>;fields:Array<"text"|"kind"|"semanticKey"|"validUntil">;expiresAt:number;byteLength:number;processor:{grantId:string;grantRevision:number;principal:PersonalMandateDataPrincipal};recipient:{grantId:string;grantRevision:number;principal:PersonalMandateDataPrincipal}}
// Append to protocol/src/personal-node.ts after the frozen HumanRequest increment.
export interface PersonalDecisionAuthenticator {id:string;label:string;deviceType:"singleDevice"|"multiDevice";backedUp:boolean;createdAt:number;integrationEligible:boolean}
export type PersonalDecisionAuthStatus={available:false;reason:"node_not_configured"}|{available:true;origin:string;rpId:string;verification:"webauthn_uv";hardwareAttestation:false;credentials:PersonalDecisionAuthenticator[]};
export interface PersonalHumanResponseDraft {caseId:string;requestId:string;spaceId:string;revision:number;requestRevision:number;nativeRef:PersonalHumanRequest["native"]["ref"];answers:Record<string,string[]>;updatedAt:number}
export interface PersonalHumanDraftResult {draft:PersonalHumanResponseDraft|null}
export type PersonalHumanSourceSession = {protocol?:"codex-app-server";threadId:string}|{protocol:"acp-v1";nativeSessionId:string}|{protocol:"claude-agent-sdk";nativeSessionId:string}|{protocol:"opencode-server";nativeSessionId:string}|{protocol:"openclaw-gateway";nativeSessionKey:string};
export interface PersonalHumanSources {targets:Array<{projectId:string;sessionId:string;projectName:string;title:string}&PersonalHumanSourceSession>;targetNextCursor:string|null;bindings:Array<{id:string;projectId:string;active:boolean}&PersonalHumanSourceSession>;bindingsNextCursor:string|null}
export interface PersonalDecisionSessionResult {expiresAt:number;stepUpAvailable:boolean}
export interface PersonalDecisionProof {proofRef:string}

export interface PersonalKeyRotationStatus {
 jobId:string;nodeId:string;ownerId:string;phase:"prepare"|"rewrap"|"verify"|"activate"|"retire"|"complete"|"aborted";revision:number;
 objectsStaged:number;objectsVerified:number;oldKeyId:string;newKeyId:string;maintenance:boolean;legacySuppressionRetention:boolean;errorCode:string|null;
 readyToActivate:boolean;readyToFinish:boolean;filesStaged:number;filesVerified:number;objectsCompacted:number;retainedManagedBlobs:number;cancelRequested:boolean;repairActive:boolean;repairFramesDone:number;repairFramesTotal:number;
}
export interface PersonalKeyRotationResponse {rotation:PersonalKeyRotationStatus|null}

export type PersonalDataField="text"|"kind"|"semanticKey"|"validUntil";
export type PersonalDataGrantKind="processor_read"|"recipient_disclosure";
/** Independent original-authority rights. Legacy disclosures confer none. */
export type PersonalIntegrationDataUse="query"|"read"|"host_transfer"|"model_send"|"capture"|"review"|"apply"|"forget";
export interface PersonalDataPrincipal {id:string;revision:number;locality:"local"|"remote";providerId:string;installationId:string;hostKeyId:string;hostId:string;connectionId:string;sessionId:string;audience:string}
export interface PersonalDataAttachmentSubject {id:string;revision:number;sha256:string;byteLength:number;mimeType:"image/jpeg"|"image/png"|"audio/wav"}
export interface PersonalDataGrantInput {integrationUse?:PersonalIntegrationDataUse;attachmentSubjects?:PersonalDataAttachmentSubject[];caseRequirements?:PersonalDataCaseSubject;clientId:string;kind:PersonalDataGrantKind;spaceId:string;caseId:string|null;principalId:string;processingPurpose:string;recordRevisions:Record<string,number>;fields:PersonalDataField[];expiresAt:number;maxUses:number;maxBytes:number}
export interface PersonalDataGrant extends PersonalDataGrantInput {id:string;revision:number;state:"active"|"revoked";ownerId:string;principal:PersonalDataPrincipal;expected:PersonalWriteBoundary;createdAt:number}
export interface PersonalDataGrantList {spaceId:string;kind:PersonalDataGrantKind;grants:Array<{grant:PersonalDataGrant;availability:"revoked"|"quarantined"|"expired"|"boundary_changed"|"within_saved_boundary"}>;nextCursor:string|null}
export interface PersonalDataBudget {spaceId:string;id:string;grantRevision:number;maxUses:number;maxBytes:number;uses_reserved:number;bytes_reserved:number;uses_consumed:number;bytes_consumed:number}
export interface PersonalDataHistory {spaceId:string;id:string;currentRevision:number;firstAvailableRevision:number;earlierHistoryUnavailable:boolean;entries:Array<{revision:number}>;nextCursor:string|null}
export interface PersonalDataGrantVersion {historical:true;grant:PersonalDataGrant}
export interface PersonalDataPrincipals {principals:PersonalDataPrincipal[];nextAfter:string|null;otherPrincipals:"requires_trusted_registration";externalDelivery:"not_attested"}
export interface PersonalDataContextReceipt {id:string;digest:string;byteLength:number;recordCount:number;expiresAt:number;disclosure:"not_sent"|"queued"|"unknown"|"handed_to_host";recipientReports?:Array<{id:string;report:"received"|"used";principalId:string;observedAt:number;evidence:"authenticated_principal_report"}>}
export type PersonalDataContextView={id:string;spaceId:string;state:"erased";disclosure:PersonalDataContextReceipt["disclosure"]}|{id:string;spaceId:string;state:"retained"|"quarantined";receipt:PersonalDataContextReceipt;scope:{integrationUse?:PersonalIntegrationDataUse;attachmentSubjects?:PersonalDataAttachmentSubject[];requirementsPresentation?:{id:string;revision:number;controlGeneration:number;hardConstraintsRevision:number;values:Partial<Record<"expectations"|"hardConstraints"|"currentStatement",string|string[]>>};caseRequirements?:PersonalDataCaseSubject;caseId:string;processingPurpose:string;recordRevisions:Record<string,number>;fields:PersonalDataField[];processorGrantId:string;disclosureGrantId:string;recipient:PersonalDataPrincipal}};
export interface PersonalDataContextList {spaceId:string;contexts:PersonalDataContextView[];nextCursor:string|null}

export interface PersonalDataRecordOption {id:string;revision:number;kind:PersonalRecord["kind"];semanticKey:string;purposes:string[];caseId:string|null;validUntil:number|null}
export type PersonalDataRecordOptions={state:"ready";spaceId:string;records:PersonalDataRecordOption[];nextCursor:string|null}|{state:"not_ready";spaceId:string;reason:"building"|"budget_limited"|"stale"|"failed"};

export interface PersonalMcpInstallation {id:string;clientId:string;revision:number;ownerId:string;nodeId:string;state:"active"|"revoked";providerEvidence:"owner_registered_unverified";createdAt:number;label:string;providerId:string;redirectUris:string[];clientType:"public"|"confidential"}
export interface PersonalMcpInstallationList {installations:Array<PersonalMcpInstallation&{quarantined:boolean}>;nextAfter:string|null}
export interface PersonalMcpRegistration {installation:PersonalMcpInstallation;clientSecret?:string}
export interface PersonalMcpFamily {id:string;installationId:string;principal:PersonalDataPrincipal;state:"active"|"revoked";expiresAt:number;resource:string;scope:string;available:boolean;quarantined:boolean}
export interface PersonalMcpFamilies {families:PersonalMcpFamily[];nextAfter:string|null}
export interface PersonalMcpAuthorizationRequest {id:string;revision:number;state:"pending"|"approved"|"denied"|"used";expiresAt:number;resource:string;issuer:string;scope:string;maxFamilyLifetimeSeconds:number;redirectUri:string;installation:PersonalMcpInstallation}
export interface PersonalMcpAuthorizationResult {redirect:string}
export interface PersonalNativeStatusCompilation {id:string;caseId:string;spaceId:string;expiresAt:number;action:{id:string;kind:"query_status";purpose:string;compiledActionRef:string;maxCostMicros:0;workUnits:1};effectPresentation:PersonalMandateEffectPresentation}
export interface PersonalNativeStatusReceipt {dispatchId:string;sourceRegistrationId:string;instanceEpoch:string;threadId:string;operation:"thread/read";status:"notLoaded"|"idle"|"active"|"systemError";observedAt:number;executionOutcome:"not_reported"}
export interface PersonalNativeStatusResult {id:string;caseId:string;spaceId:string;dispatch:{id:string;state:PersonalDispatchState;revision:number};receipt:PersonalNativeStatusReceipt|null;executionOutcome:"not_reported"}

export interface PersonalCandidatePermissionInput {clientId:string;spaceId:string;caseId:string|null;principalId:string;purpose:string;allowedKinds:PersonalRecordKind[];semanticKeys:string[];expiresAt:number;maxCalls:number;maxBytes:number;source:{mode:"independent"}|{mode:"derived";contextId:string;payloadDigest:string}}
export interface PersonalCandidatePermission extends PersonalCandidatePermissionInput {id:string;revision:number;state:"active"|"revoked";principal:PersonalDataPrincipal;expected:PersonalWriteBoundary;recordRevisions:Record<string,number>;caseControlGeneration:number|null;caseRevision:number|null;calls:number;bytes:number;createdAt:number}
export interface PersonalCandidatePermissionList {spaceId:string;grants:Array<{grant:PersonalCandidatePermission;quarantined:boolean}>;nextCursor:string|null}

export interface PersonalDataCaseSubject {revision:number;fields:Array<"expectations"|"hardConstraints"|"currentStatement">}

export type PersonalClaudeInvocationResult={kind:"prepared";connectionId:string;instanceEpoch:string;nativeSessionId:null;execution:"not_performed"}|{kind:"preview";id:string;caseId:string;connectionId:string;prompt:string;previewDigest:string;expiresAt:number;modelTarget:PersonalOpenCodeModelTarget|null}|{kind:"delivery";id:string;state:"pending"|"admitted"|"unknown"|"cancelled"|"reconciled";execution:"unknown"}|{kind:"detail";id:string;caseId:string;state:"preview"|"queued";quarantined:boolean;observation:{state:"local_started"|"terminal"|"unknown";stopReason:string|null;remoteAcceptance:"unknown"}|null;output:{text:string;truncated:boolean;sha256:string;nativeSessionId:string}|null;dispatch:{id:string;state:string;revision:number}|null};

export type PersonalOpenCodeInvocationResult=PersonalInvocationList|{kind:"prepared";connectionId:string;instanceEpoch:string;nativeSessionId:null;execution:"not_performed"}|{kind:"preview";id:string;caseId:string;connectionId:string;prompt:string;previewDigest:string;expiresAt:number;modelTarget:PersonalOpenCodeModelTarget|null}|{kind:"delivery";id:string;state:"pending"|"admitted"|"unknown"|"cancelled"|"reconciled";execution:"unknown"}|{kind:"detail";id:string;caseId:string;prompt:string;state:"preview"|"queued";quarantined:boolean;observation:{state:"native_admitted"|"unknown";sessionId:string|null;messageId:string|null;admittedSeq:number|null;execution:"unknown"}|null;cancellation:{state:"requested"|"source_accepted"|"unknown";requestedAt:number}|null}|{kind:"history";invocationId:string;highestCursor:number;entries:Array<Record<string,unknown>>;nextCursor:string|null;coverage:"durable_session_only";humanCoverage:"connection_only"}|{kind:"history_refreshed";cursor:number;hasMore:boolean;received:number}|{kind:"cancellation";id:string;state:"requested"|"source_accepted"|"unknown";requestedAt:number;execution:"unknown"};

export interface PersonalOpenCodeModelTarget {
  kind:'anthropic_messages_v1';
  providerId:'anthropic';
  modelId:'claude-haiku-4-5-20251001';
  variant:'default';
  origin:'https://api.anthropic.com';
  path:'/v1/messages';
  recipientId:string;
  credentialReferenceDigest:string;
  accountEvidence:'not_verified';
  billing:{kind:'api_usd';priceVersion:string;expiresAt:number;maxRequests:1;maxInputTokens:200000;maxOutputTokens:number;maxCostMicros:number};
}

export interface PersonalOpenClawModelTarget {provider:string;model:string;runtimeId:string;recipientOrigin:string;requestPath:string;recipientDigest:string;maxCostMicros:number;costUnit:string;expiresAt:number}

/** Native observed pages are partial source facts, never a global replay cursor. */
export interface PersonalOpenClawHistoryPage {sessionKey:string;sessionId:string;agentId:string;messages:unknown[];hasMore:boolean;nextOffset:number|null;totalMessages:number;headDigest:string;coverage:"observed_page";execution:"unknown"}
export interface PersonalOpenClawObservation {sessionId:string|null;runId:string|null;admission:"unknown"|"native_started";execution:"unknown"}
export interface PersonalOpenClawProjection {source:{bootId:string;connectionId:string;deviceId:string;sessionKey:string;sessionId:string;agentId:string;runId:string};lastSequence:number|null;lastDigest:string|null;coverage:"live_only"|"gap";state:"unknown"|"active"|"output_final"|"output_yielded"|"aborted"|"error";execution:"unknown";event:Record<string,unknown>|null}
export type PersonalOpenClawInvocationResult = PersonalInvocationList
 | {kind:"prepared";connectionId:string;instanceEpoch:string;nativeSessionId:null;execution:"not_performed"}
 | {kind:"preview";id:string;caseId:string;connectionId:string;prompt:string;previewDigest:string;expiresAt:number;modelTarget:PersonalOpenClawModelTarget;maxRequests:1}
 | {kind:"delivery";id:string;state:"pending"|"admitted"|"unknown"|"cancelled"|"acknowledged"|"failed";execution:"unknown"}
 | {kind:"detail";id:string;caseId:string;prompt:string;state:"preview"|"queued";quarantined:boolean;observation:PersonalOpenClawObservation|null;cancellation:{state:"requested"|"source_accepted"|"not_active"|"unknown";requestedAt:number}|null;projection:PersonalOpenClawProjection|null;dispatch:{id:string;state:"pending"|"admitted"|"unknown"|"cancelled"|"acknowledged"|"failed";revision:number}|null;modelTarget:PersonalOpenClawModelTarget}
 | {kind:"history";entries:Array<{invocationId:string;caseId:string;spaceId:string;seq:number;offset:number;page:PersonalOpenClawHistoryPage}>;nextCursor:string|null;coverage:"observed_pages_only"}
 | {kind:"history_refreshed";sequence:number;page:PersonalOpenClawHistoryPage}
 | {kind:"cancellation";id:string;state:"requested"|"source_accepted"|"not_active"|"unknown";requestedAt:number;execution:"unknown"};

export interface PersonalInvocationList {kind:"list";invocations:Array<{id:string;caseId:string;prompt:string;state:"preview"|"queued";quarantined:boolean}>;nextCursor:string|null}

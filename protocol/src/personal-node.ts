/** Personal-node v1. Independent of legacy Activity/QueryGrant authority. */
export interface PersonalLocalUnlockStatus {
  provider: "windows-dpapi" | null;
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
  originOwner: { kind: "anyvia"; nodeId: string }; communicationHost: "owner";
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

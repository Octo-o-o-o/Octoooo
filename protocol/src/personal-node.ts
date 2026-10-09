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

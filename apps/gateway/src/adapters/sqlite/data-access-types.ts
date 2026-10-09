import type { PersonalWriteBoundary } from "@anyvia/contracts/types";
export type PersonalDataField = "text" | "kind" | "semanticKey" | "validUntil";
export type PersonalDataGrantKind = "processor_read" | "recipient_disclosure";
/** Resolved from trusted installation/connector identity registry, not from a transport's JSON body. */
export interface DataPrincipal {
  id: string; revision: number; locality: "local" | "remote";
  providerId: string; installationId: string; hostKeyId: string;
  hostId: string; connectionId: string; sessionId: string; audience: string;
}
export interface DataPrincipalRegistry { resolve(id: string): DataPrincipal }
export interface DataGrantInput {
  clientId: string; kind: PersonalDataGrantKind; spaceId: string; caseId: string | null;
  principalId: string; processingPurpose: string; recordRevisions: Record<string, number>;
  fields: PersonalDataField[]; expiresAt: number; maxUses: number; maxBytes: number;
}
export interface DataGrant extends DataGrantInput {
  id: string; revision: number; state: "active" | "revoked"; ownerId: string;
  principal: DataPrincipal; expected: PersonalWriteBoundary; createdAt: number;
}
export interface DataCompileInput {
  clientId: string; spaceId: string; caseId: string; processorGrantId: string;
  disclosureGrantId: string; recipientId: string; processingPurpose: string;
  recordRevisions: Record<string, number>; fields: PersonalDataField[];
  expiresAt: number; maxBytes: number;
}
export interface DataCompiledContext {
  id: string; spaceId: string; caseId: string; processorGrantId: string; disclosureGrantId: string;
  controlGeneration: number; hardConstraintsRevision: number;
  processorGrantRevision: number; disclosureGrantRevision: number; recipient: DataPrincipal;
  processingPurpose: string; recordRevisions: Record<string, number>; fields: PersonalDataField[];
  expected: PersonalWriteBoundary; expiresAt: number; byteLength: number; digest: string;
  payload: { version: 1; purpose: string; records: Array<{ id: string; revision: number; values: Partial<Record<PersonalDataField, string | number | null>> }> };
}
export interface DataContextReceipt { id: string; digest: string; byteLength: number; recordCount: number; expiresAt: number; disclosure: "not_sent" | "queued" | "unknown" | "handed_to_host" }
export interface DataDispatchBinding { contextId: string }

export type {PersonalMandateDataPresentation as MandateDataPresentation} from "@anyvia/contracts/types";

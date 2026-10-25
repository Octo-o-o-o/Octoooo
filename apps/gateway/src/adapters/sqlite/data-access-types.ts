import type {DataAttachmentSubject} from "../../modules/shared/personal-data-media.js";
import type { PersonalIntegrationDataUse, PersonalWriteBoundary } from "@anyvia/contracts/types";
export type PersonalDataField = "text" | "kind" | "semanticKey" | "validUntil";
export type PersonalDataGrantKind = "processor_read" | "recipient_disclosure";
/** Explicit original-authority rights. A legacy disclosure grant has none of
 * these rights; a receiver or packet flag cannot add them. */
export const integrationDataUses=['query','read','host_transfer','model_send','capture','review','apply','forget'] as const;
export type IntegrationDataUse=PersonalIntegrationDataUse;
/** Resolved from trusted installation/connector identity registry, not from a transport's JSON body. */
import type {DataPrincipal} from "../../modules/shared/data-principal.js";
export type {DataPrincipal} from "../../modules/shared/data-principal.js";
export interface DataPrincipalRegistry { resolve(id: string): DataPrincipal; listAvailable?(after?:string,limit?:number):{principals:DataPrincipal[];nextAfter:string|null} }
export interface DataCaseSubject {revision:number;fields:Array<"expectations"|"hardConstraints"|"currentStatement">}
export interface DataGrantInput {
  integrationUse?:IntegrationDataUse;
  attachmentSubjects?:DataAttachmentSubject[];
  caseRequirements?:DataCaseSubject;
  clientId: string; kind: PersonalDataGrantKind; spaceId: string; caseId: string | null;
  principalId: string; processingPurpose: string; recordRevisions: Record<string, number>;
  fields: PersonalDataField[]; expiresAt: number; maxUses: number; maxBytes: number;
}
export interface DataGrant extends DataGrantInput {
  id: string; revision: number; state: "active" | "revoked"; ownerId: string;
  principal: DataPrincipal; expected: PersonalWriteBoundary; createdAt: number;
}
export interface DataCompileInput {
  integrationUse?:IntegrationDataUse;
  attachmentSubjects?:DataAttachmentSubject[];
  caseRequirements?:DataCaseSubject;
  clientId: string; spaceId: string; caseId: string; processorGrantId: string;
  disclosureGrantId: string; recipientId: string; processingPurpose: string;
  recordRevisions: Record<string, number>; fields: PersonalDataField[];
  expiresAt: number; maxBytes: number;
}
export interface DataCompiledContext {
  integrationUse?:IntegrationDataUse;
  attachmentSubjects?:DataAttachmentSubject[];
  caseRequirements?:DataCaseSubject;
  id: string; spaceId: string; caseId: string; processorGrantId: string; disclosureGrantId: string;
  controlGeneration: number; hardConstraintsRevision: number;
  processorGrantRevision: number; disclosureGrantRevision: number; recipient: DataPrincipal;
  processingPurpose: string; recordRevisions: Record<string, number>; fields: PersonalDataField[];
  expected: PersonalWriteBoundary; expiresAt: number; byteLength: number; digest: string;
  payload: { integrationUse?:IntegrationDataUse; attachments?:DataAttachmentSubject[]; effect?:"requirements_transfer_only"; caseRequirements?:{id:string;revision:number;controlGeneration:number;hardConstraintsRevision:number;values:Partial<Record<"expectations"|"hardConstraints"|"currentStatement",string|string[]>>}; version: 1; purpose: string; records: Array<{ id: string; revision: number; values: Partial<Record<PersonalDataField, string | number | null>> }> };
}
export interface DataContextReceipt { id: string; digest: string; byteLength: number; recordCount: number; expiresAt: number; disclosure: "not_sent" | "queued" | "unknown" | "handed_to_host"; recipientReports?:Array<{id:string;report:"received"|"used";principalId:string;observedAt:number;evidence:"authenticated_principal_report"}> }
export interface DataDispatchBinding { contextId: string }

export type {PersonalMandateDataPresentation as MandateDataPresentation} from "@anyvia/contracts/types";

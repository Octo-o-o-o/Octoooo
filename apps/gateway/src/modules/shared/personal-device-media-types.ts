import type {DataPrincipal} from "./data-principal.js";
/** Persisted by Owner permission service. A supplied JSON object is never authority. */
export interface PersonalDeviceMediaPolicy {
  revision: number;
  upload: {mimeTypes: readonly ("image/jpeg" | "image/png" | "audio/wav")[]; maxItems: number; maxItemBytes: number; maxTotalBytes: number};
}
/** Exact post-upload references into the existing DataAccess ledger, not upload authority. */
export interface PersonalDeviceMediaDisclosure {
  processorReadGrantId: string; processorReadGrantRevision: number; recipientDisclosureGrantId: string; recipientDisclosureGrantRevision: number; processor: DataPrincipal; recipient: DataPrincipal; purpose: string; maxCostMicros: number; costUnit: "USD-micro" | "subscription-request" | "prompt-request";
}
/** Describes already normalized bytes; no URL, path, credentials or fetch instruction. */
export interface PersonalDeviceMediaPart {
  kind: "image" | "audio";
  id: string;
  revision: number;
  mimeType: "image/jpeg" | "image/png" | "audio/wav";
  byteLength: number;
  sha256: string;
}
export interface PersonalDeviceMediaManifest {
  version: 1;
  draftId: string;
  draftRevision: number;
  parts: readonly PersonalDeviceMediaPart[];
}
declare const mediaReceipt: unique symbol;
/** Trusted same-database upload service creates this opaque capability after byte/hash validation. */
export interface PersonalDeviceMediaReceipt {readonly [mediaReceipt]: true}

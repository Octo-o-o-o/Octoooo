import { schemaValidatorFor } from "./schema-runtime.js";
export const r6ContractNames = ["source-observation", "source-observation-input", "usage-view", "sync-item", "snapshot-page", "delta-page"] as const;
export type R6ContractName = typeof r6ContractNames[number];
export function validR6Contract(name: R6ContractName, value: unknown): boolean {
  return schemaValidatorFor(`urn:octoooo:schema:${name}:1.2.0`)(value);
}

export function validConsumptionContract(value: unknown): boolean { return schemaValidatorFor("urn:octoooo:schema:consumption-response:1")(value); }

export function validAssistantContract(kind: "reply" | "action-result", value: unknown): boolean { return schemaValidatorFor(`urn:octoooo:schema:assistant-${kind}:1`)(value); }

export function validAudioResult(value: unknown): boolean { return schemaValidatorFor("urn:octoooo:schema:audio-result:1")(value); }

export function validPresentationContract(kind: "bootstrap" | "preferences" | "job" | "start" | "renew" | "references" | "jobs" | "speech" | "avatar-manifest", value: unknown): boolean { return schemaValidatorFor(`urn:octoooo:schema:presentation-${kind}:1`)(value); }

export function validAgentInputContract(kind: "catalog" | "queue" | "message", value: unknown): boolean { return schemaValidatorFor(`urn:octoooo:schema:agent-input-${kind}:1`)(value); }

export const deviceHttpContractNames = ["personal-device-artifacts", "activities", "activity-result", "quota", "sources", "usage", "preferences-receipt", "cancel-receipt", "playback-receipt", "energy-envelope", "personal-device-input"] as const;
export type DeviceHttpContract = typeof deviceHttpContractNames[number];
export function validDeviceHttpContract(kind: DeviceHttpContract, value: unknown): boolean { return schemaValidatorFor(`urn:octoooo:schema:${kind === "personal-device-artifacts" ? "" : "http-"}${kind}:1`)(value); }

export const DEVICE_EVIDENCE_SCHEMA_VERSION: "1.0.0";

export type DeviceEvidenceClass = "automated" | "physical";
export type DeviceEvidenceKind =
  | "web-surface"
  | "mac-notification"
  | "ntfy-mobile"
  | "tab5"
  | "other";
export type DeviceEvidenceBrowser = "chromium" | "firefox" | "safari" | "webkit" | "none";
export type DeviceEvidenceStatus = "pass" | "fail" | "warning" | "skipped";

export interface DeviceEvidenceRecord {
  class: DeviceEvidenceClass;
  kind: DeviceEvidenceKind;
  device_id: string;
  browser: DeviceEvidenceBrowser;
  pairing: DeviceEvidenceStatus;
  visible: DeviceEvidenceStatus;
  read: DeviceEvidenceStatus;
  reply: DeviceEvidenceStatus;
  offline_sync: DeviceEvidenceStatus;
  ntfy_ack: DeviceEvidenceStatus;
  observed_at: string;
  evidence_path: string;
  physical_pass_forced_warning?: boolean;
}

export interface DeviceEvidenceSummary {
  schema_version: "1.0.0";
  automated: DeviceEvidenceRecord[];
  physical: DeviceEvidenceRecord[];
}

export interface DeviceEvidenceArgs {
  input: string;
  output: string;
}

export function parseDeviceEvidenceArgs(args: string[]): DeviceEvidenceArgs;
export function runDeviceEvidence(options: {
  input: string;
  output: string;
  cwd?: string;
}): DeviceEvidenceSummary;

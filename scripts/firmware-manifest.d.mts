export type FirmwareStage = "p4-stage1" | "p4-stage2" | "c6";

export interface FirmwareManifestArgs {
  stage: FirmwareStage;
  buildDir: string;
  evidence: boolean;
}

export interface FirmwareManifest {
  schema_version: "1.0.0";
  created_at: string;
  git: { commit: string; dirty: boolean };
  esp_idf: { version: string };
  target: "esp32p4" | "esp32c6";
  stage: FirmwareStage;
  binary: { path: string; size_bytes: number; sha256: string };
  dependencies_lock: { path: string; sha256: string };
  config: Record<string, unknown>;
}

export function parseFirmwareManifestArgs(argv: string[]): FirmwareManifestArgs;
export function assertSafeEvidence(value: unknown): void;
export function runFirmwareManifest(options: {
  repoRoot?: string;
  buildDir: string;
  stage: FirmwareStage;
  evidence?: boolean;
  now?: Date | string | (() => Date | string);
  gitState?: { commit: string; dirty: boolean };
  writeHooks?: {
    renameSync?: (source: string, destination: string) => void;
  };
}): FirmwareManifest;

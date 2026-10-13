import type { Activity, PublicDevice, DeviceScope, PresentationCap } from "@anyvia/contracts/types";
import type { Device } from "../../identity/domain/device.js";
import type { RoutingExplanation } from "../../routing/domain/policy.js";
import type { AuthorizationRow } from "../domain/grant.js";
export interface AuthorizationRouting { why(activity: Activity): RoutingExplanation | null }
export interface AuthorizationRepository {
  listDevices(): PublicDevice[];
  getDevice(id: string): Device | null;
  listActivities(includeTerminal: boolean): Activity[];
  authorizationStartedAt(id: string): string | null;
  setDeviceScopes(id: string, scopes: DeviceScope[]): unknown;
  runInTransaction<T>(operation: () => T): T;
  maximumSequence(): number;
  sequence(id: string): number;
  row(id: string): AuthorizationRow | null;
  audit(row: AuthorizationRow, operation: string, at: string): void;
  insertLegacy(id: string, binding: string, started: string, generation: number, grant: string, sequence: number): void;
  clearLegacy(binding: string): void;
  deleteBinding(id: string): void;
  clearDeviceSwitch(id: string): void;
  captureLegacy(binding: string, activity: string, cap: PresentationCap): void;
  replaceGrant(id: string, grant: string, sequence: number): void;
  bindParent(child: string, parent: string, binding: string): void;
  enabled(kind: "device" | "source", id: string): boolean;
  managementRevision(kind: "device" | "source", id: string): number;
  bumpGeneration(id: string): void;
  setEnabled(kind: "device" | "source", id: string, enabled: boolean): void;
  recordManagement(kind: "device" | "source", id: string, change: string, at: string): void;
  legacyPresentation(binding: string, activity: string): { presentation: PresentationCap } | undefined;
}

import type { Device } from "../domain/device.js";
import type { PairingChallenge } from "../domain/pairing.js";
import type { PublicDevice, DeviceRole, DeviceTarget, DeviceScope, EventEnvelope, ProtocolVersion, CapabilityName } from "@anyvia/contracts/types";
import type { ApprovedProfile } from "../domain/profile.js";
export interface IdentityRepository {
  runInTransaction<T>(operation: () => T): T;
  appendEvent(event: EventEnvelope): void;
  createPairing(challenge: PairingChallenge): void;
  getPairing(code: string): PairingChallenge | null;
  listPendingPairings(now: string): PairingChallenge[];
  saveApproved(pairing: PairingChallenge, role: DeviceRole, target: DeviceTarget, scopes: DeviceScope[], tokenHash: string, approvedAt: string, profile: ApprovedProfile): void;
  getDevice(id: string): Device | null;
  getPublicDevice(id: string): PublicDevice | null;
  listDevices(): PublicDevice[];
  markRevoked(id: string, at: string): void;
  replaceToken(id: string, token: string, at: string): void;
  authorizationStartedAt(id: string): string | null;
  setSummaryIdentity(id: string): void;
  setDeviceScopes(id: string, scopes: DeviceScope[]): void;
  setDeviceProfile(id: string, profile: Pick<Device, "form_factor" | "occasion" | "mobility" | "presentation_cap" | "auth_class" | "profile_source">): void;
  setDeviceProtocol(id: string, protocol: ProtocolVersion, capabilities: CapabilityName[]): void;
}

import type { Device } from "../domain/device.js";
import type { PairingChallenge } from "../domain/pairing.js";
import type { PublicDevice, DeviceRole, DeviceTarget, DeviceScope, EventEnvelope, ProtocolVersion, CapabilityName } from "@anyvia/contracts/types";
import { ClientError } from "../../shared/client-error.js";
import { assertDeviceTarget, resolveApprovedDeviceProfile } from "../domain/profile.js";
import type { IdentityRepository } from "../ports/repository.js";
/** Pairing, rotation and revocation share the storage transaction and audit boundary. */
export class IdentityService {
  constructor(private readonly repository: IdentityRepository) {}
  approvePairing(code: string, role: DeviceRole, target: DeviceTarget, scopes: DeviceScope[], tokenHash: string, approvedAt: string): Device {
    assertDeviceTarget(target);
    return this.repository.runInTransaction(() => {
      const pairing = this.repository.getPairing(code);
      if (!pairing) throw new ClientError("配对码不存在");
      if (pairing.approved_at !== null) throw new ClientError("配对码已使用");
      if (Date.parse(pairing.expires_at) <= Date.parse(approvedAt)) throw new ClientError("配对码已过期");
      this.repository.saveApproved(pairing, role, target, scopes, tokenHash, approvedAt, resolveApprovedDeviceProfile(pairing, target));
      const device = this.repository.getDevice(pairing.device_id);
      if (!device) throw new Error("配对批准后设备未写入");
      return device;
    });
  }
  revokeDevice(id: string, revokedAt: string, audit?: EventEnvelope): PublicDevice {
    return this.repository.runInTransaction(() => {
      this.requireActiveSurface(id); this.repository.markRevoked(id, revokedAt);
      if (audit) this.repository.appendEvent(audit);
      const device = this.repository.getPublicDevice(id);
      if (!device) throw new Error("设备撤销后丢失");
      return device;
    });
  }
  rotateDevice(id: string, newTokenHash: string, rotatedAt: string, audit?: EventEnvelope): PublicDevice {
    return this.repository.runInTransaction(() => {
      this.requireActiveSurface(id); this.repository.replaceToken(id, newTokenHash, rotatedAt);
      if (audit) this.repository.appendEvent(audit);
      const device = this.repository.getPublicDevice(id);
      if (!device) throw new Error("设备轮换后丢失");
      return device;
    });
  }
  private requireActiveSurface(id: string): Device {
    const device = this.repository.getDevice(id);
    if (!device) throw new ClientError("设备不存在");
    if (device.revoked_at !== null) throw new ClientError("设备已撤销");
    if (device.role !== "surface") throw new ClientError("设备不是 surface");
    return device;
  }
  createPairing(challenge: PairingChallenge): void { return this.repository.createPairing(challenge); }
  getPairing(code: string): PairingChallenge | null { return this.repository.getPairing(code); }
  listPendingPairings(now: string): PairingChallenge[] { return this.repository.listPendingPairings(now); }
  getDevice(id: string): Device | null { return this.repository.getDevice(id); }
  listDevices(): PublicDevice[] { return this.repository.listDevices(); }
  authorizationStartedAt(id: string): string | null { return this.repository.authorizationStartedAt(id); }
  setSummaryIdentity(id: string): void { return this.repository.setSummaryIdentity(id); }
  setDeviceScopes(id: string, scopes: DeviceScope[]): void { return this.repository.setDeviceScopes(id, scopes); }
  setDeviceProfile(id: string, profile: Pick<Device, "form_factor" | "occasion" | "mobility" | "presentation_cap" | "auth_class" | "profile_source">): void { return this.repository.setDeviceProfile(id, profile); }
  setDeviceProtocol(id: string, protocol: ProtocolVersion, capabilities: CapabilityName[]): void { return this.repository.setDeviceProtocol(id, protocol, capabilities); }
}

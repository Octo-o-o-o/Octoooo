import { randomUUID } from "node:crypto";
import type { DeviceRole, DeviceTarget, DeviceScope, EventEnvelope, PublicDevice, FormFactor, Occasion, Mobility, PresentationCap, AuthClass } from "@anyvia/contracts/types";
import type { Device } from "../domain/device.js";
import type { IdentityRepository } from "../ports/repository.js";
import type { ActivityJournalPort } from "../../activity/ports/journal.js";
import type { QueryAuthorization } from "../../authorization/application/service.js";
import { consumptionEligible, consumptionGlanceEligible } from "../../consumption/domain/authorization.js";
import { ClientError } from "../../shared/client-error.js";

export type OwnerProfile = Partial<Record<"form_factor" | "occasion" | "mobility" | "presentation_cap" | "auth_class", string>>;
export interface IdentityAdministrationRepository extends Pick<IdentityRepository, "runInTransaction" | "appendEvent" | "getDevice" | "setDeviceProfile"> {
  approvePairing(code: string, role: DeviceRole, target: DeviceTarget, scopes: DeviceScope[], hash: string, at: string): Device;
  revokeDevice(id: string, at: string, audit: EventEnvelope): PublicDevice;
  rotateDevice(id: string, hash: string, at: string, audit: EventEnvelope): PublicDevice;
}
export class IdentityAdministration {
  constructor(private readonly devices: IdentityAdministrationRepository, private readonly authorization: Pick<QueryAuthorization, "rebind">, private readonly journal: Pick<ActivityJournalPort, "prepare">) {}
  approve(input: { code: string; role: DeviceRole; target: DeviceTarget; scopes: DeviceScope[]; tokenHash: string; at: string; profile: OwnerProfile | null }): { device: Device; event: EventEnvelope } {
    return this.devices.runInTransaction(() => {
      const created = this.devices.approvePairing(input.code, input.role, input.target, input.scopes, input.tokenHash, input.at);
      this.authorization.rebind(created.id);
      const device = input.profile === null ? created : this.overrideProfile(created.id, input.profile);
      if (input.scopes.includes("consumption:glance") && !consumptionGlanceEligible(device, null)) throw new ClientError("当前设备不允许查看消耗概览");
      if (input.scopes.includes("consumption:view") && !consumptionEligible(device, null)) throw new ClientError("当前设备不允许查看AI消耗");
      const event = this.journal.prepare({ schemaVersion: "1.1.0", correlationId: randomUUID(), type: "pairing.approved",
        source: { id: "owner", kind: "owner" }, subject: { kind: "device", id: device.id },
        security: { sourceTrust: "owner", actionRisk: "L2", sideEffectAllowed: true },
        payload: { kind: "inline", content_type: "application/json", data: { device_id: device.id, role: device.role, target: device.target, scopes: device.scopes, approved_by: "owner" } }, occurredAt: input.at });
      this.devices.appendEvent(event);
      return { device, event };
    });
  }
  change(id: string, action: "revoke" | "rotate", at: string, tokenHash: string): { device: PublicDevice; event: EventEnvelope } {
    const event = this.journal.prepare({ schemaVersion: "1.0.0", correlationId: randomUUID(), type: action === "revoke" ? "device.revoked" : "device.token_rotated",
      source: { id: "owner", kind: "owner" }, subject: { kind: "device", id }, security: { sourceTrust: "owner", actionRisk: "L2", sideEffectAllowed: true },
      payload: { kind: "inline", content_type: "application/json", data: { device_id: id, action, owner: "owner", ...(action === "revoke" ? { revoked_at: at } : { rotated_at: at }) } }, occurredAt: at });
    const device = action === "revoke" ? this.devices.revokeDevice(id, at, event) : this.devices.rotateDevice(id, tokenHash, at, event);
    return { device, event };
  }
  private overrideProfile(
    deviceId: string,
    ownerProfile: OwnerProfile,
  ): Device {
    const device = this.devices.getDevice(deviceId);
    if (device === null) {
      throw new Error("配对批准后设备未写入");
    }
    const next = {
      form_factor: device.form_factor,
      occasion: device.occasion,
      mobility: device.mobility,
      presentation_cap: device.presentation_cap,
      auth_class: device.auth_class,
      profile_source: { ...device.profile_source },
    };
    const assign = <K extends keyof OwnerProfile>(
      key: K,
      apply: (value: string) => void,
    ): void => {
      const value = ownerProfile[key];
      if (value === undefined) return;
      apply(value);
      next.profile_source[key] = "owner_override";
    };
    assign("form_factor", (value) => {
      next.form_factor = value as FormFactor;
    });
    assign("occasion", (value) => {
      next.occasion = value as Occasion;
    });
    assign("mobility", (value) => {
      next.mobility = value as Mobility;
    });
    assign("presentation_cap", (value) => {
      next.presentation_cap = value as PresentationCap;
    });
    assign("auth_class", (value) => {
      next.auth_class = value as AuthClass;
    });
    this.devices.setDeviceProfile(deviceId, next);
    const updated = this.devices.getDevice(deviceId);
    if (updated === null) {
      throw new Error("owner profile 写入后设备丢失");
    }
    return updated;
  }

}

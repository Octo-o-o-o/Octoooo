import type { Device } from "../../modules/identity/domain/device.js";
import type { PairingChallenge } from "../../modules/identity/domain/pairing.js";
import type { Statement } from "better-sqlite3";
import type { PublicDevice, DeviceRole, DeviceTarget, DeviceScope, DeviceProfileSource, ProtocolVersion, CapabilityName, FormFactor, Occasion, Mobility, PresentationCap, AuthClass, EventEnvelope } from "@anyvia/contracts/types";
import type { ApprovedProfile } from "../../modules/identity/domain/profile.js";
import type { IdentityRepository } from "../../modules/identity/ports/repository.js";
interface DeviceRow {
  id: string;
  label: string;
  role: DeviceRole;
  target: DeviceTarget;
  scopes: string;
  token_hash: string;
  approved_at: string;
  revoked_at: string | null;
  form_factor: FormFactor;
  occasion: Occasion;
  mobility: Mobility;
  presentation_cap: PresentationCap;
  auth_class: AuthClass;
  profile_source: string;
  protocol_version: ProtocolVersion;
  capabilities: string;
}

interface PublicDeviceRow {
  id: string;
  label: string;
  role: DeviceRole;
  target: DeviceTarget;
  scopes: string;
  approved_at: string;
  revoked_at: string | null;
  form_factor: FormFactor;
  occasion: Occasion;
  mobility: Mobility;
  presentation_cap: PresentationCap;
  auth_class: AuthClass;
  profile_source: string;
  protocol_version: ProtocolVersion;
  capabilities: string;
}

interface PairingRow {
  code: string;
  device_id: string;
  label: string;
  requested_at: string;
  expires_at: string;
  approved_at: string | null;
  requested_protocol_version: string | null;
  requested_capabilities: string | null;
  requested_profile: string | null;
}

const DEVICE_SELECT_PUBLIC =
  `id, label, role, target, scopes, approved_at, revoked_at,
   form_factor, occasion, mobility, presentation_cap, auth_class,
   profile_source, protocol_version, capabilities`;

type Storage = Pick<IdentityRepository, "runInTransaction" | "appendEvent"> & { prepareStatement(sql: string): Statement };
export class SqliteIdentityRepository implements IdentityRepository {
  constructor(private readonly store: Storage) {}
  runInTransaction<T>(operation: () => T): T { return this.store.runInTransaction(operation); }
  appendEvent(event: EventEnvelope): void { this.store.appendEvent(event); }
  markRevoked(id: string, at: string): void { this.store.prepareStatement("UPDATE devices SET revoked_at = ? WHERE id = ?").run(at, id); }
  replaceToken(id: string, token: string, at: string): void { this.store.prepareStatement("UPDATE devices SET token_hash = ?, approved_at = ? WHERE id = ?").run(token, at, id); }
  saveApproved(pairing: PairingChallenge, role: DeviceRole, target: DeviceTarget, scopes: DeviceScope[], tokenHash: string, approvedAt: string, profile: ApprovedProfile): void {
      this.store
        .prepareStatement(
          `INSERT INTO devices
            (id, label, role, target, scopes, token_hash, approved_at, revoked_at,
             protocol_version, capabilities, form_factor, occasion, mobility,
             presentation_cap, auth_class, profile_source)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             label = excluded.label,
             role = excluded.role,
             target = excluded.target,
             scopes = excluded.scopes,
             token_hash = excluded.token_hash,
             approved_at = excluded.approved_at,
             revoked_at = NULL,
             protocol_version = excluded.protocol_version,
             capabilities = excluded.capabilities,
             form_factor = excluded.form_factor,
             occasion = excluded.occasion,
             mobility = excluded.mobility,
             presentation_cap = excluded.presentation_cap,
             auth_class = excluded.auth_class,
             profile_source = excluded.profile_source`,
        )
        .run(
          pairing.device_id,
          pairing.label,
          role,
          target,
          JSON.stringify(scopes),
          tokenHash,
          approvedAt,
          profile.protocol_version,
          JSON.stringify(profile.capabilities),
          profile.form_factor,
          profile.occasion,
          profile.mobility,
          profile.presentation_cap,
          profile.auth_class,
          JSON.stringify(profile.profile_source),
        );
      this.store
        .prepareStatement("UPDATE pairings SET approved_at = ? WHERE code = ?")
        .run(approvedAt, pairing.code);
  }
  setDeviceScopes(id: string, scopes: DeviceScope[]): void {
    this.store.prepareStatement("UPDATE devices SET scopes=? WHERE id=?").run(JSON.stringify(scopes), id);
  }

  setDeviceProfile(id: string, profile: Pick<Device, "form_factor" | "occasion" | "mobility" | "presentation_cap" | "auth_class" | "profile_source">): void {
    const source = profile.profile_source;
    this.store.prepareStatement(`UPDATE devices SET form_factor=?, occasion=?, mobility=?, presentation_cap=?, auth_class=?, profile_source=? WHERE id=?`)
      .run(profile.form_factor, profile.occasion, profile.mobility, profile.presentation_cap, profile.auth_class,
        JSON.stringify({ form_factor: source.form_factor, occasion: source.occasion, mobility: source.mobility,
          presentation_cap: source.presentation_cap, auth_class: source.auth_class }), id);
  }

  setDeviceProtocol(id: string, protocol: ProtocolVersion, capabilities: CapabilityName[]): void {
    this.store.prepareStatement("UPDATE devices SET protocol_version=?, capabilities=? WHERE id=?").run(protocol, JSON.stringify(capabilities), id);
  }

  createPairing(challenge: PairingChallenge): void {
    this.store.runInTransaction(() => {
      this.store
        .prepareStatement("DELETE FROM pairings WHERE device_id = ? AND approved_at IS NULL")
        .run(challenge.device_id);
      // 顺手清理过期未批准行，避免 pairings 表无界增长
      this.store
        .prepareStatement("DELETE FROM pairings WHERE approved_at IS NULL AND expires_at <= ?")
        .run(challenge.requested_at);
      this.store
        .prepareStatement(
          `INSERT INTO pairings
            (code, device_id, label, requested_at, expires_at, approved_at,
             requested_protocol_version, requested_capabilities, requested_profile)
           VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        )
        .run(
          challenge.code,
          challenge.device_id,
          challenge.label,
          challenge.requested_at,
          challenge.expires_at,
          challenge.requested_protocol_version,
          challenge.requested_capabilities,
          challenge.requested_profile,
        );
    });
  }

  getPairing(code: string): PairingChallenge | null {
    const row = this.store
      .prepareStatement("SELECT * FROM pairings WHERE code = ?")
      .get(code) as PairingRow | undefined;
    return row ?? null;
  }

  listPendingPairings(now: string): PairingChallenge[] {
    this.store
      .prepareStatement("DELETE FROM pairings WHERE approved_at IS NULL AND expires_at <= ?")
      .run(now);
    const rows = this.store
      .prepareStatement(
        `SELECT * FROM pairings
         WHERE approved_at IS NULL AND expires_at > ?
         ORDER BY requested_at DESC`,
      )
      .all(now) as PairingRow[];
    return rows;
  }

  setSummaryIdentity(id: string): void {
    this.store.prepareStatement("UPDATE devices SET presentation_cap='summary',auth_class='weak' WHERE id=?").run(id);
  }

  getDevice(id: string): Device | null {
    const row = this.store
      .prepareStatement("SELECT * FROM devices WHERE id = ?")
      .get(id) as DeviceRow | undefined;
    if (row === undefined) {
      return null;
    }
    return this.hydrateDevice(row);
  }

  listDevices(): PublicDevice[] {
    const rows = this.store
      .prepareStatement(
        `SELECT ${DEVICE_SELECT_PUBLIC}
         FROM devices
         ORDER BY approved_at, id`,
      )
      .all() as PublicDeviceRow[];
    return rows.map((row) => this.hydratePublicDevice(row));
  }

  authorizationStartedAt(deviceId: string): string | null {
    const lastRevoke = this.store
      .prepareStatement(
        `SELECT occurred_at FROM events
         WHERE type = 'device.revoked' AND subject_kind = 'device' AND subject_id = ?
         ORDER BY occurred_at DESC
         LIMIT 1`,
      )
      .get(deviceId) as { occurred_at: string } | undefined;
    const revokeAt = lastRevoke?.occurred_at ?? null;
    const pairingRows = this.store
      .prepareStatement(
        `SELECT approved_at FROM pairings
         WHERE device_id = ? AND approved_at IS NOT NULL`,
      )
      .all(deviceId) as Array<{ approved_at: string }>;
    const eventRows = this.store
      .prepareStatement(
        `SELECT occurred_at FROM events
         WHERE type = 'pairing.approved' AND subject_kind = 'device' AND subject_id = ?`,
      )
      .all(deviceId) as Array<{ occurred_at: string }>;
    const candidates = [
      ...pairingRows.map((row) => row.approved_at),
      ...eventRows.map((row) => row.occurred_at),
    ].filter((stamp) => revokeAt === null || stamp > revokeAt);
    if (candidates.length === 0) return null;
    return candidates.reduce((latest, stamp) => (stamp > latest ? stamp : latest));
  }

  getPublicDevice(id: string): PublicDevice | null {
    const row = this.store
      .prepareStatement(
        `SELECT ${DEVICE_SELECT_PUBLIC}
         FROM devices
         WHERE id = ?`,
      )
      .get(id) as PublicDeviceRow | undefined;
    if (row === undefined) {
      return null;
    }
    return this.hydratePublicDevice(row);
  }

  private hydrateDevice(row: DeviceRow): Device {
    return {
      id: row.id,
      label: row.label,
      role: row.role,
      target: row.target,
      scopes: JSON.parse(row.scopes) as DeviceScope[],
      token_hash: row.token_hash,
      approved_at: row.approved_at,
      revoked_at: row.revoked_at,
      form_factor: row.form_factor,
      occasion: row.occasion,
      mobility: row.mobility,
      presentation_cap: row.presentation_cap,
      auth_class: row.auth_class,
      profile_source: JSON.parse(row.profile_source) as DeviceProfileSource,
      protocol_version: row.protocol_version,
      capabilities: JSON.parse(row.capabilities) as CapabilityName[],
    };
  }

  private hydratePublicDevice(row: PublicDeviceRow): PublicDevice {
    const { token_hash: _tokenHash, ...device } = this.hydrateDevice({
      ...row,
      token_hash: "",
    });
    void _tokenHash;
    return device;
  }

}

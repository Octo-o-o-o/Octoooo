import { createHash, randomUUID } from "node:crypto";
import type { Statement } from "better-sqlite3";
import type { PairingChallenge } from "../../types.js";

/** Reminder preferences only; never participates in device authorization. */
export class PairingAttention {
  constructor(private readonly store: { prepareStatement(sql: string): Statement }) {}
  state(deviceId: string): { ignored: number; revision: string } {
    return this.store.prepareStatement("SELECT ignored, revision FROM device_pairing_attention WHERE device_id=?").get(deviceId) as { ignored: number; revision: string } | undefined ?? { ignored: 0, revision: "initial" };
  }
  ignore(deviceId: string): void {
    this.store.prepareStatement("INSERT INTO device_pairing_attention(device_id,ignored,revision) VALUES(?,1,?) ON CONFLICT(device_id) DO UPDATE SET ignored=1,revision=excluded.revision").run(deviceId, randomUUID());
  }
  clear(): void {
    // Retain a revision so clearing re-announces even a still-live request.
    this.store.prepareStatement("UPDATE device_pairing_attention SET ignored=0,revision=? WHERE ignored=1").run(randomUUID());
  }
  snapshot(pending: PairingChallenge[]) {
    const requests = pending.map(pairing => {
      const state = this.state(pairing.device_id);
      return { code: pairing.code, deviceId: pairing.device_id, expiresAt: pairing.expires_at, ignored: state.ignored === 1,
        notificationKey: createHash("sha256").update(JSON.stringify([pairing.device_id, pairing.code, pairing.requested_at, state.revision])).digest("hex") };
    });
    const ignoredCount = (this.store.prepareStatement("SELECT count(*) AS count FROM device_pairing_attention WHERE ignored=1").get() as { count: number }).count;
    return { schemaVersion: 1, pendingCount: requests.filter(row => !row.ignored).length, ignoredCount, complete: requests.length <= 64, requests: requests.sort((a, b) => Number(a.ignored) - Number(b.ignored)).slice(0, 64) };
  }
}

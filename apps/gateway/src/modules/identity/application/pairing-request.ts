import { randomUUID } from "node:crypto";
import type { EventEnvelope } from "@anyvia/contracts/types";
import type { NewEvent } from "../../activity/ports/journal.js";
import type { PairingChallenge } from "../domain/pairing.js";
import type { IdentityRepository } from "../ports/repository.js";

export class PairingRequests {
  constructor(
    private readonly repository: Pick<IdentityRepository, "getPairing" | "createPairing" | "runInTransaction">,
    private readonly journal: { append(event: NewEvent): EventEnvelope },
    private readonly code: () => string,
    private readonly ttlMs: number,
  ) {}

  create(input: Pick<PairingChallenge, "device_id" | "label" | "requested_protocol_version" | "requested_capabilities" | "requested_profile">): { challenge: PairingChallenge; event: EventEnvelope } {
    return this.repository.runInTransaction(() => {
      let code = "";
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const candidate = this.code();
        if (this.repository.getPairing(candidate) === null) { code = candidate; break; }
      }
      if (!code) throw new Error("无法生成唯一配对码");
      const requestedAt = new Date().toISOString();
      const challenge: PairingChallenge = { ...input, code, requested_at: requestedAt,
        expires_at: new Date(Date.parse(requestedAt) + this.ttlMs).toISOString(), approved_at: null };
      this.repository.createPairing(challenge);
      const event = this.journal.append({
        schemaVersion: "1.0.0", correlationId: randomUUID(), type: "pairing.requested",
        source: { id: input.device_id, kind: "surface" }, subject: { kind: "device", id: input.device_id },
        security: { sourceTrust: "untrusted", actionRisk: "L0", sideEffectAllowed: false },
        payload: { kind: "inline", content_type: "application/json", data: { device_id: input.device_id, label: input.label, expires_at: challenge.expires_at } },
        occurredAt: requestedAt,
      });
      return { challenge, event };
    });
  }
}

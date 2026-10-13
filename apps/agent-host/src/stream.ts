import { HOST_PROTOCOL, HOST_LIMITS, HostError, canonicalHost, decimal, identifier, type HostEnvelope } from "@anyvia/contracts/host";
import type { HostJournal } from "./journal.js";

export class DurableHostStream {
  constructor(private readonly journal: HostJournal, readonly streamId: string, readonly generation: string, private epoch: string) { identifier(streamId); decimal(generation); decimal(epoch); }
  changeConnection(epoch: string): void { if (BigInt(decimal(epoch)) <= BigInt(this.epoch)) throw new HostError("FENCE_STALE"); this.epoch = epoch; }
  accept(envelope: HostEnvelope): { cursor: string; ready: HostEnvelope[] } {
    if (envelope.protocol !== HOST_PROTOCOL || envelope.stream.id !== this.streamId || envelope.stream.generation !== this.generation || envelope.connection_epoch !== this.epoch) throw new HostError("FENCE_STALE");
    const incoming = BigInt(decimal(envelope.stream.seq)); if (incoming < 1n) throw new HostError("INVALID_REQUEST");
    if (envelope.kind === "gap" && (envelope.ticket !== null || envelope.payload !== null)) throw new HostError("AUTH_REVOKED");
    if (envelope.kind === "execute" && typeof envelope.ticket !== "string") throw new HostError("INVALID_REQUEST");
    if (Buffer.byteLength(canonicalHost(envelope)) > HOST_LIMITS.messageBytes) throw new HostError("CAPACITY_EXHAUSTED");
    return this.journal.db.transaction(() => {
      const db = this.journal.db; const old = db.prepare("SELECT generation,seq FROM cursor WHERE stream_id=?").get(this.streamId) as { generation: string; seq: string } | undefined;
      if (old && old.generation !== this.generation) throw new HostError("CURSOR_EXPIRED");
      let position = BigInt(old?.seq ?? "0"); if (incoming > position + BigInt(HOST_LIMITS.inflight)) throw new HostError("CAPACITY_EXHAUSTED");
      const prior = db.prepare("SELECT digest,data FROM stream_frames WHERE stream_id=? AND seq=?").get(this.streamId, incoming.toString()) as { digest: string; data: string } | undefined;
      const immutable = { ...envelope, connection_epoch: "0" };
      if (prior && (prior.digest !== envelope.digest || prior.data !== canonicalHost(immutable))) throw new HostError("IDEMPOTENCY_CONFLICT");
      if (!prior) db.prepare("INSERT INTO stream_frames VALUES(?,?,?,?)").run(this.streamId, incoming.toString(), envelope.digest, canonicalHost(immutable));
      const ready: HostEnvelope[] = [];
      for (;;) {
        const next = db.prepare("SELECT data FROM stream_frames WHERE stream_id=? AND seq=?").get(this.streamId, (position + 1n).toString()) as { data: string } | undefined; if (!next) break;
        ready.push({ ...(JSON.parse(next.data) as HostEnvelope), connection_epoch: this.epoch }); position++;
      }
      db.prepare("INSERT INTO cursor VALUES(?,?,?) ON CONFLICT(stream_id) DO UPDATE SET seq=excluded.seq").run(this.streamId, this.generation, position.toString()); return { cursor: position.toString(), ready };
    }).immediate();
  }
}

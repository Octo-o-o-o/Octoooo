import { HOST_PROTOCOL, HOST_LIMITS, HostError, identifier, parseHostBytes } from "./host.js";

const utf8 = new TextEncoder();
export function hostFrames(value: unknown, messageId: string): string[] {
  const text = JSON.stringify(value); const bytes = utf8.encode(text); if (bytes.length > HOST_LIMITS.messageBytes) throw new HostError("CAPACITY_EXHAUSTED"); if (bytes.length <= HOST_LIMITS.frameBytes) return [text]; identifier(messageId);
  const size = 46080, parts = Math.ceil(bytes.length / size); const result: string[] = [];
  for (let part = 0; part < parts; part++) { const chunk = bytes.slice(part * size, (part + 1) * size); let binary = ""; for (const byte of chunk) binary += String.fromCharCode(byte); result.push(JSON.stringify({ protocol: HOST_PROTOCOL, kind: "frame_part", message_id: messageId, part, parts, bytes: bytes.length, data: btoa(binary) })); }
  return result;
}
export class HostFrameAssembler {
  private readonly messages = new Map<string, { chunks: Map<number, Uint8Array>; parts: number; bytes: number; expiresAt: number }>();
  private buffered = 0;
  accept(frame: Uint8Array, now: number): unknown | null {
    if (frame.length > HOST_LIMITS.frameBytes) throw new HostError("CAPACITY_EXHAUSTED"); for (const [id, value] of this.messages) if (value.expiresAt <= now) { this.messages.delete(id); this.buffered -= [...value.chunks.values()].reduce((n, chunk) => n + chunk.length, 0); }
    const value = parseHostBytes(frame) as Record<string, unknown>; if (value.kind !== "frame_part") return value;
    if (value.protocol !== HOST_PROTOCOL || Object.keys(value).length !== 7 || typeof value.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(value.data)) throw new HostError("INVALID_REQUEST"); const id = identifier(value.message_id), part = value.part as number, parts = value.parts as number, size = value.bytes as number;
    if (!Number.isSafeInteger(part) || !Number.isSafeInteger(parts) || part < 0 || parts < 2 || parts > 24 || part >= parts || !Number.isSafeInteger(size) || size > HOST_LIMITS.messageBytes || size <= HOST_LIMITS.frameBytes) throw new HostError("INVALID_REQUEST");
    let binary: string; try { binary = atob(value.data); } catch { throw new HostError("INVALID_REQUEST"); } if (btoa(binary) !== value.data) throw new HostError("INVALID_REQUEST"); const chunk = Uint8Array.from(binary, character => character.charCodeAt(0));
    let pending = this.messages.get(id); if (!pending) { if (this.messages.size >= HOST_LIMITS.inflight) throw new HostError("CAPACITY_EXHAUSTED"); pending = { chunks: new Map(), parts, bytes: size, expiresAt: now + 10000 }; this.messages.set(id, pending); }
    if (pending.parts !== parts || pending.bytes !== size) throw new HostError("IDEMPOTENCY_CONFLICT"); const old = pending.chunks.get(part);
    if (old) { if (old.length !== chunk.length || old.some((byte, i) => byte !== chunk[i])) throw new HostError("IDEMPOTENCY_CONFLICT"); return null; }
    if (this.buffered + chunk.length > HOST_LIMITS.bufferBytes) throw new HostError("CAPACITY_EXHAUSTED"); pending.chunks.set(part, chunk); this.buffered += chunk.length;
    if (pending.chunks.size !== parts) return null;
    const joined = new Uint8Array(size); let offset = 0; for (let i = 0; i < parts; i++) { const bytes = pending.chunks.get(i)!; if (offset + bytes.length > size) throw new HostError("INVALID_REQUEST"); joined.set(bytes, offset); offset += bytes.length; }
    if (offset !== size) throw new HostError("INVALID_REQUEST"); this.messages.delete(id); this.buffered -= size; return parseHostBytes(joined);
  }
}

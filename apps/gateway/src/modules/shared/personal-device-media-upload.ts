import {createHash} from "node:crypto";
/** The implementation must load authenticated AEAD session/permission facts and validate
 * original device/node/generation, policy and expiry inside its single observed-time DB TX.
 * This is a trusted composition port, never a request body. */
export interface DeviceMediaSessionReader {
  readCurrent(sessionId: string): {bindingDigest: string; byteLength: number; sha256: string};
}
declare const uploadTicket: unique symbol;
export interface DeviceMediaUploadTicket {readonly [uploadTicket]: true}
type Active = {sessionId: string; bindingDigest: string; byteLength: number; sha256: string; received: number; digest: ReturnType<typeof createHash>; state: "streaming" | "verified" | "closed"};
/** Checks held by the actual attachment writer; no grant creation or byte storage here. */
export class DeviceMediaUploadGuards {
  private tickets = new WeakMap<DeviceMediaUploadTicket, Active>();
  private readonly sessions: DeviceMediaSessionReader;
  constructor(sessions: DeviceMediaSessionReader) {this.sessions=sessions;}
  open(sessionId: string): DeviceMediaUploadTicket {
    const current = this.sessions.readCurrent(sessionId);
    if (!current || !/^[a-f0-9]{64}$/.test(current.bindingDigest) || !/^[a-f0-9]{64}$/.test(current.sha256) || !Number.isSafeInteger(current.byteLength) || current.byteLength < 1 || current.byteLength > 16*1024*1024) throw new Error("invalid_media_session");
    const ticket = Object.freeze({}) as DeviceMediaUploadTicket;
    this.tickets.set(ticket,{sessionId,...current,received:0,digest:createHash("sha256"),state:"streaming"});return ticket;
  }
  private current(ticket: DeviceMediaUploadTicket): Active {
    const state = this.tickets.get(ticket);if (!state || state.state === "closed") throw new Error("invalid_media_ticket");
    const current = this.sessions.readCurrent(state.sessionId);
    if (!current || current.bindingDigest !== state.bindingDigest || current.byteLength !== state.byteLength || current.sha256 !== state.sha256) {state.state="closed";throw new Error("media_session_changed");}
    return state;
  }
  assertCurrent(ticket: DeviceMediaUploadTicket): void {this.current(ticket);}
  accept(ticket: DeviceMediaUploadTicket, bytes: Uint8Array): void {
    const state=this.current(ticket);
    if (state.state!=="streaming" || !(bytes instanceof Uint8Array) || bytes.byteLength>2*1024*1024 || state.received+bytes.byteLength>state.byteLength) {state.state="closed";throw new Error("media_bytes_exceeded");}
    state.digest.update(bytes);state.received+=bytes.byteLength;
  }
  verify(ticket: DeviceMediaUploadTicket): void {
    const state=this.current(ticket);
    if(state.state!=="streaming")throw new Error("media_already_verified");
    if(state.received!==state.byteLength || state.digest.digest("hex")!==state.sha256){state.state="closed";throw new Error("media_content_mismatch");}
    state.state="verified";
  }
  /** Call synchronously inside the final attachment commit transaction. */
  beforeCommit(ticket: DeviceMediaUploadTicket): void {if(this.current(ticket).state!=="verified")throw new Error("media_not_verified");}
  close(ticket: DeviceMediaUploadTicket): void {const state=this.tickets.get(ticket);if(state)state.state="closed";this.tickets.delete(ticket);}
}

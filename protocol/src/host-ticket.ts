import { createHash, sign, verify, type KeyObject } from "node:crypto";
import { canonicalHost, decodeTicket, HostError, parseHostBytes, type ExecutionTicket } from "./host.js";

export const hostDigest = (value: unknown): string => `sha256:${createHash("sha256").update(canonicalHost(value)).digest("hex")}`;
export function ticketBindingDigest(ticket: Omit<ExecutionTicket, "binding_digest" | "issued_at" | "expires_at">): string { return hostDigest(ticket); }
export function signTicket(ticket: ExecutionTicket, kid: string, privateKey: KeyObject): string {
  decodeTicket(ticket); if (privateKey.asymmetricKeyType !== "ed25519") throw new HostError("PROTOCOL_INCOMPATIBLE");
  const header = Buffer.from(canonicalHost({ alg: "EdDSA", typ: "anyvia.host.effect+jws", kid, enc: "anyvia-json/1" })).toString("base64url");
  const payload = Buffer.from(canonicalHost(ticket)).toString("base64url"); const signed = `${header}.${payload}`;
  return `${signed}.${sign(null, Buffer.from(signed), privateKey).toString("base64url")}`;
}
export function verifyTicket(jws: string, trustedKeys: ReadonlyMap<string, KeyObject>): ExecutionTicket {
  if (typeof jws !== "string" || jws.length > 131072 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jws)) throw new HostError("AUTH_REVOKED");
  const [header, payload, signature] = jws.split(".") as [string, string, string];
  const value = parseHostBytes(Buffer.from(header, "base64url")) as Record<string, unknown>;
  if (!value || Object.keys(value).length !== 4 || value.alg !== "EdDSA" || value.typ !== "anyvia.host.effect+jws" || value.enc !== "anyvia-json/1" || typeof value.kid !== "string") throw new HostError("PROTOCOL_INCOMPATIBLE");
  if (Buffer.from(canonicalHost(value)).toString("base64url") !== header || Buffer.from(signature, "base64url").toString("base64url") !== signature) throw new HostError("INVALID_REQUEST");
  const key = trustedKeys.get(value.kid);
  if (!key || key.asymmetricKeyType !== "ed25519" || !verify(null, Buffer.from(`${header}.${payload}`), key, Buffer.from(signature, "base64url"))) throw new HostError("AUTH_REVOKED");
  const ticket = decodeTicket(parseHostBytes(Buffer.from(payload, "base64url")));
  if (Buffer.from(canonicalHost(ticket)).toString("base64url") !== payload) throw new HostError("INVALID_REQUEST");
  const binding = { ...ticket } as Partial<ExecutionTicket>; const binding_digest = ticket.binding_digest; delete binding.binding_digest; delete binding.issued_at; delete binding.expires_at;
  if (hostDigest(binding) !== binding_digest) throw new HostError("TARGET_CHANGED"); return ticket;
}

import { createHash, randomBytes, createPublicKey, verify, timingSafeEqual } from "node:crypto";
import { HostError, parseHostBytes, identifier } from "@anyvia/contracts/host";
import type { Write, ExecutionDatabase, StoredEntity, TxScope } from "../../modules/execution/ports/database.js";

export interface OidcConfiguration { issuer: string; authorization_endpoint: string; token_endpoint: string; jwks_uri: string; client_id: string; redirect_uri: string }
export interface AuthenticatedSession { tenant: string; actor: string; device: string; csrf: string; strongAuthAt: number; sessionId: string; sessionGeneration?: string }
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
export class OidcSessions {
  constructor(private readonly database: ExecutionDatabase, private readonly config: OidcConfiguration, private readonly fetcher: typeof fetch = fetch, private readonly now: () => number = Date.now) {
    for (const value of [config.issuer, config.authorization_endpoint, config.token_endpoint, config.jwks_uri, config.redirect_uri]) { const url = new URL(value); if (url.protocol !== "https:" || url.username || url.password || url.hash) throw new HostError("AUTH_REVOKED"); }
  }
  async begin(tenant: string, device: string, invitation: string | null = null): Promise<{ url: string; state_cookie: string }> {
    identifier(tenant); identifier(device); const state = randomBytes(32).toString("base64url"), nonce = randomBytes(32).toString("base64url"), verifier = randomBytes(48).toString("base64url"); const cookie = randomBytes(32).toString("base64url");
    await this.database.transact(this.scope(tenant, "oidc-login"), { reads: [], apply: (_rows, time) => ({ result: undefined, writes: [{ table: "pairings", expectedRevision: null, value: { id: hash(state), revision: "1", device_code_digest: hash(cookie), user_code_digest: hash(nonce), state: "oidc_pending", verifier, nonce, device_id: device, invitation_id: invitation, expires_at: time + 600000 } }] }) });
    const url = new URL(this.config.authorization_endpoint); url.search = new URLSearchParams({ response_type: "code", client_id: this.config.client_id, redirect_uri: this.config.redirect_uri, scope: "openid profile", state, nonce, code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256" }).toString(); return { url: url.toString(), state_cookie: cookie };
  }
  async callback(tenant: string, state: string, cookie: string, code: string): Promise<{ session: AuthenticatedSession; cookie: string }> {
    const scope = this.scope(tenant, "oidc-callback");
    const pending = await this.database.transact(scope, { reads: [{ name: "pending", table: "pairings", where: { id: hash(state) } }], apply: (rows, time) => {
      const row = rows.get("pending")![0]; if (!row || row.state !== "oidc_pending" || row.expires_at as number <= time || row.device_code_digest !== hash(cookie)) throw new HostError("AUTH_REVOKED");
      return { result: row, writes: [{ table: "pairings", value: { ...row, revision: (BigInt(row.revision) + 1n).toString(), state: "oidc_consumed" }, expectedRevision: row.revision }] };
    } });
    const response = await this.fetcher(this.config.token_endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10000), headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: this.config.client_id, redirect_uri: this.config.redirect_uri, code, code_verifier: String(pending.verifier) }) });
    if (!response.ok) throw new HostError("AUTH_REVOKED"); const body = await boundedJson(response); const claims = await this.verifyIdToken(String(body.id_token), String(pending.nonce));
    if (pending.invitation_id) { const { ExecutionManagement } = await import("../../modules/execution/application/management.js"); await new ExecutionManagement(this.database).acceptVerifiedIdentity({ ...scope, actor: "verified-identity-login", service: true }, String(pending.invitation_id), { issuer: this.config.issuer, subject: String(claims.sub), device: String(pending.device_id) }); }
    const bearer = randomBytes(32).toString("base64url"), csrf = randomBytes(32).toString("base64url");
    const session = await this.database.transact(scope, { reads: [{ name: "identities", table: "identities", where: { issuer: this.config.issuer, subject: String(claims.sub) } }, { name: "members", table: "memberships" }, { name: "device", table: "devices", where: { id: String(pending.device_id) } }], apply: (rows, time) => {
      const identity = rows.get("identities")![0]; let device = rows.get("device")![0]; const actor = rows.get("members")!.find(row => row.id === identity?.user_id);
      const strong = Array.isArray(claims.amr) && claims.amr.some(v => ["mfa", "hwk", "fido"].includes(String(v))) && typeof claims.auth_time === "number" ? claims.auth_time * 1000 : 0;
      if (!identity || !actor || actor.status !== "active" || device && (device.user_id !== actor.id || device.revoked_at !== null)) throw new HostError("AUTH_REVOKED");
      const deviceWrites: Write[] = [];
      if (!device) { if (strong > time || strong + 300000 <= time) throw new HostError("AUTH_REVOKED"); device = { id: String(pending.device_id), revision: "1", user_id: actor.id, credential_generation: "1", revoked_at: null }; deviceWrites.push({ table: "devices", expectedRevision: null, value: device }); }
      const id = randomBytes(24).toString("hex");
      const session: AuthenticatedSession = { tenant, actor: actor.id, device: device.id, csrf, strongAuthAt: strong, sessionId: id, sessionGeneration: "1" };
      return { result: session, writes: [...deviceWrites, { table: "auth_sessions", expectedRevision: null, value: { id, revision: "1", user_id: actor.id, device_id: device.id, token_digest: hash(bearer), state: "active", csrf, strong_auth_at: strong, expires_at: time + 900000, refresh_generation: "1", device_generation: device.credential_generation } }] };
    } });
    return { session, cookie: bearer };
  }
  async authenticate(tenant: string, bearer: string): Promise<AuthenticatedSession> {
    identifier(tenant); if (!/^[A-Za-z0-9_-]{40,128}$/.test(bearer)) throw new HostError("AUTH_REVOKED");
    return this.database.transact(this.scope(tenant, "session-auth"), { readOnly: true, reads: [{ name: "session", table: "auth_sessions", where: { token_digest: hash(bearer) } }, { name: "members", table: "memberships" }, { name: "devices", table: "devices" }, { name: "tenant", table: "tenants", where: { id: tenant } }], apply: (rows, time) => {
      const row = rows.get("session")![0]; const member = rows.get("members")!.find(v => v.id === row?.user_id), device = rows.get("devices")!.find(v => v.id === row?.device_id), t = rows.get("tenant")![0];
      if (!row || row.state !== "active" || row.expires_at as number <= time || member?.status !== "active" || !device || device.revoked_at !== null || device.credential_generation !== row.device_generation || t?.quarantined !== false || t?.status !== "active") throw new HostError("AUTH_REVOKED");
      return { result: { tenant, actor: String(row.user_id), device: String(row.device_id), csrf: String(row.csrf), strongAuthAt: Number(row.strong_auth_at), sessionId: row.id, sessionGeneration: String(row.refresh_generation) }, writes: [] };
    } });
  }
  async rotate(session: AuthenticatedSession, oldBearer: string): Promise<string> {
    const replacement = randomBytes(32).toString("base64url"); return this.database.transact(this.scope(session.tenant, session.actor), { reads: [{ name: "session", table: "auth_sessions", where: { id: session.sessionId } }], apply: (rows, time) => { const row = rows.get("session")![0]; if (!row || row.state !== "active" || row.token_digest !== hash(oldBearer) || row.expires_at as number <= time || row.user_id !== session.actor) throw new HostError("AUTH_REVOKED"); return { result: replacement, writes: [{ table: "auth_sessions", expectedRevision: row.revision, value: { ...row, revision: (BigInt(row.revision) + 1n).toString(), token_digest: hash(replacement), refresh_generation: (BigInt(String(row.refresh_generation)) + 1n).toString(), expires_at: time + 900000 } }] }; } });
  }
  async logout(session: AuthenticatedSession): Promise<void> { await this.database.transact(this.scope(session.tenant, session.actor), { reads: [{ name: "session", table: "auth_sessions", where: { id: session.sessionId } }], apply: rows => { const row = rows.get("session")![0]; if (!row || row.user_id !== session.actor) throw new HostError("AUTH_REVOKED"); return { result: undefined, writes: [{ table: "auth_sessions", expectedRevision: row.revision, value: { ...row, revision: (BigInt(row.revision) + 1n).toString(), state: "revoked" } }] }; } }); }
  csrf(session: AuthenticatedSession, value: string, origin: string): void { if (origin !== new URL(this.config.redirect_uri).origin || value.length !== session.csrf.length || !timingSafeEqual(Buffer.from(value), Buffer.from(session.csrf))) throw new HostError("AUTH_REVOKED"); }
  private scope(tenant: string, actor: string): TxScope { return { tenant, actor, device: null, observedAt: this.now(), requestId: randomBytes(16).toString("hex"), service: false }; }
  private async verifyIdToken(token: string, nonce: string): Promise<Record<string, unknown>> {
    if (token.length > 32768 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) throw new HostError("AUTH_REVOKED"); const [h, p, signature] = token.split(".") as [string, string, string];
    const header = parseHostBytes(Buffer.from(h, "base64url")) as Record<string, unknown>, claims = parseHostBytes(Buffer.from(p, "base64url")) as Record<string, unknown>;
    if (!["RS256", "EdDSA"].includes(String(header.alg)) || typeof header.kid !== "string" || ["jku", "x5u", "jwk", "crit"].some(k => Object.hasOwn(header, k))) throw new HostError("AUTH_REVOKED");
    const res = await this.fetcher(this.config.jwks_uri, { redirect: "error", signal: AbortSignal.timeout(10000) }); if (!res.ok) throw new HostError("AUTH_REVOKED"); const jwks = await boundedJson(res); const keys = jwks.keys as Array<Record<string, unknown>>;
    if (!Array.isArray(keys) || keys.length > 32) throw new HostError("AUTH_REVOKED"); const candidates = keys.filter(key => key.kid === header.kid && (key.use === undefined || key.use === "sig") && (key.alg === undefined || key.alg === header.alg)); if (candidates.length !== 1) throw new HostError("AUTH_REVOKED");
    const key = createPublicKey({ format: "jwk", key: candidates[0]! }); if (header.alg === "EdDSA" ? key.asymmetricKeyType !== "ed25519" : key.asymmetricKeyType !== "rsa") throw new HostError("AUTH_REVOKED");
    if (!verify(header.alg === "EdDSA" ? null : "RSA-SHA256", Buffer.from(`${h}.${p}`), key, Buffer.from(signature, "base64url"))) throw new HostError("AUTH_REVOKED");
    const now = Math.floor(this.now() / 1000); const aud = claims.aud; if (claims.iss !== this.config.issuer || !(aud === this.config.client_id || Array.isArray(aud) && aud.includes(this.config.client_id) && claims.azp === this.config.client_id) || claims.nonce !== nonce || typeof claims.sub !== "string" || !claims.sub || typeof claims.exp !== "number" || claims.exp <= now || typeof claims.iat !== "number" || claims.iat > now + 30 || typeof claims.nbf === "number" && claims.nbf > now + 30) throw new HostError("AUTH_REVOKED"); return claims;
  }
}
async function boundedJson(response: Response): Promise<Record<string, unknown>> { const reader = response.body?.getReader(); if (!reader) throw new HostError("AUTH_REVOKED"); const chunks: Uint8Array[] = []; let size = 0; for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 1048576) { await reader.cancel(); throw new HostError("CAPACITY_EXHAUSTED"); } chunks.push(part.value); } return parseHostBytes(Buffer.concat(chunks)) as Record<string, unknown>; }
export function redactIdentity(row: StoredEntity): { id: string; revision: string } { return { id: row.id, revision: row.revision }; }

/** DRAFT: only a private channel from the managed Gateway child to signed Anyvia.app may implement this port. */
export type Binding = Readonly<{ nodeId: string; ownerId: "owner"; registrationId: string }>;
export interface AuthenticatedDesktopHost {
  /** False until the real private managed-child channel and signed helper are established. */
  available(): boolean;
  request(value: Readonly<Record<string, unknown>>, signal: AbortSignal): Promise<unknown>;
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export class MacDataProtectionProvider {
  readonly id = "macos-data-protection";
  constructor(private readonly host: AuthenticatedDesktopHost | null, private readonly optedIn = false) {}
  availability(): "available" | "unavailable" { return this.optedIn && this.host?.available() ? "available" : "unavailable"; }
  private async run(operation: "store" | "load" | "remove", binding: Binding, signal: AbortSignal, key?: Buffer): Promise<Record<string, unknown>> {
    if (this.availability() !== "available" || signal.aborted) throw new Error("OS local protection unavailable");
    if (!uuid.test(binding.nodeId) || !uuid.test(binding.registrationId) || binding.ownerId !== "owner" || (operation === "store" && key?.length !== 32)) throw new Error("Invalid local protection binding");
    const request = Object.freeze({ version: 1, operation, ...binding, ...(key ? { key: key.toString("base64") } : {}) });
    const value = await this.host!.request(request, signal);
    if (signal.aborted) throw new Error("Local protection result expired; write outcome may be unknown");
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid local protection response");
    const result = value as Record<string, unknown>;
    if (result.version !== 1 || !Number.isInteger(result.osStatus) || typeof result.state !== "string" || !["ok", "not_found", "conflict", "interaction_required", "unavailable", "invalid_request"].includes(result.state)) throw new Error("Invalid local protection response");
    const expected = operation === "load" && result.state === "ok" ? ["key", "osStatus", "state", "version"] : ["osStatus", "state", "version"];
    if (Object.keys(result).sort().join() !== expected.sort().join() || (result.state === "ok" && result.osStatus !== 0) || (result.state === "not_found" && result.osStatus !== -25300)) throw new Error("Inconsistent local protection response");
    return result;
  }
  async store(binding: Binding, key: Buffer, signal: AbortSignal) { const r = await this.run("store", binding, signal, key); if (r.state !== "ok") throw new Error(`Local protection store: ${r.state}`); }
  async load(binding: Binding, signal: AbortSignal): Promise<Buffer> {
    const r = await this.run("load", binding, signal);
    if (r.state !== "ok" || typeof r.key !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(r.key)) throw new Error("Local protection key unavailable");
    const key = Buffer.from(r.key, "base64"); if (key.length !== 32) { key.fill(0); throw new Error("Invalid protected key length"); } return key;
  }
  async remove(binding: Binding, signal: AbortSignal) { const r = await this.run("remove", binding, signal); return r.state === "ok" || r.state === "not_found" ? "removed" : "retained"; }
}

/** Required application port: begin BEFORE OS await; lock/revoke/dispose invalidate this ticket. */
export interface UnlockTicketPort {
  begin(binding: Binding, revision: number, vaultGeneration: number): unknown;
  finish(ticket: unknown, wrapping: Buffer, envelope: string, binding: Binding): unknown;
  cancel(ticket: unknown): void;
}
export async function useLocalProtection(vault: UnlockTicketPort, provider: MacDataProtectionProvider, binding: Binding, revision: number, generation: number, envelope: string, signal: AbortSignal) {
  const snapshot = Object.freeze({ ...binding }), ticket = vault.begin(snapshot, revision, generation); let wrapping: Buffer | undefined;
  try { wrapping = await provider.load(snapshot, signal); if (signal.aborted) throw new Error("Unlock cancelled"); return vault.finish(ticket, wrapping, envelope, snapshot); }
  finally { wrapping?.fill(0); vault.cancel(ticket); }
}

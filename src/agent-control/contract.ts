/** Effective native evidence, distinct from a requested default or owner grant. */
export interface ControlPolicy {
  filesystem: "read-only" | "workspace-write" | "unrestricted" | "unknown";
  approval: "never" | "interactive" | "unknown";
  network: "disabled" | "enabled" | "unknown";
  externalTools: "unverified";
  source: "create-receipt" | "resume-receipt";
}
export interface NativeTurn { id: string; status: string; items: Array<{ type: string; text?: string }>; itemsView?: string }
export interface NativeThread { id: string; cwd: string; status: { type: string; activeFlags?: string[] }; turns: NativeTurn[]; policy?: ControlPolicy }
export interface AgentControl {
  readonly stopped?: Promise<void>;
  prepare?(): Promise<unknown>;
  onInvalidated?(listener: (threadId: string) => void): void;
  create(cwd: string): Promise<NativeThread>;
  inspect(id: string): Promise<NativeThread>;
  resume(id: string): Promise<NativeThread>;
  lookupTurn(id: string, turn: string): Promise<NativeTurn | null>;
  append(id: string, text: string): Promise<string>;
  steer(id: string, turn: string, text: string): Promise<string>;
  close(): void;
}
export function restrictedPolicy(policy: ControlPolicy | undefined): boolean {
  return policy?.filesystem === "read-only" && policy.approval === "never" && policy.network === "disabled";
}

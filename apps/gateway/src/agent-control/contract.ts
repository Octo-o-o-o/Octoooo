import type { NativeHumanChannel } from "@anyvia/connector-api";
/** Effective native evidence, distinct from a requested default or owner grant. */
export interface ControlPolicy {
  filesystem: "read-only" | "workspace-write" | "unrestricted" | "unknown";
  approval: "never" | "interactive" | "unknown";
  network: "disabled" | "enabled" | "unknown";
  externalTools: "unverified";
  source: "create-receipt" | "resume-receipt";
}
export interface NativeTurn { id: string; status: string; rootTurnId?:string|null; items: Array<{ type: string; id?:string; text?: string; phase?:"commentary"|"partial_answer"|"final_answer"|null }>; itemsView?: string }
export interface NativeThread { id: string; cwd: string; status: { type: string; activeFlags?: string[] }; turns: NativeTurn[]; policy?: ControlPolicy }
export interface AgentControl {
  readonly humanRequests?: NativeHumanChannel | undefined;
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

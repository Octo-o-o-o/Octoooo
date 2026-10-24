export type * from "./native-human.js";
import type { NativeHumanChannel } from "./native-human.js";
export type ConnectorErrorCode = "native_rejected" | "unsupported_capability" | "duplicate_registration" | "target_mismatch";
export class ConnectorError extends Error {
  constructor(readonly code: ConnectorErrorCode, message: string) { super(message); this.name = "ConnectorError"; }
}

export interface TargetRef { host: string; instance: string; target: string }
export interface SessionRef extends TargetRef { id: string }
export interface TurnRef { session: SessionRef; id: string }
export interface TurnState {
  id: string;
  ref: TurnRef;
  status: "running" | "completed" | "failed" | "interrupted" | "unknown";
  result?: string;
  diagnostic: unknown;
}
export interface SessionPolicy {
  filesystem: "read-only" | "workspace-write" | "unrestricted" | "unknown";
  approval: "never" | "interactive" | "unknown";
  network: "disabled" | "enabled" | "unknown";
  source: "create-receipt" | "resume-receipt";
}
export interface SessionState {
  policy?: SessionPolicy | undefined;
  id: string;
  ref: SessionRef;
  availability: "loaded" | "unloaded" | "unknown";
  busy: boolean;
  interaction: boolean;
  appendable: boolean;
  turns: TurnState[];
  diagnostic: unknown;
}
export interface Acceptance { kind: "accepted"; turn: TurnRef }
export interface ControlHandlers {
  create(): Promise<SessionState>;
  inspect(id: string): Promise<SessionState>;
  resume(id: string): Promise<SessionState>;
  lookupTurn(id: string, turn: string): Promise<TurnState | null>;
  append(id: string, text: string): Promise<Acceptance>;
  steer(id: string, turn: string, text: string): Promise<Acceptance>;
}
export type ControlCapability = keyof ControlHandlers;
export class NativeRejected extends ConnectorError {
  constructor() { super("native_rejected", "原生接口明确拒绝请求；未确认送达"); }
}
export class UnsupportedCapability extends ConnectorError {
  constructor(capability: string) { super("unsupported_capability", `Connector 不支持能力: ${capability}`); }
}
/** Local invocation identity must be an existing soleDispatch intent ID, never a native turn. */
export interface InvocationState {invocationId:string;sessionId:string;state:"local_started"|"terminal"|"unknown";remoteAcceptance:"unknown";stopReason?:string}
export interface InvocationControl {
 begin(invocationId:string,sessionId:string,text:string,authorizeWrite:(write:()=>void)=>void):InvocationState;
 inspect(invocationId:string):InvocationState|null;
 cancel(sessionId:string):Promise<{sent:true;remoteStopped:"unknown"}>;
}
export interface ControlConnector {
  authentication?:{methods():Array<{id:string;name:string;mode:"agent"|"terminal";supported:boolean}>;authenticate(methodId:string):Promise<{state:"protocol_completed";account:"unverified"}>};
  readonly invocations?: InvocationControl | undefined;
  readonly humanRequests?: NativeHumanChannel | undefined;
  readonly stopped?: Promise<void> | undefined;
  prepare?(): Promise<unknown>;
  onInvalidated?(listener: (sessionId: string) => void): void;
  id: string;
  target: TargetRef;
  capabilities: readonly ControlCapability[];
  handlers: Partial<ControlHandlers>;
  checkTarget(): void;
  matches(session: SessionState, expectedId?: string): boolean;
  diagnostic(session: SessionState, turn: TurnState | null): unknown;
  close(): void;
}

/** Registration is process-local composition, never an implicit provider fallback. */
export class ConnectorRegistry {
  private readonly connectors = new Map<string, () => ControlConnector>();
  register(key: string, factory: () => ControlConnector): void {
    if (this.connectors.has(key)) throw new ConnectorError("duplicate_registration", "Connector 重复登记");
    this.connectors.set(key, factory);
  }
  connect(key: string): ControlConnector {
    const factory = this.connectors.get(key);
    if (!factory) throw new UnsupportedCapability(key);
    const connector = factory();
    try {
      const known: ControlCapability[] = ["create", "inspect", "resume", "lookupTurn", "append", "steer"];
      for (const capability of new Set([...connector.capabilities, ...Object.keys(connector.handlers)])) {
        if (!known.includes(capability as ControlCapability) || !connector.capabilities.includes(capability as ControlCapability)
          || typeof connector.handlers[capability as ControlCapability] !== "function") throw new UnsupportedCapability(capability);
      }
      return connector;
    } catch (error) { connector.close(); throw error; }
  }
}
export function handler<K extends ControlCapability>(connector: ControlConnector, capability: K): ControlHandlers[K] {
  const fn = connector.handlers[capability];
  if (!connector.capabilities.includes(capability) || !fn) throw new UnsupportedCapability(capability);
  return fn.bind(connector.handlers) as ControlHandlers[K];
}

export function acceptedTurn(connector: ControlConnector, session: string, receipt: Acceptance, expected?: string): string {
  const ref = receipt.turn.session;
  if (receipt.kind !== "accepted" || !receipt.turn.id || (expected !== undefined && receipt.turn.id !== expected)
    || ref.id !== session || ref.host !== connector.target.host || ref.instance !== connector.target.instance || ref.target !== connector.target.target) {
    throw new ConnectorError("target_mismatch", "原生接受回执与目标不匹配，需要核对");
  }
  return receipt.turn.id;
}

export function matchesTurn(connector: ControlConnector, session: string, turn: TurnState, expected: string): boolean {
  const ref = turn.ref.session;
  return turn.id === expected && turn.ref.id === expected && ref.id === session
    && ref.host === connector.target.host && ref.instance === connector.target.instance && ref.target === connector.target.target;
}

/** Check routing identity centrally, in addition to the adapter's native target checks. */
export function matchesSession(connector: ControlConnector, session: SessionState, expected?: string): boolean {
  const ref = session.ref;
  return !!session.id && ref.id === session.id && (expected === undefined || session.id === expected)
    && ref.host === connector.target.host && ref.instance === connector.target.instance && ref.target === connector.target.target
    && connector.matches(session, expected);
}
export type { IntegrationOperationHandle, IntegrationConnector, IntegrationConnectionBinding, ProviderGuarantees } from './integration.js';

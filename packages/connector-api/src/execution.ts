import type { EffectOperation, ExecutionTicket, NativeApproval, Receipt } from "@anyvia/contracts/host";
import { UnsupportedCapability } from "./index.js";

export interface ExecutionCapabilities { protocol: "anyvia.connector.execution/1"; durable_effects: boolean; native_evidence: boolean; approvals: boolean; transparent_side_effect_retries: false; operations: readonly EffectOperation[] }
export interface NativeEvidence { phase: "native_accepted" | "terminal"; outcome: Receipt["outcome"]; native_session_id: string | null; native_turn_id: string | null; native_request_id: string | null; cost: Receipt["cost"]; evidence_digest: string; result?: string }
/** prepare performs no native create/resume/write. The returned write must begin I/O synchronously, without SDK retries. */
export interface PreparedNativeWrite { targetDigest: string; writeNow(ticket: ExecutionTicket, payload: unknown, finalCheck?: () => void): Promise<NativeEvidence>; discard?(): void }
export interface ExecutionConnector {
  id: string; capabilities: ExecutionCapabilities;
  prepare(ticket: ExecutionTicket): Promise<PreparedNativeWrite>;
  query(ticket: ExecutionTicket): Promise<NativeEvidence | null>;
  pendingApproval?(id: string): NativeApproval | null;
  close(): Promise<void>;
}
export function requireExecution(connector: ExecutionConnector, operation: EffectOperation): void {
  const c = connector.capabilities;
  if (c.protocol !== "anyvia.connector.execution/1" || !c.durable_effects || !c.native_evidence || c.transparent_side_effect_retries !== false || !c.operations.includes(operation)) throw new UnsupportedCapability(`execution:${operation}`);
  if (operation === "approval" && (!c.approvals || !connector.pendingApproval)) throw new UnsupportedCapability("native_approval");
}

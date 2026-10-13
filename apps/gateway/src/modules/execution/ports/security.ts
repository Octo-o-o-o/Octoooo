import type { ExecutionTicket } from "@anyvia/contracts/host";

export interface PayloadScope { tenant: string; owner: string; vault: string; object: string; revision: string }
export interface PayloadEncryption {
  seal(scope: PayloadScope, value: unknown): string;
  open(scope: PayloadScope, envelope: string): unknown;
}
export interface TicketSigner { sign(ticket: ExecutionTicket): string; digest(value: unknown): string }
export interface RecoveryAnchor {
  append(tenant: string, id: string, value: unknown): Promise<{ sequence: string; digest: string }>;
  read(tenant: string): Promise<{ complete: boolean; sequence: string; records: Array<{ id: string; value: unknown }> }>;
}

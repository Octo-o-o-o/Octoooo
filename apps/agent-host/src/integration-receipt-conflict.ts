import {HostError} from '@anyvia/contracts/host';

/** Local diagnostics only. These labels never carry receipt values and do not
 * alter the wire error code, rejection rule, receipt identity or stored rows. */
export type IntegrationReceiptConflictReason =
  | 'stored_receipt_integrity' | 'pending_receipt_integrity' | 'incoming_receipt_integrity'
  | 'native_receipt_integrity' | 'native_binding_mismatch' | 'journal_binding_mismatch'
  | 'query_binding_mismatch' | 'query_identity_changed' | 'query_revision_regression'
  | 'same_revision_changed' | 'terminal_state_regression' | 'delivery_state_regression'
  | 'final_billing_regression' | 'known_native_id_changed'
  | 'target_rejected' | 'target_task_changed' | 'target_run_changed';

const reasons = new WeakMap<object, IntegrationReceiptConflictReason>();

export function receiptConflict(reason: IntegrationReceiptConflictReason): HostError {
  const error = new HostError('RECEIPT_CONFLICT');
  reasons.set(error, reason);
  return error;
}

/** Preserve the original exception object. Only an actual protocol receipt
 * conflict is annotated; authentication, decoding and I/O errors stay intact. */
export function withReceiptConflictReason<T>(reason: IntegrationReceiptConflictReason, read: () => T): T {
  try { return read(); }
  catch (error) {
    if (error instanceof HostError && error.code === 'RECEIPT_CONFLICT' && !reasons.has(error)) reasons.set(error, reason);
    throw error;
  }
}

/** WeakMap lookup reads no properties/getters from an arbitrary thrown value. */
export function integrationReceiptConflictReason(error: unknown): IntegrationReceiptConflictReason | null {
  return error !== null && (typeof error === 'object' || typeof error === 'function') ? reasons.get(error) ?? null : null;
}

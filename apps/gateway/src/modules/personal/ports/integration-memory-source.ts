import type {IntegrationMemoryRecoveryHead} from '@anyvia/contracts/integration-memory-source';

/** In-process original observation. The final guard is deliberately not a
 * serialized token; original state must still match after every await. */
export interface OriginalMemoryRecoveryObservation {
  readonly head:Readonly<IntegrationMemoryRecoveryHead>;
  assertCurrent():void;
}
export interface OriginalMemoryRecoveryAuthority {
  memorySourceHead():Promise<OriginalMemoryRecoveryObservation>;
}

import type {IntegrationMemoryPrivateRequest,IntegrationMemoryPrivateResponse} from '@anyvia/contracts/integration-memory-private-exchange';
import type {IntegrationSourceExecutionIdentity} from '../../execution/ports/integration.js';

/** Internal Original-authority result, never a portable authorization token.
 * A transport must revalidate after its awaits and invoke the synchronous
 * guard immediately before its actual response write. */
export interface OriginalMemoryPrivateAuthorization {
  readonly response:IntegrationMemoryPrivateResponse;
  readonly executionIdentity:Readonly<IntegrationSourceExecutionIdentity>;
  revalidate():Promise<void>;
  assertCurrent():void;
}
export interface OriginalMemoryPrivateAuthority {
  authorize(request:IntegrationMemoryPrivateRequest):Promise<OriginalMemoryPrivateAuthorization>;
}

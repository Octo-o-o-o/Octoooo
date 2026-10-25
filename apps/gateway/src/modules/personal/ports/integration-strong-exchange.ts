import type {IntegrationStrongRequest,IntegrationStrongResponse} from '@anyvia/contracts/integration-strong-auth';
import type {IntegrationSourceExecutionIdentity} from '../../execution/ports/integration.js';
/** Internal Original authority guard. A serialized response alone does not
 * authorize the subsequent transport write or Native journal acceptance. */
export interface OriginalIntegrationStrongAuthorization {
 readonly response:IntegrationStrongResponse;
 readonly executionIdentity:Readonly<IntegrationSourceExecutionIdentity>;
 revalidate():Promise<void>;
 assertCurrent():void;
}
export interface OriginalIntegrationStrongAuthority {
 authorize(request:IntegrationStrongRequest):Promise<OriginalIntegrationStrongAuthorization>;
}

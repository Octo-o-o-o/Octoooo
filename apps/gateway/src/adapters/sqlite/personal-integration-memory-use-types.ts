import type {IntegrationMemorySourceResponse} from '@anyvia/contracts/integration-memory-source-transport';
import type {IntegrationMemoryPrivateResponse,IntegrationMemoryPrivateRequest} from '@anyvia/contracts/integration-memory-private-exchange';
import type {PersonalWriteBoundary} from '@anyvia/contracts/types';
import type {DataPrincipal,IntegrationDataUse} from './data-access-types.js';

export interface OriginalMemoryUseIdentity {connectionId:string;nativeInstanceId:string;kind:'preflight'|'use';useOperationId:string;sourceAuthorityId?:string}
export interface OriginalMemoryUseInput {
  /** Absent is the unchanged legacy Source/1 journal. The explicit private
   * profile cannot be retagged into that decoder or replayed as another use. */
  wireProfile?:'anyvia.integration.memory-source-exchange/2';
  privatePurpose?:string;
  identity:OriginalMemoryUseIdentity;sourceRequestId:string;requestDigest:string;spaceId:string;use:IntegrationDataUse;
  recipient:DataPrincipal;contextIds:string[];expected:PersonalWriteBoundary;
}
export interface ContextBinding {id:string;digest:string;byteLength:number;processorGrantId:string;processorGrantRevision:number;disclosureGrantId:string;disclosureGrantRevision:number}
export interface OriginalMemoryStatusRecord {
  sourceRequestId:string;requestDigest:string;state:'reserved'|'released'|'revoked';createdAt:number;
  request:IntegrationMemoryPrivateRequest|null;response:IntegrationMemoryPrivateResponse|null;responseDigest:string|null;
}
export interface OriginalMemoryUseRecord {
  format:'anyvia.personal.integration-memory-use/1';id:string;revision:number;
  inputDigest:string;requestDigest:string;sourceRequestId:string;state:'reserved'|'released'|'revoked';
  input:OriginalMemoryUseInput;contexts:ContextBinding[];createdAt:number;
  response:IntegrationMemorySourceResponse|IntegrationMemoryPrivateResponse|null;responseDigest:string|null;
  /** Raw Original request is a revocable cache, outside immutable accounting
   * input. Absent is a retained older minimal receipt, not permission. */
  privateRequest?:IntegrationMemoryPrivateRequest|null;
  /** Fresh challenge receipts have their own immutable request identity.
   * Raw status/proof caches are purged with the original data context. */
  privateStatuses?:OriginalMemoryStatusRecord[];
}

import {HostError} from '@anyvia/contracts/host';
import {integrationVersionForSchema} from '@anyvia/contracts/integration-history';
import {INTEGRATION_MEMORY_PRIVATE_PROFILE,integrationMemoryPrivateRequestDigest} from '@anyvia/contracts/integration-memory-private-exchange';
import type {OriginalMemoryUseRecord} from './personal-integration-memory-use-types.js';
import {assertOriginalPrivateStatusJournal} from './personal-integration-memory-status-binding.js';

/** Authentication of retained opaque original bytes, never new admission.
 * Positive use/status still requires the current strict decoder, Native
 * signature/policy, original DataAccess and fresh independent Recovery. */
export function assertOriginalPrivateJournal(value:OriginalMemoryUseRecord):void {
  assertOriginalPrivateStatusJournal(value);
  const request=value.privateRequest,input=value.input;
  if(request===undefined)return; // Retained pre-Use4 minimal receipt only.
  if(request===null){if(value.state!=='revoked')throw new HostError('RESTORE_QUARANTINED');return;}
  if(input.wireProfile!==INTEGRATION_MEMORY_PRIVATE_PROFILE||request.format!=='anyvia.integration.memory-source-request/2'||integrationVersionForSchema(request.schemaDigest)!==request.contractVersion||!input.identity.sourceAuthorityId||input.identity.sourceAuthorityId!==request.sourceAuthorityId||request.payloadDigest!==integrationMemoryPrivateRequestDigest(request)||request.payloadDigest!==input.requestDigest||request.sourceRequestId!==input.sourceRequestId||request.connectionId!==input.identity.connectionId||request.octodeskInstanceId!==input.identity.nativeInstanceId||request.payload.kind==='status'||request.payload.projection.useOperationId!==input.identity.useOperationId||request.payload.purpose!==input.privatePurpose||request.payload.receiver.registeredRecipientId!==input.recipient.sessionId)throw new HostError('RESTORE_QUARANTINED');
}

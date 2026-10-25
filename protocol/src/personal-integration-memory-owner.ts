import type {IntegrationMemoryReceiverRegistration,IntegrationMemorySigningKey} from './integration-memory-types.js';
import type {MemoryNamespace} from './integration-domain.js';
import type {PersonalIntegrationDataUse} from './types.js';

/** Same-origin Owner presentation only; no receipt below is execution proof. */
export interface PersonalMemoryReceiver {id:string;revision:number;state:'active'|'revoked';connectionId:string;receiver:IntegrationMemoryReceiverRegistration;pendingStops:number;sourceOperationId:string;stops:Array<{operationId:string;expectedRegistrationRevision:number;state:'required'|'unknown'|'confirmed';reason:'configuration_replaced'|'revoked'}>}
export interface PersonalMemoryKey {id:string;revision:number;state:'active'|'revoked';operationId:string;spaceId:string;sourceAuthorityId:string;sourceNamespaces:MemoryNamespace[];key:IntegrationMemorySigningKey}
export interface PersonalMemorySource {operationId:string;packetId:string;sourceMappingRevision:number;identities:Array<{sourceAccessRef:string;deliveryId:string}>;engineUse:'not_observed'}
export interface PersonalMemoryPreparation {operationId:string;spaceId:string;hostPrincipalId:string;modelPrincipalId:string;entries:Array<{recordId:string;hostContextId:string;modelContextId:string}>}
export type PersonalMemoryDirectRequest=
 |{action:'memory.receivers.list'|'memory.sources.list';connectionId:string;after:string|null}
 |{action:'memory.receivers.approve'|'memory.receivers.approveAuthority';connectionId:string;operationId:string;registeredRecipientId:string;expectedRevision:number}
 |{action:'memory.receivers.revoke';id:string;expectedRevision:number;operationId:string}
 |{action:'memory.keys.list';spaceId:string;after:string|null}
 |{action:'memory.keys.create';operationId:string;spaceId:string;notAfter:number}
 |{action:'memory.keys.revoke';id:string;expectedRevision:number}
 |{action:'memory.sources.prepare';input:PersonalMemoryPreparation}
 |{action:'memory.sources.get';connectionId:string;operationId:string}
 |{action:'memory.sources.bind';operationId:string;sourceAccessRef:string;principalId:string;contextId:string;use:PersonalIntegrationDataUse;expectedRevision:number};
export type PersonalMemoryDirectResult=
 |{kind:'memory_receivers';items:PersonalMemoryReceiver[];next:string|null}
 |{kind:'memory_receiver';value:PersonalMemoryReceiver}
 |{kind:'memory_receiver_revoked';accepted:true;operationId:string;payloadDigest:string;registrationId:string;revokedAtRevision:number;stopIntentRecorded:true;nativeStopConfirmed:false}
 |{kind:'memory_keys';items:PersonalMemoryKey[];next:string|null}
 |{kind:'memory_key';value:PersonalMemoryKey}
 |{kind:'memory_sources';items:PersonalMemorySource[];next:string|null}
 |{kind:'memory_source';value:PersonalMemorySource}
 |{kind:'memory_source_bound';sourceAccessRef:string;revision:number};

/** Original metadata only. These intents are neither grants nor Native tasks. */
export type PersonalMemoryMutation=Exclude<PersonalMemoryDirectRequest,
 {action:'memory.receivers.list'|'memory.sources.list'}|{action:'memory.keys.list'}|{action:'memory.sources.get'}>;
export type PersonalMemoryMutationResult=Extract<PersonalMemoryDirectResult,{kind:'memory_receiver'|'memory_receiver_revoked'|'memory_key'|'memory_source'|'memory_source_bound'}>;
export interface PersonalMemoryIntent {id:string;revision:number;connectionId:string;action:PersonalMemoryMutation['action'];operationId:string|null;inputDigest:string;state:'staged'|'unknown'|'confirmed'|'cancelled';createdAt:number;updatedAt:number;result:PersonalMemoryMutationResult|null}
export type PersonalMemoryOwnerRequest=Exclude<PersonalMemoryDirectRequest,PersonalMemoryMutation>
 |{action:'memory.intents.stage';id:string;connectionId:string;input:PersonalMemoryMutation}
 |{action:'memory.intents.get'|'memory.intents.reconcile'|'memory.intents.lookup';id:string}
 |{action:'memory.intents.list';connectionId:string;after:string|null}
 |{action:'memory.intents.execute'|'memory.intents.cancel';id:string;expectedRevision:number};
export type PersonalMemoryOwnerResult=PersonalMemoryDirectResult
 |{kind:'memory_intent_absent';id:string}
 |{kind:'memory_intent';value:PersonalMemoryIntent}
 |{kind:'memory_intents';items:PersonalMemoryIntent[];next:string|null};

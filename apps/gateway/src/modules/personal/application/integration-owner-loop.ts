import {HostError,identifier} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import type {PersonalIntegrationLoopCreationDraft} from '@anyvia/contracts/personal-execution';
import type {IntegrationActor,IntegrationConnectionReference,IntegrationDraft} from '../ports/integration.js';

/** A pending creation identity, not an existing Native root. The caller must
 * submit this exact draft through Original IntegrationCommands, whose atomic
 * staging persists the root and complete lease BEFORE any Execution call.
 * Repeating an operation never allocates another root or extends its lease. */
export function compileOwnerLoopCreation(actor:IntegrationActor,c:IntegrationConnectionReference,input:PersonalIntegrationLoopCreationDraft):IntegrationDraft{
 const value=structuredClone(input);identifier(value.operationId);
 if(actor.originalScopeGrantId||actor.scope.service||!actor.scope.session||actor.scope.tenant!==c.tenantId||actor.scope.actor!==c.actorId||actor.scope.device!==c.deviceId||value.connectionId!==c.connectionId)throw new HostError('AUTH_REVOKED');
 if(value.operation!=='loop.create'||value.objectId!==null||value.expectedRevision!==null||!value.payload?.lease||Object.hasOwn(value.payload.lease,'rootId')||Object.hasOwn(value.payload.lease,'leaseId'))throw new HostError('INVALID_REQUEST');
 const identity=integrationDigest([c.tenantId,c.actorId,c.deviceId,c.connectionId,c.connectionEpoch,value.operationId]).slice(7);
 return{...value,payload:{...value.payload,lease:{...value.payload.lease,rootId:'owner-loop:'+identity,leaseId:'owner-loop-lease:'+identity}}};
}

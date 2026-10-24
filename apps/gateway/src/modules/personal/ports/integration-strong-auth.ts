import {HostError} from '@anyvia/contracts/host';
import type {IntegrationOperation,IntegrationPayloads} from '@anyvia/contracts/integration';
import type {IntegrationActor,IntegrationConnectionReference,IntegrationDraft} from './integration.js';

export type IntegrationStrongOperation={ [K in IntegrationOperation]:IntegrationPayloads[K] extends {strongAuthRef:string}?K:never }[IntegrationOperation];
/** Kept exhaustive by the actual current payload types. A nonempty ref and a
 * transport signature never satisfy this ORIGINAL authentication contract. */
const operations:Record<IntegrationStrongOperation,true>={
  'connection.approve':true,'connection.rotate':true,'connection.revoke':true,'connection.drain':true,
  'session.bind':true,'plan.resume':true,'loop.resume':true,'loop.reviseBudgets':true,
  'schedule.catchUp':true,'memory.review':true,'memory.apply':true,'memory.correct':true,'memory.forget':true,'artifacts.patch':true,
};
export function integrationNeedsStrongAuthentication(operation:IntegrationOperation):operation is IntegrationStrongOperation{return Object.hasOwn(operations,operation);}
/** Implemented by the existing Personal WebAuthn authority and ORIGINAL
 * domain challenge in the same Personal DB, never an additional grant store.
 * All functions are synchronous at the existing Original transaction boundary. */
export interface OriginalIntegrationStrongAuthentication {
  usesDatabase(db:unknown):boolean;
  assert(actor:IntegrationActor,connection:IntegrationConnectionReference,draft:IntegrationDraft):void;
  consume(actor:IntegrationActor,connection:IntegrationConnectionReference,draft:IntegrationDraft,dispatchId:string):void;
}
export function assertOriginalIntegrationStrongAuthentication(authority:OriginalIntegrationStrongAuthentication|undefined,method:'assert'|'consume',actor:IntegrationActor,connection:IntegrationConnectionReference,draft:IntegrationDraft,dispatchId?:string):void{
  if(!integrationNeedsStrongAuthentication(draft.operation))return;
  const action=authority?.[method];if(typeof action!=='function'||action.constructor.name==='AsyncFunction')throw new HostError('CAPABILITY_UNVERIFIED');
  const result=action.call(authority,structuredClone(actor),structuredClone(connection),structuredClone(draft),dispatchId!);
  if(result!==undefined)throw new HostError('AUTH_REVOKED');
}

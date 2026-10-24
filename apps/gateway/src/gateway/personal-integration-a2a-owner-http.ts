import {HostError} from '@anyvia/contracts/host';
import {integrationOpaqueToken} from '@anyvia/contracts/integration-digest';
import type {PersonalA2AOwnerRequest,PersonalA2ACredentialInput} from '@anyvia/contracts/personal-execution';
import {assertOnlyKeys,requireObject,requireText} from './validation.js';

/** Owner structure only. Original credentials validate the current connection,
 * scope and budget before any secret/preparation can be persisted. */
export function parsePersonalA2AOwner(body:Record<string,unknown>,action:string):PersonalA2AOwnerRequest{
 if(action==='a2a.prepare'){
  assertOnlyKeys(body,['action','expected','csrf','input']);const i=requireObject(body.input);
  assertOnlyKeys(i,['id','clientId','name','connectionId','workspaceId','publicKey','operations','budget','commandTtlMs','expiresAt']);
  const key=requireObject(i.publicKey);assertOnlyKeys(key,['kty','crv','x','y']);
  if(key.kty!=='EC'||key.crv!=='P-256'||!Array.isArray(i.operations)||i.operations.length<1||i.operations.length>100||!i.operations.every(v=>typeof v==='string')||!Number.isSafeInteger(i.commandTtlMs)||!Number.isSafeInteger(i.expiresAt))throw new HostError('INVALID_REQUEST');
  return{action,input:{id:requireText(i.id,'id',128),clientId:requireText(i.clientId,'clientId',128),name:requireText(i.name,'name',100),connectionId:requireText(i.connectionId,'connectionId',256),workspaceId:integrationOpaqueToken(i.workspaceId),publicKey:{kty:'EC',crv:'P-256',x:requireText(key.x,'x',43),y:requireText(key.y,'y',43)},operations:i.operations as PersonalA2ACredentialInput['operations'],budget:requireObject(i.budget) as unknown as PersonalA2ACredentialInput['budget'],commandTtlMs:Number(i.commandTtlMs),expiresAt:Number(i.expiresAt)}};
 }
 if(action==='a2a.list'){
  assertOnlyKeys(body,['action','expected','csrf','connectionId']);return{action,connectionId:requireText(body.connectionId,'connectionId',256)};
 }
 if(action==='a2a.revoke'){
  assertOnlyKeys(body,['action','expected','csrf','connectionId','id','expectedRevision']);
  if(!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<1)throw new HostError('INVALID_REQUEST');
  return{action,connectionId:requireText(body.connectionId,'connectionId',256),id:requireText(body.id,'id',128),expectedRevision:Number(body.expectedRevision)};
 }
 throw new HostError('INVALID_REQUEST');
}

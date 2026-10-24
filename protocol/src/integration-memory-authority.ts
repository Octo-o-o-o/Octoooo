import type {IntegrationMemoryAuthorityImportPolicy,IntegrationMemoryAuthorityReceipt,IntegrationMemoryAuthorityState} from './integration-memory-types.js';
export type {IntegrationMemoryAuthorityImportPolicy,IntegrationMemoryAuthorityReceipt,IntegrationMemoryAuthorityState} from './integration-memory-types.js';
import {sign,verify,type KeyObject} from 'node:crypto';
import {HostError,canonicalHost} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import {INTEGRATION_CONTRACT_VERSION} from './integration-domain.js';
import {integrationDigest,integrationKeyFingerprint} from './integration-canonical.js';
import {integrationCurrentSchemaDigest} from './integration-history-runtime.js';
import {assertIntegrationMemoryAuthorityRegistration,type IntegrationMemoryAuthorityRegistration} from './integration-memory-lifecycle.js';
function reject():never{throw new HostError('AUTH_REVOKED');}
function decode<T>(name:string,input:unknown):T{if(Buffer.byteLength(canonicalHost(input))>1048576||!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/'+name)(input))throw new HostError('INVALID_REQUEST');return input as T;}
export const decodeIntegrationMemoryAuthorityReceipt=(input:unknown)=>decode<IntegrationMemoryAuthorityReceipt>('memory-authority-receipt',input);
export const decodeIntegrationMemoryAuthorityState=(input:unknown)=>decode<IntegrationMemoryAuthorityState>('memory-authority-state',input);
export function integrationMemoryAuthorityPolicyDigest(policy:IntegrationMemoryAuthorityImportPolicy|Extract<IntegrationMemoryAuthorityRegistration,{format:'anyvia.integration.memory-authority-registration/3'}>):string {
  return integrationDigest(Object.fromEntries(Object.entries(policy).filter(([name])=>!['format','registrationId','revision'].includes(name))));
}
export function signIntegrationMemoryAuthorityReceipt(input:Omit<IntegrationMemoryAuthorityReceipt,'signature'>,key:KeyObject):IntegrationMemoryAuthorityReceipt {
  const value=structuredClone(input);return decodeIntegrationMemoryAuthorityReceipt({...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
/** Durable historical Native fact only, not freshness, a data grant, UV/MFA
 * evidence or a reusable operator approval. Current activation must query the
 * original Native slot through its authenticated fresh binding and Recovery. */
export function verifyIntegrationMemoryAuthorityReceipt(input:unknown,expected:{instanceId:string;instanceFingerprint:string;connectionId:string;connectionEpoch:string;sourceAuthorityId:string},key:KeyObject):IntegrationMemoryAuthorityReceipt {
  const value=decodeIntegrationMemoryAuthorityReceipt(input),r=assertIntegrationMemoryAuthorityRegistration(value.registration);
  if(value.contractVersion!==INTEGRATION_CONTRACT_VERSION||value.schemaDigest!==integrationCurrentSchemaDigest()||key.type!=='public'||key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==expected.instanceFingerprint||value.instanceId!==expected.instanceId||value.instanceFingerprint!==expected.instanceFingerprint||value.connectionId!==expected.connectionId||value.connectionEpoch!==expected.connectionEpoch||r.issuerAuthorityId!==expected.sourceAuthorityId||value.policyDigest!==integrationMemoryAuthorityPolicyDigest(value.registration))reject();
  if(value.action==='import'?(value.previousRevision!==null||value.registration.revision!=='1'||value.state!=='active'):(value.previousRevision===null||BigInt(value.registration.revision)!==BigInt(value.previousRevision)+1n||value.state!==(value.action==='revoke'?'revoked':'active')))reject();
  if(r.format!=='anyvia.integration.memory-authority-registration/3'||r.statusTransport.kind==='host_outbox'&&(r.statusTransport.connectionId!==value.connectionId||r.statusTransport.connectionEpoch!==value.connectionEpoch))reject();
  const {signature,...unsigned}=value;if(!verify(null,Buffer.from(canonicalHost(unsigned)),key,Buffer.from(signature,'base64url')))reject();return structuredClone(value);
}
/** expected values come from the original scoped command/current connection;
 * observedAt alone is not trusted freshness without the real response nonce. */
export function verifyIntegrationMemoryAuthorityState(input:unknown,expected:Parameters<typeof verifyIntegrationMemoryAuthorityReceipt>[1]&{registrationId?:string|null},key:KeyObject,now:number):IntegrationMemoryAuthorityState {
  const value=decodeIntegrationMemoryAuthorityState(input);if(key.type!=='public'||key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==expected.instanceFingerprint)reject();
  for(const field of ['instanceId','instanceFingerprint','connectionId','connectionEpoch','sourceAuthorityId']as const)if(value[field]!==expected[field])reject();
  if(!Number.isSafeInteger(now)||now<0||value.observedAt>now+1000||value.observedAt<now-30000)reject();
  if(value.receipt){const receipt=verifyIntegrationMemoryAuthorityReceipt(value.receipt,expected,key);if(receipt.state!==value.state||receipt.committedAt>value.observedAt+1000||expected.registrationId&&receipt.registration.registrationId!==expected.registrationId)reject();}
  return structuredClone(value);
}

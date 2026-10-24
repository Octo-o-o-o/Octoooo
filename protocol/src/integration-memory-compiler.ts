import type {IntegrationMemoryCompilerState,IntegrationMemoryCompilerExpected} from './integration-memory-types.js';
export type {IntegrationMemoryCompilerState,IntegrationMemoryCompilerExpected} from './integration-memory-types.js';
import {createPublicKey,sign,verify,type KeyObject} from 'node:crypto';
import {HostError,canonicalHost} from './host.js';
import {schemaValidatorFor} from './schema-runtime.js';
import {INTEGRATION_CONTRACT_VERSION} from './integration-domain.js';
import {integrationCurrentSchemaDigest} from './integration-history-runtime.js';
import {integrationDigest,integrationKeyFingerprint} from './integration-canonical.js';
import {decodeIntegrationMemoryCompilerRegistration,integrationMemoryReceiverBindingDigest,assertIntegrationMemoryReceiver} from './integration-memory-lifecycle.js';
import {INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS,type IntegrationMemorySourceStatusObservation} from './integration-memory-source.js';
function reject():never{throw new HostError('AUTH_REVOKED');}
export function decodeIntegrationMemoryCompilerState(input:unknown):IntegrationMemoryCompilerState {
  if(Buffer.byteLength(canonicalHost(input))>1048576||!schemaValidatorFor('https://anyvia.octoooo.com/spec/integration/1.1/memory-compiler-state')(input))throw new HostError('INVALID_REQUEST');
  return structuredClone(input) as IntegrationMemoryCompilerState;
}
export function signIntegrationMemoryCompilerState(input:Omit<IntegrationMemoryCompilerState,'signature'>,key:KeyObject):IntegrationMemoryCompilerState {
  const value=structuredClone(input);if(key.type!=='private'||key.asymmetricKeyType!=='ed25519')reject();
  return decodeIntegrationMemoryCompilerState({...value,signature:sign(null,Buffer.from(canonicalHost(value)),key).toString('base64url')});
}
/** This is an observation verifier only. Its expected bindings/nonce must come
 * from current ORIGINAL source policy plus a durable outbound command. Do not
 * cache it as permission or approve a compiler supplied by an incoming proof. */
export function verifyIntegrationMemoryCompilerState(input:unknown,expected:IntegrationMemoryCompilerExpected,key:KeyObject,observation:IntegrationMemorySourceStatusObservation):IntegrationMemoryCompilerState {
  const value=decodeIntegrationMemoryCompilerState(input),o=observation,margin=INTEGRATION_MEMORY_CLOCK_UNCERTAINTY_MS;
  if(value.contractVersion!==INTEGRATION_CONTRACT_VERSION||value.schemaDigest!==integrationCurrentSchemaDigest()||key.type!=='public'||key.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(key)!==expected.instanceFingerprint)reject();
  for(const name of ['instanceId','instanceFingerprint','sourceAuthorityId','sourceRegistrationId','sourceRegistrationRevision','connectionId','connectionEpoch','compilerRegistrationId','requestNonce'] as const)if(value[name]!==expected[name])reject();
  if(!Number.isSafeInteger(o.requestStartedAt)||!Number.isSafeInteger(o.responseReceivedAt)||o.requestStartedAt<0||o.responseReceivedAt<o.requestStartedAt||!Number.isFinite(o.monotonicElapsedMs)||o.monotonicElapsedMs<0)reject();
  const latest=o.responseReceivedAt+margin,elapsed=Math.max(o.monotonicElapsedMs,o.responseReceivedAt-o.requestStartedAt);
  if(value.observedAt<o.requestStartedAt-margin||value.observedAt>latest||value.expiresAt<=latest||value.expiresAt<=value.observedAt||value.expiresAt-value.observedAt>30000||elapsed>=value.expiresAt-value.observedAt)reject();
  const {signature,...unsigned}=value;if(!verify(null,Buffer.from(canonicalHost(unsigned)),key,Buffer.from(signature,'base64url')))reject();
  if(value.registeredRecipientId!==expected.receiver.registeredRecipientId)reject();
  if(value.state==='active'){
    const receiver=assertIntegrationMemoryReceiver(expected.receiver,latest),r=decodeIntegrationMemoryCompilerRegistration(value.registration);
    if(receiver.subject.kind==='cloud'||!receiver.purposes.includes(expected.purpose)||value.recipientBindingDigest!==integrationMemoryReceiverBindingDigest(receiver)||r.registrationId!==value.compilerRegistrationId||r.revision!==value.compilerRegistrationRevision||integrationDigest(r.subject)!==integrationDigest(receiver.subject)||r.targetRecipientIds.length!==1||r.targetRecipientIds[0]!==receiver.registeredRecipientId||r.purposes.length!==1||r.purposes[0]!==expected.purpose||new Set(r.keys.map(k=>k.kid)).size!==r.keys.length||new Set(r.keys.map(k=>k.fingerprint)).size!==r.keys.length)reject();
    let current=false;
    for(const registered of r.keys){
      let actual:KeyObject;try{actual=createPublicKey(registered.publicKey);}catch{reject();}
      if(actual.asymmetricKeyType!=='ed25519'||integrationKeyFingerprint(actual)!==registered.fingerprint||registered.notAfter<=registered.notBefore)reject();
      if(registered.revokedAt===null&&registered.notBefore<=value.observedAt&&registered.notAfter>=value.expiresAt)current=true;
    }
    if(!current)reject();
  }else if(value.registration!==null||value.recipientBindingDigest!==null)reject();
  return value;
}

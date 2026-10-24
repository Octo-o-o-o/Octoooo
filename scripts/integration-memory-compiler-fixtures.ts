import {integrationDigest} from '../protocol/src/integration-digest.js';
import {INTEGRATION_CONTRACT_VERSION} from '../protocol/src/integration-domain.js';
import {signIntegrationMemoryCompilerState,type IntegrationMemoryCompilerState} from '../protocol/src/integration-memory-compiler.js';
import {integrationMemoryReceiverBindingDigest} from '../protocol/src/integration-memory-lifecycle.js';
import {memorySourceTransportFixtureKey} from './integration-memory-source-transport-fixtures.js';
import {memoryNativeScopeFixtures} from './integration-memory-native-scope-fixtures.js';
import type {IntegrationCommand} from '../protocol/src/integration.js';

export function memoryCompilerFixtures(schemaDigest:string,now:number,commands:IntegrationCommand[]){
  const native=memoryNativeScopeFixtures(schemaDigest,now,commands),sample=native.cases.find(c=>c.name==='query')!,receiver=sample.receiver;
  const subject=receiver.subject;if(subject.kind==='cloud')throw Error('PUBLIC Native compiler subject');
  const registration={...native.preflight.compilerRegistration,subject,targetRecipientIds:[receiver.registeredRecipientId],purposes:[receiver.purposes[0]!]};
  const requestNonce=Buffer.from(integrationDigest('PUBLIC Source-own durable compiler nonce').slice(7),'hex').toString('base64url'),key=memorySourceTransportFixtureKey('native');
  const fields:Omit<IntegrationMemoryCompilerState,'signature'>={format:'octodesk.native.memory-compiler-state/1',contractVersion:INTEGRATION_CONTRACT_VERSION,schemaDigest,state:'active',instanceId:native.approval.octodeskInstanceId,instanceFingerprint:native.approval.instanceFingerprint,sourceAuthorityId:sample.registration.issuerAuthorityId,sourceRegistrationId:sample.registration.registrationId,sourceRegistrationRevision:sample.registration.revision,connectionId:native.approval.connectionId,connectionEpoch:native.approval.connectionEpoch,compilerRegistrationId:registration.registrationId,compilerRegistrationRevision:registration.revision,requestNonce,registration,registeredRecipientId:receiver.registeredRecipientId,recipientBindingDigest:integrationMemoryReceiverBindingDigest(receiver),observedAt:now+1000,expiresAt:now+30000};
  const active=signIntegrationMemoryCompilerState(fields,key),revoked=signIntegrationMemoryCompilerState({...fields,state:'revoked',compilerRegistrationRevision:String(BigInt(fields.compilerRegistrationRevision)+1n),registration:null,recipientBindingDigest:null},key);
  const {instanceId,instanceFingerprint,sourceAuthorityId,sourceRegistrationId,sourceRegistrationRevision,connectionId,connectionEpoch,compilerRegistrationId}=fields,expected={instanceId,instanceFingerprint,sourceAuthorityId,sourceRegistrationId,sourceRegistrationRevision,connectionId,connectionEpoch,compilerRegistrationId,requestNonce,receiver,purpose:receiver.purposes[0]!};
  const resign=(value:IntegrationMemoryCompilerState)=>{const {signature,...body}=value;void signature;return signIntegrationMemoryCompilerState(body,key);};
  const negativeStates:Array<{reason:string;state:IntegrationMemoryCompilerState}>=[];
  for(const name of ['requestNonce','sourceRegistrationId','sourceAuthorityId','compilerRegistrationId','registeredRecipientId','connectionId'] as const){
    const value=structuredClone(active);value[name]=name==='requestNonce'?Buffer.alloc(32,7).toString('base64url'):'PUBLIC-wrong-'+name;negativeStates.push({reason:'signed-'+name,state:resign(value)});
  }
  for(const name of ['sourceRegistrationRevision','compilerRegistrationRevision','connectionEpoch'] as const){const value=structuredClone(active);value[name]='999';negativeStates.push({reason:'signed-'+name,state:resign(value)});}
  negativeStates.push({reason:'signed-receiver-binding',state:resign({...active,recipientBindingDigest:integrationDigest('PUBLIC-other-original-recipient')})});
  negativeStates.push({reason:'signed-expired',state:resign({...active,observedAt:now-30000,expiresAt:now})});
  negativeStates.push({reason:'signed-too-long',state:resign({...active,expiresAt:now+32000})});
  negativeStates.push({reason:'revoked-compiler-id-substitution',state:resign({...revoked,compilerRegistrationId:'PUBLIC-other-revoked-compiler'})});
  const changed=structuredClone(active);changed.registration!.keys[0]!.revokedAt=now;negativeStates.push({reason:'signed-no-live-compiler-key',state:resign(changed)});
  const purpose=structuredClone(active);purpose.registration!.purposes=['PUBLIC-other-purpose'];negativeStates.push({reason:'signed-purpose',state:resign(purpose)});
  return{meaning:'PUBLIC_SYNTHETIC_ORIGINAL_COMPILER_WIRE_NOT_NATIVE_DB_KEYSTORE_OPERATOR_OR_SOURCE_PERMISSION',active,revoked,expected,publicKey:native.approval.publicKey,observation:{requestStartedAt:now,responseReceivedAt:now+2000,monotonicElapsedMs:2000},negativeStates};
}

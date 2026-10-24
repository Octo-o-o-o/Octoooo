import {createPublicKey} from 'node:crypto';
import {integrationDigest,signIntegrationPairingApproval} from '../protocol/src/integration-digest.js';
import {integrationMemoryReceiverBindingDigest,type IntegrationMemoryNativeSubject} from '../protocol/src/integration-memory-lifecycle.js';
import {integrationMemoryPrivateBoundaryDigest,signIntegrationMemoryPrivateRequest,signIntegrationMemoryPrivateResponse,signIntegrationMemoryPrivateAck,type IntegrationMemoryPrivateRequest} from '../protocol/src/integration-memory-private-exchange.js';
import {projectIntegrationMemoryAuthority} from '../protocol/src/integration-memory-projection.js';
import {memorySourceTransportFixtureKey} from './integration-memory-source-transport-fixtures.js';
import {memoryLifecycleFixtureKey} from './integration-memory-lifecycle-fixtures.js';
import type {memoryPrivateFixtures} from './integration-memory-private-fixtures.js';

/** Public deterministic metadata, not a Native account, registry reader,
 * source-use grant, actual clock measurement or engine invocation. */
export function memoryPrivateCompatibilityFixtures(f:ReturnType<typeof memoryPrivateFixtures>){
  const model=f.uses.find(use=>use.use==='model_send')!,nativeKey=memorySourceTransportFixtureKey('native'),sourceKey=memoryLifecycleFixtureKey('source');
  const unsigned=<T extends {signature:string}>(value:T)=>{const {signature,...body}=value;void signature;return body;};
  const requestSign=(value:IntegrationMemoryPrivateRequest)=>{const {payloadDigest,...body}=unsigned(value);void payloadDigest;return signIntegrationMemoryPrivateRequest(body,nativeKey);};
  const receiverCases=[false,true].map(separate=>{
    const index=separate?1:0,b=structuredClone(model.bundles[index]!),a=f.authorities[index]!,receiver=structuredClone(model.receiver);
    if(receiver.subject.kind!=='native'||receiver.binding.kind!=='native_model'||b.request.payload.kind!=='use')throw Error('PUBLIC actual Native model fixture required');
    receiver.registeredRecipientId='f5893e82-6de2-4262-81f6-878bb328c000';
    const {bindingDigest,scopeDigest,proof,...original}=a.approval;void bindingDigest;void scopeDigest;void proof;
    const approval=signIntegrationPairingApproval({...original,receivers:[receiver.binding.target.modelId],workspaces:separate?[{...receiver.subject.workspace,id:'PUBLIC-transport-B-only',canonicalIdentity:integrationDigest('PUBLIC-B-workspace')}]:original.workspaces},nativeKey);
    const registration={...structuredClone(a.registration),receiverRegistrations:[receiver]},payload=b.request.payload;
    payload.receiver={registeredRecipientId:receiver.registeredRecipientId,revision:receiver.revision,configurationEpoch:receiver.configurationEpoch,bindingDigest:integrationMemoryReceiverBindingDigest(receiver)};
    const snapshot=structuredClone(model.snapshot);snapshot.useBoundaryDigest=integrationMemoryPrivateBoundaryDigest({kind:'use',subject:payload.subject,receiver:payload.receiver,purpose:payload.purpose,use:payload.use,processingLocation:payload.processingLocation,immutablePreparation:payload.immutablePreparation});
    payload.projection=projectIntegrationMemoryAuthority(snapshot,payload.projection.route);
    return{separate,approval,registration,receiver,request:requestSign(b.request)};
  });
  const b=structuredClone(model.bundles[0]!),subject=model.receiver.subject as IntegrationMemoryNativeSubject,snapshot=structuredClone(model.snapshot),root={kind:'plan' as const,id:'PUBLIC-original-native-plan',revision:'9',fence:'4'};
  snapshot.controller={kind:'native_local',localOperationId:'PUBLIC-original-plan-run',nativeAuthorizationId:subject.scopeAuthorizationId,nativeAuthorizationRevision:subject.scopeAuthorizationRevision,root,workspace:subject.workspace,
    lease:{leaseId:'PUBLIC-original-native-plan-lease',rootId:root.id,revision:'3',issuedAt:f.now-1000,expiresAt:b.request.expiresAt+1000,grantRef:subject.scopeAuthorizationId,authorityEpoch:'2',workspace:subject.workspace,operations:['plan.run'],allowedTools:[],recipients:[model.receiver.registeredRecipientId],budget:f.parentCommand.payload.budget,memory:{namespaces:[],purposes:['context'],recipients:[model.receiver.registeredRecipientId],processingLocations:[model.receiver.processingLocation],allowCapture:false,deletionEpoch:'1'},offlinePolicy:'stop_at_safe_point',startNewIterationsWhileDisconnected:false},
    nativeEnvironmentDigest:integrationDigest('PUBLIC original plan environment'),budgetSnapshotDigest:integrationDigest('PUBLIC original plan budget'),approvalSnapshotDigest:integrationDigest('PUBLIC original plan approvals')};
  b.request.payload.projection=projectIntegrationMemoryAuthority(snapshot,b.request.payload.projection.route);
  const planLeaseRequest=requestSign(b.request);
  const clockCases=[-100,100].map(skew=>{
    const original=model.bundles[0]!,request=original.request,response=signIntegrationMemoryPrivateResponse({...unsigned(original.response),issuedAt:request.issuedAt+skew,decision:{kind:'denied',reasonCode:'not_authorized'}},sourceKey);
    const ack=signIntegrationMemoryPrivateAck({...unsigned(f.nativeAck),sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,responseDigest:integrationDigest(response),persistedAt:request.issuedAt+20},nativeKey);
    return{skew,request,response,ack};
  });
  return{meaning:'PUBLIC_SYNTHETIC_RECEIVER_PLAN_CLOCK_NOT_NATIVE_CONFORMANCE',receiverCases,planLeaseRequest,clockCases,nativePublicKey:createPublicKey(nativeKey).export({format:'pem',type:'spki'}).toString()};
}

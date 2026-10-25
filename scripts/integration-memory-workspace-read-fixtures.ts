import {integrationDigest} from '../protocol/src/integration-digest.js';
import {integrationMemoryReceiverBindingDigest,signIntegrationMemorySourceUseProof,type IntegrationMemoryReceiverRegistration} from '../protocol/src/integration-memory-lifecycle.js';
import {integrationMemoryPrivateBoundaryDigest,signIntegrationMemoryPrivateRequest,signIntegrationMemoryPrivateResponse} from '../protocol/src/integration-memory-private-exchange.js';
import {projectIntegrationMemoryAuthority} from '../protocol/src/integration-memory-projection.js';
import {memoryPrivateFixtures} from './integration-memory-private-fixtures.js';
import {memorySourceTransportFixtureKey} from './integration-memory-source-transport-fixtures.js';
import {memoryLifecycleFixtureKey} from './integration-memory-lifecycle-fixtures.js';
/** Original compilation metadata precedes the first body read. This read grant
 * cannot authorize the later provider attempt or its exact final request. */
export function memoryWorkspaceReadFixtures(schemaDigest:string,now:number){
 const f=memoryPrivateFixtures(schemaDigest,now),model=f.uses.find(v=>v.use==='model_send')!,read=f.uses.find(v=>v.use==='read')!,authority=f.authorities[0]!,subject=model.receiver.subject;
 if(subject.kind!=='native')throw Error('PUBLIC Native workspace fixture');
 const receiver:IntegrationMemoryReceiverRegistration={...model.receiver,registeredRecipientId:'PUBLIC-original-workspace-read-receiver',binding:{kind:'native_user',instanceId:subject.instanceId,instanceFingerprint:subject.instanceFingerprint},uses:['read'],processingLocation:'native:'+subject.instanceId};
 const unsigned=<T extends {signature:string}>(value:T)=>{const {signature,...body}=value;void signature;return body;};
 const reference={registeredRecipientId:receiver.registeredRecipientId,revision:receiver.revision,configurationEpoch:receiver.configurationEpoch,bindingDigest:integrationMemoryReceiverBindingDigest(receiver)},purpose=receiver.purposes[0]!;
 const nativeEntity={kind:'compilation' as const,id:'PUBLIC-original-compilation-before-first-read',revision:'1'};
 const snapshot={...structuredClone(model.snapshot),snapshotId:'PUBLIC-original-closed-workspace-read',useOperationId:'PUBLIC-original-compilation-read-use',nativeEntity,useBoundaryDigest:integrationMemoryPrivateBoundaryDigest({kind:'use',subject,receiver:reference,purpose,use:'read',processingLocation:receiver.processingLocation,immutablePreparation:null}),edges:model.snapshot.edges.filter(e=>e.kind==='native_owned'||e.route.sourceAuthorityId===authority.route.sourceAuthorityId)};
 const projection=projectIntegrationMemoryAuthority(snapshot,authority.route),base=model.bundles[0]!,old=read.bundles[0]!;
 const {payloadDigest,...requestBase}=unsigned(base.request);void payloadDigest;
 const request=signIntegrationMemoryPrivateRequest({...requestBase,sourceRequestId:'PUBLIC-original-workspace-read-request',challenge:Buffer.alloc(32,6).toString('base64url'),payload:{kind:'use',projection,subject,receiver:reference,purpose,use:'read',processingLocation:receiver.processingLocation,immutablePreparation:null}},memorySourceTransportFixtureKey('native'));
 if(old.response.decision.kind!=='use')throw Error('PUBLIC read use fixture');
 const proofs=old.response.decision.proofs.map(p=>{const source={...p.source,recipient:receiver.registeredRecipientId,processingLocation:receiver.processingLocation};return signIntegrationMemorySourceUseProof({...unsigned(p),proofId:'PUBLIC-workspace-read-'+p.proofId,useOperationId:snapshot.useOperationId,nativeEntity,subject,immutablePreparation:null,registeredRecipientId:receiver.registeredRecipientId,receiverBindingDigest:integrationMemoryReceiverBindingDigest(receiver),processingLocation:receiver.processingLocation,source,sourceRefDigest:integrationDigest(source)},memoryLifecycleFixtureKey('source'));});
 const response=signIntegrationMemoryPrivateResponse({...unsigned(base.response),sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,challenge:request.challenge,responseId:'PUBLIC-original-workspace-read-response',authorityProjectionDigest:integrationDigest(projection),closedSnapshotDigest:projection.closedSnapshotDigest,decision:{kind:'use',proofs}},memoryLifecycleFixtureKey('source'));
 if(request.payload.kind!=='use')throw Error('PUBLIC read use request');
 const denied=signIntegrationMemoryPrivateRequest({...requestBase,sourceRequestId:'PUBLIC-attempted-read-as-model-send',payload:{...request.payload,kind:'use',use:'model_send'}},memorySourceTransportFixtureKey('native'));
 return{meaning:'PUBLIC_SYNTHETIC_WORKSPACE_READ_BEFORE_COMPILATION_NOT_NATIVE_ACTIVATION',approval:authority.approval,registration:{...authority.registration,receiverRegistrations:[receiver]},receiver,snapshot,request,response,verifyAt:f.verifyAt,negative:{modelSendWithReadReceiver:denied}};
}

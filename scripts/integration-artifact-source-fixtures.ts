import {createHash} from 'node:crypto';
import {integrationDigest,integrationBindingDigest,integrationPayloadDigest} from '../protocol/src/integration-digest.js';
import type {IntegrationCommand} from '../protocol/src/integration.js';
import {projectIntegrationMemoryAuthority,type IntegrationMemoryArtifactController,type IntegrationMemoryOriginalCommandParent} from '../protocol/src/integration-memory-projection.js';
import {signIntegrationMemorySourceUseProof,signIntegrationMemoryAuthorizationStatus,integrationMemoryReceiverBindingDigest} from '../protocol/src/integration-memory-lifecycle.js';
import {integrationMemoryPrivateBoundaryDigest,signIntegrationMemoryPrivateRequest,signIntegrationMemoryPrivateResponse} from '../protocol/src/integration-memory-private-exchange.js';
import {memoryWorkspaceReadFixtures} from './integration-memory-workspace-read-fixtures.js';
import {memoryPrivateFixtures,memoryPrivateFixtureKey} from './integration-memory-private-fixtures.js';
import {memoryLifecycleFixtureKey} from './integration-memory-lifecycle-fixtures.js';
import {memorySourceTransportFixtureKey} from './integration-memory-source-transport-fixtures.js';

/** Public synthetic vectors only. None establish Original DB completeness,
 * a producer's frozen manifest, Source approval or a real Host registration. */
export function artifactSourceFixtures(schemaDigest:string,now:number){
 const f=memoryPrivateFixtures(schemaDigest,now),read=memoryWorkspaceReadFixtures(schemaDigest,now),host=f.uses.find(v=>v.use==='host_transfer')!;
 const unsigned=<T extends {signature:string}>(v:T)=>{const {signature,...body}=v;void signature;return body;};
 const artifact={artifactId:'PUBLIC/native/artifact/😀',revision:'3',digest:integrationDigest('PUBLIC frozen artifact bytes'),producerRunId:'PUBLIC/native/run/😀'};
 const command:IntegrationCommand<'artifacts.read'>={...f.parentCommand,operationId:'PUBLIC-existing-artifact-operation',operation:'artifacts.read',objectId:artifact.artifactId,expectedRevision:artifact.revision,payload:{artifactId:artifact.artifactId,revision:artifact.revision,digest:artifact.digest,offset:0,length:128}};
 command.payloadDigest=integrationPayloadDigest(command);
 const commandBinding=Object.fromEntries(['contractVersion','schemaDigest','connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','workspaceId','operationId','operation','payloadDigest','grantRef','authorityEpoch'].map(k=>[k,command[k as keyof typeof command]])) as IntegrationMemoryOriginalCommandParent['commandBinding'];
 const parent:IntegrationMemoryOriginalCommandParent={effectId:'PUBLIC-existing-artifact-effect',origin:{kind:'personal_dispatch',id:'PUBLIC-existing-artifact-dispatch'},operationId:command.operationId,grantRef:command.grantRef,authorityEpoch:command.authorityEpoch,commandDigest:integrationDigest(command),bindingDigest:integrationBindingDigest(command),commandBinding};
 if(host.receiver.binding.kind!=='native_host')throw Error('PUBLIC Host fixture required');
 host.receiver.binding={...host.receiver.binding,hostId:command.hostId,deviceId:command.deviceId,connectionId:command.connectionId,connectionEpoch:command.connectionEpoch,octodeskInstanceId:command.octodeskInstanceId,hostPublicKeyFingerprint:f.authorities[0]!.approval.hostFingerprint};
 const groups=[{use:'read' as const,receiver:read.receiver,snapshot:read.snapshot,bundles:[{request:read.request,response:read.response}],authorities:[{...f.authorities[0]!,registration:read.registration}]},{...host,authorities:f.authorities}];
 const cases=groups.flatMap(group=>(['original_dispatch','completed_receipt_read'] as const).map(observation=>{
  if(group.receiver.subject.kind!=='native')throw Error('PUBLIC actual workspace receiver fixture required');
  const name=group.use+'-'+observation;
  const receiver=group.receiver,reference={registeredRecipientId:receiver.registeredRecipientId,revision:receiver.revision,configurationEpoch:receiver.configurationEpoch,bindingDigest:integrationMemoryReceiverBindingDigest(receiver)};
  const authorities=group.authorities.map(a=>({...a,registration:{...a.registration,receiverRegistrations:[receiver]}}));
  const controller:IntegrationMemoryArtifactController={kind:'anyvia_artifact_operation',root:{kind:'artifact_operation',id:command.operationId,revision:'2',fence:'4',method:command.operation},lease:null,workspace:group.receiver.subject.workspace,parent,artifact,nativeAuthorizationDigest:integrationDigest('PUBLIC original current artifact read scope'),nativeEnvironmentDigest:integrationDigest('PUBLIC current environment'),budgetSnapshotDigest:integrationDigest('PUBLIC original operation budget'),approvalSnapshotDigest:integrationDigest('PUBLIC original approvals'),...(observation==='original_dispatch'?{observation,resultDigest:null}:{observation,resultDigest:integrationDigest('PUBLIC original completed result')})};
  const nativeEntity={kind:'artifact_operation' as const,id:controller.root.id,revision:controller.root.revision};
  const snapshot={...structuredClone(group.snapshot),snapshotId:'PUBLIC-artifact-snapshot-'+name,commitmentNonce:createHash('sha256').update('PUBLIC artifact nonce '+name).digest('base64url'),useOperationId:'PUBLIC-artifact-use-'+name,nativeEntity,controller,useBoundaryDigest:integrationMemoryPrivateBoundaryDigest({kind:'use',subject:receiver.subject,receiver:reference,purpose:receiver.purposes[0]!,use:group.use,processingLocation:receiver.processingLocation,immutablePreparation:null})};
  const bundles=group.bundles.map((old,index)=>{
   if(old.request.payload.kind!=='use'||old.response.decision.kind!=='use')throw Error('PUBLIC use fixture required');
   const projection=projectIntegrationMemoryAuthority(snapshot,group.authorities[index]!.route),{payloadDigest,...requestBase}=unsigned(old.request);void payloadDigest;
   const request=signIntegrationMemoryPrivateRequest({...requestBase,sourceRequestId:'PUBLIC-artifact-request-'+name+'-'+index,challenge:createHash('sha256').update('PUBLIC artifact challenge '+name+'-'+index).digest('base64url'),payload:{...old.request.payload,projection,receiver:reference,immutablePreparation:null}},memorySourceTransportFixtureKey('native'));
   const key=index?memoryPrivateFixtureKey():memoryLifecycleFixtureKey('source');
   const proofs=old.response.decision.proofs.map(proof=>signIntegrationMemorySourceUseProof({...unsigned(proof),proofId:'PUBLIC-artifact-proof-'+name+'-'+proof.proofId,useOperationId:snapshot.useOperationId,nativeEntity,receiverBindingDigest:reference.bindingDigest,immutablePreparation:null},key));
   const response=signIntegrationMemoryPrivateResponse({...unsigned(old.response),sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,challenge:request.challenge,responseId:'PUBLIC-artifact-response-'+name+'-'+index,authorityProjectionDigest:integrationDigest(projection),closedSnapshotDigest:projection.closedSnapshotDigest,decision:{kind:'use',proofs}},key);
   const proof=proofs[0]!,statusRequest={format:'anyvia.integration.memory-authorization-status-request/2' as const,requestId:'PUBLIC-artifact-status-'+name+'-'+index,nonce:createHash('sha256').update('PUBLIC artifact status nonce '+name+'-'+index).digest('base64url'),proofDigest:integrationDigest(proof),proof};
   const statusQuery=signIntegrationMemoryPrivateRequest({...requestBase,sourceRequestId:'PUBLIC-artifact-status-query-'+name+'-'+index,challenge:createHash('sha256').update('PUBLIC status challenge '+name+'-'+index).digest('base64url'),issuedAt:now+1000,payload:{kind:'status',projection,subject:receiver.subject,receiver:reference,purpose:proof.purpose,caller:controller,originalUseRequestDigest:request.payloadDigest,statusRequest}},memorySourceTransportFixtureKey('native'));
   const status=signIntegrationMemoryAuthorizationStatus({format:'anyvia.integration.memory-authorization-status/2',contractVersion:request.contractVersion,schemaDigest,issuerAuthorityId:proof.issuerAuthorityId,sourceRegistrationId:proof.sourceRegistrationId,sourceRegistrationRevision:proof.sourceRegistrationRevision,kid:proof.kid,requestId:statusRequest.requestId,nonce:statusRequest.nonce,proofDigest:statusRequest.proofDigest,checkStartedAt:now+1000,issuedAt:now+1500,expiresAt:now+25000,authorized:true,authorizationBindingDigest:integrationDigest(unsigned(proof)),sourceWatermarks:[{...proof.sourceWatermark,observedAt:now+1000}],recovery:{...proof.recovery,observedAt:now+1000}},key);
   const statusResponse=signIntegrationMemoryPrivateResponse({...unsigned(response),sourceRequestId:statusQuery.sourceRequestId,requestDigest:statusQuery.payloadDigest,challenge:statusQuery.challenge,responseId:'PUBLIC-artifact-status-response-'+name+'-'+index,decision:{kind:'status',status},issuedAt:now+1500,expiresAt:now+26000},key);
   return{request,response,statusQuery,statusResponse,statusObservation:{requestStartedAt:now+1000,responseReceivedAt:now+2000,monotonicElapsedMs:1000}};
  });
  return{name,use:group.use,receiver,authorities,snapshot,bundles};
 }));
 const negativeRequests=cases.flatMap((c,caseIndex)=>['wrong_parent_instance','producer_as_root','wrong_entity_revision','wrong_status_caller'].map(reason=>{
  const r=structuredClone(reason==='wrong_status_caller'?c.bundles[0]!.statusQuery:c.bundles[0]!.request),controller=r.payload.projection.controller;
  if(controller.kind!=='anyvia_artifact_operation')throw Error('PUBLIC artifact controller');
  if(reason==='wrong_parent_instance')controller.parent.commandBinding.octodeskInstanceId='PUBLIC-other-native-instance';
  if(reason==='producer_as_root')controller.root.id=controller.artifact.producerRunId;
  if(reason==='wrong_entity_revision')r.payload.projection.nativeEntity.revision='99';
  if(reason==='wrong_status_caller'&&r.payload.kind==='status'&&r.payload.caller.kind==='anyvia_artifact_operation')r.payload.caller.root.fence='99';
  const {payloadDigest,...body}=unsigned(r);void payloadDigest;
  return{reason,caseIndex,request:signIntegrationMemoryPrivateRequest(body,memorySourceTransportFixtureKey('native'))};
 }));
 return{meaning:'PUBLIC_SYNTHETIC_ARTIFACT_SOURCE_NOT_ORIGINAL_NATIVE_OR_HOST_ACCEPTANCE',command,artifact,verifyAt:f.verifyAt,cases,negativeRequests};
}

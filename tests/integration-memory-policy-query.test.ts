// Explicit synthetic identity port for component tests; this synchronous
// fixture check is not real Owner/Execution authentication or joint proof.
import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {signIntegrationMemoryAuthorityReceipt,integrationMemoryAuthorityPolicyDigest} from '@anyvia/contracts/integration-memory-authority';
import {integrationMemoryReceiverBindingDigest} from '@anyvia/contracts/integration-memory-lifecycle';
import {integrationMemoryPrivateBoundaryDigest,signIntegrationMemoryPrivateRequest} from '@anyvia/contracts/integration-memory-private-exchange';
import {projectIntegrationMemoryAuthority} from '@anyvia/contracts/integration-memory-projection';
import {decodeIntegrationCommand,decodeIntegrationReceipt} from '@anyvia/contracts/integration';
import {PersonalIntegrationMemoryPolicyQuery} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-policy-query.js';
import {PersonalIntegrationMemoryAuthorityDirectory} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-authority-directory.js';
import {originalExecutionFixture} from './integration-original-execution-fixture.js';
import {memoryPrivateFixtures} from '../scripts/integration-memory-private-fixtures.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
it('uses one durable Original Personal/Execution query for a Native challenge across unknown retries and reads its exact completed receipt',async()=>{
  let time=Date.now();const f=await originalExecutionFixture(time,['memory.sourceAuthorityGet']);try{
    const c=f.connection,wire=memoryPrivateFixtures(golden.schemaDigest,time),registration=structuredClone(wire.authorities[0]!.registration),model=wire.uses.find(x=>x.use==='model_send')!,receiver=structuredClone(model.receiver),snapshot=structuredClone(model.snapshot);
    // Native receiver/Source metadata and accepted-use journal are synthetic
    // ports here. The two SQLite stores, command service, grant, sole effect,
    // final Original dispatch and durable Native receipt path are real.
    if(receiver.subject.kind!=='native'||snapshot.controller.kind!=='anyvia_operation')throw Error('PUBLIC Native receiver/controller fixture');
    receiver.subject.instanceId=c.instanceId;receiver.subject.instanceFingerprint=c.manifest.instanceFingerprint;receiver.purposes=['user-request'];registration.revision='1';registration.receiverRegistrations=[receiver];registration.purposes=receiver.purposes;registration.statusTransport={kind:'host_outbox',connectionId:c.connectionId,connectionEpoch:c.connectionEpoch};
    const {signature:previousSignature,...base}=golden.memoryAuthority.receipts[0];void previousSignature;
    const sourceAuthority=signIntegrationMemoryAuthorityReceipt({...base,instanceId:c.instanceId,instanceFingerprint:c.manifest.instanceFingerprint,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,registration,policyDigest:integrationMemoryAuthorityPolicyDigest(registration),committedAt:time},f.nativeKeys.privateKey);
    const receiverRef={registeredRecipientId:receiver.registeredRecipientId,revision:receiver.revision,configurationEpoch:receiver.configurationEpoch,bindingDigest:integrationMemoryReceiverBindingDigest(receiver)},purpose='user-request',route={sourceAuthorityId:registration.issuerAuthorityId,sourceRegistrationId:registration.registrationId,sourceRegistrationRevision:registration.revision,transport:{connectionId:c.connectionId,connectionEpoch:c.connectionEpoch}};
    snapshot.controller.workspace=receiver.subject.workspace;snapshot.controller.parent.commandBinding.octodeskInstanceId=c.instanceId;
    snapshot.useBoundaryDigest=integrationMemoryPrivateBoundaryDigest({kind:'use',subject:receiver.subject,receiver:receiverRef,purpose,use:'model_send',processingLocation:receiver.processingLocation,immutablePreparation:null});
    snapshot.edges=snapshot.edges.flatMap(edge=>edge.kind==='source_authority'&&edge.route.sourceAuthorityId===registration.issuerAuthorityId?[{...edge,route}]:[]);
    const projection=projectIntegrationMemoryAuthority(snapshot,route),request=signIntegrationMemoryPrivateRequest({format:'anyvia.integration.memory-source-request/2',contractVersion:c.manifest.contractVersion,schemaDigest:c.manifest.schemaDigest,sourceRequestId:'PUBLIC-durable-Native-source-request',sourceAuthorityId:registration.issuerAuthorityId,challenge:'S'.repeat(43),connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,hostId:c.hostId,octodeskInstanceId:c.instanceId,payload:{kind:'use',projection,subject:receiver.subject,receiver:receiverRef,purpose,use:'model_send',processingLocation:receiver.processingLocation,immutablePreparation:null},signer:{kind:'native_instance',instanceFingerprint:c.manifest.instanceFingerprint},issuedAt:time,expiresAt:time+50000},f.nativeKeys.privateKey);
    const actor={...f.actor,originalScopeGrantId:f.grant.id},uses={current:()=>({receipt:{id:'PUBLIC-already-durable-use',sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,state:'reserved' as const,responseDigest:null,nativeUseEvidence:'not_observed' as const},contexts:[]}),privateRequest:()=>structuredClone(request),privateExchange:()=>{throw Error('PUBLIC no status exchange');},currentPrivateStatus:()=>{throw Error('PUBLIC no status request');}},recipients={registeredForNative:()=>({principal:{id:'PUBLIC-synthetic-recipient',revision:1,locality:'remote' as const,providerId:'octodesk',installationId:c.instanceId,hostKeyId:c.approval.hostFingerprint,hostId:c.hostId,connectionId:c.connectionId,sessionId:receiver.registeredRecipientId,audience:'octodesk-integration-memory'},receiver,connection:c,sourceAuthority})},identities={assertCurrent:()=>{},assert:async()=>{},delegatedActor:async(id:string)=>{expect(id).toBe(f.grant.id);return actor;}};
    const directory=new PersonalIntegrationMemoryAuthorityDirectory(f.intents,f.commands,()=>time),query=new PersonalIntegrationMemoryPolicyQuery(recipients,uses,identities,f.commands,directory,()=>time);
    await expect(query.authority(request)).rejects.toThrow('DELIVERY_UNKNOWN');await expect(query.authority(request)).rejects.toThrow('DELIVERY_UNKNOWN');expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    const offers=await f.execution.offer(f.host,f.host.actor);expect(offers).toHaveLength(1);let writes=0;f.commands.finalOffer(offers[0]!,()=>{writes++;});expect(writes).toBe(1);
    const command=decodeIntegrationCommand(offers[0]!.command),state={kind:'memory_source_authority',sourceAuthorityId:registration.issuerAuthorityId,state:'active',instanceId:c.instanceId,instanceFingerprint:c.manifest.instanceFingerprint,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,observedAt:time,receipt:sourceAuthority};
    const nativeReceipt=decodeIntegrationReceipt({...golden.catalogReceipt,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,tenantId:c.tenantId,actorId:c.actorId,operationId:command.operationId,operation:command.operation,payloadDigest:command.payloadDigest,deliveryState:'accepted',executionState:'succeeded',receivedAt:time,result:state,resultDigest:integrationDigest(state)});
    await f.execution.receipt(f.host,f.host.actor,offers[0]!.effectId,nativeReceipt);
    const result=await query.authority(request);result.assertCurrent();expect(result.operationId).toBe(command.operationId);expect(result.evidence.state).toEqual(state);expect((await query.authority(request)).operationId).toBe(command.operationId);expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});expect(f.db.prepare('SELECT count(*) n FROM personal_integration_operations').get()).toEqual({n:1});
    const {signature,payloadDigest,...unsigned}=request;void signature;void payloadDigest;const altered=signIntegrationMemoryPrivateRequest({...unsigned,challenge:'T'.repeat(43)},f.nativeKeys.privateKey);await expect(query.authority(altered)).rejects.toThrow('IDEMPOTENCY_CONFLICT');expect(f.ex.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});
    time+=30000;expect(()=>result.assertCurrent()).toThrow('AUTH_REVOKED');
  }finally{await f.close();}
});

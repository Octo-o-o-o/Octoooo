import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {sourceWriterFixtures} from '../scripts/integration-source-writers-fixtures.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {integrationDigest} from '../protocol/src/integration-digest.js';
import {assertIntegrationMemoryProjectionCoverage} from '../protocol/src/integration-memory-projection.js';
import {assertIntegrationMemoryReceiver} from '../protocol/src/integration-memory-lifecycle.js';
import {verifyIntegrationMemoryPrivateRequest,verifyIntegrationMemoryPrivateResponse,signIntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateTrust} from '../protocol/src/integration-memory-private-exchange.js';
import {assertIntegrationSourceWriterController,verifyIntegrationResultExportPrepared,verifyIntegrationResultExportBody,verifyIntegrationResultExportFinal,verifyIntegrationNativeWriterCommitment,signIntegrationSourceWriter,integrationResultExportBoundaryDigest,decodeIntegrationMessagePersistenceIntent,type IntegrationSourceWriterController,type IntegrationNativeExportPrepared,type IntegrationNativeExportBodyReceipt} from '../protocol/src/integration-source-writers.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const now=1792648800000,f=sourceWriterFixtures(golden.schemaDigest,now),key=memorySourceTransportFixtureKey('native'),publicKey=createPublicKey(key),exported=f.groups[0]!,expected={...f.pin,intent:exported.prepared.intent,originalPrepareParentDigest:exported.prepared.originalPrepareParentDigest};
const unsigned=<T extends {signature:string}>(v:T)=>{const {signature,...body}=v;void signature;return body;};
const resign=(v:IntegrationMemoryPrivateRequest)=>{const {payloadDigest,...body}=unsigned(v);void payloadDigest;return signIntegrationMemoryPrivateRequest(body,key);};
const trust=(g:typeof f.groups[number],i=0):IntegrationMemoryPrivateTrust=>{const a=g.authorities[i]!;return{approval:a.approval,instanceKey:createPublicKey(a.approval.publicKey),authority:{registration:a.registration,keys:new Map(a.registration.keys.map(k=>[k.kid,createPublicKey(k.publicKey)]))},receiver:g.receiver,acceptedExchange:d=>g.bundles.find(b=>b.request.payloadDigest===d)??null};};
it.each(f.groups)('closes the synthetic complete Source graph and exact receiver for $use',g=>{
 expect(()=>assertIntegrationMemoryReceiver(g.receiver,f.verifyAt)).not.toThrow();
 expect(()=>assertIntegrationMemoryProjectionCoverage(g.snapshot,g.bundles.map(b=>b.request.payload.projection))).not.toThrow();
 g.bundles.forEach((b,i)=>{expect(verifyIntegrationMemoryPrivateRequest(b.request,trust(g,i),f.verifyAt)).toEqual(b.request);expect(verifyIntegrationMemoryPrivateResponse(b.response,b.request,trust(g,i),f.verifyAt)).toEqual(b.response);});
});
it('binds the actual expected Original prepare parent through prepared, body and final nonce observation',()=>{
 expect(verifyIntegrationResultExportPrepared(exported.prepared,expected,publicKey,now+1000)).toEqual(exported.prepared);
 expect(verifyIntegrationResultExportBody(exported.receipt,exported.prepared,exported.bodyBase64,expected,publicKey)).toEqual(exported.receipt);
 expect(verifyIntegrationResultExportFinal(exported.final,exported.prepared,exported.receipt,exported.final.challenge,f.finalObservation,expected,publicKey)).toEqual(exported.final);
});
it('rejects a newly signed different prepare parent even when the intent and Native instance remain identical',()=>{
 const body={...unsigned(exported.prepared),originalPrepareParentDigest:integrationDigest('PUBLIC another actual Original prepare')};body.preparedBoundaryDigest=integrationResultExportBoundaryDigest(body);
 const prepared=signIntegrationSourceWriter<IntegrationNativeExportPrepared>(body,key);
 expect(()=>verifyIntegrationResultExportPrepared(prepared,expected,publicKey,now+1000)).toThrow('AUTH_REVOKED');
 const receipt=signIntegrationSourceWriter<IntegrationNativeExportBodyReceipt>({...unsigned(exported.receipt),preparedBoundaryDigest:prepared.preparedBoundaryDigest},key);
 expect(()=>verifyIntegrationResultExportBody(receipt,prepared,exported.bodyBase64,expected,publicKey)).toThrow('AUTH_REVOKED');
});
it.each(['PUBLIC/native/instance/😀','😀'.repeat(129),'😀'.repeat(256)])('retains protocol-valid Native opaque instance %s',instance=>{
 const c=structuredClone(exported.snapshot.controller);c.parent.commandBinding.octodeskInstanceId=instance;
 expect(()=>assertIntegrationSourceWriterController(c,exported.snapshot.nativeEntity)).not.toThrow();
});
it.each(['credential_epoch','dpop_key','resource','receiver_revision','receiver_configuration','receiver_kind','parent_instance','workspace','use','root','native_entity'] as const)('rejects an independently signed wrong %s at Source admission',change=>{
 const g=exported,r=structuredClone(g.bundles[0]!.request),c=r.payload.projection.controller as IntegrationSourceWriterController;
 if(c.kind!=='anyvia_result_export'||r.payload.kind!=='use')throw Error('PUBLIC export fixture');
 if(change==='credential_epoch')c.intent.request.credentialEpoch='PUBLIC-other-epoch';
 if(change==='dpop_key')c.intent.request.dpopJkt='A'.repeat(43);
 if(change==='resource')c.intent.request.resource='https://public.invalid/another';
 if(change==='receiver_revision')r.payload.receiver.revision='99';
 if(change==='receiver_configuration')r.payload.receiver.configurationEpoch='99';
 if(change==='receiver_kind'){const t=trust(g);t.receiver={...t.receiver,binding:{kind:'native_user',instanceId:f.pin.instanceId,instanceFingerprint:f.pin.instanceFingerprint}};expect(()=>verifyIntegrationMemoryPrivateRequest(resign(r),t,f.verifyAt)).toThrow();return;}
 if(change==='parent_instance')c.parent.commandBinding.octodeskInstanceId='PUBLIC-other-instance';
 if(change==='workspace')c.workspace.id='PUBLIC/other/workspace';
 if(change==='use')r.payload.use='model_send';
 if(change==='root')c.root.id=c.intent.originalBusinessOperationId;
 if(change==='native_entity')r.payload.projection.nativeEntity.kind='provider_attempt';
 expect(()=>verifyIntegrationMemoryPrivateRequest(resign(r),trust(g),f.verifyAt)).toThrow();
});
it.each(['body','nonce','writer','receipt','vector','snapshot','late','backward_clock'] as const)('rejects substituted or stale final export %s',change=>{
 const v={...unsigned(exported.final)},observation={...f.finalObservation};
 if(change==='body')v.resultDigest=integrationDigest('PUBLIC another body');
 if(change==='nonce')v.challenge='A'.repeat(43);
 if(change==='writer')v.writerId='PUBLIC-other-writer';
 if(change==='receipt')v.receiptDigest=integrationDigest('PUBLIC another receipt');
 if(change==='vector')v.currentVersionVectorDigest=integrationDigest('PUBLIC another vector');
 if(change==='snapshot')v.currentClosedSnapshotDigest=integrationDigest('PUBLIC another snapshot');
 if(change==='late')observation.responseReceivedAt=now+40000;
 if(change==='backward_clock')observation.responseReceivedAt=now;
 const value=signIntegrationSourceWriter<typeof exported.final>(v,key);
 expect(()=>verifyIntegrationResultExportFinal(value,exported.prepared,exported.receipt,exported.final.challenge,observation,expected,publicKey)).toThrow('AUTH_REVOKED');
});
it.each(f.groups.slice(1))('binds actual admitted bytes to $use intent/reservation and post-write versions',g=>{
 expect(verifyIntegrationNativeWriterCommitment(g.commitment,g.intent,g.admission,Buffer.from(g.bodyBase64,'base64'),f.pin,publicKey)).toEqual(g.commitment);
 expect(()=>verifyIntegrationNativeWriterCommitment(g.commitment,g.intent,g.admission,Buffer.from('PUBLIC replaced output'),f.pin,publicKey)).toThrow('AUTH_REVOKED');
});
it('represents only original first-user not_created as a null Run, with independent conversation body baseline zero',()=>{
 const g=f.groups[2]!,c=g.snapshot.controller;if(c.kind!=='native_message_persistence')throw Error('PUBLIC message fixture');
 expect(decodeIntegrationMessagePersistenceIntent(c.intent)).toEqual(c.intent);expect(c.intent.producerRunId).toBeNull();expect(c.intent.conversationBodyRevision).toBe('0');
 expect(()=>decodeIntegrationMessagePersistenceIntent({...c.intent,role:'assistant'})).toThrow();
 expect(()=>decodeIntegrationMessagePersistenceIntent({...c.intent,producerRunState:'existing'})).toThrow();
 expect(()=>decodeIntegrationMessagePersistenceIntent({...c.intent,closedSnapshotDigest:integrationDigest('PUBLIC recursive digest')})).toThrow();
});

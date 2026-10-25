import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {decodeIntegrationCommand} from '../protocol/src/integration.js';
import {integrationDigest} from '../protocol/src/integration-digest.js';
import {assertIntegrationMemoryProjectionCoverage,type IntegrationMemoryArtifactController} from '../protocol/src/integration-memory-projection.js';
import {verifyIntegrationMemoryPrivateRequest,verifyIntegrationMemoryPrivateResponse,signIntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateTrust} from '../protocol/src/integration-memory-private-exchange.js';
import {artifactSourceFixtures} from '../scripts/integration-artifact-source-fixtures.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const f=artifactSourceFixtures(golden.schemaDigest,1792648800000);
const sign=(v:IntegrationMemoryPrivateRequest)=>{const {signature,payloadDigest,...body}=v;void signature;void payloadDigest;return signIntegrationMemoryPrivateRequest(body,memorySourceTransportFixtureKey('native'));};
const trust=(c:typeof f.cases[number],i=0):IntegrationMemoryPrivateTrust=>{const a=c.authorities[i]!;return{approval:a.approval,instanceKey:createPublicKey(a.approval.publicKey),authority:{registration:a.registration,keys:new Map(a.registration.keys.map(k=>[k.kid,createPublicKey(k.publicKey)]))},receiver:c.receiver,acceptedExchange:digest=>c.bundles.find(b=>b.request.payloadDigest===digest)??null};};
it.each(f.cases)('binds $name to the actual original artifact operation, frozen artifact and current registered receiver',c=>{
 expect(decodeIntegrationCommand(f.command)).toEqual(f.command);
 expect(c.snapshot.controller.root.id).toBe(f.command.operationId);
 expect(c.snapshot.controller.artifact.producerRunId).not.toBe(c.snapshot.controller.root.id);
 expect(c.snapshot.controller.artifact.artifactId).toContain('/😀');
 expect(()=>assertIntegrationMemoryProjectionCoverage(c.snapshot,c.bundles.map(b=>b.request.payload.projection))).not.toThrow();
 c.bundles.forEach((b,i)=>{
  expect(verifyIntegrationMemoryPrivateRequest(b.request,trust(c,i),f.verifyAt)).toEqual(b.request);
  expect(verifyIntegrationMemoryPrivateResponse(b.response,b.request,trust(c,i),f.verifyAt)).toEqual(b.response);
  expect(verifyIntegrationMemoryPrivateRequest(b.statusQuery,trust(c,i),f.verifyAt)).toEqual(b.statusQuery);
  expect(verifyIntegrationMemoryPrivateResponse(b.statusResponse,b.statusQuery,trust(c,i),f.verifyAt,b.statusObservation)).toEqual(b.statusResponse);
 });
});
it.each(['hostId','deviceId','connectionId','connectionEpoch'] as const)('binds transfer receiver to parent A %s independently from Source transport B',field=>{
 const c=f.cases.find(c=>c.name==='host_transfer-original_dispatch')!,r=structuredClone(c.bundles[1]!.request),controller=r.payload.projection.controller;
 if(controller.kind!=='anyvia_artifact_operation')throw Error('PUBLIC artifact fixture');
 expect(r.connectionId).not.toBe(controller.parent.commandBinding.connectionId);
 controller.parent.commandBinding[field]=field==='connectionEpoch'?'99':'PUBLIC-other-parent';
 expect(()=>verifyIntegrationMemoryPrivateRequest(sign(r),trust(c,1),f.verifyAt)).toThrow('AUTH_REVOKED');
});
it.each(['wrong_caller','wrong_result','wrong_original_use','stale_source'] as const)('rejects signed completed receipt status with %s',change=>{
 const c=f.cases.find(c=>c.name==='read-completed_receipt_read')!,r=structuredClone(c.bundles[0]!.statusQuery),t=trust(c);
 if(r.payload.kind!=='status'||r.payload.caller.kind!=='anyvia_artifact_operation')throw Error('PUBLIC status fixture');
 if(change==='wrong_caller')r.payload.caller.root.fence='99';
 if(change==='wrong_result')Object.assign(r.payload.caller,{resultDigest:integrationDigest('PUBLIC another completed result')});
 if(change==='wrong_original_use')r.payload.originalUseRequestDigest=integrationDigest('PUBLIC different use');
 if(change==='stale_source')t.authority={...t.authority,registration:{...t.authority.registration,receiverRegistrations:[{...c.receiver,revision:'99'}]}};
 expect(()=>verifyIntegrationMemoryPrivateRequest(sign(r),t,f.verifyAt)).toThrow('AUTH_REVOKED');
});
const mutations:Record<string,(r:IntegrationMemoryPrivateRequest,c:IntegrationMemoryArtifactController)=>void>={
 producer_as_root:(_r,c)=>{c.root.id=c.artifact.producerRunId;},
 wrong_method:(_r,c)=>{c.root.method='artifacts.patch';},
 wrong_workspace:(_r,c)=>{c.workspace.id='PUBLIC-other-native-workspace';},
 wrong_parent_grant:(_r,c)=>{c.parent.grantRef='PUBLIC-other-grant';},
 wrong_parent_instance:(_r,c)=>{c.parent.commandBinding.octodeskInstanceId='PUBLIC-other-native-instance';},
 wrong_parent_operation:(_r,c)=>{c.parent.commandBinding.operation='task.create';},
 wrong_entity_revision:r=>{r.payload.projection.nativeEntity.revision='99';},
 wrong_entity_kind:r=>{r.payload.projection.nativeEntity.kind='provider_attempt';},
 missing_frozen_digest:(_r,c)=>{c.artifact.digest='';},
 zero_artifact_revision:(_r,c)=>{c.artifact.revision='0';},
 wrong_result_state:(_r,c)=>{Object.assign(c,{observation:'original_dispatch',resultDigest:integrationDigest('PUBLIC result')});},
 absent_completed_result:(_r,c)=>{Object.assign(c,{observation:'completed_receipt_read',resultDigest:null});},
 foreign_subject:r=>{if(r.payload.subject.kind==='native'){const p=r.payload.subject.principal;if(p.kind==='local_user')p.localVaultId='PUBLIC-other-vault';else p.userId='PUBLIC-other-user';}},
 receiver_revision:r=>{r.payload.receiver.revision='99';},
 model_send:r=>{if(r.payload.kind==='use')r.payload.use='model_send';}
};
it.each(Object.keys(mutations))('rejects freshly signed artifact request with %s instead of borrowing producer authority',name=>{
 const c=f.cases[0]!,r=structuredClone(c.bundles[0]!.request),controller=r.payload.projection.controller;
 if(controller.kind!=='anyvia_artifact_operation')throw Error('PUBLIC artifact fixture');
 mutations[name]!(r,controller);
 expect(()=>verifyIntegrationMemoryPrivateRequest(sign(r),trust(c),f.verifyAt)).toThrow();
});
it('keeps read and transfer as separate once-use proofs under the same actual Original operation',()=>{
 const read=f.cases.find(c=>c.name==='read-original_dispatch')!,host=f.cases.find(c=>c.name==='host_transfer-original_dispatch')!;
 expect(read.snapshot.controller.parent).toEqual(host.snapshot.controller.parent);
 expect(read.snapshot.useOperationId).not.toBe(host.snapshot.useOperationId);
 expect(read.receiver.binding.kind).toBe('native_user');expect(host.receiver.binding.kind).toBe('native_host');
 expect(()=>verifyIntegrationMemoryPrivateResponse(read.bundles[0]!.response,host.bundles[0]!.request,trust(host),f.verifyAt)).toThrow();
 const incomplete=host.bundles.slice(0,1).map(b=>b.request.payload.projection);
 expect(()=>assertIntegrationMemoryProjectionCoverage(host.snapshot,incomplete)).toThrow('AUTH_REVOKED');
 const changed=structuredClone(host.snapshot);changed.controller.artifact.digest=integrationDigest('PUBLIC changed original artifact');
 expect(()=>assertIntegrationMemoryProjectionCoverage(changed,host.bundles.map(b=>b.request.payload.projection))).toThrow('AUTH_REVOKED');
});
it('refuses current Source revocation, stale receiver registration and expired request even for a completed receipt',()=>{
 const c=f.cases.find(c=>c.name==='read-completed_receipt_read')!,b=c.bundles[0]!,t=trust(c);
 const revoked={...t,authority:{...t.authority,registration:{...t.authority.registration,keys:t.authority.registration.keys.map(k=>({...k,revokedAt:f.verifyAt-1}))}}};
 expect(verifyIntegrationMemoryPrivateRequest(b.request,t,f.verifyAt)).toEqual(b.request);
 expect(()=>verifyIntegrationMemoryPrivateResponse(b.response,b.request,revoked,f.verifyAt)).toThrow('AUTH_REVOKED');
 expect(()=>verifyIntegrationMemoryPrivateRequest(b.statusQuery,revoked,f.verifyAt)).toThrow('AUTH_REVOKED');
 expect(()=>verifyIntegrationMemoryPrivateRequest(b.request,{...t,receiver:{...t.receiver,revision:'99'}},f.verifyAt)).toThrow('AUTH_REVOKED');
 expect(()=>verifyIntegrationMemoryPrivateRequest(b.request,t,b.request.expiresAt+1)).toThrow();
});

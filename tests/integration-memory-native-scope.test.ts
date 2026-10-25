import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {integrationDigest} from '../protocol/src/integration-digest.js';
import {decodeIntegrationCommand} from '../protocol/src/integration.js';
import {assertIntegrationMemoryReceiver} from '../protocol/src/integration-memory-lifecycle.js';
import {decodeIntegrationMemorySourceRequest,decodeIntegrationMemorySourceResponse} from '../protocol/src/integration-memory-source-transport.js';
import {decodeIntegrationMemoryPrivateRequest,verifyIntegrationMemoryPrivateRequest,verifyIntegrationMemoryPrivateResponse,signIntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateTrust} from '../protocol/src/integration-memory-private-exchange.js';
import {projectIntegrationMemoryAuthority,assertIntegrationMemoryProjectionCoverage} from '../protocol/src/integration-memory-projection.js';
import {integrationHistoryValidator,readIntegrationHistoryArchive} from '../protocol/src/integration-history-runtime.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const v=golden.memoryNativeScope;
const keys=(registration:{keys:Array<{kid:string;publicKey:string}>})=>new Map(registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]));
function trust(sample:typeof v.cases[number]):IntegrationMemoryPrivateTrust{return{approval:v.approval,instanceKey:createPublicKey(v.approval.publicKey),authority:{registration:sample.registration,keys:keys(sample.registration)},receiver:sample.receiver,...(sample.compilerRegistration?{compiler:{registration:sample.compilerRegistration,keys:keys(sample.compilerRegistration)}}:{})};}
function resign(request:IntegrationMemoryPrivateRequest){const {signature,payloadDigest,...body}=request;void signature;void payloadDigest;return signIntegrationMemoryPrivateRequest(body,memorySourceTransportFixtureKey('native'));}

it('binds independent Memory read/query/Host/cloud/preflight to a real-form namespace/action journal without manufacturing a task or workspace',()=>{
  for(const sample of [...v.cases,v.preflight]){
    decodeIntegrationCommand(sample.command);const t=trust(sample);
    expect(verifyIntegrationMemoryPrivateRequest(sample.request,t,v.verifyAt)).toEqual(sample.request);expect(verifyIntegrationMemoryPrivateResponse(sample.response,sample.request,t,v.verifyAt)).toEqual(sample.response);
    assertIntegrationMemoryProjectionCoverage(sample.snapshot,[sample.request.payload.projection]);
    const c=sample.snapshot.controller;expect(c.root.kind).toBe('memory_operation');expect(c.lease).toBeNull();expect(c).not.toHaveProperty('workspace');expect(c.subject).not.toHaveProperty('workspace');expect(c.subject).not.toHaveProperty('scopeAuthorizationId');expect(c.subject.namespace.ownerSystem).toBe('octodesk');
    if(c.kind==='anyvia_memory_operation'){expect(c.parent.commandDigest).toBe(integrationDigest(sample.command));expect(c.root.id).toBe(c.parent.operationId);expect(c.root.method).toBe(c.parent.commandBinding.operation);expect(c.parent.commandBinding.workspaceId).toBe(sample.command.workspaceId);}
  }
});
it('rejects wrong namespace/principal/instance, unregistered recipients, forged parent/action or journal identity before accepting a signed request',()=>{
  const sample=v.cases.find((sample:{name:string})=>sample.name==='read'),t=trust(sample);
  const mutations:Array<(r:IntegrationMemoryPrivateRequest)=>void>=[
    r=>{if(r.payload.subject.kind==='native_memory')r.payload.subject.namespace.namespaceId='PUBLIC-other-original-namespace';},
    r=>{if(r.payload.subject.kind==='native_memory')r.payload.subject.principal={kind:'local_user',localVaultId:'PUBLIC-other-original-vault'};},
    r=>{const c=r.payload.projection.controller;if(c.kind==='anyvia_memory_operation')c.subject.instanceFingerprint=integrationDigest('PUBLIC other Native');},
    r=>{const c=r.payload.projection.controller;if(c.kind==='anyvia_memory_operation')c.root.id='PUBLIC-other-original-operation';},
    r=>{const c=r.payload.projection.controller;if(c.kind==='anyvia_memory_operation')c.root.method='memory.forget';},
    r=>{const c=r.payload.projection.controller;if(c.kind==='anyvia_memory_operation')c.parent.commandBinding.octodeskInstanceId='PUBLIC-other-original-instance';},
    r=>{const c=r.payload.projection.controller;if(c.kind==='anyvia_memory_operation')c.parent.commandBinding.operation='task.create';},
  ];
  for(const mutate of mutations){const request=structuredClone(sample.request);mutate(request);expect(()=>verifyIntegrationMemoryPrivateRequest(resign(request),t,v.verifyAt)).toThrow('AUTH_REVOKED');}
  const removed={...t,authority:{...t.authority,registration:{...t.authority.registration,receiverRegistrations:[{...sample.receiver,registeredRecipientId:'PUBLIC-other-registered-receiver'}]}}};expect(()=>verifyIntegrationMemoryPrivateRequest(sample.request,removed,v.verifyAt)).toThrow('AUTH_REVOKED');
  const snapshot=structuredClone(v.cases.find((sample:{name:string})=>sample.name==='query').snapshot);snapshot.nativeEntity.id='PUBLIC-another-journal';expect(()=>projectIntegrationMemoryAuthority(snapshot,sample.request.payload.projection.route)).toThrow('AUTH_REVOKED');
});
it('keeps Source/1 nested subjects/entities strict and requires the existing exact Agent route for model_send',()=>{
  const sample=v.cases.find((sample:{name:string})=>sample.name==='read');
  for(const use of golden.memoryTransport.uses){decodeIntegrationMemorySourceRequest(use.request);decodeIntegrationMemorySourceResponse(use.response);}
  const legacy=structuredClone(golden.memoryTransport.uses.find((sample:{use:string})=>sample.use==='model_send').request);
  legacy.payload.subject=sample.request.payload.subject;expect(()=>decodeIntegrationMemorySourceRequest(legacy)).toThrow('INVALID_REQUEST');
  const entity=structuredClone(golden.memoryTransport.uses.find((sample:{use:string})=>sample.use==='model_send').request);entity.payload.nativeEntity={kind:'memory_operation',id:'PUBLIC-old-wire-new-entity',revision:'1'};entity.payload.completeNativeLineage.nativeEntity=entity.payload.nativeEntity;expect(()=>decodeIntegrationMemorySourceRequest(entity)).toThrow('INVALID_REQUEST');
  const response=structuredClone(golden.memoryTransport.uses.find((sample:{use:string})=>sample.use==='model_send').response);response.decision.proofs[0].subject=sample.request.payload.subject;expect(()=>decodeIntegrationMemorySourceResponse(response)).toThrow('INVALID_REQUEST');
  const model=golden.memoryPrivate.uses.find((sample:{use:string})=>sample.use==='model_send').receiver;expect(()=>assertIntegrationMemoryReceiver({...model,subject:sample.request.payload.subject},v.verifyAt)).toThrow('AUTH_REVOKED');
  const fake=structuredClone(sample.request);fake.payload.projection.controller.workspace=model.subject.workspace;expect(()=>decodeIntegrationMemoryPrivateRequest(fake)).toThrow('INVALID_REQUEST');
  const wrongOwner=structuredClone(sample.request);wrongOwner.payload.subject.namespace.ownerSystem='anyvia';expect(()=>decodeIntegrationMemoryPrivateRequest(wrongOwner)).toThrow('INVALID_REQUEST');
});
it('uses the actual immutable 1.16 archive for N-1 receipts/drain and refuses retagged new admission',()=>{
  const archive=readIntegrationHistoryArchive('1.16.0'),original=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.16.0/golden.json',import.meta.url),'utf8')).memoryPrivate.uses[0].bundles[0].request;
  const old=integrationHistoryValidator('1.16.0','memory-private-request')!;expect(old.schemaDigest).toBe(archive.manifest.schemaDigest);expect(old.validate(original)).toBe(true);expect(()=>decodeIntegrationMemoryPrivateRequest(original)).toThrow('INVALID_REQUEST');
  const sample=v.cases.find((sample:{name:string})=>sample.name==='read');expect(old.validate(sample.request)).toBe(false);expect(()=>verifyIntegrationMemoryPrivateRequest({...sample.request,schemaDigest:archive.manifest.schemaDigest},trust(sample),v.verifyAt)).toThrow('AUTH_REVOKED');
});

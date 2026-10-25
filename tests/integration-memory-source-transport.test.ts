import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey,sign} from 'node:crypto';
import {canonicalHost} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {decodeIntegrationIpcRequest} from '@anyvia/contracts/integration';
import {memoryLifecycleFixtureKey} from '../scripts/integration-memory-lifecycle-fixtures.js';
import {memorySourceTransportFixtures,memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {signIntegrationMemorySourceUseProof,type IntegrationMemorySourceUseProof} from '@anyvia/contracts/integration-memory-lifecycle';
import {
  decodeIntegrationMemorySourceRequest,decodeIntegrationMemorySourceResponse,decodeIntegrationMemorySourcePage,
  verifyIntegrationMemorySourceRequest,verifyIntegrationMemorySourceResponse,verifyIntegrationMemorySourceAck,verifyIntegrationMemorySourcePage,
  signIntegrationMemorySourceRequest,signIntegrationMemorySourceResponse,signIntegrationMemorySourcePage,signIntegrationMemorySourceAck,integrationMemorySourceRequestDigest,
  type IntegrationMemorySourceRequest,type IntegrationMemorySourceResponse,type IntegrationMemorySourcePage,
} from '@anyvia/contracts/integration-memory-source-transport';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const f=memorySourceTransportFixtures(golden.schemaDigest,1792648800000);
const keys=(registration:{keys:Array<{kid:string;publicKey:string}>})=>new Map(registration.keys.map(key=>[key.kid,createPublicKey(key.publicKey)]));
const sourceTrust={registration:f.registration,keys:keys(f.registration)},compilerTrust={registration:f.compilerRegistration,keys:keys(f.compilerRegistration)},instanceKey=createPublicKey(memorySourceTransportFixtureKey('native'));
const requestTrust=(receiver=f.preflightReceiver)=>({approval:f.approval,instanceKey,sourceAuthorityId:f.registration.issuerAuthorityId,receiver,cloudProcessor:{registration:f.cloudProcessor,keys:keys(f.cloudProcessor)}});
const model=f.uses.find(value=>value.use==='model_send')!,capture=f.uses.find(value=>value.use==='capture')!;
const unsigned=<T extends {signature:string}>(value:T)=>{const {signature,...rest}=value;void signature;return rest;};
const signRequest=(value:IntegrationMemorySourceRequest)=>{
  const {payloadDigest,...body}=unsigned(value);void payloadDigest;
  return signIntegrationMemorySourceRequest(body,memorySourceTransportFixtureKey(body.signer.kind==='native_instance'?'native':'cloud'));
};
const signResponse=(value:IntegrationMemorySourceResponse)=>signIntegrationMemorySourceResponse(unsigned(value),memoryLifecycleFixtureKey('source'));
const signPage=(value:IntegrationMemorySourcePage)=>signIntegrationMemorySourcePage(unsigned(value),memorySourceTransportFixtureKey('native'));
const rawSignRequest=(value:IntegrationMemorySourceRequest)=>{
  const body={...unsigned(value),payloadDigest:integrationMemorySourceRequestDigest(value)};
  return{...body,signature:sign(null,Buffer.from(canonicalHost(body)),memorySourceTransportFixtureKey(body.signer.kind==='native_instance'?'native':'cloud')).toString('base64url')};
};

it('binds preflight and all eight real B uses to independent native/cloud keys and exact original recipient snapshots',()=>{
  expect(verifyIntegrationMemorySourceRequest(f.preflightRequest,requestTrust(),f.verifyAt)).toEqual(f.preflightRequest);
  expect(verifyIntegrationMemorySourceResponse(f.preflightResponse,f.preflightRequest,sourceTrust,f.preflightReceiver,f.verifyAt,compilerTrust)).toEqual(f.preflightResponse);
  for(const current of f.uses){
    expect(verifyIntegrationMemorySourceRequest(current.request,requestTrust(current.receiver),f.verifyAt)).toEqual(current.request);
    expect(verifyIntegrationMemorySourceResponse(current.response,current.request,sourceTrust,current.receiver,f.verifyAt)).toEqual(current.response);
  }
  expect(f.uses).toHaveLength(8);expect(f.preflightRequest.origin.kind).toBe('native_local');
  expect(model.request.origin.kind).toBe('anyvia_operation');expect(capture.request.origin.kind).toBe('cloud_memory');
});
it('rejects signed request substitution across original pairing, receiver, native identity and fixed lifetime boundaries',()=>{
  const cases:Array<(r:IntegrationMemorySourceRequest)=>void>=[
    r=>{r.connectionId+='x';},r=>{r.connectionEpoch='6';},r=>{r.tenantId+='x';},r=>{r.actorId+='x';},r=>{r.deviceId+='x';},r=>{r.hostId+='x';},r=>{r.octodeskInstanceId+='x';},r=>{r.sourceAuthorityId+='x';},r=>{r.schemaDigest=integrationDigest('other schema');},
    r=>{r.issuedAt=f.now+10000;},r=>{r.expiresAt=f.now+60001;},r=>{r.expiresAt=f.now+4000;},
    r=>{r.payload.receiver.revision='3';},r=>{r.payload.receiver.configurationEpoch='5';},r=>{r.payload.receiver.bindingDigest=integrationDigest('other receiver');},r=>{r.payload.receiver.registeredRecipientId+='x';},r=>{r.payload.purpose+='x';},
    r=>{if(r.payload.subject.kind==='native')r.payload.subject.instanceFingerprint=integrationDigest('wrong instance');},
    r=>{if(r.payload.subject.kind==='native')r.payload.subject.workspace.id+='x';},
    r=>{if(r.payload.kind==='use')r.payload.processingLocation+='x';},
    r=>{if(r.payload.kind==='use')r.payload.dependencies.push(structuredClone(r.payload.dependencies[0]!));},
    r=>{if(r.payload.kind==='use')r.payload.dependencies[0]!.originalSource.ownerSystem='octodesk';},
    r=>{if(r.origin.kind==='anyvia_operation')r.origin.root.kind='loop';},
  ];
  for(const mutate of cases){const request=structuredClone(model.request);mutate(request);expect(()=>verifyIntegrationMemorySourceRequest(signRequest(request),requestTrust(model.receiver),f.verifyAt)).toThrow();}
  const local=structuredClone(f.preflightRequest);if(local.origin.kind!=='native_local')throw Error('fixture');local.origin.nativeAuthorizationId+='x';
  expect(()=>verifyIntegrationMemorySourceRequest(signRequest(local),requestTrust(),f.verifyAt)).toThrow('AUTH_REVOKED');
});
it('does not let a desktop instance impersonate original cloud B or let key metadata grant source rights',()=>{
  const current=f.uses.find(value=>value.use==='read')!,trust=requestTrust(current.receiver);
  const {cloudProcessor,...desktopOnly}=trust;void cloudProcessor;
  expect(()=>verifyIntegrationMemorySourceRequest(current.request,desktopOnly,f.verifyAt)).toThrow('AUTH_REVOKED');
  for(const mutate of [
    (t:typeof trust)=>{t.cloudProcessor.registration.enabled=false;},
    (t:typeof trust)=>{t.cloudProcessor.registration.orgId+='x';},
    (t:typeof trust)=>{t.cloudProcessor.registration.revision='3';},
    (t:typeof trust)=>{t.cloudProcessor.registration.receiverIds=[];},
    (t:typeof trust)=>{t.cloudProcessor.registration.uses=['model_send'];},
    (t:typeof trust)=>{t.cloudProcessor.registration.keys[0]!.revokedAt=f.now;},
    (t:typeof trust)=>{t.cloudProcessor.registration.keys.push(structuredClone(t.cloudProcessor.registration.keys[0]!));},
  ]){const changed={...trust,cloudProcessor:{registration:structuredClone(trust.cloudProcessor.registration),keys:trust.cloudProcessor.keys}};mutate(changed);expect(()=>verifyIntegrationMemorySourceRequest(current.request,changed,f.verifyAt)).toThrow();}
  const forged=structuredClone(current.request);forged.signer={kind:'native_instance',instanceFingerprint:f.approval.instanceFingerprint};
  expect(()=>verifyIntegrationMemorySourceRequest(signRequest(forged),trust,f.verifyAt)).toThrow('AUTH_REVOKED');
  const changed=structuredClone(current.request);if(changed.payload.subject.kind==='cloud')changed.payload.subject.userId+='x';
  expect(()=>verifyIntegrationMemorySourceRequest(signRequest(changed),trust,f.verifyAt)).toThrow('AUTH_REVOKED');
});
it('verifies every response proof against the fixed actual use and full declared source coverage',()=>{
  const cases:Array<(r:IntegrationMemorySourceResponse)=>void>=[
    r=>{r.requestDigest=integrationDigest('other request');},r=>{r.challenge+='x';},r=>{r.sourceRequestId+='x';},r=>{r.connectionEpoch='6';},r=>{r.sourceRegistrationRevision='4';},r=>{r.expiresAt=f.now+60000;},
    r=>{r.decision={kind:'use',proofs:[]};},r=>{r.decision={kind:'preflight',proof:f.preflightResponse.decision.kind==='preflight'?f.preflightResponse.decision.proof:never()};},
  ];
  for(const mutate of cases){const response=structuredClone(model.response);mutate(response);expect(()=>verifyIntegrationMemorySourceResponse(signResponse(response),model.request,sourceTrust,model.receiver,f.verifyAt)).toThrow();}
  const proofCases:Array<(p:IntegrationMemorySourceUseProof)=>void>=[p=>{p.useOperationId+='x';},p=>{p.nativeEntity.id+='x';},p=>{p.originalSource.revision='8';},p=>{p.nativeSource.edgeDigest=integrationDigest('other edge');},p=>{p.configurationEpoch='5';},p=>{p.use='read';},p=>{p.source.sourceRefs=[];p.sourceRefDigest=integrationDigest(p.source);},p=>{p.disclosure.fields=['kind'];},p=>{p.expiresAt=f.now+46000;}];
  for(const mutate of proofCases){const response=structuredClone(model.response);if(response.decision.kind!=='use')throw Error('fixture');const proof=response.decision.proofs[0]!;mutate(proof);response.decision.proofs[0]=signIntegrationMemorySourceUseProof(unsigned(proof),memoryLifecycleFixtureKey('source'));expect(()=>verifyIntegrationMemorySourceResponse(signResponse(response),model.request,sourceTrust,model.receiver,f.verifyAt)).toThrow();}
  const partial=structuredClone(capture.response);if(partial.decision.kind!=='use')throw Error('fixture');partial.decision.proofs.pop();expect(()=>verifyIntegrationMemorySourceResponse(signResponse(partial),capture.request,sourceTrust,capture.receiver,f.verifyAt)).toThrow('AUTH_REVOKED');
  const preflight=structuredClone(f.preflightResponse);if(preflight.decision.kind!=='preflight')throw Error('fixture');preflight.decision.proof.nonce='PUBLIC-other-challenge';
  expect(()=>verifyIntegrationMemorySourceResponse(signResponse(preflight),f.preflightRequest,sourceTrust,f.preflightReceiver,f.verifyAt,compilerTrust)).toThrow('AUTH_REVOKED');
});
function never():never{throw Error('fixture');}
it('keeps native signed cursor pages contiguous and requires the exact durable response ACK without inferring used',()=>{
  expect(verifyIntegrationMemorySourcePage(f.page,f.poll,f.approval,instanceKey,f.verifyAt)).toEqual(f.page);
  expect(verifyIntegrationMemorySourceAck(f.ack,model.request,model.response,f.approval,instanceKey)).toEqual(f.ack);
  for(const mutate of [
    (p:IntegrationMemorySourcePage)=>{p.entries.shift();},(p:IntegrationMemorySourcePage)=>{p.through='3';},(p:IntegrationMemorySourcePage)=>{p.from='1';},(p:IntegrationMemorySourcePage)=>{p.nonce+='x';},(p:IntegrationMemorySourcePage)=>{p.pollId+='x';},(p:IntegrationMemorySourcePage)=>{p.connectionEpoch='6';},(p:IntegrationMemorySourcePage)=>{p.entries[0]!.sequence='2';},
  ]){const page=structuredClone(f.page);mutate(page);expect(()=>verifyIntegrationMemorySourcePage(signPage(page),f.poll,f.approval,instanceKey,f.verifyAt)).toThrow();}
  expect(()=>verifyIntegrationMemorySourcePage(f.page,{...f.poll,cursor:{streamId:f.page.streamId,streamEpoch:'2',sequence:'0'}},f.approval,instanceKey,f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemorySourceAck({...f.ack,responseDigest:integrationDigest('other response')},model.request,model.response,f.approval,instanceKey)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemorySourceAck(f.ack,capture.request,capture.response,f.approval,instanceKey)).toThrow('AUTH_REVOKED');
  expect(f.ack).not.toHaveProperty('used');expect(f.page.entries[0]!.kind).toBe('tombstone');
});
it('uses strict versioned DTOs and the existing authenticated IPC methods without accepting new fields',()=>{
  for(const [decoder,value]of [[decodeIntegrationMemorySourceRequest,model.request],[decodeIntegrationMemorySourceResponse,model.response],[decodeIntegrationMemorySourcePage,f.page]] as const){
    expect(()=>decoder({...value,contractVersion:'9.0.0'})).toThrow('INVALID_REQUEST');expect(()=>decoder({...value,callerGrant:'not-authority'})).toThrow('INVALID_REQUEST');
  }
  const ipc={protocol:'anyvia.integration.ipc/1',profile:'anyvia-integration',requestId:'PUBLIC-transport-request-can-change',credentialId:'PUBLIC-original-scoped-credential',nonce:'PUBLIC-fresh-IPC-nonce',issuedAt:f.now,proof:'A'.repeat(86)};
  expect(decodeIntegrationIpcRequest({...ipc,method:'sourceRequests',body:f.poll}).method).toBe('sourceRequests');
  expect(decodeIntegrationIpcRequest({...ipc,method:'sourceResponse',body:model.response}).method).toBe('sourceResponse');
  expect(()=>decodeIntegrationIpcRequest({...ipc,method:'sourceResponse',body:{...model.response,responseId:'x',untrustedGrant:true}})).toThrow('INVALID_REQUEST');
});
it('rejects a validly signed subset against the complete original Native lineage object and its canonical digest',()=>{
  for(const mutate of [
    (r:IntegrationMemorySourceRequest)=>{if(r.payload.kind==='use')r.payload.dependencies.pop();},
    (r:IntegrationMemorySourceRequest)=>{if(r.payload.kind==='use'){r.payload.dependencies.pop();r.payload.completeNativeLineage.edges.pop();}},
    (r:IntegrationMemorySourceRequest)=>{if(r.payload.kind==='use'){r.payload.completeNativeLineage.nativeEntity={...r.payload.completeNativeLineage.nativeEntity,id:r.payload.nativeEntity.id+'x'};r.payload.completeNativeLineageDigest=integrationDigest(r.payload.completeNativeLineage);}},
    (r:IntegrationMemorySourceRequest)=>{if(r.payload.kind==='use'){r.payload.completeNativeLineage.edges.push(structuredClone(r.payload.completeNativeLineage.edges[0]!));r.payload.completeNativeLineageDigest=integrationDigest(r.payload.completeNativeLineage);}},
  ]){
    const request=structuredClone(capture.request);mutate(request);const signed=rawSignRequest(request);
    expect(()=>verifyIntegrationMemorySourceRequest(signed,requestTrust(capture.receiver),f.verifyAt)).toThrow('AUTH_REVOKED');
    const response=structuredClone(capture.response);response.requestDigest=signed.payloadDigest;if(response.decision.kind!=='use')throw Error('fixture');response.decision.proofs.pop();
    expect(()=>verifyIntegrationMemorySourceResponse(signResponse(response),signed,sourceTrust,capture.receiver,f.verifyAt)).toThrow('AUTH_REVOKED');
  }
  if(capture.request.payload.kind!=='use')throw Error('fixture');
  expect(capture.request.payload.completeNativeLineageDigest).toBe(integrationDigest(capture.request.payload.completeNativeLineage));
  expect(capture.request.payload.completeNativeLineage.edges).toHaveLength(3);expect(capture.request.payload.dependencies).toHaveLength(2);
});
it('refuses current transport paired with historical approval/schema pins in requests, responses, pages and ACKs',()=>{
  const old=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.13.0/manifest.json',import.meta.url),'utf8'));
  const approval={...f.approval,schemaDigest:old.schemaDigest};Reflect.set(approval,'contractVersion','1.13.0');
  const request=rawSignRequest({...model.request,schemaDigest:old.schemaDigest});
  const response=signResponse({...model.response,schemaDigest:old.schemaDigest,requestDigest:request.payloadDigest});
  const page=signPage({...f.page,schemaDigest:old.schemaDigest,entries:[f.page.entries[0]!,{kind:'request',sequence:'2',request}]});
  const ack=signIntegrationMemorySourceAck({...unsigned(f.ack),schemaDigest:old.schemaDigest,requestDigest:request.payloadDigest,responseDigest:integrationDigest(response)},memorySourceTransportFixtureKey('native'));
  expect(()=>verifyIntegrationMemorySourceRequest(request,{...requestTrust(model.receiver),approval},f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemorySourceResponse(response,request,sourceTrust,model.receiver,f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemorySourcePage(page,{...f.poll,schemaDigest:old.schemaDigest},approval,instanceKey,f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemorySourceAck(ack,request,response,approval,instanceKey)).toThrow('AUTH_REVOKED');
  const currentLooking={...f.approval,schemaDigest:old.schemaDigest};
  expect(()=>verifyIntegrationMemorySourceRequest(request,{...requestTrust(model.receiver),approval:currentLooking},f.verifyAt)).toThrow('AUTH_REVOKED');
});

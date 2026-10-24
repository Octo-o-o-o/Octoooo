import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {createPublicKey} from 'node:crypto';
import {assertIntegrationMemoryReceiver} from '../protocol/src/integration-memory-lifecycle.js';
import {verifyIntegrationMemoryPrivateRequest,verifyIntegrationMemoryPrivateResponse,signIntegrationMemoryPrivateRequest,type IntegrationMemoryPrivateTrust} from '../protocol/src/integration-memory-private-exchange.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')),f=golden.memoryWorkspaceRead;
const trust:IntegrationMemoryPrivateTrust={approval:f.approval,instanceKey:createPublicKey(f.approval.publicKey),authority:{registration:f.registration,keys:new Map(f.registration.keys.map((k:{kid:string;publicKey:string})=>[k.kid,createPublicKey(k.publicKey)]))},receiver:f.receiver};
it('separately authorizes a complete Native workspace read against the original compilation identity before any provider attempt',()=>{
 expect(assertIntegrationMemoryReceiver(f.receiver,f.verifyAt)).toEqual(f.receiver);
 expect(f.receiver.subject.kind).toBe('native');expect(f.receiver.binding.kind).toBe('native_user');expect(f.receiver.uses).toEqual(['read']);expect(f.snapshot.nativeEntity.kind).toBe('compilation');
 expect(verifyIntegrationMemoryPrivateRequest(f.request,trust,f.verifyAt)).toEqual(f.request);
 expect(verifyIntegrationMemoryPrivateResponse(f.response,f.request,trust,f.verifyAt)).toEqual(f.response);
});
it('does not widen read into model send or permit changing the original workspace, principal, compilation revision or processing location',()=>{
 expect(()=>verifyIntegrationMemoryPrivateRequest(f.negative.modelSendWithReadReceiver,trust,f.verifyAt)).toThrow('AUTH_REVOKED');
 for(const kind of ['workspace','principal','scope','compilation','location']){
  const r=structuredClone(f.request);if(kind==='workspace')r.payload.subject.workspace.id='PUBLIC-other-workspace';
  if(kind==='principal')r.payload.subject.principal.userId='PUBLIC-other-user';
  if(kind==='scope')r.payload.subject.scopeAuthorizationRevision='999';
  if(kind==='compilation')r.payload.projection.nativeEntity.revision='999';
  if(kind==='location')r.payload.processingLocation='PUBLIC-other-location';
  const {signature,payloadDigest,...body}=r;void signature;void payloadDigest;
  const changed=signIntegrationMemoryPrivateRequest(body,memorySourceTransportFixtureKey('native'));
  if(kind==='compilation')expect(()=>verifyIntegrationMemoryPrivateResponse(f.response,changed,trust,f.verifyAt)).toThrow();
  else expect(()=>verifyIntegrationMemoryPrivateRequest(changed,trust,f.verifyAt)).toThrow();
 }
});

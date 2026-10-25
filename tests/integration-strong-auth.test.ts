import {expect,it} from 'vitest';
import {createPublicKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {integrationStrongAuthenticationFixtures} from '../scripts/integration-strong-auth-fixtures.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {integrationDigest} from '../protocol/src/integration-digest.js';
import {verifyIntegrationOwnerMapping,verifyIntegrationStrongRequest,verifyIntegrationStrongResponse,signIntegrationStrongResponse,signIntegrationStrongRequest,signIntegrationStrongProof,decodeIntegrationStrongRequest,type IntegrationStrongResponse} from '../protocol/src/integration-strong-auth.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const now=1900000000000,f=integrationStrongAuthenticationFixtures(golden.schemaDigest,now,golden.requests),nativeKey=createPublicKey(f.nativePublic),issuerKey=createPublicKey(f.issuerPublic);
const issuer={kid:'PUBLIC-Gateway-issuer',key:issuerKey,enabled:true,revokedAt:null};
const unsigned=<T extends {signature:string}>(value:T)=>{const {signature,...body}=value;void signature;return body;};
const first=f.cases[0]!;
const verify=(response:unknown,observation=f.observation)=>verifyIntegrationStrongResponse(response,{request:first.request,binding:first.binding,issuer},observation);
const resign=(value:IntegrationStrongResponse)=>value.authorized?signIntegrationStrongResponse(unsigned(value),memorySourceTransportFixtureKey('cloud')):signIntegrationStrongResponse(unsigned(value),memorySourceTransportFixtureKey('cloud'));
it('binds all 14 sensitive operations to original mapping, consumed UV and the complete final command',()=>{
 expect(f.cases).toHaveLength(14);
 for(const v of f.cases){
  expect(verifyIntegrationOwnerMapping(v.mapping,v.approval,nativeKey,now)).toEqual(v.mapping);
  expect(verifyIntegrationStrongRequest(v.request,{command:v.command,approval:v.approval,instanceKey:nativeKey,nativeBootId:f.observation.nativeBootId},now)).toEqual(v.request);
  expect(verifyIntegrationStrongResponse(v.response,{request:v.request,binding:v.binding,issuer},f.observation)).toEqual(v.response);
 }
});
it('rejects signed nonce, request, boot, operation and complete command substitutions',()=>{
 for(const key of ['nativeChallengeId','nativeBootId','operationId']as const)expect(()=>verify(resign({...first.response,[key]:'PUBLIC-other'}))).toThrow();
 expect(()=>verify(resign({...first.response,nativeChallengeNonce:Buffer.alloc(32,1).toString('base64url')}))).toThrow();
 expect(()=>verify(resign({...first.response,requestDigest:integrationDigest('other request')}))).toThrow();
 const changed=signIntegrationStrongRequest({...unsigned(first.request),commandDigest:integrationDigest('other final command')},memorySourceTransportFixtureKey('native'));
 expect(()=>verifyIntegrationStrongRequest(changed,{command:first.command,approval:first.approval,instanceKey:nativeKey,nativeBootId:f.observation.nativeBootId},now)).toThrow();
});
it('rejects original scope/owner/recovery changes and consumed proof attached to another dispatch',()=>{
 for(const field of ['authorityEpoch','vaultGeneration','restrictionSequence']as const){const r=structuredClone(first.response);if(!r.authorized)throw Error();r.current[field]++;expect(()=>verify(resign(r))).toThrow();}
 for(const field of ['dispatchId','operationId','payloadDigest']as const){const r=structuredClone(first.response);if(!r.authorized)throw Error();r.consumed[field]=field==='payloadDigest'?integrationDigest('other'):'PUBLIC-other';expect(()=>verify(resign(r))).toThrow();}
 const r=structuredClone(first.response);if(!r.authorized)throw Error();r.current.recovery.sequence='3';expect(()=>verify(resign(r))).toThrow();
 r.current.recovery.sequence='4';r.current.recovery.recordsDigest=integrationDigest('fork');expect(()=>verify(resign(r))).toThrow();
 expect(()=>verifyIntegrationStrongResponse(first.response,{request:first.request,binding:{...first.binding,scopeGrantRevision:2},issuer},f.observation)).toThrow();
});
it('fails closed on current issuer revocation, elapsed/rolled clocks, boot change and unsigned corruption',()=>{
 expect(()=>verifyIntegrationStrongResponse(first.response,{request:first.request,binding:first.binding,issuer:{...issuer,enabled:false}},f.observation)).toThrow();
 expect(()=>verifyIntegrationStrongResponse(first.response,{request:first.request,binding:first.binding,issuer:{...issuer,revokedAt:now}},f.observation)).toThrow();
 for(const observation of [{...f.observation,monotonicElapsedMs:10000},{...f.observation,monotonicElapsedMs:NaN},{...f.observation,responseReceivedAt:now-1},{...f.observation,nativeBootId:'PUBLIC-new-boot'},{...f.observation,responseReceivedAt:now+25000}])expect(()=>verify(first.response,observation)).toThrow();
 expect(()=>verify({...first.response,signature:Buffer.alloc(64).toString('base64url')})).toThrow();
});
it('keeps execution status bound to the consumed proof, without a new consume authorization',()=>{
 const request=signIntegrationStrongRequest({...unsigned(first.request),phase:'execution',proofId:first.proof.proofId,proofDigest:integrationDigest(first.proof)},memorySourceTransportFixtureKey('native'));
 const response=resign({...first.response,requestDigest:integrationDigest(request)});
 expect(verifyIntegrationStrongResponse(response,{request,binding:first.binding,issuer},f.observation)).toEqual(response);
 if(!response.authorized)throw Error();const changed=signIntegrationStrongProof({...unsigned(response.proof),proofId:'PUBLIC-another-proof'},memorySourceTransportFixtureKey('cloud'));
 expect(()=>verifyIntegrationStrongResponse(resign({...response,proof:changed,proofDigest:integrationDigest(changed)}),{request,binding:first.binding,issuer},f.observation)).toThrow();
 expect(()=>decodeIntegrationStrongRequest({...first.request,phase:'execution'})).toThrow('INVALID_REQUEST');
 expect(()=>decodeIntegrationStrongRequest({...first.request,extraPermission:true})).toThrow('INVALID_REQUEST');
});

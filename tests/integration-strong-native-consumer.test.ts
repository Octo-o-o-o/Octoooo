import {expect,it} from 'vitest';
import {createPublicKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {integrationStrongAuthenticationFixtures} from '../scripts/integration-strong-auth-fixtures.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {integrationDigest,integrationBindingDigest} from '../protocol/src/integration-digest.js';
import {verifyIntegrationStrongResponseForNative,signIntegrationStrongResponse,signIntegrationStrongProof,type IntegrationStrongResponse} from '../protocol/src/integration-strong-auth.js';
import type {Host2ExecutionTicket} from '../protocol/src/integration.js';
const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const now=1900000000000,f=integrationStrongAuthenticationFixtures(golden.schemaDigest,now,golden.requests);
const unsigned=<T extends {signature:string}>(value:T)=>{const {signature,...body}=value;void signature;return body;};
// Explicit component authority facts, not a Native journal or direct RA signature.
function original(v:typeof f.cases[number]){
 const c=v.command,ticket:Host2ExecutionTicket={format:'anyvia.host.ticket/2',effectId:'PUBLIC-effect',origin:{kind:'personal_dispatch',id:v.binding.dispatchId},tenantId:c.tenantId,actorId:c.actorId,deviceId:c.deviceId,hostId:c.hostId,connectionId:c.connectionId,connectionEpoch:c.connectionEpoch,octodeskInstanceId:c.octodeskInstanceId,workspaceId:c.workspaceId,operationId:c.operationId,grantRef:c.grantRef,authorityEpoch:c.authorityEpoch,commandDigest:integrationDigest(c),bindingDigest:integrationBindingDigest(c),issuedAt:now,expiresAt:now+10000};
 return{request:v.request,command:c,ticket,approval:v.approval,instanceKey:createPublicKey(f.nativePublic),issuer:{kid:'PUBLIC-Gateway-issuer',key:createPublicKey(f.issuerPublic),enabled:true,revokedAt:null},recoveryFloor:{...v.proof.recovery,observedAt:now-1000},recoveryVerifiedAt:now};
}
const first=f.cases[0]!,verify=(response:unknown,expected=original(first))=>verifyIntegrationStrongResponseForNative(response,expected,f.observation);
function resign(value:IntegrationStrongResponse){return value.authorized?signIntegrationStrongResponse(unsigned(value),memorySourceTransportFixtureKey('cloud')):signIntegrationStrongResponse(unsigned(value),memorySourceTransportFixtureKey('cloud'));}
it('independently binds all 14 original Native commands while authenticating Anyvia-owned facts',()=>{
 for(const v of f.cases)expect(verifyIntegrationStrongResponseForNative(v.response,original(v),f.observation)).toEqual(v.response);
});
it('rejects even a Gateway-signed substitution of a Native-known dispatch, parent scope, target or command field',()=>{
 for(const field of ['dispatchId','scopeGrantId','executionGrantRef','instanceId','instanceFingerprint','operationId','workspaceId','objectId','expectedRevision','commandDigest','ownerMappingDigest']as const){
  const r=structuredClone(first.response);if(!r.authorized)throw Error('PUBLIC fixture');
  const changed=field==='expectedRevision'?'2':field.endsWith('Digest')||field==='instanceFingerprint'?integrationDigest('other'):'PUBLIC-other';
  r.proof=signIntegrationStrongProof({...unsigned(r.proof),binding:{...r.proof.binding,[field]:changed}},memorySourceTransportFixtureKey('cloud'));r.proofDigest=integrationDigest(r.proof);
  if(field==='dispatchId')r.consumed.dispatchId=changed;
  expect(()=>verify(resign(r)),field).toThrow();
 }
 const expected=original(first);expect(()=>verify(first.response,{...expected,ticket:{...expected.ticket,origin:{kind:'personal_dispatch',id:'PUBLIC-other'}}})).toThrow();
});
it('accepts only authenticated Anyvia-owned assertions and still checks current watermarks',()=>{
 const r=structuredClone(first.response);if(!r.authorized)throw Error('PUBLIC fixture');
 r.proof=signIntegrationStrongProof({...unsigned(r.proof),binding:{...r.proof.binding,scopeGrantRevision:2,scopeDigest:integrationDigest('new Original scope'),ownerLinkDigest:integrationDigest('new Original link'),authorityEpoch:2,vaultGeneration:2,restrictionSequence:1}},memorySourceTransportFixtureKey('cloud'));r.proofDigest=integrationDigest(r.proof);r.current.authorityEpoch=2;r.current.vaultGeneration=2;r.current.restrictionSequence=1;
 expect(verify(resign(r))).toEqual(resign(r));
 expect(()=>verify({...resign(r),signature:'A'.repeat(86)})).toThrow();
 const corrupted=structuredClone(r);corrupted.proof.signature='A'.repeat(86);corrupted.proofDigest=integrationDigest(corrupted.proof);expect(()=>verify(resign(corrupted))).toThrow();
 r.current.restrictionSequence=0;expect(()=>verify(resign(r))).toThrow();
});
it('requires a separate fresh pinned Original Recovery floor and rejects rollback, fork and changed authority',()=>{
 const e=original(first);
 for(const patch of [{authorityFingerprint:integrationDigest('other RA')},{sequence:'5'},{recordsDigest:integrationDigest('same sequence fork')},{observedAt:now-60001},{observedAt:now+10000},{complete:false}])expect(()=>verify(first.response,{...e,recoveryFloor:{...e.recoveryFloor,...patch} as typeof e.recoveryFloor})).toThrow();
 expect(()=>verify(first.response,{...e,recoveryVerifiedAt:now-60001})).toThrow();
 expect(()=>verify(first.response,{...e,recoveryVerifiedAt:NaN})).toThrow();
 const r=structuredClone(first.response);if(!r.authorized)throw Error('PUBLIC fixture');r.current.recovery={...r.current.recovery,sequence:'3'};expect(()=>verify(resign(r))).toThrow();
 expect(()=>verify(first.response,{...e,issuer:{...e.issuer,enabled:false}})).toThrow();
});

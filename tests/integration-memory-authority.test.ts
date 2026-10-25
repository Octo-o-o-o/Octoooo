import {expect,it} from 'vitest';
import {createPublicKey} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {integrationMemoryAuthorityPolicyDigest,verifyIntegrationMemoryAuthorityReceipt,verifyIntegrationMemoryAuthorityState,signIntegrationMemoryAuthorityReceipt,type IntegrationMemoryAuthorityReceipt,type IntegrationMemoryAuthorityState} from '../protocol/src/integration-memory-authority.js';
const f=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')).memoryAuthority as {receipts:IntegrationMemoryAuthorityReceipt[];state:IntegrationMemoryAuthorityState;notRegistered:IntegrationMemoryAuthorityState;verifyAt:number};
const key=createPublicKey(memorySourceTransportFixtureKey('native')),first=f.receipts[0]!;
const expected={instanceId:first.instanceId,instanceFingerprint:first.instanceFingerprint,connectionId:first.connectionId,connectionEpoch:first.connectionEpoch,sourceAuthorityId:first.registration.issuerAuthorityId};
const unsigned=(r:IntegrationMemoryAuthorityReceipt)=>{const {signature,...value}=r;void signature;return value;};
it('preserves actual Native registration/confirmation IDs and exact import/rotate/revoke CAS receipts',()=>{
  for(const receipt of f.receipts){expect(verifyIntegrationMemoryAuthorityReceipt(receipt,expected,key)).toEqual(receipt);expect(receipt.operatorAuthorization.assurance).toBe('native_confirmation');}
  expect(verifyIntegrationMemoryAuthorityState(f.state,expected,key,f.verifyAt)).toEqual(f.state);expect(verifyIntegrationMemoryAuthorityState(f.notRegistered,expected,key,f.verifyAt)).toEqual(f.notRegistered);
});
it('does not replace the real assigned ID/revision with a Recovery/Anyvia scope ID or claim UV',()=>{
  const value=structuredClone(first);value.registration.registrationId='PUBLIC-wrong-Recovery-authority';expect(()=>verifyIntegrationMemoryAuthorityReceipt(value,expected,key)).toThrow('AUTH_REVOKED');
  Reflect.set(value.operatorAuthorization,'assurance','user_verified');expect(()=>verifyIntegrationMemoryAuthorityReceipt(value,expected,key)).toThrow('INVALID_REQUEST');
});
it('requires exact signed policy and monotonically committed Native revision',()=>{
  const changed=structuredClone(f.receipts[1]!);changed.previousRevision='8';expect(()=>verifyIntegrationMemoryAuthorityReceipt(signIntegrationMemoryAuthorityReceipt(unsigned(changed),memorySourceTransportFixtureKey('native')),expected,key)).toThrow('AUTH_REVOKED');
  changed.previousRevision='1';changed.registration.purposes.push('PUBLIC-new-purpose');expect(()=>verifyIntegrationMemoryAuthorityReceipt(signIntegrationMemoryAuthorityReceipt(unsigned(changed),memorySourceTransportFixtureKey('native')),expected,key)).toThrow('AUTH_REVOKED');
  expect(integrationMemoryAuthorityPolicyDigest(changed.registration)).not.toBe(changed.policyDigest);
});
it('refuses stale status and another Native/connection while a durable receipt alone is only historical evidence',()=>{
  expect(()=>verifyIntegrationMemoryAuthorityState({...f.state,observedAt:f.verifyAt-30001},expected,key,f.verifyAt)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemoryAuthorityReceipt(first,{...expected,connectionEpoch:'999'},key)).toThrow('AUTH_REVOKED');
  expect(()=>verifyIntegrationMemoryAuthorityState(f.notRegistered,expected,createPublicKey(memorySourceTransportFixtureKey('cloud')),f.verifyAt)).toThrow('AUTH_REVOKED');
});

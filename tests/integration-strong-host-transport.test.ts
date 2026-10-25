import {expect,it} from 'vitest';
import {generateKeyPairSync} from 'node:crypto';
import {verifyNativeStrongPage,verifyNativeStrongAck} from '../apps/agent-host/src/integration-strong-transport.js';
import {signIntegrationStrongPage,signIntegrationStrongAck,signIntegrationStrongRequest} from '@anyvia/contracts/integration-strong-auth';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {strongHostFixture} from './integration-strong-host-fixture.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
const unsigned=<T extends {signature:string}>(v:T)=>{const {signature,...body}=v;void signature;return body;};
it('authenticates exact Native key, page poll/sequence and durable ACK; a signed tombstone advances the cursor without a request body',()=>{
 const f=strongHostFixture(),key=memorySourceTransportFixtureKey('native'),page=f.page(f.poll,[{sequence:'1',kind:'request',request:f.request}]);
 const verify=(p:unknown)=>verifyNativeStrongPage(p,f.poll,f.binding,f.instanceKey,f.request.schemaDigest,f.now+60000,f.now+2000);
 expect(verify(page)).toEqual(page);expect(verifyNativeStrongAck(f.ack,f.response,f.binding,f.instanceKey,f.request.schemaDigest,f.now+3000)).toEqual(f.ack);
 expect(verify(f.page(f.poll,[{sequence:'1',kind:'tombstone',nativeChallengeId:f.request.nativeChallengeId,requestDigest:integrationDigest(f.request),reason:'acknowledged'}])).through).toBe('1');
 for(const change of [{pollId:'other'},{nonce:Buffer.alloc(32,4).toString('base64url')},{instanceId:'other'},{connectionEpoch:'2'},{through:'2'},{from:'2'},{expiresAt:f.now+1000}])expect(()=>verify(signIntegrationStrongPage({...unsigned(page),...change},key))).toThrow();
 expect(()=>verify(signIntegrationStrongPage(unsigned(page),generateKeyPairSync('ed25519').privateKey))).toThrow();
 const bad=signIntegrationStrongRequest({...unsigned(f.request),ownerMapping:{...f.request.ownerMapping,remote:{...f.request.ownerMapping.remote,actorId:'other'}}},key);
 expect(()=>verify(f.page(f.poll,[{sequence:'1',kind:'request',request:bad}]))).toThrow();
 for(const change of [{nativeChallengeId:'other'},{responseDigest:integrationDigest('other')},{requestDigest:integrationDigest('other')},{instanceFingerprint:integrationDigest('other')},{persistedAt:f.now+10000}])expect(()=>verifyNativeStrongAck(signIntegrationStrongAck({...unsigned(f.ack),...change},key),f.response,f.binding,f.instanceKey,f.request.schemaDigest,f.now+3000)).toThrow();
});

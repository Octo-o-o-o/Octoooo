import {expect,it} from 'vitest';
import {createPublicKey,verify} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {canonicalHost} from '@anyvia/contracts/host';
import type {IntegrationMemoryPrivateResponse} from '@anyvia/contracts/integration-memory-private-exchange';
import {PersonalIntegrationMemorySigning} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-signing.js';
import {memoryPrivateFixtures} from '../scripts/integration-memory-private-fixtures.js';
import {memorySourceFixture} from './integration-memory-source-fixture.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
it('keeps dedicated Source signing keys in the original encrypted Vault, pins idempotent creation and refuses revoked, substituted or locked signing',async()=>{
  const x=await memorySourceFixture();try{
    const signing=new PersonalIntegrationMemorySigning(x.db,x.vault,x.actors,x.now),input={operationId:'PUBLIC-create-original-source-key',spaceId:'unified',notAfter:x.now()+3600000},budget=x.dispatch.inspectBudget(x.connection.originalScopeRef);
    const created=await signing.create(x.actor,input);expect(Object.hasOwn(created,'privateKey')).toBe(false);expect(created.key.fingerprint).not.toBe(x.connection.manifest.instanceFingerprint);expect(created.sourceNamespaces).toEqual([x.namespace]);
    expect(await signing.create(x.actor,input)).toEqual(created);expect(x.dispatch.inspectBudget(x.connection.originalScopeRef)).toEqual(budget);
    await expect(signing.create(x.actor,{...input,notAfter:input.notAfter+1})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    const encrypted=x.db.prepare("SELECT envelope FROM personal_objects WHERE kind='integration' AND id=?").get('integration-memory-key:'+created.id) as {envelope:string};expect(encrypted.envelope).not.toContain('PRIVATE KEY');
    const sample=memoryPrivateFixtures(golden.schemaDigest,x.now()).uses.find(value=>value.use==='model_send')!.bundles[0]!.response,{signature:oldSignature,...body}=sample;void oldSignature;
    // This is a crypto/storage test of a denied fixture response. It does not
    // assert a Native registration or grant a SourceUse permission.
    const unsigned={...body,sourceAuthorityId:created.sourceAuthorityId,kid:created.key.kid,decision:{kind:'denied' as const,reasonCode:'not_authorized' as const}};
    const response=signing.sign<IntegrationMemoryPrivateResponse>(created.id,unsigned,x.boundary()),{signature,...actual}=response;
    expect(verify(null,Buffer.from(canonicalHost(actual)),createPublicKey(created.key.publicKey),Buffer.from(signature,'base64url'))).toBe(true);
    expect(()=>signing.sign<IntegrationMemoryPrivateResponse>(created.id,{...unsigned,sourceAuthorityId:'PUBLIC-other-source'},x.boundary())).toThrow('AUTH_REVOKED');
    expect(()=>signing.sign<IntegrationMemoryPrivateResponse>(created.id,{...unsigned,kid:'PUBLIC-other-key'},x.boundary())).toThrow('AUTH_REVOKED');
    const restarted=new PersonalIntegrationMemorySigning(x.db,x.vault,x.actors,x.now);expect(await restarted.create(x.actor,input)).toEqual(created);
    const revoked=await restarted.revoke(x.actor,created.id,1);expect(revoked).toMatchObject({revision:2,state:'revoked'});expect(await restarted.revoke(x.actor,created.id,1)).toEqual(revoked);
    expect(()=>restarted.sign<IntegrationMemoryPrivateResponse>(created.id,unsigned,x.boundary())).toThrow('AUTH_REVOKED');
    x.vault.lock();expect(()=>restarted.sign<IntegrationMemoryPrivateResponse>(created.id,unsigned,x.boundary())).toThrow();
  }finally{x.close();}
});

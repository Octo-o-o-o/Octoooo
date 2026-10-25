import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {verifyIntegrationMemoryPrivateResponse} from '@anyvia/contracts/integration-memory-private-exchange';
import {originalMemoryPrivateUseIdentity} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-policy-query.js';
import {PersonalIntegrationMemorySourceAuthorizer} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-source-authorizer.js';
import {memorySourceAuthorizerFixture as fixture} from './integration-memory-source-authorizer-fixture.js';
import type {IntegrationMemoryPrivateRequest} from '@anyvia/contracts/integration-memory-private-exchange';

const writers=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8')).sourceWriters.groups as Array<{use:string;bundles:Array<{request:IntegrationMemoryPrivateRequest}>}>;
it.each(writers)('refuses authenticated $use before delegated identity, quota reservation or Native policy calls',async writer=>{
  const x=await fixture();let delegated=false,policy=false;
  try{
    // Synthetic authenticated Native port isolates the Original admission
    // boundary. It does not supply a real Native/Source writer permission.
    const policies={authenticate:(request:IntegrationMemoryPrivateRequest)=>({...x.query.authenticate(x.request),request}),authority:async()=>{policy=true;throw Error('PUBLIC unsupported writer reached Native policy');}};
    const identities={...x.identities,delegatedActor:async()=>{delegated=true;throw Error('PUBLIC unsupported writer reached delegated identity');}};
    const service=new PersonalIntegrationMemorySourceAuthorizer(x.db,x.vault,x.data,x.sources,x.signing,x.uses,policies,identities,x.recovery,x.now),before=x.budget();
    await expect(service.authorize(writer.bundles[0]!.request)).rejects.toMatchObject({code:'CAPABILITY_UNVERIFIED'});
    expect(delegated).toBe(false);expect(policy).toBe(false);expect(x.budget()).toEqual(before);
  }finally{x.close();}
});

it('signs only actual Original Source refs/grants, persists before transport and retries the identical response without charging again',async()=>{
  const x=await fixture();try{
    const result=await x.service.authorize(x.request);result.assertCurrent();expect(result.response.decision.kind).toBe('use');
    const auth=x.query.authenticate(x.request);verifyIntegrationMemoryPrivateResponse(result.response,x.request,auth.trust,x.now());
    if(result.response.decision.kind!=='use')throw Error('PUBLIC use response');expect(result.response.decision.proofs).toHaveLength(2);expect(result.response.decision.proofs[0]!.authorizations.use.grantId).toBe(x.disclosure.id);
    const budget=x.budget(),retry=await x.service.authorize(x.request);expect(retry.response).toEqual(result.response);expect(x.budget()).toEqual(budget);expect(x.nativeQueries()).toBe(2);
    await x.signing.revoke(x.actor,x.key.id,x.key.revision);expect(()=>result.assertCurrent()).toThrow();await expect(x.service.authorize(x.request)).rejects.toThrow();
  }finally{x.close();}
});
it('answers a fresh Native challenge from the accepted Original exchange, without another disclosure charge or fabricated engine use',async()=>{
  const x=await fixture();try{
    const first=await x.service.authorize(x.request);if(first.response.decision.kind!=='use')throw Error('PUBLIC use response');const budget=x.budget(),request=x.statusRequest(first.response.decision.proofs[0]!),result=await x.service.authorize(request);result.assertCurrent();
    const auth=x.query.authenticate(request);verifyIntegrationMemoryPrivateResponse(result.response,request,auth.trust,x.now(),{requestStartedAt:x.now(),responseReceivedAt:x.now(),monotonicElapsedMs:0});expect(result.response.decision.kind).toBe('status');expect(x.budget()).toEqual(budget);expect((await x.service.authorize(request)).response).toEqual(result.response);
  }finally{x.close();}
});
it('fails closed on Native policy unknown and on actual Original revocation during the Recovery await',async()=>{
  const unavailable=await fixture();try{unavailable.setNativeUnavailable();await expect(unavailable.service.authorize(unavailable.request)).rejects.toThrow('DELIVERY_UNKNOWN');expect(unavailable.uses.receipt(originalMemoryPrivateUseIdentity(unavailable.request),unavailable.request.payloadDigest)).toMatchObject({state:'reserved',responseDigest:null});}finally{unavailable.close();}
  const revoked=await fixture();try{revoked.beforeRecovery(async()=>{revoked.data.revoke('unified',revoked.disclosure.id,revoked.disclosure.revision,revoked.boundary());});await expect(revoked.service.authorize(revoked.request)).rejects.toThrow();expect(revoked.uses.receipt(originalMemoryPrivateUseIdentity(revoked.request),revoked.request.payloadDigest)).toMatchObject({state:'revoked',responseDigest:null});}finally{revoked.close();}
});
it('keeps an already persisted response unknown to transport if its post-persistence Recovery check fails, then reconciles the same bytes',async()=>{
  const x=await fixture();try{
    let reads=0;x.beforeRecovery(async()=>{if(++reads===2)throw new HostError('RESTORE_QUARANTINED');});
    await expect(x.service.authorize(x.request)).rejects.toThrow('RESTORE_QUARANTINED');
    const identity=originalMemoryPrivateUseIdentity(x.request),receipt=x.uses.receipt(identity,x.request.payloadDigest),original=x.uses.privateResponse(identity,x.request.payloadDigest),budget=x.budget();expect(receipt).toMatchObject({state:'released',responseDigest:integrationDigest(original)});
    x.beforeRecovery(async()=>{});const recovered=await x.service.authorize(x.request);await recovered.revalidate();recovered.assertCurrent();expect(recovered.response).toEqual(original);expect(x.budget()).toEqual(budget);
  }finally{x.close();}
});
it('refuses a signing or accounting authority from another Original Personal database',async()=>{
  const x=await fixture(),other=await fixture();try{
    expect(()=>new PersonalIntegrationMemorySourceAuthorizer(x.db,x.vault,x.data,x.sources,other.signing,x.uses,x.policies,x.identities,x.recovery,x.now)).toThrow('TENANT_MISMATCH');
    expect(()=>new PersonalIntegrationMemorySourceAuthorizer(x.db,x.vault,x.data,x.sources,x.signing,other.uses,x.policies,x.identities,x.recovery,x.now)).toThrow('TENANT_MISMATCH');
  }finally{x.close();other.close();}
});

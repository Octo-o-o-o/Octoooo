import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {INTEGRATION_MEMORY_PRIVATE_PROFILE,signIntegrationMemoryPrivateRequest} from '@anyvia/contracts/integration-memory-private-exchange';
import {PersonalIntegrationMemoryUses,type OriginalMemoryUseInput} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-uses.js';
import type {OriginalMemoryUseRecord} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-use-types.js';
import {memoryPrivateFixtures} from '../scripts/integration-memory-private-fixtures.js';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {memorySourceFixture} from './integration-memory-source-fixture.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
async function fixture(){
  const x=await memorySourceFixture({connectionId:golden.memoryTransport.approval.connectionId}),wire=memoryPrivateFixtures(golden.schemaDigest,x.now()),bundle=wire.uses.find(value=>value.use==='model_send')!.bundles[0]!,request=bundle.request;
  // The journal tests real original DataAccess and its quotas. The public
  // signatures/projection are fixture data; Source policy verification is a
  // separate boundary, not an authority granted by these adapter calls.
  const input:OriginalMemoryUseInput={identity:{connectionId:request.connectionId,nativeInstanceId:request.octodeskInstanceId,kind:'use',useOperationId:request.payload.projection.useOperationId,sourceAuthorityId:request.sourceAuthorityId},sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,spaceId:'unified',use:'model_send',recipient:x.registry.resolve(x.registered[1]!.id),contextIds:x.modelContexts.contexts.map(context=>context.id),expected:x.boundary()};
  const uses=new PersonalIntegrationMemoryUses(x.db,x.vault,x.data,x.now),budget=()=>x.db.prepare('SELECT * FROM personal_data_budget WHERE grant_id=?').get(x.modelContexts.grant.id);
  return{...x,request,response:bundle.response,input,uses,budget};
}
it('reserves the original private/2 business use once, preserves the signed response and never renews expiry or treats release as engine use',async()=>{
  const x=await fixture();try{
    const receipt=x.uses.reservePrivate(x.input,x.request),budget=x.budget();expect(receipt).toMatchObject({state:'reserved',nativeUseEvidence:'not_observed'});expect(budget).toMatchObject({uses_reserved:2});
    expect(x.uses.reservePrivate(x.input,x.request)).toEqual(receipt);expect(x.budget()).toEqual(budget);
    expect(x.uses.releasePrivate(x.input.identity,x.request,x.response)).toMatchObject({state:'released',responseDigest:integrationDigest(x.response),nativeUseEvidence:'not_observed'});
    expect(x.uses.privateResponse(x.input.identity,x.input.requestDigest)).toEqual(x.response);expect(x.budget()).toEqual(budget);
    expect(x.uses.privateExchange(x.input.requestDigest)).toEqual({request:x.request,response:x.response});
    expect(()=>x.uses.response(x.input.identity,x.input.requestDigest)).toThrow('PROTOCOL_INCOMPATIBLE');
    expect(()=>x.uses.releasePrivate(x.input.identity,x.request,{...x.response,responseId:'PUBLIC-conflicting-private-response'})).toThrow('IDEMPOTENCY_CONFLICT');
    x.advance(46000);expect(()=>x.uses.privateResponse(x.input.identity,x.input.requestDigest)).toThrow('DELIVERY_UNKNOWN');expect(()=>x.uses.releasePrivate(x.input.identity,x.request,x.response)).toThrow('AUTH_REVOKED');
    expect(x.uses.receipt(x.input.identity,x.input.requestDigest)).toMatchObject({state:'released',responseDigest:integrationDigest(x.response)});expect(x.budget()).toEqual(budget);
  }finally{x.close();}
});
it('checks private purpose and receiver binding before charging and purges proof bodies on original revocation without refunding an unknown use',async()=>{
  const x=await fixture();try{
    const before=x.budget(),{signature:oldSignature,payloadDigest:oldDigest,...unsigned}=x.request;void oldSignature;void oldDigest;
    const differentPurpose=signIntegrationMemoryPrivateRequest({...unsigned,payload:{...unsigned.payload,purpose:'PUBLIC-ungranted-purpose'}},memorySourceTransportFixtureKey('native'));
    expect(()=>x.uses.reservePrivate({...x.input,requestDigest:differentPurpose.payloadDigest},differentPurpose)).toThrow('AUTH_REVOKED');expect(x.budget()).toEqual(before);
    expect(()=>x.uses.reservePrivate({...x.input,recipient:{...x.input.recipient,sessionId:'PUBLIC-other-receiver'}},x.request)).toThrow('IDEMPOTENCY_CONFLICT');expect(x.budget()).toEqual(before);
    x.uses.reservePrivate(x.input,x.request);x.uses.releasePrivate(x.input.identity,x.request,x.response);const charged=x.budget();
    x.data.revoke('unified',x.modelContexts.grant.id,x.modelContexts.grant.revision,x.boundary());
    expect(x.uses.receipt(x.input.identity,x.input.requestDigest)).toMatchObject({state:'revoked',responseDigest:integrationDigest(x.response)});expect(x.budget()).toEqual(charged);
    expect(()=>x.uses.privateResponse(x.input.identity,x.input.requestDigest)).toThrow('AUTH_REVOKED');expect(()=>x.uses.reservePrivate(x.input,x.request)).toThrow();
    expect(()=>x.uses.privateExchange(x.input.requestDigest)).toThrow();
    const row=x.db.prepare('SELECT object_id FROM personal_integration_memory_uses').get() as {object_id:string};
    expect(x.vault.readServiceObject<{input:{wireProfile:string};response:unknown}>('integration',row.object_id)!.value).toMatchObject({input:{wireProfile:INTEGRATION_MEMORY_PRIVATE_PROFILE},response:null,privateRequest:null});
  }finally{x.close();}
});
it('keeps one business identity across legacy and private wire profiles instead of allocating a second quota reservation',async()=>{
  const x=await fixture();try{
    const legacy={...x.input,sourceRequestId:'PUBLIC-original-legacy-request',requestDigest:integrationDigest('PUBLIC-original-legacy-payload')};
    const original=x.uses.reserve(legacy),charged=x.budget();expect(()=>x.uses.reservePrivate(x.input,x.request)).toThrow('IDEMPOTENCY_CONFLICT');expect(x.budget()).toEqual(charged);expect(x.uses.receipt(legacy.identity,legacy.requestDigest)).toEqual(original);
  }finally{x.close();}
});
it('retains unscoped legacy identities as a family barrier in both directions without charging again',async()=>{
  for(const privateFirst of [false,true]){
    const x=await fixture();try{
      const {sourceAuthorityId,...identity}=x.input.identity;void sourceAuthorityId;
      const legacy={...x.input,identity,sourceRequestId:'PUBLIC-unscoped-old-request',requestDigest:integrationDigest('PUBLIC-unscoped-old-request')};
      if(privateFirst)x.uses.reservePrivate(x.input,x.request);else x.uses.reserve(legacy);
      const budget=x.budget();
      expect(()=>privateFirst?x.uses.reserve(legacy):x.uses.reservePrivate(x.input,x.request)).toThrow('IDEMPOTENCY_CONFLICT');expect(x.budget()).toEqual(budget);expect(x.db.prepare('SELECT COUNT(*) n FROM personal_integration_memory_uses').get()).toEqual({n:1});
    }finally{x.close();}
  }
});
it('keeps distinct explicit Source projections for one Native use independent and charges each original context once',async()=>{
  const x=await fixture();try{
    x.uses.reservePrivate(x.input,x.request);const other=x.makeContexts(1),{signature,payloadDigest,...unsigned}=x.request;void signature;void payloadDigest;
    // Only journal/accounting semantics are under test. These are synthetic
    // signed metadata, not approval of a second Source or Native admission.
    const authority='PUBLIC-another-explicit-original-source',request=signIntegrationMemoryPrivateRequest({...unsigned,sourceRequestId:'PUBLIC-second-source-request',sourceAuthorityId:authority,payload:{...unsigned.payload,projection:{...unsigned.payload.projection,route:{...unsigned.payload.projection.route,sourceAuthorityId:authority}}}},memorySourceTransportFixtureKey('native'));
    const input={...x.input,identity:{...x.input.identity,sourceAuthorityId:authority},sourceRequestId:request.sourceRequestId,requestDigest:request.payloadDigest,contextIds:other.contexts.map(c=>c.id)};
    const receipt=x.uses.reservePrivate(input,request),budget=x.db.prepare('SELECT * FROM personal_data_budget ORDER BY grant_id').all();expect(x.uses.reservePrivate(input,request)).toEqual(receipt);expect(x.db.prepare('SELECT * FROM personal_data_budget ORDER BY grant_id').all()).toEqual(budget);
    expect(x.budget()).toMatchObject({uses_reserved:2});expect(x.db.prepare('SELECT uses_reserved FROM personal_data_budget WHERE grant_id=?').get(other.grant.id)).toEqual({uses_reserved:2});expect(x.db.prepare('SELECT COUNT(*) n FROM personal_integration_memory_uses').get()).toEqual({n:2});
    expect(()=>x.uses.reservePrivate({...input,requestDigest:x.request.payloadDigest},x.request)).toThrow('IDEMPOTENCY_CONFLICT');expect(x.db.prepare('SELECT * FROM personal_data_budget ORDER BY grant_id').all()).toEqual(budget);
  }finally{x.close();}
});
it('does not replace the durable Native request with another signed request or hydrate a retained minimal private receipt',async()=>{
  const x=await fixture();try{
    const receipt=x.uses.reservePrivate(x.input,x.request),{signature,payloadDigest,...unsigned}=x.request;void signature;void payloadDigest;
    const substitute=signIntegrationMemoryPrivateRequest({...unsigned,challenge:'P'.repeat(43)},memorySourceTransportFixtureKey('native')),budget=x.budget();
    expect(()=>x.uses.releasePrivate(x.input.identity,substitute,x.response)).toThrow('IDEMPOTENCY_CONFLICT');expect(x.budget()).toEqual(budget);
    // Faithful minimal-receipt state: original accounting stays immutable,
    // while no caller is allowed to fill its missing revocable cache later.
    const objectId='integration-memory-use:'+receipt.id;
    x.db.transaction(()=>{
      const item=x.vault.readServiceObject<OriginalMemoryUseRecord>('integration',objectId)!,value=item.value;
      delete value.privateRequest;value.revision++;
      x.db.prepare('UPDATE personal_integration_memory_uses SET revision=? WHERE id=? AND revision=?').run(value.revision,value.id,item.revision);x.vault.writeServiceObject('integration',objectId,value.revision,value);x.vault.recordIntegrationMemoryMetadata(objectId,x.boundary());
    }).immediate();
    expect(()=>x.uses.releasePrivate(x.input.identity,x.request,x.response)).toThrow('DELIVERY_UNKNOWN');expect(()=>x.uses.privateExchange(x.input.requestDigest)).toThrow('DELIVERY_UNKNOWN');expect(x.uses.reservePrivate(x.input,x.request)).toEqual(receipt);expect(x.budget()).toEqual(budget);
    expect(x.vault.readServiceObject<{privateRequest?:unknown}>('integration',objectId)!.value.privateRequest).toBeUndefined();
  }finally{x.close();}
});

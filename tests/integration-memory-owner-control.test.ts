import {expect,it,vi} from 'vitest';
import {validOwnerHttpContract} from '@anyvia/contracts/owner';
import type {PersonalMemoryDirectRequest} from '@anyvia/contracts/personal-execution';
import {memoryOwnerRequest} from '../apps/gateway/src/gateway/personal-memory-owner-runtime.js';
import {memoryOwnerFixture} from './integration-memory-owner-fixture.js';
import {randomUUID} from 'node:crypto';
import {parsePersonalMemoryOwner} from '../apps/gateway/src/gateway/personal-integration-memory-owner-http.js';
import {PersonalIntegrationMemorySigning} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-signing.js';
import {memorySourceFixture} from './integration-memory-source-fixture.js';
import {validOwnerResponse} from '../apps/web/src/owner/responses.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';

it('Owner Memory delegates to Original SQLite and returns only closed public metadata through revocation reconciliation',async()=>{
 const f=await memoryOwnerFixture();try{
  const signing=new PersonalIntegrationMemorySigning(f.db,f.vault,f.actors,f.now),memory={registry:f.registry,sources:f.sources,signing};
  const call=async(input:PersonalMemoryDirectRequest)=>{
   const read=['memory.receivers.list','memory.keys.list','memory.sources.list','memory.sources.get'].includes(input.action),id=randomUUID(),body=read?{...input,action:'integration.'+input.action}:{action:'integration.memory.intents.stage',id,connectionId:f.connection.connectionId,input};
   let response=await memoryOwnerRequest({...memory,ownerIntents:f.ownerIntents},f.actor,parsePersonalMemoryOwner(body,body.action.slice('integration.'.length)));
   expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',response,JSON.stringify(body))).toBe(true);
   if(!read){const execute={action:'memory.intents.execute' as const,id,expectedRevision:1};response=await memoryOwnerRequest({...memory,ownerIntents:f.ownerIntents},f.actor,execute);expect(validOwnerResponse('personal-execution','/v3/owner/personal/execution',response,JSON.stringify({...execute,action:'integration.'+execute.action}))).toBe(true);}
   const result=response.kind==='memory_intent'?response.value.result:response;if(!result)throw Error('PUBLIC unknown operation');
   expect(validOwnerHttpContract('personal-execution',result)).toBe(true);expect(JSON.stringify(result)).not.toContain('PRIVATE KEY');for(const r of f.records)expect(JSON.stringify(result)).not.toContain(r.text);return result;
  };
  const receivers=await call({action:'memory.receivers.list',connectionId:f.connection.connectionId,after:null});expect(receivers).toMatchObject({kind:'memory_receivers',next:null});if(receivers.kind!=='memory_receivers')throw Error('PUBLIC kind');expect(receivers.items).toHaveLength(2);
  const prepared=await call({action:'memory.sources.prepare',input:f.input});expect(prepared).toMatchObject({kind:'memory_source',value:{operationId:f.input.operationId,engineUse:'not_observed'}});
  const again=await call({action:'memory.sources.get',connectionId:f.connection.connectionId,operationId:f.input.operationId});expect(again).toEqual(prepared);
  const list=await call({action:'memory.sources.list',connectionId:f.connection.connectionId,after:null});expect(list).toMatchObject({kind:'memory_sources',items:[prepared.kind==='memory_source'?prepared.value:null]});
  const created=await call({action:'memory.keys.create',spaceId:'unified',operationId:'PUBLIC-source-key',notAfter:f.now()+600000});if(created.kind!=='memory_key')throw Error('PUBLIC kind');
  expect(await call({action:'memory.keys.list',spaceId:'unified',after:null})).toMatchObject({kind:'memory_keys',items:[created.value]});
  await call({action:'memory.keys.revoke',id:created.value.id,expectedRevision:1});
  expect(await call({action:'memory.keys.list',spaceId:'unified',after:null})).toMatchObject({items:[{state:'revoked',revision:2}]});
  const revoked=await call({action:'memory.receivers.revoke',id:f.registered[0]!.id,expectedRevision:1,operationId:'PUBLIC-revoke-receiver'});expect(revoked).toMatchObject({nativeStopConfirmed:false,stopIntentRecorded:true});
  expect(await call({action:'memory.receivers.list',connectionId:f.connection.connectionId,after:null})).toMatchObject({items:expect.arrayContaining([expect.objectContaining({state:'revoked',pendingStops:1})])});
  await expect(call({action:'memory.sources.prepare',input:f.input})).rejects.toThrow();
  expect(await call({action:'memory.sources.get',connectionId:f.connection.connectionId,operationId:f.input.operationId})).toEqual(prepared);
  expect(await call({action:'memory.sources.list',connectionId:'PUBLIC-other-connection',after:null})).toMatchObject({items:[]});
  expect(validOwnerHttpContract('personal-execution',{...prepared,payload:'PUBLIC secret'})).toBe(false);
 }finally{f.close();}
});

// Uses the real runtime method and Original Memory stores, with explicit
// synthetic session/identity ports; not physical UV or Native evidence.
it.each(['current','owner-rotated','identity-revoked','csrf-rejected']as const)('Memory response boundary after asynchronous Original work: %s',async scenario=>{
 const f=await memorySourceFixture();try{
  let current=true,identity=true;
  const signing=new PersonalIntegrationMemorySigning(f.db,f.vault,f.actors,f.now);
  await signing.create(f.actor,{spaceId:'unified',operationId:'PUBLIC-boundary-key',notAfter:f.now()+60000});
  const list=signing.listForOwner.bind(signing);vi.spyOn(signing,'listForOwner').mockImplementation(async(...args)=>{const result=await list(...args);if(scenario==='owner-rotated')current=false;if(scenario==='identity-revoked')identity=false;return result;});
  const deliver=vi.fn(),runtime={identity:{tenant:f.actor.scope.tenant},ownerFence:()=>()=>{if(!current)throw Error('PUBLIC Owner rotated');},run:async(action:()=>Promise<void>)=>action(),sessions:{authenticate:async()=>({}),csrf:()=>{if(scenario==='csrf-rejected')throw Error('PUBLIC csrf rejected');}},identities:{actor:async()=>f.actor,assertCurrent:()=>{if(!identity)throw Error('PUBLIC identity revoked');}},memory:{registry:f.registry,sources:f.sources,signing},lifecycle:{assertCurrent:()=>{}},writer:{assertCurrent:()=>{}}}as unknown as PersonalExecutionRuntime;
  const promise=PersonalExecutionRuntime.prototype.ownerIntegration.call(runtime,'PUBLIC-bearer','PUBLIC-csrf','http://localhost',f.boundary(),undefined,{action:'memory.keys.list',spaceId:'unified',after:null},deliver);
  if(scenario==='current'){await promise;expect(deliver).toHaveBeenCalledOnce();}else{await expect(promise).rejects.toThrow();expect(deliver).not.toHaveBeenCalled();}
 }finally{f.close();}
});

it('bounded Owner Memory pages keep revoked keys and enforce original boundaries and closed input',async()=>{
 const f=await memorySourceFixture();try{
  const signing=new PersonalIntegrationMemorySigning(f.db,f.vault,f.actors,f.now);
  for(let i=0;i<49;i++)await signing.create(f.actor,{operationId:'PUBLIC-key-'+i,spaceId:'unified',notAfter:f.now()+600000});
  const first=await signing.listForOwner(f.actor,'unified',null);expect(first.items).toHaveLength(48);expect(first.next).not.toBeNull();
  const second=await signing.listForOwner(f.actor,'unified',first.next);expect(second.items).toHaveLength(1);expect(second.next).toBeNull();expect(new Set([...first.items,...second.items].map(k=>k.id)).size).toBe(49);
  for(const action of ['memory.keys.list','memory.sources.list','memory.receivers.list']){
   expect(()=>parsePersonalMemoryOwner({action,after:null,spaceId:'unified',connectionId:f.connection.connectionId,privateKey:'PUBLIC-forbidden'},action)).toThrow();
  }
  await expect(signing.listForOwner({...f.actor,originalScopeGrantId:'PUBLIC-delegated'},'unified',null)).rejects.toThrow();
  await expect(f.registry.listForOwner({...f.actor,scope:{...f.actor.scope,actor:'PUBLIC-other'}},f.connection.connectionId,null)).rejects.toThrow();
  await expect(f.sources.listForOwner(f.actor,f.connection.connectionId,'not-a-cursor')).rejects.toThrow();
  await expect(signing.listForOwner({...f.actor,ownerBoundary:{...f.boundary(),vaultGeneration:f.boundary().vaultGeneration+1}},'unified',null)).rejects.toThrow();
 }finally{f.close();}
});

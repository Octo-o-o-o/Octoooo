import {randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {validOwnerHttpContract,type OwnerHttpContract} from '@anyvia/contracts/owner';
import type {PersonalDataGrant,PersonalDataGrantInput,PersonalIntegrationDataUse,PersonalDataContextView} from '@anyvia/contracts/types';
import {personalDataHttp} from '../apps/gateway/src/gateway/personal-data-http.js';
import {memorySourceFixture} from './integration-memory-source-fixture.js';

function grantInput(g:PersonalDataGrant):PersonalDataGrantInput{
  return{clientId:randomUUID(),kind:g.kind,spaceId:g.spaceId,caseId:g.caseId,principalId:g.principalId,processingPurpose:g.processingPurpose,recordRevisions:structuredClone(g.recordRevisions),fields:[...g.fields],expiresAt:g.expiresAt,maxUses:g.maxUses,maxBytes:g.maxBytes};
}

it('Owner handlers and strict response decoders retain all eight explicit original Memory rights without disclosing compiled bodies',async()=>{
  const f=await memorySourceFixture();try{
    const call=async(method:string,path:string,input?:unknown,contract?:OwnerHttpContract)=>{
      let response:{status:number;body:unknown}|undefined;
      expect(await personalDataHttp(method,new URL('/v3/owner/personal/'+path,'https://owner.invalid'),{data:f.data,dispatch:f.dispatch,readJson:async()=>input,reply:(status,body)=>{response={status,body};}})).toBe(true);
      expect(response).toBeDefined();if(contract)expect(validOwnerHttpContract(contract,response!.body)).toBe(true);return response!;
    };
    const rights:PersonalIntegrationDataUse[]=['query','read','host_transfer','model_send','capture','review','apply','forget'];
    for(const integrationUse of rights){
      const input=grantInput(f.hostContexts.grant);
      const grant={...input,clientId:randomUUID(),integrationUse,fields:integrationUse==='query'||integrationUse==='forget'?['semanticKey']:['text']};
      const created=await call('POST','data-grants',{action:'create',expected:f.boundary(),grant},'personal-data-grant');expect(created.status).toBe(201);
      const current=created.body as PersonalDataGrant;expect(current.integrationUse).toBe(integrationUse);
      await call('GET','data-grant-version?'+new URLSearchParams({spaceId:'unified',id:current.id,revision:'1'}),undefined,'personal-data-grant-version');
      expect(validOwnerHttpContract('personal-data-grant',{...current,integrationUse:'all'})).toBe(false);
      expect(validOwnerHttpContract('personal-data-grant',{...current,kind:'processor_read'})).toBe(false);
      expect(validOwnerHttpContract('personal-data-grant',{...current,principalId:'anyvia.local.owner'})).toBe(false);
    }
    await call('GET','data-grant-list?spaceId=unified&kind=recipient_disclosure',undefined,'personal-data-grant-list');
    const receipt=await call('GET','data-context-receipt?'+new URLSearchParams({spaceId:'unified',id:f.hostContexts.contexts[0]!.id}),undefined,'personal-data-context-receipt');
    expect(receipt.body).toMatchObject({state:'retained',scope:{integrationUse:'host_transfer'}});
    expect(JSON.stringify(receipt.body)).not.toContain(f.records[0]!.text);expect(receipt.body).not.toHaveProperty('payload');
    const list=await call('GET','data-context-list?spaceId=unified',undefined,'personal-data-context-list');expect(list.body).toHaveProperty('contexts');
    // An Owner compile receipt is not a dispatch, Native acceptance or model-use receipt.
    const context=receipt.body as PersonalDataContextView;if(context.state==='erased')throw Error('Public fixture unexpectedly erased');
    expect(()=>f.data.enqueue(f.dispatch,'unified',context.id,f.boundary())).toThrow('原生编译');
    expect(validOwnerHttpContract('personal-data-grant',f.processor)).toBe(true);
    await expect(call('POST','data-grants',{action:'create',expected:f.boundary(),grant:grantInput(f.hostContexts.grant)})).rejects.toThrow('单项资料用途');
  }finally{f.close();}
});

it('retains 256-character Native identities through actual Original grants and strict Owner responses',async()=>{
  const token='𠮷'.repeat(256),f=await memorySourceFixture({nativeOpaqueId:token});try{
    const grant=f.modelContexts.grant,context=f.data.receiptForOwner(f.data.readContextForOwner('unified',f.modelContexts.contexts[0]!.id).context);
    expect(grant.principal.installationId).toBe(token);expect(grant.principal.sessionId).toBe(token);
    expect(validOwnerHttpContract('personal-data-grant',grant)).toBe(true);
    expect(validOwnerHttpContract('personal-data-context',context)).toBe(true);
    expect(validOwnerHttpContract('personal-data-context-receipt',f.data.ownerReads().context('unified',context.id))).toBe(true);
    expect(validOwnerHttpContract('personal-data-context-list',f.data.ownerReads().contexts('unified'))).toBe(true);
    expect(validOwnerHttpContract('personal-data-principals',f.data.ownerPrincipals('unified'))).toBe(true);
    expect(validOwnerHttpContract('personal-data-grant',{...grant,principal:{...grant.principal,installationId:token+'𠮷'}})).toBe(false);
    expect(validOwnerHttpContract('personal-data-grant',{...grant,principal:{...grant.principal,providerId:'old-provider'}})).toBe(false);
    expect(validOwnerHttpContract('personal-data-grant',{...grant,principal:{...grant.principal,sessionId:'native/ bad'}})).toBe(false);
  }finally{f.close();}
});
it.each(['query','forget'] as const)('%s retains its metadata-only boundary instead of trimming original hard constraints',async integrationUse=>{
  const f=await memorySourceFixture();try{
    const input=grantInput(f.hostContexts.grant);
    const base={...input,integrationUse,clientId:randomUUID()};
    expect(()=>f.data.create({...base,fields:['text']},f.boundary())).toThrow();
    expect(()=>f.data.create({...base,fields:['semanticKey'],caseRequirements:{revision:1,fields:['hardConstraints']}},f.boundary())).toThrow();
    expect(f.data.create({...base,fields:['semanticKey']},f.boundary()).integrationUse).toBe(integrationUse);
  }finally{f.close();}
});

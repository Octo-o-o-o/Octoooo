import {it,expect,vi} from 'vitest';
import {createHash} from 'node:crypto';
import {compileOpenCodeModelTarget} from '../../apps/gateway/src/modules/shared/opencode-model-target.js';
import {pinnedPriceEvidence} from '../../apps/gateway/src/modules/shared/model-price-evidence.js';
import {inspectProviderMediaEncoding,assertProviderMediaEncoding,releaseProviderMediaEncoding,type ProviderMediaEffect} from '../../apps/gateway/src/modules/shared/provider-media-encoding.js';
function fixture(){const time=pinnedPriceEvidence.validFrom,bytes=Buffer.from('public exact image fixture'),effect:ProviderMediaEffect={target:compileOpenCodeModelTarget({recipientId:'synthetic',credentialReferenceDigest:'a'.repeat(64),maxOutputTokens:4096,maxCostMicros:1000000},time),prompt:'public image task',system:[{type:'text',text:'pinned synthetic system'}],images:[{id:'image-1',revision:1,sha256:createHash('sha256').update(bytes).digest('hex'),mimeType:'image/png',byteLength:bytes.length}]};const value={model:effect.target.modelId,system:effect.system,messages:[{role:'user',content:[{type:'text',text:effect.prompt,cache_control:{type:'ephemeral'}},{type:'image',source:{type:'base64',media_type:'image/png',data:bytes.toString('base64')}}]}],stream:true,max_tokens:4096,service_tier:'standard_only'};return{time,effect,value,body:Buffer.from(JSON.stringify(value))};}
it('UPGRADE.T10.399 exact image effect and encoded buffer have independent immutable digests',()=>{const f=fixture(),p=inspectProviderMediaEncoding(f.effect,f.body,f.time);expect(p.effectDigest).not.toBe(p.encodedDigest);assertProviderMediaEncoding(p,f.effect,f.body,f.time);expect(()=>assertProviderMediaEncoding(p,f.effect,Buffer.from(f.body),f.time)).toThrow();f.body[20]=f.body[20]!^1;expect(()=>assertProviderMediaEncoding(p,f.effect,f.body,f.time)).toThrow();releaseProviderMediaEncoding(p);expect(()=>assertProviderMediaEncoding(p,f.effect,f.body,f.time)).toThrow();});
it('UPGRADE.T10.400 extra provider fields, URLs, reordered image and prompt changes are rejected',()=>{
 const f=fixture(),v=f.value,text=v.messages[0]!.content[0]!,image=v.messages[0]!.content[1]!;
 const messages=(content:unknown[])=>({...v,messages:[{role:'user',content}]});
 const variants=[{...v,tools:[]},messages([text,image,image]),messages([text,{type:'image',source:{type:'url',url:'https://invalid.example'}}]),messages([{...text,text:'changed'},image]),{...v,system:[...v.system,{type:'text',text:'extra'}]},messages([text,{type:'image',source:{type:'base64',media_type:'image/png',data:Buffer.from('public exact image fixturf').toString('base64')}}])];
 for(const value of variants)expect(()=>inspectProviderMediaEncoding(f.effect,Buffer.from(JSON.stringify(value)),f.time)).toThrow();
});

import {publishOwnedProviderMedia,resolveOwnedProviderMedia,listOwnedProviderMedia} from '../../apps/gateway/src/modules/shared/owned-provider-media.js';
import {openCodeTargetDigest} from '../../apps/gateway/src/modules/shared/opencode-model-target.js';
import {publishOpenCodePreparedMedia,inspectOpenCodePreparedMedia,claimOpenCodePreparedMedia,closeOpenCodePreparedMedia,type OpenCodePreparedMedia} from '../../apps/gateway/src/modules/shared/opencode-media-runtime.js';
it('UPGRADE.T10.406 native media capability rejects serialized, changed intent, different instance and second claim',()=>{
 let current=true,closed=0;const writer={inspect(){},beforeWrite(){},dispose(){closed++;}};
 const ticket=publishOpenCodePreparedMedia({invocationId:'original',payloadJson:'{"prompt":"original"}',instanceEpoch:'instance-one',files:[{uri:'data:image/png;base64,cHVibGlj'}],writer,assertCurrent(){if(!current)throw Error('original revoked');},close(){closed++;}});
 try{
  expect(()=>claimOpenCodePreparedMedia({} as OpenCodePreparedMedia,'original','{"prompt":"original"}','instance-one')).toThrow();
  expect(()=>inspectOpenCodePreparedMedia(ticket,'original','{"prompt":"other"}','instance-one')).toThrow();
  expect(()=>claimOpenCodePreparedMedia(ticket,'original','{"prompt":"original"}','instance-two')).toThrow();
  const claimed=claimOpenCodePreparedMedia(ticket,'original','{"prompt":"original"}','instance-one');
  expect(()=>claimOpenCodePreparedMedia(ticket,'original','{"prompt":"original"}','instance-one')).toThrow();
  current=false;expect(()=>claimed.assertCurrent()).toThrow('original revoked');claimed.close();expect(claimed.files).toEqual([]);expect(()=>claimed.assertCurrent()).toThrow('closed');
 }finally{closeOpenCodePreparedMedia(ticket);}expect(closed).toBe(2);
});
it('UPGRADE.T10.407 media deadline holds while cleanup timer is delayed and synchronous authorization consumes time',()=>{
 let time=100;const clock=vi.spyOn(performance,'now').mockImplementation(()=>time);
 const create=(advance=false)=>publishOpenCodePreparedMedia({invocationId:'original',payloadJson:'{}',instanceEpoch:'instance',files:[{uri:'data:image/png;base64,cHVibGlj'}],writer:{inspect(){},beforeWrite(){},dispose(){}},assertCurrent(){if(advance)time+=30000;},close(){}});
 const first=create();try{time=30100;expect(()=>claimOpenCodePreparedMedia(first,'original','{}','instance')).toThrow('expired');}finally{closeOpenCodePreparedMedia(first);}
 time=40000;const second=create(true);try{expect(()=>claimOpenCodePreparedMedia(second,'original','{}','instance')).toThrow('expired');}finally{closeOpenCodePreparedMedia(second);clock.mockRestore();}
});
it('UPGRADE.T10.401 private runtime registration does not accept unregistered JSON identity and expires on exact scope close',()=>{const f=fixture(),clock=vi.spyOn(Date,'now').mockReturnValue(f.time);try{let live=true;const binding={protocol:'opencode-server' as const,connectionId:'synthetic-connection',connectionRevision:1,connectionEpoch:1,hostId:'synthetic-host',instanceEpoch:'synthetic-instance',profileDigest:'b'.repeat(64),modelTarget:f.effect.target,policy:{evidenceId:'synthetic-evidence',expiresAt:f.time+10000,readOnly:true as const,networkDisabled:false,builtInToolsDisabled:true as const,networkRecipientDigest:openCodeTargetDigest(f.effect.target)}};expect(()=>resolveOwnedProviderMedia('provider-media:forged')).toThrow();const remove=publishOwnedProviderMedia(binding,()=>{if(!live)throw Error('original scope closed');});try{const p=listOwnedProviderMedia().find(p=>p.installationId===binding.instanceEpoch)!;expect(p.audience).toBe('https://api.anthropic.com/v1/messages');live=false;expect(()=>resolveOwnedProviderMedia(p.id)).toThrow('original scope closed');}finally{remove();}expect(listOwnedProviderMedia()).toEqual([]);}finally{clock.mockRestore();}});

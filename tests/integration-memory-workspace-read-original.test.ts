import {expect,it} from 'vitest';
import {randomUUID} from 'node:crypto';
import {memorySourceFixture} from './integration-memory-source-fixture.js';
import type {IntegrationMemoryReceiverRegistration} from '@anyvia/contracts/integration-memory-lifecycle';
it('keeps the immutable source reference and requires a separately approved original read grant/context and bindUse before compilation read',async()=>{
 const f=await memorySourceFixture();try{
  const prepared=await f.sources.prepare(f.actor,f.input),entry=prepared.packet.entries[0]!,ref=entry.sourceAccessRef!;
  const original=f.sources.resolve(f.request(ref),f.boundary()).originalSource,model=f.receivers[1]!;if(model.subject.kind!=='native')throw Error('PUBLIC Native fixture');
  const receiver:IntegrationMemoryReceiverRegistration={...structuredClone(model),registeredRecipientId:'PUBLIC-original-workspace-reader',binding:{kind:'native_user',instanceId:model.subject.instanceId,instanceFingerprint:model.subject.instanceFingerprint},uses:['read'],processingLocation:'native:'+model.subject.instanceId};
  f.receivers.push(receiver);const registered=await f.approve(receiver);
  const lookup={...f.request(ref),registeredRecipientId:receiver.registeredRecipientId,recipientRevision:receiver.revision,configurationEpoch:receiver.configurationEpoch,use:'read' as const};
  // Neither the new Native directory registration nor the original model
  // context grants read access to this existing opaque source reference.
  expect(()=>f.sources.resolve(lookup,f.boundary())).toThrow('AUTH_REVOKED');
  await expect(f.sources.bindUse(f.actor,{operationId:'PUBLIC-wrong-context',sourceAccessRef:ref,principalId:registered.id,contextId:f.modelContexts.contexts[0]!.id,use:'read',expectedRevision:1})).rejects.toThrow();
  const record=f.records[0]!,base={spaceId:'unified',caseId:f.processor.caseId!,processingPurpose:receiver.purposes[0]!,recordRevisions:{[record.id]:record.revision},fields:['text' as const],expiresAt:f.now()+180000};
  const grant=f.data.create({...base,clientId:randomUUID(),kind:'recipient_disclosure',principalId:registered.id,integrationUse:'read',maxUses:3,maxBytes:10000},f.boundary());
  const context=f.data.compile({...base,clientId:randomUUID(),processorGrantId:f.processor.id,disclosureGrantId:grant.id,recipientId:registered.id,integrationUse:'read',maxBytes:10000},f.boundary());
  expect(()=>f.sources.resolve(lookup,f.boundary())).toThrow('AUTH_REVOKED');
  const input={operationId:'PUBLIC-original-read-binding',sourceAccessRef:ref,principalId:registered.id,contextId:context.id,use:'read' as const,expectedRevision:1};
  const bound=await f.sources.bindUse(f.actor,input);expect(bound).toEqual({sourceAccessRef:ref,revision:2});expect(await f.sources.bindUse(f.actor,input)).toEqual(bound);
  const read=f.sources.resolve(lookup,f.boundary());expect(read.originalSource).toEqual(original);expect(read.source.recipient).toBe(receiver.registeredRecipientId);expect(read.source.processingLocation).toBe(receiver.processingLocation);expect(read.sourceAccessRef).toBe(ref);expect(read.context.disclosureGrantId).toBe(grant.id);
  expect(()=>f.sources.resolve({...lookup,use:'model_send'},f.boundary())).toThrow('AUTH_REVOKED');expect(()=>f.sources.resolve({...lookup,registeredRecipientId:model.registeredRecipientId},f.boundary())).toThrow('AUTH_REVOKED');
  expect(f.sources.resolve(f.request(ref),f.boundary()).originalSource).toEqual(original);
 }finally{f.close();}
});

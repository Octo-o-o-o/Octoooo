import {expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalDataAccess} from '../apps/gateway/src/adapters/sqlite/personal-data-access.js';
import {LocalDataPrincipals} from '../apps/gateway/src/adapters/sqlite/personal-data-principals.js';
import {PersonalIntegrationMemoryRegistry} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-registry.js';
import {PersonalIntegrationMemorySources} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-sources.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {assertMemoryPacket,integrationContentDigest} from '@anyvia/contracts/integration-digest';
import {memorySourceFixture} from './integration-memory-source-fixture.js';

const recoveryTarget={tenantId:'PUBLIC-tenant',installationId:'PUBLIC-installation',authorityFingerprint:'sha256:'+'1'.repeat(64)};
it('persists original source/delivery identities without packet bodies, new permission or an engine-used claim',async()=>{
  const x=await memorySourceFixture();try{
    const before=x.db.prepare('SELECT * FROM personal_data_budget ORDER BY grant_id').all(),result=await x.sources.prepare(x.actor,x.input);
    expect(result).toMatchObject({state:'prepared',engineUse:'not_observed',sourceMappingRevision:1});assertMemoryPacket(result.packet,x.now());
    expect(result.packet.records).toHaveLength(2);expect(new Set(result.packet.entries.map(entry=>entry.deliveryId)).size).toBe(2);
    for(const [index,entry]of result.packet.entries.entries()){
      expect(entry.sourceAccessRef).toMatch(/^memory-source:[a-f0-9]{64}:[01]$/);expect(entry.deliveryId).not.toBe(entry.authorizationRef);
      const resolved=x.sources.resolve(x.request(entry.sourceAccessRef!),x.boundary());
      expect(resolved.deliveryId).toBe(entry.deliveryId);expect(resolved.packetId).toBe(result.packet.packetId);expect(resolved.source.namespace).toEqual(x.namespace);
      expect(resolved.source.contentDigest).toBe(integrationContentDigest(x.records[index]!.text));expect(resolved.originalSource).toEqual(result.packet.records[index]);
      expect(resolved.originalSource.sourceRefs).toHaveLength(1);expect(resolved.originalSource.sourceRefs[0]).toMatch(/^anyvia-personal-source:[a-f0-9]{64}$/);
    }
    expect(x.db.prepare('SELECT * FROM personal_data_budget ORDER BY grant_id').all()).toEqual(before);
    const row=x.db.prepare("SELECT id FROM personal_objects WHERE id GLOB 'integration-memory-source:*'").get() as {id:string};
    const mapping=x.vault.readServiceObject('integration',row.id)!;
    for(const record of x.records)expect(JSON.stringify(mapping)).not.toContain(record.text);
    expect(new SqlitePersonalRecoverySource(x.db,x.vault).prepare(recoveryTarget).records.some(record=>(record.value as {kind:string}).kind==='personal_source_metadata')).toBe(true);
    expect(await x.sources.prepare(x.actor,x.input)).toEqual(result);
    await expect(x.sources.prepare(x.actor,{...x.input,entries:[...x.input.entries].reverse()})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
  }finally{x.close();}
});
it('retains minimal original IDs after reopening while original unlock fences prevent old grants returning packet bodies',async()=>{
  const x=await memorySourceFixture();let db:Database.Database|undefined,vault:PersonalVault|undefined;try{
    const result=await x.sources.prepare(x.actor,x.input);db=new Database(x.db.serialize());vault=new PersonalVault(db,x.now);await vault.unlock('PUBLIC memory source fixture');
    const dispatch=new PersonalDispatch(db,vault,x.now),registry=new PersonalIntegrationMemoryRegistry(db,vault,dispatch,x.actors,x.directory,x.now),data=new PersonalDataAccess(db,vault,new LocalDataPrincipals(vault));data.attachIntegrationPrincipals(registry);
    const sources=new PersonalIntegrationMemorySources(db,vault,data,dispatch,registry,x.actors,x.now);
    const state=vault.status(),actor={...structuredClone(x.actor),ownerBoundary:{nodeId:state.nodeId!,authorityEpoch:state.authorityEpoch,vaultGeneration:state.vaultGeneration,restrictionSequence:state.restrictionSequence}};
    expect(await sources.receipt(actor,x.connection.connectionId,x.input.operationId)).toEqual({operationId:x.input.operationId,packetId:result.packet.packetId,sourceMappingRevision:1,identities:result.packet.entries.map(entry=>({sourceAccessRef:entry.sourceAccessRef,deliveryId:entry.deliveryId})),engineUse:'not_observed'});
    expect(await sources.listForOwner(actor,x.connection.connectionId,null)).toMatchObject({items:[{operationId:x.input.operationId,packetId:result.packet.packetId,engineUse:'not_observed'}],next:null});
    expect((await registry.listForOwner(actor,x.connection.connectionId,null)).items.map(v=>v.id).sort()).toEqual(x.registered.map(v=>v.id).sort());
    await expect(sources.prepare(actor,x.input)).rejects.toThrow();expect(()=>sources.resolve(x.request(result.packet.entries[0]!.sourceAccessRef!),actor.ownerBoundary)).toThrow();
  }finally{vault?.dispose();db?.close();x.close();}
});
it('snapshots the owner and all preparation input before authentication awaits',async()=>{
  const x=await memorySourceFixture();try{
    const actor=structuredClone(x.actor),input=structuredClone(x.input);
    x.beforeAssert(async()=>{actor.scope.device='PUBLIC-replaced-device';input.entries.reverse();});
    const result=await x.sources.prepare(actor,input);expect(result.packet.records.map(record=>record.recordId)).toEqual(x.records.map(record=>record.id));
    expect(result.packet.records).toHaveLength(2);
  }finally{x.close();}
});
it('requires a new original B context after actual receiver configuration changes and never changes immutable preparation A',async()=>{
  const x=await memorySourceFixture();try{
    const result=await x.sources.prepare(x.actor,x.input),entry=result.packet.entries[0]!,original=structuredClone(result.packet.records[0]);
    const oldRequest=x.request(entry.sourceAccessRef!);x.receivers[1]!.revision='3';x.receivers[1]!.configurationEpoch='5';
    await x.approve(x.receivers[1]!,1);
    expect(()=>x.sources.resolve(oldRequest,x.boundary())).toThrow();expect(()=>x.sources.resolve(x.request(entry.sourceAccessRef!),x.boundary())).toThrow();
    const current=x.makeContexts(1),edit={operationId:'PUBLIC-new-model-context-edit',sourceAccessRef:entry.sourceAccessRef!,principalId:x.registered[1]!.id,contextId:current.contexts[0]!.id,use:'model_send' as const,expectedRevision:1};
    const receipt=await x.sources.bindUse(x.actor,edit);expect(receipt).toMatchObject({revision:2});expect(await x.sources.bindUse(x.actor,edit)).toEqual(receipt);
    await expect(x.sources.bindUse(x.actor,{...edit,contextId:current.contexts[1]!.id})).rejects.toThrow('IDEMPOTENCY_CONFLICT');
    const resolved=x.sources.resolve(x.request(entry.sourceAccessRef!),x.boundary());expect(resolved.originalSource).toEqual(original);expect(resolved.source.recipient).toBe(x.receivers[1]!.registeredRecipientId);expect(resolved.context.id).toBe(current.contexts[0]!.id);
    expect(resolved.packetId).toBe(result.packet.packetId);expect(resolved.deliveryId).toBe(entry.deliveryId);
    expect(()=>x.sources.resolve(oldRequest,x.boundary())).toThrow('AUTH_REVOKED');
  }finally{x.close();}
});
it('refuses wrong receiver/use/connection and source forgetting; preparation cannot promote a handle into data authority',async()=>{
  const x=await memorySourceFixture();try{
    const result=await x.sources.prepare(x.actor,x.input),handle=result.packet.entries[0]!.sourceAccessRef!,request=x.request(handle);
    for(const changed of [{connectionId:'PUBLIC-another-connection'},{nativeInstanceId:'PUBLIC-another-installation'},{registeredRecipientId:'PUBLIC-unregistered'},{use:'capture' as const},{purpose:'PUBLIC-another-purpose'},{configurationEpoch:'999'}])expect(()=>x.sources.resolve({...request,...changed},x.boundary())).toThrow();
    const namespaces=x.connection.approval.namespaces;x.connection.approval.namespaces=[];expect(()=>x.sources.resolve(request,x.boundary())).toThrow('AUTH_REVOKED');x.connection.approval.namespaces=namespaces;
    x.data.revoke('unified',x.modelContexts.grant.id,x.modelContexts.grant.revision,x.boundary());
    expect(()=>x.sources.resolve(request,x.boundary())).toThrow();await expect(x.sources.prepare(x.actor,x.input)).rejects.toThrow();
  }finally{x.close();}
  const y=await memorySourceFixture();try{
    const result=await y.sources.prepare(y.actor,y.input),request=y.request(result.packet.entries[0]!.sourceAccessRef!);
    y.vault.deleteRecord('unified',y.ancestor.id,y.ancestor.revision);expect(()=>y.sources.resolve(request,y.boundary())).toThrow();
    const row=y.db.prepare("SELECT id FROM personal_objects WHERE id GLOB 'integration-memory-source:*'").get() as {id:string};
    expect(JSON.stringify(y.vault.readServiceObject('integration',row.id))).not.toContain(y.records[0]!.text);
  }finally{y.close();}
});

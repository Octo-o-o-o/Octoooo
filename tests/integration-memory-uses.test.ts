import {removeEmptyIntegrationAuthFixtureSchema} from './helpers/integration-old-source-schema.js';
import {expect,it,vi} from 'vitest';
import Database from 'better-sqlite3';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {PersonalDataAccess} from '../apps/gateway/src/adapters/sqlite/personal-data-access.js';
import {PersonalIntegrationMemoryUses,type OriginalMemoryUseInput} from '../apps/gateway/src/adapters/sqlite/personal-integration-memory-uses.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import type {DataPrincipal,IntegrationDataUse} from '../apps/gateway/src/adapters/sqlite/data-access-types.js';

const golden=JSON.parse(readFileSync(new URL('../protocol/fixtures/integration/golden.json',import.meta.url),'utf8'));
const model=golden.memoryTransport.uses.find((value:{use:string})=>value.use==='model_send');
const recoveryTarget={tenantId:'PUBLIC-memory-use-tenant',installationId:'PUBLIC-memory-use-installation',authorityFingerprint:'sha256:'+'1'.repeat(64)};
async function fixture(use:IntegrationDataUse='model_send',maxUses=4,nativeInstanceId=model.request.octodeskInstanceId){
  let time=Date.now();const db=new Database(':memory:'),vault=new PersonalVault(db,()=>time);await vault.initialize('PUBLIC original Memory use fixture');
  const boundary=()=>{const s=vault.status();return{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
  const c=new PersonalCases(db,vault).create({clientId:randomUUID(),spaceId:'unified',rawStatement:'PUBLIC deterministic Memory use only',expectations:[],hardConstraints:[]},'owner',boundary());
  const records=[0,1].map(index=>{const r=vault.saveRecord({spaceId:'unified',caseId:c.id,kind:'fact',semanticKey:'PUBLIC-original-'+index,text:'PUBLIC complete source '+index,purposes:['PUBLIC-memory-use'],validUntil:null,source:{namespace:'PUBLIC-fixture',eventId:randomUUID(),revision:1,actor:'owner',derivedFrom:[]}});return vault.confirmRecord('unified',r.id,r.revision);});
  const recipient:DataPrincipal={id:'octodesk-memory:PUBLIC-bound-recipient',revision:1,locality:'remote',providerId:'octodesk',installationId:nativeInstanceId,hostKeyId:'PUBLIC-key',hostId:'PUBLIC-host',connectionId:model.request.connectionId,sessionId:nativeInstanceId,audience:'octodesk-integration-memory'};
  const processor={...recipient,id:'anyvia.local.compiler',installationId:'PUBLIC-local-installation',sessionId:'PUBLIC-local-session',locality:'local' as const};
  const data=new PersonalDataAccess(db,vault,{resolve:id=>{if(id===recipient.id)return structuredClone(recipient);if(id===processor.id)return structuredClone(processor);throw Error('PUBLIC unregistered principal');}});
  data.attachIntegrationPrincipals({usesDatabase:other=>other===db,resolve:id=>{if(id!==recipient.id)throw Error('PUBLIC unregistered Native principal');return structuredClone(recipient);}});
  const fields=use==='query'||use==='forget'?['semanticKey' as const]:['text' as const];
  const grantBase={spaceId:'unified',caseId:c.id,processingPurpose:'PUBLIC-memory-use',recordRevisions:Object.fromEntries(records.map(r=>[r.id,r.revision])),fields,expiresAt:time+60000,maxUses,maxBytes:100000};
  const p=data.create({...grantBase,clientId:randomUUID(),kind:'processor_read',principalId:processor.id,maxUses:8},boundary());
  const r=data.create({...grantBase,clientId:randomUUID(),kind:'recipient_disclosure',principalId:recipient.id,integrationUse:use},boundary());
  const contexts=records.map(record=>data.compile({clientId:randomUUID(),spaceId:'unified',caseId:c.id,processorGrantId:p.id,disclosureGrantId:r.id,recipientId:recipient.id,processingPurpose:grantBase.processingPurpose,recordRevisions:{[record.id]:record.revision},fields,expiresAt:time+50000,maxBytes:10000,integrationUse:use},boundary()));
  const input:OriginalMemoryUseInput={identity:{connectionId:recipient.connectionId,nativeInstanceId:recipient.installationId,kind:'use',useOperationId:'PUBLIC-actual-provider-boundary'},sourceRequestId:model.request.sourceRequestId,requestDigest:model.request.payloadDigest,spaceId:'unified',use,recipient,contextIds:contexts.map(c=>c.id),expected:boundary()};
  const uses=new PersonalIntegrationMemoryUses(db,vault,data,()=>time),source=new SqlitePersonalRecoverySource(db,vault),budget=()=>db.prepare('SELECT * FROM personal_data_budget WHERE grant_id=?').get(r.id);
  return{db,vault,data,uses,source,contexts,input,records,p,r,boundary,budget,advance:(ms:number)=>{time+=ms;},close:()=>{vault.dispose();db.close();}};
}
it.each(['native/实例','𠮷'.repeat(256)])('retains opaque Native use identities without double reserving original quotas: %s',async token=>{
  const x=await fixture('model_send',4,token);try{
    const input={...x.input,identity:{...x.input.identity,useOperationId:token},sourceRequestId:token};
    const first=x.uses.reserve(input),budget=x.budget();
    expect(x.uses.reserve(input)).toEqual(first);expect(x.budget()).toEqual(budget);
    expect(x.uses.receipt(input.identity,input.requestDigest)).toEqual(first);
    expect(()=>x.uses.reserve({...input,sourceRequestId:'changed/身份'})).toThrow('IDEMPOTENCY_CONFLICT');
    for(const invalid of ['𠮷'.repeat(257),'native/ bad','native/\u0001']){
      expect(()=>x.uses.reserve({...input,sourceRequestId:invalid})).toThrow('INVALID_REQUEST');
      expect(()=>x.uses.reserve({...input,identity:{...input.identity,useOperationId:invalid}})).toThrow('INVALID_REQUEST');
      expect(()=>x.uses.reserve({...input,identity:{...input.identity,nativeInstanceId:invalid}})).toThrow('INVALID_REQUEST');
    }
    expect(x.budget()).toEqual(budget);
  }finally{x.close();}
});
it('atomically reserves every original context once for the same actual use, retaining unknown accounting and an immutable response',async()=>{
  const x=await fixture();try{
    const before=x.source.prepare(recoveryTarget),receipt=x.uses.reserve(x.input),budget=x.budget();
    expect(receipt).toMatchObject({state:'reserved',nativeUseEvidence:'not_observed'});expect(budget).toMatchObject({uses_reserved:2});
    expect(x.uses.reserve(x.input)).toEqual(receipt);expect(x.budget()).toEqual(budget);expect(x.uses.current(x.input.identity,x.input.requestDigest).contexts).toHaveLength(2);
    expect(x.source.prepare(recoveryTarget).records).toHaveLength(before.records.length+1);
    const response={...model.response,issuedAt:Date.now(),expiresAt:Date.now()+30000};
    expect(x.uses.release(x.input.identity,x.input.requestDigest,response)).toMatchObject({state:'released',responseDigest:integrationDigest(response)});
    expect(x.uses.response(x.input.identity,x.input.requestDigest)).toEqual(response);expect(x.budget()).toEqual(budget);
    expect(()=>x.uses.release(x.input.identity,x.input.requestDigest,{...response,responseId:'PUBLIC-rekeyed-response'})).toThrow('IDEMPOTENCY_CONFLICT');
    expect(()=>x.uses.reserve({...x.input,requestDigest:integrationDigest('different actual request')})).toThrow('IDEMPOTENCY_CONFLICT');
    expect(()=>x.uses.reserve({...x.input,contextIds:[x.contexts[0]!.id]})).toThrow('IDEMPOTENCY_CONFLICT');
    x.advance(60001);expect(()=>x.uses.response(x.input.identity,x.input.requestDigest)).toThrow();expect(x.uses.receipt(x.input.identity,x.input.requestDigest)).toMatchObject({state:'released',responseDigest:integrationDigest(response)});expect(x.budget()).toEqual(budget);
  }finally{x.close();}
});
it('rolls all original quotas, receipts and recovery events back if any member of a batch fails',async()=>{
  const x=await fixture('model_send',1);try{
    const before=x.source.prepare(recoveryTarget),budget=x.budget();expect(()=>x.uses.reserve(x.input)).toThrow('预算已耗尽');
    expect(x.budget()).toEqual(budget);expect(x.source.prepare(recoveryTarget)).toEqual(before);
    for(const table of ['personal_integration_memory_uses','personal_integration_memory_reservations','personal_integration_memory_contexts'])expect(x.db.prepare('SELECT COUNT(*) n FROM '+table).get()).toEqual({n:0});
    const one={...x.input,contextIds:[x.contexts[0]!.id]};x.uses.reserve(one);expect(x.budget()).toMatchObject({uses_reserved:1});
    expect(()=>x.uses.reserve({...one,sourceRequestId:'PUBLIC-second-budget-use-request',requestDigest:integrationDigest('PUBLIC second budget use request'),identity:{...one.identity,useOperationId:'PUBLIC-another-real-use'}})).toThrow('预算已耗尽');
  }finally{x.close();}
});
it('keeps digest-only preflight separate from actual capture quota consumption and rejects use/recipient substitution',async()=>{
  const x=await fixture('capture',2);try{
    // These adapter fixtures describe distinct Native requests. Reusing the
    // capture request ID would now correctly hit the request identity fence.
    const preflight={...x.input,sourceRequestId:'PUBLIC-separate-preflight-request',requestDigest:integrationDigest('PUBLIC separate preflight request'),identity:{...x.input.identity,kind:'preflight' as const}};x.uses.reserve(preflight);expect(x.budget()).toMatchObject({uses_reserved:0});
    x.uses.reserve(x.input);expect(x.budget()).toMatchObject({uses_reserved:2});
    expect(()=>x.uses.reserve({...x.input,sourceRequestId:'PUBLIC-wrong-use-request',requestDigest:integrationDigest('PUBLIC wrong use request'),identity:{...x.input.identity,useOperationId:'PUBLIC-wrong-use'},use:'read'})).toThrow('用途');
    expect(()=>x.uses.reserve({...x.input,sourceRequestId:'PUBLIC-wrong-recipient-request',requestDigest:integrationDigest('PUBLIC wrong recipient request'),identity:{...x.input.identity,useOperationId:'PUBLIC-wrong-recipient'},recipient:{...x.input.recipient,revision:2}})).toThrow('接收方');
    expect(()=>x.uses.reserve({...preflight,use:'query'})).toThrow('INVALID_REQUEST');
  }finally{x.close();}
});
it('original forgetting purges dependent cached proof bodies, keeps minimal dedup receipts and cannot reauthorize an old context',async()=>{
  const x=await fixture();try{
    x.uses.reserve(x.input);x.uses.release(x.input.identity,x.input.requestDigest,{...model.response,issuedAt:Date.now(),expiresAt:Date.now()+30000});
    x.vault.deleteRecord('unified',x.records[0]!.id,x.records[0]!.revision);
    expect(x.uses.receipt(x.input.identity,x.input.requestDigest)).toMatchObject({state:'revoked'});
    expect(()=>x.uses.response(x.input.identity,x.input.requestDigest)).toThrow('AUTH_REVOKED');
    expect(()=>x.uses.reserve(x.input)).toThrow();expect(x.budget()).toMatchObject({uses_reserved:2});
    const row=x.db.prepare('SELECT object_id FROM personal_integration_memory_uses').get() as {object_id:string};
    expect(x.vault.readServiceObject<{response:unknown}>('integration',row.object_id)!.value.response).toBe(null);
    expect(x.source.prepare(recoveryTarget).records.some(record=>(record.value as {kind:string}).kind==='personal_source_restriction')).toBe(true);
  }finally{x.close();}
});
it('refuses lost receipt/index fences and mixed budget rollback even when both SQL and encrypted budget snapshots agree',async()=>{
  const x=await fixture();try{
    const old=x.db.prepare('SELECT object_id FROM personal_data_grants WHERE id=?').get(x.r.id);expect(old).toBeTruthy();
    const before=x.vault.readCaseObject<Record<string,unknown>>('unified','data-budget:'+x.r.id)!;
    x.uses.reserve(x.input);
    x.vault.withObservedTime(()=>x.db.transaction(()=>{x.db.prepare('UPDATE personal_data_budget SET uses_reserved=0,bytes_reserved=0 WHERE grant_id=?').run(x.r.id);const current=x.vault.readCaseObject('unified','data-budget:'+x.r.id)!;x.vault.writeCaseObject('unified','data-budget:'+x.r.id,current.revision+1,before.value);}).immediate());
    expect(()=>x.uses.current(x.input.identity,x.input.requestDigest)).toThrow('RESTORE_QUARANTINED');
    expect(()=>x.db.prepare('DELETE FROM personal_integration_memory_uses').run()).toThrow('replay receipt required');
    x.db.exec('DROP TRIGGER personal_integration_memory_use_retain; DELETE FROM personal_integration_memory_uses');expect(()=>x.source.prepare(recoveryTarget)).toThrow('RESTORE_QUARANTINED');
  }finally{x.close();}
});
it('original data-grant revocation purges cached proof material in the same restriction transaction without refunding unknown use',async()=>{
  const x=await fixture();try{
    x.uses.reserve(x.input);x.uses.release(x.input.identity,x.input.requestDigest,{...model.response,issuedAt:Date.now(),expiresAt:Date.now()+30000});
    x.data.revoke('unified',x.r.id,x.r.revision,x.boundary());
    expect(x.uses.receipt(x.input.identity,x.input.requestDigest)).toMatchObject({state:'revoked'});
    expect(()=>x.uses.current(x.input.identity,x.input.requestDigest)).toThrow('AUTH_REVOKED');expect(x.budget()).toMatchObject({uses_reserved:2});
    const row=x.db.prepare('SELECT object_id FROM personal_integration_memory_uses').get() as {object_id:string};expect(x.vault.readServiceObject<{response:unknown}>('integration',row.object_id)!.value.response).toBe(null);
    expect(x.source.prepare(recoveryTarget).records.some(record=>(record.value as {restrictionKind?:string}).restrictionKind==='data.grant_revoked')).toBe(true);
  }finally{x.close();}
});
it('rejects a missing retained reservation before new identities, compilation and recovery, even after guards are restored',async()=>{
  const x=await fixture('model_send',2);try{
    const originalBudget=x.vault.readCaseObject<Record<string,unknown>>('unified','data-budget:'+x.r.id)!.value;
    x.uses.reserve(x.input);const current=x.source.prepare(recoveryTarget);
    x.db.transaction(()=>{
      x.db.exec('DROP TRIGGER personal_integration_memory_reservation_retain; DELETE FROM personal_integration_memory_reservations');
      x.db.prepare('UPDATE personal_data_budget SET uses_reserved=0,bytes_reserved=0 WHERE grant_id=?').run(x.r.id);
      const prior=x.vault.readCaseObject('unified','data-budget:'+x.r.id)!;x.vault.writeCaseObject('unified','data-budget:'+x.r.id,prior.revision+1,originalBudget);
    }).immediate();
    expect(()=>migratePersonalRecoverySource(x.db)).toThrow('RESTORE_QUARANTINED');
    x.db.exec("CREATE TRIGGER personal_integration_memory_reservation_retain BEFORE DELETE ON personal_integration_memory_reservations BEGIN SELECT RAISE(ABORT,'Memory original budget reservation required');END");
    // DDL is complete again, but original encrypted use still proves both
    // unknown charges. Never backfill reservations or reconstruct authority.
    migratePersonalRecoverySource(x.db);
    expect(()=>x.source.prepare(recoveryTarget)).toThrow('RESTORE_QUARANTINED');
    expect(()=>x.source.assertRemote(current.records,true)).toThrow('RESTORE_QUARANTINED');
    expect(()=>x.uses.reserve({...x.input,identity:{...x.input.identity,useOperationId:'PUBLIC-new-business-cannot-reuse-old-quota'}})).toThrow('RESTORE_QUARANTINED');
    expect(()=>x.vault.withObservedTime(time=>x.db.transaction(()=>x.data.integrationContextForCompiler('unified',x.contexts[0]!.id,x.input.use,x.input.recipient,x.input.expected,time)).immediate())).toThrow('RESTORE_QUARANTINED');
    expect(x.budget()).toMatchObject({uses_reserved:0,bytes_reserved:0});
    expect(x.db.prepare('SELECT count(*) n FROM personal_integration_memory_uses').get()).toEqual({n:1});
  }finally{x.close();}
});
it('requires original unlock to authenticate retained use accounting during recovery and never removes the unknown receipt',async()=>{
  const x=await fixture();try{
    x.uses.reserve(x.input);const before=x.source.prepare(recoveryTarget);
    expect(()=>new SqlitePersonalRecoverySource(x.db).prepare(recoveryTarget)).toThrow('RESTORE_QUARANTINED');
    x.vault.lock();expect(()=>x.source.prepare(recoveryTarget)).toThrow('RESTORE_QUARANTINED');
    x.advance(1001);await x.vault.unlock('PUBLIC original Memory use fixture');expect(x.source.prepare(recoveryTarget).records).toEqual(before.records);
    expect(x.uses.receipt(x.input.identity,x.input.requestDigest)).toMatchObject({state:'reserved'});expect(x.budget()).toMatchObject({uses_reserved:2});
  }finally{x.close();}
});
it('atomically upgrades a valid use1/source3 snapshot without rewriting retained accounting or confirmed outbox bytes',async()=>{
  const x=await fixture();try{
    x.uses.reserve(x.input);const prepared=x.source.prepare(recoveryTarget);
    for(const record of prepared.records)x.source.confirm(record.id,record.value,{sequence:'7',digest:'sha256:'+'2'.repeat(64)});
    const before=x.db.prepare('SELECT * FROM personal_recovery_source_outbox ORDER BY id').all(),budget=x.budget(),objects=x.db.prepare("SELECT id,revision,envelope FROM personal_objects WHERE kind='integration' ORDER BY id").all();
    removeEmptyIntegrationAuthFixtureSchema(x.db);x.db.exec('DELETE FROM personal_recovery_source_versions WHERE version>=4; DROP TABLE personal_integration_memory_use_version; CREATE TABLE personal_integration_memory_use_version(version INTEGER PRIMARY KEY CHECK(version=1)); INSERT INTO personal_integration_memory_use_version VALUES(1)');
    expect(()=>x.source.prepare(recoveryTarget)).toThrow('RESTORE_QUARANTINED');
    const execute=x.db.exec.bind(x.db),fault=vi.spyOn(x.db,'exec').mockImplementation(sql=>{const result=execute(sql);if(sql.includes('INSERT INTO personal_recovery_source_versions VALUES(4'))throw Error('PUBLIC Source4 migration interruption');return result;});
    expect(()=>migratePersonalRecoverySource(x.db)).toThrow('PUBLIC Source4 migration interruption');fault.mockRestore();
    expect(x.db.prepare('SELECT version FROM personal_integration_memory_use_version').get()).toEqual({version:1});
    expect(x.db.prepare('SELECT max(version) version FROM personal_recovery_source_versions').get()).toEqual({version:3});
    migratePersonalRecoverySource(x.db);
    expect(x.db.prepare('SELECT * FROM personal_recovery_source_outbox ORDER BY id').all()).toEqual(before);expect(x.budget()).toEqual(budget);
    expect(x.db.prepare("SELECT id,revision,envelope FROM personal_objects WHERE kind='integration' ORDER BY id").all()).toEqual(objects);
    expect(x.uses.reserve(x.input)).toMatchObject({state:'reserved'});
    expect(x.source.prepare(recoveryTarget).records.every(record=>record.confirmed)).toBe(true);
    // Frozen Source3 and Use1 version guards reject this incompatible store.
    expect(x.db.prepare('SELECT max(version) version FROM personal_recovery_source_versions').get()).toEqual({version:16});expect(x.db.prepare('SELECT version FROM personal_integration_memory_use_version').get()).toEqual({version:5});
  }finally{vi.restoreAllMocks();x.close();}
});
it('upgrades an original source v2 backup atomically and rejects missing or unknown current replay schema without repair',async()=>{
  const x=await fixture();try{
    const before=x.source.prepare(recoveryTarget);
    removeEmptyIntegrationAuthFixtureSchema(x.db);x.db.exec('DELETE FROM personal_recovery_source_versions WHERE version>=3; DROP TABLE personal_integration_memory_contexts; DROP TABLE personal_integration_memory_reservations; DROP TABLE personal_integration_memory_uses; DROP TABLE personal_integration_memory_use_version;');
    const execute=x.db.exec.bind(x.db),fault=vi.spyOn(x.db,'exec').mockImplementation(sql=>{const result=execute(sql);if(sql.includes('CREATE TABLE personal_integration_memory_uses'))throw Error('PUBLIC interrupted source v3 migration');return result;});
    expect(()=>migratePersonalRecoverySource(x.db)).toThrow('PUBLIC interrupted source v3 migration');fault.mockRestore();
    expect(x.db.prepare('SELECT max(version) version FROM personal_recovery_source_versions').get()).toEqual({version:2});
    expect(x.db.prepare("SELECT name FROM sqlite_master WHERE name='personal_integration_memory_use_version'").get()).toBeUndefined();
    migratePersonalRecoverySource(x.db);expect(x.source.prepare(recoveryTarget)).toEqual(before);
    x.db.exec('DROP TABLE personal_integration_memory_use_version; CREATE TABLE personal_integration_memory_use_version(version INTEGER); INSERT INTO personal_integration_memory_use_version VALUES(3)');
    expect(()=>migratePersonalRecoverySource(x.db)).toThrow('RESTORE_QUARANTINED');expect(()=>x.source.prepare(recoveryTarget)).toThrow('RESTORE_QUARANTINED');
    x.db.exec('DROP TABLE personal_integration_memory_use_version');expect(()=>migratePersonalRecoverySource(x.db)).toThrow('Missing original Memory use replay schema');
  }finally{vi.restoreAllMocks();x.close();}
});

import {removeEmptyIntegrationAuthFixtureSchema} from './helpers/integration-old-source-schema.js';
import {it,expect,vi} from 'vitest';
import {createPrivateKey,randomUUID,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,sep} from 'node:path';
import Database from 'better-sqlite3';
import {HostError} from '@anyvia/contracts/host';
import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalDispatch} from '../apps/gateway/src/adapters/sqlite/personal-dispatch.js';
import {PersonalDataAccess} from '../apps/gateway/src/adapters/sqlite/personal-data-access.js';
import {LocalDataPrincipals} from '../apps/gateway/src/adapters/sqlite/personal-data-principals.js';
import {SqlitePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source.js';
import {migratePersonalRecoverySource} from '../apps/gateway/src/adapters/sqlite/personal-recovery-source-schema.js';
import {SqliteExecutionDatabase} from '../apps/gateway/src/adapters/sqlite/execution.js';
import {PersonalExecutionRuntime} from '../apps/gateway/src/gateway/personal-execution.js';
import {PersonalExecutionRecovery,PersonalRecoveryHeadMismatch,type PersonalRecoveryAuthorityClient} from '../apps/gateway/src/gateway/personal-execution-recovery.js';
import {installRecoveryAuthority} from '../apps/gateway/src/recovery-authority/install.js';
import {issueRecoveryPairBundle} from '../apps/gateway/src/recovery-authority/pair-install.js';
import {parseRecoveryRequest,parseRecoveryBundle,recoveryDigest,recoveryInstallationBinding,type RecoveryPairBundle} from '../apps/gateway/src/recovery-authority/pairing.js';
import {ensurePrivateDirectory,writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';

const target={tenantId:'PUBLIC-tenant',installationId:'PUBLIC-installation',authorityFingerprint:'sha256:'+'1'.repeat(64)};
function record(vault:PersonalVault){return vault.saveRecord({spaceId:'unified',caseId:null,kind:'fact',semanticKey:'PUBLIC-source-record',text:'PUBLIC deterministic source body',purposes:['delivery'],validUntil:null,source:{namespace:'PUBLIC-recovery-fixture',eventId:randomUUID(),revision:1,actor:'owner',derivedFrom:[]}});}

it('captures original deletion in its transaction, rolls both back together and preserves immutable prepared metadata/target',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC source outbox fixture');
  try{
    const source=new SqlitePersonalRecoverySource(db),r=record(vault),before=source.prepare(target);
    expect(()=>vault.withObservedTime(()=>db.transaction(()=>{vault.deleteRecord(r.spaceId,r.id,r.revision);throw Error('PUBLIC rollback');})())).toThrow('PUBLIC rollback');
    expect(source.prepare(target)).toEqual(before);expect(db.prepare('SELECT * FROM personal_recovery_source_events').all()).toHaveLength(0);
    vault.deleteRecord(r.spaceId,r.id,r.revision);const plan=source.prepare(target);expect(plan.records).toHaveLength(2);expect(plan.guard).not.toBe(before.guard);
    const event=plan.records[1]!;expect(event.value).toMatchObject({kind:'personal_source_restriction',restrictionKind:'record.deleted'});expect(JSON.stringify(plan.records)).not.toContain(r.id);expect(JSON.stringify(plan.records)).not.toContain(r.text);
    expect(()=>source.assertPrepared(event.id,{...event.value as object,restrictionKind:'invented'})).toThrow('AUTH_REVOKED');
    expect(()=>source.prepare({...target,tenantId:'other'})).toThrow('RESTORE_QUARANTINED');expect(()=>source.prepare({...target,authorityFingerprint:'sha256:'+'2'.repeat(64)})).toThrow('RESTORE_QUARANTINED');
    source.confirm(event.id,event.value,{sequence:'4',digest:'sha256:'+'3'.repeat(64)});source.confirm(event.id,event.value,{sequence:'4',digest:'sha256:'+'3'.repeat(64)});expect(source.prepare(target).records[1]!.confirmed).toBe(true);
    source.assertRemote(plan.records,true);expect(()=>source.assertRemote([plan.records[0]!],true)).toThrow('RESTORE_QUARANTINED');expect(()=>source.assertGuard(before.guard)).toThrow('FENCE_STALE');
  }finally{vault.dispose();db.close();}
});

it('does not repair lost event fences or unknown schema versions and refuses restored/quarantined original state',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC source migration fixture');
  try{
    const source=new SqlitePersonalRecoverySource(db),r=record(vault);vault.deleteRecord(r.spaceId,r.id,r.revision);source.prepare(target);
    db.prepare('DELETE FROM personal_recovery_source_events').run();migratePersonalRecoverySource(db);expect(()=>source.prepare(target)).toThrow('RESTORE_QUARANTINED');
    db.exec('UPDATE personal_vault SET restore_quarantined=1');expect(()=>source.prepare(target)).toThrow('RESTORE_QUARANTINED');
    db.exec('INSERT INTO personal_recovery_source_versions VALUES(99,0)');expect(()=>migratePersonalRecoverySource(db)).toThrow('Unsupported Personal recovery source version');
  }finally{vault.dispose();db.close();}
});

it('atomically migrates an existing restriction history and resumes after an interrupted DDL transaction',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC old source schema fixture');
  try{
    const r=record(vault);vault.deleteRecord(r.spaceId,r.id,r.revision);
    expect(db.prepare('SELECT count(*) n FROM personal_integration_memory_uses').get()).toEqual({n:0});
    removeEmptyIntegrationAuthFixtureSchema(db);db.exec('DROP TABLE personal_integration_memory_contexts;DROP TABLE personal_integration_memory_reservations;DROP TABLE personal_integration_memory_uses;DROP TABLE personal_integration_memory_use_version');
    db.exec('DROP TRIGGER personal_recovery_source_capture; DROP TABLE personal_recovery_metadata_events; DROP TABLE personal_recovery_metadata_state; DROP TABLE personal_recovery_source_outbox; DROP TABLE personal_recovery_source_events; DROP TABLE personal_recovery_source_versions');
    const execute=db.exec.bind(db),fault=vi.spyOn(db,'exec').mockImplementation(sql=>{const result=execute(sql);if(sql.includes('CREATE TRIGGER'))throw Error('PUBLIC migration interruption');return result;});
    expect(()=>migratePersonalRecoverySource(db)).toThrow('PUBLIC migration interruption');fault.mockRestore();
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'personal_recovery_source_%'").all()).toHaveLength(0);
    migratePersonalRecoverySource(db);const source=new SqlitePersonalRecoverySource(db),plan=source.prepare(target);expect(plan.records).toHaveLength(2);migratePersonalRecoverySource(db);expect(source.prepare(target)).toEqual(plan);
  }finally{vi.restoreAllMocks();vault.dispose();db.close();}
});

it('captures revocation by the original data-grant authority without granting any replacement permission',async()=>{
  const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC original data revocation fixture');
  try{
    const source=new SqlitePersonalRecoverySource(db),data=new PersonalDataAccess(db,vault,new LocalDataPrincipals(vault)),r=record(vault),confirmed=vault.confirmRecord(r.spaceId,r.id,r.revision),status=vault.status(),expected={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
    const grant=data.create({clientId:randomUUID(),kind:'processor_read',spaceId:r.spaceId,caseId:null,principalId:'anyvia.local.compiler',processingPurpose:'delivery',recordRevisions:{[r.id]:confirmed.revision},fields:['text'],expiresAt:Date.now()+60000,maxUses:1,maxBytes:1024},expected);source.prepare(target);
    data.revoke(r.spaceId,grant.id,grant.revision,expected);const plan=source.prepare(target);expect(plan.records).toHaveLength(2);expect(plan.records[1]!.value).toMatchObject({kind:'personal_source_restriction',restrictionKind:'data.grant_revoked'});
    expect(db.prepare('SELECT state FROM personal_data_grants WHERE id=?').get(grant.id)).toEqual({state:'revoked'});expect(JSON.stringify(plan.records)).not.toContain(grant.id);expect(JSON.stringify(plan.records)).not.toContain(r.text);
  }finally{vault.dispose();db.close();}
});

/** Synthetic authority port isolates DB/ACK faults. Real CSR certificates are
 * used for product parsing, but this test is neither TLS nor joint acceptance. */
class FixtureAuthority implements PersonalRecoveryAuthorityClient {
  records:Array<{id:string;value:unknown}>=[];appendCalls=0;loseNextAck=false;offline=false;
  private head(){if(this.offline)throw new HostError('RESTORE_QUARANTINED');return{sequence:String(this.records.length),digest:recoveryDigest(this.records)};}
  async read(){return{complete:true,...this.head(),records:structuredClone(this.records)};}
  async currentHead(){return this.head();}
  async enroll(_tenant:string,input:unknown){const bundle=input as RecoveryPairBundle;if(!this.records.length)this.records.push({id:'installation-binding',value:recoveryInstallationBinding(bundle.request)},{id:'credential:'+bundle.request.requestId,value:{kind:'installation_credential',requestId:bundle.request.requestId,clientFingerprint:new X509Certificate(bundle.certificate).fingerprint256,requestDigest:recoveryDigest(bundle.request)}});}
  async retirePrevious(){}
  async append(_tenant:string,id:string,value:unknown){this.head();this.appendCalls++;const previous=this.records.find(record=>record.id===id);if(previous&&recoveryDigest(previous.value)!==recoveryDigest(value))throw new HostError('IDEMPOTENCY_CONFLICT');if(!previous)this.records.push({id,value:structuredClone(value)});if(this.loseNextAck){this.loseNextAck=false;throw Error('PUBLIC ACK lost after metadata commit');}return this.head();}
  close(){}
}

function recoveryLatch(){let release!:()=>void;const promise=new Promise<void>(done=>{release=done;});return{promise,release};}
async function withConcurrentRecovery(check:(fixture:{db:Database.Database;vault:PersonalVault;source:SqlitePersonalRecoverySource;recovery:PersonalExecutionRecovery;authority:FixtureAuthority;execution:PersonalExecutionRuntime;metadata:(prepare?:boolean)=>{id:string;value:unknown}})=>Promise<void>){
  const root=mkdtempSync(join(tmpdir(),'recovery-head-concurrency-'));if(!resolve(root).startsWith(resolve(tmpdir())+sep))throw Error('PUBLIC fixture outside temp');ensurePrivateDirectory(root);const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC concurrent recovery');
  const home=join(root,'execution'),execution=await PersonalExecutionRuntime.open(home,'http://localhost:18787',db,vault,new PersonalDispatch(db,vault),()=> 'PUBLIC-owner'),authority=new FixtureAuthority(),source=new SqlitePersonalRecoverySource(db,vault),recovery=new PersonalExecutionRecovery(home,execution.identity,execution.database,createPrivateKey(readFileSync(join(home,'ticket.key'))),Date.now,source,()=>authority);
  try{
    const openssl=execFileSync(process.platform==='win32'?'where.exe':'/usr/bin/which',['openssl'],{encoding:'utf8'}).trim().split(/\r?\n/)[0]!,request=await recovery.request(),requestPath=join(root,'request.anyvia-pair'),csr=join(root,'bootstrap.csr');writePrivateFileExclusive(requestPath,request.content);writePrivateFileExclusive(csr,parseRecoveryRequest(JSON.parse(request.content)).clientCsr);
    const installed=installRecoveryAuthority({home:join(root,'authority'),openssl,bind:'127.0.0.1',port:18445,sans:['recovery.fixture.invalid'],tenant:'PUBLIC-bootstrap',clientCsr:csr,clientCertificateOutput:join(root,'bootstrap.pem'),businessBackupRoots:[home]}),output=join(root,'approved.anyvia-pair'),issued=issueRecoveryPairBundle(installed.home,requestPath,output,'https://recovery.fixture.invalid:18445/',openssl),bundle=parseRecoveryBundle(JSON.parse(readFileSync(output,'utf8')),issued.authorityFingerprint);
    await recovery.connect(bundle,issued.authorityFingerprint);await recovery.assertFresh();
    const metadata=(prepare=true)=>{
      const id='integration-memory-key:'+integrationDigest(randomUUID()).slice(7),s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
      vault.withObservedTime(()=>db.transaction(()=>{vault.writeServiceObject('integration',id,1,{format:'PUBLIC concurrency metadata'});vault.recordIntegrationMemoryMetadata(id,expected);}).immediate());
      if(!prepare){const row=db.prepare('SELECT sequence FROM personal_recovery_metadata_state WHERE singleton=1').get() as {sequence:number};return{id:'personal-source-metadata:'+row.sequence,value:null};}
      return source.prepare({tenantId:execution.identity.tenant,installationId:execution.identity.id,authorityFingerprint:'sha256:'+issued.authorityFingerprint}).records.at(-1)!;
    };
    await check({db,vault,source,recovery,authority,execution,metadata});
    expect(execution.database.db.prepare('SELECT count(*) n FROM collaboration_tasks').get()).toEqual({n:0});expect(execution.database.db.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
  }finally{vi.restoreAllMocks();recovery.close();await execution.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}
}

it('serializes concurrent UI freshness checks against one pending Source record without duplicate remote append or a stale tenant ACK',async()=>withConcurrentRecovery(async({db,recovery,authority,metadata})=>{
  const record=metadata(),entered=recoveryLatch(),gate=recoveryLatch(),append=authority.append.bind(authority),before=authority.appendCalls;
  vi.spyOn(authority,'append').mockImplementation(async(...args)=>{entered.release();await gate.promise;return append(...args);});
  const first=recovery.assertFresh();await entered.promise;const second=recovery.assertFresh();gate.release();
  await expect(Promise.all([first,second])).resolves.toEqual([undefined,undefined]);expect(authority.appendCalls-before).toBe(1);expect(authority.records.filter(v=>v.id===record.id)).toHaveLength(1);expect(db.prepare("SELECT count(*) n FROM personal_recovery_source_outbox WHERE state='prepared'").get()).toEqual({n:0});
}),60000);

it('serializes direct append with freshness sync, keeps queued bytes immutable and confirms an exact existing receipt without resending it',async()=>withConcurrentRecovery(async({db,source,recovery,authority,execution,metadata})=>{
  const record=metadata(),caller=structuredClone(record.value) as Record<string,unknown>,entered=recoveryLatch(),gate=recoveryLatch(),append=authority.append.bind(authority),before=authority.appendCalls;
  vi.spyOn(authority,'append').mockImplementation(async(...args)=>{entered.release();await gate.promise;return append(...args);});
  const direct=recovery.append(execution.identity.tenant,record.id,caller);await entered.promise;caller.valueDigest=integrationDigest('PUBLIC changed caller');const fresh=recovery.assertFresh();gate.release();const receipt=await direct;await fresh;
  expect(authority.appendCalls-before).toBe(1);expect(authority.records.find(v=>v.id===record.id)?.value).toEqual(record.value);source.confirm(record.id,record.value,receipt);expect(db.prepare("SELECT count(*) n FROM personal_recovery_source_outbox WHERE state='prepared'").get()).toEqual({n:0});
}),60000);

it('still rejects a Source guard changed during await, then verifies a separately queued fresh graph without replaying a business callback',async()=>withConcurrentRecovery(async({db,recovery,authority,metadata})=>{
  const firstRecord=metadata(),entered=recoveryLatch(),gate=recoveryLatch(),append=authority.append.bind(authority),before=authority.appendCalls;let blocked=false;
  vi.spyOn(authority,'append').mockImplementation(async(...args)=>{if(!blocked){blocked=true;entered.release();await gate.promise;}return append(...args);});
  const first=recovery.assertFresh();await entered.promise;const nextRecord=metadata(false),second=recovery.assertFresh(),observed=Promise.allSettled([first,second]);gate.release();const results=await observed;
  expect(results[0]).toMatchObject({status:'rejected',reason:{code:'FENCE_STALE'}});expect(results[1]).toMatchObject({status:'fulfilled'});
  expect(authority.appendCalls-before).toBe(2);expect(authority.records.filter(v=>[firstRecord.id,nextRecord.id].includes(v.id))).toHaveLength(2);expect(db.prepare("SELECT count(*) n FROM personal_recovery_source_outbox WHERE state='prepared'").get()).toEqual({n:0});
}),60000);

it('preserves the first lost ACK error and lets a queued query reconcile the same record without a second append',async()=>withConcurrentRecovery(async({db,recovery,authority,metadata})=>{
  metadata();authority.loseNextAck=true;const entered=recoveryLatch(),gate=recoveryLatch(),append=authority.append.bind(authority),before=authority.appendCalls;
  vi.spyOn(authority,'append').mockImplementation(async(...args)=>{entered.release();await gate.promise;return append(...args);});
  const first=recovery.assertFresh();await entered.promise;const second=recovery.assertFresh(),observed=Promise.allSettled([first,second]);gate.release();const results=await observed;
  expect(results[0]).toMatchObject({status:'rejected',reason:{message:expect.stringContaining('PUBLIC ACK lost')}});expect(results[1]).toMatchObject({status:'fulfilled'});expect(authority.appendCalls-before).toBe(1);expect(db.prepare("SELECT count(*) n FROM personal_recovery_source_outbox WHERE state='prepared'").get()).toEqual({n:0});
}),60000);

it('does not start queued head transitions or return an in-flight fresh permission after service close',async()=>withConcurrentRecovery(async({recovery,authority,metadata})=>{
  metadata();const entered=recoveryLatch(),gate=recoveryLatch(),append=authority.append.bind(authority),before=authority.appendCalls;
  vi.spyOn(authority,'append').mockImplementation(async(...args)=>{entered.release();await gate.promise;return append(...args);});
  const first=recovery.assertFresh();await entered.promise;const second=recovery.assertFresh(),observed=Promise.allSettled([first,second]);recovery.close();gate.release();const results=await observed;
  expect(results).toHaveLength(2);for(const result of results){expect(result.status).toBe('rejected');if(result.status==='rejected')expect(result.reason).toMatchObject({code:'AUTH_REVOKED'});}expect(authority.appendCalls-before).toBe(1);
}),60000);

it('invalidates an issued Memory Source proof on close and rejects a proof whose tenant read finishes after close',async()=>withConcurrentRecovery(async({recovery,execution})=>{
  const issued=await recovery.memorySourceHead();expect(()=>issued.assertCurrent()).not.toThrow();
  const entered=recoveryLatch(),gate=recoveryLatch(),transact=execution.database.transact.bind(execution.database);
  vi.spyOn(execution.database,'transact').mockImplementation((scope,plan)=>{
    const result=transact(scope,plan);
    if(new Error().stack?.includes('PersonalExecutionRecovery.memorySourceHead')&&plan.reads?.length===1&&plan.reads[0]!.table==='tenants')return result.then(async value=>{entered.release();await gate.promise;return value;});
    return result;
  });
  const pending=recovery.memorySourceHead();await entered.promise;recovery.close();gate.release();
  await expect(pending).rejects.toMatchObject({code:'RESTORE_QUARANTINED'});expect(()=>issued.assertCurrent()).toThrow('RESTORE_QUARANTINED');
}),60000);

it('holds admission until source anchoring, reconciles a lost ACK by the original ID and rejects rollback of both business databases',async()=>{
  const root=mkdtempSync(join(tmpdir(),'personal-source-recovery-'));ensurePrivateDirectory(root);const db=new Database(':memory:'),vault=new PersonalVault(db);await vault.initialize('PUBLIC independent source recovery');
  const home=join(root,'execution'),execution=await PersonalExecutionRuntime.open(home,'http://localhost:18787',db,vault,new PersonalDispatch(db,vault),()=> 'PUBLIC-owner'),authority=new FixtureAuthority(),source=new SqlitePersonalRecoverySource(db),signing=createPrivateKey(readFileSync(join(home,'ticket.key'))),recovery=new PersonalExecutionRecovery(home,execution.identity,execution.database,signing,Date.now,source,()=>authority);
  let restoredDb:Database.Database|undefined,restoredExecution:SqliteExecutionDatabase|undefined,restoredRecovery:PersonalExecutionRecovery|undefined;
  try{
    const openssl=execFileSync(process.platform==='win32'?'where.exe':'/usr/bin/which',['openssl'],{encoding:'utf8'}).trim().split(/\r?\n/)[0]!,request=await recovery.request(),requestPath=join(root,'request.anyvia-pair'),csr=join(root,'bootstrap.csr');writePrivateFileExclusive(requestPath,request.content);writePrivateFileExclusive(csr,parseRecoveryRequest(JSON.parse(request.content)).clientCsr);
    const installed=installRecoveryAuthority({home:join(root,'authority'),openssl,bind:'127.0.0.1',port:18445,sans:['recovery.fixture.invalid'],tenant:'PUBLIC-bootstrap',clientCsr:csr,clientCertificateOutput:join(root,'bootstrap.pem'),businessBackupRoots:[home]}),output=join(root,'approved.anyvia-pair'),issued=issueRecoveryPairBundle(installed.home,requestPath,output,'https://recovery.fixture.invalid:18445/',openssl),bundle=parseRecoveryBundle(JSON.parse(readFileSync(output,'utf8')),issued.authorityFingerprint);
    await expect(recovery.assertFresh()).rejects.toThrow('RESTORE_QUARANTINED');
    await recovery.connect(bundle,issued.authorityFingerprint);await recovery.assertFresh();expect(authority.records.at(-1)).toMatchObject({id:'personal-source-binding',value:{kind:'personal_source_binding'}});expect(authority.appendCalls).toBe(1);
    const oldPersonal=db.serialize(),oldExecution=execution.database.db.serialize(),r=record(vault);vault.deleteRecord(r.spaceId,r.id,r.revision);authority.loseNextAck=true;
    await expect(recovery.assertFresh()).rejects.toThrow('PUBLIC ACK lost');const calls=authority.appendCalls;expect(db.prepare("SELECT * FROM personal_recovery_source_outbox WHERE state='prepared'").all()).toHaveLength(1);
    await recovery.assertFresh();expect(authority.appendCalls).toBe(calls);expect(db.prepare("SELECT * FROM personal_recovery_source_outbox WHERE state='prepared'").all()).toHaveLength(0);
    const next=record(vault);vault.deleteRecord(next.spaceId,next.id,next.revision);expect(await recovery.status()).toMatchObject({state:'verified',watermark:'5'});const currentCalls=authority.appendCalls;
    authority.offline=true;await expect(recovery.assertFresh()).rejects.toThrow('RESTORE_QUARANTINED');authority.offline=false;await recovery.assertFresh();
    const restoredPersonalPath=join(root,'restored-personal.sqlite'),restoredExecutionPath=join(root,'restored-execution.sqlite');writePrivateFileExclusive(restoredPersonalPath,oldPersonal);writePrivateFileExclusive(restoredExecutionPath,oldExecution);
    restoredDb=new Database(restoredPersonalPath);restoredExecution=new SqliteExecutionDatabase(new Database(restoredExecutionPath),{migrate:false,wallClock:Date.now});restoredRecovery=new PersonalExecutionRecovery(home,execution.identity,restoredExecution,signing,Date.now,new SqlitePersonalRecoverySource(restoredDb),()=>authority);
    expect(()=>new SqlitePersonalRecoverySource(restoredDb!).assertRemote(authority.records,true)).toThrow('AUTH_REVOKED');await expect(restoredRecovery.assertFresh()).rejects.toBeInstanceOf(PersonalRecoveryHeadMismatch);expect(authority.appendCalls).toBe(currentCalls);expect(authority.records).toHaveLength(5);
    const metadataId='integration-memory-key:'+integrationDigest('PUBLIC append snapshot').slice(7),status=vault.status(),expected={nodeId:status.nodeId!,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
    vault.withObservedTime(()=>db.transaction(()=>{vault.writeServiceObject('integration',metadataId,1,{format:'PUBLIC immutable metadata'});vault.recordIntegrationMemoryMetadata(metadataId,expected);}).immediate());
    const binding=db.prepare('SELECT tenant_id,installation_id,authority_fingerprint FROM personal_recovery_source_outbox LIMIT 1').get() as {tenant_id:string;installation_id:string;authority_fingerprint:string};
    const metadata=source.prepare({tenantId:binding.tenant_id,installationId:binding.installation_id,authorityFingerprint:binding.authority_fingerprint}).records.at(-1)!,originalValue=structuredClone(metadata.value),callerValue=structuredClone(metadata.value) as Record<string,unknown>,append=authority.append.bind(authority);
    const mutation=vi.spyOn(authority,'append').mockImplementation(async(tenant,id,value)=>{callerValue.valueDigest=integrationDigest('PUBLIC caller changed after original intent');return append(tenant,id,value);});
    const anchored=await recovery.append(execution.identity.tenant,metadata.id,callerValue);mutation.mockRestore();
    expect(authority.records.at(-1)?.value).toEqual(originalValue);expect(callerValue).not.toEqual(originalValue);
    const count=authority.appendCalls;expect(await recovery.append(execution.identity.tenant,metadata.id,originalValue)).toEqual(anchored);expect(authority.appendCalls).toBe(count);
    source.confirm(metadata.id,originalValue,anchored);await recovery.assertFresh();expect(authority.records).toHaveLength(6);
  }finally{restoredRecovery?.close();await restoredExecution?.close();restoredDb?.close();recovery.close();await execution.close();vault.dispose();db.close();rmSync(root,{recursive:true,force:true});}
},60000);

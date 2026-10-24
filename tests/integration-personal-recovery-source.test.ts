import {removeEmptyIntegrationAuthFixtureSchema} from './helpers/integration-old-source-schema.js';
import {it,expect,vi} from 'vitest';
import {createPrivateKey,randomUUID,X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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

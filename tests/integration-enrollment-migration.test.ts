import {expect,it} from 'vitest';
import Database from 'better-sqlite3';
import {createHash,randomBytes,generateKeyPairSync} from 'node:crypto';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {SqliteExecutionDatabase} from '../apps/gateway/src/adapters/sqlite/execution.js';
import {EXECUTION_SCHEMA_VERSION,executionUpgrade5To6} from '../apps/gateway/src/adapters/execution-schema.js';
import {exportExecution,importExecution,createMigrationSqlite} from '../apps/gateway/src/adapters/execution-migration.js';
import {hostEnrollmentNeedsReauthorization} from '../apps/gateway/src/modules/execution/domain/host-enrollment.js';
import {ScopedKeyring,ScopedPayloadEncryption} from '../apps/gateway/src/adapters/scoped-vault.js';
import {IntegrationExecutionTransactions} from '../apps/gateway/src/modules/execution/application/integration-transactions.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import {integrationDigest,integrationBindingDigest,integrationPayloadDigest,signHost2Ticket} from '../protocol/src/integration-digest.js';
import type {ExecutionDatabase} from '../apps/gateway/src/modules/execution/ports/database.js';
import {seedExecution} from './multi-device-fixture.js';
import {registerIntegrationFixture} from './integration-directory-fixture.js';

it('keeps published legacy Host credentials distinct from unverified draft or unknown enrollment versions',()=>{
  for(const node of [{},{enrollment_format:'anyvia.host.enrollment/1'},{enrollment_format:'anyvia.host.enrollment/2',enrollment_binding_version:2}])expect(hostEnrollmentNeedsReauthorization(node)).toBe(false);
  for(const node of [{enrollment_format:'anyvia.host.enrollment/2'},{enrollment_format:'anyvia.host.enrollment/2',enrollment_binding_version:'2'},{enrollment_format:'anyvia.host.enrollment/3',enrollment_binding_version:2}])expect(hostEnrollmentNeedsReauthorization(node)).toBe(true);
});

it('atomically upgrades an actual retained schema5 module and preserves its archive while the old writer rejects schema6',async()=>{
  const oldRoot=new URL('../artifacts/anyvia-octodesk-integration/compatibility/execution-schema5-build-20261023T014442Z/',import.meta.url),manifestBytes=readFileSync(new URL('manifest.json',oldRoot)),sha=(value:Buffer)=>createHash('sha256').update(value).digest('hex');
  expect(sha(manifestBytes)).toBe('2b307e56b1be6b00794473b39b93a1d153faab4e058d992a6476e5bd506e3f72');
  const manifest=JSON.parse(manifestBytes.toString('utf8')) as {files:Array<{path:string;sha256:string}>};for(const file of manifest.files)expect(sha(readFileSync(new URL(file.path,oldRoot)))).toBe(file.sha256);
  const require=createRequire(import.meta.url),oldSchema=require(fileURLToPath(new URL('adapters/execution-schema.js',oldRoot))),oldModule=require(fileURLToPath(new URL('adapters/sqlite/execution.js',oldRoot)));
  expect(oldSchema.EXECUTION_SCHEMA_VERSION).toBe(5);expect(EXECUTION_SCHEMA_VERSION).toBe(6);
  const directory=mkdtempSync(join(tmpdir(),'anyvia-enrollment-schema6-')),path=join(directory,'source.sqlite'),target=join(directory,'restored.sqlite'),archive=join(directory,'schema5-archive'),raw=new Database(path),keys=new ScopedKeyring();
  try{
    raw.exec(oldSchema.executionSchema('sqlite'));raw.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES('tenant-a','authority-a',0)").run();
    const original=new oldModule.SqliteExecutionDatabase(raw) as ExecutionDatabase;await seedExecution(original);
    keys.unlock({id:'PUBLIC-schema5-key',tenant:'tenant-a',owner:'alice',vault:'private:alice',authorizationGeneration:'1',key:randomBytes(32)});
    const signing=generateKeyPairSync('ed25519'),service=new IntegrationExecutionTransactions(original,new ScopedPayloadEncryption(keys),{digest:integrationDigest,binding:integrationBindingDigest,sign:t=>signHost2Ticket(t,'PUBLIC-schema5-signing',signing.privateKey)}),{scope,host,identity,command,refs}=await registerIntegrationFixture({database:original});
    command.payloadDigest=integrationPayloadDigest(command);await service.enqueue(scope,command,refs);
    await original.transact(scope,{reads:[{name:'node',table:'nodes',where:{id:refs.nodeId}}],apply:rows=>{const node=rows.get('node')![0]!;return{result:null,writes:[{table:'nodes',expectedRevision:node.revision,value:{...node,revision:String(BigInt(node.revision)+1n),enrollment_format:'anyvia.host.enrollment/2'}}]};}});
    const snapshot=()=>Object.fromEntries(['nodes','pairings','effects','personal_dispatches','grants','budgets','receipts','integration_receipt_outbox'].map(name=>[name,raw.prepare('SELECT * FROM collaboration_'+name+' ORDER BY id').all()])),before=snapshot();
    expect((await exportExecution({engine:'sqlite',path},[scope.tenant],archive)).schema).toBe(5);
    expect(()=>new SqliteExecutionDatabase(raw)).toThrow('PROTOCOL_INCOMPATIBLE');
    expect(()=>raw.transaction(()=>{raw.exec(executionUpgrade5To6('sqlite'));throw Error('PUBLIC interrupted schema6 upgrade');}).immediate()).toThrow('PUBLIC interrupted');expect(raw.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:5});expect(snapshot()).toEqual(before);
    const current=new SqliteExecutionDatabase(raw,{migrate:true});expect(raw.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:6});expect(snapshot()).toEqual(before);
    for(const options of [{},{migrate:true}])expect(()=>new oldModule.SqliteExecutionDatabase(raw,options)).toThrow('PROTOCOL_INCOMPATIBLE');
    await expect(new HostDirectory(current).connect(host,identity,{protocol:'anyvia.host/1',tenant_id:scope.tenant,node_id:refs.nodeId,node_generation:'1',boot_id:'PUBLIC-old-draft-host',host_version:'PUBLIC-old',manifest_digest:integrationDigest('manifest-a'),cursor:'0',stream_id:null,stream_generation:null},'PUBLIC-hub')).rejects.toThrow('AUTH_REVOKED');
    expect(snapshot()).toEqual(before);
    createMigrationSqlite(target);expect(await importExecution({engine:'sqlite',path:target},archive)).toMatchObject({state:'quarantined',tables:44});
    const restored=new Database(target);try{expect(restored.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:6});expect(restored.prepare('SELECT quarantined FROM collaboration_tenant_guard').get()).toEqual({quarantined:1});expect(restored.prepare('SELECT state FROM collaboration_effects').get()).toEqual({state:'integration_unknown'});expect(restored.prepare('SELECT data FROM collaboration_nodes ORDER BY id').all()).toEqual(raw.prepare('SELECT data FROM collaboration_nodes ORDER BY id').all());expect(restored.prepare('SELECT data FROM collaboration_budgets ORDER BY id').all()).toEqual(raw.prepare('SELECT data FROM collaboration_budgets ORDER BY id').all());expect(()=>new oldModule.SqliteExecutionDatabase(restored,{migrate:true})).toThrow('PROTOCOL_INCOMPATIBLE');}finally{restored.close();}
  }finally{keys.close();raw.close();rmSync(directory,{recursive:true,force:true});}
});

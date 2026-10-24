import{expect,it}from'vitest';
import Database from'better-sqlite3';
import{createHash,generateKeyPairSync,randomBytes}from'node:crypto';
import{readFileSync,mkdtempSync,rmSync}from'node:fs';
import{join}from'node:path';import{tmpdir}from'node:os';
import{createRequire}from'node:module';import{fileURLToPath}from'node:url';
import{SqliteExecutionDatabase}from'../apps/gateway/src/adapters/sqlite/execution.js';
import{executionUpgrade4To5,EXECUTION_SCHEMA_VERSION}from'../apps/gateway/src/adapters/execution-schema.js';
import{exportExecution,importExecution,createMigrationSqlite}from'../apps/gateway/src/adapters/execution-migration.js';
import{ScopedKeyring,ScopedPayloadEncryption}from'../apps/gateway/src/adapters/scoped-vault.js';
import{IntegrationExecutionTransactions}from'../apps/gateway/src/modules/execution/application/integration-transactions.js';
import{integrationDigest,integrationBindingDigest,integrationPayloadDigest,signHost2Ticket}from'../protocol/src/integration-digest.js';
import type{ExecutionDatabase}from'../apps/gateway/src/modules/execution/ports/database.js';
import{seedExecution}from'./multi-device-fixture.js';import{registerIntegrationFixture}from'./integration-directory-fixture.js';

it('migrates the actual preserved schema4 build atomically, retains its accounting and quarantines its original archive',async()=>{
  const oldRoot=new URL('../artifacts/anyvia-octodesk-integration/compatibility/execution-schema4-build-20261022T165259Z/',import.meta.url),manifestBytes=readFileSync(new URL('manifest.json',oldRoot)),sha=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex');
  expect(sha(manifestBytes)).toBe('02d602ffefd73739e78cd99d0aa48fc06cffebfe68c67cb513c70a05a0458913');
  const manifest=JSON.parse(manifestBytes.toString()) as {files:Array<{path:string;sha256:string}>};for(const f of manifest.files)expect(sha(readFileSync(new URL(f.path,oldRoot)))).toBe(f.sha256);
  const require=createRequire(import.meta.url),oldSchema=require(fileURLToPath(new URL('adapters/execution-schema.js',oldRoot))),oldModule=require(fileURLToPath(new URL('adapters/sqlite/execution.js',oldRoot)));
  expect(oldSchema.EXECUTION_SCHEMA_VERSION).toBe(4);
  const directory=mkdtempSync(join(tmpdir(),'anyvia-original-schema5-')),path=join(directory,'source.sqlite'),target=join(directory,'target.sqlite'),archive=join(directory,'schema4-archive'),raw=new Database(path),keys=new ScopedKeyring();
  try{
    raw.exec(oldSchema.executionSchema('sqlite'));raw.prepare("INSERT INTO collaboration_tenant_guard(tenant_id,authority_id,quarantined) VALUES('tenant-a','authority-a',0)").run();
    const original=new oldModule.SqliteExecutionDatabase(raw) as ExecutionDatabase;await seedExecution(original);
    keys.unlock({id:'PUBLIC-schema4-key',tenant:'tenant-a',owner:'alice',vault:'private:alice',authorizationGeneration:'1',key:randomBytes(32)});
    const signing=generateKeyPairSync('ed25519'),service=new IntegrationExecutionTransactions(original,new ScopedPayloadEncryption(keys),{digest:integrationDigest,binding:integrationBindingDigest,sign:t=>signHost2Ticket(t,'PUBLIC-schema4-signing',signing.privateKey)});
    const {scope,command,refs}=await registerIntegrationFixture({database:original});command.payloadDigest=integrationPayloadDigest(command);await service.enqueue(scope,command,refs);
    const snapshot=()=>Object.fromEntries(['effects','personal_dispatches','grants','budgets','receipts','integration_receipt_outbox'].map(name=>[name,raw.prepare('SELECT * FROM collaboration_'+name+' ORDER BY id').all()]));
    const before=snapshot(),trigger=raw.prepare("SELECT sql FROM sqlite_master WHERE name='effects_immutable'").get();
    const exported=await exportExecution({engine:'sqlite',path},[scope.tenant],archive);expect(exported.schema).toBe(4);
    expect(()=>new SqliteExecutionDatabase(raw)).toThrow('PROTOCOL_INCOMPATIBLE');
    expect(()=>raw.transaction(()=>{raw.exec(executionUpgrade4To5('sqlite'));throw Error('PUBLIC interrupted schema5 upgrade');}).immediate()).toThrow('PUBLIC interrupted');
    expect(raw.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:4});expect(snapshot()).toEqual(before);expect(raw.prepare("SELECT sql FROM sqlite_master WHERE name='effects_immutable'").get()).toEqual(trigger);
    new SqliteExecutionDatabase(raw,{migrate:true});
    expect(raw.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:EXECUTION_SCHEMA_VERSION});expect(snapshot()).toEqual(before);
    expect(()=>new oldModule.SqliteExecutionDatabase(raw)).toThrow('PROTOCOL_INCOMPATIBLE');
    expect(()=>new oldModule.SqliteExecutionDatabase(raw,{migrate:true})).toThrow('PROTOCOL_INCOMPATIBLE');
    createMigrationSqlite(target);expect(await importExecution({engine:'sqlite',path:target},archive)).toMatchObject({state:'quarantined',tables:44});
    const restored=new Database(target);try{
      expect(restored.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:EXECUTION_SCHEMA_VERSION});
      expect(restored.prepare('SELECT quarantined FROM collaboration_tenant_guard').get()).toEqual({quarantined:1});
      expect(restored.prepare('SELECT state FROM collaboration_effects').get()).toEqual({state:'integration_unknown'});
      expect(restored.prepare('SELECT data FROM collaboration_personal_dispatches ORDER BY id').all()).toEqual(raw.prepare('SELECT data FROM collaboration_personal_dispatches ORDER BY id').all());
      expect(()=>new oldModule.SqliteExecutionDatabase(restored)).toThrow('PROTOCOL_INCOMPATIBLE');
    }finally{restored.close();}
  }finally{keys.close();raw.close();rmSync(directory,{recursive:true,force:true});}
});

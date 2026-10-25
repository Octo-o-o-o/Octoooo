import {expect,test} from 'vitest';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {canonicalHost} from '../protocol/src/host.js';
import {integrationDigest,integrationBindingDigest,integrationPayloadDigest,signHost2Ticket} from '../protocol/src/integration-digest.js';
import {decodeIntegrationHistoryCommand,integrationHistoryReceiptDigest,type IntegrationHistoryReceipt} from '../protocol/src/integration-history.js';
import {INTEGRATION_CONTRACT_VERSION} from '../protocol/src/integration.js';
import {ScopedPayloadEncryption} from '../apps/gateway/src/adapters/scoped-vault.js';
import {SqliteExecutionDatabase} from '../apps/gateway/src/adapters/sqlite/execution.js';
import {executionUpgrade2To3,executionUpgrade3To4,EXECUTION_SCHEMA_VERSION} from '../apps/gateway/src/adapters/execution-schema.js';
import {createMigrationSqlite,exportExecution,importExecution} from '../apps/gateway/src/adapters/execution-migration.js';
import {IntegrationExecutionTransactions} from '../apps/gateway/src/modules/execution/application/integration-transactions.js';
import {executionFixture} from './multi-device-fixture.js';
import {registerIntegrationFixture} from './integration-directory-fixture.js';
const old=JSON.parse(readFileSync(new URL('../protocol/compatibility/integration/1.11.1/golden.json',import.meta.url),'utf8'));
const sha=(value:Buffer)=>createHash('sha256').update(value).digest('hex');

test('current schema resumes an interrupted drain and accounts an original old-version receipt without offering or rewriting its operation',async()=>{
  const fixture=await executionFixture(),encryption=new ScopedPayloadEncryption(fixture.keys),signer={digest:integrationDigest,binding:integrationBindingDigest,sign:(t:Parameters<typeof signHost2Ticket>[0])=>signHost2Ticket(t,'key-a',fixture.signing.privateKey)};
  const service=new IntegrationExecutionTransactions(fixture.database,encryption,signer);
  try{
    const {scope,host,command,refs}=await registerIntegrationFixture(fixture);command.payloadDigest=integrationPayloadDigest(command);
    const accepted=await service.enqueue(scope,command,refs);
    // Synthetic schema-2 metadata fixture. No old binary or native service is
    // executed; the original shared IDs, reserved quota and ciphertext remain.
    const previous=decodeIntegrationHistoryCommand({...command,contractVersion:'1.11.1',schemaDigest:old.schemaDigest});
    const handle=Object.fromEntries(['connectionId','connectionEpoch','tenantId','actorId','deviceId','hostId','octodeskInstanceId','workspaceId','operationId','operation','payloadDigest','authorityEpoch'].map(name=>[name,previous[name as keyof typeof previous]]));
    const sealed=encryption.seal({tenant:scope.tenant,owner:scope.actor,vault:'private:'+scope.actor,object:refs.personalDispatchId,revision:'1'},previous);
    await fixture.database.transact(scope,{reads:[{name:'effect',table:'effects',where:{id:accepted.effectId}},{name:'origin',table:'personal_dispatches',where:{id:refs.personalDispatchId}}],apply:rows=>{
      const effect={...rows.get('effect')![0]!},origin=rows.get('origin')![0]!;delete effect.integration_contract_version;
      return{result:null,writes:[{table:'effects',expectedRevision:effect.revision,value:{...effect,revision:String(BigInt(effect.revision)+1n),integration_handle:handle,integration_schema_digest:old.schemaDigest,integration_command_digest:integrationDigest(previous)}},{table:'personal_dispatches',expectedRevision:origin.revision,value:{...origin,revision:String(BigInt(origin.revision)+1n),payload:sealed}}]};
    }});
    fixture.raw.exec('DROP TABLE collaboration_integration_query_cursors; DROP INDEX integration_effect_query_scan; UPDATE collaboration_schema_version SET version=2');
    const before=fixture.raw.prepare('SELECT data FROM collaboration_effects').get(),originalPayload=(fixture.raw.prepare('SELECT data FROM collaboration_personal_dispatches').get() as {data:string}).data;
    expect(()=>fixture.raw.transaction(()=>{fixture.raw.exec(executionUpgrade2To3('sqlite'));fixture.raw.exec(executionUpgrade3To4('sqlite'));throw Error('fixture process exit before migration commit');}).immediate()).toThrow('fixture process exit');
    expect(fixture.raw.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:2});expect(fixture.raw.prepare('SELECT data FROM collaboration_effects').get()).toEqual(before);
    const database=new SqliteExecutionDatabase(fixture.raw,{migrate:true}),resumed=new IntegrationExecutionTransactions(database,encryption,signer);
    expect(fixture.raw.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:EXECUTION_SCHEMA_VERSION});
    expect((fixture.raw.prepare('SELECT data FROM collaboration_personal_dispatches').get() as {data:string}).data).toBe(originalPayload);
    expect(await resumed.offer(host,'node-a')).toEqual([]);
    const queries=await resumed.queries(host,'node-a');expect(queries).toHaveLength(1);expect(queries[0]!.handle).toMatchObject({contractVersion:'1.11.1',schemaDigest:old.schemaDigest,operationId:previous.operationId,payloadDigest:previous.payloadDigest});
    expect(await resumed.existing(scope,previous)).toEqual({effectId:accepted.effectId,receipt:null});
    const result={kind:'list' as const,items:[],cursor:'PUBLIC-private-old-cursor'},receipt:IntegrationHistoryReceipt={...old.receipt,tenantId:scope.tenant,actorId:scope.actor,operationId:previous.operationId,payloadDigest:previous.payloadDigest,executionState:'succeeded',revision:'2',result,resultDigest:integrationDigest(result),evidenceDigest:integrationDigest('PUBLIC final native receipt fixture'),operationUsage:{costState:'observed',tokens:'0',estimatedCostMicros:null,observedCostMicros:'0',billingFinal:true,evidenceDigest:integrationDigest('PUBLIC final zero usage fixture')}};
    await expect(resumed.receipt(host,'node-a',accepted.effectId,{...receipt,contractVersion:INTEGRATION_CONTRACT_VERSION})).rejects.toThrow('PROTOCOL_INCOMPATIBLE');
    expect(fixture.raw.prepare('SELECT count(*) n FROM collaboration_receipts').get()).toEqual({n:0});
    await resumed.receipt(host,'node-a',accepted.effectId,receipt);await resumed.receipt(host,'node-a',accepted.effectId,receipt);
    const inspected=await resumed.inspect(scope,previous.operationId,previous.connectionId);expect(inspected).toMatchObject({contractVersion:'1.11.1',result:null,resultDigest:receipt.resultDigest});expect(integrationHistoryReceiptDigest(inspected!)).toBe(integrationHistoryReceiptDigest(receipt));
    expect(fixture.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});expect((await resumed.personalReceipts(host,'node-a'))[0]!.receipt.result).toBeNull();
  }finally{await fixture.close();}
});

test('a schema-2 business archive imports quarantined with original ciphertext and no pending integration handoff eligibility',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'anyvia-history-archive-')),source=join(directory,'source.sqlite'),target=join(directory,'target.sqlite'),archive=join(directory,'archive');
  const fixture=await executionFixture(source);
  try{
    const {scope,command,refs}=await registerIntegrationFixture(fixture),encryption=new ScopedPayloadEncryption(fixture.keys);command.payloadDigest=integrationPayloadDigest(command);
    const service=new IntegrationExecutionTransactions(fixture.database,encryption,{digest:integrationDigest,binding:integrationBindingDigest,sign:t=>signHost2Ticket(t,'key-a',fixture.signing.privateKey)});await service.enqueue(scope,command,refs);
    const ciphertext=JSON.parse((fixture.raw.prepare('SELECT data FROM collaboration_personal_dispatches').get() as {data:string}).data).payload;
    fixture.raw.exec('DROP TABLE collaboration_integration_query_cursors; DROP INDEX integration_effect_query_scan; UPDATE collaboration_schema_version SET version=2');const manifest=await exportExecution({engine:'sqlite',path:source},[scope.tenant],archive);expect(manifest.schema).toBe(2);
    const manifestHash=sha(readFileSync(join(archive,'manifest.json')));createMigrationSqlite(target);expect(await importExecution({engine:'sqlite',path:target},archive)).toMatchObject({state:'quarantined'});
    expect(sha(readFileSync(join(archive,'manifest.json')))).toBe(manifestHash);
    const db=new Database(target);try{
      expect(db.prepare('SELECT quarantined FROM collaboration_tenant_guard').get()).toEqual({quarantined:1});expect(db.prepare('SELECT state FROM collaboration_effects').get()).toEqual({state:'integration_unknown'});
      expect(JSON.parse((db.prepare('SELECT data FROM collaboration_personal_dispatches').get() as {data:string}).data).payload).toBe(ciphertext);
      const effect=JSON.parse((db.prepare('SELECT data FROM collaboration_effects').get() as {data:string}).data);expect(effect.operation).toBe('integration:task.create');expect(effect.integration_operation_id).toBe(command.operationId);
      expect(effect.reason).toBe('contract_upgrade_drain_only');expect(db.prepare('SELECT version FROM collaboration_schema_version').get()).toEqual({version:EXECUTION_SCHEMA_VERSION});
      // A normal subsequent metadata update retains the original signed-ticket
      // object identity after import/container canonicalization.
      effect.revision=String(BigInt(effect.revision)+1n);effect.reason='PUBLIC-reconciliation-pending';expect(()=>db.prepare('UPDATE collaboration_effects SET data=?,revision=?').run(canonicalHost(effect),effect.revision)).not.toThrow();
    }finally{db.close();}
  }finally{await fixture.close();rmSync(directory,{recursive:true,force:true});}
});

test('durable query scan reaches every unresolved effect across restart and keeps the whole batch bounded',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'anyvia-query-scan-')),fixture=await executionFixture(join(directory,'execution.sqlite'));
  let reopened:SqliteExecutionDatabase|null=null,closed=false;
  const encryption=new ScopedPayloadEncryption(fixture.keys),signer={digest:integrationDigest,binding:integrationBindingDigest,sign:(t:Parameters<typeof signHost2Ticket>[0])=>signHost2Ticket(t,'key-a',fixture.signing.privateKey)};
  try{
    const {scope,host,command,refs}=await registerIntegrationFixture(fixture),service=new IntegrationExecutionTransactions(fixture.database,encryption,signer);
    await fixture.database.transact(scope,{reads:[{name:'grants',table:'grants'},{name:'budgets',table:'budgets'}],apply:rows=>({result:null,writes:[...rows.get('grants')!.map(g=>({table:'grants' as const,expectedRevision:g.revision,value:{...g,revision:String(BigInt(g.revision)+1n),max_calls:'512',max_cost_micros:'1000000000'}})),...rows.get('budgets')!.map(b=>({table:'budgets' as const,expectedRevision:b.revision,value:{...b,revision:String(BigInt(b.revision)+1n),max_calls:'512',max_cost_micros:'1000000000'}}))]})});
    const expected=new Set<string>();
    for(let i=0;i<129;i++){
      const c={...command,operationId:'PUBLIC-scan-'+i};c.payloadDigest=integrationPayloadDigest(c);
      expected.add((await service.enqueue(scope,c,{...refs,personalDispatchId:'PUBLIC-scan-intent-'+i})).effectId);
    }
    fixture.raw.exec('DROP TABLE collaboration_integration_query_cursors; DROP INDEX integration_effect_query_scan; UPDATE collaboration_schema_version SET version=2');
    const migrated=new SqliteExecutionDatabase(fixture.raw,{migrate:true}),scan=new IntegrationExecutionTransactions(migrated,encryption,signer);
    const before=fixture.raw.prepare('SELECT data FROM collaboration_effects ORDER BY id').all();
    const first=await scan.queries(host,'node-a');expect(first).toHaveLength(128);
    const cursor=fixture.raw.prepare('SELECT data FROM collaboration_integration_query_cursors').get();expect(cursor).toBeTruthy();
    await migrated.close();closed=true;
    reopened=new SqliteExecutionDatabase(new Database(join(directory,'execution.sqlite')),{migrate:true});
    const resumed=new IntegrationExecutionTransactions(reopened,encryption,signer),second=await resumed.queries(host,'node-a');
    expect(second.length).toBeLessThanOrEqual(128);expect(new Set([...first,...second].map(e=>e.effectId))).toEqual(expected);
    // Cover all three eligible states without making the transport batch 3x128.
    await reopened.transact(scope,{reads:[{name:'effects',table:'effects'}],apply:rows=>({result:null,writes:rows.get('effects')!.map((e,i)=>({table:'effects' as const,expectedRevision:e.revision,value:{...e,revision:String(BigInt(e.revision)+1n),state:['integration_unknown','integration_offered','integration_received'][i%3]!}}))})});
    const seen=new Set<string>();for(let i=0;i<3;i++){const batch=await resumed.queries(host,'node-a');expect(batch.length).toBeLessThanOrEqual(128);batch.forEach(e=>seen.add(e.effectId));}expect(seen).toEqual(expected);
    expect(before).toHaveLength(129);expect(reopened.db.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:129});
    expect(()=>reopened!.db.exec('DELETE FROM collaboration_integration_query_cursors')).toThrow('execution_history_required');
  }finally{if(reopened)await reopened.close();if(closed)fixture.keys.close();else await fixture.close();rmSync(directory,{recursive:true,force:true});}
});

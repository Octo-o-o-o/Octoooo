import {it,expect} from 'vitest';
import {IntegrationHostDirectory} from '../apps/gateway/src/modules/execution/application/integration-host-directory.js';
import {HostDirectory} from '../apps/gateway/src/modules/execution/application/host-directory.js';
import {IntegrationExecutionTransactions} from '../apps/gateway/src/modules/execution/application/integration-transactions.js';
import {ScopedPayloadEncryption} from '../apps/gateway/src/adapters/scoped-vault.js';
import type {ExecutionTable,StoredEntity} from '../apps/gateway/src/modules/execution/ports/database.js';
import {integrationDigest,integrationBindingDigest,integrationPayloadDigest,signHost2Ticket} from '../protocol/src/integration-digest.js';
import {executionFixture,fixtureTime} from './multi-device-fixture.js';
import {registerIntegrationFixture} from './integration-directory-fixture.js';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import Database from 'better-sqlite3';
import {exportExecution,importExecution,createMigrationSqlite} from '../apps/gateway/src/adapters/execution-migration.js';
import {referencedIds} from '../apps/gateway/src/adapters/execution-reads.js';

it('keeps Native opaque instances through original directory, enqueue, signed offer and quarantined archive import',async()=>{
  for(const instanceId of ['native/local','原生/😀','😀'.repeat(128)]){
    const directory=mkdtempSync(join(tmpdir(),'anyvia-native-opaque-flow-')),source=join(directory,'source.sqlite'),target=join(directory,'target.sqlite'),archive=join(directory,'archive'),fixture=await executionFixture(source);
    try{
      const {scope,host,command,refs}=await registerIntegrationFixture(fixture,{instanceId,instanceFingerprint:integrationDigest(['PUBLIC native opaque fixture',instanceId])});
      command.payloadDigest=integrationPayloadDigest(command);
      const transactions=new IntegrationExecutionTransactions(fixture.database,new ScopedPayloadEncryption(fixture.keys),{digest:integrationDigest,binding:integrationBindingDigest,sign:t=>signHost2Ticket(t,'key-a',fixture.signing.privateKey)});
      const queued=await transactions.enqueue(scope,command,refs),offers=await transactions.offer(host,'node-a');
      expect(offers).toHaveLength(1);expect(offers[0]).toMatchObject({effectId:queued.effectId});
      await exportExecution({engine:'sqlite',path:source},[scope.tenant],archive);createMigrationSqlite(target);
      await expect(importExecution({engine:'sqlite',path:target},archive)).resolves.toMatchObject({state:'quarantined'});
      const restored=new Database(target);try{expect(restored.prepare("SELECT id FROM collaboration_instances WHERE id=?").get(instanceId)).toEqual({id:instanceId});expect(restored.prepare('SELECT quarantined FROM collaboration_tenant_guard').get()).toEqual({quarantined:1});}finally{restored.close();}
      expect(()=>referencedIds({name:'host',table:'nodes',ids:[instanceId]},new Map())).toThrow('INVALID_REQUEST');
      expect(()=>referencedIds({name:'hostForeignKey',table:'instances',ids:[instanceId],idsFrom:{read:'source',field:'id',column:'node_id'}},new Map([['source',[]]]))).toThrow('INVALID_REQUEST');
    }finally{await fixture.close();rmSync(directory,{recursive:true,force:true});}
  }
});

it('registers native workspace facts through the original owner and enrolled Host without changing Host1 or granting work',async()=>{
  const fixture=await executionFixture();try{
    const configured=await registerIntegrationFixture(fixture),{scope,host,identity,selection,manifest}=configured,directory=new IntegrationHostDirectory(fixture.database);
    const before=fixture.raw.prepare('SELECT count(*) n FROM collaboration_grants').get();
    await expect(directory.begin(scope,'node-a',selection,fixtureTime-300000)).rejects.toThrow('AUTH_REVOKED');
    const challenge=await directory.begin(scope,'node-a',selection,fixtureTime),digest=integrationDigest({selection,manifest});
    await expect(directory.record(host,{...identity,certificateThumbprint:'different-certificate'},{nonce:challenge.nonce,selection,manifest,digest})).rejects.toThrow('AUTH_REVOKED');
    const changed={...manifest,instanceFingerprint:integrationDigest('different-native-instance-key')};await expect(directory.record(host,identity,{nonce:challenge.nonce,selection,manifest:changed,digest:integrationDigest({selection,manifest:changed})})).rejects.toThrow('CAPABILITY_UNVERIFIED');
    await directory.record(host,identity,{nonce:challenge.nonce,selection,manifest,digest});await expect(directory.approve(scope,'node-a',{digest,expectedInstanceRevision:'999',expectedCheckoutRevision:null},fixtureTime)).rejects.toThrow('FENCE_STALE');
    await directory.approve(scope,'node-a',{digest,expectedInstanceRevision:'1',expectedCheckoutRevision:'1'},fixtureTime);
    await expect(directory.approve(scope,'node-a',{digest,expectedInstanceRevision:'1',expectedCheckoutRevision:'1'},fixtureTime)).resolves.toMatchObject({instanceId:manifest.instanceId,checkoutId:selection.checkoutId});
    const row=JSON.parse((fixture.raw.prepare('SELECT data FROM collaboration_checkouts WHERE id=?').get(selection.checkoutId) as {data:string}).data);expect(row).toMatchObject({mode:'native_workspace',native_workspace_id:selection.workspaceId,canonical_identity:manifest.workspaces[0]!.canonicalIdentity});expect(row.repository_id).toBeUndefined();expect(fixture.raw.prepare('SELECT count(*) n FROM collaboration_grants').get()).toEqual(before);
    const hello={protocol:'anyvia.host/2',encoding:'anyvia-json/1',connectionEpoch:'1',stream:{id:'PUBLIC-directory-fixture-stream',epoch:'1',sequence:'0'},effectId:'PUBLIC-host-hello',ticket:null,kind:'hello',body:{tenantId:scope.tenant,hostId:'node-a',bootId:'PUBLIC-domain-fixture-boot',contractVersion:manifest.contractVersion,schemaDigest:manifest.schemaDigest,manifestDigest:integrationDigest('manifest-a'),protocols:['anyvia.host/1','anyvia.host/2']}};
    expect(()=>directory.hello(host,identity,{...hello,protocol:'anyvia.host/3'})).toThrow('INVALID_REQUEST');await expect(directory.hello(host,identity,{...hello,connectionEpoch:'2'})).rejects.toThrow('FENCE_STALE');
    await expect(directory.hello(host,identity,hello)).resolves.toMatchObject({protocol:'anyvia.host/2',connectionEpoch:'1'});
    await expect(new HostDirectory(fixture.database).connect(host,identity,hello as never,'PUBLIC-hub')).rejects.toThrow('AUTH_REVOKED');
    expect(fixture.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:0});
  }finally{await fixture.close();}
});

it('rechecks target facts and original profile membership after reservation and never offers a changed target',async()=>{
  const changes:Array<{table:ExecutionTable;id:string;patch:(row:StoredEntity)=>Record<string,unknown>}>= [
    {table:'instances',id:'octodesk-native',patch:row=>({connector_revision:String(row.connector_revision)+'-changed'})},
    {table:'checkouts',id:'native-checkout-a',patch:()=>({canonical_identity:integrationDigest('different-native-workspace')})},
    {table:'checkouts',id:'native-checkout-a',patch:()=>({generation:'2'})},
    {table:'profiles',id:'profile-a',patch:()=>({members:['bob']})},
    {table:'nodes',id:'node-a',patch:()=>({resource_fence:'1'})},
  ];
  for(const change of changes){const fixture=await executionFixture();try{
    const {command,scope,host,refs}=await registerIntegrationFixture(fixture);command.payloadDigest=integrationPayloadDigest(command);const transactions=new IntegrationExecutionTransactions(fixture.database,new ScopedPayloadEncryption(fixture.keys),{digest:integrationDigest,binding:integrationBindingDigest,sign:t=>signHost2Ticket(t,'key-a',fixture.signing.privateKey)}),enqueued=await transactions.enqueue(scope,command,refs);
    await fixture.database.transact(scope,{reads:[{name:'changed',table:change.table,where:{id:change.id}}],apply:rows=>{const old=rows.get('changed')![0]!;return{result:null,writes:[{table:change.table,expectedRevision:old.revision,value:{...old,...change.patch(old),revision:String(BigInt(old.revision)+1n)}}]};}});
    expect(await transactions.offer(host,'node-a')).toEqual([]);expect(fixture.raw.prepare('SELECT count(*) n FROM collaboration_effects').get()).toEqual({n:1});const effect=JSON.parse((fixture.raw.prepare('SELECT data FROM collaboration_effects WHERE id=?').get(enqueued.effectId) as {data:string}).data);expect(effect).toMatchObject({state:'integration_unknown',reason:'final_target_changed'});expect(effect.integration_signed_ticket).toBeUndefined();
    expect(await transactions.queries(host,'node-a')).toMatchObject([{effectId:enqueued.effectId,handle:{operationId:command.operationId}}]);
  }finally{await fixture.close();}}
});

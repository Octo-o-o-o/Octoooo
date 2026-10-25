import {it,expect} from 'vitest';
import Database from 'better-sqlite3';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {IntegrationSourceJournal} from '../apps/agent-host/src/integration-source-journal.js';
import {migrateIntegrationSourceJournal} from '../apps/agent-host/src/integration-source-schema.js';
import {signIntegrationMemoryPrivateRequest} from '@anyvia/contracts/integration-memory-private-exchange';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {memoryHostFixture} from './integration-memory-host-fixture.js';

it('commits the whole Source page/cursor before forwarding and retains one encrypted business identity across an actual SQLite reopen',()=>{
  const root=mkdtempSync(join(tmpdir(),'source-carrier-')),path=join(root,'host.sqlite'),key=randomBytes(32),f=memoryHostFixture();let db=new Database(path);
  try{
    let journal=new IntegrationSourceJournal(db,key,()=>f.now);journal.page(f.binding,f.poll,f.page(f.poll,[{kind:'request',sequence:'1',request:f.request}]));
    expect(journal.cursor(f.binding)?.sequence).toBe('1');expect(journal.pending(f.binding)).toEqual([f.request]);const row=db.prepare('SELECT request_data FROM integration_source_inbox').get() as {request_data:string};expect(row.request_data).not.toContain(f.request.sourceRequestId);
    db.close();db=new Database(path);journal=new IntegrationSourceJournal(db,key,()=>f.now);expect(journal.pending(f.binding)).toEqual([f.request]);
    const poll={...f.poll,cursor:journal.cursor(f.binding)};journal.page(f.binding,poll,f.page(poll,[{kind:'request',sequence:'2',request:f.request}]));expect(db.prepare('SELECT count(*) n FROM integration_source_inbox').get()).toEqual({n:1});
    const {signature,payloadDigest,...body}=f.request;void signature;void payloadDigest;const changed=signIntegrationMemoryPrivateRequest({...body,challenge:'Q'.repeat(43)},memorySourceTransportFixtureKey('native')),next={...f.poll,cursor:journal.cursor(f.binding)};
    expect(()=>journal.page(f.binding,next,f.page(next,[{kind:'request',sequence:'3',request:{...f.request,sourceRequestId:'PUBLIC-second'}},{kind:'request',sequence:'4',request:changed}]))).toThrow('IDEMPOTENCY_CONFLICT');expect(journal.cursor(f.binding)?.sequence).toBe('2');expect(db.prepare('SELECT count(*) n FROM integration_source_inbox').get()).toEqual({n:1});
  }finally{db.close();rmSync(root,{recursive:true,force:true});}
});
it('lets an authenticated tombstone arrive first and never hydrates its later matching body',()=>{
  const db=new Database(':memory:'),f=memoryHostFixture(),journal=new IntegrationSourceJournal(db,randomBytes(32),()=>f.now);try{
    journal.page(f.binding,f.poll,f.page(f.poll,[{kind:'tombstone',sequence:'1',sourceRequestId:f.request.sourceRequestId,requestDigest:f.request.payloadDigest,reason:'revoked'}]));
    const poll={...f.poll,cursor:journal.cursor(f.binding)};journal.page(f.binding,poll,f.page(poll,[{kind:'request',sequence:'2',request:f.request}]));
    expect(journal.pending(f.binding)).toEqual([]);expect(journal.cursor(f.binding)?.sequence).toBe('2');expect(db.prepare('SELECT state,request_data,response_data FROM integration_source_inbox').get()).toEqual({state:'revoked',request_data:null,response_data:null});expect(()=>journal.ready(f.request,f.response)).toThrow('AUTH_REVOKED');
  }finally{db.close();}
});
it('purges private bodies on Native ACK or expiry and retains non-replayable identity and response digests',()=>{
  for(const ack of [false,true]){const db=new Database(':memory:'),f=memoryHostFixture();let now=f.now;const journal=new IntegrationSourceJournal(db,randomBytes(32),()=>now);try{
    journal.page(f.binding,f.poll,f.page(f.poll,[{kind:'request',sequence:'1',request:f.request}]));journal.ready(f.request,f.response);journal.assertCurrent(f.request,f.response);
    if(ack){journal.acknowledge(f.request,f.response,f.ack);journal.acknowledge(f.request,f.response,f.ack);}else{now=f.response.expiresAt-5000;journal.expire();}
    expect(journal.pending(f.binding)).toEqual([]);expect(db.prepare('SELECT request_data,response_data,response_digest FROM integration_source_inbox').get()).toMatchObject({request_data:null,response_data:null,response_digest:expect.stringMatching(/^sha256:/)});
    expect(()=>db.exec('DELETE FROM integration_source_inbox')).toThrow('minimal receipt');expect(()=>db.exec("UPDATE integration_source_inbox SET state='pending',request_data='replacement'")).toThrow('cannot be restored');expect(()=>journal.assertCurrent(f.request,f.response)).toThrow('AUTH_REVOKED');
  }finally{db.close();}}
});
it('rolls back interrupted Source schema creation and rejects missing guards or an unknown version without repair',()=>{
  const db=new Database(':memory:');try{
    expect(()=>migrateIntegrationSourceJournal(db,name=>{if(name==='integration_source_inbox')throw Error('PUBLIC interrupted migration');})).toThrow('interrupted');expect(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'integration_source_%'").get()).toEqual({n:0});
    migrateIntegrationSourceJournal(db);migrateIntegrationSourceJournal(db);db.exec('DROP TRIGGER integration_source_no_rehydrate');expect(()=>migrateIntegrationSourceJournal(db)).toThrow('RESTORE_QUARANTINED');expect(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='integration_source_no_rehydrate'").get()).toEqual({n:0});
  }finally{db.close();}
  const unknown=new Database(':memory:');try{unknown.exec('CREATE TABLE integration_source_version(singleton INTEGER PRIMARY KEY,version INTEGER NOT NULL);INSERT INTO integration_source_version VALUES(1,2)');expect(()=>migrateIntegrationSourceJournal(unknown)).toThrow('RESTORE_QUARANTINED');expect(unknown.prepare('SELECT version FROM integration_source_version').get()).toEqual({version:2});}finally{unknown.close();}
});
it('retains deletion priority when a late Native ACK or a weaker later tombstone arrives',()=>{
  const db=new Database(':memory:'),f=memoryHostFixture(),journal=new IntegrationSourceJournal(db,randomBytes(32),()=>f.now);try{
    journal.page(f.binding,f.poll,f.page(f.poll,[{kind:'request',sequence:'1',request:f.request}]));journal.ready(f.request,f.response);
    let poll={...f.poll,cursor:journal.cursor(f.binding)};journal.page(f.binding,poll,f.page(poll,[{kind:'tombstone',sequence:'2',sourceRequestId:f.request.sourceRequestId,requestDigest:f.request.payloadDigest,reason:'revoked'}]));
    const revoked=db.prepare('SELECT tombstone_digest FROM integration_source_inbox').get();journal.acknowledge(f.request,f.response,f.ack);
    poll={...f.poll,cursor:journal.cursor(f.binding)};journal.page(f.binding,poll,f.page(poll,[{kind:'tombstone',sequence:'3',sourceRequestId:f.request.sourceRequestId,requestDigest:f.request.payloadDigest,reason:'expired'}]));
    expect(db.prepare('SELECT state,request_data,response_data FROM integration_source_inbox').get()).toEqual({state:'revoked',request_data:null,response_data:null});expect(db.prepare('SELECT tombstone_digest FROM integration_source_inbox').get()).toEqual(revoked);
  }finally{db.close();}
});

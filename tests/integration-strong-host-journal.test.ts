import {integrationDigest} from '@anyvia/contracts/integration-digest';
import {it,expect} from 'vitest';
import Database from 'better-sqlite3';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {IntegrationStrongJournal} from '../apps/agent-host/src/integration-strong-journal.js';
import {migrateIntegrationStrongJournal} from '../apps/agent-host/src/integration-strong-schema.js';
import {signIntegrationStrongRequest} from '@anyvia/contracts/integration-strong-auth';
import {memorySourceTransportFixtureKey} from '../scripts/integration-memory-source-transport-fixtures.js';
import {strongHostFixture} from './integration-strong-host-fixture.js';

it('commits the whole Strong-authentication page/cursor before forwarding and retains one encrypted business identity across an actual SQLite reopen',()=>{
  const root=mkdtempSync(join(tmpdir(),'source-carrier-')),path=join(root,'host.sqlite'),key=randomBytes(32),f=strongHostFixture();let db=new Database(path);
  try{
    let journal=new IntegrationStrongJournal(db,key,()=>f.now);journal.page(f.binding,f.poll,f.page(f.poll,[{kind:'request',sequence:'1',request:f.request}]));
    expect(journal.cursor(f.binding)?.sequence).toBe('1');expect(journal.pending(f.binding)).toEqual([f.request]);const row=db.prepare('SELECT request_data FROM integration_strong_inbox').get() as {request_data:string};expect(row.request_data).not.toContain(f.request.nativeChallengeId);
    db.close();db=new Database(path);journal=new IntegrationStrongJournal(db,key,()=>f.now);expect(journal.pending(f.binding)).toEqual([f.request]);
    const poll={...f.poll,cursor:journal.cursor(f.binding)};journal.page(f.binding,poll,f.page(poll,[{kind:'request',sequence:'2',request:f.request}]));expect(db.prepare('SELECT count(*) n FROM integration_strong_inbox').get()).toEqual({n:1});
    const {signature,...body}=f.request;void signature;const changed=signIntegrationStrongRequest({...body,nativeChallengeNonce:'Q'.repeat(43)},memorySourceTransportFixtureKey('native')),next={...f.poll,cursor:journal.cursor(f.binding)};
    expect(()=>journal.page(f.binding,next,f.page(next,[{kind:'request',sequence:'3',request:{...f.request,nativeChallengeId:'PUBLIC-second'}},{kind:'request',sequence:'4',request:changed}]))).toThrow('IDEMPOTENCY_CONFLICT');expect(journal.cursor(f.binding)?.sequence).toBe('2');expect(db.prepare('SELECT count(*) n FROM integration_strong_inbox').get()).toEqual({n:1});
  }finally{db.close();rmSync(root,{recursive:true,force:true});}
});
it('lets an authenticated tombstone arrive first and never hydrates its later matching body',()=>{
  const db=new Database(':memory:'),f=strongHostFixture(),journal=new IntegrationStrongJournal(db,randomBytes(32),()=>f.now);try{
    journal.page(f.binding,f.poll,f.page(f.poll,[{kind:'tombstone',sequence:'1',nativeChallengeId:f.request.nativeChallengeId,requestDigest:integrationDigest(f.request),reason:'revoked'}]));
    const poll={...f.poll,cursor:journal.cursor(f.binding)};journal.page(f.binding,poll,f.page(poll,[{kind:'request',sequence:'2',request:f.request}]));
    expect(journal.pending(f.binding)).toEqual([]);expect(journal.cursor(f.binding)?.sequence).toBe('2');expect(db.prepare('SELECT state,request_data,response_data FROM integration_strong_inbox').get()).toEqual({state:'revoked',request_data:null,response_data:null});expect(()=>journal.ready(f.request,f.response)).toThrow('AUTH_REVOKED');
  }finally{db.close();}
});
it('purges private bodies on Native ACK or expiry and retains non-replayable identity and response digests',()=>{
  for(const ack of [false,true]){const db=new Database(':memory:'),f=strongHostFixture();let now=f.now;const journal=new IntegrationStrongJournal(db,randomBytes(32),()=>now);try{
    journal.page(f.binding,f.poll,f.page(f.poll,[{kind:'request',sequence:'1',request:f.request}]));journal.ready(f.request,f.response);journal.assertCurrent(f.request,f.response);
    if(ack){journal.acknowledge(f.request,f.response,f.ack);journal.acknowledge(f.request,f.response,f.ack);}else{now=f.response.expiresAt-5000;journal.expire();}
    expect(journal.pending(f.binding)).toEqual([]);expect(db.prepare('SELECT request_data,response_data,response_digest FROM integration_strong_inbox').get()).toMatchObject({request_data:null,response_data:null,response_digest:expect.stringMatching(/^sha256:/)});
    expect(()=>db.exec('DELETE FROM integration_strong_inbox')).toThrow('minimal receipt');expect(()=>db.exec("UPDATE integration_strong_inbox SET state='pending',request_data='replacement'")).toThrow('cannot be restored');expect(()=>journal.assertCurrent(f.request,f.response)).toThrow('AUTH_REVOKED');
  }finally{db.close();}}
});
it('rolls back interrupted Strong-authentication schema creation and rejects missing guards or an unknown version without repair',()=>{
  const db=new Database(':memory:');try{
    expect(()=>migrateIntegrationStrongJournal(db,name=>{if(name==='integration_strong_inbox')throw Error('PUBLIC interrupted migration');})).toThrow('interrupted');expect(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'integration_strong_%'").get()).toEqual({n:0});
    migrateIntegrationStrongJournal(db);migrateIntegrationStrongJournal(db);db.exec('DROP TRIGGER integration_strong_no_rehydrate');expect(()=>migrateIntegrationStrongJournal(db)).toThrow('RESTORE_QUARANTINED');expect(db.prepare("SELECT count(*) n FROM sqlite_master WHERE name='integration_strong_no_rehydrate'").get()).toEqual({n:0});
  }finally{db.close();}
  const unknown=new Database(':memory:');try{unknown.exec('CREATE TABLE integration_strong_version(singleton INTEGER PRIMARY KEY,version INTEGER NOT NULL);INSERT INTO integration_strong_version VALUES(1,2)');expect(()=>migrateIntegrationStrongJournal(unknown)).toThrow('RESTORE_QUARANTINED');expect(unknown.prepare('SELECT version FROM integration_strong_version').get()).toEqual({version:2});}finally{unknown.close();}
});
it('retains deletion priority when a late Native ACK or a weaker later tombstone arrives',()=>{
  const db=new Database(':memory:'),f=strongHostFixture(),journal=new IntegrationStrongJournal(db,randomBytes(32),()=>f.now);try{
    journal.page(f.binding,f.poll,f.page(f.poll,[{kind:'request',sequence:'1',request:f.request}]));journal.ready(f.request,f.response);
    let poll={...f.poll,cursor:journal.cursor(f.binding)};journal.page(f.binding,poll,f.page(poll,[{kind:'tombstone',sequence:'2',nativeChallengeId:f.request.nativeChallengeId,requestDigest:integrationDigest(f.request),reason:'revoked'}]));
    const revoked=db.prepare('SELECT tombstone_digest FROM integration_strong_inbox').get();journal.acknowledge(f.request,f.response,f.ack);
    poll={...f.poll,cursor:journal.cursor(f.binding)};journal.page(f.binding,poll,f.page(poll,[{kind:'tombstone',sequence:'3',nativeChallengeId:f.request.nativeChallengeId,requestDigest:integrationDigest(f.request),reason:'expired'}]));
    expect(db.prepare('SELECT state,request_data,response_data FROM integration_strong_inbox').get()).toEqual({state:'revoked',request_data:null,response_data:null});expect(db.prepare('SELECT tombstone_digest FROM integration_strong_inbox').get()).toEqual(revoked);
  }finally{db.close();}
});

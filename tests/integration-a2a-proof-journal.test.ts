import {it,expect} from 'vitest';
import Database from 'better-sqlite3';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from '../src/test-support/fs-fixtures.js';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalIntegrationA2AProofs} from '../apps/gateway/src/adapters/sqlite/personal-integration-a2a-proof.js';
import type {IntegrationActor} from '../apps/gateway/src/modules/personal/ports/integration.js';

// Actual encrypted SQLite journal; claims and Original credential admission are
// synthetic. This is not Native/Source authorization or physical UV evidence.
async function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'a2a-proof-journal-')),path=join(dir,'journal.sqlite'),phrase='PUBLIC isolated A2A nonce journal';
 let db=new Database(path),vault=new PersonalVault(db);await vault.initialize(phrase);
 const now=Date.now(),s=vault.status(),actor:IntegrationActor={scope:{tenant:'PUBLIC-tenant',actor:'PUBLIC-owner',device:'PUBLIC-device',requestId:'PUBLIC-request',observedAt:now,service:false},strongAuthAt:now,ownerBoundary:{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence}};
 const credential={id:'PUBLIC-credential',revision:1,jkt:'PUBLIC-key-thumbprint',expiresAt:now+60000};
 const claims={jti:'PUBLIC-request-jti',htm:'POST',htu:'https://gateway.invalid/v3/a2a',iat:Math.floor(now/1000),ath:'PUBLIC-token-digest'};
 const consume=(nonce?:string)=>vault.withObservedTime(time=>db.transaction(()=>new PersonalIntegrationA2AProofs(db,vault).consume(actor,credential,{...claims,...(nonce===undefined?{}:{nonce})},time)).immediate());
 return{actor,credential,claims,consume,db:()=>db,vault:()=>vault,reopen:async()=>{vault.dispose();db.close();db=new Database(path);vault=new PersonalVault(db);await vault.unlock(phrase);
  // Unlock advances the actual vault boundary. A prior owner context must fail;
  // this component fixture explicitly rebinds its synthetic actor afterwards.
  expect(()=>vault.assertOwnerWriteBoundary(actor.ownerBoundary)).toThrow();
  const current=vault.status();actor.ownerBoundary={nodeId:current.nodeId!,authorityEpoch:current.authorityEpoch,vaultGeneration:current.vaultGeneration,restrictionSequence:current.restrictionSequence};
 },close:()=>{vault.dispose();db.close();rmSync(dir,{recursive:true,force:true});}};
}
it('commits the nonce before returning a challenge and retains one-use jti across process-owner reopen',async()=>{
 const f=await fixture();try{
  const first=f.consume();expect(first.kind).toBe('nonce');if(first.kind!=='nonce')throw Error('nonce expected');
  await f.reopen();expect(f.consume()).toEqual(first);expect(f.consume(first.nonce)).toEqual({kind:'accepted'});
  await f.reopen();expect(()=>f.consume(first.nonce)).toThrow('AUTH_REVOKED');
  const stored=f.db().prepare("SELECT envelope FROM personal_objects WHERE id GLOB 'integration-a2a-proof:*'").get() as {envelope:unknown};
  expect(JSON.stringify(stored)).not.toContain(first.nonce);expect(JSON.stringify(stored)).not.toContain(f.claims.jti);
 }finally{f.close();}
});
it('rolls back consumption with the surrounding Original transaction, without losing the original nonce',async()=>{
 const f=await fixture();try{
  const first=f.consume();if(first.kind!=='nonce')throw Error('nonce expected');
  expect(()=>f.vault().withObservedTime(time=>f.db().transaction(()=>{
   expect(new PersonalIntegrationA2AProofs(f.db(),f.vault()).consume(f.actor,f.credential,{...f.claims,nonce:first.nonce},time)).toEqual({kind:'accepted'});
   throw Error('PUBLIC simulated commit failure');
  }).immediate())).toThrow('PUBLIC simulated commit failure');
  expect(f.consume(first.nonce)).toEqual({kind:'accepted'});
 }finally{f.close();}
});
it('refuses a missing Recovery anchor before a proof can be reused or a nonce replaced',async()=>{
 const f=await fixture();try{
  const first=f.consume();if(first.kind!=='nonce')throw Error('nonce expected');
  // Deliberately corrupt only this isolated fault fixture. Production keeps
  // the original immutable metadata trigger, restored byte-for-byte here.
  const trigger=f.db().prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='personal_recovery_metadata_no_delete'").get() as {sql:string};
  const before=f.db().prepare("SELECT id,revision,envelope FROM personal_objects WHERE id GLOB 'integration-a2a-proof:*'").all();
  f.db().transaction(()=>{
   f.db().exec('DROP TRIGGER personal_recovery_metadata_no_delete');
   f.db().prepare("DELETE FROM personal_recovery_metadata_events WHERE object_id GLOB 'integration-a2a-proof:*'").run();
   f.db().exec(trigger.sql);
  }).immediate();
  expect(()=>f.consume(first.nonce)).toThrow('RESTORE_QUARANTINED');
  expect(f.db().prepare("SELECT id,revision,envelope FROM personal_objects WHERE id GLOB 'integration-a2a-proof:*'").all()).toEqual(before);
 }finally{f.close();}
});

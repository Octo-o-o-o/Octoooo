import {setTimeout as delay} from 'node:timers/promises';
import Database from 'better-sqlite3';
import {expect,it} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalAuthMaintenance} from '../apps/gateway/src/adapters/sqlite/personal-auth-maintenance.js';
import {PersonalKeyRotationJournal} from '../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js';
const original='public-original-recovery-fixture',next='public-distinct-next-recovery-fixture';
const boundary=(v:PersonalVault)=>{const s=v.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
it('UPGRADE.T02.670 real retention timer pauses throughout rotation and activation resets old-root graph before new-root collection',async()=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db),gc=new PersonalAuthMaintenance(db,vault);
 try{
  await vault.initialize(original);
  const id='human-session:11111111-1111-4111-8111-111111111111';
  vault.withObservedTime(()=>db.transaction(()=>vault.writeCaseObject('unified',id,1,{id:id.slice('human-session:'.length),expiresAt:1})).immediate());
  expect(gc.step().phase).toBe('scan');
  const before=db.prepare('SELECT * FROM personal_auth_gc_state').get();
  const journal=new PersonalKeyRotationJournal(db,vault);
  let p=await journal.prepare({expected:boundary(vault),currentPhrase:original,newPhrase:next,confirmedNewPhrase:next});
  gc.start();await delay(30);expect(db.prepare('SELECT * FROM personal_auth_gc_state').get()).toEqual(before);
  while(p.phase==='prepare') {p=journal.inventoryBatch(p.jobId,p.revision,32);expect(gc.step().phase).toBe('scan');}
  while(p.phase==='rewrap'){p=await journal.rewrapBatch(p.jobId,p.revision,next,32);expect(gc.step().phase).toBe('scan');}
  while(p.objectsVerified<p.objectsStaged)p=await journal.verifyBatch(p.jobId,p.revision,next,32);
  p=await journal.stageSourceKeys(p.jobId,p.revision,next);
  p=await journal.activate(p.jobId,p.revision,next,boundary(vault));
  expect(gc.status()).toMatchObject({phase:'reset',sequence:-1,boundary:'',cursor:'',error:null});
  expect(db.prepare('SELECT seal FROM personal_auth_gc_state').get()).toEqual({seal:''});
  while(db.prepare('SELECT 1 FROM personal_key_rotation_items WHERE compacted=0 LIMIT 1').get()){p=await journal.compactBatch(p.jobId,p.revision,next,32);expect(gc.step().phase).toBe('reset');}
  while(db.prepare('SELECT 1 FROM personal_key_rotation_items WHERE source_envelope IS NOT NULL OR shadow_envelope IS NOT NULL UNION ALL SELECT 1 FROM personal_key_rotation_digests UNION ALL SELECT 1 FROM personal_key_rotation_human_tombstones UNION ALL SELECT 1 FROM personal_key_rotation_human_keys UNION ALL SELECT 1 FROM personal_key_rotation_source_epochs LIMIT 1').get())p=await journal.clearRetiredShadowBatch(p.jobId,p.revision,next,32);
  p=await journal.finish(p.jobId,p.revision,next,boundary(vault));expect(p.phase).toBe('complete');
  await delay(1050);await vault.unlock(next);
  gc.dispose();gc.start();
  for(let i=0;i<100&&gc.status().phase!=='idle';i++)await delay(10);
  expect(gc.status()).toMatchObject({phase:'idle',error:null,erased:1});
  expect(db.prepare('SELECT envelope FROM personal_objects WHERE id=?').get(id)).toEqual({envelope:''});
 }finally{gc.dispose();vault.dispose();db.close();}
});

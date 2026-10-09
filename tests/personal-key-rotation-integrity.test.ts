import {randomUUID} from 'node:crypto';
import Database from 'better-sqlite3';
import {expect,it} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {PersonalKeyRotationJournal} from '../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js';
it('UPGRADE.T02.679 changed verified identity stage cannot activate or open an immutable metadata bypass',async()=>{
 const db=new Database(':memory:'),v=new PersonalVault(db),old='PUBLIC integrity original recovery',next='PUBLIC integrity replacement recovery';const boundary=()=>{const s=v.status();return{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
 try{await v.initialize(old);const cases=new PersonalCases(db,v),c=cases.create({clientId:randomUUID(),spaceId:'unified',rawStatement:'PUBLIC integrity Case',expectations:[],hardConstraints:[]},'owner',boundary()),j=new PersonalKeyRotationJournal(db,v);let p=await j.prepare({expected:boundary(),currentPhrase:old,newPhrase:next,confirmedNewPhrase:next});while(p.phase==='prepare')p=j.inventoryBatch(p.jobId,p.revision,32);while(p.phase==='rewrap')p=await j.rewrapBatch(p.jobId,p.revision,next,32);while(p.objectsVerified<p.objectsStaged)p=await j.verifyBatch(p.jobId,p.revision,next,32);p=await j.stageSourceKeys(p.jobId,p.revision,next);
 expect(()=>db.prepare("UPDATE personal_cases SET input_digest=? WHERE id=?").run('a'.repeat(64),c.id)).toThrow();db.prepare("UPDATE personal_key_rotation_digests SET shadow_digest=? WHERE kind='case'").run('a'.repeat(64));await expect(j.activate(p.jobId,p.revision,next,boundary())).rejects.toThrow();expect(db.prepare('SELECT active_key_id FROM personal_vault').get()).toEqual({active_key_id:'vault-v1'});
 }finally{v.dispose();db.close();}
});

import {performance} from 'node:perf_hooks';
import Database from 'better-sqlite3';
import {expect,it} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalKeyRotationJournal} from '../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js';
it('UPGRADE.T02.674 real large AEAD objects honor encrypted byte budget and indexed pending work',async()=>{
 const db=new Database(':memory:'),vault=new PersonalVault(db);const original='PUBLIC large object original',next='PUBLIC large object next phrase';
 try{await vault.initialize(original);for(let i=0;i<40;i++)vault.withObservedTime(()=>db.transaction(()=>vault.writeCaseObject('unified',`PUBLIC-large-${String(i).padStart(3,'0')}`,1,{text:'A'.repeat(512*1024),id:i})).immediate());
 const journal=new PersonalKeyRotationJournal(db,vault),s=vault.status();let p=await journal.prepare({expected:{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence},currentPhrase:original,newPhrase:next,confirmedNewPhrase:next});
 const total=(condition:string)=>Number((db.prepare(`SELECT coalesce(sum(length(CAST(source_envelope AS BLOB))+coalesce(length(CAST(shadow_envelope AS BLOB)),0)),0) n FROM personal_key_rotation_items WHERE ${condition}`).get() as {n:number}).n);
 const inventoryCounts:number[]=[],verificationCounts:number[]=[];const started=performance.now();
 while(p.phase==='prepare'){const bytes=total('1'),count=p.objectsStaged;p=journal.inventoryBatch(p.jobId,p.revision,32);expect(total('1')-bytes).toBeLessThanOrEqual(8*1024*1024);inventoryCounts.push(p.objectsStaged-count);}
 expect(Math.max(...inventoryCounts)).toBeLessThan(32);
 while(p.phase==='rewrap')p=await journal.rewrapBatch(p.jobId,p.revision,next,32);
 const plan=db.prepare('EXPLAIN QUERY PLAN SELECT * FROM personal_key_rotation_items WHERE job_id=? AND verified=0 ORDER BY item_type,object_id,object_revision LIMIT 32').all(p.jobId) as Array<{detail:string}>;expect(plan.map(x=>x.detail).join(' ')).toContain('rotation_items_unverified');
 while(p.objectsVerified<p.objectsStaged){const bytes=total('verified=1'),count=p.objectsVerified;p=await journal.verifyBatch(p.jobId,p.revision,next,32);expect(total('verified=1')-bytes).toBeLessThanOrEqual(8*1024*1024);verificationCounts.push(p.objectsVerified-count);}
 expect(Math.max(...verificationCounts)).toBeLessThan(32);expect(p.objectsVerified).toBe(41);
 console.info('ROTATION_REAL_BYTE_BATCH',JSON.stringify({objects:p.objectsVerified,clearBytes:40*512*1024,inventoryCounts,verificationCounts,elapsedMs:performance.now()-started,rssObserved:process.memoryUsage().rss,notPeak:true}));
 }finally{vault.dispose();db.close();}
},60000);

import {readFileSync,writeFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {PersonalAttachments} from "../../apps/gateway/src/adapters/sqlite/personal-attachments.js";
import {randomUUID} from "node:crypto";
import {PersonalCases} from "../../apps/gateway/src/adapters/sqlite/personal-cases.js";
import Database from 'better-sqlite3';
import {setTimeout as delay} from 'node:timers/promises';
import {PersonalVault} from '../../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalKeyRotationJournal} from '../../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js';
const original='PUBLIC killed process original',next='PUBLIC killed process replacement';
const [mode,file]=process.argv.slice(2);if(!file||!['checkpoint','resume','repair-checkpoint','repair-resume'].includes(mode!))throw new Error('Invalid public fixture invocation');
const db=new Database(file),vault=new PersonalVault(db),journal=new PersonalKeyRotationJournal(db,vault);
const boundary=()=>{const s=vault.status();return{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
if(mode!.startsWith('repair-')){
 const root=join(dirname(file),'attachments'),attachments=new PersonalAttachments(db,vault,root),bytes=Buffer.alloc(1024*1024+91,81);
 if(mode==='repair-checkpoint'){
  await vault.initialize(original);const upload=attachments.prepareUpload({spaceId:'unified',fileName:'PUBLIC killed repair.txt',mimeType:'text/plain',byteLength:bytes.length,uploadId:'killed-repair'});async function* source(){yield bytes;}await attachments.upload('unified',upload.id,1,source());
  let p=await journal.prepare({expected:boundary(),currentPhrase:original,newPhrase:next,confirmedNewPhrase:next});while(!p.readyToActivate)p=await journal.advance(p.jobId,p.revision,next,boundary(),root);p=await journal.activate(p.jobId,p.revision,next,boundary());while(db.prepare('SELECT 1 FROM personal_key_rotation_items WHERE compacted=0').get())p=await journal.compactBatch(p.jobId,p.revision,next);
  const blob=(db.prepare('SELECT blob_id FROM personal_attachments WHERE id=?').get(upload.id) as {blob_id:string}).blob_id,path=join(root,blob,'0.chunk'),bad=readFileSync(path);bad[bad.length-1]=bad[bad.length-1]!^1;writeFileSync(path,bad);
  p=await journal.beginRepair(p.jobId,p.revision,next,boundary());db.exec("CREATE TRIGGER public_repair_crash BEFORE UPDATE ON personal_key_rotation_repair_files BEGIN SELECT RAISE(ABORT,'PUBLIC repair fault'); END");let failed=false;try{await journal.advance(p.jobId,p.revision,next,boundary(),root);}catch{failed=true;}if(!failed)throw new Error('Expected real checkpoint fault');db.exec('DROP TRIGGER public_repair_crash');
  const repair=db.prepare('SELECT new_blob_id FROM personal_key_rotation_repairs').get() as {new_blob_id:string};if(!readFileSync(join(root,repair.new_blob_id,'0.chunk')).length)throw new Error('No durable frame before kill');
  process.send?.({kind:'durable-repair',pid:process.pid,revision:p.revision,phase:p.phase});await new Promise(()=>setInterval(()=>{},1000));
 }else{try{let p=journal.status();if(!p?.repairActive)throw new Error('No durable repair to resume');for(let count=0;!p.readyToFinish;count++){if(count>100)throw new Error('Repair bounded progress failed');p=await journal.advance(p.jobId,p.revision,next,boundary(),root);}p=await journal.finish(p.jobId,p.revision,next,boundary());await vault.unlock(next);
  const attachment=db.prepare('SELECT id FROM personal_attachments LIMIT 1').get() as {id:string},received:Buffer[]=[];for await(const chunk of attachments.download('unified',attachment.id,1).body)received.push(chunk);if(!Buffer.concat(received).equals(bytes))throw new Error('Killed repair download mismatch');process.send?.({kind:'resumed-repair',pid:process.pid,phase:p.phase});
 }finally{await attachments.dispose();vault.dispose();db.close();process.disconnect?.();}}
}else if(mode==='checkpoint'){
 await vault.initialize(original);new PersonalCases(db,vault).create({clientId:randomUUID(),spaceId:'unified',rawStatement:'PUBLIC process killed Case',expectations:[],hardConstraints:[]},'owner',boundary());vault.saveRecord({spaceId:'unified',kind:'fact',semanticKey:'PUBLIC process kill',text:'PUBLIC process kill retained text',purposes:['delivery'],validUntil:null,caseId:null,source:{namespace:'process-kill',eventId:'one',revision:1,actor:'owner',derivedFrom:[]}});
 let p=await journal.prepare({expected:boundary(),currentPhrase:original,newPhrase:next,confirmedNewPhrase:next});while(p.phase==='prepare')p=journal.inventoryBatch(p.jobId,p.revision,32);
 while(p.phase==='rewrap')p=await journal.rewrapBatch(p.jobId,p.revision,next,32);while(p.objectsVerified<p.objectsStaged)p=await journal.verifyBatch(p.jobId,p.revision,next,32);p=await journal.stageSourceKeys(p.jobId,p.revision,next);
 process.send?.({kind:'durable-shadow',pid:process.pid,revision:p.revision,phase:p.phase});
 // Deliberately keep DB and keys lifecycle open: parent kills this exact owned child.
 await new Promise(()=>setInterval(()=>{},1000));
}else{
 try{let p=journal.status();if(!p||p.phase!=='verify')throw new Error('Expected durable independently verified identity migration');
 while(p.phase==='rewrap')p=await journal.rewrapBatch(p.jobId,p.revision,next,32);
 while(p.objectsVerified<p.objectsStaged)p=await journal.verifyBatch(p.jobId,p.revision,next,32);
 p=await journal.activate(p.jobId,p.revision,next,boundary());
 while(db.prepare('SELECT 1 FROM personal_key_rotation_items WHERE compacted=0 LIMIT 1').get())p=await journal.compactBatch(p.jobId,p.revision,next,32);
 while(db.prepare('SELECT 1 FROM personal_key_rotation_items WHERE source_envelope IS NOT NULL OR shadow_envelope IS NOT NULL UNION ALL SELECT 1 FROM personal_key_rotation_digests UNION ALL SELECT 1 FROM personal_key_rotation_human_tombstones UNION ALL SELECT 1 FROM personal_key_rotation_human_keys UNION ALL SELECT 1 FROM personal_key_rotation_source_epochs LIMIT 1').get())p=await journal.clearRetiredShadowBatch(p.jobId,p.revision,next,32);
 p=await journal.finish(p.jobId,p.revision,next,boundary());await delay(1050);await vault.unlock(next);
 const row=db.prepare("SELECT id FROM personal_objects WHERE kind='record'").get() as {id:string};if(vault.recordVersion('unified',row.id,1).record.text!=='PUBLIC process kill retained text')throw new Error('Resumed plaintext mismatch');
 const c=db.prepare('SELECT id FROM personal_cases LIMIT 1').get() as {id:string};new PersonalCases(db,vault).create({clientId:c.id,spaceId:'unified',rawStatement:'PUBLIC process killed Case',expectations:[],hardConstraints:[]},'owner',boundary());
 process.send?.({kind:'resumed',pid:process.pid,phase:p.phase});
 }finally{vault.dispose();db.close();process.disconnect?.();}
}

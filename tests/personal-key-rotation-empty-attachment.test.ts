import Database from 'better-sqlite3';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalAttachments} from '../apps/gateway/src/adapters/sqlite/personal-attachments.js';
import {PersonalKeyRotationJournal} from '../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js';
it('UPGRADE.T02.687 real zero-byte attachment retirement proves original AEAD mapping rather than inferring emptiness from missing file rows',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'anyvia-rotation-empty-')),root=join(dir,'attachments'),db=new Database(':memory:');let now=1900000000000;const v=new PersonalVault(db,()=>now),files=new PersonalAttachments(db,v,root),original='PUBLIC empty original recovery',next='PUBLIC empty replacement recovery',boundary=()=>{const s=v.status();return{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
 try{await v.initialize(original);const upload=files.prepareUpload({spaceId:'unified',fileName:'PUBLIC empty.txt',mimeType:'text/plain',byteLength:0,uploadId:'PUBLIC-empty-rotation'});await files.upload('unified',upload.id,1,(async function*(){yield Buffer.alloc(0);})());const j=new PersonalKeyRotationJournal(db,v);let p=await j.prepare({expected:boundary(),currentPhrase:original,newPhrase:next,confirmedNewPhrase:next});while(!p.readyToActivate)p=await j.advance(p.jobId,p.revision,next,boundary(),root);expect(db.prepare('SELECT count(*) n FROM personal_key_rotation_files').get()).toEqual({n:0});const mapping=db.prepare('SELECT old_blob_id,new_blob_id FROM personal_key_rotation_items WHERE object_id=?').get(upload.id) as {old_blob_id:string;new_blob_id:string};expect(mapping.old_blob_id).toBeTruthy();expect(mapping.old_blob_id).not.toBe(mapping.new_blob_id);p=await j.activate(p.jobId,p.revision,next,boundary());while(!p.readyToFinish)p=await j.advance(p.jobId,p.revision,next,boundary(),root);await j.finish(p.jobId,p.revision,next,boundary());now+=2000;await v.unlock(next);const chunks:Buffer[]=[];for await(const chunk of files.download('unified',upload.id,1).body)chunks.push(chunk);expect(Buffer.concat(chunks)).toHaveLength(0);
 }finally{await files.dispose();v.dispose();db.close();rmSync(dir,{recursive:true,force:true});}
});

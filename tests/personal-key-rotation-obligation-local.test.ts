import Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalCases} from '../apps/gateway/src/adapters/sqlite/personal-cases.js';
import {PersonalLocalUnlock} from '../apps/gateway/src/adapters/sqlite/personal-local-unlock.js';
import {PersonalKeyRotationJournal} from '../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js';
const original='PUBLIC rotation original obligation phrase',next='PUBLIC rotation independent new phrase';
const boundary=(v:PersonalVault)=>{const s=v.status();return{nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
async function complete(j:PersonalKeyRotationJournal,v:PersonalVault,p:ReturnType<PersonalKeyRotationJournal['status']>,root:string){if(!p)throw new Error('missing job');while(!p.readyToActivate)p=await j.advance(p.jobId,p.revision,next,boundary(v),root);p=await j.activate(p.jobId,p.revision,next,boundary(v));while(!p.readyToFinish)p=await j.advance(p.jobId,p.revision,next,boundary(v),root);return j.finish(p.jobId,p.revision,next,boundary(v));}
it('UPGRADE.T02.682 original obligation ACK input stays idempotent after later explicit defer and root replacement',async()=>{
 const db=new Database(':memory:');let now=1900000000000;const v=new PersonalVault(db,()=>now);
 try{await v.initialize(original);const cases=new PersonalCases(db,v),c=cases.create({clientId:randomUUID(),spaceId:'unified',rawStatement:'PUBLIC responsibility',expectations:[],hardConstraints:[]},'owner',boundary(v)),obligations=cases.obligations(),input={clientId:randomUUID(),caseId:c.id,caseRevision:c.revision,spaceId:'unified',kind:'promise' as const,statement:'PUBLIC original promise',sourceText:'PUBLIC exact original source',responsible:{kind:'external' as const,label:'PUBLIC Agent'},dueAt:now+1000},o=obligations.create(input,'owner',boundary(v));
 const amended=obligations.change('unified',c.id,o.id,1,{kind:'defer',reason:'PUBLIC explicit delay',dueAt:now+5000},'owner',boundary(v));const before=obligations.create(input,'owner',boundary(v));
 const j=new PersonalKeyRotationJournal(db,v),p=await j.prepare({expected:boundary(v),currentPhrase:original,newPhrase:next,confirmedNewPhrase:next});await complete(j,v,p,'.');now+=2000;await v.unlock(next);
 expect(obligations.create(input,'owner',boundary(v))).toEqual(before);expect(obligations.get('unified',c.id,o.id)).toEqual(amended);expect(()=>obligations.create({...input,sourceText:'PUBLIC changed source'},'owner',boundary(v))).toThrow();
 }finally{v.dispose();db.close();}
});
it.skipIf(process.platform!=='win32')('UPGRADE.T02.683 real Windows DPAPI registration is disabled by rotation and explicitly reenabled only for the new root',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'anyvia-rotation-dpapi-')),db=new Database(join(dir,'node.sqlite'));let now=1900000000000;const v=new PersonalVault(db,()=>now),local=new PersonalLocalUnlock(db,v,join(dir,'local'),true);
 try{await v.initialize(original);local.enable(0,v.status().vaultGeneration,v.status().nodeId!);expect(local.status().enabled).toBe(true);const j=new PersonalKeyRotationJournal(db,v),p=await j.prepare({expected:boundary(v),currentPhrase:original,newPhrase:next,confirmedNewPhrase:next});expect(local.status()).toMatchObject({enabled:false,materialRetained:true,retentionState:'retained'});expect(()=>local.use(local.status().revision,v.status().vaultGeneration,v.status().nodeId!)).toThrow();
 await complete(j,v,p,dir);now+=2000;await expect(v.unlock(original)).rejects.toThrow();now+=2000;await v.unlock(next);local.enable(local.status().revision,v.status().vaultGeneration,v.status().nodeId!);v.lock();now+=2000;local.use(local.status().revision,v.status().vaultGeneration,v.status().nodeId!);expect(v.status().state).toBe('unlocked');expect(local.status().enabled).toBe(true);
 }finally{v.dispose();db.close();rmSync(dir,{recursive:true,force:true});}
});

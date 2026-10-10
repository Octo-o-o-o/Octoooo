import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {rmSync} from 'node:fs';
import Database from 'better-sqlite3';
import {it,expect} from 'vitest';
import {mkdtempSync} from '../apps/gateway/src/windows-private-fs.js';
import {UpgradeMaintenanceJournal} from '../apps/gateway/src/upgrade-maintenance-journal.js';
import {pendingManagedUpgrade} from '../apps/gateway/src/upgrade-maintenance-status.js';
function fixture(){
 const home=mkdtempSync(join(tmpdir(),'anyvia-upgrade-audit-head-'));
 const journal=new UpgradeMaintenanceJournal(home);
 const identity={sourceDatabase:join(home,'source.sqlite'),candidateDatabase:join(home,'candidate.sqlite'),sourceRuntime:join(home,'old'),targetRuntime:join(home,'new'),sourceManifest:'a'.repeat(64),targetManifest:'b'.repeat(64),sourceSnapshotHash:'c'.repeat(64)};
 return{home,journal,identity,mutate(body:(db:Database.Database)=>void){const db=new Database(journal.path);try{body(db);}finally{db.close();}},close(){journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}};
}
it('UPGRADE.T11.420 corrupted terminal preparation index cannot hide pending maintenance',()=>{
 const f=fixture();try{const p=f.journal.reservePreparation({activeDatabase:f.identity.sourceDatabase,sourceRuntime:f.identity.sourceRuntime,targetRuntime:f.identity.targetRuntime,sourceManifest:f.identity.sourceManifest,targetManifest:f.identity.targetManifest,sourceEnv:join(f.home,'gateway.env'),sourceEnvHash:'d'.repeat(64),sourceOwnerDigest:'e'.repeat(64)});
  f.mutate(db=>db.prepare("UPDATE upgrade_preparations SET stage='adopted' WHERE id=?").run(p.id));
  expect(()=>pendingManagedUpgrade(f.home)).toThrow('identity damaged');
 }finally{f.close();}
});
it('UPGRADE.T11.421 corrupted terminal operation index cannot hide pending maintenance or admit a new operation',()=>{
 const f=fixture();try{const p=f.journal.begin(f.identity);f.mutate(db=>db.prepare("UPDATE upgrade_operations SET phase='rolled_back' WHERE id=?").run(p.id));
  expect(()=>pendingManagedUpgrade(f.home)).toThrow('identity damaged');expect(()=>f.journal.begin(f.identity)).toThrow('identity damaged');
 }finally{f.close();}
});
it('UPGRADE.T11.422 previous valid row and matching old event cannot roll back the current audit head',()=>{
 const f=fixture();try{const p=f.journal.begin(f.identity);f.journal.migrating(p.id,p.revision);f.mutate(db=>db.prepare('UPDATE upgrade_operations SET revision=?,phase=?,body=? WHERE id=?').run(p.revision,p.phase,JSON.stringify(p),p.id));
  expect(()=>f.journal.get(p.id)).toThrow('audit head damaged');expect(()=>pendingManagedUpgrade(f.home)).toThrow('audit head damaged');
 }finally{f.close();}
});
it('UPGRADE.T11.423 missing terminal fact does not turn orphaned audit history into idle',()=>{
 const f=fixture();try{const p=f.journal.begin(f.identity);f.journal.decideStoppedRollback(p.id,p.revision,'unchanged');expect(pendingManagedUpgrade(f.home)).toBeNull();f.mutate(db=>db.prepare('DELETE FROM upgrade_operations WHERE id=?').run(p.id));expect(()=>pendingManagedUpgrade(f.home)).toThrow('orphaned history');
 }finally{f.close();}
});

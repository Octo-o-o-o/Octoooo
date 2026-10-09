import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {rmSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {expect,it} from 'vitest';
import {mkdtempSync} from '../apps/gateway/src/windows-private-fs.js';
import {writePrivateFileExclusive} from '../apps/gateway/src/private-fs.js';
import {Store} from '../apps/gateway/src/store.js';
import {PersonalVault} from '../apps/gateway/src/adapters/sqlite/personal-vault.js';
import {PersonalConnections} from '../apps/gateway/src/adapters/sqlite/personal-connections.js';
import {PersonalKeyRotationJournal} from '../apps/gateway/src/adapters/sqlite/personal-key-rotation-journal.js';
import {createBackup,prepareRestore,verifyBackup} from '../apps/gateway/src/backup.js';
import type {ConnectionRuntimePort} from '../apps/gateway/src/modules/shared/connection-types.js';

it('UPGRADE.T06.160 actual rotated backup preserves connection history but never revives provider authority',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'anyvia-connections-recovery-'));
 const path=join(directory,'state.sqlite'),store=new Store(path),vault=new PersonalVault(store.database);
 let runtimeCalls=0;
 const runtime:ConnectionRuntimePort={profile:()=>({id:'codex-owned-stdio-local',provider:'codex',hostId:'PUBLIC synthetic host',mode:'local_personal',experimental:true,binaryVersion:'synthetic',binarySHA256:'a'.repeat(64),schemaDigest:'b'.repeat(64)}),stop:async()=>{},observe:()=>({state:'stopped',credentials:'ephemeral'}),diagnose:async()=>{runtimeCalls++;throw Error('No external account in backup fixture');}};
 const service=new PersonalConnections(store.database,vault,runtime),original='PUBLIC connection original recovery',next='PUBLIC connection rotated recovery';
 const boundary=(v:PersonalVault)=>{const s=v.status();return {nodeId:s.nodeId!,vaultGeneration:s.vaultGeneration,authorityEpoch:s.authorityEpoch,restrictionSequence:s.restrictionSequence};};
 const env={DOTENV_CONFIG_PATH:join(directory,'.env'),OCTO_DB_PATH:path,OCTO_EVENT_LOG:join(directory,'events.jsonl'),OCTO_BACKUP_DIR:join(directory,'backups')};
 writePrivateFileExclusive(env.DOTENV_CONFIG_PATH,'\n');writePrivateFileExclusive(env.OCTO_EVENT_LOG,'');
 try{
  await vault.initialize(original);const c=service.create({clientId:randomUUID(),spaceId:'unified',profileId:'codex-owned-stdio-local',label:'PUBLIC first connection'},boundary(vault));
  service.change('unified',c.id,1,'rename',boundary(vault),'PUBLIC second connection');
  const journal=new PersonalKeyRotationJournal(store.database,vault);
  let job=await journal.prepare({expected:boundary(vault),currentPhrase:original,newPhrase:next,confirmedNewPhrase:next});
  while(!job.readyToActivate)job=await journal.advance(job.jobId,job.revision,next,boundary(vault),path+'.attachments');
  job=await journal.activate(job.jobId,job.revision,next,boundary(vault));
  while(!job.readyToFinish)job=await journal.advance(job.jobId,job.revision,next,boundary(vault),path+'.attachments');
  await journal.finish(job.jobId,job.revision,next,boundary(vault));
  expect(vault.status().state).toBe('locked');
  await expect(vault.unlock(original)).rejects.toThrow();
  await new Promise(resolve=>setTimeout(resolve,1100));await vault.unlock(next);
  expect(service.history('unified',c.id,boundary(vault)).versions.map(v=>v.connection.label)).toEqual(['PUBLIC second connection','PUBLIC first connection']);
  const archive=await createBackup(env,process.cwd());expect(verifyBackup(archive.backup).status).toBe('verified');
  const target=join(directory,'restored');expect(prepareRestore(archive.backup,target).status).toBe('prepared');
  const restored=new Store(join(target,'octoooo.sqlite')),rv=new PersonalVault(restored.database),rs=new PersonalConnections(restored.database,rv,runtime);
  try{
   expect(rv.status()).toMatchObject({state:'locked',restoreQuarantined:true});await rv.unlock(next);
   const result=rs.list('unified');expect(result.connections).toHaveLength(1);expect(result.connections[0]).toMatchObject({quarantined:true,runtime:{state:'stopped'},connection:{id:c.id,label:'PUBLIC second connection'}});
   expect(rs.history('unified',c.id,boundary(rv)).versions.map(v=>v.connection.label)).toEqual(['PUBLIC second connection','PUBLIC first connection']);
   await expect(rs.diagnose('unified',c.id,2,boundary(rv))).rejects.toThrow('隔离');
   expect(()=>rs.change('unified',c.id,2,'readd',boundary(rv))).toThrow('隔离');expect(runtimeCalls).toBe(0);
  }finally{rs.dispose();rv.dispose();restored.close();}
 }finally{service.dispose();vault.dispose();store.close();rmSync(directory,{recursive:true,force:true});}
},60000);

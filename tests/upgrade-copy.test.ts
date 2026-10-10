import {randomUUID} from "node:crypto";
import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {writePrivateFileExclusive,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {Store} from "../apps/gateway/src/store.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalAttachments} from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";
import {createBackup,prepareUpgradeCopy,prepareRestore} from "../apps/gateway/src/backup.js";
import {installUpgradeWriteWatermark} from "../apps/gateway/src/upgrade-write-watermark.js";
import {assertUpgradeGatewayStart} from "../apps/gateway/src/upgrade-start-guard.js";
it("UPGRADE.T11.383 actual upgrade copy keeps exact encrypted database and independent attachment frames, without recovery quarantine",async()=>{
 const root=mkdtempSync(join(tmpdir(),"anyvia-upgrade-copy-"));if(!resolve(root).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const path=join(root,"source.sqlite"),store=new Store(path),vault=new PersonalVault(store.database),files=new PersonalAttachments(store.database,vault,path+".attachments");
 const phrase="PUBLIC upgrade original recovery phrase",bytes=Buffer.from("PUBLIC exact authenticated upgrade attachment");
 writePrivateFileExclusive(join(root,".env"),"\n");writePrivateFileExclusive(join(root,"events.jsonl"),"");
 try{
  await vault.initialize(phrase);const pending=files.prepareUpload({spaceId:"unified",fileName:"PUBLIC.txt",mimeType:"text/plain",byteLength:bytes.length,uploadId:randomUUID()});
  const ready=await files.upload("unified",pending.id,1,(async function*(){yield bytes;})());
  const backup=await createBackup({DOTENV_CONFIG_PATH:join(root,".env"),OCTO_DB_PATH:path,OCTO_EVENT_LOG:join(root,"events.jsonl"),OCTO_BACKUP_DIR:join(root,"snapshots")},process.cwd());
  const expected=hashRegularFileNoFollow(join(backup.backup,"octoooo.sqlite")).sha256,destination=join(root,"candidate"),copy=prepareUpgradeCopy(backup.backup,destination);
  expect(copy.databaseSha256).toBe(expected);expect(hashRegularFileNoFollow(join(backup.backup,"octoooo.sqlite")).sha256).toBe(expected);
  expect(()=>prepareUpgradeCopy(backup.backup,destination)).toThrow("尚不存在");
  const candidatePath=join(destination,"octoooo.sqlite"),nextStore=new Store(candidatePath),nextVault=new PersonalVault(nextStore.database),nextFiles=new PersonalAttachments(nextStore.database,nextVault,candidatePath+".attachments");
  try{expect(nextVault.status().restoreQuarantined).toBe(false);await nextVault.unlock(phrase);const chunks:Buffer[]=[];for await(const chunk of nextFiles.download("unified",ready.id,ready.revision).body)chunks.push(Buffer.from(chunk));expect(Buffer.concat(chunks)).toEqual(bytes);}
  finally{await nextFiles.dispose();nextVault.dispose();nextStore.close();}
 }finally{await files.dispose();vault.dispose();store.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);
it("UPGRADE.T11.386 real backup restoration detaches copied upgrade runtime marker inside domain quarantine",async()=>{
 const root=mkdtempSync(join(tmpdir(),"anyvia-upgrade-restored-marker-"));if(!resolve(root).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const path=join(root,"source.sqlite"),store=new Store(path),vault=new PersonalVault(store.database),phrase="PUBLIC upgrade marker restoration recovery phrase";
 writePrivateFileExclusive(join(root,".env"),"\n");writePrivateFileExclusive(join(root,"events.jsonl"),"");
 try{await vault.initialize(phrase);installUpgradeWriteWatermark(store.database,randomUUID());
  const backup=await createBackup({DOTENV_CONFIG_PATH:join(root,".env"),OCTO_DB_PATH:path,OCTO_EVENT_LOG:join(root,"events.jsonl"),OCTO_BACKUP_DIR:join(root,"snapshots")},process.cwd());
  const destination=join(root,"restored");prepareRestore(backup.backup,destination);const copied=join(destination,"octoooo.sqlite");
  expect(()=>assertUpgradeGatewayStart(copied)).not.toThrow();
  const next=new Store(copied),nextVault=new PersonalVault(next.database);try{expect(nextVault.status().restoreQuarantined).toBe(true);await nextVault.unlock(phrase);expect(nextVault.status().state).toBe("unlocked");expect(nextVault.status().restoreQuarantined).toBe(true);}finally{nextVault.dispose();next.close();}
  expect(store.database.prepare("SELECT 1 FROM sqlite_schema WHERE name='anyvia_upgrade_write_watermark'").get()).toBeDefined();
 }finally{vault.dispose();store.close();rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);

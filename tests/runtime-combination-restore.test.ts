import {createHash} from "node:crypto";
import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateDirectory,writePrivateFileExclusive,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {Store} from "../apps/gateway/src/store.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {loadConfig} from "../apps/gateway/src/config.js";
import {createBackup} from "../apps/gateway/src/backup.js";
import {PreparedRestoreController} from "../apps/gateway/src/prepared-restore-controller.js";
import {RestoreMaintenanceJournal,type RestoreOperation} from "../apps/gateway/src/restore-maintenance-journal.js";
import {RuntimeCombinationJournal} from "../apps/gateway/src/runtime-combination-journal.js";
import {importLegacyRuntimeCombination} from "../apps/gateway/src/runtime-combination-legacy.js";
import {resolveImportedBootstrapCombination} from "../apps/gateway/src/runtime-combination-resolver.js";
import {stageRestoredRuntimeCombination,commitRestoredRuntimeCombination,rollbackRestoredRuntimeCombination,pendingRestoreCombinationPublication} from "../apps/gateway/src/runtime-combination-restore.js";
import {restoreMaintenanceCommand} from "../apps/gateway/src/restore-maintenance-cli.js";
import {stageConfigurationRuntimeCombination,commitConfigurationRuntimeCombination} from "../apps/gateway/src/runtime-combination-configuration.js";
it("UPGRADE.T11.405 real restored copy remains blocked across failed combination commit and resumes original linked intent",async()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-restored-combination-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const dbPath=join(home,"original.sqlite"),envPath=join(home,"gateway.env"),events=join(home,"events.jsonl"),owner="PUBLIC-restore-combination-owner",sourceRoot=join(home,"public-runtime");
 ensurePrivateDirectory(sourceRoot);writePrivateFileExclusive(join(sourceRoot,"PUBLIC.txt"),"PUBLIC non-executable runtime inventory fixture");writePrivateFileExclusive(join(sourceRoot,"manifest.json"),JSON.stringify({node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules,files:{"PUBLIC.txt":hashRegularFileNoFollow(join(sourceRoot,"PUBLIC.txt")).sha256}}));
 const source={root:sourceRoot,manifestSha256:hashRegularFileNoFollow(join(sourceRoot,"manifest.json")).sha256};
 const env={OCTO_DB_PATH:dbPath,OCTO_EVENT_LOG:events,OCTO_DEVICES_PATH:join(process.cwd(),"devices.yaml"),OCTO_OWNER_TOKEN:owner,OCTO_SOURCE_TOKEN:"PUBLIC-restore-combination-source",OCTO_HOST:"127.0.0.1",OCTO_PORT:"8787",OCTO_SESSION_SCAN:"false"};
 writePrivateFileExclusive(envPath,Object.entries(env).map(([k,v])=>`${k}=${v.replaceAll("\\","/")}`).join("\n")+"\n");writePrivateFileExclusive(events,"");
 const store=new Store(dbPath),vault=new PersonalVault(store.database);let originalClosed=false;
 try{
  await vault.initialize("PUBLIC restore combination recovery phrase");
  const backup=await createBackup({...env,DOTENV_CONFIG_PATH:envPath,OCTO_BACKUP_DIR:join(home,"backups")},process.cwd());vault.dispose();store.close();originalClosed=true;
  const sourceHash=hashRegularFileNoFollow(dbPath).sha256,initial=importLegacyRuntimeCombination(home,source.root,source.manifestSha256);
  const controller=new PreparedRestoreController(home,loadConfig(env,home,{envFile:envPath}),createHash("sha256").update(owner).digest("hex"));let operation:RestoreOperation;
  try{const begun=controller.journal.begin({backupDirectory:backup.backup,expectedInstance:createHash("sha256").update(owner).digest("hex"),originalProcessId:process.pid,originalExitObserved:true});operation=controller.prepare(backup.backup,{id:begun.id,revision:begun.revision});}finally{controller.close();}
  // The source Store was actually closed. This is an in-process service fixture,
  // not proof of native owned child-handle exit or signed runtime execution.
  const intent=stageRestoredRuntimeCombination(home,operation.id,operation.revision,initial.id,source);
  let combinations=new RuntimeCombinationJournal(home);try{expect(()=>combinations.selectedForVerification()).toThrow("pending");}finally{combinations.close();}
  const fault=new Database(join(home,"runtime-selection.sqlite"));try{
   fault.exec("CREATE TRIGGER deny_final_selection BEFORE INSERT ON selection_events WHEN NEW.phase='committed' BEGIN SELECT RAISE(ABORT,'PUBLIC final pointer audit failure'); END");
   expect(()=>commitRestoredRuntimeCombination(home,intent.id,intent.revision,source)).toThrow("PUBLIC final pointer audit failure");
   const journal=new RestoreMaintenanceJournal(home);try{expect(journal.get(operation.id).phase).toBe("selected");expect(journal.selectionLink(operation.id).intentId).toBe(intent.id);}finally{journal.close();}
   combinations=new RuntimeCombinationJournal(home);try{expect(combinations.current()?.id).toBe(initial.id);expect(()=>combinations.selectedForVerification()).toThrow("pending");}finally{combinations.close();}
   fault.exec("DROP TRIGGER deny_final_selection");
  }finally{fault.close();}
  const committed=commitRestoredRuntimeCombination(home,intent.id,intent.revision,source);expect(committed.id).toBe(intent.id);expect(committed.combination.env.path).toBe(operation.candidateEnv);expect(hashRegularFileNoFollow(dbPath).sha256).toBe(sourceHash);
  expect(()=>resolveImportedBootstrapCombination(home,source.root,source.manifestSha256)).toThrow("has not been verified");
  const journal=new RestoreMaintenanceJournal(home);try{const selected=journal.get(operation.id);expect(selected.phase).toBe("selected");expect(()=>journal.selectedEnv()).toThrow("尚未完成");journal.started(selected.id,selected.revision);}finally{journal.close();}
  expect(()=>resolveImportedBootstrapCombination(home,source.root,source.manifestSha256)).toThrow("original operation");
  expect(()=>resolveImportedBootstrapCombination(home,source.root,source.manifestSha256,undefined,initial.combination.origin.operationId)).toThrow("original operation");
  const metadata=resolveImportedBootstrapCombination(home,source.root,source.manifestSha256,undefined,operation.id);expect(metadata?.envFile).toBe(operation.candidateEnv);expect(metadata?.targetExecutionAuthorized).toBe(false);
 }finally{if(!originalClosed){vault.dispose();store.close();}rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);

it("UPGRADE.T11.414 installer restore orchestration keeps the complete selection after immutable settings and shared-lease preparation",async()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-cli-combination-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const dbPath=join(home,"original.sqlite"),envPath=join(home,"gateway.env"),events=join(home,"events.jsonl"),owner="PUBLIC-restore-cli-combination-owner",sourceRoot=join(home,"public-runtime");
 ensurePrivateDirectory(sourceRoot);writePrivateFileExclusive(join(sourceRoot,"PUBLIC.txt"),"PUBLIC non-executable runtime inventory fixture");writePrivateFileExclusive(join(sourceRoot,"manifest.json"),JSON.stringify({node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules,files:{"PUBLIC.txt":hashRegularFileNoFollow(join(sourceRoot,"PUBLIC.txt")).sha256}}));
 const source={root:sourceRoot,manifestSha256:hashRegularFileNoFollow(join(sourceRoot,"manifest.json")).sha256};
 const env={OCTO_DB_PATH:dbPath,OCTO_EVENT_LOG:events,OCTO_DEVICES_PATH:join(process.cwd(),"devices.yaml"),OCTO_OWNER_TOKEN:owner,OCTO_SOURCE_TOKEN:"PUBLIC-restore-cli-combination-source",OCTO_HOST:"127.0.0.1",OCTO_PORT:"8787",OCTO_SESSION_SCAN:"false"};
 const content=Object.entries(env).map(([k,v])=>`${k}=${v.replaceAll("\\","/")}`).join("\n")+"\n";writePrivateFileExclusive(envPath,content);writePrivateFileExclusive(events,"");
 const store=new Store(dbPath),vault=new PersonalVault(store.database);let originalClosed=false;
 try{
  await vault.initialize("PUBLIC CLI combination recovery phrase");const backup=await createBackup({...env,DOTENV_CONFIG_PATH:envPath,OCTO_BACKUP_DIR:join(home,"backups")},process.cwd());vault.dispose();store.close();originalClosed=true;
  const sourceHash=hashRegularFileNoFollow(dbPath).sha256,initial=importLegacyRuntimeCombination(home,source.root,source.manifestSha256);
  const settings=stageConfigurationRuntimeCombination(home,initial.id,content.replace("OCTO_PORT=8787","OCTO_PORT=8788"),source);commitConfigurationRuntimeCombination(home,settings.id,settings.revision,source);
  // Actual Store stopped; this process PID is only the internal service fixture,
  // not a substitute for native owned child exit or real Gateway health.
  const begun=await restoreMaintenanceCommand("restore-begin",home,process.cwd(),{backupDirectory:backup.backup,expectedInstance:createHash("sha256").update(owner).digest("hex"),originalProcessId:process.pid,originalExitObserved:true},source) as {id:string;revision:number;phase:string};
  const started=await restoreMaintenanceCommand("restore-prepare",home,process.cwd(),{id:begun.id,revision:begun.revision},source) as {id:string;revision:number;phase:string};expect(started.phase).toBe("started");
  expect(()=>resolveImportedBootstrapCombination(home,source.root,source.manifestSha256)).toThrow("original operation");
  const selected=resolveImportedBootstrapCombination(home,source.root,source.manifestSha256,undefined,started.id);expect(selected?.targetExecutionAuthorized).toBe(false);
  const journal=new RestoreMaintenanceJournal(home);try{const op=journal.get(started.id);expect(op.previousEnv).toBe(settings.combination.env.path);expect(selected?.envFile).toBe(op.candidateEnv);}finally{journal.close();}
  expect(hashRegularFileNoFollow(dbPath).sha256).toBe(sourceHash);
 }finally{if(!originalClosed){vault.dispose();store.close();}rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);

it.each([
 ["415","pending"],["416","committed"],["417","started"],
] as const)("UPGRADE.T11.%s explicit rollback preserves old data and resumes only its durable intent (%s)",async(_id,phase)=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-restored-combination-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const dbPath=join(home,"original.sqlite"),envPath=join(home,"gateway.env"),events=join(home,"events.jsonl"),owner="PUBLIC-restore-combination-owner",sourceRoot=join(home,"public-runtime");
 ensurePrivateDirectory(sourceRoot);writePrivateFileExclusive(join(sourceRoot,"PUBLIC.txt"),"PUBLIC non-executable runtime inventory fixture");writePrivateFileExclusive(join(sourceRoot,"manifest.json"),JSON.stringify({node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules,files:{"PUBLIC.txt":hashRegularFileNoFollow(join(sourceRoot,"PUBLIC.txt")).sha256}}));
 const source={root:sourceRoot,manifestSha256:hashRegularFileNoFollow(join(sourceRoot,"manifest.json")).sha256};
 const env={OCTO_DB_PATH:dbPath,OCTO_EVENT_LOG:events,OCTO_DEVICES_PATH:join(process.cwd(),"devices.yaml"),OCTO_OWNER_TOKEN:owner,OCTO_SOURCE_TOKEN:"PUBLIC-restore-combination-source",OCTO_HOST:"127.0.0.1",OCTO_PORT:"8787",OCTO_SESSION_SCAN:"false"};
 writePrivateFileExclusive(envPath,Object.entries(env).map(([k,v])=>`${k}=${v.replaceAll("\\","/")}`).join("\n")+"\n");writePrivateFileExclusive(events,"");
 const store=new Store(dbPath),vault=new PersonalVault(store.database);let originalClosed=false;
 try{
  await vault.initialize("PUBLIC restore combination recovery phrase");
  const backup=await createBackup({...env,DOTENV_CONFIG_PATH:envPath,OCTO_BACKUP_DIR:join(home,"backups")},process.cwd());vault.dispose();store.close();originalClosed=true;
  const sourceHash=hashRegularFileNoFollow(dbPath).sha256,initial=importLegacyRuntimeCombination(home,source.root,source.manifestSha256);
  const controller=new PreparedRestoreController(home,loadConfig(env,home,{envFile:envPath}),createHash("sha256").update(owner).digest("hex"));let operation:RestoreOperation;
  try{const begun=controller.journal.begin({backupDirectory:backup.backup,expectedInstance:createHash("sha256").update(owner).digest("hex"),originalProcessId:process.pid,originalExitObserved:true});operation=controller.prepare(backup.backup,{id:begun.id,revision:begun.revision});}finally{controller.close();}
  // The source Store was actually closed. This is an in-process service fixture,
  // not proof of native owned child-handle exit or signed runtime execution.

  const intent=stageRestoredRuntimeCombination(home,operation.id,operation.revision,initial.id,source);
  if(phase!=="pending")commitRestoredRuntimeCombination(home,intent.id,intent.revision,source);
  let journal=new RestoreMaintenanceJournal(home);try{operation=journal.get(operation.id);if(phase==="started")operation=journal.started(operation.id,operation.revision);}finally{journal.close();}
  if(phase==="started"){
   expect(()=>rollbackRestoredRuntimeCombination(home,operation.id,operation.revision,source)).toThrow("phase changed");
   journal=new RestoreMaintenanceJournal(home);try{expect(journal.get(operation.id).phase).toBe("started");}finally{journal.close();}
   expect(hashRegularFileNoFollow(dbPath).sha256).toBe(sourceHash);return;
  }
  const fault=new Database(join(home,"runtime-selection.sqlite"));try{
   fault.exec("CREATE TRIGGER deny_rollback_publication BEFORE INSERT ON selection_events WHEN NEW.phase IN ('aborted','committed') BEGIN SELECT RAISE(ABORT,'PUBLIC rollback publication failure'); END");
   expect(()=>rollbackRestoredRuntimeCombination(home,operation.id,operation.revision,source)).toThrow("PUBLIC rollback publication failure");
   journal=new RestoreMaintenanceJournal(home);try{operation=journal.get(operation.id);expect(operation.phase).toBe("rolled_back");expect(pendingRestoreCombinationPublication(home)?.id).toBe(operation.id);expect(journal.rollbackLink(operation.id).operationRevision).toBe(operation.revision);}finally{journal.close();}
   expect(()=>resolveImportedBootstrapCombination(home,source.root,source.manifestSha256)).toThrow("pending");
   fault.exec("DROP TRIGGER deny_rollback_publication");
  }finally{fault.close();}
  const rolled=rollbackRestoredRuntimeCombination(home,operation.id,operation.revision,source);expect(rolled.phase).toBe("rolled_back");
  expect(resolveImportedBootstrapCombination(home,source.root,source.manifestSha256)?.envFile).toBe(envPath);
  const combinations=new RuntimeCombinationJournal(home);try{expect(combinations.pending()).toBeNull();expect(combinations.get(intent.id).phase).toBe(phase==="pending"?"aborted":"committed");}finally{combinations.close();}
  expect(hashRegularFileNoFollow(dbPath).sha256).toBe(sourceHash);
 }finally{if(!originalClosed){vault.dispose();store.close();}rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);

it("UPGRADE.T11.418 installer pre-start rollback publishes the original complete combination without discarding prepared data",async()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-restored-combination-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const dbPath=join(home,"original.sqlite"),envPath=join(home,"gateway.env"),events=join(home,"events.jsonl"),owner="PUBLIC-restore-combination-owner",sourceRoot=join(home,"public-runtime");
 ensurePrivateDirectory(sourceRoot);writePrivateFileExclusive(join(sourceRoot,"PUBLIC.txt"),"PUBLIC non-executable runtime inventory fixture");writePrivateFileExclusive(join(sourceRoot,"manifest.json"),JSON.stringify({node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules,files:{"PUBLIC.txt":hashRegularFileNoFollow(join(sourceRoot,"PUBLIC.txt")).sha256}}));
 const source={root:sourceRoot,manifestSha256:hashRegularFileNoFollow(join(sourceRoot,"manifest.json")).sha256};
 const env={OCTO_DB_PATH:dbPath,OCTO_EVENT_LOG:events,OCTO_DEVICES_PATH:join(process.cwd(),"devices.yaml"),OCTO_OWNER_TOKEN:owner,OCTO_SOURCE_TOKEN:"PUBLIC-restore-combination-source",OCTO_HOST:"127.0.0.1",OCTO_PORT:"8787",OCTO_SESSION_SCAN:"false"};
 writePrivateFileExclusive(envPath,Object.entries(env).map(([k,v])=>`${k}=${v.replaceAll("\\","/")}`).join("\n")+"\n");writePrivateFileExclusive(events,"");
 const store=new Store(dbPath),vault=new PersonalVault(store.database);let originalClosed=false;
 try{
  await vault.initialize("PUBLIC restore combination recovery phrase");
  const backup=await createBackup({...env,DOTENV_CONFIG_PATH:envPath,OCTO_BACKUP_DIR:join(home,"backups")},process.cwd());vault.dispose();store.close();originalClosed=true;
  const sourceHash=hashRegularFileNoFollow(dbPath).sha256,initial=importLegacyRuntimeCombination(home,source.root,source.manifestSha256);
  const controller=new PreparedRestoreController(home,loadConfig(env,home,{envFile:envPath}),createHash("sha256").update(owner).digest("hex"));let operation:RestoreOperation;
  try{const begun=controller.journal.begin({backupDirectory:backup.backup,expectedInstance:createHash("sha256").update(owner).digest("hex"),originalProcessId:process.pid,originalExitObserved:true});operation=controller.prepare(backup.backup,{id:begun.id,revision:begun.revision});}finally{controller.close();}
  // The source Store was actually closed. This is an in-process service fixture,
  // not proof of native owned child-handle exit or signed runtime execution.

  expect(initial.combination.env.path).toBe(envPath);
  const restoredHash=hashRegularFileNoFollow(join(operation.candidateEnv,"..","data","octoooo.sqlite")).sha256;
  const result=await restoreMaintenanceCommand("restore-rollback",home,process.cwd(),{id:operation.id,revision:operation.revision},source) as {phase:string};expect(result.phase).toBe("rolled_back");
  expect(resolveImportedBootstrapCombination(home,source.root,source.manifestSha256)?.envFile).toBe(envPath);
  expect(hashRegularFileNoFollow(dbPath).sha256).toBe(sourceHash);
  expect(hashRegularFileNoFollow(join(operation.candidateEnv,"..","data","octoooo.sqlite")).sha256).toBe(restoredHash);
 }finally{if(!originalClosed){vault.dispose();store.close();}rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);

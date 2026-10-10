import {rmSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateDirectory,ensurePrivateSqlite,writePrivateFileExclusive,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {RestoreMaintenanceJournal} from "../apps/gateway/src/restore-maintenance-journal.js";
import {RuntimeCombinationJournal} from "../apps/gateway/src/runtime-combination-journal.js";
import {importLegacyRuntimeCombination} from "../apps/gateway/src/runtime-combination-legacy.js";
import {resolveImportedBootstrapCombination} from "../apps/gateway/src/runtime-combination-resolver.js";
import {stageConfigurationRuntimeCombination,commitConfigurationRuntimeCombination} from "../apps/gateway/src/runtime-combination-configuration.js";
const content="OCTO_OWNER_TOKEN=PUBLIC-config-owner-long-value\nOCTO_SOURCE_TOKEN=PUBLIC-config-source-long-value\nOCTO_HOST=127.0.0.1\nOCTO_PORT=8787\nOCTO_SESSION_SCAN=false\n";
function fixture(){const home=mkdtempSync(join(tmpdir(),"anyvia-config-combination-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");writePrivateFileExclusive(join(home,"gateway.env"),content);ensurePrivateDirectory(join(home,"data"));ensurePrivateSqlite(join(home,"data","gateway.sqlite"));const db=new Database(join(home,"data","gateway.sqlite"));db.exec("CREATE TABLE public_fixture(value TEXT);INSERT INTO public_fixture VALUES('PUBLIC original')");db.close();const runtime=join(home,"image-fixture");ensurePrivateDirectory(runtime);writePrivateFileExclusive(join(runtime,"PUBLIC.txt"),"PUBLIC source inventory only, not executable");writePrivateFileExclusive(join(runtime,"manifest.json"),JSON.stringify({node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules,files:{"PUBLIC.txt":hashRegularFileNoFollow(join(runtime,"PUBLIC.txt")).sha256}}));const source={root:runtime,manifestSha256:hashRegularFileNoFollow(join(runtime,"manifest.json")).sha256};return {home,source,selected:importLegacyRuntimeCombination(home,runtime,source.manifestSha256)};}
it("UPGRADE.T11.412 configuration source publication then combination audit failure resumes exactly after cold reopen",()=>{
 const f=fixture();let fault:Database.Database|undefined;try{
  const bytes=readFileSync(join(f.home,"data","gateway.sqlite")),next=stageConfigurationRuntimeCombination(f.home,f.selected.id,content.replace("8787","8788"),f.source);
  fault=new Database(join(f.home,"runtime-selection.sqlite"));fault.exec("CREATE TRIGGER reject_config_commit BEFORE INSERT ON selection_events WHEN NEW.phase='committed' BEGIN SELECT RAISE(ABORT,'PUBLIC combination audit unavailable'); END");
  expect(()=>commitConfigurationRuntimeCombination(f.home,next.id,next.revision,f.source)).toThrow("audit unavailable");
  const restore=new RestoreMaintenanceJournal(f.home);try{expect(restore.selectedEnv()).toBe(next.combination.env.path);expect(restore.configurationLink(next.id).digest).toBe(next.digest);}finally{restore.close();}
  expect(()=>resolveImportedBootstrapCombination(f.home,f.source.root,f.source.manifestSha256)).toThrow("transition is pending");
  fault.exec("DROP TRIGGER reject_config_commit");fault.close();fault=undefined;
  const committed=commitConfigurationRuntimeCombination(f.home,next.id,next.revision,f.source);expect(committed.id).toBe(next.id);expect(committed.combination).toEqual(next.combination);
  expect(resolveImportedBootstrapCombination(f.home,f.source.root,f.source.manifestSha256)?.envFile).toBe(next.combination.env.path);expect(readFileSync(join(f.home,"gateway.env"),"utf8")).toBe(content);expect(readFileSync(join(f.home,"data","gateway.sqlite"))).toEqual(bytes);
 }finally{fault?.close();rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.413 settings cannot replace Owner credentials or update a stale combination expectation",()=>{
 const f=fixture();try{
  expect(()=>stageConfigurationRuntimeCombination(f.home,f.selected.id,content.replace("PUBLIC-config-owner-long-value","PUBLIC-other-owner"),f.source)).toThrow("settings scope");
  const journal=new RuntimeCombinationJournal(f.home);try{expect(journal.pending()).toBeNull();expect(journal.current()).toEqual(f.selected);}finally{journal.close();}
  const next=stageConfigurationRuntimeCombination(f.home,f.selected.id,content.replace("8787","8788"),f.source);commitConfigurationRuntimeCombination(f.home,next.id,next.revision,f.source);
  expect(()=>stageConfigurationRuntimeCombination(f.home,f.selected.id,content.replace("8787","8789"),f.source)).toThrow("CAS changed");
 }finally{rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});

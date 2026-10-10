import {existsSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateDirectory,writePrivateFileExclusive,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {RestoreMaintenanceJournal} from "../apps/gateway/src/restore-maintenance-journal.js";
import {RuntimeCombinationJournal} from "../apps/gateway/src/runtime-combination-journal.js";
import {importLegacyRuntimeCombination} from "../apps/gateway/src/runtime-combination-legacy.js";
import {resolveImportedBootstrapCombination} from "../apps/gateway/src/runtime-combination-resolver.js";
import {captureOriginalRuntimeObservation} from "../apps/gateway/src/upgrade-source-observation.js";
function fixture(){
 const home=mkdtempSync(join(tmpdir(),"anyvia-legacy-selection-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 writePrivateFileExclusive(join(home,"gateway.env"),"OCTO_OWNER_TOKEN=PUBLIC-combination-owner\nOCTO_SOURCE_TOKEN=PUBLIC-combination-source\nOCTO_HOST=127.0.0.1\nOCTO_PORT=8787\nOCTO_SESSION_SCAN=false\n");
 const runtime=join(home,"bundled-fixture");ensurePrivateDirectory(runtime);writePrivateFileExclusive(join(runtime,"PUBLIC-resource.txt"),"PUBLIC inventory only, no executable");
 writePrivateFileExclusive(join(runtime,"manifest.json"),JSON.stringify({node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules,files:{"PUBLIC-resource.txt":hashRegularFileNoFollow(join(runtime,"PUBLIC-resource.txt")).sha256}}));
 return {home,runtime,pin:hashRegularFileNoFollow(join(runtime,"manifest.json")).sha256};
}
it("UPGRADE.T11.397 legacy selection import preserves the original restoration journal bytes and configuration",()=>{
 const f=fixture();try{
  const restore=new RestoreMaintenanceJournal(f.home),oldPath=restore.path;restore.close();const oldBytes=readFileSync(oldPath),env=readFileSync(join(f.home,"gateway.env"));
  const selected=importLegacyRuntimeCombination(f.home,f.runtime,f.pin);
  expect(selected.combination.origin.kind).toBe("legacy-restore");expect(selected.combination.runtime.kind).toBe("bundled-bootstrap");expect(selected.combination.env.path).toBe(join(f.home,"gateway.env"));
  expect(readFileSync(oldPath)).toEqual(oldBytes);expect(readFileSync(join(f.home,"gateway.env"))).toEqual(env);
  const journal=new RuntimeCombinationJournal(f.home);try{expect(journal.selectedForVerification()).toEqual(selected);}finally{journal.close();}
  expect(()=>importLegacyRuntimeCombination(f.home,f.runtime,f.pin)).toThrow("do not re-import");
 }finally{rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.398 unfinished original restore cannot be relabeled as a committed legacy selection",()=>{
 const f=fixture();try{
  const restore=new RestoreMaintenanceJournal(f.home);try{restore.begin();}finally{restore.close();}
  expect(()=>importLegacyRuntimeCombination(f.home,f.runtime,f.pin)).toThrow("unfinished maintenance");expect(existsSync(join(f.home,"runtime-selection.sqlite"))).toBe(false);
 }finally{rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.399 resolver rechecks original bytes and refuses release execution even with a committed metadata pointer",()=>{
 const f=fixture();try{
  const original=importLegacyRuntimeCombination(f.home,f.runtime,f.pin),envPath=join(f.home,"gateway.env"),env=readFileSync(envPath);
  expect(resolveImportedBootstrapCombination(f.home,f.runtime,f.pin)).toEqual({selectionId:original.id,envFile:envPath,bootstrapRoot:f.runtime,targetExecutionAuthorized:false});
  expect(()=>resolveImportedBootstrapCombination(f.home,join(f.home,"different-runtime"),f.pin)).toThrow("currently executing image");
  writeFileSync(envPath,Buffer.concat([env,Buffer.from("\n# PUBLIC changed configuration\n")]));
  expect(()=>resolveImportedBootstrapCombination(f.home,f.runtime,f.pin)).toThrow("original configuration changed");writeFileSync(envPath,env);
  const journal=new RuntimeCombinationJournal(f.home);try{const target=journal.stage(original.id,{...original.combination,runtime:{...original.combination.runtime,kind:"release"}});journal.commitLinked(target.id,0,target.digest);}finally{journal.close();}
  expect(()=>resolveImportedBootstrapCombination(f.home,f.runtime,f.pin)).toThrow("target execution refused");
 }finally{rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.402 external original-image receipt survives journal reopening and requires its captured exact path",()=>{
 const f=fixture();try{
  const originalManifest=readFileSync(join(f.runtime,"manifest.json")),path=join(f.home,"source-receipt.json"),tuple={node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules!};
  const receipt=captureOriginalRuntimeObservation(f.runtime,path,tuple);
  const imported=importLegacyRuntimeCombination(f.home,f.runtime,receipt.manifestSha256,path);
  const journal=new RuntimeCombinationJournal(f.home);try{expect(journal.current()?.combination.runtime.manifestPath).toBe(path);}finally{journal.close();}
  expect(resolveImportedBootstrapCombination(f.home,f.runtime,receipt.manifestSha256,path)?.selectionId).toBe(imported.id);
  expect(()=>resolveImportedBootstrapCombination(f.home,f.runtime,receipt.manifestSha256)).toThrow("currently executing image");
  expect(readFileSync(join(f.runtime,"manifest.json"))).toEqual(originalManifest);
 }finally{rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});

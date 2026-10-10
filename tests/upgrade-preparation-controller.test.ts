import {createHash} from "node:crypto";
import {readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateDirectory,writePrivateFileExclusive,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {Store} from "../apps/gateway/src/store.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {UpgradeMaintenanceJournal} from "../apps/gateway/src/upgrade-maintenance-journal.js";
import {continueUpgradePreparation,reserveStoppedUpgrade} from "../apps/gateway/src/upgrade-preparation-controller.js";
const digest=(value:string)=>createHash("sha256").update(value).digest("hex");
function runtime(root:string){
 ensurePrivateDirectory(root);const files:Record<string,string>={};
 for(const relative of ["docs/contracts/activity.schema.json","docs/contracts/event-envelope.schema.json","docs/contracts/provider-inventory.schema.json","devices.yaml"]){
  const destination=join(root,relative);ensurePrivateDirectory(dirname(destination));writePrivateFileExclusive(destination,readFileSync(join(process.cwd(),relative)));files[relative]=hashRegularFileNoFollow(destination).sha256;
 }
 // This is a local fixed-byte backup-resource fixture, not a runnable release
 // or a trusted signature. No target executable is launched by preparation.
 writePrivateFileExclusive(join(root,"manifest.json"),JSON.stringify({node:process.version,platform:process.platform,architecture:process.arch,nativeABI:process.versions.modules,files}));
 return hashRegularFileNoFollow(join(root,"manifest.json")).sha256;
}
it("UPGRADE.T11.390 captured stopped preparation makes a real independent backup and candidate without authorizing target execution",async()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-upgrade-orchestration-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const source=join(home,"original-runtime"),target=join(home,"target-runtime"),sourceManifest=runtime(source),targetManifest=runtime(target),database=join(home,"original.sqlite");
 const store=new Store(database),vault=new PersonalVault(store.database);let closed=false;
 const journal=new UpgradeMaintenanceJournal(home);
 try{
  await vault.initialize("PUBLIC preparation recovery phrase");vault.dispose();store.close();closed=true;
  const env=join(home,"gateway.env"),owner="PUBLIC-preparation-owner-credential",events=join(home,"events.jsonl");writePrivateFileExclusive(events,"");
  const content=[`OCTO_DB_PATH=${database.replaceAll("\\","/")}`,`OCTO_EVENT_LOG=${events.replaceAll("\\","/")}`,`OCTO_DEVICES_PATH=${join(source,"devices.yaml").replaceAll("\\","/")}`,`OCTO_OWNER_TOKEN=${owner}`,"OCTO_SOURCE_TOKEN=PUBLIC-preparation-source-credential","OCTO_HOST=127.0.0.1","OCTO_PORT=8787","OCTO_SESSION_SCAN=false",""] .join("\n");
  writePrivateFileExclusive(env,content);
  const reservation={activeDatabase:database,sourceRuntime:source,targetRuntime:target,sourceManifest,targetManifest,sourceEnv:env,sourceEnvHash:digest(content),sourceOwnerDigest:digest(owner)};
  expect(()=>reserveStoppedUpgrade(home,{...reservation,sourceOwnerDigest:"e".repeat(64)})).toThrow("original instance changed");
  const prepared=reserveStoppedUpgrade(home,reservation);
  const result=await continueUpgradePreparation(home,prepared.id,prepared.revision,source);
  expect(result.phase).toBe("prepared");expect(result.checkpoint).toBeNull();
  expect(result.sourceDatabase).not.toBe(database);expect(result.candidateDatabase).not.toBe(result.sourceDatabase);
  expect(hashRegularFileNoFollow(result.sourceDatabase).sha256).toBe(result.sourceSnapshotHash);expect(hashRegularFileNoFollow(result.candidateDatabase).sha256).toBe(result.sourceSnapshotHash);
  expect(journal.preparation(prepared.id).stage).toBe("adopted");
 }finally{if(!closed){vault.dispose();store.close();}journal.close();rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);

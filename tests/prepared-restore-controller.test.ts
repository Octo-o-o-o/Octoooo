import {createHash,randomBytes} from "node:crypto";
import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {writePrivateFileExclusive,readPrivateFileSync,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {Store} from "../apps/gateway/src/store.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {createBackup} from "../apps/gateway/src/backup.js";
import {PreparedRestoreController} from "../apps/gateway/src/prepared-restore-controller.js";
import {resolveManagedRuntimeEnv} from "../apps/gateway/src/restore-runtime-selection.js";
import {loadRuntimeEnvFile} from "../apps/gateway/src/runtime-env.js";
import {loadConfig} from "../apps/gateway/src/config.js";
import {verifyRestoredGateway} from "../apps/gateway/src/verify-restored-gateway.js";
import {Gateway} from "../apps/gateway/src/gateway.js";
it("UPGRADE.T11.357 actual backup preparation selects fresh credentials, preserves original and boots quarantined locked Gateway",async()=>{
 const home=mkdtempSync(join(tmpdir(),"anyvia-supervised-restore-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");const db=join(home,"state.sqlite"),envFile=join(home,"gateway.env"),owner=randomBytes(32).toString("hex"),source=randomBytes(32).toString("hex"),phrase="public supervised restore recovery phrase";
 const store=new Store(db),vault=new PersonalVault(store.database);let stopped=false,controller:PreparedRestoreController|null=null,gateway:Gateway|null=null;
 try{const original=`OCTO_OWNER_TOKEN=${owner}\nOCTO_SOURCE_TOKEN=${source}\nOCTO_HOST=127.0.0.1\nOCTO_PORT=18787\nOCTO_DB_PATH=${db}\nOCTO_EVENT_LOG=${join(home,"events.jsonl")}\nOCTO_DEVICES_PATH=${join(process.cwd(),"devices.yaml")}\n`;writePrivateFileExclusive(envFile,original);writePrivateFileExclusive(join(home,"events.jsonl"),"");await vault.initialize(phrase);const before=vault.status();const backup=await createBackup({DOTENV_CONFIG_PATH:envFile,OCTO_DB_PATH:db,OCTO_EVENT_LOG:join(home,"events.jsonl"),OCTO_BACKUP_DIR:join(home,"backups")},process.cwd());vault.dispose();store.close();stopped=true;
 const oldHash=hashRegularFileNoFollow(db).sha256,config=loadConfig(loadRuntimeEnvFile(envFile)!,home,{envFile});controller=new PreparedRestoreController(home,config,createHash("sha256").update(owner).digest("hex"));let op=controller.prepare(backup.backup);expect(()=>resolveManagedRuntimeEnv(home)).toThrow(/尚未完成/);op=controller.select(op.id,op.revision);const selected=resolveManagedRuntimeEnv(home,op.id),saved=loadRuntimeEnvFile(selected)!;expect(saved.OCTO_OWNER_TOKEN).not.toBe(owner);expect(saved.OCTO_SOURCE_TOKEN).not.toBe(source);expect(saved.OCTO_SESSION_SCAN).toBe("false");expect(readPrivateFileSync(envFile)).toBe(original);expect(hashRegularFileNoFollow(db).sha256).toBe(oldHash);op=controller.journal.started(op.id,op.revision);
 const next=loadConfig(saved,home,{envFile:selected});gateway=new Gateway({...next,port:0});const url=(await gateway.start()).url;const request=(token:string)=>fetch(url+"/v3/owner/personal/vault",{headers:{Authorization:`Bearer ${token}`,"Octoooo-Protocol-Version":"1.1.0"}});expect((await request(owner)).status).toBe(401);const response=await request(saved.OCTO_OWNER_TOKEN!);expect(response.status).toBe(200);const state=await response.json() as {state:string;restoreQuarantined:boolean;authorityEpoch:number;nodeId:string};expect(state.state).toBe("locked");expect(state.restoreQuarantined).toBe(true);expect(state.nodeId).toBe(before.nodeId);expect(state.authorityEpoch).toBeGreaterThan(before.authorityEpoch);await expect(verifyRestoredGateway(url,owner,controller.journal.identity(op.id))).rejects.toThrow(/身份未通过/);const observed=await verifyRestoredGateway(url,saved.OCTO_OWNER_TOKEN!,controller.journal.identity(op.id));expect(observed.restoreQuarantined).toBe(true);controller.journal.verified(op.id,op.revision);expect(resolveManagedRuntimeEnv(home)).toBe(selected);
 }finally{await gateway?.stop();controller?.close();if(!stopped){vault.dispose();store.close();}rmSync(home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},60000);

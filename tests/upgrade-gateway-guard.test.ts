import {rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateSqlite,hashRegularFileNoFollow} from "../apps/gateway/src/private-fs.js";
import {Gateway} from "../apps/gateway/src/gateway.js";
import {RuntimeWriterLease} from "../apps/gateway/src/runtime-writer-lease.js";
import {UpgradeMaintenanceJournal} from "../apps/gateway/src/upgrade-maintenance-journal.js";
import {migratePreparedUpgrade} from "../apps/gateway/src/upgrade-migration-worker.js";
it("UPGRADE.T11.380 actual malformed business database startup releases never-opened Store lease",async()=>{
 const directory=mkdtempSync(join(tmpdir(),"anyvia-upgrade-malformed-"));if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const config={host:"127.0.0.1",port:0,databasePath:join(directory,"state.sqlite"),eventLogPath:join(directory,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:"public-upgrade-source",ownerToken:"public-upgrade-owner",allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null};
 ensurePrivateSqlite(config.databasePath);writeFileSync(config.databasePath,"PUBLIC damaged SQLite bytes");const gateway=new Gateway(config);let lease:RuntimeWriterLease|null=null;
 try{await expect(gateway.start()).rejects.toThrow();lease=RuntimeWriterLease.acquire(config.databasePath);expect(lease).not.toBeNull();}
 finally{lease?.close();await gateway.stop();try{rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}catch(error){console.info("PUBLIC cleanup retained locked fixture",directory,error instanceof Error?error.message:String(error));}}
},30000);
it("UPGRADE.T11.381 actual Gateway refuses pending candidate before domain startup; exact live binding can serve real HTTP",async()=>{
 const directory=mkdtempSync(join(tmpdir(),"anyvia-upgrade-real-start-"));if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const source=join(directory,"source.sqlite"),candidate=join(directory,"candidate.sqlite");ensurePrivateSqlite(source);ensurePrivateSqlite(candidate);
 const journal=new UpgradeMaintenanceJournal(directory);const op=journal.begin({sourceManifest:"a".repeat(64),targetManifest:"b".repeat(64),sourceDatabase:source,candidateDatabase:candidate,sourceSnapshotHash:hashRegularFileNoFollow(source).sha256,sourceRuntime:join(directory,"old"),targetRuntime:join(directory,"new")});
 const migrated=migratePreparedUpgrade(directory,op.id,0),config={host:"127.0.0.1",port:0,databasePath:candidate,eventLogPath:join(directory,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:"public-upgrade-source",ownerToken:"public-upgrade-owner",allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,upgradeMaintenance:{home:directory,operationId:op.id}};
 const pending=new Gateway(config);let live:Gateway|undefined;
 try{await expect(pending.start()).rejects.toThrow();const lease=RuntimeWriterLease.acquire(candidate);expect(lease).not.toBeNull();lease?.close();
  journal.live(op.id,migrated.revision);live=new Gateway(config);const url=(await live.start()).url;
  const response=await fetch(url+"/v3/owner/personal/vault",{headers:{Authorization:"Bearer public-upgrade-owner","Octoooo-Protocol-Version":"1.1.0"}});expect(response.status).toBe(200);expect((await response.json() as {initialized:boolean}).initialized).toBe(false);
 }finally{await live?.stop();await pending.stop();journal.close();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},30000);

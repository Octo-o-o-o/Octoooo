import {rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {ensurePrivateSqlite} from "../apps/gateway/src/private-fs.js";
import {Gateway} from "../apps/gateway/src/gateway.js";
import {RuntimeWriterLease} from "../apps/gateway/src/runtime-writer-lease.js";
it("UPGRADE.T11.380 actual malformed business database startup releases never-opened Store lease",async()=>{
 const directory=mkdtempSync(join(tmpdir(),"anyvia-upgrade-malformed-"));if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");
 const config={host:"127.0.0.1",port:0,databasePath:join(directory,"state.sqlite"),eventLogPath:join(directory,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:"public-upgrade-source",ownerToken:"public-upgrade-owner",allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null};
 ensurePrivateSqlite(config.databasePath);writeFileSync(config.databasePath,"PUBLIC damaged SQLite bytes");const gateway=new Gateway(config);let lease:RuntimeWriterLease|null=null;
 try{await expect(gateway.start()).rejects.toThrow();lease=RuntimeWriterLease.acquire(config.databasePath);expect(lease).not.toBeNull();}
 finally{lease?.close();await gateway.stop();try{rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}catch(error){console.info("PUBLIC cleanup retained locked fixture",directory,error instanceof Error?error.message:String(error));}}
},30000);

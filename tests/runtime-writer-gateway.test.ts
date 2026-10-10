import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {Gateway} from "../apps/gateway/src/gateway.js";
import {RuntimeWriterLease} from "../apps/gateway/src/runtime-writer-lease.js";
function fixture(){const directory=mkdtempSync(join(tmpdir(),"anyvia-writer-gateway-"));if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");return {directory,config:{host:"127.0.0.1",port:0,databasePath:join(directory,"state.sqlite"),eventLogPath:join(directory,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:"public-lease-source",ownerToken:"public-lease-owner",allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null}};}
it("UPGRADE.T11.352 actual Gateway excludes second writer while business HTTP remains usable, stop releases exact lease",async()=>{
 const {directory,config}=fixture();const first=new Gateway(config),second=new Gateway(config);let lease:RuntimeWriterLease|null=null;
 try{const url=(await first.start()).url;await expect(second.start()).rejects.toThrow(/已有写者|维护锁/);const response=await fetch(url+"/v3/owner/personal/vault",{headers:{Authorization:"Bearer public-lease-owner","Octoooo-Protocol-Version":"1.1.0"}});expect(response.status).toBe(200);expect((await response.json() as {initialized:boolean}).initialized).toBe(false);await first.stop();lease=RuntimeWriterLease.acquire(config.databasePath);expect(lease).not.toBeNull();}
 finally{lease?.close();await second.stop();await first.stop();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.353 actual afterStore startup failure closes business writer before releasing lease",async()=>{
 const {directory,config}=fixture();const gateway=new Gateway(config,{afterStore:()=>{throw Error("PUBLIC injected startup failure");}});let lease:RuntimeWriterLease|null=null;
 try{let failure:unknown;try{await gateway.start();}catch(error){failure=error;}const describe=(error:unknown):unknown=>error instanceof AggregateError?{message:error.message,errors:error.errors.map(describe)}:error instanceof Error?{message:error.message,cause:error.cause?describe(error.cause):null}:String(error);console.info("PUBLIC startup rollback diagnostic",JSON.stringify(describe(failure)));expect(JSON.stringify(describe(failure))).toContain("PUBLIC injected startup failure");lease=RuntimeWriterLease.acquire(config.databasePath);expect(lease).not.toBeNull();}
 finally{lease?.close();await gateway.stop();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});

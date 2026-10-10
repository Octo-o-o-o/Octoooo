import {spawn,type ChildProcess} from "node:child_process";
import {createRequire} from "node:module";
import {expect,it} from "vitest";
import {join,resolve,sep} from "node:path";
import {tmpdir} from "node:os";
import {rmSync} from "node:fs";
import Database from "better-sqlite3";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {RuntimeWriterLease} from "../apps/gateway/src/runtime-writer-lease.js";
it("UPGRADE.T11.350 independent actual SQLite process lease excludes a second writer without locking business transactions",()=>{
 const directory=mkdtempSync(join(tmpdir(),"anyvia-writer-lease-"));if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected fixture directory");const path=join(directory,"business.sqlite");let a:RuntimeWriterLease|null=null,b:RuntimeWriterLease|null=null,db:Database.Database|undefined;
 try{a=RuntimeWriterLease.acquire(path);expect(a).not.toBeNull();a!.assertCurrent();db=new Database(path);db.exec("CREATE TABLE fixture(value INTEGER);INSERT INTO fixture VALUES(1)");expect(db.prepare("SELECT value FROM fixture").get()).toEqual({value:1});expect(()=>RuntimeWriterLease.acquire(join(directory,".","business.sqlite"))).toThrow(/已有写者/);a!.close();b=RuntimeWriterLease.acquire(path);b!.assertCurrent();expect(()=>a!.assertCurrent()).toThrow();}
 finally{db?.close();a?.close();b?.close();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});

it("UPGRADE.T11.351 actual child crash releases the separate process lock without touching the original business database",async()=>{
 const dir=mkdtempSync(join(tmpdir(),"anyvia-writer-crash-"));if(!resolve(dir).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected fixture directory");const path=join(dir,"state.sqlite");let child:ChildProcess|undefined,lease:RuntimeWriterLease|null=null;
 try{lease=RuntimeWriterLease.acquire(path);const lockPath=lease!.lockPath;lease!.close();lease=null;const db=new Database(path);db.exec("CREATE TABLE fixture(value TEXT);INSERT INTO fixture VALUES('PUBLIC preserved')");db.close();
 const module=createRequire(resolve("apps/gateway/package.json")).resolve("better-sqlite3");child=spawn(process.execPath,["-e","const DB=require(process.argv[2]);const db=new DB(process.argv[1],{timeout:0});if(db.pragma('journal_mode=MEMORY',{simple:true})!=='memory')throw Error('lock journal mode');db.exec('BEGIN IMMEDIATE');process.stdout.write('LOCKED\\n');setInterval(()=>{},1000)",lockPath,module,resolve("artifacts/windows-native/anyvia-private-fs.node")],{stdio:["ignore","pipe","pipe"],windowsHide:true,env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:process.env.TEMP}});
 await new Promise<void>((done,reject)=>{const timer=setTimeout(()=>reject(Error("Owned child did not acquire actual lock")),10000);child!.once("error",e=>{clearTimeout(timer);reject(e);});child!.once("exit",code=>{clearTimeout(timer);reject(Error("Owned child exited before lock "+code));});child!.stdout!.once("data",data=>{clearTimeout(timer);if(String(data)!=="LOCKED\n")reject(Error("Unexpected lock acknowledgement"));else done();});});
 expect(()=>RuntimeWriterLease.acquire(path)).toThrow(/已有写者/);await new Promise<void>(done=>{child!.once("exit",()=>done());child!.kill();});lease=RuntimeWriterLease.acquire(path);lease!.assertCurrent();const check=new Database(path);try{expect(check.prepare("SELECT value FROM fixture").get()).toEqual({value:"PUBLIC preserved"});}finally{check.close();}
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)await new Promise<void>(done=>{child!.once("exit",()=>done());child!.kill();});lease?.close();rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
},20000);

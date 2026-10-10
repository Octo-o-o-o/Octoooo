import {randomUUID} from "node:crypto";
import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {RuntimeCombinationJournal,type RuntimeCombination} from "../apps/gateway/src/runtime-combination-journal.js";
function combination(home:string,name:string):RuntimeCombination{return {env:{path:join(home,name,"gateway.env"),sha256:"a".repeat(64)},runtime:{kind:"release",root:join(home,name,"runtime"),manifestSha256:"b".repeat(64),tupleDigest:"c".repeat(64)},data:{database:join(home,name,"data.sqlite"),events:join(home,name,"events.jsonl"),attachments:join(home,name,"data.sqlite.attachments")},origin:{kind:"upgrade",operationId:randomUUID(),revision:3},mode:"run"};}
function fixture(){const home=mkdtempSync(join(tmpdir(),"anyvia-runtime-combination-"));if(!resolve(home).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");return {home,journal:new RuntimeCombinationJournal(home)};}
// These are actual journal transactions, not a release/signature fixture. No
// metadata result is used to execute a target or claim upstream trust verified.
it("UPGRADE.T11.395 complete env-runtime-data selection and audit commit atomically or retain the original combination",()=>{
 const f=fixture();try{
  const first=f.journal.stage(null,combination(f.home,"old"));f.journal.commitLinked(first.id,0,first.digest);
  const next=f.journal.stage(first.id,combination(f.home,"new"));
  const fault=new Database(f.journal.path);try{
   fault.exec("CREATE TRIGGER reject_commit BEFORE INSERT ON selection_events WHEN NEW.phase='committed' BEGIN SELECT RAISE(ABORT,'PUBLIC unavailable selection audit'); END");
   expect(()=>f.journal.commitLinked(next.id,0,next.digest)).toThrow("unavailable selection audit");
   expect(f.journal.current()?.combination).toEqual(first.combination);expect(f.journal.get(next.id).phase).toBe("pending");
   fault.exec("DROP TRIGGER reject_commit");
   const committed=f.journal.commitLinked(next.id,0,next.digest);expect(f.journal.current()).toEqual(committed);expect(committed.combination).toEqual(next.combination);
  }finally{fault.close();}
 }finally{f.journal.close();rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});
it("UPGRADE.T11.396 pending, stale linkage and read-only combinations never yield an ordinary startup candidate",()=>{
 const f=fixture();try{
  expect(()=>f.journal.selectedForVerification()).toThrow("no committed selection");
  const first=f.journal.stage(null,combination(f.home,"old"));expect(()=>f.journal.commitLinked(first.id,0,"d".repeat(64))).toThrow("linkage changed");f.journal.commitLinked(first.id,0,first.digest);
  const next=f.journal.stage(first.id,{...combination(f.home,"preserve-new"),mode:"read_only"});
  expect(()=>f.journal.selectedForVerification()).toThrow("transition is pending");expect(()=>f.journal.stage(null,combination(f.home,"stale"))).toThrow("selection changed");
  f.journal.commitLinked(next.id,0,next.digest);expect(()=>f.journal.selectedForVerification()).toThrow("read-only");expect(()=>f.journal.commitLinked(first.id,0,first.digest)).toThrow("linkage changed");
 }finally{f.journal.close();rmSync(f.home,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});

import {randomUUID} from "node:crypto";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {migratePersonalWorkspace} from "../apps/gateway/src/adapters/sqlite/personal-workspace-schema.js";
import {PersonalWorkspaceHistory} from "../apps/gateway/src/adapters/sqlite/personal-workspace-history.js";
import {PersonalWorkspaceRead} from "../apps/gateway/src/adapters/sqlite/personal-workspace-read.js";
import {PersonalWorkspacePending} from "../apps/gateway/src/adapters/sqlite/personal-workspace-pending.js";
import {PersonalHumanRequests} from "../apps/gateway/src/adapters/sqlite/personal-human-requests.js";
import {CodexHumanRequests} from "../apps/gateway/src/adapters/codex-human-requests.js";

async function fixture(){
  const db=new Database(":memory:"),vault=new PersonalVault(db,()=>1900000000000);
  await vault.initialize("public synthetic workspace fixture recovery");migratePersonalWorkspace(db);
  const cases=new PersonalCases(db,vault),history=new PersonalWorkspaceHistory(db,vault);
  return {db,vault,cases,history,create:(spaceId="unified")=>cases.create({clientId:randomUUID(),spaceId,rawStatement:"original observed statement",expectations:["original expectation"],hardConstraints:["do not send"]},"owner"),close(){vault.dispose();db.close();}};
}

it("UPGRADE.T07.830 workspace projects exact historical revisions and no authority writes",async()=>{
  const f=await fixture();try{
    const item=f.create();f.cases.amend(item.spaceId,item.id,1,{statement:"changed expectation",expectations:["new expectation"],hardConstraints:["do not send"]},"owner");
    const count=f.db.prepare("SELECT count(*) AS n FROM personal_audit").get();
    const first=f.history.list("unified",1);expect(first.events).toHaveLength(1);expect(first.events[0]).toMatchObject({domain:"case",revision:2,body:{expectations:["new expectation"]}});
    expect(first.nextCursor).not.toBeNull();const second=f.history.list("unified",1,first.nextCursor!);
    expect(second.events[0]).toMatchObject({revision:1,body:{expectations:["original expectation"],rawStatement:"original observed statement"}});
    expect(first.events[0]!.id).not.toBe(second.events[0]!.id);expect(f.db.prepare("SELECT count(*) AS n FROM personal_audit").get()).toEqual(count);
    expect(f.db.prepare("SELECT * FROM personal_dispatches").all()).toEqual([]);
  }finally{f.close();}
});

it("UPGRADE.T07.831 workspace cursor binds purpose space limit and original authority; edits and deletes invalidate",async()=>{
  const f=await fixture();try{
    const item=f.create();f.create();const other=f.vault.createSpace("Other"),page=f.history.list("unified",1),cursor=page.nextCursor!;
    expect(cursor).toBeTruthy();expect(()=>f.history.list(other.id,1,cursor)).toThrow();expect(()=>f.history.list("unified",2,cursor)).toThrow();
    const reader=new PersonalWorkspaceRead(f.db,f.vault);expect(()=>reader.read("unified",scope=>reader.decode(scope,"pending",1,cursor,""))).toThrow();
    f.cases.control("unified",item.id,1,"pause","pause explicitly","owner");expect(()=>f.history.list("unified",1,cursor)).toThrow("变化");
    f.cases.delete("unified",item.id,2,"owner");expect(f.history.list("unified").events.some(event=>event.objectId===item.id)).toBe(false);
    f.vault.lock();expect(()=>f.history.list("unified")).toThrow("解锁");
  }finally{f.close();}
});

it("UPGRADE.T07.832 workspace scans bounded unrelated audit rows with honest empty continuation",async()=>{
  const f=await fixture();try{
    const item=f.create(),insert=f.db.prepare("INSERT INTO personal_audit(operation,object_id,revision,created_at) VALUES('unmapped.synthetic',?,1,1900000000000)");
    f.db.transaction(()=>{for(let i=0;i<450;i++)insert.run(`public-${i}`);})();
    const a=f.history.list("unified"),b=f.history.list("unified",20,a.nextCursor!);expect(a.events).toEqual([]);expect(a.scanned).toBe(200);expect(b.events).toEqual([]);expect(b.scanned).toBe(200);
    const c=f.history.list("unified",20,b.nextCursor!);expect(c.events.map(event=>event.objectId)).toEqual([item.id]);expect(c.scanned).toBeLessThanOrEqual(200);
  }finally{f.close();}
});

it("UPGRADE.T07.833 workspace rejects reading inside an uncommitted writer and async callbacks",async()=>{
  const f=await fixture();try{
    f.create();expect(()=>f.db.transaction(()=>f.history.list("unified"))()).toThrow("未提交");
    const reader=new PersonalWorkspaceRead(f.db,f.vault);expect(()=>reader.read("unified",()=>Promise.resolve("invalid async read"))).toThrow("cannot await");
  }finally{f.close();}
});

it("UPGRADE.T07.834 cross-case pending preserves attention and actual native resolution separately",async()=>{
  const f=await fixture(),channels:CodexHumanRequests[]=[];try{
    const human=new PersonalHumanRequests(f.db,f.vault),pending=new PersonalWorkspacePending(f.db,f.vault),other=f.vault.createSpace("Other");let sends=0;
    const observe=(spaceId:string)=>{
      const c=f.create(spaceId),channel=new CodexHumanRequests((_wire,done)=>{sends++;done();},()=>1900000000000);channels.push(channel);
      // Real parser/SQLite/AEAD; synthetic channel input, not official Codex-account evidence.
      channel.receive({id:1,method:"item/commandExecution/requestApproval",params:{threadId:c.id,turnId:"turn",itemId:"item",startedAtMs:1900000000000,command:"echo public fixture",cwd:"/isolated"}});
      const source={registrationId:randomUUID(),spaceId,caseId:c.id,ownerId:f.vault.status().ownerId!,instanceEpoch:channel.instanceEpoch,threadId:c.id};
      return {c,channel,source,request:human.observe(source,channel.snapshot().requests[0]!)};
    };
    const a=observe("unified"),b=observe("unified");observe(other.id);
    const expected={...f.vault.status(),nodeId:f.vault.status().nodeId!};
    const read=human.attention("unified",a.request.id,1,"read",expected);human.attention("unified",a.request.id,read.revision,"later",expected);
    const page=pending.list("unified");expect(page.requests.map(r=>r.id).sort()).toEqual([a.request.id,b.request.id].sort());
    expect(page.requests.find(r=>r.id===a.request.id)).toMatchObject({attention:{read:true,later:true},localDecision:null,remoteState:{state:"pending"}});
    b.channel.receive({method:"serverRequest/resolved",params:{threadId:b.c.id,requestId:1}});human.observe(b.source,b.channel.snapshot().requests[0]!);
    expect(pending.list("unified").requests.map(r=>r.id)).toEqual([a.request.id]);expect(sends).toBe(0);
    expect(f.history.list("unified").events.filter(event=>event.domain==="human").length).toBeGreaterThanOrEqual(4);
  }finally{for(const channel of channels)channel.close();f.close();}
});

it("UPGRADE.T07.841 projected historical mapping cannot substitute another authentic Case version",async()=>{
 const f=await fixture();try{
  const a=f.create(),b=f.create();
  const update=f.db.prepare("UPDATE personal_case_revisions SET object_id=? WHERE case_id=? AND revision=1");
  f.db.transaction(()=>{update.run("public-test-temporary-map",a.id);update.run(`case-revision:${a.id}:1`,b.id);update.run(`case-revision:${b.id}:1`,a.id);})();
  expect(()=>f.history.list("unified")).toThrow("命名空间");
 }finally{f.close();}
});
it("UPGRADE.T07.842 corrupted historical AEAD and missing history fail closed without current-state fallback",async()=>{
 const f=await fixture();try{
  const a=f.create(),id=`case-revision:${a.id}:1`;
  const original=f.db.prepare("SELECT envelope FROM personal_objects WHERE id=?").get(id) as {envelope:string};
  const parsed=JSON.parse(original.envelope) as {payload:{ciphertext:string}};
  // Corrupt an actual stored envelope; use no fake decryptor or reader.
  parsed.payload.ciphertext="AAAA";
  f.db.prepare("UPDATE personal_objects SET envelope=? WHERE id=?").run(JSON.stringify(parsed),id);
  expect(()=>f.history.list("unified")).toThrow();
  f.db.prepare("UPDATE personal_objects SET envelope=? WHERE id=?").run(original.envelope,id);
  f.db.prepare("DELETE FROM personal_case_revisions WHERE case_id=? AND revision=1").run(a.id);
  expect(()=>f.history.list("unified")).toThrow("映射缺失");
 }finally{f.close();}
});

it("UPGRADE.T07.844 record projection retains original and edited bodies and erasure removes both",async()=>{
 const f=await fixture();try{
  const input={spaceId:"unified",kind:"fact" as const,semanticKey:"public-workspace-record",text:"PUBLIC original record",purposes:["reply" as const],validUntil:null,caseId:null,source:{namespace:"public-workspace-test",eventId:randomUUID(),revision:1,actor:"owner" as const,derivedFrom:[]}};
  const first=f.vault.saveRecord(input);f.vault.saveRecord({...input,text:"PUBLIC changed record"},{id:first.id,revision:1});
  expect(f.history.list("unified").events.filter(e=>e.domain==="record")).toMatchObject([{revision:2,body:{text:"PUBLIC changed record"},evidence:"observed_write"},{revision:1,body:{text:"PUBLIC original record"},evidence:"observed_write"}]);
  f.vault.deleteRecord("unified",first.id,2);expect(f.history.list("unified").events.filter(e=>e.domain==="record")).toEqual([]);
 }finally{f.close();}
});
it("UPGRADE.T07.845 last safe audit sequence is included and unsafe sequence rejects explicitly",async()=>{
 const f=await fixture();try{
  const c=f.create();f.db.prepare("UPDATE personal_audit SET sequence=? WHERE object_id=? AND operation='case.created'").run(Number.MAX_SAFE_INTEGER,c.id);
  expect(f.history.list("unified").events[0]).toMatchObject({id:`local-audit:${Number.MAX_SAFE_INTEGER}`,objectId:c.id});
  f.db.prepare("UPDATE personal_audit SET sequence=sequence+1 WHERE object_id=? AND operation='case.created'").run(c.id);
  expect(()=>f.history.list("unified")).toThrow("序列超出");
 }finally{f.close();}
});

import {randomUUID} from "node:crypto";
import {mkdtempSync,readFileSync,rmSync} from "./../src/test-support/fs-fixtures.js";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {expect,it} from "vitest";
import {Store} from "../src/store.js";
import {EventJournal} from "../src/events.js";
import {projectEventTo10,validateContractAtVersion} from "../src/contracts.js";
import type {EventEnvelope} from "../src/types.js";
function event():EventEnvelope{return {schema_version:"1.0.0",event_id:randomUUID(),correlation_id:randomUUID(),type:"pairing.approved",occurred_at:"2026-09-01T12:00:00.000Z",source:{id:"owner",kind:"owner"},subject:{kind:"device",id:"quota-phone"},security:{source_trust:"owner",action_risk:"L2",side_effect_allowed:true},payload:{kind:"inline",payload_version:"1.0.0",content_type:"application/json",data:{device_id:"quota-phone",role:"surface",target:"web-surface",scopes:["activity:view","quota:view"],approved_by:"owner"}}};}
it("historical quota pairing replays after restart without rewriting source bytes or granting device access",()=>{
 const root=mkdtempSync(join(tmpdir(),"historical-quota-event-")),path=join(root,"state.sqlite"),log=join(root,"events.jsonl");let store=new Store(path);
 try{const original=event(),raw=JSON.stringify(original);store.appendEvent(original);store.close();store=new Store(path);
  const replay=store.getEvent(original.event_id)!;expect(replay).toEqual({...original,schema_version:"1.1.0"});
  expect(validateContractAtVersion("event-envelope","1.1.0",replay).valid).toBe(true);
  expect(validateContractAtVersion("event-envelope","1.0.0",projectEventTo10(replay)).valid).toBe(true);
  expect(store.database.prepare("SELECT envelope_json FROM events WHERE event_id=?").get(original.event_id)).toEqual({envelope_json:raw});
  expect(store.database.prepare("SELECT count(*) n FROM devices").get()).toEqual({n:0});
  const journal=new EventJournal(store,log);journal.reconcileJsonl();journal.reconcileJsonl();
  expect(readFileSync(log,"utf8").trim().split("\n").map(line=>JSON.parse(line))).toEqual([replay]);
  expect(validateContractAtVersion("event-envelope","1.0.0",original).valid).toBe(false);
  expect(()=>journal.prepare({schemaVersion:"1.0.0",correlationId:randomUUID(),type:original.type,source:original.source,subject:original.subject,security:{sourceTrust:"owner",actionRisk:"L2",sideEffectAllowed:true},payload:original.payload})).toThrow("事件信封违反契约");
 }finally{store.close();rmSync(root,{recursive:true,force:true});}
});
it.each(["consumption:view","unrecognized:admin","quota:view"])("historical reader rejects an additional or duplicate scope %s",scope=>{
 const store=new Store(":memory:");try{const value=event();(value.payload as {data:{scopes:string[]}}).data.scopes.push(scope);store.appendEvent(value);expect(()=>store.getEvent(value.event_id)).toThrow("事件信封违反契约");}finally{store.close();}
});

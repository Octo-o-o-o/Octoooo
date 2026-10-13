import { mkdtempSync, mkdirSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WebSocket } from "ws";
import { Inbox } from "./helpers/r6-gateway.js";
import { parseConsumptionConfig, assertSourceRoots } from "../src/consumption/config.js";
import { parseCodexBarCost, parseCodexBarCosts } from "../src/consumption/codexbar.js";
import { readYousageCosts } from "../src/consumption/yousage.js";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConsumptionStore } from "../src/consumption/store.js";
import { ConsumptionService } from "../src/consumption/service.js";
import { withoutConsumption } from "../src/consumption/authorization.js";
import { consumptionRange } from "../src/consumption/contract.js";
import { deviceHttpAllowed } from "../src/device-ingress.js";
import { consumptionConfig, consumptionReader, costFixture, consumptionGateway } from "./helpers/consumption.js";
const cleanup: Array<()=>void|Promise<void>>=[];
afterEach(async()=>{for(const fn of cleanup.splice(0).reverse())await fn();});
function database(){const db=new Database(":memory:");cleanup.push(()=>{db.close();});return db;}
describe("consumption data and authorization",()=>{
  it("shows every provider with tokens or cost in the latest 30 days", () => {
    const today = new Date().toISOString().slice(0, 10);
    const provider = (name: string, source: string, provenance: string, tokens: number, cost: number, priced: number) => ({
      provider: name, source, provenance, currencyCode: "USD", updatedAt: new Date().toISOString(), historyDays: 30,
      coverage: { priced, unpriced: priced ? 0 : 1, unmetered: 0, estimated: 0 },
      daily: [{ date: today, inputTokens: tokens, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0, reasoningTokens: 0, totalTokens: tokens, totalCost: cost }],
    });
    expect(parseCodexBarCosts([
      provider("cursor", "web", "mixed", 10, 1, 1),
      provider("antigravity", "local", "unknown", 5, 0, 0),
      provider("gemini", "local", "listPriceEstimate", 0, 0, 1),
    ], "UTC").map((item) => item.tool)).toEqual(["cursor", "antigravity"]);
  });
  it("adds YoUsage sources that CodexBar does not already cover", async () => {
    const home = mkdtempSync(join(tmpdir(), "yousage-ledger-"));
    const previous = process.env.YOUSAGE_HOME;
    process.env.YOUSAGE_HOME = home;
    try {
      mkdirSync(join(home, "ledger"));
      writeFileSync(join(home, "rules-v3.json"), JSON.stringify({ recovery: { dayBoundary: "04:00" } }));
      const now = Date.parse("2026-09-24T08:00:00+08:00");
      const ts = now - 3_600_000;
      const lines = [
        { id: "a", ts, kind: "ai_usage", source: "grok", tokens: { input: 10, output: 2 }, costUsd: 1.5 },
        { id: "b", ts: ts + 1000, kind: "ai_usage", source: "grok", tokens: { input: 15, output: 2 }, costUsd: 2, supersedes: "a" },
        { id: "c", ts, kind: "ai_usage", source: "codex", tokens: { input: 100, output: 1 }, costUsd: 9 },
      ];
      writeFileSync(join(home, "ledger", "2026-09.jsonl"), `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
      const snapshots = await readYousageCosts({ timeZone: "Asia/Shanghai" } as never, now);
      expect(snapshots.map((item) => item.tool)).toEqual(["grok"]);
      expect(snapshots[0]?.days.at(-1)).toMatchObject({ total_tokens: 17, reference_cost_microusd: "2000000" });
    } finally {
      if (previous === undefined) delete process.env.YOUSAGE_HOME;
      else process.env.YOUSAGE_HOME = previous;
      rmSync(home, { recursive: true, force: true });
    }
  });
  it("binds source roots across replacement and symlink redirection without following old grants",async()=>{
    const dir=mkdtempSync(join(tmpdir(),"consumption-roots-"));cleanup.push(()=>rmSync(dir,{recursive:true,force:true}));
    for(const name of ["a/sessions","b/sessions"])mkdirSync(join(dir,name),{recursive:true});
    const link=join(dir,"root");symlinkSync(join(dir,"a"),link);
    const env={OCTO_CONSUMPTION_ENABLED:"true",OCTO_CONSUMPTION_EXECUTABLE:"/reader",OCTO_CONSUMPTION_SHA256:"a".repeat(64),
      OCTO_CONSUMPTION_PROVIDERS:"codex",HOME:dir,CODEX_HOME:link};
    const first=parseConsumptionConfig(env)!;expect(()=>assertSourceRoots(first)).not.toThrow();
    const service=new ConsumptionService(database(),first,{verify:async()=>{assertSourceRoots(first);return "same-reader";},
      identity:async()=>{assertSourceRoots(first);return "same-reader";},read:async()=>{
        unlinkSync(link);symlinkSync(join(dir,"b"),link);return costFixture();
      }});cleanup.push(()=>service.stop());await service.poll();
    expect(service.view({days:7},()=>true)[0]).toMatchObject({state:"error",days:[]});
    const second=parseConsumptionConfig(env)!;expect(second.sourceIdentity).not.toBe(first.sourceIdentity);
    const db=database();expect(new ConsumptionStore(db,first.sourceIdentity).key("codex")).not.toBe(new ConsumptionStore(db,second.sourceIdentity).key("codex"));
    renameSync(join(dir,"b/sessions"),join(dir,"b/old-sessions"));mkdirSync(join(dir,"b/sessions"));
    expect(()=>assertSourceRoots(second)).toThrow("source_roots_changed");
    expect(parseConsumptionConfig(env)!.sourceIdentity).not.toBe(second.sourceIdentity);
  });
  it("distinguishes unknown unpriced amounts from a proven zero and conservatively handles mixed zero days",()=>{
    const input=[{provider:"codex",source:"local",currencyCode:"USD",provenance:"listPriceEstimate",historyDays:90,
      updatedAt:new Date().toISOString(),coverage:{priced:0,unpriced:1,unmetered:0,estimated:0},
      daily:[{date:new Date().toISOString().slice(0,10),inputTokens:100,outputTokens:10,totalTokens:110,totalCost:0}]}];
    const parse=()=>parseCodexBarCost(input,"codex","UTC");
    expect(parse().days[0]!.reference_cost_microusd).toBeNull();
    const store=new ConsumptionStore(database(),"unpriced");store.accept(parse(),Date.now());
    expect(store.query("codex",{days:7},Date.now(),900000).summary.reference_cost_microusd).toBeNull();
    input[0]!.coverage.priced=1;expect(parse().days[0]!.reference_cost_microusd).toBeNull();
    input[0]!.coverage.unpriced=0;expect(parse().days[0]!.reference_cost_microusd).toBe("0");
    input[0]!.coverage.priced=0;
    for (const invalid of [-1, Infinity, "bad", 1e30]) {
      const bad=structuredClone(input) as unknown as Array<Record<string,unknown>>;
      (bad[0]!.daily as Array<Record<string,unknown>>)[0]!.totalCost=invalid;
      expect(()=>parseCodexBarCost(bad,"codex","UTC")).toThrow();
    }
  });
  it("allows owner suspension and grant reduction after a client capability downgrade, but rejects expansion",async()=>{
    const f=await consumptionGateway();cleanup.push(f.close);const d=await f.pair("downgrade-consumption");
    const catalog=await (await f.request("/v2/owner/management")).json();const key=catalog.consumption_keys[0].key;
    f.gateway.authorization.replace(d.id,{source_ids:[],activity_ids:[],source_keys:[key],include_history:false});
    const old=new WebSocket(f.url.replace("http","ws")+"/ws");cleanup.push(()=>{old.terminate();});const inbox=new Inbox(old);await inbox.next("hello");
    old.send(JSON.stringify({type:"auth",device_id:d.id,token:d.token,protocol_version:"1.1.0",capabilities:["device_profile","presentation_tiers"]}));await inbox.next("auth.ok");
    expect(f.gateway.store.getDevice(d.id)!.capabilities).not.toContain("consumption_v1");
    const manage=(body:Record<string,unknown>)=>f.request(`/v2/owner/management/device/${d.id}`,undefined,undefined,"PUT",{
      ...f.gateway.authorization.description(d.id),...body,mode:undefined,grant:body.grant,parent_id:undefined,
    });
    expect((await manage({grant:{source_ids:[],activity_ids:[],source_keys:[key,catalog.consumption_keys[1].key],include_history:false}})).status).toBe(400);
    expect((await manage({grant:{source_ids:[],activity_ids:[],source_keys:[],include_history:false}})).status).toBe(200);
    expect((await manage({enabled:false})).status).toBe(200);
    expect(f.gateway.authorization.enabled("device",d.id)).toBe(false);
  });

  it("uses local content revisions, accepts decreases/same-source-time corrections, survives restart",()=>{
    const db=database(), store=new ConsumptionStore(db,"source"); const snap=costFixture();
    store.accept(snap,Date.now());store.accept(snap,Date.now()+1);
    expect(store.query("codex",{days:7},Date.now(),900000).revision).toBe(1);
    snap.days[0]!.total_tokens=80;snap.days[0]!.input_tokens=70;
    store.accept(snap,Date.now()+2);
    const next=new ConsumptionStore(db,"source");
    expect(next.datasetId).toBe(store.datasetId);
    expect(next.query("codex",{days:7},Date.now(),900000)).toMatchObject({revision:2,summary:{total_tokens:80}});
    expect(new ConsumptionStore(db,"other").query("codex",{days:7},Date.now(),900000).summary.total_tokens).toBeNull();
  });
  it("rejects old explicit ranges after long downtime and never returns expired days",()=>{
    const now=Date.now(),s=new ConsumptionStore(database(),"old");s.accept(costFixture("codex",now-100*86400000),now-100*86400000);
    const old=costFixture("codex",now-100*86400000).days[0]!.day;
    expect(()=>s.query("codex",{from:old,to:new Date(Date.parse(old)+86400000).toISOString().slice(0,10),days:1},now,900000)).toThrow("90");
    expect(s.query("codex",{days:90},now,900000)).toMatchObject({days:[],stale:true,summary:{total_tokens:null}});
  });
  it("separates source coverage from unknown requested coverage and preserves good data on error",()=>{
    const s=new ConsumptionStore(database(),"partial");s.accept(costFixture(),Date.now());s.fail("codex","read_or_validation_failed",Date.now());
    expect(s.query("codex",{days:7},Date.now(),900000)).toMatchObject({source_coverage:{cost:"partial"},requested_range_coverage:{cost:"unknown"},summary:{reference_cost_microusd:"120000"},failure:"read_or_validation_failed"});
  });
  it("single-flights sampling and waits for cancellation before stop resolves",async()=>{
    let reads=0, entered!:()=>void;const waiting=new Promise<void>(resolve=>{entered=resolve;});
    const s=new ConsumptionService(database(),consumptionConfig,{...consumptionReader,read:async(_c,_t,signal)=>{
      reads++;entered();await new Promise<void>(resolve=>signal.addEventListener("abort",()=>resolve(),{once:true}));return costFixture();
    }});cleanup.push(()=>s.stop());const p=s.poll();expect(s.poll()).toBe(p);await waiting;await s.stop();await p;
    expect(reads).toBe(1);expect(s.store.query("codex",{days:7},Date.now(),900000).summary.total_tokens).toBeNull();
  });
  it("discards output when the executable changes and keeps providers independent",async()=>{
    const s=new ConsumptionService(database(),consumptionConfig,{...consumptionReader,identity:async()=>"changed"});cleanup.push(()=>s.stop());await s.poll();
    expect(s.view({days:7},()=>true).every(f=>f.failure!==null&&f.days.length===0)).toBe(true);
    const second=new ConsumptionService(database(),consumptionConfig,{...consumptionReader,read:async(_c,t)=>{if(t==="codex")throw Error("private path");return costFixture(t);}});cleanup.push(()=>second.stop());await second.poll();
    expect(second.view({days:7},()=>true).map(f=>f.state)).toEqual(["error","available"]);
    expect(JSON.stringify(second.view({days:7},()=>true))).not.toContain("private path");
  });
  it("requires independent scope, explicit key and current eligible profile; hides ungranted providers",async()=>{
    const f=await consumptionGateway();cleanup.push(f.close);const d=await f.pair("consumption-phone");expect(d.status).toBe(200);
    await vi.waitFor(async()=>expect((await (await f.request("/v2/owner/consumption")).json()).facts[0].state).toBe("available"));
    expect((await (await f.request("/v2/consumption",d.token,d.id)).json()).facts).toEqual([]);
    const catalog=await (await f.request("/v2/owner/management")).json();const key=catalog.consumption_keys[0].key;
    f.gateway.authorization.replace(d.id,{source_ids:[],activity_ids:[],source_keys:[key],include_history:false});
    const response=await f.request("/v2/consumption",d.token,d.id);expect(response.headers.get("cache-control")).toBe("no-store");
    expect((await response.json()).facts.map((fact:{tool:string})=>fact.tool)).toEqual(["codex"]);
    f.gateway.store.database.prepare("UPDATE devices SET auth_class='weak' WHERE id=?").run(d.id);
    expect((await f.request("/v2/consumption",d.token,d.id)).status).toBe(403);
    f.gateway.store.database.prepare("UPDATE devices SET auth_class='strong' WHERE id=?").run(d.id);
    f.gateway.authorization.setEnabled("device",d.id,false);
    expect((await f.request("/v2/consumption",d.token,d.id)).status).toBe(423);
  });
  it("does not grant through quota legacy access or old clients and requires HTTP feature negotiation",async()=>{
    const f=await consumptionGateway();cleanup.push(f.close);
    const old=await f.pair("old-consumption",{modern:false,scopes:["activity:view","quota:view"]});
    expect(old.hello.capabilities).not.toContain("consumption_v1");
    expect((await f.request("/v2/consumption",old.token,old.id)).status).toBe(403);
    expect((await f.request("/v2/owner/consumption",undefined,undefined,"GET",undefined,false)).status).toBe(400);
    expect(await (await f.request("/v2/owner/management",undefined,undefined,"GET",undefined,false)).json()).not.toHaveProperty("consumption_keys");
    expect((await f.pair("invalid-scope",{modern:false})).status).toBe(400);
    expect((await f.pair("weak-consumption",{profile:{auth_class:"weak"}})).status).toBe(400);
  });
  it("projects nested scope/capability fields away for old peers and keeps ingress exact",()=>{
    expect(withoutConsumption({event:{payload:{data:{scopes:["quota:view","consumption:view"],capabilities:["consumption_v1"]}}}}))
      .toEqual({event:{payload:{data:{scopes:["quota:view"],capabilities:[]}}}});
    expect(deviceHttpAllowed("GET","/v2/consumption?days=7")).toBe(true);
    expect(deviceHttpAllowed("GET","/v2/owner/consumption")).toBe(false);
    expect(deviceHttpAllowed("POST","/v2/consumption")).toBe(false);
    expect(()=>consumptionRange(new URLSearchParams("days=7&days=90"))).toThrow();
  });
});

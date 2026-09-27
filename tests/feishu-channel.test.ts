import type { AgentInput } from "../src/agent-input.js";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Gateway } from "../src/gateway.js";
import { EventDispatcher, WSClient } from "@larksuiteoapi/node-sdk";
import { owner, source } from "./helpers/r6-gateway.js";
import type { FeishuTransport, SendResult } from "../src/channels/feishu/transport.js";
import { codexRuntime } from "./helpers/codex-runtime.js";
import { codexThreadObservation } from "../src/adapters/codex-observer.js";
import { sourceIdentityKey } from "../src/source-observations.js";
import type { FeishuChannel } from "../src/channels/feishu/channel.js";
import { ChannelStore } from "../src/channels/feishu/store.js";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { vi.restoreAllMocks(); for (const close of cleanup.splice(0).reverse()) await close(); });
function event(body: string, extras: Record<string, unknown> = {}) {
  return { schema: "2.0", header: { event_type: "im.message.receive_v1", event_id: randomUUID(), app_id: "app-test", tenant_key: "tenant-test" },
    event: { sender: { sender_type: "user", tenant_key: "tenant-test", sender_id: { open_id: "actor-test" } }, message: { message_id: randomUUID(), create_time: String(Date.now()), chat_id: "chat-test", chat_type: "p2p", message_type: "text", content: JSON.stringify({ text: body }), ...extras } } };
}
async function setup() {
  const directory = mkdtempSync(join(tmpdir(), "anyvia-feishu-"));
  let receive: (value: unknown) => void = () => { throw new Error("not started"); };
  const sent: Array<{ chat: string; anchor: string | null; content: string; uuid: string }> = [];
  let result: SendResult = { state: "confirmed", messageId: "outgoing-message" }, connected = false;
  const transport: FeishuTransport = { async start(fn) { receive = fn; connected = true; }, async send(chat,anchor,content,uuid) { sent.push({chat,anchor,content,uuid}); return result; }, close() { connected = false; }, status() { return connected ? "connected" : "disabled"; } };
  const config = { host:"127.0.0.1",port:0,databasePath:join(directory,"state.sqlite"),eventLogPath:join(directory,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:source,ownerToken:owner,pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,
    feishu:{appId:"app-test",tenant:"tenant-test",appSecret:"synthetic-secret",audiences:[{actor:"actor-test",chat:"chat-test"}]} };
  const gateway = new Gateway(config,{feishuFactory:async()=>transport}); const address = await gateway.start();
  cleanup.push(async()=>{await gateway.stop();rmSync(directory,{recursive:true,force:true});});
  const channel = (gateway as unknown as {feishu:FeishuChannel}).feishu;
  const request = async (body?: unknown,token=owner) => fetch(address.url+"/v2/owner/feishu",{method:body?"POST":"GET",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},...(body?{body:JSON.stringify(body)}:{})});
  const dispatcher = new EventDispatcher({logger:{trace(){},debug(){},info(){},warn(){},error(){}}}).register({"im.message.receive_v1":value=>receive(value)});
  const incoming = async (body:string,extras:Record<string,unknown>={}) => {const wire=event(body,extras);await dispatcher.invoke(wire,{needCheck:false});channel.tick();await channel.settled();return wire;};
  const drain = async()=>{for(let i=0;i<5;i++){channel.tick();await channel.settled();}};
  return {directory,gateway,channel,config,transport,sent,dispatcher,request,incoming,drain,setResult:(value:SendResult)=>{result=value;}};
}

describe("Feishu durable private channel",()=>{
  it("trial reservation rolls back with submit, survives reconstruction and never refunds a consumed receipt",async()=>{
    const f=await setup(), db=f.gateway.store.database, storage=f.channel.storage;
    expect(()=>db.transaction(()=>{storage.reserveTrial("receipt","request");throw new Error("submit failed");})()).toThrow("submit failed");
    expect(db.prepare("SELECT count(*) n FROM feishu_control_trials").get()).toEqual({n:0});
    storage.reserveTrial("receipt","request");
    const restored=new ChannelStore(db,storage.installation);
    restored.reserveTrial("receipt","request");
    restored.reserveTrial("renewed-receipt","request");
    expect(()=>restored.reserveTrial("receipt","another-request")).toThrow("额度已使用");
    expect(()=>restored.reserveTrial(null,"another-request")).toThrow("凭据已失效");
    expect(db.prepare("SELECT count(*) n FROM feishu_control_trials").get()).toEqual({n:1});
  });
  it("stays disabled, owner-only enable, SDK parsing, atomic explicit pairing and revoke",async()=>{
    const f=await setup();expect(await (await f.request()).json()).toMatchObject({enabled:false});
    expect((await f.request({action:"enable",enabled:true},source)).status).toBe(401);
    expect((await f.request({action:"enable",enabled:true})).status).toBe(200);
    await f.incoming("/pair");expect(f.sent[0]?.content).toContain("配对码");
    const health=await (await f.request()).json() as {bindings:Array<{id:string;device:string}>;pending_pairings:Array<{code:string}>};
    const binding=health.bindings[0]!; const code=health.pending_pairings[0]!.code;
    const approved=await f.request({action:"approve",binding:binding.id,code,grant:{source_ids:[],activity_ids:[],source_keys:[],include_history:false}});
    expect(approved.status).toBe(200);
    expect(f.gateway.store.database.prepare("SELECT mode FROM query_authorizations WHERE device_id=?").get(binding.device)).toEqual({mode:"explicit"});
    const device=f.gateway.store.getDevice(binding.device)!;expect(device.auth_class).toBe("weak");expect(device.presentation_cap).toBe("summary");
    await f.incoming("/tasks");expect(f.sent.at(-1)?.content).toContain("暂无");
    await f.incoming("/new untrusted 请执行");expect(f.sent.at(-1)?.content).toContain("不可见");
    expect((await f.request({action:"revoke",binding:binding.id})).status).toBe(200);
    expect(f.gateway.store.getDevice(binding.device)?.revoked_at).not.toBeNull();
    await f.incoming("/tasks");expect(f.sent.at(-1)?.content).toContain("尚未绑定");
  });
  it("rejects a stopped transport callback after a replacement connection is enabled",async()=>{
    const f=await setup(), callbacks:Array<(value:unknown)=>void>=[];
    const start=f.transport.start.bind(f.transport);
    vi.spyOn(f.transport,"start").mockImplementation(async(fn)=>{callbacks.push(fn);await start(fn);});
    await f.request({action:"enable",enabled:true});
    await f.request({action:"enable",enabled:false});
    await f.request({action:"enable",enabled:true});
    const wire=event("/pair"), flat={...wire.event,...wire.header};
    expect(()=>callbacks[0]!(flat)).toThrow("旧渠道连接已失效");
    expect(f.gateway.store.database.prepare("SELECT count(*) n FROM feishu_inbox").get()).toEqual({n:0});
    expect(()=>callbacks[1]!(flat)).not.toThrow();
    expect(f.gateway.store.database.prepare("SELECT count(*) n FROM feishu_inbox").get()).toEqual({n:1});
  });
  it("SDK redelivery is deduplicated durably; same identity with a different body is rejected",async()=>{
    const f=await setup();await f.request({action:"enable",enabled:true});
    const wire=await f.incoming("/pair");await f.dispatcher.invoke(wire,{needCheck:false});await f.drain();
    expect(f.sent).toHaveLength(1);
    wire.event.message.content=JSON.stringify({text:"changed"});
    await expect(f.dispatcher.invoke(wire,{needCheck:false})).rejects.toThrow("冲突");
    expect(f.gateway.store.database.prepare("SELECT count(*) n FROM feishu_inbox").get()).toEqual({n:1});
  });
  it("rejects groups, other actors, stale messages and installation mismatch before persistence",async()=>{
    const f=await setup();await f.request({action:"enable",enabled:true});
    for(const extras of [{chat_type:"group"},{chat_id:"other"},{create_time:"1"},{message_type:"image"}]) await expect(f.incoming("/tasks",extras)).rejects.toThrow();
    const wire=event("/tasks");wire.header.tenant_key="foreign";await expect(f.dispatcher.invoke(wire,{needCheck:false})).rejects.toThrow();
    expect(f.gateway.store.database.prepare("SELECT count(*) n FROM feishu_inbox").get()).toEqual({n:0});
  });
  it("unknown outbound result never automatically resends or resubmits",async()=>{
    const f=await setup();await f.request({action:"enable",enabled:true});f.setResult({state:"unknown",reason:"ack_lost"});
    await f.incoming("/pair");await f.drain();expect(f.sent).toHaveLength(1);
    expect(f.gateway.store.database.prepare("SELECT state FROM feishu_outbox").get()).toEqual({state:"unknown"});
  });
  it("locked SDK sends 200 only after handler commits; storage rejection produces 500",async()=>{
    const f=await setup();await f.request({action:"enable",enabled:true});
    const socket=new WSClient({appId:"fixture",appSecret:"fixture",logger:{trace(){},debug(){},info(){},warn(){},error(){}}});
    type Frame={headers:Array<{key:string;value:string}>;payload:Uint8Array};
    const internal=socket as unknown as {eventDispatcher:EventDispatcher;handleEventData(frame:Frame):Promise<void>;sendMessage(frame:Frame):void};
    internal.eventDispatcher=f.dispatcher;const acks:Array<{code:number}>=[];
    internal.sendMessage=frame=>{acks.push(JSON.parse(Buffer.from(frame.payload).toString()));};
    const send=()=>internal.handleEventData({headers:[{key:"message_id",value:randomUUID()},{key:"sum",value:"1"},{key:"seq",value:"0"},{key:"type",value:"event"}],payload:Buffer.from(JSON.stringify(event("/pair")))});
    try {
      await send();expect(acks).toEqual([{code:200}]);expect(f.gateway.store.database.prepare("SELECT count(*) n FROM feishu_inbox").get()).toEqual({n:1});
      f.gateway.store.database.exec("CREATE TRIGGER fixture_storage_failure BEFORE INSERT ON feishu_inbox BEGIN SELECT RAISE(ABORT,'disk full fixture'); END");
      await send();expect(acks.at(-1)).toEqual({code:500});expect(f.gateway.store.database.prepare("SELECT count(*) n FROM feishu_inbox").get()).toEqual({n:1});
    } finally {socket.close({force:true});}
  });
});

describe("Feishu recovery and authorization windows",()=>{
  async function bound() {
    const f=await setup();await f.request({action:"enable",enabled:true});await f.incoming("/pair");
    const h=await (await f.request()).json() as {bindings:Array<{id:string;device:string}>;pending_pairings:Array<{code:string}>};
    const binding=h.bindings[0]!;
    expect((await f.request({action:"approve",binding:binding.id,code:h.pending_pairings[0]!.code,grant:{source_ids:["webhook"],activity_ids:[],source_keys:[],include_history:true}})).status).toBe(200);
    return {...f,binding};
  }
  it("upgrades an on-disk pre-trial database without replaying old authority or losing unknown/core records",async()=>{
    const f=await bound(), db=f.gateway.store.database;
    await f.dispatcher.invoke(event("/tasks"),{needCheck:false});
    const row=db.prepare("SELECT * FROM feishu_inbox WHERE state='pending'").get() as {id:string;fingerprint:string};
    const oldFingerprint=row.fingerprint.slice(0,row.fingerprint.lastIndexOf(":"));
    db.prepare("UPDATE feishu_inbox SET fingerprint=? WHERE id=?").run(oldFingerprint,row.id);
    f.channel.storage.reply("old-pending",f.channel.storage.binding(f.binding.id),oldFingerprint,"anchor","old private data");
    f.channel.storage.reply("unknown-evidence",f.channel.storage.binding(f.binding.id),oldFingerprint,"anchor","uncertain body");
    db.prepare("UPDATE feishu_outbox SET state='unknown',reason='fixture_ack_lost' WHERE id='unknown-evidence'").run();
    db.exec("DROP TABLE feishu_control_trials");
    db.prepare("INSERT INTO agent_messages VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)").run("core-unknown",f.binding.device,"fixture","retained-session","hash","retained request","delivery_unknown",1,1,null,"","fixture_unknown",Date.now()+60000);
    const core=db.prepare("SELECT * FROM agent_messages WHERE id='core-unknown'").get();
    await f.gateway.stop();
    const restarted=new Gateway(f.config,{feishuFactory:async()=>f.transport});await restarted.start();cleanup.push(()=>restarted.stop());
    const channel=(restarted as unknown as {feishu:FeishuChannel}).feishu;
    const restored=restarted.store.database, count=f.sent.length;
    for(let i=0;i<3;i++){channel.tick();await channel.settled();}
    expect(restored.prepare("SELECT state,payload FROM feishu_inbox WHERE id=?").get(row.id)).toEqual({state:"done",payload:""});
    expect(restored.prepare("SELECT state,content FROM feishu_outbox WHERE id='old-pending'").get()).toEqual({state:"suppressed",content:""});
    expect(restored.prepare("SELECT state,content,reason FROM feishu_outbox WHERE id='unknown-evidence'").get()).toEqual({state:"unknown",content:"uncertain body",reason:"fixture_ack_lost"});
    expect(restored.prepare("SELECT * FROM agent_messages WHERE id='core-unknown'").get()).toEqual(core);
    expect(f.sent).toHaveLength(count);
    channel.storage.reserveTrial("upgrade-receipt","upgrade-request");
    await restarted.stop();
    const again=new Gateway(f.config,{feishuFactory:async()=>f.transport});await again.start();cleanup.push(()=>again.stop());
    const retained=(again as unknown as {feishu:FeishuChannel}).feishu;
    expect(()=>retained.storage.reserveTrial("upgrade-receipt","second-request")).toThrow("额度已使用");
  });
  it("a full reply queue still drains while the next inbox reply waits for capacity",async()=>{
    const f=await bound(), db=f.gateway.store.database;
    const binding=f.channel.storage.binding(f.binding.id);
    const identity=(db.prepare("SELECT fingerprint FROM feishu_bindings WHERE id=?").get(binding.id) as {fingerprint:string}).fingerprint;
    db.transaction(()=>{for(let i=0;i<2000;i++) f.channel.storage.reply(randomUUID(),binding,identity,null,"queued fixture");})();
    const before=f.sent.length;
    await f.incoming("/tasks");
    expect(f.sent).toHaveLength(before+1);
    expect(db.prepare("SELECT count(*) n FROM feishu_inbox WHERE state='pending'").get()).toEqual({n:1});
    (f.channel as unknown as {retryAfter:number}).retryAfter=0;
    await f.drain();
    expect(db.prepare("SELECT count(*) n FROM feishu_inbox WHERE state='pending'").get()).toEqual({n:0});
  });
  it.each(["revoke","expire"])("suppresses already queued control results when the project grant %s occurs",async(mode)=>{
    const f=await bound(), db=f.gateway.store.database;
    const input=(f.channel as unknown as {ports:{input:AgentInput}}).ports.input;
    const project=input.register({name:"private project",cwd:f.directory,endpoint:"ws://127.0.0.1:19998",exclusive_runtime:true});
    input.grant({device_id:f.binding.device,project_id:project.id,steer:false,expires_at:Date.now()+60000});
    await f.incoming("/projects");
    const identity=(db.prepare("SELECT fingerprint FROM feishu_inbox ORDER BY rowid DESC LIMIT 1").get() as {fingerprint:string}).fingerprint;
    const id=randomUUID();
    f.channel.storage.reply(id,f.channel.storage.binding(f.binding.id),identity,"anchor","private result");
    if(mode==="revoke") input.grant({device_id:f.binding.device,project_id:project.id,revoke:true});
    else db.prepare("UPDATE agent_grants SET expires_at=1 WHERE device_id=?").run(f.binding.device);
    const before=f.sent.length;await f.drain();
    expect(f.sent).toHaveLength(before);
    expect(db.prepare("SELECT state,content FROM feishu_outbox WHERE id=?").get(id)).toEqual({state:"suppressed",content:""});
  });
  it("approval rollback leaves no legacy device or usable binding",async()=>{
    const f=await setup();await f.request({action:"enable",enabled:true});await f.incoming("/pair");
    const h=await (await f.request()).json() as {bindings:Array<{id:string;device:string}>;pending_pairings:Array<{code:string}>};
    const binding=h.bindings[0]!;
    f.gateway.store.database.exec("CREATE TRIGGER fixture_grant_failure BEFORE UPDATE ON query_authorizations BEGIN SELECT RAISE(ABORT,'grant write failed'); END");
    expect((await f.request({action:"approve",binding:binding.id,code:h.pending_pairings[0]!.code,grant:{source_ids:[],activity_ids:[],source_keys:[],include_history:false}})).status).toBe(500);
    expect(f.gateway.store.getDevice(binding.device)).toBeNull();
    expect(f.channel.storage.binding(binding.id).state).toBe("unpaired");
  });
  it("queued events lose authority when the grant changes; native writes remain closed",async()=>{
    const f=await bound();
    await f.dispatcher.invoke(event("/unread"),{needCheck:false});
    const before=f.sent.length;
    f.gateway.store.database.prepare("UPDATE query_authorizations SET generation=generation+1 WHERE device_id=?").run(f.binding.device);
    await f.drain();expect(f.sent).toHaveLength(before);
    await f.incoming("/new no-project 请执行");expect(f.sent.at(-1)?.content).toContain("不可见");
    expect(f.gateway.store.database.prepare("SELECT count(*) n FROM agent_messages").get()).toEqual({n:0});
  });
  it("notifications are opt-in, durable within the activity transaction, and revoke suppresses queued output",async()=>{
    const f=await bound();
    await f.incoming("/subscribe on");
    const db=f.gateway.store.database;
    const response=await fetch(f.gateway.address().url+"/v1/events",{method:"POST",headers:{Authorization:`Bearer ${source}`,"Content-Type":"application/json"},body:JSON.stringify({title:"test attention",body:"private text"})});
    expect(response.status).toBe(201);
    expect((db.prepare("SELECT count(*) n FROM feishu_changes WHERE kind='activity'").get() as {n:number}).n).toBeGreaterThan(0);
    await f.drain();expect(f.sent.at(-1)?.content).toContain("事项");expect(f.sent.at(-1)?.content).not.toContain("private text");
    await f.dispatcher.invoke(event("/unread"),{needCheck:false});await f.request({action:"revoke",binding:f.binding.id});
    const count=f.sent.length;await f.drain();expect(f.sent).toHaveLength(count);
  });
  it("SDK event to real local WS fixture preserves request, native turn and result anchor without model execution",async()=>{
    const f=await bound(), runtime=await codexRuntime({effectivePolicy:true});cleanup.push(()=>runtime.close());
    const ports=(f.channel as unknown as {ports:{input:AgentInput;controlReceipt:()=>string;controlAllowed:(id:string,operation:string)=>boolean}}).ports;
    ports.controlAllowed=(_id,operation)=>operation==="new";
    ports.controlReceipt=()=>"synthetic-one-session-receipt";
    const project=ports.input.register({name:"isolated fixture",cwd:f.directory,endpoint:runtime.endpoint,exclusive_runtime:true});
    ports.input.grant({device_id:f.binding.device,project_id:project.id,steer:false,expires_at:Date.now()+60000});
    const wire=await f.incoming(`/new ${project.id} fixture question`);await ports.input.settled();
    const db=f.gateway.store.database;const request=db.prepare("SELECT id,state,native_turn FROM agent_messages").get() as {id:string;state:string;native_turn:string};
    expect(request.state).toBe("delivered");expect(request.native_turn).toBeTruthy();
    await f.dispatcher.invoke(wire,{needCheck:false});await f.drain();expect(runtime.calls.filter(call=>call.method==="turn/start")).toHaveLength(1);
    await f.incoming(`/new ${project.id} second request must not run`);
    expect(f.sent.at(-1)?.content).toContain("额度已使用");
    expect(db.prepare("SELECT count(*) n FROM agent_messages").get()).toEqual({n:1});
    runtime.complete();ports.input.tick();await ports.input.settled();await f.drain();
    expect(f.sent.at(-1)).toMatchObject({anchor:wire.event.message.message_id});expect(f.sent.at(-1)?.content).toContain("fixture completed");
    expect(f.sent.at(-1)?.content).toContain(request.id);expect(runtime.violations).toEqual([]);
    await f.incoming("ordinary continuation");expect(f.sent.at(-1)?.content).toContain("控制能力关闭");
    expect(runtime.calls.filter(call=>call.method==="turn/start")).toHaveLength(1);
  });
  it("restricted core submissions cannot bypass or borrow a different trial receipt",async()=>{
    const f=await bound(), runtime=await codexRuntime({effectivePolicy:true});cleanup.push(()=>runtime.close());
    const ports=(f.channel as unknown as {ports:{input:AgentInput;controlReceipt:()=>string;controlAllowed:()=>boolean}}).ports;
    ports.controlAllowed=()=>true;ports.controlReceipt=()=>"current-receipt";
    const project=ports.input.register({name:"quota fixture",cwd:f.directory,endpoint:runtime.endpoint,exclusive_runtime:true});
    ports.input.grant({device_id:f.binding.device,project_id:project.id,steer:false,expires_at:Date.now()+60000});
    for(const receipt of [null,"obsolete-receipt"]) {
      const id=randomUUID();if(receipt)f.channel.storage.reserveTrial(receipt,id);
      ports.input.submit(f.binding.device,{request_id:id,project_id:project.id,workspace_revision:project.workspace,text:"must not execute"});
      await ports.input.settled();
      expect(ports.input.get(f.binding.device,id)).toMatchObject({state:"failed",reason:"restricted_release_gate_closed"});
    }
    expect(runtime.calls.filter(call=>call.method==="thread/start"||call.method==="turn/start")).toEqual([]);
  });
  it("durable source attention cycles are not collapsed and notifications never mark activities read",async()=>{
    const f=await bound();const db=f.gateway.store.database;
    const base=codexThreadObservation({source_id:"codex",instance_id:"im-fixture",host_id:"fixture"},{thread:{id:"thread-a",name:"authorized title",status:{type:"idle"}}},new Date().toISOString());
    const key=sourceIdentityKey(base,base.native_id);
    await fetch(f.gateway.address().url+`/v1/owner/devices/${f.binding.device}/query-grant`,{method:"PUT",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json"},body:JSON.stringify({source_ids:["webhook"],activity_ids:[],source_keys:[key],include_history:true})});
    await f.incoming("/subscribe on");const before=f.sent.length;
    for(const [index,status] of (["needs_attention","running","needs_attention","completed"] as const).entries()) f.gateway.observations.ingest({...base,observation_id:randomUUID(),source_observed_at:new Date(Date.now()-10000+index*1000).toISOString(),status});
    await f.drain();const notices=f.sent.slice(before).map(row=>row.content);
    expect(notices.filter(text=>text.includes("needs_attention"))).toHaveLength(2);expect(notices.filter(text=>text.includes("completed"))).toHaveLength(1);
    await fetch(f.gateway.address().url+"/v1/events",{method:"POST",headers:{Authorization:`Bearer ${source}`,"Content-Type":"application/json"},body:JSON.stringify({title:"still unread",body:"hidden"})});await f.drain();
    expect(db.prepare("SELECT status FROM activities WHERE title='still unread'").get()).toEqual({status:"unread"});
    await f.incoming("/read nonexistent");expect(f.sent.at(-1)?.content).toContain("不存在");await f.incoming("/tasks");expect(f.sent.at(-1)?.content).toContain("authorized title");
  });
  it("recovery requires a stopped channel and abandons unknown without resending",async()=>{
    const f=await bound(); f.setResult({state:"unknown",reason:"ack_lost"}); await f.incoming("/tasks");
    const row=f.gateway.store.database.prepare("SELECT id FROM feishu_outbox WHERE state='unknown'").get() as {id:string};
    expect((await f.request({action:"abandon_outbox",id:row.id})).status).toBe(409);
    await f.request({action:"enable",enabled:false});
    expect((await f.request({action:"abandon_outbox",id:row.id})).status).toBe(200);
    const before=f.sent.length; await f.request({action:"enable",enabled:true}); await f.drain(); expect(f.sent).toHaveLength(before);
    expect(f.gateway.store.database.prepare("SELECT state,content FROM feishu_outbox WHERE id=?").get(row.id)).toEqual({state:"suppressed",content:""});
  });
  it("send success followed by persistence failure freezes instead of duplicating",async()=>{
    const f=await setup(); await f.request({action:"enable",enabled:true});
    f.gateway.store.database.exec("CREATE TRIGGER fixture_receipt_failure BEFORE UPDATE OF state ON feishu_outbox WHEN NEW.state='confirmed' BEGIN SELECT RAISE(ABORT,'receipt failure'); END");
    await f.incoming("/pair"); await f.drain(); expect(f.sent).toHaveLength(1);
    expect(f.gateway.store.database.prepare("SELECT state FROM feishu_outbox").get()).toEqual({state:"unknown"});
  });
  it("send timeout freezes unknown even if a late success arrives, without automatic replay",async()=>{
    const f=await setup();await f.request({action:"enable",enabled:true});
    let release!:(value:SendResult)=>void;
    const send=vi.spyOn(f.transport,"send").mockImplementation(()=>new Promise<SendResult>(resolve=>{release=resolve;}));
    await f.dispatcher.invoke(event("/pair"),{needCheck:false});
    vi.useFakeTimers({toFake:["setTimeout","clearTimeout"]});
    try {
      f.channel.tick();await vi.advanceTimersByTimeAsync(15001);await f.channel.settled();
      expect(f.gateway.store.database.prepare("SELECT state,reason FROM feishu_outbox").get()).toEqual({state:"unknown",reason:"send_timeout"});
      release({state:"confirmed",messageId:"late-platform-success"});await Promise.resolve();await f.drain();
      expect(f.gateway.store.database.prepare("SELECT state,remote FROM feishu_outbox").get()).toEqual({state:"unknown",remote:null});
      expect(send).toHaveBeenCalledTimes(1);
    } finally {vi.useRealTimers();}
  });
  it("disable waits for the in-flight send and prevents another outbound call",async()=>{
    const f=await setup(); await f.request({action:"enable",enabled:true});
    let release!:()=>void; const pending=new Promise<void>(resolve=>{release=resolve;}); let sends=0;
    f.transport.send=async()=>{sends++;await pending;return {state:"unknown",reason:"closed_in_flight"};};
    const wire=event("/pair"); await f.dispatcher.invoke(wire,{needCheck:false}); f.channel.tick();
    await new Promise(resolve=>setTimeout(resolve,5));
    const disabling=f.request({action:"enable",enabled:false}); release(); expect((await disabling).status).toBe(200);
    await expect(f.dispatcher.invoke(event("/tasks"),{needCheck:false})).rejects.toThrow("旧渠道连接已失效");
    await f.drain();expect(sends).toBe(1);
  });
  it("generic pairing cannot bypass IM explicit grants",async()=>{
    const f=await setup();await f.request({action:"enable",enabled:true});await f.incoming("/pair");
    const h=await (await f.request()).json() as {pending_pairings:Array<{code:string}>};
    const response=await fetch(f.gateway.address().url+`/v1/pairings/${h.pending_pairings[0]!.code}/approve`,{method:"POST",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json"},body:JSON.stringify({role:"surface",target:"web-surface",scopes:["activity:view"]})});
    expect(response.status).toBe(409);
    expect(f.gateway.store.listDevices()).toHaveLength(0);
  });
  it("the stable request survives an inbox commit failure without a second submit or lost whitespace",async()=>{
    const f=await bound(); const input=(f.channel as unknown as {ports:{input:AgentInput;controlReceipt:()=>string;controlAllowed:()=>boolean}}).ports;
    input.controlAllowed=()=>true;
    input.controlReceipt=()=>"synthetic-one-session-receipt";
    const project=input.input.register({name:"fixture",cwd:f.directory,endpoint:"ws://127.0.0.1:19998",exclusive_runtime:true});
    input.input.grant({device_id:f.binding.device,project_id:project.id,steer:false,expires_at:Date.now()+60000});
    // Prevent a model call; this test exercises the SQLite submit boundary only.
    vi.spyOn(input.input,"tick").mockImplementation(()=>{});
    const db=f.gateway.store.database;
    db.exec("CREATE TRIGGER fixture_inbox_failure BEFORE UPDATE OF state ON feishu_inbox WHEN NEW.state='done' BEGIN SELECT RAISE(ABORT,'inbox finish failure'); END");
    await f.incoming(`/new ${project.id} first  line\n  second`);
    expect(db.prepare("SELECT count(*) n FROM agent_messages").get()).toEqual({n:1});
    expect(db.prepare("SELECT text FROM agent_messages").get()).toEqual({text:"first  line\n  second"});
    expect(db.prepare("SELECT count(*) n FROM feishu_commands").get()).toEqual({n:1});
    db.exec("DROP TRIGGER fixture_inbox_failure"); (f.channel as unknown as {retryAfter:number}).retryAfter=0; await f.drain();
    expect(db.prepare("SELECT count(*) n FROM agent_messages").get()).toEqual({n:1});
    expect(db.prepare("SELECT count(*) n FROM feishu_control_trials").get()).toEqual({n:1});
    expect(db.prepare("SELECT state FROM feishu_inbox ORDER BY rowid DESC LIMIT 1").get()).toEqual({state:"done"});
    expect(f.sent.at(-1)?.content).toContain("持久受理");
  });
  it("backlog fault closes the channel and explicit recovery resets subscriptions",async()=>{
    const f=await bound();await f.incoming("/subscribe on");
    f.gateway.store.database.prepare("INSERT INTO feishu_faults VALUES ('backlog_overflow',?)").run(Date.now()); await f.drain();
    const h=await (await f.request()).json() as {enabled:boolean;failure:string};expect(h).toMatchObject({enabled:false,failure:"notification_history_incomplete"});
    await f.request({action:"enable",enabled:false});expect((await f.request({action:"acknowledge_gap"})).status).toBe(200);
    expect(f.channel.storage.binding(f.binding.id).subscribed).toBe(0);
    expect((await f.request({action:"enable",enabled:true})).status).toBe(200);await f.incoming("/tasks");expect(f.sent.at(-1)?.content).toContain("暂无");
  });
  it("restart freezes sending as unknown and retains dedupe without replay",async()=>{
    const f=await setup();await f.request({action:"enable",enabled:true});const wire=await f.incoming("/pair");
    f.gateway.store.database.prepare("UPDATE feishu_outbox SET state='sending',remote=NULL").run();
    await f.gateway.stop();
    let received:((value:unknown)=>void)|undefined;let sends=0;
    const restored=new Gateway(f.config,{feishuFactory:async()=>({async start(fn){received=fn;},async send(){sends++;return {state:'unknown',reason:'unexpected'};},close(){},status(){return 'connected';}})});
    cleanup.push(()=>restored.stop());await restored.start();
    const channel=(restored as unknown as {feishu:FeishuChannel}).feishu;
    for(let i=0;i<3;i++){await new Promise(resolve=>setTimeout(resolve,10));channel.tick();await channel.settled();}
    expect(restored.store.database.prepare("SELECT state FROM feishu_outbox").get()).toEqual({state:"unknown"});
    expect(received).toBeDefined();
    const dispatcher=new EventDispatcher({logger:{trace(){},debug(){},info(){},warn(){},error(){}}}).register({"im.message.receive_v1":value=>received!(value)});
    await dispatcher.invoke(wire,{needCheck:false});channel.tick();await channel.settled();expect(sends).toBe(0);
  });
});

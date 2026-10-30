import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { WebSocket } from "ws";
import { expect, it } from "vitest";
import { DeviceClient } from "../packages/client/src/client.js";
import { DeviceSession } from "../packages/client/src/session.js";
import { parseQueryGrant } from "../apps/gateway/src/authorization.js";
import { r6Gateway, Inbox } from "./helpers/r6-gateway.js";
import type { Activity } from "../src/types.js";
function activity(status: Activity["status"] = "unread", size=100): Activity {
  const now=new Date().toISOString();return {schema_version:"1.1.0",id:randomUUID(),owner:"owner",correlation_id:randomUUID(),title:"synthetic",body:"x".repeat(size),source:{id:"allowed",kind:"source"},urgency:"normal",sensitivity:"low",presentation_request:"full",actions:[],status,created_at:now,updated_at:now,read_at:status==="read"?now:null,dismissed_at:null,deliveries:[]};
}
it("negotiated client receives no duplicate WS body and confirms only actually received eligible pages once", async () => {
  const f=await r6Gateway();let socket:WebSocket|undefined,session:DeviceSession|undefined;
  try {
    const pair=await f.pair("paged-device",["activity:view"]);pair.socket.terminate();await once(pair.socket,"close");
    const store=f.gateway.store;f.gateway.authorization.replace(pair.id,parseQueryGrant({source_ids:["allowed"],activity_ids:[],source_keys:[],include_history:true}));
    store.runInTransaction(()=>{for(let i=0;i<55;i++)store.createActivity(activity());});const historical=activity("read");store.createActivity(historical);
    const frames:Array<Record<string,unknown>>=[],calls:Record<string,number>={};let receiptRequest:RequestInit|undefined;
    const client=new DeviceClient({baseUrl:f.url,fetch:async(input,init)=>{const path=new URL(String(input)).pathname;calls[path]=(calls[path]??0)+1;if(path==="/v2/sync/received")receiptRequest=init;return fetch(input,init);}});
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error("paged sync deadline")),5000);
      session=new DeviceSession({client,id:pair.id,label:pair.id,identity:{id:pair.id,token:pair.token},saveIdentity:()=>{},changed:value=>{if(value.state==="revoked"){clearTimeout(timer);reject(Error(value.message));}},synchronized:()=>{clearTimeout(timer);resolve();},socket:url=>{socket=new WebSocket(url);socket.on("message",bytes=>frames.push(JSON.parse(bytes.toString()) as Record<string,unknown>));return socket as unknown as globalThis.WebSocket;}});session.start();
    });
    expect(frames.find(frame=>frame.type==="sync")?.activities).toEqual([]);
    expect(client.cache.list()).toHaveLength(56);expect(calls["/v2/sync/snapshot"]).toBe(2);expect(calls["/v2/sync/received"]).toBe(1);expect(calls["/v2/sync/delta"]).toBeLessThanOrEqual(3);
    expect(store.database.prepare("SELECT COUNT(*) AS n FROM deliveries WHERE surface_id=?").get(pair.id)).toEqual({n:55});
    expect(store.getActivity(historical.id)?.deliveries).toEqual([]);
    const before=store.database.prepare("SELECT COUNT(*) AS n FROM events").get();
    const replay=await fetch(f.url+"/v2/sync/received",receiptRequest);expect(replay.status).toBe(200);await replay.json();
    expect(store.database.prepare("SELECT COUNT(*) AS n FROM events").get()).toEqual(before);
    const captured=JSON.parse(String(receiptRequest!.body)) as {receipts:string[]};
    const tampered=await fetch(f.url+"/v2/sync/received",{...receiptRequest,body:JSON.stringify({receipts:[captured.receipts[0]!.slice(0,-2)+"xx"]})});expect(tampered.status).toBe(403);await tampered.json();
    // Pause an authenticated receipt halfway through its body, then close its WS generation.
    const protocol = (f.gateway as unknown as { protocol: { requireSyncSession(id:string, token:string): unknown } }).protocol;
    const originalCheck = protocol.requireSyncSession; let entered!: () => void;
    const bodyStarted = new Promise<void>(resolve => { entered = resolve; });
    protocol.requireSyncSession = function(id, token) { const result = originalCheck.call(this,id,token); entered(); return result; };
    const body = String(receiptRequest!.body);
    let pending!: ReturnType<typeof httpRequest>;
    const responseStatus = new Promise<number>((resolve,reject) => {
      pending = httpRequest(f.url+"/v2/sync/received", { method:"POST", headers:Object.fromEntries(new Headers(receiptRequest!.headers)) }, response => { response.resume(); response.on("end",()=>resolve(response.statusCode!)); });
      pending.on("error",reject); pending.write(body.slice(0,body.length/2));
    });
    try {
      await bodyStarted; session!.stop(); await once(socket!,"close");
      pending.end(body.slice(body.length/2)); expect(await responseStatus).toBe(409);
    } finally { protocol.requireSyncSession = originalCheck; pending.destroy(); }
    const late=await fetch(f.url+"/v2/sync/received",{...receiptRequest,signal:AbortSignal.timeout(3000)});expect(late.status).toBe(409);await late.json();
    expect(store.database.prepare("SELECT COUNT(*) AS n FROM events").get()).toEqual(before);
  }finally{session?.stop();socket?.terminate();await f.close();}
});

it("legacy hello stays unchanged and oversize legacy sync fails explicitly before marking delivery",async()=>{
  const f=await r6Gateway();let socket:WebSocket|undefined;
  try{
    const pair=await f.pair("legacy-limit",["activity:view"]);pair.socket.terminate();await once(pair.socket,"close");
    f.gateway.authorization.replace(pair.id,parseQueryGrant({source_ids:["allowed"],activity_ids:[],source_keys:[],include_history:true}));
    f.gateway.store.runInTransaction(()=>{for(let i=0;i<2200;i++)f.gateway.store.createActivity(activity("unread",4000));});
    socket=new WebSocket(f.url.replace("http","ws")+"/ws");const inbox=new Inbox(socket),hello=await inbox.next("hello");expect(hello.capabilities).not.toContain("paged_sync_v1");
    const closed=once(socket,"close");socket.send(JSON.stringify({type:"auth",device_id:pair.id,token:pair.token,protocol_version:"1.1.0",capabilities:["device_profile","presentation_tiers"]}));
    expect((await inbox.next("error")).code).toBe("sync_requires_upgrade");expect((await closed)[0]).toBe(1009);
    expect(f.gateway.store.database.prepare("SELECT COUNT(*) AS n FROM deliveries WHERE surface_id=?").get(pair.id)).toEqual({n:0});
  }finally{socket?.terminate();await f.close();}
});

it("a legacy client can authenticate after the same device previously negotiated paged sync", async () => {
  const f=await r6Gateway();let modern:WebSocket|undefined,legacy:WebSocket|undefined;
  try {
    const pair=await f.pair("legacy-return",["activity:view"]);pair.socket.terminate();await once(pair.socket,"close");
    modern=new WebSocket(f.url.replace("http","ws")+"/ws?paged_sync=1");const next=new Inbox(modern);const hello=await next.next("hello");
    expect(hello.capabilities).toContain("paged_sync_v1");
    modern.send(JSON.stringify({type:"auth",device_id:pair.id,token:pair.token,protocol_version:"1.1.0",capabilities:["device_profile","presentation_tiers","paged_sync_v1"]}));
    await next.next("auth.ok");expect(f.gateway.store.getDevice(pair.id)?.capabilities).toContain("paged_sync_v1");
    modern.terminate();await once(modern,"close");
    legacy=new WebSocket(f.url.replace("http","ws")+"/ws");const inbox=new Inbox(legacy);expect((await inbox.next("hello")).capabilities).not.toContain("paged_sync_v1");
    legacy.send(JSON.stringify({type:"auth",device_id:pair.id,token:pair.token}));
    expect((await inbox.next("auth.ok")).capabilities).not.toContain("paged_sync_v1");expect((await inbox.next("sync")).activities).toEqual([]);
  }finally{modern?.terminate();legacy?.terminate();await f.close();}
});

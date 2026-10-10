import { writePrivateFileExclusive } from "../src/private-fs.js";
import { createBackup, prepareRestore } from "../src/backup.js";
import { Store } from "../src/store.js";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request as httpRequest } from "node:http";
import { parse, stringify } from "yaml";
import { Ajv2020 } from "ajv/dist/2020.js";
import formatsModule, { type FormatsPlugin } from "ajv-formats";
const addFormats = formatsModule as unknown as FormatsPlugin;
import { sourceDeliveryJcs, strictSourceJson, validateSourceDelivery, type SourceDeliveryRequest } from "../protocol/src/source-delivery.js";
import { Gateway } from "../src/gateway.js";
import { SqliteSourceDeliveryRepository } from "../apps/gateway/src/adapters/sqlite/source-delivery.js";
import { SourceDeliveryService, SOURCE_DELIVERY_LIMITS } from "../apps/gateway/src/modules/source-delivery/application/service.js";
import { quarantineRestoredWork } from "../apps/gateway/src/adapters/sqlite/restore.js";
import { sourceDeliveryConfigFile, sourceDeliveryIdentity, validateSourceDeliveryConfig } from "../apps/gateway/src/adapters/source-delivery/config.js";
const base = "protocol/docs/contracts/source-delivery/";
const fixtures = JSON.parse(readFileSync(base + "fixtures.json", "utf8")) as { positive: SourceDeliveryRequest[]; negative: Array<{name: string; raw: string; code: string}> };
const original = fixtures.positive[0]!;
const tokenA = Buffer.alloc(32, 1).toString("base64url"), tokenB = Buffer.alloc(32, 2).toString("base64url");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const sources = [{ sourceId: "fixture-source", tokenSha256: hash(tokenA), enabled: true }, { sourceId: "fixture-other", tokenSha256: hash(tokenB), enabled: true }];
const dirs: string[] = [], gateways: Gateway[] = [];
function pairFixtureDevice(store: Store, digest: string): string {
  const id=randomUUID(),code=randomUUID(),now=new Date().toISOString();
  store.createPairing({code,device_id:id,label:"B1 fixture device",requested_at:now,expires_at:new Date(Date.now()+60000).toISOString(),approved_at:null,
    requested_protocol_version:null,requested_capabilities:null,requested_profile:null});
  store.approvePairing(code,"surface","web-surface",["activity:view"],digest,now);return id;
}
afterEach(async () => { for (const g of gateways.splice(0)) await g.stop(); for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
async function fixture(transport: "node" | "fastify" = "node", dir?: string, configured = sources) {
  dir ??= mkdtempSync(join(tmpdir(), "anyvia-b1-")); if (!dirs.includes(dir)) dirs.push(dir);
  const inventory = parse(readFileSync("devices.yaml", "utf8"));
  const source = inventory.providers.find((p: { id: string }) => p.id === "webhook");
  inventory.providers.push({ ...source, id: "fixture-source" }, { ...source, id: "fixture-other" });
  writeFileSync(join(dir,"inventory.yaml"),stringify(inventory),{mode:0o600});
  const gateway = new Gateway({ host:"127.0.0.1", port:0, databasePath:join(dir,"state.sqlite"), eventLogPath:join(dir,"events.jsonl"), providerInventoryPath:join(dir,"inventory.yaml"),
    sourceToken:"old-source-fixture-only-0123456789",ownerToken:"owner-fixture-only-0123456789012",pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,
    quota:{command:null,official:false,claudeUsageFile:null,intervalMs:300000,timeoutMs:1000,staleMs:900000},
    sourceDeliveries:{sources:configured} }, {transport});
  gateways.push(gateway); const address=await gateway.start(); const repository=new SqliteSourceDeliveryRepository(gateway.store);
  const epoch=repository.epoch().epoch;
  const body={...original,createdAt:new Date(Date.now()-1000).toISOString(),acceptBefore:new Date(Date.now()+3600000).toISOString()};
  async function request(id: string, method="PUT", payload: unknown=body, token=tokenA, override: Record<string,string>={}) {
    return fetch(`${address.url}/v2/source-deliveries/${id}`,{method,redirect:"error",headers:{Authorization:`Bearer ${token}`,"Anyvia-Receiver-Epoch":epoch,"Content-Type":"application/json",...override},...(method==="GET"?{}:{body:typeof payload==="string"?payload:JSON.stringify(payload)})});
  }
  const publish=vi.fn(async () => {});
  const service=new SourceDeliveryService(repository,gateway.activities,id=>gateway.authorization.enabled("source",id),publish);
  return {gateway,repository,epoch,address,request,body,dir,service,publish};
}
describe("B1 strict contract and JCS", () => {
  it.each(fixtures.negative)("rejects $name", f => { expect(() => validateSourceDelivery(strictSourceJson(Buffer.from(f.raw)))).toThrow(f.code); });
  it("rejects invalid UTF-8, BOM, trailing JSON and excessive nesting", () => {
    for (const bytes of [Buffer.from([0xc0,0xaf]),Buffer.from('\ufeff{}'),Buffer.from('{}{}'),Buffer.from('['.repeat(18)+'0'+']'.repeat(18))]) expect(()=>strictSourceJson(bytes)).toThrow("invalid_request");
  });
  it("matches language-neutral canonical bytes and digests", () => {
    const vectors=JSON.parse(readFileSync(base+"jcs-vectors.json","utf8")) as Array<{input:unknown;canonical:string;canonicalUtf8Hex:string;payloadDigest:string}>;
    for(const v of vectors){const canonical=sourceDeliveryJcs(v.input);expect(canonical).toBe(v.canonical);expect(Buffer.from(canonical).toString("hex")).toBe(v.canonicalUtf8Hex);expect("sha256:"+hash(canonical)).toBe(v.payloadDigest);}
    expect(()=>sourceDeliveryJcs(NaN)).toThrow();expect(()=>sourceDeliveryJcs("\udfff")).toThrow();
  });
  it("keeps Unicode code point limits and whitespace without normalization",()=>{
    expect(validateSourceDelivery({...original,notice:{...original.notice,title:"😀".repeat(200)}}).notice.title).toHaveLength(400);
    expect(validateSourceDelivery(original).notice.title).toBe(original.notice.title);
    expect(()=>validateSourceDelivery({...original,acceptBefore:original.createdAt})).toThrow();
    expect(()=>validateSourceDelivery({...original,acceptBefore:"2026-10-02T00:00:00.001Z"})).toThrow();
  });
  it("validates frozen schemas and denies extension fields",()=>{
    const ajv=new Ajv2020({strict:true});addFormats(ajv);
    const validate=ajv.compile(JSON.parse(readFileSync(base+"request.schema.json","utf8")));
    expect(validate(original)).toBe(true);expect(validate({...original,owner:"injected"})).toBe(false);
  });
  it("validates dedicated hashed configuration and credentials",()=>{
    expect(sourceDeliveryIdentity(validateSourceDeliveryConfig({sources}),`Bearer ${tokenA}`)).toBe("fixture-source");
    expect(()=>sourceDeliveryIdentity({sources},"Bearer owner")).toThrow("authentication_failed");
    expect(()=>validateSourceDeliveryConfig({sources:[sources[0],sources[0]]})).toThrow();
  });
  it("parses configuration bytes without replacing invalid UTF-8",()=>{
    const dir=mkdtempSync(join(tmpdir(),"anyvia-b1-config-"));dirs.push(dir);
    const file=join(dir,"sources.json"), bytes=Buffer.from(JSON.stringify({sources}));
    writePrivateFileExclusive(file,bytes);expect(sourceDeliveryConfigFile(file)).toEqual({sources});
    bytes[bytes.indexOf("fixture-source")]=0xff;writeFileSync(file,bytes);
    expect(()=>sourceDeliveryConfigFile(file)).toThrow("invalid_request");
  });
});
describe("B1 receiver",()=>{
  it("refuses a device credential at startup, including revoked devices",async()=>{
    const f=await fixture(),device=pairFixtureDevice(f.gateway.store,hash(tokenA));
    f.gateway.store.revokeDevice(device,new Date().toISOString());await f.gateway.stop();
    // 启动清理是否包装 cause 取决于本次创建资源；两种情况下都必须因凭据串用而拒绝。
    let failure: unknown;
    try { await fixture("node",f.dir); } catch (error) { failure=error; }
    expect(failure).toBeInstanceOf(Error);
    const messages:string[]=[];let cursor:unknown=failure;
    for(let depth=0;depth<4&&cursor instanceof Error;depth++){messages.push(cursor.message);cursor=cursor.cause;}
    expect(messages).toContain("source-delivery credentials must be dedicated");
  });
  it("blocks runtime device credential collisions without changing receipts or device grants",async()=>{
    const f=await fixture(),id=randomUUID();expect((await f.request(id)).status).toBe(201);
    const device=pairFixtureDevice(f.gateway.store,hash(tokenA)),before=f.gateway.store.getDevice(device);
    expect((await f.request(id,"GET")).status).toBe(403);expect((await f.request(randomUUID())).status).toBe(403);
    expect(f.gateway.store.getDevice(device)).toEqual(before);expect(f.repository.count()).toBe(1);
    expect((await f.request(randomUUID(),"PUT",f.body,tokenB)).status).toBe(201);
    expect(f.gateway.store.getDevice(device)).toEqual(before);expect(f.repository.count()).toBe(2);
  });
  it.each(["owner-fixture-only-0123456789012","old-source-fixture-only-0123456789"])("rejects reserved credential configuration %s",async token=>{
    await expect(fixture("node",undefined,[{...sources[0]!,tokenSha256:hash(token)}])).rejects.toMatchObject({cause:{message:"source-delivery credentials must be dedicated"}});
  });
  it.each(["node","fastify"] as const)("keeps one durable Activity when the client loses its PUT response on %s",async transport=>{
    const f=await fixture(transport),id=randomUUID(),accept=SourceDeliveryService.prototype.accept;
    let req: ReturnType<typeof httpRequest>;
    const spy=vi.spyOn(SourceDeliveryService.prototype,"accept").mockImplementationOnce(function(this: SourceDeliveryService,...args){
      const result=accept.apply(this,args);req.destroy();return result;
    });
    try {
      await new Promise<void>((resolve,reject)=>{
        req=httpRequest(`${f.address.url}/v2/source-deliveries/${id}`,{method:"PUT",headers:{Authorization:`Bearer ${tokenA}`,"Anyvia-Receiver-Epoch":f.epoch,"Content-Type":"application/json"}},res=>{res.resume();reject(new Error("fixture expected lost response"));});
        req.on("error",()=>resolve());req.end(JSON.stringify(f.body));
      });
    } finally {spy.mockRestore();}
    expect(f.gateway.activities.list(true)).toHaveLength(1);expect(f.repository.count()).toBe(1);
    const get=await f.request(id,"GET");expect(get.status).toBe(200);const receipt=await get.json();
    const retry=await f.request(id);expect(retry.status).toBe(200);expect(await retry.json()).toEqual(receipt);
    expect(f.gateway.activities.list(true)).toHaveLength(1);expect(f.repository.count()).toBe(1);
  });
  it.each(["node","fastify"] as const)("isolates sources, persists concurrent idempotency and closed responses on %s",async transport=>{
    const f=await fixture(transport),id=randomUUID();
    const responses=await Promise.all(Array.from({length:8},()=>f.request(id)));
    expect(responses.filter(r=>r.status===201)).toHaveLength(1);expect(responses.filter(r=>r.status===200)).toHaveLength(7);
    const receipts=await Promise.all(responses.map(r=>r.json()));for(const r of receipts)expect(r).toEqual(receipts[0]);
    expect(f.gateway.activities.list(true)).toHaveLength(1);
    expect((await f.request(id,"PUT",{...f.body,sourceRef:"other"})).status).toBe(409);
    expect((await f.request(id,"GET",undefined,tokenB)).status).toBe(404);
    const other=await f.request(id,"PUT",f.body,tokenB);expect(other.status).toBe(201);expect(f.gateway.activities.list(true)).toHaveLength(2);
    const get=await f.request(id,"GET");expect(get.headers.get("cache-control")).toBe("no-store");expect(await get.json()).toEqual(receipts[0]);
    for(const name of ["receipt","query"]){const ajv=new Ajv2020({strict:true});addFormats(ajv);expect(ajv.compile(JSON.parse(readFileSync(base+name+".schema.json","utf8")))(receipts[0])).toBe(true);}
  });
  it("rechecks identity, management switch and inventory, and denies legacy credentials",async()=>{
    const f=await fixture(),id=randomUUID();expect((await f.request(id)).status).toBe(201);
    f.gateway.authorization.setEnabled("source","fixture-source",false);
    expect((await f.request(id,"GET")).status).toBe(403);expect((await f.request(randomUUID())).status).toBe(403);
    expect((await f.request(id,"GET",undefined,"old-source-fixture-only-0123456789")).status).toBe(401);
    expect((await f.request(id,"GET",undefined,"owner-fixture-only-0123456789012")).status).toBe(401);
    const missing=await fixture("node",undefined,[{...sources[0]!,sourceId:"missing-source"}]);expect((await missing.request(randomUUID())).status).toBe(403);expect(missing.gateway.activities.list(true)).toHaveLength(0);
    const disabled=await fixture("node",undefined,[{...sources[0]!,enabled:false}]);expect((await disabled.request(randomUUID())).status).toBe(403);
  });
  it("checks exact literal Host, Origin, epoch, query, GET body and media",async()=>{
    const f=await fixture(),id=randomUUID();
    for(const header of [{Host:`localhost:${f.address.port}`},{Host:`127.0.0.1.evil:${f.address.port}`},{Origin:f.address.url}]) {
      const status = await new Promise<number>((resolve,reject) => { const req=httpRequest(`${f.address.url}/v2/source-deliveries/${id}`, {method:"PUT",headers:{Authorization:`Bearer ${tokenA}`,"Anyvia-Receiver-Epoch":f.epoch,"Content-Type":"application/json",...header}},res=>{res.resume();res.on("end",()=>resolve(res.statusCode!));});req.on("error",reject);req.end(JSON.stringify(f.body)); });
      expect(status).toBe(403);
    }
    expect((await f.request(id,"PUT",f.body,tokenA,{"Anyvia-Receiver-Epoch":randomUUID()})).status).toBe(409);
    expect((await f.request(id+"?query=1")).status).toBe(400);
    expect((await f.request(id.toUpperCase())).status).toBe(400);
    expect((await f.request(id,"PUT",f.body,tokenA,{"Content-Type":"text/plain"})).status).toBe(415);
    expect((await f.request(id,"PUT",f.body,tokenA,{"Content-Encoding":"gzip"})).status).toBe(415);
    expect((await f.request(id,"PUT","x".repeat(65537))).status).toBe(413);
    expect((await f.request(id,"PUT",JSON.stringify({...f.body,source:{id:"fixture-other"}}))).status).toBe(400);
    expect(f.gateway.activities.list(true)).toHaveLength(0);
  });
  it("limits chunked bodies independent of Content-Length",async()=>{
    const f=await fixture();
    const status=await new Promise<number>((resolve,reject)=>{const req=httpRequest(`${f.address.url}/v2/source-deliveries/${randomUUID()}`,{method:"PUT",headers:{Authorization:`Bearer ${tokenA}`,"Anyvia-Receiver-Epoch":f.epoch,"Content-Type":"application/json","Transfer-Encoding":"chunked"}},res=>{res.resume();res.on("end",()=>resolve(res.statusCode!));});req.on("error",reject);req.write("x".repeat(32768));req.end("x".repeat(32769));});
    expect(status).toBe(413);expect(f.gateway.activities.list(true)).toHaveLength(0);
  });
  it.each(["node","fastify"] as const)("rejects fixed-length and chunked GET bodies on %s",async transport=>{
    const f=await fixture(transport),id=randomUUID();
    for(const framing of [{"Content-Length":"2"},{"Transfer-Encoding":"chunked"}]){
      const result=await new Promise<{status:number;body:string}>((resolve,reject)=>{
        const req=httpRequest(`${f.address.url}/v2/source-deliveries/${id}`,{method:"GET",headers:{Authorization:`Bearer ${tokenA}`,"Anyvia-Receiver-Epoch":f.epoch,...framing}},res=>{
          let body="";res.setEncoding("utf8");res.on("data",chunk=>{body+=chunk;});res.on("end",()=>resolve({status:res.statusCode!,body}));
        });req.on("error",reject);req.end("{}");
      });
      expect(result.status).toBe(400);expect(JSON.parse(result.body)).toEqual({protocol:"anyvia.source-delivery/1",code:"invalid_request"});
    }
    expect(f.gateway.activities.list(true)).toHaveLength(0);expect(f.repository.count()).toBe(0);
  });
  it("recovers an enabled source behind a full batch of disabled pending rows",async()=>{
    const f=await fixture(),disabled=f.service.accept("fixture-source",f.epoch,randomUUID(),f.body);
    f.gateway.store.runInTransaction(()=>{for(let i=1;i<65;i++)f.repository.insert({...disabled.receipt,deliveryId:randomUUID()},"fixture-disabled-event");});
    const enabled=f.service.accept("fixture-other",f.epoch,randomUUID(),f.body);
    f.gateway.authorization.setEnabled("source","fixture-source",false);
    await f.service.pump();expect(f.publish).toHaveBeenCalledTimes(1);
    expect(f.publish).toHaveBeenCalledWith(expect.objectContaining({id:enabled.receipt.activityId}),expect.any(Object));
    expect(f.repository.find("fixture-other",enabled.receipt.deliveryId)?.state).toBe("published");
    expect(f.repository.pending()).toHaveLength(64);expect(f.repository.find("fixture-source",disabled.receipt.deliveryId)?.state).toBe("pending");
    await f.service.pump();expect(f.publish).toHaveBeenCalledTimes(1);
  });
  it("commits Activity, receipt and responsibility atomically; recovers before routing, never replays unknown",async()=>{
    const f=await fixture(),id=randomUUID();
    const insert=vi.spyOn(f.repository,"insert").mockImplementationOnce(()=>{throw new Error("fixture failure");});
    expect(()=>f.service.accept("fixture-source",f.epoch,id,f.body)).toThrow("history_unavailable");expect(f.gateway.activities.list(true)).toHaveLength(0);expect(f.repository.find("fixture-source",id)).toBeNull();insert.mockRestore();
    const accepted=f.service.accept("fixture-source",f.epoch,id,f.body);expect(f.publish).not.toHaveBeenCalled();
    await f.gateway.stop();const reopened=await fixture("node",f.dir);expect(reopened.epoch).toBe(f.epoch);
    expect(reopened.service.get("fixture-source",f.epoch,id)).toEqual(accepted.receipt);
    expect(reopened.repository.find("fixture-source",id)?.state).toBe("published");
    await reopened.service.pump();expect(reopened.publish).not.toHaveBeenCalled();
    const unknown=randomUUID();reopened.service.accept("fixture-source",f.epoch,unknown,f.body);reopened.repository.claim("fixture-source",unknown);
    const after=new SqliteSourceDeliveryRepository(reopened.gateway.store);expect(after.find("fixture-source",unknown)?.state).toBe("unknown");
    await reopened.service.pump();expect(reopened.publish).not.toHaveBeenCalled();
  });
  it("preserves receipts after expiry, read/dismiss and removal, with no ACK or callback",async()=>{
    const f=await fixture();let now=Date.now();const s=new SourceDeliveryService(f.repository,f.gateway.activities,()=>true,f.publish,()=>now),id=randomUUID();
    const a=s.accept("fixture-source",f.epoch,id,f.body);now=Date.parse(f.body.acceptBefore)+1;
    expect(s.accept("fixture-source",f.epoch,id,f.body)).toEqual({status:200,receipt:a.receipt});expect(()=>s.accept("fixture-source",f.epoch,randomUUID(),f.body)).toThrow("acceptance_expired");
    f.gateway.activities.markRead(a.receipt.activityId,"fixture-surface");f.gateway.activities.dismiss(a.receipt.activityId,"fixture-surface");
    expect(s.get("fixture-source",f.epoch,id)).toEqual(a.receipt);expect(f.gateway.activities.listReplies()).toHaveLength(0);
    f.gateway.store.database.prepare("DELETE FROM activities WHERE id=?").run(a.receipt.activityId);
    expect(s.accept("fixture-source",f.epoch,id,f.body).status).toBe(200);expect(f.gateway.activities.list(true)).toHaveLength(0);
  });
  it.each(["before-routing", "after-claim"])("recovers real hard process termination at %s without duplicate Activity", async mode => {
    const f=await fixture(), id=randomUUID(); writeFileSync(join(f.dir,"request.json"),JSON.stringify(f.body),{mode:0o600});
    await f.gateway.stop();
    const child=spawnSync(process.execPath,["--import","tsx","tests/fixtures/source-delivery/crash-process.ts",f.dir,mode,id],{timeout:10000,env:{PATH:process.env.PATH!,CI:"true"},encoding:"utf8"});
    expect(child.error).toBeUndefined();expect(child.stderr).toBe("");expect(JSON.parse(child.stdout)).toEqual({mode,reached:true});
    if(process.platform === "win32"){expect(child.status).toBe(1);expect(child.signal).toBeNull();}
    else {expect(child.signal).toBe("SIGKILL");expect(child.status).toBeNull();}
    const reopened=await fixture("node",f.dir);
    const record=reopened.repository.find("fixture-source",id)!;
    expect(record.state).toBe(mode==="before-routing"?"published":"unknown");
    expect(reopened.gateway.activities.list(true)).toHaveLength(1);
    expect((await reopened.request(id,"PUT",f.body)).status).toBe(200);
    expect((await reopened.request(id,"GET")).status).toBe(200);
    expect(reopened.gateway.activities.list(true)).toHaveLength(1);
  });
  it("rotates a source credential without changing the namespace",async()=>{
    const f=await fixture(), id=randomUUID(), accepted=await (await f.request(id)).json();await f.gateway.stop();
    const token=Buffer.alloc(32,3).toString("base64url");
    const reopened=await fixture("node",f.dir,[{...sources[0]!,tokenSha256:hash(token)},sources[1]!]);
    expect((await reopened.request(id,"GET",undefined,tokenA)).status).toBe(401);
    const response=await reopened.request(id,"PUT",f.body,token);expect(response.status).toBe(200);expect(await response.json()).toEqual(accepted);
    expect(reopened.gateway.activities.list(true)).toHaveLength(1);
  });
  it("cannot use its credential for owner, device, source-observation or agent-control writes", async()=>{
    const f=await fixture();
    for(const path of ["/v2/owner/management","/v1/activities","/v2/source-observations","/v2/agent-control/projects","/v1/events"]){
      const response=await fetch(f.address.url+path,{method:path==="/v1/events"?"POST":"GET",headers:{Authorization:`Bearer ${tokenA}`,"Content-Type":"application/json"},...(path==="/v1/events"?{body:JSON.stringify({title:"fixture",body:"fixture"})}:{})});
      expect(response.ok).toBe(false);
    }
    expect(f.gateway.activities.list(true)).toHaveLength(0);
  });
  it("does not reopen a receiver after its ledger disappears",async()=>{
    const f=await fixture();f.gateway.store.database.exec("DROP TABLE source_deliveries");
    const repository=new SqliteSourceDeliveryRepository(f.gateway.store);expect(repository.epoch().available).toBe(false);
    expect(()=>f.service.get("fixture-source",f.epoch,randomUUID())).toThrow("history_unavailable");
  });
  it.each(["missing-row","invalid-epoch","invalid-availability"])("fails closed on %s without repairing or replaying history",async mode=>{
    const f=await fixture(),id=randomUUID(),accepted=f.service.accept("fixture-source",f.epoch,id,f.body);
    const db=f.gateway.store.database;
    if(mode==="missing-row")db.exec("DELETE FROM source_delivery_receiver");
    if(mode==="invalid-epoch")db.exec("UPDATE source_delivery_receiver SET epoch='corrupt'");
    if(mode==="invalid-availability")db.exec("UPDATE source_delivery_receiver SET available=2");
    expect(()=>new SqliteSourceDeliveryRepository(f.gateway.store)).toThrow("history_unavailable");
    expect(()=>f.service.get("fixture-source",f.epoch,id)).toThrow("history_unavailable");
    expect(()=>f.service.accept("fixture-source",f.epoch,randomUUID(),f.body)).toThrow("history_unavailable");
    await expect(f.service.pump()).rejects.toThrow("history_unavailable");expect(f.publish).not.toHaveBeenCalled();
    expect(f.repository.find("fixture-source",id)?.receipt).toEqual(accepted.receipt);
    expect(f.repository.count()).toBe(1);expect(f.gateway.activities.list(true)).toHaveLength(1);
    expect((db.prepare("SELECT count(*) AS n FROM source_delivery_receiver").get() as {n:number}).n).toBe(mode==="missing-row"?0:1);
  });
  it("quarantines restored history, rotates epoch, refuses old generation before writes",async()=>{
    const f=await fixture(),id=randomUUID();f.service.accept("fixture-source",f.epoch,id,f.body);
    const counts=quarantineRestoredWork(f.gateway.store.database);expect(counts.source_deliveries).toBe(1);
    const state=f.repository.epoch();expect(state.epoch).not.toBe(f.epoch);expect(state.available).toBe(false);
    expect(()=>f.service.accept("fixture-source",f.epoch,randomUUID(),f.body)).toThrow("receiver_epoch_mismatch");
    expect(()=>f.service.get("fixture-source",state.epoch,id)).toThrow("history_unavailable");expect(f.gateway.activities.list(true)).toHaveLength(1);
  });
  it("uses the supported backup/prepare-restore flow without rewriting its source",async()=>{
    const f=await fixture(),id=randomUUID();f.service.accept("fixture-source",f.epoch,id,f.body);await f.gateway.stop();
    const envFile=join(f.dir,".env");writePrivateFileExclusive(envFile,"\n");
    const backup=await createBackup({DOTENV_CONFIG_PATH:envFile,OCTO_DB_PATH:join(f.dir,"state.sqlite"),OCTO_EVENT_LOG:join(f.dir,"events.jsonl"),OCTO_DEVICES_PATH:join(f.dir,"inventory.yaml"),OCTO_BACKUP_DIR:join(f.dir,"backups")},process.cwd());
    const before=hash(readFileSync(join(backup.backup,"octoooo.sqlite")).toString("base64"));
    const restored=join(f.dir,"prepared");expect(prepareRestore(backup.backup,restored).status).toBe("prepared");
    expect(hash(readFileSync(join(backup.backup,"octoooo.sqlite")).toString("base64"))).toBe(before);
    const store=new Store(join(restored,"octoooo.sqlite"),undefined,{providerInventoryPath:join(f.dir,"inventory.yaml")});
    try {const repo=new SqliteSourceDeliveryRepository(store);expect(repo.epoch().available).toBe(false);expect(repo.epoch().epoch).not.toBe(f.epoch);expect(repo.find("fixture-source",id)).not.toBeNull();} finally {store.close();}
  });
  it("freezes rate and burst per source without blocking existing receipts",async()=>{
    const f=await fixture();let now=Date.now();const s=new SourceDeliveryService(f.repository,f.gateway.activities,()=>true,f.publish,()=>now),id=randomUUID();
    s.accept("fixture-source",f.epoch,id,f.body);for(let i=1;i<SOURCE_DELIVERY_LIMITS.burst;i++)s.accept("fixture-source",f.epoch,randomUUID(),f.body);
    expect(()=>s.accept("fixture-source",f.epoch,randomUUID(),f.body)).toThrow("rate_limited");expect(s.accept("fixture-source",f.epoch,id,f.body).status).toBe(200);
    expect(s.accept("fixture-other",f.epoch,randomUUID(),f.body).status).toBe(201);now+=100;expect(s.accept("fixture-source",f.epoch,randomUUID(),f.body).status).toBe(201);
  });
  it("enforces durable capacity at 10000 with intact tombstones",async()=>{
    const f=await fixture();const id=randomUUID(),accepted=f.service.accept("fixture-source",f.epoch,id,f.body);
    f.gateway.store.runInTransaction(()=>{for(let i=1;i<10000;i++)f.repository.insert({...accepted.receipt,deliveryId:randomUUID()},"fixture-capacity-event");});
    expect(f.repository.count()).toBe(10000);expect(()=>f.service.accept("fixture-source",f.epoch,randomUUID(),f.body)).toThrow("capacity_exhausted");expect(f.service.accept("fixture-source",f.epoch,id,f.body).status).toBe(200);expect(f.repository.count()).toBe(10000);
  });
});

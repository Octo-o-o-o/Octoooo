import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { mkdtempSync, rmSync } from "../src/test-support/fs-fixtures.js";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { Gateway } from "../src/gateway.js";
import { validOwnerHttpContract } from "@anyvia/contracts/owner";
const cleanup: Array<()=>Promise<void>>=[];
afterEach(async()=>{for(const action of cleanup.splice(0).reverse())await action();});
it("UPGRADE.T01.103 real gateway wires owner vault without widening legacy device/source authority",async()=>{
  const directory=mkdtempSync(join(tmpdir(),"anyvia-personal-http-"));
  const config={host:"127.0.0.1",port:0,databasePath:join(directory,"state.sqlite"),eventLogPath:join(directory,"events.jsonl"),
    providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:"source-token-0123456789abcdef",ownerToken:"owner-token-0123456789abcdefg",
    pairingTtlMs:60000,maxBodyBytes:128*1024,callback:null,ntfy:null};
  let gateway=new Gateway(config);const address=await gateway.start();
  cleanup.push(async()=>{await gateway.stop();rmSync(directory,{recursive:true,force:true});});
  async function request(path:string,body?:unknown,token=config.ownerToken){
    return fetch(address.url+"/v3/owner/personal/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
  }
  expect((await request("vault",undefined,config.sourceToken)).status).toBe(401);
  expect((await request("records?spaceId=unified")).status).toBe(423);
  const init=await request("vault",{action:"initialize",passphrase:"gateway-test-recovery-passphrase"});
  expect(init.status).toBe(200);expect(validOwnerHttpContract("personal-vault",await init.json())).toBe(true);
  const recordInput={record:{spaceId:"unified",kind:"preference",semanticKey:"language",text:"中文优先",
    source:{namespace:"owner",eventId:"e1",revision:1,actor:"owner",derivedFrom:[]},purposes:["delivery"],validUntil:null,caseId:null}};
  const created=await request("records",{ ...recordInput, expected: fixtureBoundary({ gateway }) });
  expect(created.status).toBe(201);const saved=await created.json();expect(validOwnerHttpContract("personal-record",saved)).toBe(true);
  const replay=await request("records",{ ...recordInput, expected: fixtureBoundary({ gateway }) });expect(await replay.json()).toEqual(saved);
  expect((await request("records?spaceId=unified").then(r=>r.json()) as {records:unknown[]}).records).toHaveLength(1);
  expect((await request("records",{ expected: fixtureBoundary({ gateway }), record:{...recordInput.record,text:"changed"}})).status).toBe(409);
  const read=await request("records?spaceId=unified");expect(read.headers.get("cache-control")).toContain("no-store");
  expect(validOwnerHttpContract("personal-records",await read.json())).toBe(true);
  await gateway.stop();gateway=new Gateway(config);const restarted=await gateway.start();
  const state=await fetch(restarted.url+"/v3/owner/personal/vault",{headers:{Authorization:`Bearer ${config.ownerToken}`}});
  expect(await state.json()).toMatchObject({initialized:true,state:"locked"});
});

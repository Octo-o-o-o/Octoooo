import { fixtureBoundary } from "./helpers/personal-write-fixture.js";
import { expect, it } from "vitest";
import { r6Gateway, owner, source } from "./helpers/r6-gateway.js";
import { dispatchEffectDigest } from "../apps/gateway/src/adapters/sqlite/personal-dispatch.js";
import { validOwnerHttpContract } from "@anyvia/contracts/owner";

it("UPGRADE.T05.120 owner queue is durable, effect-bound, separately authorized and never claims delivery",async()=>{
  const fixture=await r6Gateway();
  const request=(path:string,body?:unknown,token=owner)=>fixture.request(`/v3/owner/personal/${path}`,token,body===undefined?"GET":"POST",body);
  try {
    expect((await request("vault",{action:"initialize",passphrase:"dispatch gateway test recovery"})).status).toBe(200);
    const payload={method:"question",text:"Give a read-only status"};
    const grantInput={hostId:"local-host",connectionId:"codex-test",sessionId:"isolated-thread",nativeRequestId:null,
      spaceId:"unified",purpose:"question",recordIds:[],parameterDigest:dispatchEffectDigest(payload),expiresAt:Date.now()+60000,
      maxCalls:1,maxCostMicros:1000,costUnit:"USD-micro"};
    expect((await request("dispatch-grants",{ expected: fixtureBoundary(fixture), action:"create",grant:grantInput},source)).status).toBe(401);
    const grantResponse=await request("dispatch-grants",{ expected: fixtureBoundary(fixture), action:"create",grant:grantInput});expect(grantResponse.status).toBe(201);
    const grant=await grantResponse.json() as {id:string;revision:number};
    expect(validOwnerHttpContract("personal-dispatch-grant",grant)).toBe(true);
    const intent={id:"http-intent-1",grantId:grant.id,grantRevision:grant.revision,hostId:grantInput.hostId,connectionId:grantInput.connectionId,
      sessionId:grantInput.sessionId,nativeRequestId:null,recordRevisions:{},expiresAt:grantInput.expiresAt,maxCostMicros:1000,payload};
    const first=await request("dispatches",{ expected: fixtureBoundary(fixture), action:"enqueue",intent});expect(first.status).toBe(202);
    const queued=await first.json();
    expect(queued).toMatchObject({id:intent.id,state:"pending"});
    expect(validOwnerHttpContract("personal-dispatch",queued)).toBe(true);
    const retry=await request("dispatches",{ expected: fixtureBoundary(fixture), action:"enqueue",intent});expect(await retry.json()).toMatchObject({id:intent.id,state:"pending",revision:1});
    expect((await request("dispatches",{ expected: fixtureBoundary(fixture), action:"enqueue",intent:{...intent,payload:{...payload,text:"Different effect"}}})).status).toBe(409);
    const list=await request("dispatches"), listed=await list.json();expect(listed).toMatchObject({executionConnected:false,dispatches:[{id:intent.id,state:"pending"}]});
    expect(validOwnerHttpContract("personal-dispatches",listed)).toBe(true);
    expect(validOwnerHttpContract("personal-dispatches",{...listed as object,executionConnected:true})).toBe(false);
    expect((await request("dispatch-grants",{ expected: fixtureBoundary(fixture), action:"revoke",id:grant.id,revision:1})).status).toBe(200);
    const final=await request(`dispatches?id=${intent.id}`);expect(await final.json()).toMatchObject({state:"cancelled"});
  } finally {await fixture.close();}
});

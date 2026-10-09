import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { validOwnerHttpContract } from "@anyvia/contracts/owner";
import type { PersonalCase, PersonalCaseList } from "@anyvia/contracts/types";
import { owner, source, r6Gateway } from "./helpers/r6-gateway.js";
it.each(["node","fastify"] as const)("UPGRADE.T03.419 real %s Owner Case HTTP enforces scope, retries, revisions, control and erase",{timeout:30000},async transport=>{
 const f=await r6Gateway(undefined,{transport}),base="/v3/owner/personal/";
 const input={clientId:randomUUID(),spaceId:"unified",rawStatement:"private original",interpretation:"candidate only",expectations:["output"],hardConstraints:["禁止外发"]};
 try{
  expect((await f.request(base+"cases?spaceId=unified",source)).status).toBe(401);
  expect((await f.request(base+"cases",source,"POST",input)).status).toBe(401);
  expect((await f.request(base+"cases?spaceId=unified",owner)).status).toBe(423);
  expect((await f.request(base+"vault",owner,"POST",{action:"initialize",passphrase:"case-http-synthetic-recovery"})).status).toBe(200);
  const {nodeId,authorityEpoch,vaultGeneration,restrictionSequence}=await (await f.request(base+"vault",owner)).json();
  const expected={nodeId,authorityEpoch,vaultGeneration,restrictionSequence};Object.assign(input,{expected});
  const first=await f.request(base+"cases",owner,"POST",input);expect(first.status).toBe(200);const c=await first.json() as PersonalCase;expect(validOwnerHttpContract("personal-case",c)).toBe(true);
  // Deliberately discard one successful repeat response; retry must retain one original object.
  await (await f.request(base+"cases",owner,"POST",input)).arrayBuffer();const retry=await f.request(base+"cases",owner,"POST",input);expect((await retry.json() as PersonalCase).id).toBe(c.id);
  expect((await f.request(base+"cases",owner,"POST",{...input,rawStatement:"different"})).status).toBe(409);
  const page=await f.request(base+"cases?spaceId=unified",owner);expect(page.headers.get("cache-control")).toContain("no-store");const list=await page.json() as PersonalCaseList;expect(validOwnerHttpContract("personal-cases",list)).toBe(true);expect(list.cases).toHaveLength(1);
  expect((await f.request(base+"cases",owner,"POST",{...input,clientId:randomUUID(),actor:"representative"})).status).toBe(400);
  const change={expected,action:"amend",spaceId:c.spaceId,id:c.id,revision:1,input:{statement:"owner amendment",expectations:["updated"],hardConstraints:input.hardConstraints}};
  const edited=await f.request(base+"case-actions",owner,"POST",change);expect(edited.status).toBe(200);expect(validOwnerHttpContract("personal-case-action",await edited.json())).toBe(true);expect((await f.request(base+"case-actions",owner,"POST",change)).status).toBe(409);
  const history=await f.request(base+`case-history?spaceId=unified&id=${c.id}&limit=1`,owner);const h=await history.json() as {nextCursor:string};expect(validOwnerHttpContract("personal-case-history",h)).toBe(true);expect(h.nextCursor).toBeTruthy();
  const historical=await f.request(base+`case-version?spaceId=unified&id=${c.id}&revision=1`,owner);expect(validOwnerHttpContract("personal-case-version",await historical.json())).toBe(true);
  const paused=await f.request(base+"case-actions",owner,"POST",{expected,action:"pause",spaceId:c.spaceId,id:c.id,revision:2,reason:"本人暂停"});expect(paused.status).toBe(200);expect(await paused.json()).toMatchObject({state:"paused",remote:{state:"unknown"},executionConnected:false});
  expect((await f.request(base+`case-history?spaceId=unified&id=${c.id}&cursor=${encodeURIComponent(h.nextCursor)}`,owner)).status).toBe(409);
  const deleted=await f.request(base+"case-actions",owner,"POST",{expected,action:"delete",spaceId:c.spaceId,id:c.id,revision:3});expect(deleted.status).toBe(200);expect(validOwnerHttpContract("personal-case-action",await deleted.json())).toBe(true);
  expect((await f.request(base+"cases",owner,"POST",input)).status).toBe(409);expect((await f.request(base+`case-version?spaceId=unified&id=${c.id}&revision=1`,owner)).status).toBe(404);
 }finally{await f.close();}
});
it("UPGRADE.T03.421 Case response contract rejects UUID, empty required text and invented execution success",()=>{
 const value:PersonalCase={id:randomUUID(),spaceId:"unified",revision:1,state:"open",controlGeneration:1,hardConstraintsRevision:1,originOwner:{kind:"anyvia",nodeId:"node"},communicationHost:"owner",rawStatement:"task",interpretation:{text:"candidate",status:"candidate"},expectations:["result"],hardConstraints:["rule"],latestAmendment:{revision:1,text:"edit"},lastControlReason:"pause",remote:{state:"unknown",nativeRef:null},executionConnected:false,createdAt:1,updatedAt:1};
 expect(validOwnerHttpContract("personal-case",value)).toBe(true);
 for(const invalid of [{...value,id:"not-uuid"},{...value,spaceId:""},{...value,originOwner:{kind:"anyvia",nodeId:""}},{...value,rawStatement:""},{...value,expectations:[""]},{...value,hardConstraints:[""]},{...value,interpretation:{text:"",status:"candidate"}},{...value,latestAmendment:{revision:1,text:""}},{...value,lastControlReason:""},{...value,remote:{state:"completed",nativeRef:null}},{...value,executionConnected:true}])expect(validOwnerHttpContract("personal-case",invalid)).toBe(false);
});

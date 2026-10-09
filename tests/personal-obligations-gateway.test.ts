import { randomUUID } from "node:crypto";
import { expect,it } from "vitest";
import { validOwnerHttpContract } from "@anyvia/contracts/owner";
import { owner,source,r6Gateway } from "./helpers/r6-gateway.js";
it.each(["node","fastify"] as const)("UPGRADE.T03.433 real %s obligations preserve original boundary and require explicit close acceptance",{timeout:30000},async transport=>{
 const f=await r6Gateway(undefined,{transport}),base="/v3/owner/personal/";const send=(path:string,body:unknown)=>f.request(base+path,owner,"POST",body);
 try{
  await send("vault",{action:"initialize",passphrase:"obligation-http-synthetic-recovery"});
  const status=await (await f.request(base+"vault",owner)).json() as Record<string,unknown>;const expected={nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
  const c=await (await send("cases",{expected,clientId:randomUUID(),spaceId:"unified",rawStatement:"responsibility",expectations:[],hardConstraints:[]})).json() as {id:string};
  const input={clientId:randomUUID(),caseId:c.id,caseRevision:1,spaceId:"unified",kind:"question",statement:"unanswered",sourceText:"Owner report",responsible:{kind:"external",label:"Agent"},dueAt:null};
  expect((await f.request(base+"case-obligations",source,"POST",{expected,input})).status).toBe(401);
  expect((await send("case-obligations",{input})).status).toBe(400);const created=await send("case-obligations",{expected,input});expect(created.status).toBe(200);const o=await created.json() as {id:string};expect(validOwnerHttpContract("personal-obligation",o)).toBe(true);
  const action={expected,spaceId:"unified",caseId:c.id,id:o.id,revision:1,action:{kind:"later",until:Date.now()+60000}};
  const later=await send("case-obligation-actions",action);expect(later.status).toBe(200);expect(await later.json()).toMatchObject({state:"waiting_other",dueAt:null,resolution:null});
  let page=await (await f.request(base+`case-obligations?spaceId=unified&caseId=${c.id}`,owner)).json() as {sequence:number};expect(validOwnerHttpContract("personal-obligations",page)).toBe(true);
  const close={expected,action:"prepareClose",spaceId:"unified",id:c.id,revision:1,reason:"review",acceptanceText:"Owner review",obligationSequence:page.sequence,acceptedExceptions:[]};expect((await send("case-actions",close)).status).toBe(409);
  expect((await send("case-obligation-actions",{...action,revision:2,action:{kind:"resolve",reason:"本人独立裁决该问题已满足"}})).status).toBe(200);
  expect((await send("case-actions",close)).status).toBe(409);page=await (await f.request(base+`case-obligations?spaceId=unified&caseId=${c.id}`,owner)).json() as {sequence:number};
  const acceptance={...close,obligationSequence:page.sequence};const prepared=await send("case-actions",acceptance);expect(prepared.status).toBe(200);const witness=await prepared.json() as {id:string};const closed=await send("case-actions",{...acceptance,action:"close",witnessId:witness.id});expect(closed.status).toBe(200);expect(await closed.json()).toMatchObject({state:"closed",remote:{state:"unknown"}});
  expect((await send("vault",{action:"lock"})).status).toBe(200);await new Promise(done=>setTimeout(done,1100));expect((await send("vault",{action:"unlock",passphrase:"obligation-http-synthetic-recovery"})).status).toBe(200);
  expect((await send("case-actions",{expected,action:"reopen",spaceId:"unified",id:c.id,revision:2,reason:"old page cannot reopen"})).status).toBe(409);
  expect((await send("case-obligations",{expected,input:{...input,clientId:randomUUID()}})).status).toBe(409);
 }finally{await f.close();}
});

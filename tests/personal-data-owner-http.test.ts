import { expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { owner, source, r6Gateway } from "./helpers/r6-gateway.js";
import type { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import type { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import type { DataGrant } from "../apps/gateway/src/adapters/sqlite/data-access-types.js";

it.each(["node","fastify"] as const)("UPGRADE.T04.650 real %s Owner API separates two data ledgers and refuses unregistered recipients",async transport=>{
 const f=await r6Gateway(undefined,{transport});const base="/v3/owner/personal/";
 try{
  expect((await f.request(base+"vault",owner,"POST",{action:"initialize",passphrase:"public-local-data-api-fixture"})).status).toBe(200);
  const gateway=f.gateway as unknown as {personal:PersonalVault;personalCases:PersonalCases},v=gateway.personal,s=v.status();
  const expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
  const c=gateway.personalCases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"Public local recipient only",expectations:[],hardConstraints:[]},"owner",expected);
  const r=v.saveRecord({spaceId:"unified",caseId:c.id,kind:"fact",semanticKey:"public-api-label",text:"Do not leak this text",purposes:["delivery"],validUntil:null,source:{namespace:"api-fixture",eventId:randomUUID(),revision:1,actor:"owner",derivedFrom:[]}}),record=v.confirmRecord("unified",r.id,r.revision);
  const grant=(kind:"processor_read"|"recipient_disclosure",principalId:string)=>({clientId:randomUUID(),kind,spaceId:"unified",caseId:c.id,principalId,processingPurpose:"delivery",recordRevisions:{[record.id]:record.revision},fields:["semanticKey"],expiresAt:Date.now()+60000,maxUses:1,maxBytes:10000});
  expect((await f.request(base+"data-grants",source,"POST",{action:"create",expected,grant:grant("processor_read","anyvia.local.compiler")})).status).toBe(401);
  expect((await f.request(base+"data-grants",owner,"POST",{action:"create",grant:grant("processor_read","anyvia.local.compiler")})).status).toBe(400);
  expect((await f.request(base+"data-grants",owner,"POST",{action:"create",expected,grant:grant("recipient_disclosure","unregistered-remote")})).status).toBe(422);
  const a=await f.request(base+"data-grants",owner,"POST",{action:"create",expected,grant:grant("processor_read","anyvia.local.compiler")});expect(a.status).toBe(201);const processor=await a.json() as DataGrant;
  const b=await f.request(base+"data-grants",owner,"POST",{action:"create",expected,grant:grant("recipient_disclosure","anyvia.local.owner")});expect(b.status).toBe(201);const recipient=await b.json() as DataGrant;
  const compiled=await f.request(base+"data-contexts",owner,"POST",{action:"compile",expected,input:{clientId:randomUUID(),spaceId:"unified",caseId:c.id,processorGrantId:processor.id,disclosureGrantId:recipient.id,recipientId:"anyvia.local.owner",processingPurpose:"delivery",recordRevisions:{[record.id]:record.revision},fields:["semanticKey"],expiresAt:Math.min(processor.expiresAt,recipient.expiresAt)-1000,maxBytes:10000}});
  expect(compiled.status).toBe(201);const receipt=await compiled.json() as {id:string;disclosure:string};expect(receipt.disclosure).toBe("not_sent");expect(receipt).not.toHaveProperty("payload");
  const queued=await f.request(base+"data-contexts",owner,"POST",{action:"enqueue",expected,spaceId:"unified",id:receipt.id});expect(queued.status).toBe(202);expect(await queued.json()).toMatchObject({state:"pending"});
  for(const path of ["data-grant-list?spaceId=unified&kind=processor_read","data-context-list?spaceId=unified","data-principals?spaceId=unified"]){expect((await f.request(base+path,source)).status).toBe(401);expect((await f.request(base+path,owner)).status).toBe(200);}
  const history=await f.request(base+`data-grant-history?spaceId=unified&id=${processor.id}`,owner);expect(history.status).toBe(200);expect(await history.json()).toMatchObject({entries:[{revision:1}]});
  const version=await f.request(base+`data-grant-version?spaceId=unified&id=${processor.id}&revision=1`,owner);expect(version.status).toBe(200);expect(await version.json()).toMatchObject({historical:true,grant:{id:processor.id}});
  const budget=await f.request(base+`data-grant-budget?spaceId=unified&id=${processor.id}`,owner);expect(budget.status).toBe(200);expect(await budget.json()).toMatchObject({uses_consumed:1,maxUses:1});
  expect((await f.request(base+"data-grant-list?spaceId=unified&kind=processor_read&limit=51",owner)).status).toBe(400);expect((await f.request(base+"data-grant-list?spaceId=unified&spaceId=unified&kind=processor_read",owner)).status).toBe(400);
  const view=await f.request(base+`data-context-receipt?spaceId=unified&id=${receipt.id}`,owner);expect(view.status).toBe(200);const publicView=await view.json();expect(publicView).toMatchObject({receipt:{disclosure:"queued"}});expect(JSON.stringify(publicView)).not.toContain("Do not leak");expect(publicView).not.toHaveProperty("payload");
  let options: {state:string;records?:unknown[]};do{const response=await f.request(base+"data-record-options?spaceId=unified&query=public-api-label",owner);expect(response.status).toBe(200);options=await response.json() as typeof options;if(options.state!=="ready")await new Promise(r=>setTimeout(r,20));}while(options.state!=="ready");expect(options.records).toHaveLength(1);expect(JSON.stringify(options)).not.toContain("Do not leak");
  expect((await f.request(base+"vault",owner,"POST",{action:"lock"})).status).toBe(200);expect((await f.request(base+"data-context-list?spaceId=unified",owner)).status).not.toBe(200);
  // No local consumer is invoked; pending is not a fabricated transport acknowledgement.
 }finally{await f.close();}
});

import { Ajv2020 } from "ajv/dist/2020.js";
import formatsModule from "ajv-formats";
import { readFileSync,readdirSync } from "node:fs";
import { join } from "node:path";
const schemas=new Ajv2020({strict:true,allErrors:true});(formatsModule as unknown as (a:Ajv2020)=>void)(schemas);
for(const dir of ["protocol/docs/contracts/owner"])for(const name of readdirSync(dir).filter(n=>n.endsWith(".schema.json")))schemas.addSchema(JSON.parse(readFileSync(join(dir,name),"utf8")));
function valid(kind:string,value:unknown){const validator=schemas.getSchema(`urn:octoooo:schema:owner-personal-${kind}:1`)!;expect(validator(value),JSON.stringify(validator.errors)).toBe(true);}
import { expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { owner, source, r6Gateway } from "./helpers/r6-gateway.js";
import type { PersonalVault } from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import type { PersonalCases } from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import type { DataGrant } from "../apps/gateway/src/adapters/sqlite/data-access-types.js";

it.each(["node","fastify"] as const)("UPGRADE.T04.617 real %s Owner API separates two data ledgers and refuses unregistered recipients",async transport=>{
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
  const a=await f.request(base+"data-grants",owner,"POST",{action:"create",expected,grant:grant("processor_read","anyvia.local.compiler")});expect(a.status).toBe(201);const processor=await a.json() as DataGrant;valid("data-grant",processor);
  const b=await f.request(base+"data-grants",owner,"POST",{action:"create",expected,grant:grant("recipient_disclosure","anyvia.local.owner")});expect(b.status).toBe(201);const recipient=await b.json() as DataGrant;valid("data-grant",recipient);
  const compiled=await f.request(base+"data-contexts",owner,"POST",{action:"compile",expected,input:{clientId:randomUUID(),spaceId:"unified",caseId:c.id,processorGrantId:processor.id,disclosureGrantId:recipient.id,recipientId:"anyvia.local.owner",processingPurpose:"delivery",recordRevisions:{[record.id]:record.revision},fields:["semanticKey"],expiresAt:Math.min(processor.expiresAt,recipient.expiresAt)-1000,maxBytes:10000}});
  expect(compiled.status).toBe(201);const receipt=await compiled.json() as {id:string;disclosure:string};valid("data-context",receipt);expect(receipt.disclosure).toBe("not_sent");expect(receipt).not.toHaveProperty("payload");
  const queued=await f.request(base+"data-contexts",owner,"POST",{action:"enqueue",expected,spaceId:"unified",id:receipt.id});expect(queued.status).toBe(202);expect(await queued.json()).toMatchObject({state:"pending"});
  // No local consumer is invoked; pending is not a fabricated transport acknowledgement.
 }finally{await f.close();}
});

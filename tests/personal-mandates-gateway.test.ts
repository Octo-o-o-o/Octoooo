import {randomUUID} from "node:crypto";
import {expect,it} from "vitest";
import {validOwnerHttpContract} from "@anyvia/contracts/owner";
import type {PersonalCase,PersonalMandate,PersonalMandateProposal} from "@anyvia/contracts/types";
import {owner,source,r6Gateway} from "./helpers/r6-gateway.js";
it.each(["node","fastify"] as const)("UPGRADE.T03.459 real %s Mandate Owner API rejects uncompiled actions and keeps generations strict",{timeout:30000},async transport=>{
 const f=await r6Gateway(undefined,{transport,personalWebAuthn:{origin:"https://isolated-anyvia.invalid",rpId:"isolated-anyvia.invalid"}}),base="/v3/owner/personal/";
 try{
  expect((await f.request(base+"mandates?spaceId=unified&caseId=x",source)).status).toBe(401);
  expect((await f.request(base+"mandates?spaceId=unified&caseId=x",owner)).status).toBe(423);
  expect((await f.request(base+"vault",owner,"POST",{action:"initialize",passphrase:"mandate-http-synthetic-recovery"})).status).toBe(200);
  const {nodeId,authorityEpoch,vaultGeneration,restrictionSequence}=await (await f.request(base+"vault",owner)).json();const expected={nodeId,authorityEpoch,vaultGeneration,restrictionSequence};
  const response=await f.request(base+"cases",owner,"POST",{expected,clientId:randomUUID(),spaceId:"unified",rawStatement:"bounded request",expectations:[],hardConstraints:[]});expect(response.status).toBe(200);const c=await response.json() as PersonalCase;
  const input:PersonalMandateProposal={clientId:randomUUID(),spaceId:c.spaceId,caseId:c.id,caseRevision:c.revision,rawStatement:"follow up only",interpretation:null,trigger:"verified reply",actions:[{id:"follow",kind:"ask_followup",purpose:"reply",compiledActionRef:"not-a-real-compiler",maxCostMicros:1,workUnits:1}],processorReadGrantIds:[],recipientDisclosureGrantIds:[],maxActions:1,maxFollowups:1,maxCostMicros:1,maxWorkUnits:1,deadline:Date.now()+60000,cooldownMs:0};
  const first=await f.request(base+"mandates",owner,"POST",{expected,input});expect(first.status).toBe(200);const m=await first.json() as PersonalMandate;expect(validOwnerHttpContract("personal-mandate",m)).toBe(true);
  expect((await (await f.request(base+"mandates",owner,"POST",{expected,input})).json() as PersonalMandate).id).toBe(m.id);
  expect((await f.request(base+"mandates",owner,"POST",{expected,input:{...input,rawStatement:"changed"}})).status).toBe(409);
  const act={expected,action:"activate",spaceId:m.spaceId,id:m.id,revision:m.revision};expect((await f.request(base+"mandate-actions",owner,"POST",act)).status).toBe(400);
  const session=await f.request(base+"decision-session",owner,"POST",{action:"create",expected});expect(session.status).toBe(200);
  const preview=await fetch(f.url+base+"mandate-preview",{method:"POST",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json",Cookie:session.headers.get("set-cookie")!.split(";")[0]!},body:JSON.stringify({expected,spaceId:m.spaceId,id:m.id,revision:m.revision})});expect(preview.status).toBe(409);expect(await preview.text()).toContain("查询编译引用无效");
  expect((await f.request(base+"mandate-actions",owner,"POST",{...act,actor:"source"})).status).toBe(400);
  const list=await (await f.request(base+`mandates?spaceId=unified&caseId=${c.id}`,owner)).json();expect(validOwnerHttpContract("personal-mandates",list)).toBe(true);expect(list.mandates).toHaveLength(1);expect(list.mandates[0].state).toBe("draft");
  const history=await (await f.request(base+`mandate-history?spaceId=unified&id=${m.id}`,owner)).json();expect(validOwnerHttpContract("personal-mandate-history",history)).toBe(true);
  expect((await f.request(base+"mandate-actions",owner,"POST",{...act,action:"revoke",expected:{...expected,vaultGeneration:expected.vaultGeneration+1}})).status).toBe(409);
  expect((await f.request(base+"mandate-actions",owner,"POST",{...act,action:"revoke"})).status).toBe(200);
  expect((await f.request(base+"vault",owner,"POST",{action:"lock"})).status).toBe(200);
  expect((await f.request(base+`mandate-version?spaceId=unified&id=${m.id}&revision=1`,owner)).status).toBe(423);
 }finally{await f.close();}
});

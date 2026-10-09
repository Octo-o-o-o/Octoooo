import {randomUUID} from "node:crypto";
import {expect,it} from "vitest";
import {owner,r6Gateway} from "./helpers/r6-gateway.js";
it.each(["node","fastify"] as const)("UPGRADE.T03.611 %s HTTP rejects legacy or client-asserted activation authority",async transport=>{const f=await r6Gateway(undefined,{transport});try{
 expect((await f.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"public-mandate-boundary-fixture"})).status).toBe(200);
 const status=await(await f.request("/v3/owner/personal/vault",owner)).json() as {nodeId:string;authorityEpoch:number;vaultGeneration:number;restrictionSequence:number};const expected={nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
 const response=await f.request("/v3/owner/personal/cases",owner,"POST",{clientId:randomUUID(),spaceId:"unified",rawStatement:"Public HTTP test",expectations:[],hardConstraints:[],expected});expect(response.status).toBe(200);const c=await response.json() as {id:string};
 const input={clientId:randomUUID(),caseId:c.id,spaceId:"unified",caseRevision:1,rawStatement:"Ask a public format question",interpretation:null,trigger:"new question",actions:[{id:"one",kind:"ask_followup",purpose:"reply",compiledActionRef:"unverified",maxCostMicros:0,workUnits:1}],processorReadGrantIds:[],recipientDisclosureGrantIds:[],maxActions:1,maxFollowups:1,maxCostMicros:0,maxWorkUnits:1,deadline:Date.now()+60000,cooldownMs:0};
 const saved=await f.request("/v3/owner/personal/mandates",owner,"POST",{expected,input});expect(saved.status).toBe(200);const m=await saved.json() as {id:string};
 for(const extra of [{},{approval:{challengeId:"fake",presentationDigest:"a".repeat(64),proofRef:"fake",verified:true}}])expect((await f.request("/v3/owner/personal/mandate-actions",owner,"POST",{expected,action:"activate",spaceId:"unified",id:m.id,revision:1,...extra})).status).toBe(400);
 expect((await f.request("/v3/owner/personal/mandate-preview",owner,"POST",{expected,spaceId:"unified",id:m.id,revision:1,target:{kind:"mandate_activation"}})).status).toBe(400);
 const current=await(await f.request(`/v3/owner/personal/mandates?spaceId=unified&id=${m.id}`,owner)).json() as {state:string;revision:number};expect(current).toMatchObject({state:"draft",revision:1});
 }finally{await f.close();}});

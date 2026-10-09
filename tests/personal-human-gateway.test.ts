import {randomUUID} from "node:crypto";
import {expect,it} from "vitest";
import {validOwnerHttpContract} from "@anyvia/contracts/owner";
import {owner,source,r6Gateway} from "./helpers/r6-gateway.js";
it.each(["node","fastify"] as const)("UPGRADE.T03.506 real %s Owner authentication, session cookie, source binding and locked reads",{timeout:30000},async transport=>{const f=await r6Gateway(undefined,{transport}),base="/v3/owner/personal/";try{
 expect((await f.request(base+"human-requests?spaceId=unified&caseId=x",source)).status).toBe(401);expect((await f.request(base+"human-requests?spaceId=unified&caseId=x",owner)).status).toBe(423);
 expect((await f.request(base+"vault",owner,"POST",{action:"initialize",passphrase:"human-http-synthetic-recovery"})).status).toBe(200);const {nodeId,authorityEpoch,vaultGeneration,restrictionSequence}=await(await f.request(base+"vault",owner)).json(),expected={nodeId,authorityEpoch,vaultGeneration,restrictionSequence};
 const made=await f.request(base+"cases",owner,"POST",{expected,clientId:randomUUID(),spaceId:"unified",rawStatement:"human response fixture",expectations:[],hardConstraints:[]});expect(made.status).toBe(200);const c=await made.json();
 const listed=await f.request(base+`human-requests?spaceId=unified&caseId=${c.id}`,owner);expect(listed.status).toBe(200);const list=await listed.json();expect(validOwnerHttpContract("personal-human-requests",list)).toBe(true);expect(list.requests).toEqual([]);
 const session=await f.request(base+"decision-session",owner,"POST",{action:"create",expected});expect(session.status).toBe(200);const cookie=session.headers.get("set-cookie")!;expect(cookie).toContain("HttpOnly");expect(cookie).toContain("SameSite=Strict");expect(await session.json()).toMatchObject({stepUpAvailable:false});
 expect((await f.request(base+"human-sources",owner,"POST",{action:"bind",expected,projectId:"unowned",threadId:"unowned",spaceId:"unified",caseId:c.id,caseRevision:1})).status).not.toBe(200);
 expect((await f.request(base+"human-actions",owner,"POST",{action:"approve",expected,spaceId:"unified",nativeRef:{threadId:"forged"}})).status).toBe(400);
 const revoke=await fetch(f.url+base+"decision-session",{method:"POST",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json",Cookie:cookie.split(";")[0]!},body:JSON.stringify({action:"revoke",expected})});expect(revoke.status).toBe(200);expect(await revoke.json()).toEqual({revoked:true});
 expect((await f.request(base+"decision-session",owner,"POST",{action:"create",expected:{...expected,vaultGeneration:vaultGeneration+1}})).status).toBe(409);
 expect((await f.request(base+"vault",owner,"POST",{action:"lock"})).status).toBe(200);expect((await f.request(base+`human-requests?spaceId=unified&caseId=${c.id}`,owner)).status).toBe(423);
 }finally{await f.close();}});

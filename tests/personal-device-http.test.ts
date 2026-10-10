import {it,expect} from "vitest";
import {randomUUID} from "node:crypto";
import {r6Gateway,owner} from "./helpers/r6-gateway.js";
import type {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import type {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {deviceHttpAllowed} from "../apps/gateway/src/device-ingress.js";
it.each(["node","fastify"] as const)("UPGRADE.T10.310 real %s paired device receives only explicit summary",async transport=>{
 const f=await r6Gateway(undefined,{transport});try{
  expect((await f.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"public-device-summary-http"})).status).toBe(200);
  const services=f.gateway as unknown as {personal:PersonalVault;personalCases:PersonalCases};const s=services.personal.status();const expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
  const c=services.personalCases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"PRIVATE BODY NEVER DISCLOSE",expectations:[],hardConstraints:["PRIVATE RULE"]},"owner",expected);
  const phone=await f.pair("native-public-phone"),other=await f.pair("native-public-watch");
  const before=await f.request("/v3/device/personal/catalog",phone.token,"GET",undefined,phone.id);expect(before.status).toBe(200);expect(await before.json()).toEqual({version:1,grants:[]});
  const input={clientId:randomUUID(),spaceId:"unified",deviceId:phone.id,cases:[{caseId:c.id,label:"Owner explicit safe label"}],expiresAt:Date.now()+60000};
  expect((await f.request("/v3/owner/personal/device-access",owner,"POST",{action:"grant",input})).status).toBe(400);
  expect((await f.request("/v3/owner/personal/device-access",phone.token,"POST",{action:"grant",input,expected},phone.id)).status).toBe(401);
  const created=await f.request("/v3/owner/personal/device-access",owner,"POST",{action:"grant",input,expected});expect(created.status).toBe(201);const grant=await created.json() as {id:string;revision:number};
  const path="/v3/device/personal/summary?grantId="+grant.id;
  expect((await f.request(path,other.token,"GET",undefined,other.id)).status).toBe(403);
  const response=await f.request(path,phone.token,"GET",undefined,phone.id);expect(response.status).toBe(200);expect(response.headers.get("cache-control")).toBe("no-store");const result=await response.json();expect(JSON.stringify(result)).not.toContain("PRIVATE");expect(result).toMatchObject({actions:[],cases:[{caseId:c.id,label:input.cases[0]!.label}]});
  expect((await f.request("/v3/owner/personal/device-access",owner,"POST",{action:"revoke",id:grant.id,revision:grant.revision,expected})).status).toBe(200);
  expect((await f.request(path,phone.token,"GET",undefined,phone.id)).status).toBe(403);
 }finally{await f.close();}
});
it("UPGRADE.T10.311 TLS device route allowlist never exposes Owner grant writes",()=>{
 for(const route of ["/v3/device/personal/catalog","/v3/device/personal/summary?grantId=public"]){expect(deviceHttpAllowed("GET",route)).toBe(true);expect(deviceHttpAllowed("POST",route)).toBe(false);}
 expect(deviceHttpAllowed("POST","/v3/owner/personal/device-access")).toBe(false);expect(deviceHttpAllowed("GET","/v3/owner/personal/device-access")).toBe(false);
});

it.each(["node","fastify"] as const)("UPGRADE.T10.359 real %s input authority is independent of pairing and original boundary is mandatory",async transport=>{
 const f=await r6Gateway(undefined,{transport});try{
  expect((await f.request("/v3/owner/personal/vault",owner,"POST",{action:"initialize",passphrase:"public-native-input-http"})).status).toBe(200);
  const vault=(f.gateway as unknown as {personal:PersonalVault}).personal,s=vault.status(),expected={nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};
  const phone=await f.pair("input-http-phone");
  const catalog=await f.request("/v3/device/personal/input",phone.token,"POST",{action:"catalog"},phone.id);expect(catalog.status).toBe(200);expect(await catalog.json()).toMatchObject({version:1,permissions:[]});
  expect((await f.request("/v3/owner/personal/device-input",phone.token,"POST",{action:"list",deviceId:phone.id,expected},phone.id)).status).toBe(401);
  expect((await f.request("/v3/owner/personal/device-input",owner,"POST",{action:"list",deviceId:phone.id})).status).toBe(400);
  const list=await f.request("/v3/owner/personal/device-input",owner,"POST",{action:"list",deviceId:phone.id,expected});expect(list.status).toBe(200);expect(await list.json()).toEqual({permissions:[]});
  const input={id:randomUUID(),permissionId:randomUUID(),requestId:randomUUID(),draftId:randomUUID(),draftRevision:1,text:"Public deliberate request",route:{hostId:"public-host",connectionId:randomUUID()}};
  expect((await f.request("/v3/device/personal/input",phone.token,"POST",{action:"submit",input},phone.id)).status).toBe(400);
  const noPermission=await f.request("/v3/device/personal/input",phone.token,"POST",{action:"submit",input,expected},phone.id);expect(noPermission.status).toBe(404);
  expect((await f.request("/v3/owner/personal/device-input",owner,"POST",{action:"list",deviceId:phone.id,expected:{...expected,nodeId:randomUUID()}})).status).toBe(409);
  expect(deviceHttpAllowed("POST","/v3/device/personal/input")).toBe(true);expect(deviceHttpAllowed("GET","/v3/device/personal/input")).toBe(false);expect(deviceHttpAllowed("POST","/v3/owner/personal/device-input")).toBe(false);
 }finally{await f.close();}
});

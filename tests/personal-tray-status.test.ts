import {randomUUID,createHash,randomBytes} from "node:crypto";
import Database from "better-sqlite3";
import {expect,it} from "vitest";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {PersonalHumanRequests} from "../apps/gateway/src/adapters/sqlite/personal-human-requests.js";
import {PersonalWorkspace} from "../apps/gateway/src/adapters/sqlite/personal-workspace.js";
import {migratePersonalWorkspace} from "../apps/gateway/src/adapters/sqlite/personal-workspace-schema.js";
import {PersonalMcpIdentity} from "../apps/gateway/src/adapters/sqlite/personal-mcp-identity.js";
import {CodexHumanRequests} from "../apps/gateway/src/adapters/codex-human-requests.js";
import {personalTrayStatus} from "../apps/gateway/src/gateway/personal-tray-status.js";
import {validOwnerHttpContract} from "../protocol/src/owner-contracts.js";

async function fixture(){
 let now=1900000000000;
 const db=new Database(":memory:"),vault=new PersonalVault(db,()=>now);await vault.initialize("public tray fixture recovery phrase");migratePersonalWorkspace(db);
 const cases=new PersonalCases(db,vault),workspace=new PersonalWorkspace(db,vault),human=new PersonalHumanRequests(db,vault),channels:CodexHumanRequests[]=[];
 const boundary=()=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
 const observe=(spaceId="unified")=>{
  const c=cases.create({clientId:randomUUID(),spaceId,rawStatement:"synthetic private body must not leave summary",expectations:[],hardConstraints:[]},"owner");
  const channel=new CodexHumanRequests((_wire,done)=>done(),()=>now);channels.push(channel);
  channel.receive({id:1,method:"item/commandExecution/requestApproval",params:{threadId:c.id,turnId:"turn",itemId:"item",startedAtMs:now,command:"echo private fixture",cwd:"/isolated"}});
  const source={registrationId:randomUUID(),spaceId,caseId:c.id,ownerId:vault.status().ownerId!,instanceEpoch:channel.instanceEpoch,threadId:c.id};
  const request=human.observe(source,channel.snapshot().requests[0]!);return {c,channel,source,request};
 };
 return {db,vault,cases,workspace,human,boundary,observe,advance:(ms:number)=>{now+=ms;},summary:()=>personalTrayStatus(vault,workspace,null),close(){for(const c of channels)c.close();vault.dispose();db.close();}};
}

it("tray counts across spaces, preserves read/later and clears only actual resolution or expiry",async()=>{
 const f=await fixture();try {
  const a=f.observe(),b=f.observe(f.vault.createSpace("Other").id);
  const read=f.human.attention("unified",a.request.id,1,"read",f.boundary());f.human.attention("unified",a.request.id,read.revision,"later",f.boundary());
  const before=f.db.prepare("SELECT count(*) AS n FROM personal_audit").get();
  const summary=f.summary();expect(summary).toMatchObject({pendingCount:2,warningCount:0,complete:true,availability:"ready"});
  expect(validOwnerHttpContract("personal-tray-status",summary)).toBe(true);
  expect(JSON.stringify(summary)).not.toContain("private");expect(f.db.prepare("SELECT count(*) AS n FROM personal_audit").get()).toEqual(before);
  b.channel.receive({method:"serverRequest/resolved",params:{threadId:b.c.id,requestId:1}});f.human.observe(b.source,b.channel.snapshot().requests[0]!);
  expect(f.summary().pendingCount).toBe(1);
  f.advance(a.request.expiresAt-1900000000000+1);expect(f.summary()).toMatchObject({pendingCount:0,warningCount:1});
 }finally{f.close();}
});
it("tray reports unknown native outcomes as warnings and never treats a locked vault as fresh zero",async()=>{
 const f=await fixture();try {
  const a=f.observe();const native=structuredClone(a.channel.snapshot().requests[0]!);native.state="unknown";native.sequence++;f.human.observe(a.source,native);
  expect(f.summary()).toMatchObject({pendingCount:0,warningCount:1});
  f.vault.lock();expect(f.summary()).toMatchObject({availability:"locked",complete:false,pendingCount:0});
 }finally{f.close();}
});
it("tray bounds scans and marks partial counts, rejects corrupt projections",async()=>{
 const f=await fixture();try {
  for(let i=0;i<17;i++)f.vault.createSpace(`Space ${i}`);
  expect(f.summary().complete).toBe(false);
  const a=f.observe();f.db.prepare("UPDATE personal_human_requests SET revision=revision+1 WHERE id=?").run(a.request.id);
  // Direct source projection must reject corruption instead of inventing an empty count.
  expect(()=>f.workspace.pending.list("unified")).toThrow();
 }finally{f.close();}
});
it("tray MCP consent counts live requests, excludes denied/expired/stale authority, and never approves",async()=>{
 const f=await fixture();const mcp=new PersonalMcpIdentity(f.db,f.vault,{issuer:"https://public.example/",resource:"https://public.example/v3/mcp",ownerApplication:"https://public.example/owner/"},()=>"synthetic-owner-digest");
 try {
  const install=mcp.register({label:"Tray fixture",providerId:"fixture",redirectUris:["http://127.0.0.1:49152/callback"],clientType:"public"},f.boundary());
  const authorize=()=>mcp.authorize({client_id:install.installation.clientId,response_type:"code",redirect_uri:install.installation.redirectUris[0]!,resource:mcp.configuration.resource,scope:"data:read",state:"public-state-0123456789",code_challenge:createHash("sha256").update(randomBytes(32)).digest("base64url"),code_challenge_method:"S256"});
  const a=authorize();const summary=personalTrayStatus(f.vault,f.workspace,mcp);
  expect(summary).toMatchObject({pendingCount:1,mcpPendingCount:1,mcpRequestId:a.requestId});
  expect(mcp.request(a.requestId).state).toBe("pending");
  mcp.decide(a.requestId,1,false,f.boundary());expect(mcp.pendingTraySummary().count).toBe(0);
  authorize();f.advance(300001);expect(mcp.pendingTraySummary().count).toBe(0);
  authorize();mcp.revokeInstallation(install.installation.id,install.installation.revision,f.boundary());expect(mcp.pendingTraySummary().count).toBe(0);
 }finally{mcp.dispose();f.close();}
});

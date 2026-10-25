import {randomUUID} from "node:crypto";
import {rmSync} from "node:fs";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {Gateway} from "../apps/gateway/src/gateway.js";
import {validOwnerHttpContract} from "../protocol/src/owner-contracts.js";

const owner="public-fixture-owner-workspace-token",source="public-fixture-source-workspace-token";
for(const transport of ["node","fastify"] as const)it(`UPGRADE.T07.${transport==="node"?"835":"836"} actual ${transport} workspace reads require Owner and keep exact revisions`,async()=>{
  const directory=mkdtempSync(join(tmpdir(),"anyvia-workspace-"));let gateway:Gateway|null=null;
  try{
    gateway=new Gateway({host:"127.0.0.1",port:0,databasePath:join(directory,"state.sqlite"),eventLogPath:join(directory,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:source,ownerToken:owner,allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null},{transport});
    const address=await gateway.start();
    const request=(path:string,method="GET",body?:unknown,token=owner)=>fetch(address.url+"/v3/owner/personal/"+path,{method,headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json","Octoooo-Protocol-Version":"1.1.0"},...(body===undefined?{}:{body:JSON.stringify(body)})});
    expect((await request("workspace-history?spaceId=unified","GET",undefined,source)).status).toBe(401);
    expect((await request("tray-status","GET",undefined,source)).status).toBe(401);
    expect(await (await request("tray-status")).json()).toMatchObject({availability:"setup",complete:false});
    expect((await request("tray-status?spaceId=unified")).status).toBe(400);
    expect((await request("workspace-history?spaceId=unified")).status).toBe(423);
    const initialized=await request("vault","POST",{action:"initialize",passphrase:"public workspace recovery phrase"});expect(initialized.status).toBe(200);
    const tray=await request("tray-status");expect(tray.status).toBe(200);
    const trayBody=await tray.json();expect(trayBody).toMatchObject({availability:"ready",pendingCount:0,warningCount:0,complete:true});
    expect(validOwnerHttpContract("personal-tray-status",trayBody)).toBe(true);
    const expected=await initialized.json() as {nodeId:string;authorityEpoch:number;vaultGeneration:number;restrictionSequence:number};
    const id=randomUUID(),created=await request("cases","POST",{expected:{nodeId:expected.nodeId,authorityEpoch:expected.authorityEpoch,vaultGeneration:expected.vaultGeneration,restrictionSequence:expected.restrictionSequence},clientId:id,spaceId:"unified",rawStatement:"HTTP original exact words",expectations:["original expected outcome"],hardConstraints:["never send externally"]});expect(created.status).toBe(200);
    const response=await request("workspace-history?spaceId=unified");expect(response.status).toBe(200);const page=await response.json() as {events:Array<{objectId:string;body:{rawStatement:string}}>;coverage:string};
    expect(page.events.map(event=>event.objectId)).toEqual([id]);expect(page.events[0]!.body.rawStatement).toBe("HTTP original exact words");expect(page.coverage).toBe("local_persisted_revisions");
    expect(validOwnerHttpContract("personal-workspace-history",page)).toBe(true);
    expect(validOwnerHttpContract("personal-workspace-history",{...page,mayExecute:true})).toBe(false);
    expect(validOwnerHttpContract("personal-workspace-history",{...page,events:[{...page.events[0],domain:"human"}]})).toBe(false);
    expect((await request("workspace-history?spaceId=unified&spaceId=other")).status).toBe(400);
    expect((await request("workspace-history?spaceId=unified&limit=21")).status).toBe(400);
    expect((await request("workspace-history?spaceId=unified&cursor=forged")).status).toBe(409);
    const pending=await request("workspace-pending?spaceId=unified");expect(pending.status).toBe(200);const pendingPage=await pending.json();expect(pendingPage).toMatchObject({requests:[],coverage:"observed_native_human_requests"});expect(validOwnerHttpContract("personal-workspace-pending",pendingPage)).toBe(true);
  }finally{
    await gateway?.stop();const removeFixture=()=>{if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw new Error("Unexpected fixture directory");rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});};removeFixture();
  }
});

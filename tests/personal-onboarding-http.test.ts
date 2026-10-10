import {randomUUID} from "node:crypto";
import {rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {expect,it} from "vitest";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {Gateway} from "../apps/gateway/src/gateway.js";
import {validOwnerHttpContract} from "../protocol/src/owner-contracts.js";
import type {PersonalOnboardingStatus} from "../protocol/src/personal-onboarding.js";
const owner="public-onboarding-owner-token",source="public-onboarding-source-token",phrase="public onboarding HTTP recovery phrase";
for(const [index,transport] of (["node","fastify"] as const).entries())it(`UPGRADE.T07.${854+index} real ${transport} Owner onboarding persists across stopped Gateway restart and refuses old boundaries`,async()=>{
 const directory=mkdtempSync(join(tmpdir(),"anyvia-onboarding-"));if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw Error("Unexpected cleanup path");let gateway:Gateway|null=null,url="";
 const config={host:"127.0.0.1",port:0,databasePath:join(directory,"state.sqlite"),eventLogPath:join(directory,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:source,ownerToken:owner,allowedOrigins:[],pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null};
 const call=(path:string,body?:unknown,token=owner)=>fetch(url+"/v3/owner/personal/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:`Bearer ${token}`,"Octoooo-Protocol-Version":"1.1.0","Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
 try{gateway=new Gateway(config,{transport});url=(await gateway.start()).url;expect((await call("onboarding",undefined,source)).status).toBe(401);let response=await call("onboarding");expect(response.status).toBe(200);expect((await response.json() as PersonalOnboardingStatus).locked).toBe(true);
 expect((await call("vault",{action:"initialize",passphrase:phrase})).status).toBe(200);const before=await(await call("onboarding")).json() as PersonalOnboardingStatus;expect(validOwnerHttpContract("personal-onboarding",before)).toBe(true);const mutationId=randomUUID(),body={expected:before.expected,revision:0,mutationId,change:{kind:"acknowledge_data",dataLocation:true,recoveryPhrase:true}};
 response=await call("onboarding",body);expect(response.status).toBe(200);const saved=await response.json() as PersonalOnboardingStatus;expect(saved.progress?.revision).toBe(1);expect(validOwnerHttpContract("personal-onboarding",saved)).toBe(true);expect(validOwnerHttpContract("personal-onboarding",{...saved,authorized:true})).toBe(false);expect((await call("onboarding",body)).status).toBe(200);expect((await call("onboarding?extra=true")).status).toBe(400);
 await gateway.stop();gateway=new Gateway({...config,ownerToken:owner+"-rotated"},{transport});url=(await gateway.start()).url;expect((await call("onboarding")).status).toBe(401);expect((await call("vault",{action:"unlock",passphrase:phrase},owner+"-rotated")).status).toBe(200);
 const restarted=await(await call("onboarding",undefined,owner+"-rotated")).json() as PersonalOnboardingStatus;expect(restarted.progress).toEqual(saved.progress);expect(restarted.expected?.vaultGeneration).not.toBe(before.expected?.vaultGeneration);expect(restarted.evidence.currentRoundtrip).toBe(false);expect((await call("onboarding",body,owner+"-rotated")).status).toBe(409);expect((await call("onboarding",{...body,expected:restarted.expected,revision:1,mutationId:randomUUID(),change:{kind:"finish"}},owner+"-rotated")).status).toBe(409);
 }finally{await gateway?.stop();rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
});

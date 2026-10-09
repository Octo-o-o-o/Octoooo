import {expect,it} from "vitest";
import {join} from "node:path";import {tmpdir} from "node:os";
import {mkdtempSync,rmSync} from "../src/test-support/fs-fixtures.js";
import {Gateway} from "../src/gateway.js";
import {syntheticAuthenticator} from "./helpers/webauthn-authenticator-fixture.js";
import {validOwnerHttpContract} from "@anyvia/contracts/owner";
const owner="isolated-webauthn-owner-credential-0123456789",source="isolated-webauthn-source-credential-0123456789",origin="https://isolated-anyvia.invalid",phrase="isolated-http-webauthn-recovery";
it.each(["node","fastify"] as const)("UPGRADE.T03.567 real %s HTTP requires Owner, configured origin, actual session, recovery factor and signed UV",{timeout:30000},async transport=>{
 const dir=mkdtempSync(join(tmpdir(),"auth-http-")),gateway=new Gateway({host:"127.0.0.1",port:0,databasePath:join(dir,"node.sqlite"),eventLogPath:join(dir,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:source,ownerToken:owner,allowedOrigins:[origin],pairingTtlMs:60000,maxBodyBytes:262144,callback:null,ntfy:null,personalWebAuthn:{origin,rpId:"isolated-anyvia.invalid"}},{transport});
 try{const {url}=await gateway.start(),base=url+"/v3/owner/personal/";let cookie="";const call=(path:string,body?:unknown,token=owner,actualOrigin=origin,actualCookie=cookie)=>fetch(base+path,{method:body===undefined?"GET":"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json",Origin:actualOrigin,...(actualCookie?{Cookie:actualCookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 expect((await call("decision-auth",undefined,source)).status).toBe(401);expect((await call("vault",{action:"initialize",passphrase:phrase})).status).toBe(200);const status=await(await call("vault")).json(),expected={nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
 const available=await(await call("decision-auth")).json();expect(validOwnerHttpContract("personal-decision-auth-status",available)).toBe(true);expect(available).toMatchObject({available:true,hardwareAttestation:false,credentials:[]});
 expect((await call("decision-auth",{action:"beginRegistration",expected,label:"fixture"})).status).toBe(403);
 const session=await call("decision-session",{action:"create",expected});expect(session.status).toBe(200);cookie=session.headers.get("set-cookie")!.split(";")[0]!;expect(await session.json()).toMatchObject({stepUpAvailable:true});
 expect((await call("decision-auth",{action:"beginRegistration",expected,label:"fixture"},owner,"https://other.invalid")).status).toBe(403);
 const begin=await call("decision-auth",{action:"beginRegistration",expected,label:"synthetic software fixture"});expect(begin.status).toBe(200);const pending=await begin.json();expect(validOwnerHttpContract("personal-decision-auth",pending)).toBe(true);const device=syntheticAuthenticator(),signed=device.registration(pending.options.challenge,origin,"isolated-anyvia.invalid");
 const result=await call("decision-auth",{action:"finishRegistration",expected,ceremonyId:pending.ceremonyId,response:signed,recoveryPhrase:phrase});expect(result.status).toBe(200);expect(validOwnerHttpContract("personal-decision-auth",await result.json())).toBe(true);
 expect((await(await call("decision-auth")).json()).credentials).toHaveLength(1);
 expect((await call("vault",{action:"lock"})).status).toBe(200);expect((await call("decision-auth",{action:"beginRegistration",expected,label:"stale"})).status).not.toBe(200);expect((await call("decision-auth")).status).toBe(423);
 }finally{await gateway.stop();rmSync(dir,{recursive:true,force:true});}
});

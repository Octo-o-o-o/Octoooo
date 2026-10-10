import {randomUUID} from "node:crypto";
import {createServer} from "node:http";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {Gateway} from "../../../apps/gateway/src/gateway.js";
import {ensurePrivateDirectory} from "../../../apps/gateway/src/private-fs.js";
import {fixture as wireFixture} from "../task-peer-fixture.js";
import {openClawRecipientDigest} from "../../../apps/gateway/src/modules/shared/openclaw-model-target.js";
/** Real Gateway/SQLite/WS software peer; this is NOT an OS isolation proof or provider account. */
export async function ownerFixture(transport:"node"|"fastify"="node",web=true){
 const root=resolve("artifacts/w09-openclaw-task-development/browser-fixtures",randomUUID());ensurePrivateDirectory(root);
 let event=(value:Record<string,unknown>)=>{void value;},closed=()=>{};
 const approval={id:"synthetic-approval",createdAtMs:Date.now(),expiresAtMs:Date.now()+180000,request:{command:"SYNTHETIC command — never executed",cwd:"/synthetic-only",sessionKey:"pending",sessionId:null,agentId:"main",runId:"synthetic-actual-run",toolCallId:null,allowedDecisions:["deny","allow-once","allow-always"]}};
 const peer=await wireFixture(false,"good",()=>closed(),{payload:approval,event:value=>event(value)});
 const reserve=createServer();await new Promise<void>(r=>reserve.listen(0,"127.0.0.1",r));const port=(reserve.address() as {port:number}).port;await new Promise<void>(r=>reserve.close(()=>r()));const origin="http://localhost:"+port;
 const owner="openclaw-software-owner-0123456789abcdef";
 const gateway=new Gateway({host:"127.0.0.1",port,allowedOrigins:[origin],personalWebAuthn:{origin,rpId:"localhost"},databasePath:join(root,"node.sqlite"),eventLogPath:join(root,"events.jsonl"),providerInventoryPath:resolve("devices.yaml"),sourceToken:"openclaw-software-source-0123456789abcdef",ownerToken:owner,pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,serveWeb:web,webRoot:pathToFileURL(resolve("apps/web/dist")+"/").href,personalOpenClaw:{url:peer.url,token:"synthetic-token",bindingKey:"ab".repeat(32),hostId:"openclaw-software-host"}},{transport,openclawScopes:{async acquire(c,signal,hooks){event=hooks.event;closed=hooks.closed;await peer.transport.connect(signal);const source=peer.transport.metadata(),expiresAt=Date.now()+180000;const target={provider:"synthetic",model:"fixed",runtimeId:"synthetic-runtime",recipientOrigin:"https://synthetic.invalid",requestPath:"/v1/chat/completions",maxCostMicros:123,costUnit:"synthetic-request",expiresAt};return{binding:{protocol:"openclaw-gateway",spaceId:c.spaceId,connectionId:c.id,connectionRevision:c.revision,connectionEpoch:c.connectionEpoch,hostId:c.hostId,instanceEpoch:randomUUID(),profileDigest:"software-protocol-not-OS-attestation",bootId:source.bootId,socketConnectionId:source.connectionId,deviceId:source.deviceId,agentId:"main",target:{...target,recipientDigest:openClawRecipientDigest(target)},policy:{evidenceId:"SOFTWARE-TEST-ONLY",expiresAt}},transport:peer.transport,assertCurrent(){signal.throwIfAborted();},bindModelDispatch(){/* No model requests exist in this wire peer. Not production isolation. */},async close(){await peer.transport.close();}};}}});
 try{const address=await gateway.start();const post=(path:string,body:unknown)=>fetch(address.url+"/v3/owner/personal/"+path,{method:"POST",headers:{Authorization:"Bearer "+owner,"Content-Type":"application/json"},body:JSON.stringify(body)});
  const initial=await post("vault",{action:"initialize",passphrase:"openclaw-software-recovery"});if(initial.status!==200)throw Error(await initial.text());const status=await initial.json(),expected={nodeId:status.nodeId,authorityEpoch:status.authorityEpoch,vaultGeneration:status.vaultGeneration,restrictionSequence:status.restrictionSequence};
  const cr=await post("cases",{clientId:randomUUID(),spaceId:"unified",rawStatement:"OpenClaw software protocol task",expectations:[],hardConstraints:[],expected});if(cr.status!==200)throw Error(await cr.text());const c=await cr.json();
  const profiles=await post("connections",{action:"profiles",expected});if(profiles.status!==200)throw Error(await profiles.text());const list=await profiles.json(),profile=list.profiles.find((p:{provider:string})=>p.provider==="openclaw-gateway");if(!profile)throw Error("OpenClaw production profile absent");
  const result=await post("connections",{action:"create",input:{clientId:randomUUID(),spaceId:"unified",profileId:profile.id,label:"OpenClaw software peer only"},expected});if(result.status!==201)throw Error(await result.text());const connection=await result.json();
  return{gateway,address,origin,owner,expected,c,connection,post,peer,root,async close(){await gateway.stop();await peer.close();}};
 }catch(error){await gateway.stop();await peer.close();throw error;}
}

import {createServer,request as proxyRequest} from "node:http";
import {readFileSync,rmSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {tmpdir} from "node:os";
import {pathToFileURL} from "node:url";
import {join,resolve,relative,isAbsolute,sep,dirname} from "node:path";
import {mkdtempSync} from "../apps/gateway/src/windows-private-fs.js";
import {Gateway} from "../apps/gateway/src/gateway.js";
import {Store} from "../apps/gateway/src/store.js";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import {PersonalHumanRequests} from "../apps/gateway/src/adapters/sqlite/personal-human-requests.js";
import {CodexHumanRequests} from "../apps/gateway/src/adapters/codex-human-requests.js";

export const owner="public-workspace-browser-owner-token",phrase="public workspace browser recovery phrase";
export async function workspaceBrowserFixture(identitySettings=false,nativeStatic=false){
  const directory=mkdtempSync(join(tmpdir(),"anyvia-workspace-ui-")),databasePath=join(directory,"state.sqlite"),candidate={dist:resolve(process.env.ANYVIA_WORKSPACE_CANDIDATE_DIST??"apps/web/dist/owner")};
  const db=new Store(databasePath),vault=new PersonalVault(db.database);let other:string,firstCase="";
  const requests:Array<{id:string;caseId:string;spaceId:string}>=[];
  try{try{
    await vault.initialize(phrase);const cases=new PersonalCases(db.database,vault),human=new PersonalHumanRequests(db.database,vault);other=vault.createSpace("公开测试的另一个空间").id;
    for(const [index,spaceId] of ["unified","unified",other].entries()){
      const c=cases.create({clientId:randomUUID(),spaceId,rawStatement:`PUBLIC original case ${index+1}`,expectations:[`original expectation ${index+1}`],hardConstraints:["never send externally"]},"owner");
      if(index===0){firstCase=c.id;cases.amend(spaceId,c.id,1,{statement:"PUBLIC corrected expectation",expectations:["corrected expectation"],hardConstraints:["never send externally"]},"owner");}
      const channel=new CodexHumanRequests(()=>{throw new Error("Read-only fixture must never send a native response");});
      try{
        channel.receive({id:1,method:"item/commandExecution/requestApproval",params:{threadId:c.id,turnId:"public-turn",itemId:"public-item",startedAtMs:Date.now(),command:`echo PUBLIC request ${index+1}`,cwd:"/isolated"}});
        const request=human.observe({registrationId:randomUUID(),caseId:c.id,spaceId,ownerId:vault.status().ownerId!,instanceEpoch:channel.instanceEpoch,threadId:c.id},channel.snapshot().requests[0]!);
        requests.push({id:request.id,caseId:c.id,spaceId});
      }finally{channel.close();}
    }
  }finally{vault.dispose();db.close();}}catch(error){if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw new Error("Unexpected seed fixture path",{cause:error});rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});throw error;}
  let upstream="",gateway:Gateway|null=null;
  const server=createServer((req,res)=>{
    const path=new URL(req.url!,"http://localhost").pathname;
    if(!path.startsWith("/v")&&!path.startsWith("/.well-known")){
      const file=resolve(candidate.dist,"."+(path==="/"?"/index.html":path)),child=relative(candidate.dist,file);
      if(!isAbsolute(child)&&!child.startsWith(".."))try{res.setHeader("Content-Type",file.endsWith(".js")?"text/javascript":file.endsWith(".css")?"text/css":file.endsWith(".svg")?"image/svg+xml":"text/html");res.end(readFileSync(file));return;}catch{/* Actual missing static path continues to actual Gateway. */}
    }
    const remote=proxyRequest(new URL(req.url!,upstream),{method:req.method,headers:req.headers},response=>{res.writeHead(response.statusCode!,response.headers);response.pipe(res);});remote.on("error",()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.pipe(remote);
  });
  const cleanup=async()=>{await gateway?.stop();server.closeAllConnections();await new Promise<void>(done=>server.close(()=>done()));if(!resolve(directory).startsWith(resolve(tmpdir())+sep))throw new Error("Unexpected UI fixture path");rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});};
  try{
    await new Promise<void>(done=>server.listen(0,"127.0.0.1",done));const url=`http://${identitySettings?"localhost":"127.0.0.1"}:${(server.address() as {port:number}).port}`;
    gateway=new Gateway({host:"127.0.0.1",port:0,databasePath,eventLogPath:join(directory,"events.jsonl"),providerInventoryPath:join(process.cwd(),"devices.yaml"),sourceToken:"public-workspace-browser-source",ownerToken:owner,pairingTtlMs:60000,maxBodyBytes:32768,callback:null,ntfy:null,serveWeb:nativeStatic,...(nativeStatic?{webRoot:pathToFileURL(dirname(candidate.dist)+sep).href}:{}),allowedOrigins:[url],personalWebAuthn:identitySettings?{origin:url,rpId:"localhost"}:undefined,personalMcp:identitySettings||nativeStatic?undefined:{issuer:url+"/",resource:url+"/v3/mcp",ownerApplication:url+"/",allowLoopbackDevelopment:true,allowedOrigins:[url]}},{transport:"node"});upstream=(await gateway.start()).url;
    const browserUrl=nativeStatic?upstream:url;
    const api=(path:string,body?:unknown)=>fetch(browserUrl+"/v3/owner/personal/"+path,{method:body===undefined?"GET":"POST",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/json","Octoooo-Protocol-Version":"1.1.0"},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const unlocked=await api("vault",{action:"unlock",passphrase:phrase});if(!unlocked.ok)throw new Error(`Fixture unlock failed ${unlocked.status}`);
    return {url:browserUrl,other,firstCase,requests,api,close:cleanup,dist:candidate.dist};
  }catch(error){await cleanup();throw error;}
}

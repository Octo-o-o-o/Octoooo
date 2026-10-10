import {randomUUID} from "node:crypto";
import {expect,it} from "vitest";
import {validOwnerHttpContract} from "@anyvia/contracts/owner";
import type {PersonalAttachment,PersonalArtifact,PersonalArtifactVersion} from "@anyvia/contracts/types";
import {owner,source,r6Gateway} from "./helpers/r6-gateway.js";

it.each(["node","fastify"] as const)("UPGRADE.T11.945 %s artifact HTTP preserves authenticated upload, exact version acceptance and deletion",{timeout:30000},async transport=>{
  const f=await r6Gateway(undefined,{transport}),base="/v3/owner/personal/";
  try{
    expect((await f.request(base+"artifacts?spaceId=unified",source)).status).toBe(401);
    expect((await f.request(base+"artifacts?spaceId=unified",owner)).status).toBe(423);
    await f.request(base+"vault",owner,"POST",{action:"initialize",passphrase:"synthetic-artifact-http-recovery"});
    const {nodeId,authorityEpoch,vaultGeneration,restrictionSequence}=await (await f.request(base+"vault",owner)).json();
    const expected={nodeId,authorityEpoch,vaultGeneration,restrictionSequence},bytes=Buffer.from("<script>never execute</script>");
    const pending=await (await f.request(base+"attachments",owner,"POST",{spaceId:"unified",fileName:"sample.html",mimeType:"text/html",byteLength:bytes.length,uploadId:randomUUID(),expected})).json() as PersonalAttachment;
    const response=await fetch(f.url+base+"attachment-content?"+new URLSearchParams({spaceId:"unified",id:pending.id,revision:String(pending.revision)}),{method:"PUT",headers:{Authorization:`Bearer ${owner}`,"Content-Type":"application/octet-stream","X-Anyvia-Personal-Boundary":JSON.stringify(expected),"Octoooo-Protocol-Version":"1.1.0"},body:bytes});
    expect(response.status).toBe(200);const ready=await response.json() as PersonalAttachment;
    const input={artifactId:randomUUID(),versionId:randomUUID(),spaceId:"unified",title:"private web document",expectedRevision:0,parentVersionId:null,attachmentId:ready.id,attachmentRevision:ready.revision,sha256:ready.sha256,source:{kind:"owner_import",control:"unverified",caseId:null,threadId:null,turnId:null,producer:"owner",sourceId:"upload"}};
    expect((await f.request(base+"artifacts",owner,"POST",{action:"import",input})).status).toBe(400);
    const imported=await f.request(base+"artifacts",owner,"POST",{action:"import",input,expected});expect(imported.status).toBe(201);
    const value=await imported.json() as {artifact:PersonalArtifact;version:PersonalArtifactVersion};expect(validOwnerHttpContract("personal-artifacts",value)).toBe(true);
    const page=await f.request(base+"artifacts?spaceId=unified",owner);expect(page.headers.get("cache-control")).toContain("no-store");expect(validOwnerHttpContract("personal-artifacts",await page.json())).toBe(true);
    const detail=await f.request(base+`artifacts?spaceId=unified&id=${input.artifactId}`,owner);expect(validOwnerHttpContract("personal-artifacts",await detail.json())).toBe(true);
    expect((await f.request(base+"artifacts?spaceId=unified&spaceId=unified",owner)).status).toBe(400);
    expect((await f.request(base+"artifacts",owner,"POST",{action:"accept",spaceId:"unified",id:input.artifactId,revision:1,versionId:input.versionId,sha256:"f".repeat(64),expected})).status).toBe(409);
    const accepted=await f.request(base+"artifacts",owner,"POST",{action:"accept",spaceId:"unified",id:input.artifactId,revision:1,versionId:input.versionId,sha256:ready.sha256,expected});expect(accepted.status).toBe(200);expect(validOwnerHttpContract("personal-artifacts",await accepted.json())).toBe(true);
    const deleted=await f.request(base+"artifacts",owner,"POST",{action:"delete",spaceId:"unified",id:input.artifactId,revision:2,expected});expect(deleted.status).toBe(200);expect(validOwnerHttpContract("personal-artifacts",await deleted.json())).toBe(true);
    expect((await f.request(base+`artifacts?spaceId=unified&id=${input.artifactId}`,owner)).status).toBe(404);
  }finally{await f.close();}
});

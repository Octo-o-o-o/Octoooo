import Database from "better-sqlite3";
import {randomUUID,createHash} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {expect,it} from "vitest";
import {PersonalVault} from "../apps/gateway/src/adapters/sqlite/personal-vault.js";
import {PersonalAttachments} from "../apps/gateway/src/adapters/sqlite/personal-attachments.js";
import {PersonalArtifacts} from "../apps/gateway/src/adapters/sqlite/personal-artifacts.js";
import {PersonalCases} from "../apps/gateway/src/adapters/sqlite/personal-cases.js";
import type {PersonalArtifactAgentRuntime,PersonalArtifactOutput} from "../apps/gateway/src/adapters/sqlite/personal-artifacts-runtime.js";

async function fixture(){
 const directory=mkdtempSync(join(tmpdir(),"anyvia-agent-artifacts-")),db=new Database(":memory:"),vault=new PersonalVault(db);await vault.initialize("synthetic artifact secret phrase");
 const files=new PersonalAttachments(db,vault,join(directory,"files")),cases=new PersonalCases(db,vault),c=cases.create({clientId:randomUUID(),spaceId:"unified",rawStatement:"artifact task",expectations:[],hardConstraints:[]},"owner");
 const boundary=()=>{const s=vault.status();return {nodeId:s.nodeId!,authorityEpoch:s.authorityEpoch,vaultGeneration:s.vaultGeneration,restrictionSequence:s.restrictionSequence};};
 let valid=true;let bytes:Buffer=Buffer.from("agent generated content");let output:PersonalArtifactOutput={outputId:"native-output-1",spaceId:"unified",fileName:"result.txt",mimeType:"text/plain",byteLength:bytes.length,sha256:createHash("sha256").update(bytes).digest("hex"),source:{kind:"agent_output",control:"verified",caseId:c.id,threadId:"native-thread",turnId:"native-turn",invocationId:"test-invocation",producer:"synthetic provider",sourceId:"native-file",connectionId:"conn",instanceId:"instance",runtimeInstanceEpoch:"runtime",connectionEpoch:1,accountBindingId:null},revisionOf:null};
 const requests:unknown[]=[];const runtime:PersonalArtifactAgentRuntime={list:async()=>[output],read:async()=>({output,body:(async function*(){yield bytes;})(),assertCurrent:()=>{if(!valid)throw Error("connection revoked");}}),requestRevision:async(input,_signal,guard)=>{guard();requests.push(input);return {requestId:input.requestId,dispatchId:"dispatch",state:"accepted",threadId:input.source.threadId};}};
 const artifacts=new PersonalArtifacts(db,vault,files,cases,runtime),input=()=>({spaceId:"unified",caseId:c.id,outputId:output.outputId,artifactId:randomUUID(),versionId:randomUUID(),title:"result",expectedRevision:0,parentVersionId:null as string|null});
 return {db,vault,files,cases,c,artifacts,requests,boundary,input,runtime,get output(){return output;},set output(v:PersonalArtifactOutput){output=v;},set valid(v:boolean){valid=v;},set bytes(v:Buffer){bytes=v;},close:async()=>{await files.dispose();vault.dispose();db.close();rmSync(directory,{recursive:true,force:true});}};
}
it("UPGRADE.T11.960 agent bytes return with exact provenance, deduplicated version and bound revision",async()=>{
 const f=await fixture();try{const input=f.input(),first=await f.artifacts.importAgent(input,f.boundary(),new AbortController().signal);expect(first.version.source).toEqual(f.output.source);expect((await f.artifacts.importAgent(input,f.boundary(),new AbortController().signal)).version).toEqual(first.version);
 const accepted=f.artifacts.acceptOwner("unified",input.artifactId,1,input.versionId,first.version.sha256,f.boundary());
 await f.artifacts.requestRevision({spaceId:"unified",artifactId:input.artifactId,versionId:input.versionId,sha256:first.version.sha256,requestId:randomUUID(),instruction:"Change the last line"},f.boundary(),new AbortController().signal);expect(f.requests).toHaveLength(1);
 f.bytes=Buffer.from("updated content");f.output={...f.output,outputId:"native-output-2",byteLength:15,sha256:createHash("sha256").update("updated content").digest("hex"),revisionOf:{artifactId:input.artifactId,versionId:input.versionId,sha256:first.version.sha256},source:{...f.output.source,turnId:"native-turn-2",sourceId:"native-file-2"}};
 const second=await f.artifacts.importAgent({...input,outputId:f.output.outputId,versionId:randomUUID(),expectedRevision:accepted.revision,parentVersionId:input.versionId},f.boundary(),new AbortController().signal);expect(second.version.number).toBe(2);expect(second.artifact.acceptedVersionId).toBe(input.versionId);
 }finally{await f.close();}
});
it("UPGRADE.T11.961 artifact return rejects revoked runtime, forged scope, hash corruption and unbound parent",async()=>{
 const f=await fixture();try{f.valid=false;await expect(f.artifacts.importAgent(f.input(),f.boundary(),new AbortController().signal)).rejects.toThrow("revoked");f.valid=true;
 const original=f.output;f.output={...original,spaceId:"other"};await expect(f.artifacts.outputs("unified",f.c.id,new AbortController().signal)).rejects.toThrow("身份");f.output={...original,sha256:"a".repeat(64)};await expect(f.artifacts.importAgent(f.input(),f.boundary(),new AbortController().signal)).rejects.toThrow("哈希");expect(f.artifacts.list("unified").artifacts).toHaveLength(0);
 f.output=original;const input=f.input(),first=await f.artifacts.importAgent(input,f.boundary(),new AbortController().signal);await expect(f.artifacts.importAgent({...input,versionId:randomUUID(),expectedRevision:first.artifact.revision,parentVersionId:first.version.id},f.boundary(),new AbortController().signal)).rejects.toThrow("真实修改关联");
 }finally{await f.close();}
});
it("UPGRADE.T11.962 revocation during streaming never publishes a version",async()=>{
 const f=await fixture();try{f.runtime.read=async()=>({output:f.output,body:(async function*(){yield Buffer.from("agent ");f.valid=false;yield Buffer.from("generated content");})(),assertCurrent:()=>{if(!f.valid)throw Error("revoked");}});await expect(f.artifacts.importAgent(f.input(),f.boundary(),new AbortController().signal)).rejects.toThrow("revoked");expect(f.artifacts.list("unified").artifacts).toHaveLength(0);
 }finally{await f.close();}
});
